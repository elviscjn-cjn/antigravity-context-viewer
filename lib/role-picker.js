'use strict';

const ROLE_KEYS = Object.freeze(['orchestrators', 'executors']);

// The Hub can replace the Cloud Code role snapshot with a second source.
// Merge only the two-list role document when the native picker reads it.
// NOTE: This function MUST remain fully self-contained because it can be serialized
// via Function.prototype.toString() and executed inside contextBridge.executeInMainWorld / vm.
function installRolePicker(roles) {
  const roleKeys = Object.freeze(['orchestrators', 'executors']);
  // 预构建不可变快照与 Map 索引，防止外部后续修改入参污染角色列表
  const roleIndex = new Map();
  for (const key of roleKeys) {
    const src = roles && Array.isArray(roles[key]) ? roles[key] : [];
    const seen = new Set();
    const frozenList = [];
    for (let i = 0; i < src.length; i++) {
      const id = src[i];
      if (typeof id === 'string' && id.length > 0 && !seen.has(id)) {
        seen.add(id);
        frozenList.push(id);
      }
    }
    roleIndex.set(key, Object.freeze(frozenList));
  }

  const currentParse = JSON.parse;
  const nativeParse = (currentParse && typeof currentParse.__agNativeJsonParse === 'function')
    ? currentParse.__agNativeJsonParse
    : currentParse;

  const parseWithRoles = function parseWithRoles(text, reviver) {
    const value = nativeParse.apply(this, arguments);
    if (
      reviver != null ||
      typeof text !== 'string' ||
      text.length > 65536 ||
      !text.includes('"orchestrators"') ||
      !text.includes('"executors"') ||
      !value ||
      typeof value !== 'object' ||
      Array.isArray(value) ||
      !Array.isArray(value.orchestrators) ||
      !Array.isArray(value.executors) ||
      Object.keys(value).length !== 2
    ) {
      return value;
    }

    for (let k = 0; k < roleKeys.length; k++) {
      const list = value[roleKeys[k]];
      for (let i = 0; i < list.length; i++) {
        if (typeof list[i] !== 'string') return value;
      }
    }

    for (let k = 0; k < roleKeys.length; k++) {
      const key = roleKeys[k];
      const extras = roleIndex.get(key);
      if (!extras || extras.length === 0) continue;
      const list = value[key];
      const existing = new Set(list);
      for (let i = 0; i < extras.length; i++) {
        const id = extras[i];
        if (!existing.has(id)) {
          existing.add(id);
          list.push(id);
        }
      }
    }
    return value;
  };
  Object.defineProperty(parseWithRoles, '__agNativeJsonParse', {
    value: nativeParse,
    enumerable: false,
    configurable: false,
    writable: false
  });
  JSON.parse = parseWithRoles;
}

/**
 * 构建深度冻结的角色列表快照，去重同时严格保持原生顺序。
 */
function normalizeRoleSnapshot(roles) {
  const out = {};
  for (const key of ROLE_KEYS) {
    const src = roles && Array.isArray(roles[key]) ? roles[key] : [];
    const seen = new Set();
    const list = [];
    for (const id of src) {
      if (typeof id === 'string' && id.length > 0 && !seen.has(id)) {
        seen.add(id);
        list.push(id);
      }
    }
    out[key] = Object.freeze(list);
  }
  return Object.freeze(out);
}

/**
 * 为原生角色与思考档位族映射建立预构建 O(1) Map 索引与不可变快照保护。
 * 保持原生角色 ID 与思考档位槽位 100% 稳定，避免高频渲染/协议重写重复线性扫描。
 */
function createRoleFamilyIndex(families = [], roles = null) {
  const byFamily = new Map();
  const byVariantId = new Map();
  const bySlot = new Map();
  const byRoleSet = new Map();
  const byRoleList = new Map();
  const familyList = [];

  for (const key of ROLE_KEYS) {
    byRoleSet.set(key, new Set());
    byRoleList.set(key, []);
  }

  const pushRoleId = (roleKey, id) => {
    if (!byRoleSet.has(roleKey) || typeof id !== 'string' || !id) return;
    const set = byRoleSet.get(roleKey);
    if (!set.has(id)) {
      set.add(id);
      byRoleList.get(roleKey).push(id);
    }
  };

  if (roles && typeof roles === 'object') {
    for (const key of ROLE_KEYS) {
      const list = Array.isArray(roles[key]) ? roles[key] : [];
      for (const id of list) pushRoleId(key, id);
    }
  }

  if (Array.isArray(families)) {
    for (const raw of families) {
      if (!raw || typeof raw !== 'object') continue;
      const familyId = typeof raw.family === 'string' && raw.family.trim()
        ? raw.family.trim()
        : (typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '');
      if (!familyId || byFamily.has(familyId)) continue;

      const baseSlot = Number.isInteger(Number(raw.slot)) ? Number(raw.slot) : null;
      const rawLevels = Array.isArray(raw.levels) ? raw.levels : [];
      const seenLevels = new Set();
      const levels = [];
      for (const lv of rawLevels) {
        if (typeof lv === 'string' && lv && !seenLevels.has(lv)) {
          seenLevels.add(lv);
          levels.push(lv);
        }
      }
      const frozenLevels = Object.freeze(levels);
      const defaultEffort = typeof raw.defaultEffort === 'string' && raw.defaultEffort
        ? raw.defaultEffort
        : (typeof raw.effort === 'string' && raw.effort ? raw.effort : (frozenLevels[0] || ''));

      const rawRoles = Array.isArray(raw.roles) ? raw.roles : [];
      const familyRoleSet = new Set();
      const familyRoles = [];
      for (const r of rawRoles) {
        if (typeof r === 'string' && byRoleSet.has(r) && !familyRoleSet.has(r)) {
          familyRoleSet.add(r);
          familyRoles.push(r);
          pushRoleId(r, familyId);
        }
      }
      const frozenFamilyRoles = Object.freeze(familyRoles);

      const effortToVariant = new Map();
      const variants = [];
      const rawVariants = Array.isArray(raw.variants) ? raw.variants : null;
      if (rawVariants && rawVariants.length > 0) {
        for (const v of rawVariants) {
          if (!v || typeof v !== 'object') continue;
          const variantId = typeof v.id === 'string' && v.id ? v.id : (typeof v.model === 'string' ? v.model : '');
          const effort = typeof v.effort === 'string' ? v.effort : '';
          const vSlot = Number.isInteger(Number(v.slot)) ? Number(v.slot) : baseSlot;
          if (!variantId) continue;
          const variantRec = Object.freeze({
            id: variantId,
            family: familyId,
            effort,
            slot: vSlot
          });
          variants.push(variantRec);
          if (effort && !effortToVariant.has(effort)) {
            effortToVariant.set(effort, variantRec);
          }
          if (!byVariantId.has(variantId)) {
            byVariantId.set(variantId, variantRec);
          }
          if (vSlot !== null && !bySlot.has(vSlot)) {
            bySlot.set(vSlot, variantRec);
          }
        }
      } else if (frozenLevels.length > 0) {
        for (const lv of frozenLevels) {
          const variantId = `${familyId}-${lv}`;
          const variantRec = Object.freeze({
            id: variantId,
            family: familyId,
            effort: lv,
            slot: baseSlot
          });
          variants.push(variantRec);
          effortToVariant.set(lv, variantRec);
          if (!byVariantId.has(variantId)) {
            byVariantId.set(variantId, variantRec);
          }
        }
      }

      const familyRecord = Object.freeze({
        family: familyId,
        slot: baseSlot,
        defaultEffort,
        levels: frozenLevels,
        roles: frozenFamilyRoles,
        variants: Object.freeze(variants)
      });

      byFamily.set(familyId, { record: familyRecord, effortToVariant });
      familyList.push(familyRecord);
      if (!byVariantId.has(familyId)) {
        byVariantId.set(familyId, Object.freeze({
          id: familyId,
          family: familyId,
          effort: defaultEffort,
          slot: baseSlot
        }));
      }
      if (baseSlot !== null && !bySlot.has(baseSlot)) {
        bySlot.set(baseSlot, familyRecord);
      }
    }
  }

  const frozenFamilies = Object.freeze(familyList);
  const frozenRolesSnapshot = Object.freeze({
    orchestrators: Object.freeze(byRoleList.get('orchestrators').slice()),
    executors: Object.freeze(byRoleList.get('executors').slice())
  });

  return Object.freeze({
    get size() { return byFamily.size; },
    get families() { return frozenFamilies; },
    get roles() { return frozenRolesSnapshot; },
    getFamily(familyId) {
      if (typeof familyId !== 'string' || !familyId) return null;
      return byFamily.get(familyId)?.record || null;
    },
    getByVariantId(variantId) {
      if (typeof variantId !== 'string' || !variantId) return null;
      return byVariantId.get(variantId) || null;
    },
    getBySlot(slot) {
      const n = Number(slot);
      if (!Number.isInteger(n)) return null;
      return bySlot.get(n) || null;
    },
    getRoleIds(roleKey) {
      if (roleKey === 'orchestrators') return frozenRolesSnapshot.orchestrators;
      if (roleKey === 'executors') return frozenRolesSnapshot.executors;
      return Object.freeze([]);
    },
    hasRoleId(roleKey, id) {
      const set = byRoleSet.get(roleKey);
      return Boolean(set && typeof id === 'string' && set.has(id));
    },
    resolveEffortVariant(familyId, effort) {
      if (typeof familyId !== 'string' || !familyId) return null;
      const entry = byFamily.get(familyId);
      if (!entry) return null;
      if (typeof effort === 'string' && effort && entry.effortToVariant.has(effort)) {
        return entry.effortToVariant.get(effort);
      }
      if (entry.record.defaultEffort && entry.effortToVariant.has(entry.record.defaultEffort)) {
        return entry.effortToVariant.get(entry.record.defaultEffort);
      }
      return entry.record.variants[0] || byVariantId.get(familyId) || null;
    }
  });
}

module.exports = {
  ROLE_KEYS,
  installRolePicker,
  normalizeRoleSnapshot,
  createRoleFamilyIndex
};
