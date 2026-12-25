'use strict';
const { createHash } = require('node:crypto');
const { once } = require('node:events');
const { StringDecoder } = require('node:string_decoder');

const DEFAULT_SSE_KEEPALIVE_INTERVAL_MS = 15000;
const MAX_SSE_EVENT_BYTES = 16 * 1024 * 1024;
const MAX_PROVIDER_ERROR_BODY_BYTES = 4096;
const PROVIDER_ERROR_READ_TIMEOUT_MS = 1000;
const DANGEROUS_USAGE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeProviderErrorSummary(rawText, secretKey = '') {
  let text = String(rawText || '');
  if (!text) return '';
  if (secretKey && typeof secretKey === 'string' && secretKey.length >= 4) {
    text = text.split(secretKey).join('[REDACTED]');
  }
  text = text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9_-]{6,}/g, 'sk-[REDACTED]')
    .replace(/\b(?:api[_-]?key|x-api-key|authorization|access[_-]?token|secret)\s*[:=]\s*['"]?[A-Za-z0-9._~+/=-]{6,}['"]?/gi, '[REDACTED]')
    .replace(/[\r\n\t\u0000-\u001f]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (text.length > 240) {
    text = text.slice(0, 237) + '...';
  }
  return text;
}

async function readSanitizedUpstreamError(upstream, secretKey, signal) {
  if (!upstream || typeof upstream[Symbol.asyncIterator] !== 'function') return '';
  const chunks = [];
  let totalBytes = 0;
  let timer = null;
  let timedOut = false;
  const onAbort = () => {
    if (!upstream.destroyed && typeof upstream.destroy === 'function') {
      try { upstream.destroy(); } catch { }
    }
  };
  if (signal && typeof signal.addEventListener === 'function') {
    if (signal.aborted) return '';
    signal.addEventListener('abort', onAbort, { once: true });
  }
  timer = setTimeout(() => {
    timedOut = true;
    if (!upstream.destroyed && typeof upstream.destroy === 'function') {
      try { upstream.destroy(); } catch { }
    }
  }, PROVIDER_ERROR_READ_TIMEOUT_MS);
  if (typeof timer.unref === 'function') timer.unref();
  try {
    for await (const chunk of upstream) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (buf.length > 0) {
        const remaining = MAX_PROVIDER_ERROR_BODY_BYTES - totalBytes;
        if (remaining > 0) {
          chunks.push(buf.length > remaining ? buf.subarray(0, remaining) : buf);
          totalBytes += Math.min(buf.length, remaining);
        }
      }
      if (totalBytes >= MAX_PROVIDER_ERROR_BODY_BYTES || timedOut) break;
    }
  } catch { } finally {
    if (timer !== null) clearTimeout(timer);
    if (signal && typeof signal.removeEventListener === 'function') {
      signal.removeEventListener('abort', onAbort);
    }
    if (!upstream.destroyed && typeof upstream.destroy === 'function') {
      try { upstream.destroy(); } catch { }
    }
  }
  if (!chunks.length) return '';
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return '';
  let candidate = raw;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const extracted =
        (typeof parsed.error === 'string' ? parsed.error : null) ??
        parsed.error?.message ??
        parsed.error?.detail ??
        parsed.message ??
        parsed.detail;
      if (typeof extracted === 'string' && extracted.trim()) {
        candidate = extracted;
      }
    }
  } catch { }
  return sanitizeProviderErrorSummary(candidate, secretKey);
}

function mergeStreamUsage(target, ...sources) {
  const dst = (target && typeof target === 'object' && !Array.isArray(target)) ? target : {};
  for (const src of sources) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    for (const [key, val] of Object.entries(src)) {
      if (DANGEROUS_USAGE_KEYS.has(key) || val === undefined || val === null) continue;
      if (typeof val === 'number') {
        if (!Number.isFinite(val) || val < 0) continue;
        const prev = dst[key];
        if (typeof prev === 'number' && Number.isFinite(prev)) {
          if (val === 0 && prev > 0) continue;
          if (val > prev) dst[key] = val;
        } else {
          dst[key] = val;
        }
      } else if (typeof val === 'object' && !Array.isArray(val)) {
        const prevObj = (dst[key] && typeof dst[key] === 'object' && !Array.isArray(dst[key])) ? dst[key] : {};
        const merged = mergeStreamUsage(prevObj, val);
        if (Object.keys(merged).length > 0) dst[key] = merged;
      } else if (dst[key] === undefined || dst[key] === null) {
        dst[key] = val;
      }
    }
  }
  return dst;
}

function resolveSseKeepaliveIntervalMs(m, options) {
  const candidates = [
    options?.keepaliveIntervalMs,
    m?.keepaliveIntervalMs,
    process.env.AG_SSE_KEEPALIVE_MS
  ];
  for (const raw of candidates) {
    if (raw === undefined || raw === null || raw === '') continue;
    const n = Number(raw);
    if (Number.isFinite(n)) {
      if (n <= 0) return 0;
      return Math.max(5, Math.floor(n));
    }
  }
  return DEFAULT_SSE_KEEPALIVE_INTERVAL_MS;
}

function extractReasoningItemText(item) {
  if (!item || typeof item !== 'object') return '';
  const collect = (list) => {
    const out = [];
    if (!Array.isArray(list)) return out;
    for (const part of list) {
      if (typeof part === 'string' && part) out.push(part);
      else if (part && typeof part.text === 'string' && part.text) out.push(part.text);
    }
    return out;
  };
  const summaryText = collect(item.summary).join('\n\n');
  const contentText = collect(item.content).join('\n\n');
  if (summaryText && contentText) {
    return summaryText === contentText ? summaryText : `${summaryText}\n\n${contentText}`;
  }
  if (summaryText) return summaryText;
  if (contentText) return contentText;
  return typeof item.text === 'string' && item.text ? item.text : '';
}
function stable(v) {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((k) => [k, stable(v[k])])
    );
  return v;
}
function schema(node) {
  if (Array.isArray(node)) return node.map(schema);
  if (!node || typeof node !== 'object') return node;
  const out = { ...node };
  if (node.type !== undefined) {
    const types = [node.type].flat().map(t => typeof t === 'string'
      ? t.toLowerCase()
      : [null, 'string', 'number', 'integer', 'boolean', 'array', 'object', 'null'][t])
      .filter(t => t && t !== 'type_unspecified');
    if (types.length) out.type = Array.isArray(node.type) ? types : types[0];
    else delete out.type;
  }
  for (const [key, value] of Object.entries(node)) {
    if (/^(min|max)(Length|Items|Properties|Contains)$/.test(key) &&
        typeof value === 'string' && /^(0|[1-9][0-9]*)$/.test(value) && Number.isSafeInteger(+value))
      out[key] = +value;
    if (['properties', 'patternProperties', 'definitions', '$defs', 'dependentSchemas'].includes(key) && value)
      out[key] = Object.fromEntries(Object.entries(value).map(([k,v]) => [k, schema(v)]));
    if (['items','prefixItems','additionalProperties','contains','propertyNames','oneOf','anyOf',
      'allOf','if','then','else','not','unevaluatedProperties','unevaluatedItems'].includes(key))
      out[key] = schema(value);
  }
  return out;
}
function payload(m, body, stream) {
  const deep = m.deepseek || m.protocol==='deepseek' || /^(?:deepseek\/)?deepseek[-_.]/i.test(m.upstreamId || m.id);
  if (deep) {
    const disabled = m.thinking===false || ['none','off','disabled'].includes(m.effort);
    const mapped = {minimal:'low', medium:'high', xhigh:'high', ultra:'max'};
    m = {...m, effort:disabled?'none':mapped[m.effort] || m.effort};
  }
  const b = body.request || body,
    r = m.protocol === 'responses',
    a = m.protocol === 'claude';
  const system = (b.systemInstruction?.parts || []).map((p) => p.text).join('\n');
  const input = [],
    pending = [];
  const rawModelId = m.upstreamId || m.id;
  const isOfficialDeepSeekEndpoint = (m.url && m.url.origin === 'https://api.deepseek.com')
    || /^https:\/\/api\.deepseek\.com(?:\/|$)/i.test(String(m.baseUrl || m.url || ''));
  const normalizedModelId = isOfficialDeepSeekEndpoint
    && /^(?:deepseek\/)?deepseek-v4(?:\.\d+)?-flash(?:[-_.][a-z0-9-]+)?$/i.test(String(rawModelId || '').trim())
    ? 'deepseek-flash'
    : rawModelId;
  const out = { model: normalizedModelId, stream };
  if (system) {
    if (a) out.system = system;
    else if (r) out.instructions = system;
    else input.push({ role: 'system', content: system });
  }
  const tools = (b.tools || [])
    .flatMap((t) => t.functionDeclarations || [])
    .map((t) => {
      const parameters = stable(
        schema(t.parametersJsonSchema ?? t.parameters ?? { type: 'object', properties: {} })
      );
      if (parameters.type === 'object' && parameters.properties === undefined) parameters.properties = {};
      const f = { name: t.name, description: t.description || '' };
      return a
        ? { ...f, input_schema: parameters }
        : r
          ? { type: 'function', ...f, parameters }
          : { type: 'function', function: { ...f, parameters } };
    });
  if (m.tools !== false && tools.length) out.tools = tools;
  for (const turn of b.contents || []) {
    if (!turn || typeof turn !== 'object') continue;
    const role = turn.role === 'model' ? 'assistant' : 'user',
      content = [],
      calls = [],
      reasoningParts = [];
    const turnParts = Array.isArray(turn?.parts) ? turn.parts : [];
    for (const [i, p] of turnParts.entries()) {
      if (!p || typeof p !== 'object') continue;
      if (p.thought) {
        if (p.text) reasoningParts.push(p.text);
        continue;
      }
      if (p.text) {
        content.push({
          type: r ? (role === 'assistant' ? 'output_text' : 'input_text') : 'text',
          text: p.text
        });
        continue;
      }
      if (p.inlineData && /^(text\/(plain|markdown)|application\/json)$/.test(p.inlineData.mimeType)) {
        content.push({
          type: r ? (role === 'assistant' ? 'output_text' : 'input_text') : 'text',
          text: Buffer.from(p.inlineData.data, 'base64').toString('utf8')
        });
        continue;
      }
      if (p.inlineData && m.vision && /^image\/(png|jpeg|webp|gif)$/.test(p.inlineData.mimeType)) {
        const { mimeType, data } = p.inlineData,
          url = 'data:' + mimeType + ';base64,' + data;
        content.push(
          a
            ? { type: 'image', source: { type: 'base64', media_type: mimeType, data } }
            : r
              ? { type: 'input_image', image_url: url }
              : { type: 'image_url', image_url: { url } }
        );
        continue;
      }
      if (p.functionCall) {
        const { name, args = {}, id = 'call_' + input.length + '_' + i } = p.functionCall;
        pending.push({ name, id });
        const f = { name, arguments: JSON.stringify(stable(args)) };
        if (a) content.push({ type: 'tool_use', name, id, input: args });
        else if (r) calls.push({ type: 'function_call', call_id: id, ...f });
        else calls.push({ type: 'function', id, function: f });
      } else if (p.functionResponse) {
        const f = p.functionResponse;
        const index = pending.findIndex((c) => (f.id ? c.id === f.id : c.name === f.name));
        const id = index >= 0 ? pending.splice(index, 1)[0].id : f.id;
        if (!id) throw Error('Unmatched tool result');
        const output =
          typeof f.response === 'string' ? f.response : JSON.stringify(stable(f.response));
        if (a) content.push({ type: 'tool_result', tool_use_id: id, content: output });
        else
          input.push(
            r
              ? { type: 'function_call_output', call_id: id, output }
              : { role: 'tool', tool_call_id: id, content: output }
          );
      } else if (p.fileData || p.inlineData) throw Error('Unsupported media');
    }
    if (content.length || (!r && calls.length)) {
      const msg = {
        role,
        content:
          !a && !r && content.every((x) => x.type === 'text')
            ? content.map((x) => x.text).join('')
            : content
      };
      if (!r && calls.length) msg.tool_calls = calls;
      if (deep && !r && !a && role === 'assistant') msg.reasoning_content = reasoningParts.join('');
      input.push(msg);
    }
    if (r) input.push(...calls);
  }
  const limit = Math.min(m.output || 8192, b.generationConfig?.maxOutputTokens || Infinity);
  if (r) {
    out.input = input;
    out.store = false;
    if (!m.codex) out.max_output_tokens = limit;
    if (deep && m.effort==='none') out.thinking={type:'disabled'};
    else if (m.effort) out.reasoning = { effort: m.effort };
    const session = body.conversationId || b.conversationId || body.sessionId || b.sessionId;
    if (session)
      out.prompt_cache_key = createHash('sha256')
        .update(JSON.stringify([m.provider, out.model, session]))
        .digest('hex');
  } else {
    out.messages = input;
    if (m.protocol === 'chat' && /^gpt-[56]/i.test(out.model)) out.max_completion_tokens = limit;
    else out.max_tokens = limit;
    if (a && (m.effort === 'none' || m.thinking === false)) {
      if (deep) out.thinking = { type: 'disabled' };
    } else if (a && m.effort) {
      const budgetOnlyClaude = !deep && /(?:^|[/.])claude-(?:3[-.]7-sonnet|opus-4[-.]5|sonnet-4[-.]5|haiku-4[-.]5|3[-.]5)/i.test(String(out.model || ''));
      if (budgetOnlyClaude) {
        const budgetMap = { minimal: 1024, low: 2048, medium: 6000, high: 12000, xhigh: 18000, max: 24000 };
        const desired = budgetMap[m.effort] || 8000;
        if (limit > 1024) {
          const safeBudget = Math.max(1024, Math.min(desired, limit - 512));
          if (safeBudget < limit) {
            out.thinking = { type: 'enabled', budget_tokens: safeBudget };
          }
        }
      } else {
        out.thinking = { type: 'adaptive' };
        out.output_config = { effort: m.effort };
      }
    } else if (a && m.budget) {
      if (m.budget < 1024 || m.budget >= limit) throw Error('Invalid Claude thinking budget');
      out.thinking = { type: 'enabled', budget_tokens: m.budget };
    }
    if (!a && m.effort && m.effort !== 'none') out.reasoning_effort = m.effort;
    if (!a && stream) out.stream_options = { include_usage: true };
    if (deep && !a) {
      const v4 = /deepseek[-_. ]?(?:v4|flash)/i.test(out.model);
      const isReasoner = /deepseek[-_. ]?(?:r1|reasoner)/i.test(out.model);
      if (m.thinking === false || m.effort === 'none') {
        out.thinking = { type: 'disabled' };
        delete out.reasoning_effort;
      } else if (m.thinking === true || (v4 && m.effort) || (m.effort && !isReasoner)) {
        out.thinking = { type: 'enabled' };
      }
    }
  }
  return out;
}
async function* events(response, options = null) {
  const maxEventBytes = Number.isInteger(options?.maxEventBytes) && options.maxEventBytes > 0
    ? options.maxEventBytes
    : MAX_SSE_EVENT_BYTES;
  const makeOversizeError = () =>
    Object.assign(Error('SSE event exceeds maximum buffer limit'), { code: 'SSE_EVENT_TOO_LARGE' });
  const decoder = new StringDecoder('utf8');
  const contentType = String(response.headers?.['content-type'] || '');
  if (!contentType.includes('text/event-stream')) {
    const rawParts = [];
    let rawBytes = 0;
    for await (const chunk of response) {
      const str = typeof chunk === 'string'
        ? chunk
        : decoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      if (str) {
        rawBytes += Buffer.byteLength(str, 'utf8');
        if (rawBytes > maxEventBytes) throw makeOversizeError();
        rawParts.push(str);
      }
    }
    const tail = decoder.end();
    if (tail) {
      rawBytes += Buffer.byteLength(tail, 'utf8');
      if (rawBytes > maxEventBytes) throw makeOversizeError();
      rawParts.push(tail);
    }
    yield JSON.parse(rawParts.join(''));
    return;
  }

  const pendingLineParts = [];
  const dataLines = [];
  let pendingCr = false;
  let pendingLineBytes = 0;
  let eventDataBytes = 0;

  const flushLine = (rawLine) => {
    if (rawLine === '') {
      if (dataLines.length === 0) {
        eventDataBytes = 0;
        return null;
      }
      const data = dataLines.length === 1 ? dataLines[0] : dataLines.join('\n');
      dataLines.length = 0;
      eventDataBytes = 0;
      if (data === '[DONE]') return { done: true, stop: true };
      return data ? { value: JSON.parse(data), stop: false } : null;
    }
    if (rawLine.startsWith('data:')) {
      const segment = rawLine.slice(5).trimStart();
      eventDataBytes += Buffer.byteLength(segment, 'utf8') + (dataLines.length > 0 ? 1 : 0);
      if (eventDataBytes > maxEventBytes) throw makeOversizeError();
      dataLines.push(segment);
    }
    return null;
  };

  function* consumeText(text) {
    if (!text) return false;
    let pos = 0;
    if (pendingCr) {
      pendingCr = false;
      const line = pendingLineParts.length ? pendingLineParts.join('') : '';
      pendingLineParts.length = 0;
      pendingLineBytes = 0;
      if (text.charCodeAt(0) === 10) pos = 1;
      const evt = flushLine(line);
      if (evt) {
        if (evt.stop) {
          yield { done: true };
          return true;
        }
        yield evt.value;
      }
    }
    while (pos < text.length) {
      const nl = text.indexOf('\n', pos);
      if (nl === -1) {
        let end = text.length;
        if (text.charCodeAt(end - 1) === 13) {
          pendingCr = true;
          end -= 1;
        }
        if (end > pos) {
          const piece = text.slice(pos, end);
          pendingLineBytes += Buffer.byteLength(piece, 'utf8');
          if (pendingLineBytes + eventDataBytes > maxEventBytes) throw makeOversizeError();
          pendingLineParts.push(piece);
        }
        break;
      }
      let lineEnd = nl;
      if (lineEnd > pos && text.charCodeAt(lineEnd - 1) === 13) lineEnd -= 1;
      let line;
      if (pendingLineParts.length === 0) {
        line = text.slice(pos, lineEnd);
        if (Buffer.byteLength(line, 'utf8') + eventDataBytes > maxEventBytes) throw makeOversizeError();
      } else {
        if (lineEnd > pos) {
          const tailPiece = text.slice(pos, lineEnd);
          pendingLineBytes += Buffer.byteLength(tailPiece, 'utf8');
          if (pendingLineBytes + eventDataBytes > maxEventBytes) throw makeOversizeError();
          pendingLineParts.push(tailPiece);
        }
        line = pendingLineParts.join('');
        pendingLineParts.length = 0;
        pendingLineBytes = 0;
      }
      pos = nl + 1;
      const evt = flushLine(line);
      if (evt) {
        if (evt.stop) {
          yield { done: true };
          return true;
        }
        yield evt.value;
      }
    }
    return false;
  }

  for await (const chunk of response) {
    const str = typeof chunk === 'string'
      ? chunk
      : decoder.write(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    if (!str) continue;
    const stopped = yield* consumeText(str);
    if (stopped) return;
  }

  const tail = decoder.end();
  if (tail) {
    const stopped = yield* consumeText(tail);
    if (stopped) return;
  }
  if (pendingCr || pendingLineParts.length > 0) {
    pendingCr = false;
    const lastLine = pendingLineParts.join('').trim();
    pendingLineParts.length = 0;
    pendingLineBytes = 0;
    if (lastLine.startsWith('data:')) {
      const segment = lastLine.slice(5).trimStart();
      eventDataBytes += Buffer.byteLength(segment, 'utf8') + (dataLines.length > 0 ? 1 : 0);
      if (eventDataBytes > maxEventBytes) throw makeOversizeError();
      dataLines.push(segment);
    } else if (lastLine === '' && dataLines.length > 0) {
      const evt = flushLine('');
      if (evt) {
        yield evt.stop ? { done: true } : evt.value;
        return;
      }
    }
  }
  if (dataLines.length > 0) {
    const data = (dataLines.length === 1 ? dataLines[0] : dataLines.join('\n')).trim();
    dataLines.length = 0;
    eventDataBytes = 0;
    if (data) {
      yield data === '[DONE]' ? { done: true } : JSON.parse(data);
    }
  }
}
function readCacheWriteTokens(u) {
  const candidates = [
    u.cache_creation_input_tokens,
    u.cache_creation_tokens,
    u.cache_write_input_tokens,
    u.cache_write_tokens,
    u.input_tokens_details?.cache_creation_input_tokens,
    u.input_tokens_details?.cache_creation_tokens,
    u.input_tokens_details?.cache_write_tokens,
    u.prompt_tokens_details?.cache_creation_input_tokens,
    u.prompt_tokens_details?.cache_creation_tokens,
    u.prompt_tokens_details?.cache_write_tokens
  ];
  const positive = candidates.find((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (positive !== undefined) return positive;
  if (u.cache_creation && typeof u.cache_creation === 'object') {
    const e5 = Number(u.cache_creation.ephemeral_5m_input_tokens) || 0;
    const e1 = Number(u.cache_creation.ephemeral_1h_input_tokens) || 0;
    const sum = e5 + e1;
    if (Number.isFinite(sum) && sum > 0) return sum;
  }
  return 0;
}
function usageOf(u, claude) {
  const cachedCandidates = [
    u.input_tokens_details?.cached_tokens,
    u.prompt_tokens_details?.cached_tokens,
    u.prompt_cache_hit_tokens,
    u.cache_read_input_tokens
  ];
  const cached =
    cachedCandidates.find((v) => typeof v === 'number' && Number.isFinite(v) && v > 0) ??
    cachedCandidates.find((v) => v !== undefined && v !== null);
  const written = readCacheWriteTokens(u);
  const cachedNum = typeof cached === 'number' && Number.isFinite(cached) && cached > 0 ? cached : 0;
  const rawInput = u.input_tokens ?? u.prompt_tokens ?? 0;
  let input;
  if (claude) {
    input = rawInput + cachedNum + written;
  } else if (rawInput < cachedNum + written) {
    const hasNonAnthropicCached =
      u.input_tokens_details?.cached_tokens != null ||
      u.prompt_tokens_details?.cached_tokens != null ||
      u.prompt_cache_hit_tokens != null;
    if (!hasNonAnthropicCached && u.cache_read_input_tokens != null) {
      input = rawInput + cachedNum + written;
    } else {
      input = Math.max(rawInput + written, cachedNum + written);
    }
  } else {
    input = rawInput;
  }
  const output = u.output_tokens ?? u.completion_tokens ?? 0;
  return {
    promptTokenCount: input,
    candidatesTokenCount: output,
    totalTokenCount: input + output,
    cachedContentTokenCount: cached,
    cacheWriteTokens: written
  };
}
async function generate(m, body, stream, res, connect, onMeta, clientReq = null, options = null) {
  const claude = m.protocol === 'claude';
  const request = JSON.stringify(payload(m, body, stream || !!m.codex));
  const transport = require(m.url.protocol === 'https:' ? 'node:https' : 'node:http');
  const abort = new AbortController();
  let upstreamReq = null;
  let upstream = null;
  let agent = null;
  let completedNormally = false;
  let earlyTerminated = false;
  let usageReported = false;
  const usage = {};
  let keepaliveTimer = null;
  const stopKeepalive = () => {
    if (keepaliveTimer !== null) {
      clearInterval(keepaliveTimer);
      keepaliveTimer = null;
    }
  };
  const makeAbortError = () =>
    Object.assign(new Error('The operation was aborted'), { name: 'AbortError', code: 'ABORT_ERR' });
  const abortUpstream = () => {
    stopKeepalive();
    if (!abort.signal.aborted) abort.abort();
    const abortErr = makeAbortError();
    if (upstreamReq && !upstreamReq.destroyed) {
      try { upstreamReq.destroy(abortErr); } catch { }
    }
    if (upstream && !upstream.destroyed) {
      try { upstream.destroy(abortErr); } catch { }
    }
    if (agent && typeof agent.destroy === 'function' && !agent.keepAlive) {
      try { agent.destroy(); } catch { }
    }
  };
  const onResClose = () => {
    if (!res.writableEnded) abortUpstream();
  };
  const onResError = () => {
    abortUpstream();
  };
  const onReqAborted = () => {
    abortUpstream();
  };
  const onReqClose = () => {
    if (clientReq && clientReq.aborted && !res.writableEnded) abortUpstream();
  };
  if (typeof res.once === 'function') {
    res.once('close', onResClose);
    res.once('error', onResError);
  }
  if (clientReq && typeof clientReq.once === 'function') {
    clientReq.once('aborted', onReqAborted);
    clientReq.once('close', onReqClose);
  }

  try {
    agent = await connect(m.url, transport);
    if (res.destroyed && !abort.signal.aborted && !clientReq?.aborted) {
      if (agent && typeof agent.destroy === 'function' && !agent.keepAlive) {
        try { agent.destroy(); } catch { }
      }
      return;
    }
    if (abort.signal.aborted || clientReq?.aborted) {
      throw makeAbortError();
    }
    const headers = {
      'content-type': 'application/json',
      ...(claude ? { 'anthropic-version': '2023-06-01' } : {}),
      ...(claude && m.url.origin !== 'https://api.deepseek.com'
        ? { 'x-api-key': m.key }
        : { authorization: 'Bearer ' + m.key })
    };
    if (agent && typeof agent.request === 'function') {
      upstream = await agent.request(m.url, { method: 'POST', headers, body: request, signal: abort.signal, timeoutMs: 120000 });
    } else {
      try {
        upstream = await new Promise((resolve, reject) => {
          const req = transport.request(
            m.url,
            { method: 'POST', headers, agent, signal: abort.signal },
            resolve
          );
          upstreamReq = req;
          req.once('error', reject);
          req.setTimeout(120000, () => req.destroy(Error('Timeout')));
          req.end(request);
        });
      } catch (reqErr) {
        const mp = require('./meter-proxy');
        if (
          !abort.signal.aborted &&
          mp.isLanOrPrivateProxyHost(m.url.hostname) &&
          mp.isMacLocalNetworkBlockError(reqErr) &&
          mp.getElectronNetModule()
        ) {
          mp.markLanProxyHostBlocked(m.url.hostname);
          upstream = await mp.requestViaElectronNet(m.url, {
            method: 'POST',
            headers,
            body: request,
            signal: abort.signal,
            timeoutMs: 120000
          });
        } else {
          throw reqErr;
        }
      }
    }
    if (upstream && typeof upstream.on === 'function') {
      upstream.on('error', () => { });
    }
    if (abort.signal.aborted || clientReq?.aborted) {
      if (upstream && !upstream.destroyed) {
        try { upstream.destroy(makeAbortError()); } catch { }
      }
      throw makeAbortError();
    }
    if (upstream.statusCode !== 200) {
      const providerStatus = upstream.statusCode;
      const providerMessage = await readSanitizedUpstreamError(upstream, m.key, abort.signal);
      throw Object.assign(Error('Provider rejected request'), {
        providerStatus,
        ...(providerMessage ? { providerMessage } : {})
      });
    }
    const keepaliveIntervalMs = stream ? resolveSseKeepaliveIntervalMs(m, options) : 0;
    let lastDownstreamWriteAt = Date.now();
    let headSent = false;
    const ensureResponseHead = () => {
      if (!headSent && !res.headersSent) {
        headSent = true;
        res.writeHead(200, { 'content-type': stream ? 'text/event-stream' : 'application/json' });
      }
    };
    const sendKeepalive = () => {
      if (abort.signal.aborted || clientReq?.aborted || res.destroyed || res.writableEnded || res.writableFinished) {
        stopKeepalive();
        return;
      }
      if (Date.now() - lastDownstreamWriteAt < keepaliveIntervalMs) return;
      if (res.writableNeedDrain) return;
      try {
        ensureResponseHead();
        res.write(': keepalive\n\n');
        lastDownstreamWriteAt = Date.now();
      } catch {
        stopKeepalive();
      }
    };
    if (stream && keepaliveIntervalMs > 0) {
      const pollMs = Math.max(5, Math.min(keepaliveIntervalMs, Math.ceil(keepaliveIntervalMs / 2)));
      keepaliveTimer = setInterval(sendKeepalive, pollMs);
      if (typeof keepaliveTimer.unref === 'function') keepaliveTimer.unref();
    }
    const parts = [],
      bufferedBlocks = [],
      calls = new Map();
    let complete = false,
      deltaSeen = false,
      thoughtSeen = false,
      responsesReasoningSeen = false,
      reason = 'STOP',
      upstreamModel = '';
    const captureUpstreamModel = (rawModel) => {
      if (upstreamModel || typeof rawModel !== 'string') return;
      const clean = rawModel.trim();
      if (clean && clean.length <= 160) {
        upstreamModel = clean;
        if (typeof onMeta === 'function') {
          try { onMeta({ actualModel: clean }); } catch { }
        }
      }
    };
    const appendNonStreamItems = (items) => {
      for (const item of items) {
        if (item && typeof item.text === 'string' && !item.functionCall) {
          const isThought = item.thought === true;
          const prev = bufferedBlocks[bufferedBlocks.length - 1];
          if (prev && prev.thought === isThought) {
            prev.chunks.push(item.text);
          } else {
            bufferedBlocks.push({ thought: isThought, chunks: [item.text] });
          }
        } else {
          bufferedBlocks.push({ raw: item });
        }
      }
    };
    const flushNonStreamItems = () => {
      for (const block of bufferedBlocks) {
        if (block.raw) {
          parts.push(block.raw);
        } else {
          parts.push(block.thought
            ? { text: block.chunks.join(''), thought: true }
            : { text: block.chunks.join('') });
        }
      }
      bufferedBlocks.length = 0;
    };
    async function emit(items, last = false) {
      if (!stream && !last) {
        appendNonStreamItems(items);
        return;
      }
      if (last) stopKeepalive();
      const candidate = {
        index: 0,
        content: { role: 'model', parts: items },
        ...(last ? { finishReason: reason } : {})
      };
      const response = {
        candidates: [candidate],
        ...(upstreamModel ? { modelVersion: upstreamModel } : {})
      };
      if (last && Object.keys(usage).length) response.usageMetadata = usageOf(usage, claude);
      const json = JSON.stringify({ response, traceId: '', metadata: {} });
      ensureResponseHead();
      if (stream) {
        lastDownstreamWriteAt = Date.now();
        if (!res.write('data: ' + json + '\n\n')) {
          await once(res, 'drain', { signal: abort.signal });
          lastDownstreamWriteAt = Date.now();
        }
      }
      if (last) {
        lastDownstreamWriteAt = Date.now();
        res.end(stream ? '' : json);
      }
    }
    function call(index, id, name, args = '') {
      if (m.tools === false) throw Error('Tools disabled');
      let c = calls.get(index);
      if (!c) {
        c = { id: undefined, name: undefined, argParts: [] };
        calls.set(index, c);
      }
      if (id) c.id = id;
      if (name) c.name = name;
      if (args) c.argParts.push(args);
    }
    for await (const e of events(upstream)) {
      if (abort.signal.aborted || clientReq?.aborted) throw makeAbortError();
      if (e.error || e.type === 'error' || e.type === 'response.failed' || e.status === 'failed') {
        const rawErrMsg =
          (typeof e.error === 'string' ? e.error : e.error?.message) ||
          e.response?.error?.message ||
          e.message ||
          '';
        const providerMessage = sanitizeProviderErrorSummary(rawErrMsg, m.key);
        throw Object.assign(Error('Stream failure'), {
          ...(providerMessage ? { providerMessage } : {})
        });
      }
      captureUpstreamModel(e.model || e.message?.model || e.response?.model);
      const choice = e.choices?.[0],
        msg = choice?.delta || choice?.message;
      mergeStreamUsage(usage, e.message?.usage, e.usage, e.response?.usage);
      if (
        e.done ||
        choice?.finish_reason ||
        choice?.message ||
        e.type === 'message_stop' ||
        e.type === 'response.completed' ||
        e.status === 'completed' ||
        e.type === 'message'
      )
        complete = true;
      if (
        e.type === 'response.incomplete' ||
        e.status === 'incomplete' ||
        choice?.finish_reason === 'length' ||
        e.delta?.stop_reason === 'max_tokens' ||
        e.stop_reason === 'max_tokens'
      ) {
        complete = true;
        reason = 'MAX_TOKENS';
      }
      const thought = msg?.reasoning_content || e.delta?.thinking;
      if (thought) {
        thoughtSeen = true;
        await emit([{ text: thought, thought: true }]);
      }
      if (e.type === 'response.reasoning_summary_part.added' && responsesReasoningSeen) {
        thoughtSeen = true;
        await emit([{ text: '\n\n', thought: true }]);
      }
      if (
        (e.type === 'response.reasoning_summary_text.delta' || e.type === 'response.reasoning_text.delta') &&
        typeof e.delta === 'string' &&
        e.delta.length > 0
      ) {
        thoughtSeen = true;
        responsesReasoningSeen = true;
        await emit([{ text: e.delta, thought: true }]);
      }
      const text =
        msg?.content || (e.type === 'response.output_text.delta' ? e.delta : e.delta?.text);
      if (text) {
        deltaSeen = true;
        await emit([{ text }]);
      }
      for (const [i, c] of (msg?.tool_calls || []).entries())
        call(c.index ?? i, c.id, c.function?.name, c.function?.arguments);
      if (e.content_block?.type === 'tool_use')
        call(e.index, e.content_block.id, e.content_block.name);
      if (e.delta?.partial_json) call(e.index, null, null, e.delta.partial_json);
      if (e.type === 'response.output_item.done' && e.item?.type === 'function_call')
        call(e.item.call_id, e.item.call_id, e.item.name, e.item.arguments);
      const outputItems =
        (Array.isArray(e.response?.output) && e.response.output.length ? e.response.output : null) ||
        (Array.isArray(e.output) && e.output.length ? e.output : null) ||
        (Array.isArray(e.content) && e.content.length ? e.content : null) ||
        (Array.isArray(e.message?.content) && e.message.content.length ? e.message.content : null) ||
        [];
      if (outputItems.length) {
        const allowReasoningFallback = !thoughtSeen;
        for (const item of outputItems) {
          if (!item || typeof item !== 'object') continue;
          if (item.type === 'reasoning') {
            if (allowReasoningFallback) {
              const reasoningText = extractReasoningItemText(item);
              if (reasoningText) {
                if (responsesReasoningSeen) {
                  await emit([{ text: '\n\n', thought: true }]);
                }
                thoughtSeen = true;
                responsesReasoningSeen = true;
                await emit([{ text: reasoningText, thought: true }]);
              }
            }
            continue;
          }
          if (item.type === 'function_call' && !calls.has(item.call_id))
            call(item.call_id, item.call_id, item.name, item.arguments);
          if (item.type === 'tool_use') {
            if (m.tools === false) throw Error('Tools disabled');
            let existingCall = null;
            if (item.id) {
              for (const c of calls.values()) {
                if (c.id === item.id) {
                  existingCall = c;
                  break;
                }
              }
            }
            const serializedInput = item.input !== undefined ? JSON.stringify(item.input) : '';
            if (existingCall) {
              if (!existingCall.name && item.name) existingCall.name = item.name;
              const hasArgs = existingCall.argParts.some((part) => typeof part === 'string' && part.trim().length > 0);
              if (!hasArgs && serializedInput) {
                existingCall.argParts.push(serializedInput);
              }
            } else {
              call(item.id, item.id, item.name, serializedInput);
            }
          }
          if (!deltaSeen)
            for (const part of item.content || [item]) if (part?.text) await emit([{ text: part.text }]);
        }
      }
      if (
        m.protocol === 'responses' &&
        (e.type === 'response.completed' || e.type === 'response.incomplete')
      ) {
        earlyTerminated = true;
        if (upstream && !upstream.complete && !upstream.destroyed && typeof upstream.destroy === 'function') {
          try { upstream.destroy(); } catch { }
        }
        break;
      }
    }
    if (!complete) throw Error('Truncated stream');
    stopKeepalive();
    if (!stream) flushNonStreamItems();
    for (const c of calls.values()) {
      if (!c.name) throw Error('Invalid tool');
      const rawArgs = c.argParts.length ? c.argParts.join('') : '{}';
      parts.push({ functionCall: { name: c.name, id: c.id, args: JSON.parse(rawArgs || '{}') } });
    }
    await emit(parts, true);
    completedNormally = true;
    if (Object.keys(usage).length) {
      const finalUsage = usageOf(usage, claude);
      usageReported = true;
      return finalUsage;
    }
  } finally {
    stopKeepalive();
    if (!completedNormally && !usageReported && Object.keys(usage).length > 0 && typeof onMeta === 'function') {
      usageReported = true;
      try {
        const partialUsage = usageOf(usage, claude);
        if (
          partialUsage.promptTokenCount > 0 ||
          partialUsage.candidatesTokenCount > 0 ||
          partialUsage.totalTokenCount > 0 ||
          partialUsage.cacheWriteTokens > 0 ||
          (partialUsage.cachedContentTokenCount || 0) > 0
        ) {
          onMeta({ usage: partialUsage, partial: true });
        }
      } catch { }
    }
    if (typeof res.removeListener === 'function') {
      res.removeListener('close', onResClose);
      res.removeListener('error', onResError);
    }
    if (clientReq && typeof clientReq.removeListener === 'function') {
      clientReq.removeListener('aborted', onReqAborted);
      clientReq.removeListener('close', onReqClose);
    }
    if (upstream && !upstream.destroyed) {
      if (earlyTerminated || !completedNormally || abort.signal.aborted || !agent?.keepAlive) {
        if (!upstream.complete || !completedNormally || abort.signal.aborted) {
          try { upstream.destroy(); } catch { }
        }
      } else if (!upstream.complete && typeof upstream.resume === 'function') {
        try { upstream.resume(); } catch { }
      }
    }
    if (upstreamReq && !upstreamReq.destroyed && (!completedNormally || abort.signal.aborted)) {
      try { upstreamReq.destroy(); } catch { }
    }
    if (agent && typeof agent.destroy === 'function' && !agent.keepAlive) {
      try { agent.destroy(); } catch { }
    }
  }
}
module.exports = {
  generate,
  payload,
  usageOf,
  events,
  mergeStreamUsage,
  sanitizeProviderErrorSummary,
  MAX_SSE_EVENT_BYTES
};
