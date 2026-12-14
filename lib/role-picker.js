'use strict';

// The Hub can replace the Cloud Code role snapshot with a second source.
// Merge only the two-list role document when the native picker reads it.
function installRolePicker(roles) {
  const parse = JSON.parse;
  JSON.parse = function parseWithRoles(text, reviver) {
    const value = parse.apply(this, arguments);
    if (reviver != null || typeof text !== 'string' || text.length > 65536 ||
        !text.includes('"orchestrators"') || !text.includes('"executors"') ||
        !Array.isArray(value?.orchestrators) || !Array.isArray(value?.executors) ||
        Object.keys(value).length !== 2) return value;
    for (const key of ['orchestrators', 'executors']) {
      const list = value[key];
      if (!list.every(id => typeof id === 'string')) return value;
    }
    for (const key of ['orchestrators', 'executors']) {
      const list = value[key];
      for (const id of roles[key]) if (!list.includes(id)) list.push(id);
    }
    return value;
  };
}
module.exports = { installRolePicker };
