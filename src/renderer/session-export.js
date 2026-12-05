/* global __AG_LOCALIZE_DICT__ */
/**
 * Antigravity 聊天记录导出前端控制器 (session-export.js)
 *
 * 职责：
 * 1. 提供深浅主题自适应的 Shadow DOM 导出设置弹窗，支持 Markdown 与单文件自包含 HTML 格式。
 * 2. 支持范围选择（全部轮次或截至第 N 轮）与内容勾选项（用户消息、助手回答、思考过程、工具调用与输出）。
 * 3. 异步调用后端从本地 transcript.jsonl 原始源文本导出，优先系统保存对话框，降级支持浏览器原生保存与进度反馈。
 * 4. 暴露幂等 start() / openExportModal() / closeModal() / dispose() 供主渲染层与启停门禁统一管理。
 */
(function (rootScope) {
  'use strict';

  const SESSION_EXPORT_I18N = {
    'zh-CN': {
      modalTitle: '导出会话记录',
      closeAria: '关闭导出窗口',
      sessionLabel: '目标会话',
      formatLabel: '导出格式',
      formatMd: 'Markdown .md',
      formatHtml: '单文件 HTML .html',
      rangeLabel: '轮次范围',
      rangeAll: '全部轮次',
      rangeUntil: '截至指定轮次',
      turnUnit: '轮',
      totalTurnsInfo: '共 {count} 轮对话',
      loadingMeta: '正在读取会话信息…',
      contentLabel: '包含内容',
      optUser: '用户消息',
      optAssistant: '助手回答与超链接',
      optThinking: '思考过程',
      optTools: '工具调用与输出',
      attachmentsHint: '图片与附件仅保留文件名与原始路径引用',
      cancelBtn: '取消',
      exportBtn: '导出并保存',
      exporting: '正在导出长会话，请稍候…',
      exportSuccessSaved: '已导出并保存到 {path}',
      exportSuccessDownload: '已生成导出文件 {name}',
      exportCanceled: '已取消保存',
      exportFailed: '导出失败：{reason}',
      noSessionError: '未找到可导出的活动会话'
    },
    'zh-TW': {
      modalTitle: '匯出工作階段記錄',
      closeAria: '關閉匯出視窗',
      sessionLabel: '目標工作階段',
      formatLabel: '匯出格式',
      formatMd: 'Markdown .md',
      formatHtml: '單檔案 HTML .html',
      rangeLabel: '輪次範圍',
      rangeAll: '全部輪次',
      rangeUntil: '截至指定輪次',
      turnUnit: '輪',
      totalTurnsInfo: '共 {count} 輪對話',
      loadingMeta: '正在讀取工作階段資訊…',
      contentLabel: '包含內容',
      optUser: '使用者訊息',
      optAssistant: '助手回答與超連結',
      optThinking: '思考過程',
      optTools: '工具呼叫與輸出',
      attachmentsHint: '圖片與附件僅保留檔名與原始路徑參照',
      cancelBtn: '取消',
      exportBtn: '匯出並儲存',
      exporting: '正在匯出長工作階段，請稍候…',
      exportSuccessSaved: '已匯出並儲存至 {path}',
      exportSuccessDownload: '已產生匯出檔案 {name}',
      exportCanceled: '已取消儲存',
      exportFailed: '匯出失敗：{reason}',
      noSessionError: '未找到可匯出的作用中工作階段'
    },
    en: {
      modalTitle: 'Export Conversation',
      closeAria: 'Close export dialog',
      sessionLabel: 'Conversation',
      formatLabel: 'Format',
      formatMd: 'Markdown .md',
      formatHtml: 'Standalone HTML .html',
      rangeLabel: 'Turn range',
      rangeAll: 'All turns',
      rangeUntil: 'Up to turn',
      turnUnit: 'turns',
      totalTurnsInfo: '{count} turns total',
      loadingMeta: 'Reading session metadata…',
      contentLabel: 'Include sections',
      optUser: 'User messages',
      optAssistant: 'Assistant replies and links',
      optThinking: 'Thinking blocks',
      optTools: 'Tool calls and outputs',
      attachmentsHint: 'Images and attachments are exported as file names and source paths only',
      cancelBtn: 'Cancel',
      exportBtn: 'Export and Save',
      exporting: 'Exporting conversation…',
      exportSuccessSaved: 'Exported and saved to {path}',
      exportSuccessDownload: 'Generated export file {name}',
      exportCanceled: 'Save canceled',
      exportFailed: 'Export failed: {reason}',
      noSessionError: 'No active conversation available to export'
    }
  };

  function getExportCopy(lang) {
    const norm = String(lang || 'zh-CN');
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      return __AG_LOCALIZE_DICT__(norm, SESSION_EXPORT_I18N, 'sessionExport');
    }
    return SESSION_EXPORT_I18N[norm] || SESSION_EXPORT_I18N.en;
  }

  function formatStr(tpl, vars) {
    let out = String(tpl || '');
    if (vars && typeof vars === 'object') {
      for (const [k, v] of Object.entries(vars)) {
        out = out.split(`{${k}}`).join(String(v ?? ''));
      }
    }
    return out;
  }

  const MODAL_CSS = `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      z-index: 2147483644;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Segoe UI", system-ui, sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    * { box-sizing: border-box; }
    .ag-se-backdrop {
      position: fixed; inset: 0;
      background: rgba(0, 0, 0, 0.52);
      display: flex; align-items: center; justify-content: center;
      padding: 16px;
      animation: agSeFadeIn 140ms ease both;
    }
    .ag-se-card {
      width: min(440px, 100%);
      border-radius: 14px;
      background: #1b1d22;
      color: #f4f4f6;
      border: 1px solid rgba(255, 255, 255, 0.12);
      box-shadow: 0 20px 54px rgba(0, 0, 0, 0.56);
      overflow: hidden;
    }
    .ag-se-card[data-theme="light"] {
      background: #ffffff;
      color: #18181b;
      border: 1px solid rgba(15, 23, 42, 0.12);
      box-shadow: 0 18px 46px rgba(15, 23, 42, 0.16);
    }
    .ag-se-hdr {
      display: flex; align-items: center; justify-content: space-between;
      padding: 14px 16px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.09);
    }
    .ag-se-card[data-theme="light"] .ag-se-hdr { border-bottom-color: rgba(15, 23, 42, 0.08); }
    .ag-se-title { font-size: 14.5px; font-weight: 600; }
    .ag-se-close {
      width: 26px; height: 26px; border: 0; border-radius: 7px;
      background: transparent; color: inherit; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center; opacity: 0.72;
    }
    .ag-se-close:hover { background: rgba(255, 255, 255, 0.1); opacity: 1; }
    .ag-se-card[data-theme="light"] .ag-se-close:hover { background: rgba(15, 23, 42, 0.06); }
    .ag-se-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 13px; }
    .ag-se-session-box {
      padding: 8px 10px; border-radius: 9px;
      background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.08);
      font-size: 12px;
    }
    .ag-se-card[data-theme="light"] .ag-se-session-box {
      background: #f8fafc; border-color: rgba(15, 23, 42, 0.08);
    }
    .ag-se-session-name { font-weight: 600; word-break: break-word; }
    .ag-se-session-meta { margin-top: 3px; color: #9ca3af; font-size: 11.5px; }
    .ag-se-card[data-theme="light"] .ag-se-session-meta { color: #64748b; }
    .ag-se-field-label { font-size: 12px; font-weight: 600; margin-bottom: 6px; color: #d4d4d8; }
    .ag-se-card[data-theme="light"] .ag-se-field-label { color: #3f3f46; }
    .ag-se-seg {
      display: grid; grid-template-columns: 1fr 1fr; gap: 6px;
    }
    .ag-se-seg-btn {
      padding: 7px 10px; border-radius: 8px; font-size: 12.5px; font-weight: 500;
      border: 1px solid rgba(255, 255, 255, 0.12); background: transparent; color: inherit; cursor: pointer;
    }
    .ag-se-card[data-theme="light"] .ag-se-seg-btn { border-color: rgba(15, 23, 42, 0.14); }
    .ag-se-seg-btn.is-active {
      background: rgba(59, 130, 246, 0.18); border-color: #3b82f6; color: #93c5fd; font-weight: 600;
    }
    .ag-se-card[data-theme="light"] .ag-se-seg-btn.is-active {
      background: rgba(37, 99, 235, 0.1); border-color: #2563eb; color: #1d4ed8;
    }
    .ag-se-range-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .ag-se-radio {
      display: inline-flex; align-items: center; gap: 5px; font-size: 12.5px; cursor: pointer;
    }
    .ag-se-num {
      width: 68px; padding: 4px 7px; border-radius: 7px;
      border: 1px solid rgba(255, 255, 255, 0.16); background: rgba(255, 255, 255, 0.06);
      color: inherit; font-size: 12.5px;
    }
    .ag-se-card[data-theme="light"] .ag-se-num {
      border-color: rgba(15, 23, 42, 0.18); background: #ffffff;
    }
    .ag-se-checks { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .ag-se-chk {
      display: flex; align-items: center; gap: 7px; font-size: 12.5px; cursor: pointer;
      padding: 6px 8px; border-radius: 8px; background: rgba(255, 255, 255, 0.035);
    }
    .ag-se-card[data-theme="light"] .ag-se-chk { background: #f8fafc; }
    .ag-se-hint { font-size: 11.5px; color: #9ca3af; line-height: 1.4; }
    .ag-se-card[data-theme="light"] .ag-se-hint { color: #64748b; }
    .ag-se-status {
      padding: 8px 10px; border-radius: 8px; font-size: 12px; line-height: 1.45; word-break: break-all;
      background: rgba(255, 255, 255, 0.06); color: #e4e4e7;
    }
    .ag-se-card[data-theme="light"] .ag-se-status { background: #f1f5f9; color: #334155; }
    .ag-se-status[data-tone="ok"] { color: #34d399; }
    .ag-se-card[data-theme="light"] .ag-se-status[data-tone="ok"] { color: #059669; }
    .ag-se-status[data-tone="err"] { color: #f87171; }
    .ag-se-card[data-theme="light"] .ag-se-status[data-tone="err"] { color: #dc2626; }
    .ag-se-ftr {
      display: flex; align-items: center; justify-content: flex-end; gap: 8px;
      padding: 12px 16px; border-top: 1px solid rgba(255, 255, 255, 0.09);
    }
    .ag-se-card[data-theme="light"] .ag-se-ftr { border-top-color: rgba(15, 23, 42, 0.08); }
    .ag-se-btn {
      padding: 7px 14px; border-radius: 8px; font-size: 12.5px; font-weight: 500;
      border: 1px solid rgba(255, 255, 255, 0.14); background: transparent; color: inherit; cursor: pointer;
    }
    .ag-se-card[data-theme="light"] .ag-se-btn { border-color: rgba(15, 23, 42, 0.16); }
    .ag-se-btn.is-primary {
      background: #2563eb; border-color: #2563eb; color: #ffffff; font-weight: 600;
    }
    .ag-se-btn:disabled { opacity: 0.55; cursor: wait; }
    @keyframes agSeFadeIn { from { opacity: 0; } to { opacity: 1; } }
  `;

  async function saveViaBrowserFallback(win, doc, content, suggestedFilename, format) {
    const mime = format === 'html' ? 'text/html;charset=utf-8' : 'text/markdown;charset=utf-8';
    const ext = format === 'html' ? '.html' : '.md';
    if (win && typeof win.showSaveFilePicker === 'function') {
      try {
        const handle = await win.showSaveFilePicker({
          suggestedName: suggestedFilename,
          types: [{
            description: format === 'html' ? 'HTML Document' : 'Markdown Document',
            accept: { [format === 'html' ? 'text/html' : 'text/markdown']: [ext] }
          }]
        });
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        return { ok: true, canceled: false, savedName: handle.name || suggestedFilename, method: 'file-picker' };
      } catch (err) {
        if (err && (err.name === 'AbortError' || String(err.message || '').toLowerCase().includes('abort'))) {
          return { ok: true, canceled: true };
        }
      }
    }
    // 标准 Blob 下载回退
    try {
      const BlobCtor = win?.Blob || (typeof Blob !== 'undefined' ? Blob : null);
      const UrlObj = win?.URL || (typeof URL !== 'undefined' ? URL : null);
      if (BlobCtor && UrlObj && typeof UrlObj.createObjectURL === 'function' && doc?.createElement) {
        const blob = new BlobCtor([content], { type: mime });
        const blobUrl = UrlObj.createObjectURL(blob);
        const a = doc.createElement('a');
        a.href = blobUrl;
        a.download = suggestedFilename;
        a.style.display = 'none';
        (doc.body || doc.documentElement)?.appendChild?.(a);
        a.click();
        setTimeout(() => {
          try { a.remove(); } catch { }
          try { UrlObj.revokeObjectURL(blobUrl); } catch { }
        }, 1200);
        return { ok: true, canceled: false, savedName: suggestedFilename, method: 'blob-download' };
      }
    } catch (err) {
      return { ok: false, error: err?.message || 'Browser save failed' };
    }
    return { ok: false, error: 'Save API unavailable' };
  }

  function createSessionExportController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    let currentLang = options.lang || 'zh-CN';
    let currentTheme = options.theme === 'light' ? 'light' : 'dark';
    let started = false;
    let modalHost = null;
    let keydownHandler = null;

    function resolveThemeNow() {
      if (typeof options.getTheme === 'function') {
        try { return options.getTheme() === 'light' ? 'light' : 'dark'; } catch { }
      }
      return currentTheme;
    }

    function resolveLangNow() {
      if (typeof options.getLang === 'function') {
        try { return options.getLang() || currentLang; } catch { }
      }
      return currentLang;
    }

    function closeModal() {
      if (keydownHandler && doc) {
        try { doc.removeEventListener('keydown', keydownHandler, true); } catch { }
        keydownHandler = null;
      }
      if (modalHost) {
        try { modalHost.remove(); } catch { }
        modalHost = null;
      }
    }

    function openExportModal(params = {}) {
      if (!doc) return { ok: false, error: 'DOM unavailable' };
      if (!started) start();
      closeModal();

      const lang = resolveLangNow();
      const theme = resolveThemeNow();
      const copy = getExportCopy(lang);
      const fallbackSid = typeof options.getActiveSessionId === 'function' ? options.getActiveSessionId() : '';
      const fallbackTitle = typeof options.getActiveSessionTitle === 'function' ? options.getActiveSessionTitle() : '';
      const sessionId = String(params.sessionId || fallbackSid || '').trim();
      const sessionTitle = String(params.sessionTitle || fallbackTitle || '').trim();

      modalHost = doc.createElement('div');
      modalHost.id = 'ag-session-export-modal-host';
      modalHost.setAttribute('data-ag-ws-owned', 'true');
      const sr = modalHost.attachShadow ? modalHost.attachShadow({ mode: 'open' }) : modalHost;
      const style = doc.createElement('style');
      style.textContent = MODAL_CSS;
      sr.appendChild(style);

      const state = {
        format: 'md',
        rangeMode: 'all',
        maxTurn: 1,
        totalTurns: 0,
        includeUser: true,
        includeAssistant: true,
        includeThinking: false,
        includeTools: false,
        busy: false
      };

      const backdrop = doc.createElement('div');
      backdrop.className = 'ag-se-backdrop';
      backdrop.setAttribute('data-testid', 'ag-export-modal-backdrop');
      backdrop.addEventListener('mousedown', (ev) => {
        if (ev.target === backdrop && !state.busy) closeModal();
      });

      const card = doc.createElement('div');
      card.className = 'ag-se-card';
      card.setAttribute('data-theme', theme);
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('data-testid', 'ag-export-modal');

      card.innerHTML = `
        <div class="ag-se-hdr">
          <div class="ag-se-title">${copy.modalTitle}</div>
          <button type="button" class="ag-se-close" id="ag-se-close" aria-label="${copy.closeAria}">✕</button>
        </div>
        <div class="ag-se-body">
          <div class="ag-se-session-box">
            <div class="ag-se-session-name" id="ag-se-sname"></div>
            <div class="ag-se-session-meta" id="ag-se-smeta">${copy.loadingMeta}</div>
          </div>
          <div>
            <div class="ag-se-field-label">${copy.formatLabel}</div>
            <div class="ag-se-seg">
              <button type="button" class="ag-se-seg-btn is-active" id="ag-se-fmt-md" data-fmt="md">${copy.formatMd}</button>
              <button type="button" class="ag-se-seg-btn" id="ag-se-fmt-html" data-fmt="html">${copy.formatHtml}</button>
            </div>
          </div>
          <div>
            <div class="ag-se-field-label">${copy.rangeLabel}</div>
            <div class="ag-se-range-row">
              <label class="ag-se-radio"><input type="radio" name="ag-se-range" value="all" checked> ${copy.rangeAll}</label>
              <label class="ag-se-radio"><input type="radio" name="ag-se-range" value="until"> ${copy.rangeUntil}</label>
              <input type="number" class="ag-se-num" id="ag-se-max-turn" min="1" value="1" disabled>
              <span style="font-size:12px;opacity:.75">${copy.turnUnit}</span>
            </div>
          </div>
          <div>
            <div class="ag-se-field-label">${copy.contentLabel}</div>
            <div class="ag-se-checks">
              <label class="ag-se-chk"><input type="checkbox" id="ag-se-chk-user" checked> ${copy.optUser}</label>
              <label class="ag-se-chk"><input type="checkbox" id="ag-se-chk-asst" checked> ${copy.optAssistant}</label>
              <label class="ag-se-chk"><input type="checkbox" id="ag-se-chk-think"> ${copy.optThinking}</label>
              <label class="ag-se-chk"><input type="checkbox" id="ag-se-chk-tools"> ${copy.optTools}</label>
            </div>
          </div>
          <div class="ag-se-hint">${copy.attachmentsHint}</div>
          <div class="ag-se-status" id="ag-se-status" hidden></div>
        </div>
        <div class="ag-se-ftr">
          <button type="button" class="ag-se-btn" id="ag-se-cancel">${copy.cancelBtn}</button>
          <button type="button" class="ag-se-btn is-primary" id="ag-se-submit" data-testid="ag-export-submit">${copy.exportBtn}</button>
        </div>
      `;

      backdrop.appendChild(card);
      sr.appendChild(backdrop);
      (doc.body || doc.documentElement)?.appendChild?.(modalHost);

      const q = (id) => sr.querySelector(`#${id}`);
      const sNameEl = q('ag-se-sname');
      const sMetaEl = q('ag-se-smeta');
      const fmtMdBtn = q('ag-se-fmt-md');
      const fmtHtmlBtn = q('ag-se-fmt-html');
      const maxTurnInput = q('ag-se-max-turn');
      const chkUser = q('ag-se-chk-user');
      const chkAsst = q('ag-se-chk-asst');
      const chkThink = q('ag-se-chk-think');
      const chkTools = q('ag-se-chk-tools');
      const statusEl = q('ag-se-status');
      const submitBtn = q('ag-se-submit');
      const cancelBtn = q('ag-se-cancel');
      const closeBtn = q('ag-se-close');

      sNameEl.textContent = sessionTitle || sessionId || copy.noSessionError;
      if (!sessionId) {
        sMetaEl.textContent = copy.noSessionError;
        submitBtn.disabled = true;
      }

      const setStatus = (text, tone = 'info') => {
        if (!statusEl) return;
        statusEl.hidden = !text;
        statusEl.textContent = String(text || '');
        statusEl.setAttribute('data-tone', tone);
      };

      const setFormat = (fmt) => {
        state.format = fmt === 'html' ? 'html' : 'md';
        fmtMdBtn.classList.toggle('is-active', state.format === 'md');
        fmtHtmlBtn.classList.toggle('is-active', state.format === 'html');
      };
      fmtMdBtn.addEventListener('click', () => setFormat('md'));
      fmtHtmlBtn.addEventListener('click', () => setFormat('html'));

      for (const radio of Array.from(sr.querySelectorAll('input[name="ag-se-range"]'))) {
        radio.addEventListener('change', () => {
          state.rangeMode = radio.value === 'until' ? 'until' : 'all';
          maxTurnInput.disabled = state.rangeMode !== 'until';
        });
      }

      closeBtn.addEventListener('click', () => { if (!state.busy) closeModal(); });
      cancelBtn.addEventListener('click', () => { if (!state.busy) closeModal(); });

      keydownHandler = (ev) => {
        if (ev.key === 'Escape' && !state.busy) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          closeModal();
        }
      };
      doc.addEventListener('keydown', keydownHandler, true);

      // 异步拉取会话元数据（真实轮次总数与标题）
      if (sessionId && typeof options.fetchExportMeta === 'function') {
        Promise.resolve(options.fetchExportMeta(sessionId)).then((meta) => {
          if (!modalHost || !modalHost.isConnected) return;
          if (meta && meta.ok) {
            state.totalTurns = Number(meta.totalTurns || 0);
            if (!sessionTitle && meta.title) sNameEl.textContent = meta.title;
            sMetaEl.textContent = formatStr(copy.totalTurnsInfo, { count: state.totalTurns });
            if (state.totalTurns > 0) {
              maxTurnInput.max = String(state.totalTurns);
              maxTurnInput.value = String(state.totalTurns);
              state.maxTurn = state.totalTurns;
            }
          } else {
            sMetaEl.textContent = meta?.error || sessionId;
          }
        }).catch(() => {
          if (sMetaEl) sMetaEl.textContent = sessionId;
        });
      } else if (sessionId) {
        sMetaEl.textContent = sessionId;
      }

      submitBtn.addEventListener('click', async () => {
        if (state.busy || !sessionId) return;
        state.busy = true;
        submitBtn.disabled = true;
        cancelBtn.disabled = true;
        setStatus(copy.exporting, 'info');

        const reqPayload = {
          conversationId: sessionId,
          sessionTitle: sessionTitle || sNameEl.textContent || '',
          format: state.format,
          maxTurn: state.rangeMode === 'until' ? Math.max(1, Number(maxTurnInput.value) || 1) : null,
          includeUser: Boolean(chkUser.checked),
          includeAssistant: Boolean(chkAsst.checked),
          includeThinking: Boolean(chkThink.checked),
          includeTools: Boolean(chkTools.checked),
          useSaveDialog: true
        };

        try {
          if (typeof options.runExport !== 'function') {
            throw new Error('Export bridge unavailable');
          }
          const res = await options.runExport(reqPayload);
          if (!res || res.ok === false) {
            setStatus(formatStr(copy.exportFailed, { reason: res?.error || 'Unknown error' }), 'err');
          } else if (res.canceled) {
            setStatus(copy.exportCanceled, 'info');
          } else if (res.savedPath) {
            setStatus(formatStr(copy.exportSuccessSaved, { path: res.savedPath }), 'ok');
            if (typeof options.onToast === 'function') {
              options.onToast(formatStr(copy.exportSuccessSaved, { path: res.savedPath }));
            }
          } else if (typeof res.content === 'string') {
            const fname = res.suggestedFilename || `session.${state.format}`;
            const saved = await saveViaBrowserFallback(win, doc, res.content, fname, state.format);
            if (saved.canceled) {
              setStatus(copy.exportCanceled, 'info');
            } else if (saved.ok) {
              setStatus(formatStr(copy.exportSuccessDownload, { name: saved.savedName || fname }), 'ok');
              if (typeof options.onToast === 'function') {
                options.onToast(formatStr(copy.exportSuccessDownload, { name: saved.savedName || fname }));
              }
            } else {
              setStatus(formatStr(copy.exportFailed, { reason: saved.error || 'Save failed' }), 'err');
            }
          } else {
            setStatus(formatStr(copy.exportFailed, { reason: 'Empty export payload' }), 'err');
          }
        } catch (err) {
          setStatus(formatStr(copy.exportFailed, { reason: err?.message || String(err) }), 'err');
        } finally {
          state.busy = false;
          if (submitBtn) submitBtn.disabled = false;
          if (cancelBtn) cancelBtn.disabled = false;
        }
      });

      return { ok: true, sessionId };
    }

    function start() {
      started = true;
    }

    function setLang(nextLang) {
      if (nextLang) currentLang = String(nextLang);
    }

    function setTheme(nextTheme) {
      if (nextTheme === 'light' || nextTheme === 'dark') {
        currentTheme = nextTheme;
        const card = modalHost?.shadowRoot?.querySelector?.('.ag-se-card');
        if (card) card.setAttribute('data-theme', currentTheme);
      }
    }

    function dispose() {
      started = false;
      closeModal();
    }

    return {
      start,
      openExportModal,
      closeModal,
      setLang,
      setTheme,
      dispose,
      isOpen: () => Boolean(modalHost && modalHost.isConnected)
    };
  }

  const exported = {
    SESSION_EXPORT_I18N,
    getExportCopy,
    createSessionExportController
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGSessionExport = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
