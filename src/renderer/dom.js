// =========================================================================
// DOM 安全转义快速路径与幂等 DOM 更新辅助模块 (dom.js)
// =========================================================================
const __AG_DOM_UTILS__ = (function (rootScope) {
  'use strict';

  /**
   * 扫描字符串是否包含需要 HTML 转义的 5 个保留字符 (& < > " ')。
   * 对普通纯中英文与数字文本直接通过字符码范围快速跳过。
   */
  function hasHtmlSpecialChars(input) {
    if (input === null || input === undefined) return false;
    const str = typeof input === 'string' ? input : String(input);
    const len = str.length;
    for (let i = 0; i < len; i++) {
      const code = str.charCodeAt(i);
      if (code <= 62 && (code === 38 || code === 60 || code === 62 || code === 34 || code === 39)) {
        return true;
      }
    }
    return false;
  }

  /**
   * 单遍线性 HTML 安全转义（不使用正则）。
   * 若字符串不含 & < > " '，直接返回原字符串引用，避免多余分配。
   */
  function escapeHtml(input) {
    if (input === null || input === undefined) return '';
    const str = typeof input === 'string' ? input : String(input);
    const len = str.length;
    if (len === 0) return '';
    let out = '';
    let last = 0;
    for (let i = 0; i < len; i++) {
      const code = str.charCodeAt(i);
      if (code > 62) continue;
      let ent = '';
      if (code === 38) ent = '&amp;';
      else if (code === 60) ent = '&lt;';
      else if (code === 62) ent = '&gt;';
      else if (code === 34) ent = '&quot;';
      else if (code === 39) ent = '&#39;';
      else continue;
      if (last !== i) out += str.slice(last, i);
      out += ent;
      last = i + 1;
    }
    if (last === 0) return str;
    return last < len ? out + str.slice(last) : out;
  }

  /**
   * HTML 属性值安全转义，复用单遍快速路径。
   */
  function escapeAttr(input) {
    return escapeHtml(input);
  }

  /**
   * 幂等文本更新：旧值与新值一致时跳过 DOM 写入。
   */
  function setTextIfChanged(node, value) {
    if (!node) return false;
    const next = value === null || value === undefined ? '' : String(value);
    if (node.textContent === next) return false;
    node.textContent = next;
    return true;
  }

  /**
   * 幂等 HTML 更新：旧值与新值一致时跳过 DOM 写入。
   */
  function setHtmlIfChanged(node, html) {
    if (!node) return false;
    const next = html === null || html === undefined ? '' : String(html);
    if (node.innerHTML === next) return false;
    node.innerHTML = next;
    return true;
  }

  /**
   * 幂等属性移除：属性不存在时跳过 DOM 写入。
   */
  function removeAttrIfPresent(node, name) {
    if (!node || typeof node.removeAttribute !== 'function') return false;
    if (typeof node.hasAttribute === 'function') {
      if (!node.hasAttribute(name)) return false;
    } else if (typeof node.getAttribute === 'function' && node.getAttribute(name) === null) {
      return false;
    }
    node.removeAttribute(name);
    return true;
  }

  /**
   * 幂等属性更新：旧值与新值一致时跳过 DOM 写入；传 null/undefined 时移除属性。
   */
  function setAttrIfChanged(node, name, value) {
    if (!node || typeof node.setAttribute !== 'function') return false;
    if (value === null || value === undefined) {
      return removeAttrIfPresent(node, name);
    }
    const next = String(value);
    if (typeof node.getAttribute === 'function' && node.getAttribute(name) === next) {
      return false;
    }
    node.setAttribute(name, next);
    return true;
  }

  /**
   * 幂等样式属性更新：旧值与新值一致时跳过样式写入。
   */
  function setStylePropIfChanged(node, prop, value, priority = '') {
    const style = node && node.style;
    if (!style || typeof style.setProperty !== 'function') return false;
    if (value === null || value === undefined || value === '') {
      const cur = typeof style.getPropertyValue === 'function' ? style.getPropertyValue(prop) : '';
      if (!cur) return false;
      if (typeof style.removeProperty === 'function') style.removeProperty(prop);
      else style.setProperty(prop, '');
      return true;
    }
    const next = String(value);
    if (typeof style.getPropertyValue === 'function' && style.getPropertyValue(prop) === next) {
      return false;
    }
    if (priority) style.setProperty(prop, next, priority);
    else style.setProperty(prop, next);
    return true;
  }

  /**
   * 幂等类名切换：当前状态已匹配目标态时跳过 DOM 写入。
   */
  function setClassIfChanged(node, className, enabled) {
    const cl = node && node.classList;
    if (!cl || typeof cl.contains !== 'function') return false;
    const want = Boolean(enabled);
    if (cl.contains(className) === want) return false;
    if (want) cl.add(className);
    else cl.remove(className);
    return true;
  }

  /**
   * 幂等 dataset 写入：旧值与新值一致时跳过 DOM 写入。
   */
  function setDatasetIfChanged(node, key, value) {
    const ds = node && node.dataset;
    if (!ds) return false;
    if (value === null || value === undefined) {
      if (!(key in ds)) return false;
      delete ds[key];
      return true;
    }
    const next = String(value);
    if (ds[key] === next) return false;
    ds[key] = next;
    return true;
  }

  const api = Object.freeze({
    hasHtmlSpecialChars,
    escapeHtml,
    escapeAttr,
    setTextIfChanged,
    setHtmlIfChanged,
    setAttrIfChanged,
    removeAttrIfPresent,
    setStylePropIfChanged,
    setClassIfChanged,
    setDatasetIfChanged
  });

  try {
    if (rootScope && typeof rootScope === 'object') {
      rootScope.__AGDomUtils = api;
    }
  } catch { }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
  return api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
