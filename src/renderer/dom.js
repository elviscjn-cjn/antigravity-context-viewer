const __AG_DOM_UTILS__ = (function (rootScope) {
  'use strict';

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

  function escapeAttr(input) {
    return escapeHtml(input);
  }

  function setTextIfChanged(node, value) {
    if (!node) return false;
    const next = value === null || value === undefined ? '' : String(value);
    if (node.textContent === next) return false;
    node.textContent = next;
    return true;
  }

  function setHtmlIfChanged(node, html) {
    if (!node) return false;
    const next = html === null || html === undefined ? '' : String(html);
    if (node.innerHTML === next) return false;
    node.innerHTML = next;
    return true;
  }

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

  function setClassIfChanged(node, className, enabled) {
    const cl = node && node.classList;
    if (!cl || typeof cl.contains !== 'function') return false;
    const want = Boolean(enabled);
    if (cl.contains(className) === want) return false;
    if (want) cl.add(className);
    else cl.remove(className);
    return true;
  }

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
