(function (root) {
  'use strict';

  const DEFAULT_MIN_TOKENS = 16384;
  const DEFAULT_MAX_TOKENS = 2097152;
  const STOCK_DEFAULT_CLAMP_TOKENS = 256000;
  const DEFAULT_CONFIRM_TIMEOUT_MS = 45000;
  const PROXY_MIN_CONTEXT_LIMIT = 32000;
  const PROXY_MAX_CONTEXT_LIMIT = 2000000;
  const PROXY_MIN_OUTPUT_RESERVE = 40000;
  const BUDGET_MEMO_CAPACITY = 16;

  function createLruMemoCache(maxEntries = BUDGET_MEMO_CAPACITY) {
    const cap = Math.max(1, Number(maxEntries) || BUDGET_MEMO_CAPACITY);
    const store = new Map();
    let hits = 0;
    let misses = 0;
    return {
      get(key) {
        if (!key || !store.has(key)) {
          misses += 1;
          return undefined;
        }
        const value = store.get(key);
        store.delete(key);
        store.set(key, value);
        hits += 1;
        return value;
      },
      set(key, value) {
        if (!key) return value;
        if (store.has(key)) store.delete(key);
        store.set(key, value);
        while (store.size > cap) {
          const oldest = store.keys().next().value;
          if (oldest === undefined) break;
          store.delete(oldest);
        }
        return value;
      },
      clear() {
        store.clear();
        hits = 0;
        misses = 0;
      },
      stats() {
        return { size: store.size, maxSize: cap, hits, misses };
      }
    };
  }

  const budgetBucketMemo = createLruMemoCache(BUDGET_MEMO_CAPACITY);
  const capabilitySummaryMemo = createLruMemoCache(BUDGET_MEMO_CAPACITY);
  const unifiedProjectionMemo = createLruMemoCache(BUDGET_MEMO_CAPACITY);

  function sanitizeNonNegToken(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  }

  function normalizeCategoryInputList(rawCategories) {
    if (Array.isArray(rawCategories)) {
      const out = [];
      for (let i = 0; i < rawCategories.length; i += 1) {
        const item = rawCategories[i];
        if (!item || typeof item !== 'object') continue;
        const key = String(item.key ?? item.id ?? item.label ?? `cat_${i}`).trim();
        if (!key) continue;
        const tokens = sanitizeNonNegToken(item.tokens ?? item.value ?? item.count ?? 0);
        out.push({
          key,
          label: String(item.displayLabel || item.label || key),
          color: typeof item.color === 'string' ? item.color : '',
          tokens
        });
      }
      return out;
    }
    if (rawCategories && typeof rawCategories === 'object') {
      const out = [];
      for (const [k, v] of Object.entries(rawCategories)) {
        const key = String(k || '').trim();
        if (!key) continue;
        if (v && typeof v === 'object') {
          out.push({
            key,
            label: String(v.displayLabel || v.label || key),
            color: typeof v.color === 'string' ? v.color : '',
            tokens: sanitizeNonNegToken(v.tokens ?? v.value ?? 0)
          });
        } else {
          out.push({
            key,
            label: key,
            color: '',
            tokens: sanitizeNonNegToken(v)
          });
        }
      }
      return out;
    }
    return [];
  }

  function buildBudgetBucketSignature(input) {
    if (!input || typeof input !== 'object') return 'u:0|b:0|c:';
    const used = sanitizeNonNegToken(input.used ?? input.usedTokens ?? input.actual ?? 0);
    const budget = sanitizeNonNegToken(input.budget ?? input.budgetTokens ?? input.maxTokens ?? input.limit ?? 0);
    const rawList = input.categories ?? input.items ?? input.groups ?? null;
    const cats = normalizeCategoryInputList(rawList);
    let catSig = '';
    for (let i = 0; i < cats.length; i += 1) {
      const c = cats[i];
      if (i > 0) catSig += ',';
      catSig += `${c.key}=${c.tokens}`;
      if (c.color) catSig += `:${c.color}`;
    }
    return `u:${used}|b:${budget}|c:${catSig}`;
  }

  function computeBudgetBuckets(input, options = {}) {
    const signature = buildBudgetBucketSignature(input);
    if (!options?.bypassCache) {
      const cached = budgetBucketMemo.get(signature);
      if (cached) return cached;
    }

    const cats = normalizeCategoryInputList(input?.categories ?? input?.items ?? input?.groups ?? null);
    let categoryTotal = 0;
    for (let i = 0; i < cats.length; i += 1) categoryTotal += cats[i].tokens;

    const rawUsed = sanitizeNonNegToken(input?.used ?? input?.usedTokens ?? input?.actual ?? 0);
    const used = rawUsed > 0 ? rawUsed : categoryTotal;
    const budget = sanitizeNonNegToken(input?.budget ?? input?.budgetTokens ?? input?.maxTokens ?? input?.limit ?? 0);
    const remaining = budget > 0 ? Math.max(0, budget - used) : 0;
    const rawUsedPct = budget > 0 ? (used / budget) * 100 : 0;
    const usedPct = Number.isFinite(rawUsedPct) ? Number(Math.min(999.99, Math.max(0, rawUsedPct)).toFixed(2)) : 0;
    const remainingPct = budget > 0 ? Number(Math.max(0, 100 - rawUsedPct).toFixed(2)) : 0;

    let level = 'unknown';
    if (budget > 0) {
      if (used > budget) level = 'overflow';
      else if (usedPct >= 90) level = 'critical';
      else if (usedPct >= 75) level = 'warn';
      else level = 'normal';
    }

    const sorted = cats.slice().sort((a, b) => b.tokens - a.tokens || a.key.localeCompare(b.key));
    const widthDenominator = Math.max(1, budget > 0 ? Math.max(budget, used) : Math.max(used, categoryTotal));
    const usedDenominator = Math.max(1, used > 0 ? used : categoryTotal);
    const buckets = [];
    for (let i = 0; i < sorted.length; i += 1) {
      const c = sorted[i];
      const shareOfUsedPct = c.tokens > 0 ? Number(((c.tokens / usedDenominator) * 100).toFixed(1)) : 0;
      const shareOfBudgetPct = c.tokens > 0 && budget > 0
        ? Number(Math.min(100, (c.tokens / budget) * 100).toFixed(2))
        : shareOfUsedPct;
      const widthPct = c.tokens > 0
        ? Number(Math.min(100, (c.tokens / widthDenominator) * 100).toFixed(2))
        : 0;
      buckets.push(Object.freeze({
        key: c.key,
        label: c.label,
        color: c.color,
        tokens: c.tokens,
        shareOfUsedPct,
        shareOfBudgetPct,
        widthPct
      }));
    }

    const result = Object.freeze({
      signature,
      used,
      budget,
      categoryTotal,
      remaining,
      usedPct,
      remainingPct,
      level,
      buckets: Object.freeze(buckets)
    });
    if (!options?.bypassCache) {
      budgetBucketMemo.set(signature, result);
    }
    return result;
  }

  function getBudgetBucketCacheStats() {
    return budgetBucketMemo.stats();
  }

  function clearBudgetBucketCache() {
    budgetBucketMemo.clear();
    capabilitySummaryMemo.clear();
    unifiedProjectionMemo.clear();
  }

  function buildUnlockAndProxySignature(unlockStatus, cloudCodeStatus) {
    const u = unlockStatus && typeof unlockStatus === 'object'
      ? `${unlockStatus.status || ''}|${unlockStatus.configuredMode || ''}|${unlockStatus.configuredLimitTokens ?? ''}|${unlockStatus.gate3a?.clampState || ''}|${unlockStatus.gate3a?.limit ?? ''}|${unlockStatus.runtimeEvidence?.restartDetected ?? ''}`
      : '';
    let cc = '';
    if (cloudCodeStatus && typeof cloudCodeStatus === 'object') {
      const ov = cloudCodeStatus.overrides && typeof cloudCodeStatus.overrides === 'object'
        ? Object.keys(cloudCodeStatus.overrides).sort().map(k => `${k}=${cloudCodeStatus.overrides[k]}`).join(',')
        : '';
      cc = `${cloudCodeStatus.enabled === true ? 1 : 0}|${cloudCodeStatus.running === true ? 1 : 0}|${ov}`;
    }
    return `${u}#${cc}`;
  }

  function buildProductMembersSignature(product, capById) {
    if (!product || typeof product !== 'object') return 'null';
    const members = Array.isArray(product.members) ? product.members : [];
    let memSig = '';
    for (let i = 0; i < members.length; i += 1) {
      const m = members[i];
      if (!m || typeof m !== 'object') continue;
      let extSig = '';
      if (capById && typeof capById === 'object') {
        const candidates = [m.modelId, m.modelOrAlias?.model, m.label]
          .filter(Boolean)
          .map(v => stripModelEnumPrefix(v).toLowerCase());
        for (const k of candidates) {
          if (k && capById[k]) {
            const e = capById[k];
            extSig = `${e.maxTokens ?? ''}:${e.maxOutputTokens ?? ''}:${e.thinkingBudget ?? ''}:${e.thinkingLevel || ''}:${e.capabilitySource || ''}`;
            break;
          }
        }
      }
      if (i > 0) memSig += ';';
      memSig += `${m.modelId || ''}|${m.model || ''}|${m.modelOrAlias?.model || ''}|${m.label || ''}|${m.effort || ''}|${m.maxTokens ?? ''}|${m.maxOutputTokens ?? ''}|${m.thinkingBudget ?? ''}|${m.thinkingLevel || ''}|${m.capabilitySource || ''}|${extSig}`;
    }
    return `${product.productKey || ''}|${product.productLabel || ''}|${product.vendor || ''}|[${memSig}]`;
  }

  const STATIC_MODEL_ENUM_MAP = {
    235: 'chat_20706',
    246: 'google_gemini_2_5_pro',
    269: 'chat_23310',
    281: 'claude_4_sonnet',
    282: 'claude_4_sonnet_thinking',
    290: 'claude_4_opus',
    291: 'claude_4_opus_thinking',
    312: 'google_gemini_2_5_flash',
    313: 'google_gemini_2_5_flash_thinking',
    327: 'google_gemini_for_google_2_5_pro',
    328: 'google_gemini_nemosreef',
    329: 'google_gemini_2_5_flash_thinking_tools',
    330: 'google_gemini_2_5_flash_lite',
    331: 'google_gemini_2_5_pro_eval',
    332: 'google_gemini_2_5_flash_image_preview',
    333: 'claude_4_5_sonnet',
    334: 'claude_4_5_sonnet_thinking',
    335: 'google_gemini_computer_use_experimental',
    336: 'google_gemini_horizondawn',
    337: 'google_gemini_pureprism',
    338: 'google_gemini_gentleisland',
    339: 'google_gemini_rainsong',
    340: 'claude_4_5_haiku',
    341: 'claude_4_5_haiku_thinking',
    342: 'openai_gpt_oss_120b_medium',
    343: 'google_gemini_orionfire',
    346: 'google_jarvis_proxy',
    347: 'google_gemini_cosmicforge',
    348: 'google_gemini_riftrunner',
    349: 'google_jarvis_v4s',
    350: 'google_gemini_infinityjet',
    351: 'google_gemini_infinitybloom',
    352: 'google_gemini_riftrunner_thinking_low',
    353: 'google_gemini_riftrunner_thinking_high',
    354: 'google_gemini_example_gemax_sampler'
  };

  const PLACEHOLDER_M_FALLBACK_MAP = Object.freeze({
    model_placeholder_m556: Object.freeze({ productKey: 'product:google:gemini-helium', productLabel: 'Gemini Helium', label: 'Gemini Helium (High)', effort: 'High' }),
    model_placeholder_m557: Object.freeze({ productKey: 'product:google:gemini-helium', productLabel: 'Gemini Helium', label: 'Gemini Helium (Medium)', effort: 'Medium' }),
    model_placeholder_m558: Object.freeze({ productKey: 'product:google:gemini-helium', productLabel: 'Gemini Helium', label: 'Gemini Helium (Low)', effort: 'Low' }),
    model_placeholder_m559: Object.freeze({ productKey: 'product:google:gemini-helium', productLabel: 'Gemini Helium', label: 'Gemini Helium (XHigh)', effort: 'XHigh' }),
    model_placeholder_m532: Object.freeze({ productKey: 'product:google:gemini-4-neon', productLabel: 'Gemini 4 Neon', label: 'Gemini 4 Neon (High)', effort: 'High' }),
    model_placeholder_m533: Object.freeze({ productKey: 'product:google:gemini-4-neon', productLabel: 'Gemini 4 Neon', label: 'Gemini 4 Neon (Medium)', effort: 'Medium' }),
    model_placeholder_m534: Object.freeze({ productKey: 'product:google:gemini-4-neon', productLabel: 'Gemini 4 Neon', label: 'Gemini 4 Neon (Low)', effort: 'Low' }),
    model_placeholder_m535: Object.freeze({ productKey: 'product:google:gemini-4-neon', productLabel: 'Gemini 4 Neon', label: 'Gemini 4 Neon (XHigh)', effort: 'XHigh' }),
    model_placeholder_m537: Object.freeze({ productKey: 'product:google:orchestrator-neon', productLabel: 'Orchestrator (Neon)', label: 'Orchestrator (Neon)', effort: null }),
    model_placeholder_m525: Object.freeze({ productKey: 'product:google:gemini-4-hydrogen', productLabel: 'Gemini 4 Hydrogen', label: 'Gemini 4 Hydrogen (High)', effort: 'High' }),
    model_placeholder_m526: Object.freeze({ productKey: 'product:google:gemini-4-hydrogen', productLabel: 'Gemini 4 Hydrogen', label: 'Gemini 4 Hydrogen (Medium)', effort: 'Medium' }),
    model_placeholder_m527: Object.freeze({ productKey: 'product:google:gemini-4-hydrogen', productLabel: 'Gemini 4 Hydrogen', label: 'Gemini 4 Hydrogen (Low)', effort: 'Low' }),
    model_placeholder_m528: Object.freeze({ productKey: 'product:google:gemini-4-hydrogen', productLabel: 'Gemini 4 Hydrogen', label: 'Gemini 4 Hydrogen (XHigh)', effort: 'XHigh' }),
    model_placeholder_m530: Object.freeze({ productKey: 'product:google:gemini-4-hydrogen', productLabel: 'Gemini 4 Hydrogen', label: 'Gemini 4 Hydrogen (High)', effort: 'High' }),
    model_placeholder_m531: Object.freeze({ productKey: 'product:google:gemini-4-hydrogen', productLabel: 'Gemini 4 Hydrogen', label: 'Gemini 4 Hydrogen (XHigh)', effort: 'XHigh' }),
    model_placeholder_m578: Object.freeze({ productKey: 'product:google:gemini-4-hydrogen', productLabel: 'Gemini 4 Hydrogen', label: 'Gemini 4 Hydrogen', effort: null }),
    model_placeholder_m667: Object.freeze({ productKey: 'product:google:orchestrator-carbon', productLabel: 'Orchestrator (Carbon)', label: 'Orchestrator (Carbon)', effort: null }),
    model_placeholder_m668: Object.freeze({ productKey: 'product:google:orchestrator-argon', productLabel: 'Orchestrator (Argon)', label: 'Orchestrator (Argon)', effort: null }),
    model_placeholder_m669: Object.freeze({ productKey: 'product:google:gemini-4-hydrogen-orchestrator', productLabel: 'Gemini 4 Hydrogen (Orchestrator)', label: 'Gemini 4 Hydrogen (Orchestrator)', effort: null }),
    model_placeholder_m670: Object.freeze({ productKey: 'product:google:gemini-4-carbon', productLabel: 'Gemini 4 Carbon', label: 'Gemini 4 Carbon', effort: null }),
    model_placeholder_m681: Object.freeze({ productKey: 'product:google:orchestrator-argon', productLabel: 'Orchestrator (Argon)', label: 'Orchestrator (Argon)', effort: null }),
    model_placeholder_m417: Object.freeze({ productKey: 'product:google:gemini-4-argon', productLabel: 'Gemini 4 Argon', label: 'Gemini 4 Argon (High)', effort: 'High' }),
    model_placeholder_m418: Object.freeze({ productKey: 'product:google:gemini-4-argon', productLabel: 'Gemini 4 Argon', label: 'Gemini 4 Argon (Medium)', effort: 'Medium' }),
    model_placeholder_m419: Object.freeze({ productKey: 'product:google:gemini-4-argon', productLabel: 'Gemini 4 Argon', label: 'Gemini 4 Argon (Low)', effort: 'Low' }),
    model_placeholder_m427: Object.freeze({ productKey: 'product:google:gemini-4-carbon', productLabel: 'Gemini 4 Carbon', label: 'Gemini 4 Carbon (High)', effort: 'High' }),
    model_placeholder_m437: Object.freeze({ productKey: 'product:google:gemini-4-carbon', productLabel: 'Gemini 4 Carbon', label: 'Gemini 4 Carbon (Medium)', effort: 'Medium' }),
    model_placeholder_m438: Object.freeze({ productKey: 'product:google:gemini-4-carbon', productLabel: 'Gemini 4 Carbon', label: 'Gemini 4 Carbon (Low)', effort: 'Low' }),
    model_placeholder_m318: Object.freeze({ productKey: 'product:google:gemini-3.8-flash', productLabel: 'Gemini 3.8 Flash', label: 'Gemini 3.8 Flash (High)', effort: 'High' }),
    model_placeholder_m319: Object.freeze({ productKey: 'product:google:gemini-3.8-flash', productLabel: 'Gemini 3.8 Flash', label: 'Gemini 3.8 Flash (Medium)', effort: 'Medium' }),
    model_placeholder_m320: Object.freeze({ productKey: 'product:google:gemini-3.8-flash', productLabel: 'Gemini 3.8 Flash', label: 'Gemini 3.8 Flash (Low)', effort: 'Low' }),
    model_placeholder_m322: Object.freeze({ productKey: 'product:google:gemini-3.8-flash', productLabel: 'Gemini 3.8 Flash', label: 'Gemini 3.8 Flash', effort: null }),
    model_placeholder_m400: Object.freeze({ productKey: 'product:anthropic:claude-opus-5.5', productLabel: 'Claude Opus 5.5', label: 'Claude Opus 5.5 (Low)', effort: 'Low' }),
    model_placeholder_m401: Object.freeze({ productKey: 'product:anthropic:claude-opus-5.5', productLabel: 'Claude Opus 5.5', label: 'Claude Opus 5.5 (Medium)', effort: 'Medium' }),
    model_placeholder_m402: Object.freeze({ productKey: 'product:anthropic:claude-opus-5.5', productLabel: 'Claude Opus 5.5', label: 'Claude Opus 5.5 (High)', effort: 'High' }),
    model_placeholder_m403: Object.freeze({ productKey: 'product:anthropic:claude-sonnet-5.5', productLabel: 'Claude Sonnet 5.5', label: 'Claude Sonnet 5.5 (Low)', effort: 'Low' }),
    model_placeholder_m404: Object.freeze({ productKey: 'product:anthropic:claude-sonnet-5.5', productLabel: 'Claude Sonnet 5.5', label: 'Claude Sonnet 5.5 (Medium)', effort: 'Medium' }),
    model_placeholder_m405: Object.freeze({ productKey: 'product:anthropic:claude-sonnet-5.5', productLabel: 'Claude Sonnet 5.5', label: 'Claude Sonnet 5.5 (High)', effort: 'High' })
  });

  function resolvePlaceholderFallbackMeta(strippedPlaceholder) {
    const m = String(strippedPlaceholder || '').trim().match(/^PLACEHOLDER_M(\d+)$/i);
    if (!m) return null;
    const rawNum = Number(m[1]);
    const directKey = `model_placeholder_m${rawNum}`;
    if (PLACEHOLDER_M_FALLBACK_MAP[directKey]) {
      return { canonicalId: directKey, meta: PLACEHOLDER_M_FALLBACK_MAP[directKey] };
    }
    if (rawNum >= 1000 && rawNum < 2000) {
      const shiftedKey = `model_placeholder_m${rawNum - 1000}`;
      if (PLACEHOLDER_M_FALLBACK_MAP[shiftedKey]) {
        return { canonicalId: shiftedKey, meta: PLACEHOLDER_M_FALLBACK_MAP[shiftedKey] };
      }
    }
    return { canonicalId: directKey, meta: null };
  }

  function stripModelEnumPrefix(raw) {
    if (raw === null || raw === undefined) return '';
    const s = String(raw).trim();
    if (!s) return '';
    return s.replace(/^MODEL_/i, '');
  }

  function modelEnumNumberToName(num) {
    const n = Number(num);
    if (!Number.isInteger(n) || n <= 0) return null;
    if (STATIC_MODEL_ENUM_MAP[n]) return STATIC_MODEL_ENUM_MAP[n].toUpperCase();
    if (n >= 1000 && n < 2000) return `PLACEHOLDER_M${n - 1000}`;
    return null;
  }

  function isTargetBudgetRpc(urlOrProcedure) {
    if (!urlOrProcedure) return false;
    const s = String(urlOrProcedure);
    if (s.includes('StartCascade')) return false;
    return s.includes('SendUserCascadeMessage');
  }

  function readVarint(bytes, offset) {
    let result = 0n;
    let shift = 0n;
    let pos = offset;
    while (pos < bytes.length) {
      const b = bytes[pos++];
      result |= BigInt(b & 0x7f) << shift;
      if ((b & 0x80) === 0) {
        return { value: result, nextOffset: pos };
      }
      shift += 7n;
      if (shift > 70n) throw new Error('Invalid protobuf varint overflow');
    }
    throw new Error('Truncated protobuf varint');
  }

  function writeVarint(num) {
    let v = typeof num === 'bigint' ? num : BigInt(num);
    if (v < 0n) v = BigInt.asUintN(64, v);
    const out = [];
    while (v >= 0x80n) {
      out.push(Number((v & 0x7fn) | 0x80n));
      v >>= 7n;
    }
    out.push(Number(v));
    return new Uint8Array(out);
  }

  function concatUint8Arrays(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  }

  function encodeVarintField(fieldNumber, value) {
    const tag = writeVarint((fieldNumber << 3) | 0);
    const val = writeVarint(value);
    return concatUint8Arrays([tag, val]);
  }

  function encodeLengthDelimitedField(fieldNumber, payloadBytes) {
    const tag = writeVarint((fieldNumber << 3) | 2);
    const len = writeVarint(payloadBytes.length);
    return concatUint8Arrays([tag, len, payloadBytes]);
  }

  function parseProtoFields(bytes) {
    if (!(bytes instanceof Uint8Array)) throw new Error('Expected Uint8Array');
    const fields = [];
    let pos = 0;
    while (pos < bytes.length) {
      const start = pos;
      const tagInfo = readVarint(bytes, pos);
      pos = tagInfo.nextOffset;
      const tagNum = Number(tagInfo.value);
      const fieldNumber = tagNum >>> 3;
      const wireType = tagNum & 0x07;
      if (fieldNumber <= 0) throw new Error(`Invalid protobuf field number: ${fieldNumber}`);

      let valueStart = pos;
      let valueEnd = pos;
      let varintValue = null;
      let sliceValue = null;

      if (wireType === 0) {
        const vInfo = readVarint(bytes, pos);
        varintValue = vInfo.value;
        pos = vInfo.nextOffset;
        valueEnd = pos;
      } else if (wireType === 1) {
        if (pos + 8 > bytes.length) throw new Error('Truncated 64-bit field');
        pos += 8;
        valueEnd = pos;
      } else if (wireType === 2) {
        const lenInfo = readVarint(bytes, pos);
        const len = Number(lenInfo.value);
        pos = lenInfo.nextOffset;
        if (!Number.isSafeInteger(len) || len < 0 || pos + len > bytes.length) {
          throw new Error('Truncated length-delimited field');
        }
        valueStart = pos;
        sliceValue = bytes.subarray(pos, pos + len);
        pos += len;
        valueEnd = pos;
      } else if (wireType === 5) {
        if (pos + 4 > bytes.length) throw new Error('Truncated 32-bit field');
        pos += 4;
        valueEnd = pos;
      } else {
        throw new Error(`Unsupported protobuf wire type: ${wireType}`);
      }

      fields.push({
        fieldNumber,
        wireType,
        varintValue,
        bytesValue: sliceValue,
        rawField: bytes.subarray(start, valueEnd)
      });
    }
    return fields;
  }

  function decodeUtf8Strict(bytes) {
    if (!(bytes instanceof Uint8Array) || !bytes.length) return '';
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }

  function extractProtoSendMessageMetadata(bytes) {
    const topFields = parseProtoFields(bytes);
    let cascadeId = null;
    let planModelEnum = null;
    let requestedModelEnum = null;
    let modelName = null;
    let customModelOverrideRaw = null;
    let existingMaxTokenLimit = null;
    let existingContextWindow = null;

    for (const f of topFields) {
      if (f.fieldNumber === 1 && f.wireType === 2 && f.bytesValue) {
        try { cascadeId = decodeUtf8Strict(f.bytesValue); } catch {}
      } else if (f.fieldNumber === 5 && f.wireType === 2 && f.bytesValue) {
        const cfgFields = parseProtoFields(f.bytesValue);
        for (const cf of cfgFields) {
          if (cf.fieldNumber === 1 && cf.wireType === 2 && cf.bytesValue) {
            const plannerFields = parseProtoFields(cf.bytesValue);
            for (const pf of plannerFields) {
              if (pf.fieldNumber === 1 && pf.wireType === 0 && pf.varintValue !== null) {
                planModelEnum = Number(pf.varintValue);
              } else if (pf.fieldNumber === 15 && pf.wireType === 2 && pf.bytesValue) {
                const moaFields = parseProtoFields(pf.bytesValue);
                for (const mf of moaFields) {
                  if (mf.fieldNumber === 1 && mf.wireType === 0 && mf.varintValue !== null) {
                    requestedModelEnum = Number(mf.varintValue);
                  } else if (mf.fieldNumber === 2 && mf.wireType === 0 && mf.varintValue !== null) {
                    requestedModelEnum = Number(mf.varintValue);
                  }
                }
              } else if (pf.fieldNumber === 27 && pf.wireType === 2 && pf.bytesValue) {
                try {
                  const overrideFields = parseProtoFields(pf.bytesValue);
                  for (const ofield of overrideFields) {
                    if (ofield.wireType === 2 && ofield.bytesValue) {
                      const s = decodeUtf8Strict(ofield.bytesValue);
                      if (s && !customModelOverrideRaw) customModelOverrideRaw = s;
                    } else if (ofield.fieldNumber === 15 && ofield.wireType === 0 && ofield.varintValue !== null) {
                      if (planModelEnum === null) planModelEnum = Number(ofield.varintValue);
                    }
                  }
                } catch {}
              } else if (pf.fieldNumber === 28 && pf.wireType === 2 && pf.bytesValue) {
                try { modelName = decodeUtf8Strict(pf.bytesValue); } catch {}
              }
            }
          } else if (cf.fieldNumber === 2 && cf.wireType === 2 && cf.bytesValue) {
            const cpFields = parseProtoFields(cf.bytesValue);
            for (const cpf of cpFields) {
              if (cpf.fieldNumber === 5 && cpf.wireType === 0 && cpf.varintValue !== null) {
                existingMaxTokenLimit = Number(cpf.varintValue);
              } else if (cpf.fieldNumber === 36 && cpf.wireType === 2 && cpf.bytesValue) {
                try { existingContextWindow = decodeUtf8Strict(cpf.bytesValue); } catch {}
              }
            }
          }
        }
      }
    }

    return {
      cascadeId,
      planModelEnum,
      requestedModelEnum,
      modelName,
      customModelOverrideRaw,
      existingMaxTokenLimit,
      existingContextWindow
    };
  }

  function rewriteProtoSendMessageCheckpointLimit(bytes, action) {
    const topFields = parseProtoFields(bytes);
    const isFixed = action?.mode === 'fixed' && Number.isSafeInteger(action?.limitTokens) && action.limitTokens > 0;

    const buildCheckpointBytes = (existingCpBytes) => {
      const kept = [];
      if (existingCpBytes) {
        const cpFields = parseProtoFields(existingCpBytes);
        for (const cpf of cpFields) {
          if (cpf.fieldNumber === 5) continue;
          kept.push(cpf.rawField);
        }
      }
      if (isFixed) {
        kept.push(encodeVarintField(5, action.limitTokens));
      }
      if (!kept.length) return null;
      return concatUint8Arrays(kept);
    };

    const buildCascadeConfigBytes = (existingCfgBytes) => {
      const kept = [];
      let mergedCp = null;
      if (existingCfgBytes) {
        const cfgFields = parseProtoFields(existingCfgBytes);
        for (const cf of cfgFields) {
          if (cf.fieldNumber === 2 && cf.wireType === 2 && cf.bytesValue) {
            mergedCp = mergedCp ? concatUint8Arrays([mergedCp, cf.bytesValue]) : cf.bytesValue;
            continue;
          }
          kept.push(cf.rawField);
        }
      }
      const nextCpBytes = buildCheckpointBytes(mergedCp);
      if (nextCpBytes) {
        kept.push(encodeLengthDelimitedField(2, nextCpBytes));
      }
      if (!kept.length) return null;
      return concatUint8Arrays(kept);
    };

    const outFields = [];
    let mergedCascadeCfg = null;
    for (const f of topFields) {
      if (f.fieldNumber === 5 && f.wireType === 2 && f.bytesValue) {
        mergedCascadeCfg = mergedCascadeCfg ? concatUint8Arrays([mergedCascadeCfg, f.bytesValue]) : f.bytesValue;
        continue;
      }
      outFields.push(f.rawField);
    }

    if (mergedCascadeCfg || isFixed) {
      const nextCfgBytes = buildCascadeConfigBytes(mergedCascadeCfg);
      if (nextCfgBytes) {
        outFields.push(encodeLengthDelimitedField(5, nextCfgBytes));
      }
    }

    return concatUint8Arrays(outFields);
  }

  function toUint8Array(body) {
    if (!body) return null;
    if (body instanceof Uint8Array) return body;
    if (body instanceof ArrayBuffer) return new Uint8Array(body);
    if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(body)) {
      return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
    }
    return null;
  }

  function looksLikeJsonText(text) {
    if (typeof text !== 'string') return false;
    const trimmed = text.trim();
    return (trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'));
  }

  function unpackTransportPayload(body, meta = {}) {
    if (!body) return null;
    const channel = meta.channel || 'http';
    const contentType = String(meta.contentType || '').toLowerCase();
    const urlOrProc = String(meta.urlOrProcedure || '');

    if (typeof body === 'string') {
      if (!looksLikeJsonText(body)) return null;
      let parsed = null;
      try {
        parsed = JSON.parse(body.trim());
      } catch {
        return null;
      }
      if (parsed && typeof parsed === 'object' && parsed.type === 'start' && typeof parsed.procedure === 'string' && parsed.payload && typeof parsed.payload === 'object') {
        return {
          format: 'ws_lcc_json',
          procedure: parsed.procedure,
          envelope: parsed,
          payload: parsed.payload
        };
      }
      return { format: 'json_string', payload: parsed };
    }

    const raw = toUint8Array(body);
    if (!raw || raw.length === 0) return null;

    const expectsProtoContentType = contentType.includes('proto') || contentType.includes('grpc');
    if (raw.length >= 5) {
      const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
      const flags = view.getUint8(0);
      const declaredLen = view.getUint32(1, false);
      if (raw.length === 5 + declaredLen || (raw.length > 5 + declaredLen && (flags === 0 || flags === 1 || flags === 2))) {
        if ((flags & 1) !== 0) {
          return { format: 'compressed_unsupported', flags, uninjectableReason: 'unsupported_compressed_frame' };
        }
        const inner = raw.subarray(5, 5 + declaredLen);
        let decodedText = null;
        try {
          decodedText = new TextDecoder('utf-8', { fatal: true }).decode(inner);
        } catch {}
        if (!expectsProtoContentType && decodedText && looksLikeJsonText(decodedText)) {
          try {
            return { format: 'connect_envelope', flags, payload: JSON.parse(decodedText.trim()) };
          } catch {}
        }
        try {
          const protoMeta = extractProtoSendMessageMetadata(inner);
          return { format: 'connect_proto_envelope', flags, rawInner: inner, trailing: raw.subarray(5 + declaredLen), protoMeta };
        } catch {}
      }
    }

    if (!expectsProtoContentType) {
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
        if (looksLikeJsonText(text)) {
          const parsed = JSON.parse(text.trim());
          if (parsed && typeof parsed === 'object' && parsed.type === 'start' && typeof parsed.procedure === 'string' && parsed.payload) {
            return {
              format: 'ws_lcc_json_binary',
              procedure: parsed.procedure,
              envelope: parsed,
              payload: parsed.payload
            };
          }
          return { format: 'raw_binary_json', payload: parsed };
        }
      } catch {}
    }

    if (expectsProtoContentType || isTargetBudgetRpc(urlOrProc)) {
      try {
        const protoMeta = extractProtoSendMessageMetadata(raw);
        return { format: 'raw_binary_proto', rawBytes: raw, protoMeta };
      } catch {
        return { format: 'unparseable_binary', uninjectableReason: 'invalid_protobuf_wire' };
      }
    }

    return null;
  }

  function packTransportPayload(unpacked, nextData) {
    if (!unpacked) return null;
    if (unpacked.format === 'json_string') {
      return JSON.stringify(nextData);
    }
    if (unpacked.format === 'ws_lcc_json') {
      return JSON.stringify({ ...unpacked.envelope, payload: nextData });
    }
    if (unpacked.format === 'ws_lcc_json_binary') {
      return new TextEncoder().encode(JSON.stringify({ ...unpacked.envelope, payload: nextData }));
    }
    if (unpacked.format === 'raw_binary_json') {
      return new TextEncoder().encode(JSON.stringify(nextData));
    }
    if (unpacked.format === 'connect_envelope') {
      const bytes = new TextEncoder().encode(JSON.stringify(nextData));
      const out = new Uint8Array(5 + bytes.length);
      const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
      view.setUint8(0, unpacked.flags || 0);
      view.setUint32(1, bytes.length, false);
      out.set(bytes, 5);
      return out;
    }
    if (unpacked.format === 'connect_proto_envelope' && nextData instanceof Uint8Array) {
      const tailLen = unpacked.trailing ? unpacked.trailing.length : 0;
      const out = new Uint8Array(5 + nextData.length + tailLen);
      const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
      view.setUint8(0, unpacked.flags || 0);
      view.setUint32(1, nextData.length, false);
      out.set(nextData, 5);
      if (tailLen > 0) out.set(unpacked.trailing, 5 + nextData.length);
      return out;
    }
    if (unpacked.format === 'raw_binary_proto' && nextData instanceof Uint8Array) {
      return nextData;
    }
    return null;
  }

  function parseCloudCodeOverrideSpec(rawVal) {
    if (typeof rawVal === 'number') {
      if (Number.isSafeInteger(rawVal) && rawVal >= PROXY_MIN_CONTEXT_LIMIT && rawVal <= PROXY_MAX_CONTEXT_LIMIT) {
        return { kind: 'fixed', tokens: rawVal, canonical: rawVal };
      }
      return null;
    }
    if (typeof rawVal !== 'string') return null;
    const trimmed = rawVal.trim();
    if (!trimmed) return null;

    const lower = trimmed.toLowerCase();
    if (lower === 'dynamic' || lower === 'auto') {
      return { kind: 'dynamic', canonical: 'dynamic' };
    }
    const pctMatch = lower.match(/^(\d+(?:\.\d+)?)%$/);
    if (pctMatch) {
      const pct = Number(pctMatch[1]);
      if (Number.isFinite(pct) && pct >= 10 && pct <= 100) {
        const cleanPct = Number(pct.toFixed(2));
        return { kind: 'percent', percent: cleanPct, canonical: `${cleanPct}%` };
      }
      return null;
    }
    const unitMatch = lower.replace(/[,\s_]/g, '').match(/^(\d+(?:\.\d+)?)(k|m)?$/);
    if (unitMatch) {
      const mult = unitMatch[2] === 'm' ? 1000000 : (unitMatch[2] === 'k' ? 1000 : 1);
      const tokens = Math.round(Number(unitMatch[1]) * mult);
      if (Number.isSafeInteger(tokens) && tokens >= PROXY_MIN_CONTEXT_LIMIT && tokens <= PROXY_MAX_CONTEXT_LIMIT) {
        return { kind: 'fixed', tokens, canonical: tokens };
      }
    }
    return null;
  }

  function resolveCloudCodeOverrideForProduct(cloudCodeStatus, product = null) {
    if (!cloudCodeStatus || typeof cloudCodeStatus !== 'object') return null;
    if (cloudCodeStatus.enabled !== true || cloudCodeStatus.running !== true) return null;
    const rawOverrides = cloudCodeStatus.overrides;
    if (!rawOverrides || typeof rawOverrides !== 'object' || Array.isArray(rawOverrides)) return null;

    const cleanRules = {};
    for (const [k, v] of Object.entries(rawOverrides)) {
      const key = String(k || '').trim();
      if (!key || key.length > 140) continue;
      const spec = parseCloudCodeOverrideSpec(v);
      if (spec) cleanRules[key] = spec;
    }
    const ruleKeys = Object.keys(cleanRules);
    if (ruleKeys.length === 0) return null;

    if (product && typeof product === 'object') {
      const rawCandidates = [product.productKey, product.productLabel];
      if (Array.isArray(product.members)) {
        for (const m of product.members) {
          if (!m || typeof m !== 'object') continue;
          rawCandidates.push(m.modelId, m.model, m.modelOrAlias?.model, m.label);
        }
      }
      const candidates = [];
      for (const c of rawCandidates) {
        const s = String(c || '').trim();
        if (!s) continue;
        candidates.push(s);
        const stripped = stripModelEnumPrefix(s);
        if (stripped && stripped !== s) candidates.push(stripped);
      }
      for (const c of candidates) {
        if (Object.prototype.hasOwnProperty.call(cleanRules, c)) {
          return { spec: cleanRules[c], matchedKey: c, isWildcard: c === '*' };
        }
        const lower = c.toLowerCase();
        for (const rk of ruleKeys) {
          if (rk === '*') continue;
          const rLow = rk.toLowerCase();
          if (rLow === lower || (rLow.startsWith('model:') && lower.includes(rLow.slice(6)))) {
            return { spec: cleanRules[rk], matchedKey: rk, isWildcard: false };
          }
        }
      }
    }

    if (Object.prototype.hasOwnProperty.call(cleanRules, '*')) {
      return { spec: cleanRules['*'], matchedKey: '*', isWildcard: true };
    }
    return null;
  }

  function resolveRuntimeUnlockPolicy(unlockStatus, cloudCodeStatus = null, product = null) {
    if (!unlockStatus || typeof unlockStatus !== 'object') {
      return {
        policyKnown: false,
        runtimeState: 'unknown',
        diskMode: 'unknown',
        diskLimitTokens: null,
        runtimeMode: 'unknown',
        runtimeLimitTokens: null,
        currentClientLimitTokens: null,
        isDynamicUnlocked: null,
        diskVsRuntimeMismatch: false,
        status: null
      };
    }

    const status = typeof unlockStatus.status === 'string' ? unlockStatus.status : null;
    const gate3a = unlockStatus.gate3a && typeof unlockStatus.gate3a === 'object' ? unlockStatus.gate3a : null;
    const runtimeEvidence = unlockStatus.runtimeEvidence && typeof unlockStatus.runtimeEvidence === 'object'
      ? unlockStatus.runtimeEvidence
      : null;

    let diskMode = 'unknown';
    let diskLimitTokens = null;
    const rawConfMode = unlockStatus.configuredMode;
    const rawClampState = gate3a?.clampState || null;

    if (rawConfMode === 'dynamic' || (!rawConfMode && rawClampState === 'DYN')) {
      diskMode = 'dynamic';
    } else if (rawConfMode === 'fixed' || (!rawConfMode && rawClampState === 'CONST')) {
      const rawLim = Number(unlockStatus.configuredLimitTokens ?? gate3a?.limit);
      if (Number.isSafeInteger(rawLim) && rawLim > 0) {
        diskMode = 'fixed';
        diskLimitTokens = rawLim;
      } else {
        diskMode = 'unknown';
      }
    } else if (
      rawConfMode === 'default' ||
      (!rawConfMode && rawClampState === 'ORIG') ||
      (!rawConfMode && status === 'not_patched')
    ) {
      diskMode = 'default';
      diskLimitTokens = STOCK_DEFAULT_CLAMP_TOKENS;
    } else if (rawConfMode === 'partial' || status === 'partial_match') {
      diskMode = 'partial';
    }

    let runtimeState = 'unknown';
    let policyKnown = false;
    let diskVsRuntimeMismatch = false;

    if (status === 'partial_match' || diskMode === 'partial') {
      runtimeState = 'partial';
    } else if (status === 'failed' || status === 'unsupported' || diskMode === 'unknown') {
      runtimeState = 'unknown';
    } else if (status === 'patched_pending_restart' || runtimeEvidence?.restartDetected === false) {
      runtimeState = 'pending_restart';
      diskVsRuntimeMismatch = true;
    } else if (status === 'patched_runtime_unconfirmed') {
      runtimeState = 'runtime_unconfirmed';
      diskVsRuntimeMismatch = true;
    } else if (status === 'patched_loaded' || status === 'not_patched' || !status) {
      runtimeState = 'confirmed';
      policyKnown = true;
    }

    const canApplyCloudCodeProxy = Boolean((policyKnown && diskMode === 'default') || status === 'unsupported');
    if (canApplyCloudCodeProxy) {
      const proxyHit = resolveCloudCodeOverrideForProduct(cloudCodeStatus, product);
      if (proxyHit) {
        const spec = proxyHit.spec;
        if (spec.kind === 'dynamic' || (spec.kind === 'percent' && spec.percent === 100)) {
          return {
            policyKnown: true,
            runtimeState: 'confirmed',
            diskMode,
            diskLimitTokens,
            runtimeMode: 'dynamic',
            runtimeLimitTokens: null,
            currentClientLimitTokens: null,
            isDynamicUnlocked: true,
            diskVsRuntimeMismatch: false,
            status,
            policySource: 'cloudcode_proxy',
            proxyPercent: spec.kind === 'percent' ? 100 : null,
            proxyMatchedKey: proxyHit.matchedKey
          };
        }
        if (spec.kind === 'percent') {
          return {
            policyKnown: true,
            runtimeState: 'confirmed',
            diskMode,
            diskLimitTokens,
            runtimeMode: 'percent',
            runtimeLimitTokens: null,
            currentClientLimitTokens: null,
            isDynamicUnlocked: false,
            diskVsRuntimeMismatch: false,
            status,
            policySource: 'cloudcode_proxy',
            proxyPercent: spec.percent,
            proxyMatchedKey: proxyHit.matchedKey
          };
        }
        if (spec.kind === 'fixed') {
          return {
            policyKnown: true,
            runtimeState: 'confirmed',
            diskMode,
            diskLimitTokens,
            runtimeMode: 'fixed',
            runtimeLimitTokens: spec.tokens,
            currentClientLimitTokens: spec.tokens,
            isDynamicUnlocked: false,
            diskVsRuntimeMismatch: false,
            status,
            policySource: 'cloudcode_proxy',
            proxyPercent: null,
            proxyMatchedKey: proxyHit.matchedKey
          };
        }
      }
    }

    const runtimeMode = policyKnown ? diskMode : 'unknown';
    const runtimeLimitTokens = policyKnown ? diskLimitTokens : null;
    const currentClientLimitTokens = policyKnown && (runtimeMode === 'default' || runtimeMode === 'fixed')
      ? runtimeLimitTokens
      : null;
    const isDynamicUnlocked = policyKnown ? (runtimeMode === 'dynamic') : null;

    return {
      policyKnown,
      runtimeState,
      diskMode,
      diskLimitTokens,
      runtimeMode,
      runtimeLimitTokens,
      currentClientLimitTokens,
      isDynamicUnlocked,
      diskVsRuntimeMismatch,
      status
    };
  }

  function deriveModelCapabilitySummary(product, unlockStatus = null, modelCapabilitiesById = null, cloudCodeStatus = null) {
    const capById = modelCapabilitiesById && typeof modelCapabilitiesById === 'object' ? modelCapabilitiesById : null;
    const memoKey = `${buildProductMembersSignature(product, capById)}@@${buildUnlockAndProxySignature(unlockStatus, cloudCodeStatus)}`;
    const cachedSummary = capabilitySummaryMemo.get(memoKey);
    if (cachedSummary) return cachedSummary;

    const members = Array.isArray(product?.members) ? product.members : [];

    const findCapForMember = (m) => {
      if (!capById || !m) return null;
      const candidates = [m.modelId, m.modelOrAlias?.model, m.label]
        .filter(Boolean)
        .map(v => stripModelEnumPrefix(v).toLowerCase());
      for (const k of candidates) {
        if (k && capById[k]) return capById[k];
      }
      return null;
    };

    const tierDetails = [];
    for (const m of members) {
      const extCap = findCapForMember(m);
      const maxTokens = Number.isSafeInteger(Number(m?.maxTokens)) && Number(m.maxTokens) > 0
        ? Number(m.maxTokens)
        : (Number.isSafeInteger(Number(extCap?.maxTokens)) && Number(extCap.maxTokens) > 0 ? Number(extCap.maxTokens) : null);
      const rawOut = m?.maxOutputTokens ?? extCap?.maxOutputTokens;
      const maxOutputTokens = rawOut !== null && rawOut !== undefined && Number.isSafeInteger(Number(rawOut)) && Number(rawOut) >= 0
        ? Number(rawOut)
        : null;
      const thinkingBudget = m?.thinkingBudget ?? extCap?.thinkingBudget ?? null;
      const thinkingLevel = m?.thinkingLevel || extCap?.thinkingLevel || null;
      const capabilitySource = m?.capabilitySource || extCap?.capabilitySource || null;
      if (maxTokens !== null || maxOutputTokens !== null || thinkingLevel || thinkingBudget !== null) {
        tierDetails.push({
          modelId: m.modelId || null,
          effort: m.effort || null,
          maxTokens,
          maxOutputTokens,
          thinkingBudget,
          thinkingLevel,
          capabilitySource
        });
      }
    }

    const withWindow = tierDetails.filter(t => t.maxTokens !== null);
    const withOutput = tierDetails.filter(t => t.maxOutputTokens !== null);
    const uniqueWindows = Array.from(new Set(withWindow.map(t => t.maxTokens)));
    const uniqueOutputs = Array.from(new Set(withOutput.map(t => t.maxOutputTokens)));

    const maxTokens = uniqueWindows.length > 0 ? Math.min(...uniqueWindows) : null;
    const maxOutputTokens = uniqueOutputs.length > 0 ? Math.max(...uniqueOutputs) : null;
    const hasTierVariance = uniqueWindows.length > 1 || uniqueOutputs.length > 1;
    const sources = Array.from(new Set(tierDetails.map(t => t.capabilitySource).filter(Boolean)));

    const runtimePolicy = resolveRuntimeUnlockPolicy(unlockStatus, cloudCodeStatus, product);
    const isDynamicUnlocked = runtimePolicy.isDynamicUnlocked;
    let currentClientLimitTokens = runtimePolicy.currentClientLimitTokens;

    let modelTheoreticalMaxTokens = null;
    let dynamicDefaultBudget = null;
    if (maxTokens !== null && maxOutputTokens !== null && maxTokens > maxOutputTokens) {
      const reserve = Math.max(maxOutputTokens, PROXY_MIN_OUTPUT_RESERVE);
      dynamicDefaultBudget = maxTokens > reserve ? (maxTokens - reserve) : 0;
      modelTheoreticalMaxTokens = Math.min(DEFAULT_MAX_TOKENS, maxTokens - maxOutputTokens);
    }

    let currentStrategyDefaultBudget = null;
    if (runtimePolicy.policyKnown) {
      const isProxyPolicy = runtimePolicy.policySource === 'cloudcode_proxy';
      if (isProxyPolicy && dynamicDefaultBudget !== null && dynamicDefaultBudget < PROXY_MIN_CONTEXT_LIMIT) {
        currentStrategyDefaultBudget = Math.min(dynamicDefaultBudget, STOCK_DEFAULT_CLAMP_TOKENS);
        currentClientLimitTokens = currentStrategyDefaultBudget;
      } else if (runtimePolicy.runtimeMode === 'dynamic') {
        currentStrategyDefaultBudget = dynamicDefaultBudget;
      } else if (runtimePolicy.runtimeMode === 'percent' && Number.isFinite(runtimePolicy.proxyPercent)) {
        if (dynamicDefaultBudget !== null) {
          const scaled = Math.floor((dynamicDefaultBudget * runtimePolicy.proxyPercent) / 100);
          currentStrategyDefaultBudget = scaled >= PROXY_MIN_CONTEXT_LIMIT
            ? scaled
            : Math.min(dynamicDefaultBudget, STOCK_DEFAULT_CLAMP_TOKENS);
          currentClientLimitTokens = currentStrategyDefaultBudget;
        }
      } else if (runtimePolicy.runtimeMode === 'default') {
        currentStrategyDefaultBudget = dynamicDefaultBudget !== null
          ? Math.min(dynamicDefaultBudget, STOCK_DEFAULT_CLAMP_TOKENS)
          : null;
      } else if (runtimePolicy.runtimeMode === 'fixed' && runtimePolicy.runtimeLimitTokens !== null) {
        const fixedVal = Math.min(DEFAULT_MAX_TOKENS, runtimePolicy.runtimeLimitTokens);
        const capCeiling = isProxyPolicy && dynamicDefaultBudget !== null
          ? dynamicDefaultBudget
          : modelTheoreticalMaxTokens;
        if (capCeiling !== null) {
          currentStrategyDefaultBudget = Math.min(fixedVal, capCeiling);
        } else if (maxTokens !== null) {
          currentStrategyDefaultBudget = Math.min(fixedVal, maxTokens);
        } else {
          currentStrategyDefaultBudget = fixedVal;
        }
      }
    }
    const effectiveDefaultBudget = currentStrategyDefaultBudget;

    let maxAdjustableTokens = null;
    if (runtimePolicy.policyKnown) {
      const isProxyPolicy = runtimePolicy.policySource === 'cloudcode_proxy';
      if (runtimePolicy.runtimeMode === 'dynamic') {
        maxAdjustableTokens = isProxyPolicy ? dynamicDefaultBudget : modelTheoreticalMaxTokens;
      } else if (runtimePolicy.runtimeMode === 'percent') {
        maxAdjustableTokens = currentStrategyDefaultBudget;
      } else if ((runtimePolicy.runtimeMode === 'default' || runtimePolicy.runtimeMode === 'fixed') && currentClientLimitTokens !== null) {
        const clientCap = Math.min(DEFAULT_MAX_TOKENS, currentClientLimitTokens);
        const capCeiling = isProxyPolicy && dynamicDefaultBudget !== null
          ? dynamicDefaultBudget
          : modelTheoreticalMaxTokens;
        maxAdjustableTokens = capCeiling !== null
          ? Math.min(capCeiling, clientCap)
          : clientCap;
      }
    }

    let formulaNote = null;
    if (maxTokens !== null && maxOutputTokens !== null && maxTokens > maxOutputTokens) {
      formulaNote = '模型理论输入上限 = maxTokens - maxOutputTokens（动态默认按 max(maxOutputTokens, 40,000) 预留）';
    } else if (maxTokens !== null && maxOutputTokens === null) {
      formulaNote = 'IDE 仅返回总窗口但缺少 maxOutputTokens，无法推导模型理论输入上限';
    }

    let policyNote = null;
    if (runtimePolicy.runtimeState === 'pending_restart') {
      policyNote = '磁盘配置已变更但运行中的客户端尚未重启，当前运行策略与可采纳上限待确认';
    } else if (runtimePolicy.runtimeState === 'runtime_unconfirmed') {
      policyNote = '仅检测到磁盘配置，尚未确认运行中进程已加载该策略';
    } else if (runtimePolicy.runtimeState === 'partial') {
      policyNote = '检测到当前环境处于部分异常状态，运行策略上限未知';
    } else if (runtimePolicy.runtimeState === 'unknown') {
      policyNote = '尚未获取或无法确认当前客户端运行策略，默认预算及目标采纳范围标为未知';
    } else if ((runtimePolicy.runtimeMode === 'fixed' || runtimePolicy.runtimeMode === 'percent') && currentClientLimitTokens !== null) {
      policyNote = `当前客户端运行于固定限制 ${currentClientLimitTokens.toLocaleString('en-US')} tokens`;
    } else if (runtimePolicy.runtimeMode === 'default') {
      policyNote = '当前客户端运行于默认 256,000 tokens 限制';
    } else if (runtimePolicy.runtimeMode === 'dynamic') {
      policyNote = '当前客户端已开启 Dynamic 动态跟随，按模型自身上限裁剪';
    }

    const rangeMin = maxAdjustableTokens !== null
      ? Math.min(DEFAULT_MIN_TOKENS, maxAdjustableTokens)
      : DEFAULT_MIN_TOKENS;
    const rangeMax = maxAdjustableTokens;

    const summaryResult = {
      productKey: product?.productKey || null,
      productLabel: product?.productLabel || null,
      maxTokens,
      maxOutputTokens,
      modelTheoreticalMaxTokens,
      dynamicDefaultBudget,
      currentClientLimitTokens,
      currentStrategyDefaultBudget,
      effectiveDefaultBudget,
      maxAdjustableTokens,
      rangeMin,
      rangeMax,
      hasMetadata: maxTokens !== null && maxOutputTokens !== null,
      hasPartialMetadata: (maxTokens !== null) !== (maxOutputTokens !== null),
      hasTierVariance,
      tierDetails,
      sources,
      runtimePolicy,
      isDynamicUnlocked,
      formulaNote,
      policyNote
    };
    return capabilitySummaryMemo.set(memoKey, summaryResult);
  }

  function evaluateLimitInput(rawVal, capSummary = null, unlockStatus = null, serviceLimit = null, cloudCodeStatus = null) {
    const rawStr = typeof rawVal === 'number' ? String(rawVal) : String(rawVal ?? '').trim().replace(/[,\s_]/g, '');
    if (!/^\d+$/.test(rawStr)) {
      return { ok: false, reasonCode: 'not_integer', limitTokens: null };
    }
    const num = Number(rawStr);
    if (!Number.isSafeInteger(num) || num <= 0) {
      return { ok: false, reasonCode: 'not_integer', limitTokens: null };
    }
    if (num < DEFAULT_MIN_TOKENS || num > DEFAULT_MAX_TOKENS) {
      return {
        ok: false,
        reasonCode: 'out_of_engineering_range',
        limitTokens: num,
        min: DEFAULT_MIN_TOKENS,
        max: DEFAULT_MAX_TOKENS
      };
    }

    const warnings = [];
    const policy = arguments.length >= 3
      ? resolveRuntimeUnlockPolicy(unlockStatus, cloudCodeStatus, capSummary || null)
      : (capSummary?.runtimePolicy || resolveRuntimeUnlockPolicy(null));
    const modelMaxAllowed = capSummary?.modelTheoreticalMaxTokens ?? null;
    const clientLimit = policy.policyKnown
      ? (policy.currentClientLimitTokens ?? (policy.runtimeMode === 'percent' ? (capSummary?.currentClientLimitTokens ?? null) : null))
      : null;

    let exceedsModelLimit = false;
    const modelCapped = modelMaxAllowed !== null ? Math.min(num, modelMaxAllowed) : num;
    if (modelMaxAllowed !== null && num > modelMaxAllowed) {
      exceedsModelLimit = true;
      warnings.push({
        code: 'exceeds_model_limit',
        limitTokens: num,
        maxAllowed: modelMaxAllowed,
        adoptableTokens: policy.policyKnown && clientLimit !== null
          ? Math.min(modelCapped, clientLimit)
          : (policy.policyKnown ? modelCapped : null)
      });
    }

    let exceedsClientPolicy = false;
    let requiresDynamicUnlock = false;
    if (!policy.policyKnown) {
      warnings.push({
        code: 'unconfirmed_runtime_policy',
        limitTokens: num,
        runtimeState: policy.runtimeState,
        diskMode: policy.diskMode,
        diskLimitTokens: policy.diskLimitTokens
      });
    } else if (clientLimit !== null && num > clientLimit) {
      exceedsClientPolicy = true;
      if (policy.runtimeMode === 'default') {
        requiresDynamicUnlock = true;
        warnings.push({
          code: 'requires_dynamic_unlock',
          limitTokens: num,
          stockCap: clientLimit
        });
      } else if (policy.runtimeMode === 'fixed' || policy.runtimeMode === 'percent') {
        warnings.push({
          code: 'exceeds_fixed_client_limit',
          limitTokens: num,
          fixedCap: clientLimit
        });
      }
    }

    let adoptableTokens = null;
    if (policy.policyKnown) {
      if (policy.runtimeMode === 'dynamic') {
        adoptableTokens = modelCapped;
      } else if (clientLimit !== null) {
        adoptableTokens = Math.min(modelCapped, clientLimit);
      }
    }

    const sLimit = Number(serviceLimit || 0);
    if (sLimit > 0 && num > sLimit) {
      warnings.push({
        code: 'exceeds_service_limit',
        limitTokens: num,
        serviceLimit: sLimit
      });
    }

    if (num < 65536) {
      warnings.push({
        code: 'below_recommended_floor',
        limitTokens: num
      });
    }

    return {
      ok: true,
      limitTokens: num,
      exceedsModelLimit,
      exceedsClientPolicy,
      clientPolicyLimit: clientLimit,
      runtimeState: policy.runtimeState,
      policyKnown: policy.policyKnown,
      adoptableTokens,
      requiresDynamicUnlock,
      warnings
    };
  }

  function projectUnifiedBudgetForProducts(unifiedPref, products = [], unlockStatus = null, modelCapabilitiesById = null, cloudCodeStatus = null) {
    const mode = unifiedPref?.mode || 'default';
    const rawLimit = mode === 'fixed' && Number.isSafeInteger(Number(unifiedPref?.limitTokens))
      ? Number(unifiedPref.limitTokens)
      : null;
    const prodList = Array.isArray(products) ? products : [];
    const capById = modelCapabilitiesById && typeof modelCapabilitiesById === 'object' ? modelCapabilitiesById : null;
    const projMemoKey = `${mode}:${rawLimit ?? ''}|${buildUnlockAndProxySignature(unlockStatus, cloudCodeStatus)}|${prodList.map(p => buildProductMembersSignature(p, capById)).join('||')}`;
    const cachedProj = unifiedProjectionMemo.get(projMemoKey);
    if (cachedProj) return cachedProj;

    const basePolicy = resolveRuntimeUnlockPolicy(unlockStatus, cloudCodeStatus);

    const projectedList = prodList.map(prod => {
      const cap = deriveModelCapabilitySummary(prod, unlockStatus, modelCapabilitiesById, cloudCodeStatus);
      const policy = cap.runtimePolicy || basePolicy;
      const unresolvedOutcome = policy.runtimeState === 'pending_restart'
        ? 'pending_restart_unconfirmed'
        : (policy.runtimeState === 'partial'
          ? 'partial_policy_unconfirmed'
          : (policy.runtimeState === 'runtime_unconfirmed' ? 'runtime_unconfirmed' : 'unknown_policy'));
      const modelCap = policy.policySource === 'cloudcode_proxy' && cap.dynamicDefaultBudget !== null
        ? cap.dynamicDefaultBudget
        : cap.modelTheoreticalMaxTokens;
      const clientCap = policy.policyKnown ? cap.currentClientLimitTokens : null;

      if (mode === 'default') {
        if (!policy.policyKnown) {
          return {
            productKey: prod.productKey,
            productLabel: prod.productLabel,
            vendor: prod.vendor,
            capability: cap,
            outcome: unresolvedOutcome,
            projectedTokens: null
          };
        }
        return {
          productKey: prod.productKey,
          productLabel: prod.productLabel,
          vendor: prod.vendor,
          capability: cap,
          outcome: 'client_default',
          projectedTokens: cap.effectiveDefaultBudget
        };
      }

      if (mode === 'dynamic') {
        if (!policy.policyKnown) {
          return {
            productKey: prod.productKey,
            productLabel: prod.productLabel,
            vendor: prod.vendor,
            capability: cap,
            outcome: unresolvedOutcome,
            projectedTokens: null
          };
        }
        if (policy.runtimeMode === 'default' || policy.runtimeMode === 'fixed' || policy.runtimeMode === 'percent') {
          if (policy.runtimeMode === 'percent' && clientCap === null) {
            return {
              productKey: prod.productKey,
              productLabel: prod.productLabel,
              vendor: prod.vendor,
              capability: cap,
              outcome: 'unknown_cap',
              projectedTokens: null
            };
          }
          return {
            productKey: prod.productKey,
            productLabel: prod.productLabel,
            vendor: prod.vendor,
            capability: cap,
            outcome: 'clamped_by_client_policy',
            clientLimitTokens: clientCap,
            projectedTokens: cap.effectiveDefaultBudget
          };
        }
        if (cap.dynamicDefaultBudget === null) {
          return {
            productKey: prod.productKey,
            productLabel: prod.productLabel,
            vendor: prod.vendor,
            capability: cap,
            outcome: 'unknown_cap',
            projectedTokens: null
          };
        }
        return {
          productKey: prod.productKey,
          productLabel: prod.productLabel,
          vendor: prod.vendor,
          capability: cap,
          outcome: 'dynamic_follow',
          projectedTokens: cap.dynamicDefaultBudget
        };
      }

      if (!rawLimit) {
        return {
          productKey: prod.productKey,
          productLabel: prod.productLabel,
          vendor: prod.vendor,
          capability: cap,
          outcome: 'invalid_target',
          projectedTokens: null
        };
      }

      if (!policy.policyKnown) {
        return {
          productKey: prod.productKey,
          productLabel: prod.productLabel,
          vendor: prod.vendor,
          capability: cap,
          outcome: unresolvedOutcome,
          targetTokens: rawLimit,
          exceedsModelLimit: modelCap !== null && rawLimit > modelCap,
          projectedTokens: null
        };
      }

      if (policy.runtimeMode === 'dynamic') {
        if (modelCap === null) {
          return {
            productKey: prod.productKey,
            productLabel: prod.productLabel,
            vendor: prod.vendor,
            capability: cap,
            outcome: 'unknown_cap',
            targetTokens: rawLimit,
            projectedTokens: null
          };
        }
        if (rawLimit > modelCap) {
          return {
            productKey: prod.productKey,
            productLabel: prod.productLabel,
            vendor: prod.vendor,
            capability: cap,
            outcome: 'clamped_to_model_max',
            targetTokens: rawLimit,
            projectedTokens: modelCap
          };
        }
        return {
          productKey: prod.productKey,
          productLabel: prod.productLabel,
          vendor: prod.vendor,
          capability: cap,
          outcome: 'exact',
          targetTokens: rawLimit,
          projectedTokens: rawLimit
        };
      }

      if (modelCap !== null && rawLimit > modelCap) {
        if (clientCap !== null && clientCap < modelCap && rawLimit > clientCap) {
          return {
            productKey: prod.productKey,
            productLabel: prod.productLabel,
            vendor: prod.vendor,
            capability: cap,
            outcome: 'clamped_by_client_policy',
            targetTokens: rawLimit,
            clientLimitTokens: clientCap,
            modelTheoreticalMaxTokens: modelCap,
            projectedTokens: clientCap
          };
        }
        return {
          productKey: prod.productKey,
          productLabel: prod.productLabel,
          vendor: prod.vendor,
          capability: cap,
          outcome: 'clamped_to_model_max',
          targetTokens: rawLimit,
          clientLimitTokens: clientCap,
          projectedTokens: modelCap
        };
      }

      if (clientCap !== null && rawLimit > clientCap) {
        return {
          productKey: prod.productKey,
          productLabel: prod.productLabel,
          vendor: prod.vendor,
          capability: cap,
          outcome: 'exceeds_client_policy',
          targetTokens: rawLimit,
          clientLimitTokens: clientCap,
          modelTheoreticalMaxTokens: modelCap,
          projectedTokens: modelCap !== null ? Math.min(modelCap, clientCap) : clientCap
        };
      }

      if (modelCap === null) {
        return {
          productKey: prod.productKey,
          productLabel: prod.productLabel,
          vendor: prod.vendor,
          capability: cap,
          outcome: 'unknown_cap',
          targetTokens: rawLimit,
          clientLimitTokens: clientCap,
          projectedTokens: null
        };
      }

      return {
        productKey: prod.productKey,
        productLabel: prod.productLabel,
        vendor: prod.vendor,
        capability: cap,
        outcome: 'exact',
        targetTokens: rawLimit,
        clientLimitTokens: clientCap,
        projectedTokens: rawLimit
      };
    });
    return unifiedProjectionMemo.set(projMemoKey, projectedList);
  }

  function matchConfigByCandidate(candidate, knownConfigs) {
    if (!Array.isArray(knownConfigs) || !knownConfigs.length || candidate === null || candidate === undefined) {
      return null;
    }
    if (typeof candidate === 'number') {
      const byValue = knownConfigs.find(c => Number(c?.value) === candidate);
      if (byValue) return byValue;
      const enumName = modelEnumNumberToName(candidate);
      if (enumName) {
        return matchConfigByCandidate(enumName, knownConfigs);
      }
      return null;
    }
    const rawStr = String(candidate).trim();
    if (!rawStr) return null;
    const rawLower = rawStr.toLowerCase();
    const strippedLower = stripModelEnumPrefix(rawStr).toLowerCase();
    return knownConfigs.find(c => {
      const fields = [c?.modelId, c?.model, c?.modelOrAlias?.model, c?.modelOrAlias?.alias, c?.modelAlias, c?.label];
      for (const f of fields) {
        if (f === null || f === undefined) continue;
        const fl = String(f).trim().toLowerCase();
        if (!fl) continue;
        if (fl === rawLower || stripModelEnumPrefix(fl) === strippedLower) return true;
      }
      if (/^\d+$/.test(rawStr) && Number(c?.value) === Number(rawStr)) return true;
      return false;
    }) || null;
  }

  function normalizeResolvedCandidate(rawCandidate, knownConfigs, groupFn, resolveStableFn) {
    if (rawCandidate === null || rawCandidate === undefined) return null;
    const matchedCfg = matchConfigByCandidate(rawCandidate, knownConfigs);
    if (matchedCfg) {
      const mId = matchedCfg.modelId || matchedCfg.model || matchedCfg.modelOrAlias?.model || matchedCfg.label;
      const lbl = matchedCfg.label || matchedCfg.modelDisplayName || mId;
      const g = groupFn({ modelId: mId, label: lbl, modelOrAlias: matchedCfg.modelOrAlias, effort: matchedCfg.effort });
      if (g?.productKey) {
        return {
          productKey: g.productKey,
          productLabel: g.productLabel,
          modelId: (resolveStableFn ? resolveStableFn(matchedCfg, knownConfigs) : null) || String(mId || '').toLowerCase(),
          rawCandidate
        };
      }
    }

    let strVal = null;
    if (typeof rawCandidate === 'number') {
      strVal = modelEnumNumberToName(rawCandidate);
    } else if (typeof rawCandidate === 'string') {
      strVal = rawCandidate.trim();
    }
    if (!strVal) return null;

    const stripped = stripModelEnumPrefix(strVal);
    if (/^PLACEHOLDER_M\d+$/i.test(stripped)) {
      const resolvedPh = resolvePlaceholderFallbackMeta(stripped);
      const canonicalId = resolvedPh?.canonicalId || `model_${stripped.toLowerCase()}`;
      const fallbackMeta = resolvedPh?.meta || null;
      const g = groupFn({
        modelId: canonicalId,
        label: fallbackMeta?.label || canonicalId,
        effort: fallbackMeta?.effort || null
      });
      const isUnresolvedProductKey = (k) => !k || /^product:other:/i.test(String(k));
      const isGenericPlaceholderLabel = (l) => !l || /^(?:model[-_])?placeholder[-_]m\d+$/i.test(String(l));
      const productKey = !isUnresolvedProductKey(g?.productKey)
        ? g.productKey
        : (fallbackMeta?.productKey || g?.productKey || `product:other:${canonicalId}`);
      const productLabel = (!isUnresolvedProductKey(g?.productKey) && !isGenericPlaceholderLabel(g?.productLabel))
        ? g.productLabel
        : (fallbackMeta?.productLabel || g?.productLabel || canonicalId);
      const stableId = resolveStableFn ? resolveStableFn(canonicalId, knownConfigs) : null;
      return {
        productKey,
        productLabel,
        modelId: stableId || canonicalId,
        rawCandidate
      };
    }

    const readable = stripped.includes('_') && stripped === stripped.toUpperCase()
      ? stripped.toLowerCase().replace(/_/g, '-')
      : stripped;
    const g = groupFn({ modelId: readable, label: readable });
    if (!g?.productKey) return null;
    return {
      productKey: g.productKey,
      productLabel: g.productLabel,
      modelId: (resolveStableFn ? resolveStableFn(readable, knownConfigs) : null) || readable.toLowerCase(),
      rawCandidate
    };
  }

  function resolveRequestModel(requestOrProtoMeta, options = {}) {
    if (!requestOrProtoMeta || typeof requestOrProtoMeta !== 'object') {
      return { resolved: false, reason: 'invalid_payload', cascadeId: null };
    }

    const knownConfigs = Array.isArray(options.knownConfigs) ? options.knownConfigs : [];
    const bindings = options.verifiedConversationBindings || {};
    const groupFn = typeof options.groupProduct === 'function'
      ? options.groupProduct
      : (input) => {
        const s = String(input?.label || input?.modelId || 'unknown').trim();
        const low = s.toLowerCase().replace(/[^a-z0-9.\u4e00-\u9fa5]+/g, '-').replace(/^-+|-+$/g, '');
        return { productKey: `product:other:${low || 'unknown'}`, productLabel: s, vendor: '其他', effort: null };
      };
    const resolveStableFn = typeof options.resolveStableModelId === 'function' ? options.resolveStableModelId : null;

    if (options.isProtoMeta) {
      const cascadeId = requestOrProtoMeta.cascadeId || null;
      const candidates = [
        { source: 'customModelInfoOverride', value: requestOrProtoMeta.customModelOverrideRaw },
        { source: 'modelName', value: requestOrProtoMeta.modelName },
        { source: 'requestedModel', value: requestOrProtoMeta.requestedModelEnum },
        { source: 'planModel', value: requestOrProtoMeta.planModelEnum }
      ];
      for (const c of candidates) {
        if (c.value === null || c.value === undefined || c.value === 0 || c.value === '') continue;
        const norm = normalizeResolvedCandidate(c.value, knownConfigs, groupFn, resolveStableFn);
        if (norm) return { resolved: true, source: `proto_${c.source}`, cascadeId, ...norm };
      }
      if (cascadeId && bindings[cascadeId]?.productKey) {
        return {
          resolved: true,
          source: 'verified_conversation_binding',
          cascadeId,
          productKey: bindings[cascadeId].productKey,
          productLabel: bindings[cascadeId].productLabel || bindings[cascadeId].productKey,
          modelId: bindings[cascadeId].modelId || bindings[cascadeId].productKey
        };
      }
      return { resolved: false, reason: 'unidentifiable_request_model', cascadeId };
    }

    const payload = requestOrProtoMeta;
    const cascadeId = payload.cascadeId || payload.cascade_id || null;
    const cfg = payload.cascadeConfig || payload.cascade_config || {};
    const planner = cfg.plannerConfig || cfg.planner_config || payload.plannerConfig || payload.planner_config || {};

    const override = planner.customModelInfoOverride || planner.custom_model_info_override || {};
    const reqModelObj = planner.requestedModel || planner.requested_model || {};
    const candidates = [
      { source: 'customModelInfoOverride', value: override.model || override.modelId || override.label },
      { source: 'modelName', value: planner.modelName || planner.model_name },
      { source: 'requestedModel', value: reqModelObj.model || reqModelObj.alias || (reqModelObj.choice?.case ? reqModelObj.choice.value : null) },
      { source: 'planModel', value: planner.planModel ?? planner.plan_model }
    ];

    for (const c of candidates) {
      if (c.value === null || c.value === undefined || c.value === 0 || c.value === '') continue;
      const norm = normalizeResolvedCandidate(c.value, knownConfigs, groupFn, resolveStableFn);
      if (norm) return { resolved: true, source: c.source, cascadeId, ...norm };
    }

    if (cascadeId && bindings[cascadeId]?.productKey) {
      return {
        resolved: true,
        source: 'verified_conversation_binding',
        cascadeId,
        productKey: bindings[cascadeId].productKey,
        productLabel: bindings[cascadeId].productLabel || bindings[cascadeId].productKey,
        modelId: bindings[cascadeId].modelId || bindings[cascadeId].productKey
      };
    }

    return { resolved: false, reason: 'unidentifiable_request_model', cascadeId };
  }

  function findPreferenceForProduct(productKey, contextPreferencesMap) {
    if (!productKey || !contextPreferencesMap || typeof contextPreferencesMap !== 'object') return null;
    if (contextPreferencesMap[productKey]) return contextPreferencesMap[productKey];
    const pSlug = String(productKey).replace(/^product:[^:]+:/, '').toLowerCase();
    for (const [k, pref] of Object.entries(contextPreferencesMap)) {
      if (!pref) continue;
      const kSlug = String(k).replace(/^product:[^:]+:/, '').toLowerCase();
      if (kSlug && kSlug === pSlug) return pref;
    }
    return null;
  }

  function resolveBudgetPolicy(options = {}) {
    const scopeMode = options.scopeMode === 'per_model' ? 'per_model' : 'unified';
    const pref = scopeMode === 'unified'
      ? (options.unifiedPreference || { mode: 'default', limitTokens: null })
      : findPreferenceForProduct(options.productKey, options.contextPreferencesMap);
    if (!pref) {
      return { mode: 'default', limitTokens: null, hasExplicitPref: false };
    }
    const mode = pref.mode === 'fixed' || pref.mode === 'dynamic' ? pref.mode : 'default';
    if (mode === 'fixed') {
      const limit = Number(pref.limitTokens);
      const minTokens = Number(options.minTokens || DEFAULT_MIN_TOKENS);
      const maxTokens = Number(options.maxTokens || DEFAULT_MAX_TOKENS);
      if (Number.isSafeInteger(limit) && limit >= minTokens && limit <= maxTokens) {
        return { mode: 'fixed', limitTokens: limit, hasExplicitPref: true };
      }
      return { mode: 'invalid_fixed', limitTokens: limit, hasExplicitPref: true };
    }
    return { mode, limitTokens: null, hasExplicitPref: true };
  }

  function applyBudgetPolicyToObject(payload, policy) {
    if (!payload || typeof payload !== 'object' || !policy) {
      return { modified: false, appliedMode: 'passthrough', sentLimitTokens: null };
    }

    const usesProtoBufTypeName = Boolean(
      payload.$typeName
      || payload.cascadeConfig?.$typeName
      || payload.cascadeConfig?.plannerConfig?.$typeName
      || payload.cascadeConfig?.checkpointConfig?.$typeName
    );
    const isSnake = Boolean(payload.cascade_config && !payload.cascadeConfig);

    if (policy.mode === 'fixed' && Number.isSafeInteger(policy.limitTokens)) {
      if (isSnake) {
        payload.cascade_config = payload.cascade_config || {};
        payload.cascade_config.checkpoint_config = payload.cascade_config.checkpoint_config || {};
        payload.cascade_config.checkpoint_config.max_token_limit = policy.limitTokens;
      } else {
        if (!payload.cascadeConfig) {
          payload.cascadeConfig = usesProtoBufTypeName
            ? { $typeName: 'exa.cortex_pb.CascadeConfig', dynamicWorkspaceUris: [] }
            : {};
        } else if (usesProtoBufTypeName && !Array.isArray(payload.cascadeConfig.dynamicWorkspaceUris)) {
          payload.cascadeConfig.dynamicWorkspaceUris = [];
        }
        if (!payload.cascadeConfig.checkpointConfig) {
          payload.cascadeConfig.checkpointConfig = usesProtoBufTypeName
            ? {
              $typeName: 'exa.cortex_pb.CheckpointConfig',
              tokenThreshold: 0,
              maxOverheadRatio: 0,
              movingWindowSize: 0,
              maxTokenLimit: policy.limitTokens,
              checkpointModel: 0,
              maxOutputTokens: 0,
              maxUserRequests: 0,
              maxUserRequestBytes: 0,
              maxSubagentSnapshots: 0,
              strategy: 0,
              disableIntentOnlyCheckpoint: false,
              maxArtifactSectionBytes: 0
            }
            : {};
        } else if (usesProtoBufTypeName && !payload.cascadeConfig.checkpointConfig.$typeName) {
          const ck = payload.cascadeConfig.checkpointConfig;
          ck.$typeName = 'exa.cortex_pb.CheckpointConfig';
          if (ck.tokenThreshold === undefined) ck.tokenThreshold = 0;
          if (ck.maxOverheadRatio === undefined) ck.maxOverheadRatio = 0;
          if (ck.movingWindowSize === undefined) ck.movingWindowSize = 0;
          if (ck.checkpointModel === undefined) ck.checkpointModel = 0;
          if (ck.maxOutputTokens === undefined) ck.maxOutputTokens = 0;
          if (ck.maxUserRequests === undefined) ck.maxUserRequests = 0;
          if (ck.maxUserRequestBytes === undefined) ck.maxUserRequestBytes = 0;
          if (ck.maxSubagentSnapshots === undefined) ck.maxSubagentSnapshots = 0;
          if (ck.strategy === undefined) ck.strategy = 0;
          if (ck.disableIntentOnlyCheckpoint === undefined) ck.disableIntentOnlyCheckpoint = false;
          if (ck.maxArtifactSectionBytes === undefined) ck.maxArtifactSectionBytes = 0;
        }
        payload.cascadeConfig.checkpointConfig.maxTokenLimit = policy.limitTokens;
      }
      return { modified: true, appliedMode: 'fixed', sentLimitTokens: policy.limitTokens };
    }

    let cleared = false;
    if (payload.cascadeConfig?.checkpointConfig && payload.cascadeConfig.checkpointConfig.maxTokenLimit !== undefined) {
      delete payload.cascadeConfig.checkpointConfig.maxTokenLimit;
      cleared = true;
    }
    if (payload.cascade_config?.checkpoint_config && payload.cascade_config.checkpoint_config.max_token_limit !== undefined) {
      delete payload.cascade_config.checkpoint_config.max_token_limit;
      cleared = true;
    }
    return {
      modified: cleared,
      appliedMode: policy.mode === 'dynamic' ? 'dynamic' : 'default',
      sentLimitTokens: null
    };
  }

  function transformOutgoingSendRequest(input, context = {}) {
    const channel = context.channel || 'http';
    const urlOrProcedure = context.urlOrProcedure || '';

    if (channel !== 'ws_frame' && urlOrProcedure && !isTargetBudgetRpc(urlOrProcedure)) {
      return { handled: false, passthrough: true, reason: 'non_target_rpc' };
    }

    if (channel === 'client_object') {
      if (!input || typeof input !== 'object') {
        return { handled: false, passthrough: true, reason: 'invalid_client_request' };
      }
      const resolved = resolveRequestModel(input, context);
      const scopeMode = context.scopeMode === 'per_model' ? 'per_model' : 'unified';
      if (!resolved.resolved && scopeMode !== 'unified') {
        return {
          handled: true,
          passthrough: true,
          modified: false,
          uninjectable: true,
          reason: resolved.reason || 'unidentifiable_request_model',
          cascadeId: resolved.cascadeId || null,
          productKey: null
        };
      }
      const policy = resolveBudgetPolicy({
        scopeMode,
        unifiedPreference: context.unifiedPreference,
        contextPreferencesMap: context.contextPreferencesMap,
        productKey: resolved.productKey,
        minTokens: context.minTokens,
        maxTokens: context.maxTokens
      });
      if (policy.mode === 'invalid_fixed') {
        return {
          handled: true,
          passthrough: true,
          modified: false,
          uninjectable: true,
          reason: 'invalid_fixed_limit',
          cascadeId: resolved.cascadeId || null,
          productKey: resolved.productKey || null
        };
      }
      const applied = applyBudgetPolicyToObject(input, policy);
      return {
        handled: true,
        passthrough: policy.mode === 'default' && !applied.modified,
        modified: applied.modified,
        uninjectable: false,
        channel,
        cascadeId: resolved.cascadeId || input.cascadeId || input.cascade_id || null,
        productKey: resolved.productKey || (scopeMode === 'unified' ? '__unified__' : null),
        productLabel: resolved.productLabel || null,
        modelId: resolved.modelId || null,
        modelSource: resolved.source || null,
        scopeMode,
        targetMode: policy.mode,
        targetLimitTokens: policy.limitTokens,
        sentMode: applied.appliedMode,
        sentLimitTokens: applied.sentLimitTokens,
        output: input
      };
    }

    const unpacked = unpackTransportPayload(input, { channel, urlOrProcedure, contentType: context.contentType });
    if (!unpacked) {
      return { handled: false, passthrough: true, reason: 'unrecognized_body' };
    }

    if (channel === 'ws_frame') {
      if (!unpacked.procedure || !isTargetBudgetRpc(unpacked.procedure)) {
        return { handled: false, passthrough: true, reason: 'non_target_ws_procedure' };
      }
    }

    if (unpacked.uninjectableReason) {
      return {
        handled: true,
        passthrough: true,
        modified: false,
        uninjectable: true,
        reason: unpacked.uninjectableReason,
        channel,
        cascadeId: null,
        productKey: null
      };
    }

    const isProto = unpacked.format === 'connect_proto_envelope' || unpacked.format === 'raw_binary_proto';
    const resolved = isProto
      ? resolveRequestModel(unpacked.protoMeta, { ...context, isProtoMeta: true })
      : resolveRequestModel(unpacked.payload, { ...context, isProtoMeta: false });

    const scopeMode = context.scopeMode === 'per_model' ? 'per_model' : 'unified';
    if (!resolved.resolved && scopeMode !== 'unified') {
      return {
        handled: true,
        passthrough: true,
        modified: false,
        uninjectable: true,
        reason: resolved.reason || 'unidentifiable_request_model',
        channel,
        cascadeId: resolved.cascadeId || null,
        productKey: null
      };
    }

    const policy = resolveBudgetPolicy({
      scopeMode,
      unifiedPreference: context.unifiedPreference,
      contextPreferencesMap: context.contextPreferencesMap,
      productKey: resolved.productKey,
      minTokens: context.minTokens,
      maxTokens: context.maxTokens
    });
    if (policy.mode === 'invalid_fixed') {
      return {
        handled: true,
        passthrough: true,
        modified: false,
        uninjectable: true,
        reason: 'invalid_fixed_limit',
        channel,
        cascadeId: resolved.cascadeId || null,
        productKey: resolved.productKey || null
      };
    }

    if (isProto) {
      const srcBytes = unpacked.format === 'connect_proto_envelope' ? unpacked.rawInner : unpacked.rawBytes;
      const hadExisting = unpacked.protoMeta?.existingMaxTokenLimit !== null && unpacked.protoMeta?.existingMaxTokenLimit !== undefined;
      let nextProtoBytes = srcBytes;
      let modified = false;
      if (policy.mode === 'fixed') {
        nextProtoBytes = rewriteProtoSendMessageCheckpointLimit(srcBytes, { mode: 'fixed', limitTokens: policy.limitTokens });
        modified = true;
      } else if (hadExisting) {
        nextProtoBytes = rewriteProtoSendMessageCheckpointLimit(srcBytes, { mode: policy.mode, limitTokens: null });
        modified = true;
      }
      const packed = modified ? packTransportPayload(unpacked, nextProtoBytes) : input;
      return {
        handled: true,
        passthrough: !modified,
        modified,
        uninjectable: false,
        channel,
        format: unpacked.format,
        cascadeId: resolved.cascadeId || null,
        productKey: resolved.productKey || (scopeMode === 'unified' ? '__unified__' : null),
        productLabel: resolved.productLabel || null,
        modelId: resolved.modelId || null,
        modelSource: resolved.source || null,
        scopeMode,
        targetMode: policy.mode,
        targetLimitTokens: policy.limitTokens,
        sentMode: policy.mode === 'fixed' ? 'fixed' : (policy.mode === 'dynamic' ? 'dynamic' : 'default'),
        sentLimitTokens: policy.mode === 'fixed' ? policy.limitTokens : null,
        output: packed || input
      };
    }

    const applied = applyBudgetPolicyToObject(unpacked.payload, policy);
    const packed = applied.modified ? packTransportPayload(unpacked, unpacked.payload) : input;
    return {
      handled: true,
      passthrough: !applied.modified,
      modified: Boolean(applied.modified && packed),
      uninjectable: false,
      channel,
      format: unpacked.format,
      cascadeId: resolved.cascadeId || unpacked.payload?.cascadeId || unpacked.payload?.cascade_id || null,
      productKey: resolved.productKey || (scopeMode === 'unified' ? '__unified__' : null),
      productLabel: resolved.productLabel || null,
      modelId: resolved.modelId || null,
      modelSource: resolved.source || null,
      scopeMode,
      targetMode: policy.mode,
      targetLimitTokens: policy.limitTokens,
      sentMode: applied.appliedMode,
      sentLimitTokens: applied.sentLimitTokens,
      output: packed || input
    };
  }

  function makeScopeKey(convoId, productKey) {
    return `${convoId || '__no_conv__'}::${productKey || '__no_product__'}`;
  }

  function createContextBudgetTracker(options = {}) {
    const confirmTimeoutMs = Number(options.confirmTimeoutMs || DEFAULT_CONFIRM_TIMEOUT_MS);
    const maxScopeEntries = Math.max(16, Number(options.maxScopeEntries) || 256);
    const nowFn = typeof options.now === 'function' ? options.now : () => Date.now();
    let seqCounter = 0;

    const dispatchesByScope = new Map();
    const dispatchesById = new Map();
    const dispatchesByProduct = new Map();
    const observationsByScope = new Map();
    const verifiedConversationBindings = Object.create(null);
    const bindingOrder = new Map();

    function lruGet(map, key) {
      if (!map.has(key)) return undefined;
      const val = map.get(key);
      map.delete(key);
      map.set(key, val);
      return val;
    }

    function lruSet(map, key, val) {
      if (map.has(key)) map.delete(key);
      map.set(key, val);
      while (map.size > maxScopeEntries) {
        const oldestKey = map.keys().next().value;
        if (oldestKey === undefined) break;
        map.delete(oldestKey);
      }
      return val;
    }

    function recordConversationBinding(convoId, binding) {
      if (!convoId || !binding?.productKey) return;
      verifiedConversationBindings[convoId] = {
        productKey: binding.productKey,
        productLabel: binding.productLabel || binding.productKey,
        modelId: binding.modelId || binding.productKey,
        updatedAt: nowFn()
      };
      if (bindingOrder.has(convoId)) bindingOrder.delete(convoId);
      bindingOrder.set(convoId, true);
      while (bindingOrder.size > maxScopeEntries) {
        const oldestConv = bindingOrder.keys().next().value;
        if (oldestConv === undefined) break;
        bindingOrder.delete(oldestConv);
        delete verifiedConversationBindings[oldestConv];
      }
    }

    function getBaselineForScope(convoId, productKey) {
      const obs = lruGet(observationsByScope, makeScopeKey(convoId, productKey));
      if (!obs) return { callId: null, stepCount: -1, obsTs: 0 };
      return {
        callId: obs.callId || null,
        stepCount: Number.isFinite(obs.stepCount) ? obs.stepCount : -1,
        obsTs: Number(obs.ts || 0)
      };
    }

    function beginDispatch(info = {}) {
      const seq = ++seqCounter;
      const timestamp = Number(info.timestamp || nowFn());
      const convoId = info.cascadeId || info.convoId || null;
      const productKey = info.productKey || null;
      const dispatchId = `disp_${seq}_${timestamp}`;

      if (convoId && productKey && productKey !== '__unified__') {
        recordConversationBinding(convoId, {
          productKey,
          productLabel: info.productLabel,
          modelId: info.modelId
        });
      }

      const baseline = getBaselineForScope(convoId, productKey);
      const sanitizedPrefSnapshot = info.prefSnapshot && typeof info.prefSnapshot === 'object'
        ? {
          mode: info.prefSnapshot.mode || 'default',
          limitTokens: info.prefSnapshot.mode === 'fixed' && Number.isSafeInteger(Number(info.prefSnapshot.limitTokens))
            ? Number(info.prefSnapshot.limitTokens)
            : null
        }
        : {
          mode: info.targetMode || 'default',
          limitTokens: info.targetLimitTokens ?? null
        };
      const record = {
        dispatchId,
        seq,
        cascadeId: convoId,
        convoId,
        productKey,
        modelId: info.modelId || null,
        scopeMode: info.scopeMode || 'per_model',
        prefSnapshot: sanitizedPrefSnapshot,
        targetMode: info.targetMode || 'default',
        targetLimitTokens: info.targetLimitTokens ?? null,
        sentMode: info.sentMode || info.targetMode || 'default',
        sentLimitTokens: info.sentLimitTokens ?? null,
        channel: info.channel || 'http',
        transport: info.channel || 'http',
        status: info.status || 'dispatched',
        errorMessage: info.errorMessage ? String(info.errorMessage).slice(0, 160) : null,
        reason: info.reason || null,
        baselineCallId: baseline.callId,
        baselineStepCount: baseline.stepCount,
        baselineObsTs: baseline.obsTs,
        timestamp
      };

      const sKey = makeScopeKey(convoId, productKey);
      lruSet(dispatchesByScope, sKey, record);
      lruSet(dispatchesById, dispatchId, record);
      if (productKey && productKey !== '__unified__') {
        lruSet(dispatchesByProduct, productKey, record);
      }
      return record;
    }

    function updateDispatchStatus(dispatchId, patch = {}) {
      const rec = lruGet(dispatchesById, dispatchId);
      if (!rec) return null;
      Object.assign(rec, patch);
      return rec;
    }

    function recordObservation(obsInput = {}) {
      const convoId = obsInput.convoId || obsInput.cascadeId || null;
      const productKey = obsInput.productKey || null;
      if (!productKey) return null;

      const sKey = makeScopeKey(convoId, productKey);
      const prev = lruGet(observationsByScope, sKey);
      const budget = Number(obsInput.budget || 0);
      const serviceLimit = Number(obsInput.serviceLimit || 0);
      const modelHardLimit = Number(obsInput.modelHardLimit || 0);
      const callId = obsInput.callId || null;
      const stepCount = Number.isFinite(Number(obsInput.stepCount)) ? Number(obsInput.stepCount) : -1;
      const explicitTs = Number(obsInput.ts || 0);

      const sameCall = callId ? prev?.callId === callId : prev?.callId === null;
      const sameStep = stepCount === prev?.stepCount;
      const downgradedMissingCall = Boolean(
        prev &&
        !callId &&
        prev.callId &&
        (stepCount < 0 || prev.stepCount < 0 || stepCount <= prev.stepCount)
      );
      const isSameSnapshot = Boolean(
        prev &&
        prev.budget === budget &&
        prev.serviceLimit === serviceLimit &&
        prev.modelHardLimit === modelHardLimit &&
        (
          (sameCall && sameStep && (!explicitTs || callId !== null || stepCount >= 0 || explicitTs <= prev.ts)) ||
          downgradedMissingCall
        )
      );

      if (isSameSnapshot) {
        return prev;
      }

      const nextTs = explicitTs > 0 ? explicitTs : nowFn();
      const next = {
        convoId,
        productKey,
        modelId: obsInput.modelId || prev?.modelId || null,
        modelLabel: obsInput.modelLabel || prev?.modelLabel || null,
        effort: obsInput.effort || prev?.effort || null,
        budget,
        serviceLimit,
        modelHardLimit,
        callId,
        stepCount,
        ts: nextTs
      };
      lruSet(observationsByScope, sKey, next);

      if (convoId && productKey !== '__unified__') {
        recordConversationBinding(convoId, {
          productKey,
          productLabel: next.modelLabel,
          modelId: next.modelId
        });
      }
      return next;
    }

    function getScopedObservation(convoId, productKey) {
      if (!productKey) return null;
      if (convoId) {
        return lruGet(observationsByScope, makeScopeKey(convoId, productKey)) || null;
      }
      let latest = null;
      for (const obs of observationsByScope.values()) {
        if (obs.productKey === productKey && (!latest || obs.ts > latest.ts)) {
          latest = obs;
        }
      }
      return latest;
    }

    function getScopedDispatch(convoId, productKey, scopeMode = 'per_model') {
      if (convoId) {
        const direct = lruGet(dispatchesByScope, makeScopeKey(convoId, productKey));
        if (direct) return direct;
        if (scopeMode === 'unified') {
          const unifiedRec = lruGet(dispatchesByScope, makeScopeKey(convoId, '__unified__'));
          if (unifiedRec) return unifiedRec;
        }
        return null;
      }
      if (productKey && dispatchesByProduct.has(productKey)) {
        return lruGet(dispatchesByProduct, productKey);
      }
      return null;
    }

    function isPostDispatchObservation(dispatch, obs) {
      if (!dispatch || !obs) return false;
      if (dispatch.convoId && obs.convoId && dispatch.convoId !== obs.convoId) return false;
      if (obs.ts < dispatch.timestamp) return false;
      const changedCall = Boolean(obs.callId && obs.callId !== dispatch.baselineCallId);
      const advancedStep = obs.stepCount >= 0 && obs.stepCount > dispatch.baselineStepCount;
      if (changedCall || advancedStep) return true;
      if (obs.callId && dispatch.baselineCallId && obs.callId === dispatch.baselineCallId) {
        return false;
      }
      if (dispatch.baselineStepCount >= 0 && obs.stepCount >= 0 && obs.stepCount <= dispatch.baselineStepCount) {
        return false;
      }
      return obs.ts > dispatch.baselineObsTs;
    }

    function evaluateStatus(params = {}) {
      const product = params.product || null;
      const scopeMode = params.scopeMode === 'per_model' ? 'per_model' : 'unified';
      const activePref = params.pref || { mode: 'default', limitTokens: null };
      const activeConvId = params.activeConvId || null;
      const now = Number(params.now || nowFn());

      if (!product) {
        return {
          status: 'unconfirmed',
          convoId: activeConvId || '—',
          targetMode: activePref?.mode || 'default',
          targetLimit: activePref?.mode === 'fixed' ? Number(activePref?.limitTokens) : null,
          dispatched: null,
          observation: null,
          diagnosisCode: 'missing_product'
        };
      }

      const targetMode = activePref?.mode || 'default';
      const targetLimit = targetMode === 'fixed' && Number.isSafeInteger(Number(activePref?.limitTokens))
        ? Number(activePref.limitTokens)
        : null;

      const rawDispatched = getScopedDispatch(activeConvId, product.productKey, scopeMode);
      const obs = getScopedObservation(activeConvId || rawDispatched?.convoId || null, product.productKey);
      const obsBudget = Number(obs?.budget || 0);
      const serviceLimit = Number(obs?.serviceLimit || 0);
      const modelHardLimit = Number(params.modelHardLimit || obs?.modelHardLimit || 0);

      const matchesCurrentTarget = Boolean(
        rawDispatched &&
        rawDispatched.targetMode === targetMode &&
        (targetMode !== 'fixed' || rawDispatched.targetLimitTokens === targetLimit)
      );
      const dispatched = matchesCurrentTarget ? rawDispatched : null;
      const effectiveConvoId = dispatched?.convoId || obs?.convoId || activeConvId || '—';

      if (!dispatched) {
        if (targetMode === 'default') {
          return {
            status: 'default',
            convoId: effectiveConvoId,
            targetMode,
            targetLimit: null,
            dispatched: null,
            observation: obs,
            diagnosisCode: 'default_pending_dispatch'
          };
        }
        return {
          status: 'saved_pending_dispatch',
          convoId: effectiveConvoId,
          targetMode,
          targetLimit,
          dispatched: null,
          observation: obs,
          diagnosisCode: 'awaiting_next_send'
        };
      }

      if (dispatched.status === 'send_failed') {
        return {
          status: 'send_failed',
          convoId: effectiveConvoId,
          targetMode,
          targetLimit,
          dispatched,
          observation: obs,
          diagnosisCode: 'dispatch_failed',
          errorMessage: dispatched.errorMessage || '请求发送失败'
        };
      }
      if (dispatched.status === 'aborted') {
        return {
          status: 'aborted',
          convoId: effectiveConvoId,
          targetMode,
          targetLimit,
          dispatched,
          observation: obs,
          diagnosisCode: 'dispatch_aborted'
        };
      }
      if (dispatched.status === 'uninjectable') {
        return {
          status: 'uninjectable',
          convoId: effectiveConvoId,
          targetMode,
          targetLimit,
          dispatched,
          observation: obs,
          diagnosisCode: dispatched.reason || 'uninjectable'
        };
      }

      const hasPostObs = isPostDispatchObservation(dispatched, obs);
      if (!hasPostObs || obsBudget <= 0) {
        if (now - dispatched.timestamp > confirmTimeoutMs) {
          return {
            status: 'timeout_unconfirmed',
            convoId: effectiveConvoId,
            targetMode,
            targetLimit,
            dispatched,
            observation: obs,
            diagnosisCode: 'confirm_timeout'
          };
        }
        return {
          status: 'dispatched_pending_confirm',
          convoId: effectiveConvoId,
          targetMode,
          targetLimit,
          dispatched,
          observation: obs,
          diagnosisCode: 'awaiting_backend_obs'
        };
      }

      if (targetMode === 'default') {
        return {
          status: 'default',
          convoId: effectiveConvoId,
          targetMode,
          targetLimit: null,
          dispatched,
          observation: obs,
          diagnosisCode: 'default_confirmed'
        };
      }

      if (targetMode === 'dynamic') {
        return {
          status: 'confirmed',
          convoId: effectiveConvoId,
          targetMode,
          targetLimit: null,
          dispatched,
          observation: obs,
          diagnosisCode: 'dynamic_observed'
        };
      }

      if (obsBudget === targetLimit) {
        return {
          status: 'confirmed',
          convoId: effectiveConvoId,
          targetMode,
          targetLimit,
          dispatched,
          observation: obs,
          diagnosisCode: 'exact_match'
        };
      }

      const knownCap = (serviceLimit > 0 ? serviceLimit : 0) || (modelHardLimit > 0 ? modelHardLimit : 0);
      if (knownCap > 0 && targetLimit > knownCap && obsBudget <= knownCap) {
        return {
          status: 'clamped_by_model_limit',
          convoId: effectiveConvoId,
          targetMode,
          targetLimit,
          knownCap,
          dispatched,
          observation: obs,
          diagnosisCode: 'server_or_model_cap'
        };
      }

      return {
        status: 'mismatch',
        convoId: effectiveConvoId,
        targetMode,
        targetLimit,
        dispatched,
        observation: obs,
        diagnosisCode: 'budget_mismatch_unknown_reason'
      };
    }

    function clearConversation(convoId) {
      if (!convoId) return;
      for (const k of Array.from(dispatchesByScope.keys())) {
        if (k.startsWith(`${convoId}::`)) dispatchesByScope.delete(k);
      }
      for (const k of Array.from(observationsByScope.keys())) {
        if (k.startsWith(`${convoId}::`)) observationsByScope.delete(k);
      }
      bindingOrder.delete(convoId);
      delete verifiedConversationBindings[convoId];
    }

    function getTrackerStats() {
      return {
        maxScopeEntries,
        dispatchesByScopeSize: dispatchesByScope.size,
        dispatchesByIdSize: dispatchesById.size,
        dispatchesByProductSize: dispatchesByProduct.size,
        observationsByScopeSize: observationsByScope.size,
        verifiedBindingsSize: bindingOrder.size
      };
    }

    function exportAllObservationsByProduct() {
      const out = {};
      for (const obs of observationsByScope.values()) {
        if (!obs.productKey) continue;
        const prev = out[obs.productKey];
        if (!prev || obs.ts > prev.ts) out[obs.productKey] = obs;
      }
      return out;
    }

    function exportDiagnosticTraces() {
      return Array.from(dispatchesById.values()).map(rec => {
        const obs = getScopedObservation(rec.convoId, rec.productKey);
        const postMatched = obs && isPostDispatchObservation(rec, obs);
        return {
          dispatchSeq: rec.seq,
          dispatchId: rec.dispatchId,
          convoId: rec.convoId || null,
          productKey: rec.productKey || null,
          modelId: rec.modelId || null,
          scopeMode: rec.scopeMode,
          prefSnapshot: rec.prefSnapshot || null,
          sentMode: rec.sentMode,
          sentLimitTokens: rec.sentLimitTokens,
          transport: rec.transport || rec.channel || null,
          status: rec.status,
          observedBudget: postMatched ? (obs.budget || null) : null,
          observedAt: postMatched ? (obs.ts || null) : null,
          timestamp: rec.timestamp
        };
      });
    }

    return {
      beginDispatch,
      updateDispatchStatus,
      recordObservation,
      recordConversationBinding,
      getScopedDispatch,
      getScopedObservation,
      evaluateStatus,
      clearConversation,
      exportAllObservationsByProduct,
      exportDiagnosticTraces,
      getTrackerStats,
      verifiedConversationBindings
    };
  }

  const api = {
    DEFAULT_MIN_TOKENS,
    DEFAULT_MAX_TOKENS,
    STOCK_DEFAULT_CLAMP_TOKENS,
    DEFAULT_CONFIRM_TIMEOUT_MS,
    STATIC_MODEL_ENUM_MAP,
    PLACEHOLDER_M_FALLBACK_MAP,
    stripModelEnumPrefix,
    modelEnumNumberToName,
    isTargetBudgetRpc,
    readVarint,
    writeVarint,
    encodeVarintField,
    encodeLengthDelimitedField,
    parseProtoFields,
    extractProtoSendMessageMetadata,
    rewriteProtoSendMessageCheckpointLimit,
    unpackTransportPayload,
    packTransportPayload,
    parseCloudCodeOverrideSpec,
    resolveCloudCodeOverrideForProduct,
    resolveRuntimeUnlockPolicy,
    buildBudgetBucketSignature,
    computeBudgetBuckets,
    getBudgetBucketCacheStats,
    clearBudgetBucketCache,
    deriveModelCapabilitySummary,
    evaluateLimitInput,
    projectUnifiedBudgetForProducts,
    resolveRequestModel,
    findPreferenceForProduct,
    resolveBudgetPolicy,
    applyBudgetPolicyToObject,
    transformOutgoingSendRequest,
    createContextBudgetTracker
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.__AGContextBudgetEngine = api;
  }
})(globalThis);
