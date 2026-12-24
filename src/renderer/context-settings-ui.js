const {
  buildNativeSettingsPageCss,
  buildNativeSettingsPageHtml,
  doesPredictionTouchGoogleDirectApi,
  initContextSettingsUI,
  renderContextSettingsUI,
  buildCompactionProgressPageHtml,
  renderCompactionProgressPage,
  buildHostAccountsPageHtml,
  initHostAccountsPage,
  renderHostAccountsPage,
  buildComposerGlowPageHtml,
  initComposerGlowPage,
  renderComposerGlowPage,
  beginAccountQuotaRefreshMotion,
  completeAccountQuotaRefreshMotion,
  abortAllAccountQuotaRefreshMotions,
  buildAccountQuotaBarsSpec,
  buildAccountsTokenCalibrationIndex,
  resolveAccountBarTokenEstimate,
  resolveAccountVerifiedModelsMeta,
  formatHumanPoolTitle,
  SETTINGS_SUBPAGES,
  resolveSubpageForSection,
  setContextSettingsView,
  bindLiquidGlassPillTabs,
  enhanceNativeSelect,
  closeAllNativeDropdowns,
  buildPluginSettingsSearchIndex,
  getPluginSettingsSearchIndexCacheStats,
  clearPluginSettingsSearchIndexCacheForTest,
  matchPluginSettingsSearch,
  SETTING_SINCE_VERSIONS,
  normalizeSettingVersion,
  isSettingNewInCurrentVersion,
  resolveSettingSinceVersion,
  syncSettingVersionBadges,
  AGContextSettingsUI
} = (function () {
  'use strict';

  function doesPredictionTouchGoogleDirectApi(settings) {
    var tfx = (settings && typeof settings === 'object' && settings.typingPredictionFx && typeof settings.typingPredictionFx === 'object')
      ? settings.typingPredictionFx
      : {};
    var backend = (typeof tfx.predictBackend === 'string' && tfx.predictBackend.trim())
      ? tfx.predictBackend.trim()
      : 'host_account';
    var strict = tfx.predictStrictIsolation !== false;
    if (backend === 'local_only') return false;
    if ((backend === 'external_models' || backend === 'custom_endpoint') && strict) return false;
    return true;
  }

  function captureSettingsScrollGuard(root, container, extraNodes) {
    var entries = [];
    var seen = new Set();
    var pushNode = function (el) {
      if (!el || seen.has(el) || el.nodeType !== 1) return;
      seen.add(el);
      var st = Math.max(0, Number(el.scrollTop) || 0);
      var sl = Math.max(0, Number(el.scrollLeft) || 0);
      if (!(st > 0 || sl > 0)) return;
      var sh = Number(el.scrollHeight || 0);
      var ch = Number(el.clientHeight || 0);
      var sw = Number(el.scrollWidth || 0);
      var cw = Number(el.clientWidth || 0);
      var prevMaxTop = sh > ch ? Math.max(0, sh - ch) : 0;
      var prevMaxLeft = sw > cw ? Math.max(0, sw - cw) : 0;
      entries.push({
        el: el,
        scrollTop: st,
        scrollLeft: sl,
        prevMaxTop: prevMaxTop,
        prevMaxLeft: prevMaxLeft,
        atBottom: prevMaxTop > 0 && st > 0 && (prevMaxTop - st) <= 4
      });
    };
    if (Array.isArray(extraNodes)) {
      for (var i = 0; i < extraNodes.length; i++) pushNode(extraNodes[i]);
    }
    var cur = container || root;
    var hops = 0;
    while (cur && hops < 24) {
      pushNode(cur);
      var next = cur.parentElement || null;
      if (!next && cur.host) next = cur.host;
      if (!next && typeof cur.getRootNode === 'function') {
        var rn = cur.getRootNode();
        if (rn && rn !== cur && rn.host) next = rn.host;
      }
      cur = next;
      hops += 1;
    }
    if (root && root !== container) {
      pushNode(root);
      if (root.host) pushNode(root.host);
    }
    var ownerDoc = (container && container.ownerDocument) || (root && root.ownerDocument) || (typeof document !== 'undefined' ? document : null);
    var ownerWin = (ownerDoc && ownerDoc.defaultView) || (typeof window !== 'undefined' ? window : null);
    return { entries: entries, win: ownerWin };
  }

  function applySettingsScrollEntry(entry, onlyIfResetToZero) {
    if (!entry || !entry.el || entry.el.isConnected === false) return;
    var el = entry.el;
    if (entry.scrollTop > 0 || entry.atBottom) {
      var sh = Number(el.scrollHeight || 0);
      var ch = Number(el.clientHeight || 0);
      var curMaxTop = sh > ch ? Math.max(0, sh - ch) : -1;
      var targetTop = entry.scrollTop;
      if (curMaxTop > 0) {
        targetTop = (entry.atBottom && curMaxTop >= entry.prevMaxTop)
          ? curMaxTop
          : Math.min(entry.scrollTop, curMaxTop);
      }
      if (targetTop > 0) {
        var curTop = Number(el.scrollTop || 0);
        if (!onlyIfResetToZero || curTop === 0) {
          if (curTop !== targetTop) {
            try { el.scrollTop = targetTop; } catch { }
          }
        }
      }
    }
    if (entry.scrollLeft > 0) {
      var sw = Number(el.scrollWidth || 0);
      var cw = Number(el.clientWidth || 0);
      var curMaxLeft = sw > cw ? Math.max(0, sw - cw) : -1;
      var targetLeft = curMaxLeft > 0 ? Math.min(entry.scrollLeft, curMaxLeft) : entry.scrollLeft;
      if (targetLeft > 0) {
        var curLeft = Number(el.scrollLeft || 0);
        if (!onlyIfResetToZero || curLeft === 0) {
          if (curLeft !== targetLeft) {
            try { el.scrollLeft = targetLeft; } catch { }
          }
        }
      }
    }
  }

  function restoreSettingsScrollGuard(guard) {
    if (!guard || !guard.entries || !guard.entries.length) return;
    for (var i = 0; i < guard.entries.length; i++) {
      applySettingsScrollEntry(guard.entries[i], false);
    }
    var raf = guard.win && typeof guard.win.requestAnimationFrame === 'function' ? guard.win.requestAnimationFrame : null;
    if (raf) {
      raf(function () {
        for (var j = 0; j < guard.entries.length; j++) {
          applySettingsScrollEntry(guard.entries[j], true);
        }
      });
    }
  }

  function resolveTypingPredictionFxHelper() {
    if (typeof globalThis !== 'undefined' && globalThis.AGTypingPredictionFx) return globalThis.AGTypingPredictionFx;
    if (typeof window !== 'undefined' && window.AGTypingPredictionFx) return window.AGTypingPredictionFx;
    if (typeof require === 'function') {
      try { return require('./typing-prediction-fx.js'); } catch { }
    }
    return null;
  }

  function resolveDynamicBgHelper() {
    if (typeof globalThis !== 'undefined' && globalThis.AGDynamicBg) return globalThis.AGDynamicBg;
    if (typeof window !== 'undefined' && window.AGDynamicBg) return window.AGDynamicBg;
    if (typeof require === 'function') {
      try { return require('./dynamic-bg.js'); } catch { }
    }
    return null;
  }

  function resolveStarBadgeHelper() {
    if (typeof globalThis !== 'undefined' && globalThis.AGStarFounderBadge) return globalThis.AGStarFounderBadge;
    if (typeof window !== 'undefined' && window.AGStarFounderBadge) return window.AGStarFounderBadge;
    if (typeof require === 'function') {
      try { return require('./star-founder-badge.js'); } catch { }
    }
    return null;
  }

  function resolveQuickPortalHelper() {
    if (typeof globalThis !== 'undefined' && globalThis.AGQuickIssuePrPortal) return globalThis.AGQuickIssuePrPortal;
    if (typeof window !== 'undefined' && window.AGQuickIssuePrPortal) return window.AGQuickIssuePrPortal;
    if (typeof require === 'function') {
      try { return require('./quick-issue-pr-portal.js'); } catch { }
    }
    return null;
  }

  // @ag-ide-exclude-start:config-backup-sync
  function resolveConfigBackupSyncHelper() {
    if (typeof globalThis !== 'undefined' && globalThis.AGConfigBackupSyncUI) return globalThis.AGConfigBackupSyncUI;
    if (typeof window !== 'undefined' && window.AGConfigBackupSyncUI) return window.AGConfigBackupSyncUI;
    if (typeof require === 'function') {
      try { return require('./config-backup-sync-ui.js'); } catch { }
    }
    return null;
  }
  // @ag-ide-exclude-end:config-backup-sync

  function nsT(key, vars, fallback) {
    if (typeof t === 'function') {
      var res = t(key, vars);
      if (res && res !== key) return res;
    }
    var g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    if (g && typeof g.__AG_T__ === 'function') {
      var res2 = g.__AG_T__(key, vars);
      if (res2 && res2 !== key) return res2;
    }
    var fb = typeof fallback === 'string' ? fallback : key;
    if (vars && typeof vars === 'object') {
      return fb.replace(/\{(\w+)\}/g, function (_, k) { return vars[k] !== undefined ? String(vars[k]) : ''; });
    }
    return fb;
  }

  function byId(root, id) {
    if (!root || !id) return null;
    if (typeof root.getElementById === 'function') {
      const hit = root.getElementById(id);
      if (hit) return hit;
    }
    if (typeof root.querySelector === 'function') {
      return root.querySelector('#' + id);
    }
    return null;
  }

  const LOCAL_EXTRA_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      cliColorTitle: 'CLI 图标颜色',
      cliColorDesc: '自定义右上角终端入口图标配色，支持跟随客户端强调色、单色或调色板自选',
      cliColorAccent: '跟随强调色',
      cliColorMono: '纯白或中性单色',
      cliColorCustom: '自定义颜色',
      cliColorPickAria: '选择 CLI 图标自定义颜色',
      auxCoexistTitle: '辅助栏布局模式',
      auxCoexistDesc: '在标签页与并排布局之间切换，并与辅助栏顶栏保持同步',
      auxCoexistTab: '标签页',
      auxCoexistSplit: '并排',
      auxLayoutShortcutTitle: '布局切换快捷键',
      auxLayoutShortcutDesc: '无辅助栏时按下该组合键在标签页与并排之间切换，点击输入框后按下新组合键即可修改',
      auxLayoutShortcutReset: '恢复默认',
      auxLayoutShortcutAria: '设置布局切换全局快捷键',
      mainCapsuleTitle: '主窗五槽位胶囊',
      mainCapsuleDesc: '在主窗会话头打开 IDE 左侧显示五槽位指标胶囊，关闭后完全回到原生界面',
      topbarUsageStyleTitle: '右上角用量呈现',
      topbarUsageStyleDesc: '在五槽位图标胶囊与经典数字条间直接切换 · 经典条展示额度、上下文、速率、总量与 CLI',
      topbarUsageStyleCapsule: '五槽位胶囊',
      topbarUsageStyleClassic: '经典数字条',
      topbarUsageStyleOff: '隐藏',
      showTopbarThemeSwitchTitle: '左上角明暗主题切换',
      showTopbarThemeSwitchDesc: '在窗口左上角菜单栏显示浅色、自动、深色快捷切换开关，关闭后隐藏该入口',
      sessionFourViewsTitle: '会话内检视视图',
      sessionFourViewsDesc: '在主会话标题下方显示对话、时间线、完整工作台与 Swarm 页签，关闭后完全回到原生界面',
      profileHomeTitle: '个人 Token 用量主页',
      profileHomeDesc: '在主内容区提供独立个人用量主页与左起热力图，关闭后隐藏全部入口并移除页面',
      statusPillTitle: '会话状态胶囊',
      statusPillDesc: '在会话标题右侧显示状态胶囊与一键归档菜单，仅限会话页展示',
      statusPillLangTitle: '状态胶囊语言',
      statusPillLangDesc: '选择状态胶囊标签语言，支持跟随插件语言或强制中英文',
      statusPillLangAuto: '跟随插件',
      statusPillLangZh: '中文',
      statusPillLangEn: 'English',
      rightPaneNativePopoverTitle: '内置上下文浮层右栏入口',
      rightPaneNativePopoverDesc: '在客户端内置上下文浮层底部增加打开右栏会话详情的入口按钮',
      rightPaneRecentTurnsTitle: '右栏显示近期相邻轮次',
      rightPaneRecentTurnsDesc: '在右栏会话详情首屏展示最近数轮同口径变化、独立缓存读取与消息跳转按钮',
      compactAutoOpenOverviewTitle: '新会话自动展开概览栏',
      compactAutoOpenOverviewDesc: '精简模式下新建或切换至新会话时自动展开一次右侧概览栏；当前会话手动收起后不再弹回',
      displayModeTitle: '面板显示模式',
      displayModeDesc: '精简模式嵌入原生概览右栏只看上下文与额度，完整模式保留全部卡片与自定义模块排序',
      displayModeFull: '完整模式',
      displayModeCompact: '精简模式',
      displayModeCompareBtn: '对比预览双模式',
      modePresetsTitle: '编辑模式预设模块',
      modePresetsDesc: '分别为精简模式与完整模式勾选需要展示的辅助模块，两套配置互不覆盖、切换即生效',
      modePresetsTabCompact: '精简模式预设',
      modePresetsTabFull: '完整模式预设',
      modePresetsReset: '恢复默认',
      modePresetsItemStatusPill: '会话状态胶囊',
      modePresetsItemStatusPillDesc: '标题旁表情状态与快捷归档',
      modePresetsItemComposerBar: '底部状态栏',
      modePresetsItemComposerBarDesc: '轮次、速度、缓存命中与额度',
      modePresetsItemTopbarUsage: '顶栏进度/额度条',
      modePresetsItemTopbarUsageDesc: '顶部上下文占用与 5H/7D 余额',
      modePresetsItemRadialOrb: '快捷悬浮球',
      modePresetsItemRadialOrbDesc: '环形快捷功能入口',
      modePresetsItemFourViews: '会话内检视视图',
      modePresetsItemFourViewsDesc: '对话、时间线、完整工作台与 Swarm',
      modePresetsItemProfileHome: '个人主页与侧栏入口',
      modePresetsItemProfileHomeDesc: '独立 Token 用量主页与热力图',
      sidebarStatusIconTitle: '侧栏显示会话状态图标',
      sidebarStatusIconDesc: '在左侧会话标题左侧常驻显示对应状态的动态图标，关闭后立即移除',
      sidebarStatusReserveSpaceTitle: '未设状态保留对齐空位',
      sidebarStatusReserveSpaceDesc: '为未设置状态的会话保留图标宽度占位，使侧栏标题左边缘对齐',
      sidebarStatusFilterBarTitle: '侧栏显示状态筛选条',
      sidebarStatusFilterBarDesc: '在已置顶分组上方显示各状态计数与待我处理筛选胶囊，支持多选过滤',
      sidebarStatusRememberFilterTitle: '记住侧栏状态筛选',
      sidebarStatusRememberFilterDesc: '重启客户端后保留上次激活的侧栏状态筛选条件，默认关闭',
      sidebarRecentEnabledTitle: '侧栏显示「最近会话」分区',
      sidebarRecentEnabledDesc: '在已置顶上方展示固定数量滑窗，自动淘汰较早会话且不触碰系统置顶；也可在原生侧栏自定义菜单中配置',
      sidebarRecentLimitTitle: '最近会话最多显示数量',
      sidebarRecentLimitDesc: '超出该数量的较早会话自动滑出窗口，默认 5 条（范围 1 至 30 条）',
      sidebarRecentLimitUnit: '条',
      sidebarRecentSortByTitle: '最近会话排序口径',
      sidebarRecentSortByDesc: '按最近活跃、最新创建或状态优先级（阻塞 > 待审 > 进行中）动态排序',
      sidebarRecentSortLastActive: '最近活跃',
      sidebarRecentSortCreatedAt: '最新创建',
      sidebarRecentSortStatusPriority: '状态优先',
      sidebarRecentScopeTitle: '最近会话覆盖范围',
      sidebarRecentScopeDesc: '跨全部项目聚合，或仅展示当前工作区项目（无活跃项目时自动回退全部）',
      sidebarRecentScopeAll: '全部项目',
      sidebarRecentScopeCurrentProject: '仅当前项目',
      sidebarRecentSyncFilterTitle: '状态筛选同步截断前 N 条',
      sidebarRecentSyncFilterDesc: '激活顶部状态筛选条时自动启用「最近 N 条」截断，默认关闭',
      sidebarRecentNeedEnabledHint: '请先开启「侧栏显示最近会话分区」',
      fileLinkContextMenuTitle: '对话文件链接右键定位',
      fileLinkContextMenuDesc: '右键点击对话中的本地文件链接时提供安全打开、选择打开方式、文件夹定位与复制路径',
      localHtmlGuardTitle: '大体积本地 HTML 防卡死保护',
      panelRescueTitle: '侧栏救援',
      panelRescueDesc: '如果某个会话因重开超长 HTML 而卡死，请在其他正常会话中清除侧栏状态。',
      panelRescueBtn: '清除侧栏状态',
      panelRescueQuestion: '清除所有会话的侧栏状态？',
      panelRescueRisk: '为避免超长 HTML 在下次打开会话时再次卡死，将清除所有会话记住的侧栏标签和打开状态。正在运行的 Computer Use 视图、侧栏对话窗口和其他已打开的侧栏面板可能会关闭，未保存的操作可能丢失。聊天记录、草稿和原文件将保留。确定继续吗？',
      panelRescueCancel: '取消',
      panelRescueApply: '确认清除',
      panelRescueBusy: '正在清除侧栏状态…',
      panelRescueDone: '已清除侧栏状态。请重新打开受影响的会话。',
      panelRescueRestart: '已清理保存的状态。当前窗口可能仍有打开的面板，请保存工作并重启客户端。',
      panelRescuePartial: '只关闭了当前窗口的侧栏，无法确认已清除重开状态。',
      panelRescueError: '未能完整清除侧栏状态。请检查客户端版本后重试。',
      panelRescuePosTitle: '侧栏救援快捷入口位置',
      panelRescuePosDesc: '可自选停靠于左侧边栏主导航或会话栏（不挂载至悬浮球或对话区），一键弹出确认并重置卡死侧栏',
      panelRescuePosOff: '关闭',
      panelRescuePosSidebarNav: '左侧主导航',
      panelRescuePosSidebarBar: '左侧会话栏',
      wsTreeCtxTitle: '侧栏文件树增强右键菜单',
      wsTreeCtxDesc: '在侧栏 Workspace 文件树右键提供安全打开、新建、重命名、复制剪切粘贴与移至回收站（不直接硬删）',
      auxFileTabsTitle: '原生侧栏多文件标签页与 HTML 双模预览',
      auxFileTabsDesc: '在右侧辅助栏原生标签栏中打开多个文件、支持轻编辑乐观锁保存及本地 HTML 安全沙箱渲染与源码双模切换',
      wsTreeSingleClickTabTitle: '文件树单击默认在侧栏新标签页打开',
      wsTreeSingleClickTabDesc: '开启后单击侧栏文件树节点时直接打开新标签页，不再覆盖当前预览槽位',
      localHtmlGuardDesc: '点击超大或压缩单行本地 HTML 文件时拦截内置源码预览，提示一键在外部浏览器打开',
      composerDraftPersistenceTitle: '未发送草稿恢复',
      draftOptions: '草稿设置',
      draftInterval: '自动保存',
      draftDays: '保留天数',
      draftCount: '最多会话数',
      draftCapacity: '总容量（MiB）',
      draftAttachments: '备份附件',
      draftFilesHelp: '主开关和附件开关都开启后，才会备份输入框可读取的图片、音视频和文档原件。附件和文字共用总容量。恢复时由你勾选并确认重新附加。',
      draftPruneHelp: '文字和附件共用总容量。超限时按会话从旧到新清理。调低上限并保存，可能立即删除旧草稿。',
      draftRecommended: '恢复默认',
      draftApply: '保存',
      draftSaved: '草稿设置已保存',
      draftInvalid: '请输入范围内的整数。',
      draftFailed: '保存或清理未完成，请检查文件夹后重试。',
      composerDraftFolderBtn: '选择文件夹',
      composerDraftSetFolderBtn: '设置保存目录',
      composerDraftMoveFolderBtn: '更改并迁移目录',
      composerDraftOpenBtn: '打开目录',
      composerDraftResetBtn: '恢复默认目录',
      composerDraftPathLabel: '当前目录',
      composerDraftDefault: '默认文件夹',
      composerDraftCustom: '自选文件夹',
      composerDraftHint: '开启即用默认目录；选择新目录后立即迁移现有草稿及附件。请使用本机私有文件夹，避开云同步目录。',
      composerDraftMoving: '正在选择目录或迁移草稿…',
      composerDraftMoved: '已切换目录，移动了 {n} 条草稿。',
      composerDraftSame: '已在使用该目录。',
      composerDraftFailed: '迁移失败，请检查目录和可用空间。原草稿仍保留。',
      composerDraftErrPermission: '目录写入权限不足。请改选当前用户可写的本地目录。',
      composerDraftErrLocked: '草稿文件正被占用或锁定。请关闭占用程序后重试。',
      composerDraftErrDiskFull: '目标磁盘空间不足。请清理空间或更换其他磁盘。',
      composerDraftErrNotFound: '所选目录不存在或已被移除。请重新选择有效目录。',
      composerDraftErrPathTooLong: '所选目录路径过长（超出系统路径长度上限）。请改选层级更浅的本地文件夹。',
      composerDraftMissingDir: '原保存目录已被删除或不可访问。请点击「恢复默认目录」或「设置保存目录」重新指定，也可直接「清空草稿」重置。',
      composerDraftErrInvalid: '目录路径无效。请选择本机常规文件夹，勿选网络盘或草稿内部子目录。',
      composerDraftErrSymlink: '目标包含不支持的网络或跨界链接。请改选本机常规目录。',
      composerDraftErrUploadBusy: '正在上传草稿附件。请等待完成后再更改目录。',
      composerDraftOpenFailed: '无法打开当前草稿目录，请检查目录是否存在。',
      composerDraftOccupied: '目标已有文件，未覆盖。请另选空目录。',
      composerDraftPending: '目录清理未完成。请接回原磁盘并重试，清理前可能有两份草稿。',
      composerDraftCancel: '已取消，保存位置不变。',
      composerDraftUnavailable: '请在桌面客户端中选择草稿目录。',
      composerDraftPersistenceDesc: '已关闭，不再新增备份。',
      draftTextOn: '正在本机备份未发送的文字。',
      draftFilesOn: '正在本机备份未发送的文字和附件。',
      draftWhat: '开启后，每个会话在本机保留一份未发送的草稿，文字上限为 100 KiB。备份未加密，回到原会话可手动恢复。排队消息由客户端管理。关闭不会清空已有备份。',
      draftClearConfirm: '清空所有会话的草稿备份？将删除备份的文字和附件副本，原始文件不受影响。此操作无法撤销。',
      composerDraftClearBtn: '清空草稿',
      sidebarContextMenuModeTitle: '侧栏会话右键菜单',
      sidebarContextMenuModeDesc: '增强用插件菜单，兼容在原生菜单追加状态与导出，原始仅保留原生菜单',
      sidebarContextMenuModeEnhanced: '增强模式',
      sidebarContextMenuModeCompat: '兼容模式',
      sidebarContextMenuModeNative: '原始模式',
      sidebarContextMenuCompatUnsupportedDesc: '增强用插件菜单，原始保留原生菜单（当前为免改盘插件版，不支持需修改主进程的兼容模式）',
      sidebarContextMenuCompatUnsupportedHint: '兼容模式需修改客户端主进程，当前插件版免改盘运行不可用',
      exportSessionTitle: '导出当前会话',
      exportSessionDesc: '将当前会话原始记录导出为 PDF 模板文档、保留超链接的 Markdown 或单文件 HTML',
      exportSessionBtn: '分享与导出',
      shareButtonPositionTitle: '分享按钮位置',
      shareButtonPositionDesc: '选择会话分享按钮的停靠位置，默认隐藏，可按需开启右上角、左上角与会话底角悬浮按钮',
      shareButtonPosOff: '隐藏',
      shareButtonPosTopRight: '右上角',
      shareButtonPosTopLeft: '左上角',
      shareButtonPosBottomRight: '右下角',
      shareButtonPosBottomLeft: '左下角',
      shareButtonShowLabelTitle: '分享按钮显示文字',
      shareButtonShowLabelDesc: '关闭时仅显示简洁分享图标节省界面空间，开启后同时展示分享文字',
      turnBranchTitle: '每轮消息分支到新聊天',
      turnBranchDesc: '在每轮消息工具栏注入分支菜单按钮，可将对话从指定轮次分支到新聊天，默认关闭',
      sidebarQuickPinTitle: '侧栏会话快捷置顶小图钉',
      sidebarQuickPinDesc: '在左侧栏会话行旁显示快捷置顶小图钉按钮，关闭后完全保留宿主原生会话行',
      sidebarAccountWidgetTitle: '侧栏底部账号与额度快捷卡',
      sidebarAccountWidgetDesc: '在左侧栏底部展示账号额度与快速切号卡片，关闭后完全保留宿主原生底部账号条',
      classicTopbarShowQuotaTitle: '经典顶栏显示额度环',
      classicTopbarShowQuotaDesc: '在经典数字条中显示账号剩余额度圆环与时间窗口，关闭后隐藏该项',
      classicTopbarShowContextTitle: '经典顶栏显示上下文环',
      classicTopbarShowContextDesc: '在经典数字条中显示当前会话上下文占用圆环与百分比，关闭后隐藏该项',
      classicTopbarShowSpeedTitle: '经典顶栏显示生成速率',
      classicTopbarShowSpeedDesc: '在经典数字条中显示当前会话输出速度与等待沙漏图标，关闭后隐藏该项',
      classicTopbarShowTokensTitle: '经典顶栏显示累计 Token',
      classicTopbarShowTokensDesc: '在经典数字条中显示累计 Token 用量汇总入口，关闭后隐藏该项',
      classicTopbarShowCliTitle: '经典顶栏显示 CLI 入口',
      classicTopbarShowCliDesc: '在经典数字条中显示快速启动 CLI 终端的按钮，关闭后隐藏该项',
      topbarOverviewModeToggleTitle: '顶栏显示精简/完整模式切换图标',
      topbarOverviewModeToggleDesc: '在标题栏右上角显示精简模式与完整模式的切换按钮，关闭后仍可在设置或命令面板切换',
      topbarStorageBadgeTitle: '顶栏显示会话存储占用',
      topbarStorageBadgeDesc: '在会话标题栏显示当前会话本地磁盘占用胶囊与明细浮卡，关闭后隐藏该入口',
      sidebarCommunityEntryTitle: '侧栏显示社区讨论入口',
      sidebarCommunityEntryDesc: '在左侧主导航栏显示社区讨论入口，关闭后隐藏侧栏按钮但保留命令面板访问',
      sidebarBatchManageTitle: '侧栏显示批量管理按钮',
      sidebarBatchManageDesc: '在左侧会话列表上方显示多选批量管理按钮，关闭后退出多选并隐藏该入口',
      sidebarStorageBadgeTitle: '侧栏显示会话存储体积',
      sidebarStorageBadgeDesc: '在左侧每条会话行右侧显示本地磁盘占用大小，与顶栏存储开关同关时跳过启动扫盘',
      questionNavCapsuleTitle: '显示提问导航与书签悬浮条',
      questionNavCapsuleDesc: '在聊天区右侧显示上一提问、下一提问与书签悬浮胶囊，关闭后保留命令面板与快捷键'
    }),
    'zh-TW': Object.freeze({
      cliColorTitle: 'CLI 圖示顏色',
      cliColorDesc: '自訂右上角終端入口圖示配色，支援跟隨用戶端強調色、單色或調色盤自選',
      cliColorAccent: '跟隨強調色',
      cliColorMono: '純白或中性單色',
      cliColorCustom: '自訂顏色',
      cliColorPickAria: '選擇 CLI 圖示自訂顏色',
      auxCoexistTitle: '輔助欄版面模式',
      auxCoexistDesc: '在分頁與並排版面之間切換，並與輔助欄頂欄保持同步',
      auxCoexistTab: '分頁',
      auxCoexistSplit: '並排',
      auxLayoutShortcutTitle: '版面切換快捷鍵',
      auxLayoutShortcutDesc: '無輔助欄時按下此組合鍵在分頁與並排之間切換，點擊輸入框後按下新組合鍵即可修改',
      auxLayoutShortcutReset: '恢復預設',
      auxLayoutShortcutAria: '設定版面切換全域快捷鍵',
      mainCapsuleTitle: '主視窗五槽位膠囊',
      mainCapsuleDesc: '在主視窗工作階段頂部開啟 IDE 左側顯示五槽位指標膠囊，關閉後完全回到原生介面',
      topbarUsageStyleTitle: '右上角用量呈現',
      topbarUsageStyleDesc: '在五槽位圖示膠囊與經典數字列間直接切換 · 經典列展示額度、上下文、速率、總量與 CLI',
      topbarUsageStyleCapsule: '五槽位膠囊',
      topbarUsageStyleClassic: '經典數字列',
      topbarUsageStyleOff: '隱藏',
      showTopbarThemeSwitchTitle: '左上角明暗主題切換',
      showTopbarThemeSwitchDesc: '在視窗左上角選單列顯示淺色、自動、深色快捷切換開關，關閉後隱藏該入口',
      sessionFourViewsTitle: '工作階段檢視頁籤',
      sessionFourViewsDesc: '在主工作階段標題下方顯示對話、時間線、完整工作台與 Swarm 頁籤，關閉後完全回到原生介面',
      profileHomeTitle: '個人 Token 用量主頁',
      profileHomeDesc: '在主內容區提供獨立個人用量主頁與左起熱力圖，關閉後隱藏全部入口並移除頁面',
      statusPillTitle: '工作階段狀態膠囊',
      statusPillDesc: '在工作階段標題右側顯示狀態膠囊與一鍵封存選單，僅限工作階段頁面顯示',
      statusPillLangTitle: '狀態膠囊語言',
      statusPillLangDesc: '選擇狀態膠囊標籤語言，支援跟隨外掛語言或強制中英文',
      statusPillLangAuto: '跟隨外掛',
      statusPillLangZh: '中文',
      statusPillLangEn: 'English',
      rightPaneNativePopoverTitle: '內建上下文浮層右欄入口',
      rightPaneNativePopoverDesc: '在用戶端內建上下文浮層底部增加開啟右欄工作階段詳情的入口按鈕',
      rightPaneRecentTurnsTitle: '右欄顯示近期相鄰輪次',
      rightPaneRecentTurnsDesc: '在右欄工作階段詳情首屏顯示最近數輪同口徑變化、獨立快取讀取與訊息跳轉按鈕',
      compactAutoOpenOverviewTitle: '新工作階段自動展開概覽欄',
      compactAutoOpenOverviewDesc: '精簡模式下新建或切換至新工作階段時自動展開一次右側概覽欄；目前工作階段手動收起後不再彈回',
      displayModeTitle: '面板顯示模式',
      displayModeDesc: '精簡模式嵌入原生概覽右欄只看上下文與額度，完整模式保留全部卡片與自訂模組排序',
      displayModeFull: '完整模式',
      displayModeCompact: '精簡模式',
      displayModeCompareBtn: '對比預覽雙模式',
      modePresetsTitle: '編輯模式預設模組',
      modePresetsDesc: '分別為精簡模式與完整模式勾選需要顯示的輔助模組，兩套設定互不覆蓋、切換即生效',
      modePresetsTabCompact: '精簡模式預設',
      modePresetsTabFull: '完整模式預設',
      modePresetsReset: '恢復預設',
      modePresetsItemStatusPill: '工作階段狀態膠囊',
      modePresetsItemStatusPillDesc: '標題旁表情狀態與快捷封存',
      modePresetsItemComposerBar: '底部狀態列',
      modePresetsItemComposerBarDesc: '輪次、速率、快取命中與額度',
      modePresetsItemTopbarUsage: '頂欄進度/額度條',
      modePresetsItemTopbarUsageDesc: '頂部上下文佔用與 5H/7D 餘額',
      modePresetsItemRadialOrb: '快捷懸浮球',
      modePresetsItemRadialOrbDesc: '環形快捷功能入口',
      modePresetsItemFourViews: '工作階段檢視頁籤',
      modePresetsItemFourViewsDesc: '對話、時間線、完整工作台與 Swarm',
      modePresetsItemProfileHome: '個人主頁與側欄入口',
      modePresetsItemProfileHomeDesc: '獨立 Token 用量主頁與熱力圖',
      sidebarStatusIconTitle: '側欄顯示工作階段狀態圖示',
      sidebarStatusIconDesc: '在左側工作階段標題左側常駐顯示對應狀態的動態圖示，關閉後立即移除',
      sidebarStatusReserveSpaceTitle: '未設狀態保留對齊空位',
      sidebarStatusReserveSpaceDesc: '為未設定狀態的工作階段保留圖示寬度佔位，使側欄標題左邊緣對齊',
      sidebarStatusFilterBarTitle: '側欄顯示狀態篩選條',
      sidebarStatusFilterBarDesc: '在已置頂分組上方顯示各狀態計數與待我處理篩選膠囊，支援多選過濾',
      sidebarStatusRememberFilterTitle: '記住側欄狀態篩選',
      sidebarStatusRememberFilterDesc: '重啟用戶端後保留上次啟用的側欄狀態篩選條件，預設關閉',
      sidebarRecentEnabledTitle: '側欄顯示「最近工作階段」分區',
      sidebarRecentEnabledDesc: '在已置頂上方顯示固定數量滑窗，自動淘汰較早工作階段且不觸碰系統置頂；也可在原生側欄自訂選單中設定',
      sidebarRecentLimitTitle: '最近工作階段最多顯示數量',
      sidebarRecentLimitDesc: '超出此數量的較早工作階段自動滑出視窗，預設 5 條（範圍 1 至 30 條）',
      sidebarRecentLimitUnit: '條',
      sidebarRecentSortByTitle: '最近工作階段排序口徑',
      sidebarRecentSortByDesc: '依最近活躍、最新建立或狀態優先級（阻塞 > 待審 > 進行中）動態排序',
      sidebarRecentSortLastActive: '最近活躍',
      sidebarRecentSortCreatedAt: '最新建立',
      sidebarRecentSortStatusPriority: '狀態優先',
      sidebarRecentScopeTitle: '最近工作階段涵蓋範圍',
      sidebarRecentScopeDesc: '跨全部專案彙整，或僅顯示目前工作區專案（無活躍專案時自動回退全部）',
      sidebarRecentScopeAll: '全部專案',
      sidebarRecentScopeCurrentProject: '僅目前專案',
      sidebarRecentSyncFilterTitle: '狀態篩選同步截斷前 N 條',
      sidebarRecentSyncFilterDesc: '啟用頂部狀態篩選條時自動啟用「最近 N 條」截斷，預設關閉',
      sidebarRecentNeedEnabledHint: '請先開啟「側欄顯示最近工作階段分區」',
      fileLinkContextMenuTitle: '對話檔案連結右鍵定位',
      fileLinkContextMenuDesc: '右鍵點擊對話中的本地檔案連結時提供安全開啟、選擇開啟方式、資料夾定位與複製路徑',
      localHtmlGuardTitle: '大體積本地 HTML 防卡死保護',
      panelRescueTitle: '側欄救援',
      panelRescueDesc: '如果某個對話因重新開啟超長 HTML 而當機，請在其他正常對話中清除側欄狀態。',
      panelRescueBtn: '清除側欄狀態',
      panelRescueQuestion: '清除所有對話的側欄狀態？',
      panelRescueRisk: '為避免超長 HTML 在下次開啟對話時再次當機，將清除所有對話記住的側欄分頁和開啟狀態。執行中的 Computer Use 檢視、側欄對話視窗和其他已開啟的側欄面板可能會關閉，尚未儲存的操作可能遺失。聊天記錄、草稿和原始檔案會保留。確定要繼續嗎？',
      panelRescueCancel: '取消',
      panelRescueApply: '確認清除',
      panelRescueBusy: '正在清除側欄狀態…',
      panelRescueDone: '已清除側欄狀態。請重新開啟受影響的對話。',
      panelRescueRestart: '已清理儲存的狀態。目前視窗可能仍有開啟的面板，請儲存工作並重新啟動用戶端。',
      panelRescuePartial: '只關閉了目前視窗的側欄，無法確認已清除重新開啟的狀態。',
      panelRescueError: '未能完整清除側欄狀態。請檢查用戶端版本後重試。',
      panelRescuePosTitle: '側欄救援捷徑入口位置',
      panelRescuePosDesc: '可自選停靠於左側邊欄主導覽或對話列（不掛載至懸浮球或對話區），一鍵彈出確認並重設卡死側欄',
      panelRescuePosOff: '關閉',
      panelRescuePosSidebarNav: '左側主導覽',
      panelRescuePosSidebarBar: '左側對話列',
      wsTreeCtxTitle: '側欄檔案樹增強右鍵選單',
      wsTreeCtxDesc: '在側欄 Workspace 檔案樹右鍵提供安全開啟、新增、重新命名、複製剪下貼上與移至資源回收筒（不直接硬刪）',
      auxFileTabsTitle: '原生側欄多檔案分頁與 HTML 雙模預覽',
      auxFileTabsDesc: '在右側輔助欄原生分頁列中開啟多個檔案、支援輕編輯樂觀鎖儲存及本機 HTML 安全沙箱渲染與原始碼雙模切換',
      wsTreeSingleClickTabTitle: '檔案樹單擊預設在側欄新分頁開啟',
      wsTreeSingleClickTabDesc: '開啟後單擊側欄檔案樹節點時直接開啟新分頁，不再覆蓋目前預覽槽位',
      localHtmlGuardDesc: '點擊超大或壓縮單行本地 HTML 檔案時攔截內建原始碼預覽，提示一鍵在外部瀏覽器開啟',
      composerDraftPersistenceTitle: '未送出草稿復原',
      draftOptions: '草稿設定',
      draftInterval: '自動儲存',
      draftDays: '保留天數',
      draftCount: '最多對話數',
      draftCapacity: '總容量（MiB）',
      draftAttachments: '備份附件',
      draftFilesHelp: '主開關與附件開關都開啟後，才會備份輸入框可讀取的圖片、影音與文件原檔。附件與文字共用總容量。復原時由你勾選並確認重新附加。',
      draftPruneHelp: '超過限制時從最舊的對話開始刪除文字和附件。降低上限並儲存會立即清理。',
      draftRecommended: '還原預設',
      draftApply: '儲存',
      draftSaved: '規則已儲存',
      draftInvalid: '請在標示的範圍內填寫整數。',
      draftFailed: '儲存或清理尚未完成，請檢查目錄後重試。',
      composerDraftFolderBtn: '選擇資料夾',
      composerDraftSetFolderBtn: '設定儲存目錄',
      composerDraftMoveFolderBtn: '更改並遷移目錄',
      composerDraftOpenBtn: '開啟目錄',
      composerDraftResetBtn: '還原預設目錄',
      composerDraftPathLabel: '目前目錄',
      composerDraftDefault: '預設目錄',
      composerDraftCustom: '自選目錄',
      composerDraftHint: '開啟即用預設目錄；選取新目錄後自動移動現有草稿。請用本機私人目錄，避開雲端同步資料夾。',
      composerDraftMoving: '正在選取目錄或移動草稿…',
      composerDraftMoved: '已切換目錄，移動了 {n} 筆草稿。',
      composerDraftSame: '已在使用此目錄。',
      composerDraftFailed: '移動失敗，請檢查目錄和可用空間。原稿仍保留。',
      composerDraftErrPermission: '目錄寫入權限不足。請改選目前使用者可寫入的本機目錄。',
      composerDraftErrLocked: '草稿檔案正被佔用或鎖定。請關閉佔用程式後重試。',
      composerDraftErrDiskFull: '目標磁碟空間不足。請清理空間或更換其他磁碟。',
      composerDraftErrNotFound: '所選目錄不存在或已被移除。請重新選擇有效目錄。',
      composerDraftErrPathTooLong: '所選目錄路徑過長（超出系統路徑長度上限）。請改選層級較淺的本機資料夾。',
      composerDraftMissingDir: '原儲存目錄已被刪除或無法存取。請點擊「還原預設目錄」或「設定儲存目錄」重新指定，也可直接「清空草稿」重設。',
      composerDraftErrInvalid: '目錄路徑無效。請選擇本機一般資料夾，勿選網路磁碟或草稿內部子目錄。',
      composerDraftErrSymlink: '目標包含不支援的網路或跨界連結。請改選本機一般目錄。',
      composerDraftErrUploadBusy: '正在上傳草稿附件。請等待完成後再更改目錄。',
      composerDraftOpenFailed: '無法開啟目前草稿目錄，請檢查目錄是否存在。',
      composerDraftOccupied: '目的地已有檔案，未覆寫。請選用空目錄。',
      composerDraftPending: '目錄清理尚未完成。請重新連接原磁碟並重試，清理前可能有兩份草稿。',
      composerDraftCancel: '已取消，儲存位置不變。',
      composerDraftUnavailable: '請在桌面用戶端中選擇草稿目錄。',
      composerDraftPersistenceDesc: '已關閉，不再新增備份。',
      draftTextOn: '正在本機備份未送出的文字。',
      draftFilesOn: '正在本機備份未送出的文字與附件。',
      draftWhat: '開啟後，每個對話會在本機保留一份未送出的草稿，文字上限為 100 KiB。備份未加密，可回到原對話手動復原。排隊訊息由用戶端管理。關閉不會清空已有備份。',
      draftClearConfirm: '清空所有對話的草稿備份？將刪除備份的文字和附件副本，原始檔案不受影響。此操作無法復原。',
      composerDraftClearBtn: '清空草稿',
      sidebarContextMenuModeTitle: '側欄工作階段右鍵選單',
      sidebarContextMenuModeDesc: '增強用外掛選單，相容在原生選單追加狀態與匯出，原始僅保留原生選單',
      sidebarContextMenuModeEnhanced: '增強模式',
      sidebarContextMenuModeCompat: '相容模式',
      sidebarContextMenuModeNative: '原始模式',
      sidebarContextMenuCompatUnsupportedDesc: '增強用外掛選單，原始保留原生選單（目前為免改盤外掛版，不支援需修改主行程的相容模式）',
      sidebarContextMenuCompatUnsupportedHint: '相容模式需修改用戶端主行程，目前外掛版免改盤執行不可用',
      exportSessionTitle: '匯出目前工作階段',
      exportSessionDesc: '將目前工作階段原始記錄匯出為 PDF 範本文件、保留超連結的 Markdown 或單檔案 HTML',
      exportSessionBtn: '分享與匯出',
      shareButtonPositionTitle: '分享按鈕位置',
      shareButtonPositionDesc: '選擇工作階段分享按鈕的停靠位置，預設隱藏，可按需開啟右上角、左上角與工作階段底角按鈕',
      shareButtonPosOff: '隱藏',
      shareButtonPosTopRight: '右上角',
      shareButtonPosTopLeft: '左上角',
      shareButtonPosBottomRight: '右下角',
      shareButtonPosBottomLeft: '左下角',
      shareButtonShowLabelTitle: '分享按鈕顯示文字',
      shareButtonShowLabelDesc: '關閉時僅顯示簡潔分享圖示節省介面空間，開啟後同時顯示分享文字',
      turnBranchTitle: '每輪訊息分支到新聊天',
      turnBranchDesc: '在每輪訊息工具列注入分支選單按鈕，可將對話從指定輪次分支到新聊天，預設關閉',
      sidebarQuickPinTitle: '側欄工作階段快捷置頂圖釘',
      sidebarQuickPinDesc: '在左側欄工作階段列旁顯示快捷置頂小圖釘按鈕，關閉後完全保留宿主原生列',
      sidebarAccountWidgetTitle: '側欄底部帳號與額度快捷卡',
      sidebarAccountWidgetDesc: '在左側欄底部顯示帳號額度與快速切換卡片，關閉後完全保留宿主原生底部帳號條',
      classicTopbarShowQuotaTitle: '經典頂欄顯示額度環',
      classicTopbarShowQuotaDesc: '在經典數字列中顯示帳號剩餘額度圓環與時間視窗，關閉後隱藏該項',
      classicTopbarShowContextTitle: '經典頂欄顯示上下文環',
      classicTopbarShowContextDesc: '在經典數字列中顯示目前工作階段上下文佔用圓環與百分比，關閉後隱藏該項',
      classicTopbarShowSpeedTitle: '經典頂欄顯示生成速率',
      classicTopbarShowSpeedDesc: '在經典數字列中顯示目前工作階段輸出速度與等待沙漏圖示，關閉後隱藏該項',
      classicTopbarShowTokensTitle: '經典頂欄顯示累計 Token',
      classicTopbarShowTokensDesc: '在經典數字列中顯示累計 Token 用量彙總入口，關閉後隱藏該項',
      classicTopbarShowCliTitle: '經典頂欄顯示 CLI 入口',
      classicTopbarShowCliDesc: '在經典數字列中顯示快速啟動 CLI 終端的按鈕，關閉後隱藏該項',
      topbarOverviewModeToggleTitle: '頂欄顯示精簡/完整模式切換圖示',
      topbarOverviewModeToggleDesc: '在標題列右上角顯示精簡模式與完整模式的切換按鈕，關閉後仍可在設定或命令面板切換',
      topbarStorageBadgeTitle: '頂欄顯示工作階段儲存空間',
      topbarStorageBadgeDesc: '在工作階段標題列顯示目前工作階段本機磁碟佔用膠囊與明細浮卡，關閉後隱藏該入口',
      sidebarCommunityEntryTitle: '側欄顯示社群討論入口',
      sidebarCommunityEntryDesc: '在左側主導覽列顯示社群討論入口，關閉後隱藏側欄按鈕但保留命令面板存取',
      sidebarBatchManageTitle: '側欄顯示批次管理按鈕',
      sidebarBatchManageDesc: '在左側工作階段列表上方顯示多選批次管理按鈕，關閉後退出多選並隱藏該入口',
      sidebarStorageBadgeTitle: '側欄顯示工作階段儲存大小',
      sidebarStorageBadgeDesc: '在左側每列工作階段右側顯示本機磁碟佔用大小，與頂欄儲存開關同關時跳過啟動掃描',
      questionNavCapsuleTitle: '顯示提問導覽與書籤懸浮條',
      questionNavCapsuleDesc: '在聊天區右側顯示上一提問、下一提問與書籤懸浮膠囊，關閉後保留命令面板與快捷鍵'
    }),
    en: Object.freeze({
      cliColorTitle: 'CLI icon color',
      cliColorDesc: 'Choose whether the top-right terminal icon follows accent, monochrome or a custom palette color',
      cliColorAccent: 'Follow accent',
      cliColorMono: 'Monochrome',
      cliColorCustom: 'Custom color',
      cliColorPickAria: 'Pick custom CLI icon color',
      auxCoexistTitle: 'Right panel layout mode',
      auxCoexistDesc: 'Switch between tabs and split layout in sync with the auxiliary header control',
      auxCoexistTab: 'Tabs',
      auxCoexistSplit: 'Split',
      auxLayoutShortcutTitle: 'Layout toggle shortcut',
      auxLayoutShortcutDesc: 'Press this key combo when the auxiliary bar is absent to switch between tabs and split',
      auxLayoutShortcutReset: 'Reset',
      auxLayoutShortcutAria: 'Configure global layout toggle shortcut',
      mainCapsuleTitle: 'Main window 5-slot capsule',
      mainCapsuleDesc: 'Show the 5-slot metrics capsule next to Open IDE in the session header; turn off to restore native UI',
      topbarUsageStyleTitle: 'Top-right usage style',
      topbarUsageStyleDesc: 'Switch between the 5-slot icon capsule and the classic numeric bar with quota, context, speed, total and CLI',
      topbarUsageStyleCapsule: '5-Slot Capsule',
      topbarUsageStyleClassic: 'Classic Bar',
      topbarUsageStyleOff: 'Hidden',
      showTopbarThemeSwitchTitle: 'Top-left theme switcher',
      showTopbarThemeSwitchDesc: 'Show the quick Light, Auto, and Dark theme switcher in the top-left title bar; turn off to hide it',
      sessionFourViewsTitle: 'In-session telemetry views',
      sessionFourViewsDesc: 'Show Chat, Timeline, Full Studio and Swarm tabs below the session header; turn off to restore native UI',
      profileHomeTitle: 'Personal Token Usage Home',
      profileHomeDesc: 'Provide a standalone Token Usage profile page with left-to-right heatmap; turn off to hide entries and unmount',
      statusPillTitle: 'Session status pill',
      statusPillDesc: 'Show status pill & quick archive menu next to the conversation title on session pages',
      statusPillLangTitle: 'Status pill language',
      statusPillLangDesc: 'Override display language for the status pill independently of the plugin language',
      statusPillLangAuto: 'Follow plugin',
      statusPillLangZh: '中文',
      statusPillLangEn: 'English',
      rightPaneNativePopoverTitle: 'Native context popover right-pane entry',
      rightPaneNativePopoverDesc: 'Add a button inside the client context window popover to open right-pane session details',
      rightPaneRecentTurnsTitle: 'Show recent adjacent turns in right pane',
      rightPaneRecentTurnsDesc: 'Display recent comparable turn deltas, separate cache reads, and message jump buttons on the right-pane first screen',
      compactAutoOpenOverviewTitle: 'Auto-open Overview on new session',
      compactAutoOpenOverviewDesc: 'Automatically expand the right-hand Overview pane once when entering a new session in Compact mode; stays closed if manually dismissed in the current session',
      displayModeTitle: 'Panel display mode',
      displayModeDesc: 'Compact mode embeds context and quota into the native Overview pane; full mode restores all cards and saved layout',
      displayModeFull: 'Full mode',
      displayModeCompact: 'Compact mode',
      displayModeCompareBtn: 'Compare modes',
      modePresetsTitle: 'Edit mode presets',
      modePresetsDesc: 'Customize which widgets stay visible in Compact mode and Full mode independently',
      modePresetsTabCompact: 'Compact preset',
      modePresetsTabFull: 'Full preset',
      modePresetsReset: 'Reset defaults',
      modePresetsItemStatusPill: 'Session status pill',
      modePresetsItemStatusPillDesc: 'Status badge & quick archive next to title',
      modePresetsItemComposerBar: 'Composer status bar',
      modePresetsItemComposerBarDesc: 'Turns, speed, cache hit & quota below input',
      modePresetsItemTopbarUsage: 'Topbar usage strip',
      modePresetsItemTopbarUsageDesc: 'Header context usage & 5H/7D balance',
      modePresetsItemRadialOrb: 'Quick floating orb',
      modePresetsItemRadialOrbDesc: 'Radial shortcut orb overlay',
      modePresetsItemFourViews: 'In-session telemetry views',
      modePresetsItemFourViewsDesc: 'Chat, Timeline, Full Studio & Swarm',
      modePresetsItemProfileHome: 'Personal usage home',
      modePresetsItemProfileHomeDesc: 'Standalone Token Usage page & heatmap',
      sidebarStatusIconTitle: 'Show session status icons in sidebar',
      sidebarStatusIconDesc: 'Display animated status icons next to sidebar conversation titles and unmount immediately when turned off',
      sidebarStatusReserveSpaceTitle: 'Reserve space for untagged sessions',
      sidebarStatusReserveSpaceDesc: 'Keep an icon-width spacer for sessions without a status so sidebar titles stay aligned',
      sidebarStatusFilterBarTitle: 'Show sidebar status filter bar',
      sidebarStatusFilterBarDesc: 'Display status counts and the Needs attention shortcut bar above Pinned conversations with multi-select filtering',
      sidebarStatusRememberFilterTitle: 'Remember sidebar status filter',
      sidebarStatusRememberFilterDesc: 'Restore active sidebar status filters after restarting the client',
      sidebarRecentEnabledTitle: 'Show Recent Sessions section in sidebar',
      sidebarRecentEnabledDesc: 'Show a fixed-size sliding window above Pinned that auto-evicts older sessions without touching native Pins; also configurable from the native sidebar customizer menu',
      sidebarRecentLimitTitle: 'Recent Sessions max count',
      sidebarRecentLimitDesc: 'Automatically evict older sessions beyond this cap, default 5 (range 1 to 30)',
      sidebarRecentLimitUnit: 'items',
      sidebarRecentSortByTitle: 'Recent Sessions sort order',
      sidebarRecentSortByDesc: 'Order by last active time, creation time, or status priority (Blocked > In review > In progress)',
      sidebarRecentSortLastActive: 'Last active',
      sidebarRecentSortCreatedAt: 'Newest created',
      sidebarRecentSortStatusPriority: 'Status priority',
      sidebarRecentScopeTitle: 'Recent Sessions scope',
      sidebarRecentScopeDesc: 'Show sessions across all projects or limit to the current workspace (falls back gracefully when no workspace is active)',
      sidebarRecentScopeAll: 'All projects',
      sidebarRecentScopeCurrentProject: 'Current project',
      sidebarRecentSyncFilterTitle: 'Sync top-N truncation with status filter',
      sidebarRecentSyncFilterDesc: 'Automatically apply the Recent N cap when the sidebar status filter bar is active',
      sidebarRecentNeedEnabledHint: 'Enable Recent Sessions section first',
      fileLinkContextMenuTitle: 'Right-click local file links to reveal',
      fileLinkContextMenuDesc: 'Show safe Open, Open with, Reveal in File Explorer or Finder, and Copy file path when right-clicking local file links in chat',
      localHtmlGuardTitle: 'Large local HTML freeze guard',
      panelRescueTitle: 'Sidebar recovery',
      panelRescueDesc: 'If reopening a large HTML file freezes a conversation, reset the side panels from another working conversation.',
      panelRescueBtn: 'Reset side panels',
      panelRescueQuestion: 'Reset side panels for all conversations?',
      panelRescueRisk: 'Clear remembered side panel tabs and open states in every conversation so a large HTML preview stops reopening. Active Computer Use views, sidebar conversations and other open side panels may close. Unsaved work may be lost. Chats, drafts and files are kept. Continue?',
      panelRescueCancel: 'Cancel',
      panelRescueApply: 'Reset panels',
      panelRescueBusy: 'Resetting side panels…',
      panelRescueDone: 'Side panels reset. Reopen the affected conversation.',
      panelRescueRestart: 'Saved panel state was cleared. Some panels may still be open. Save your work and restart the app.',
      panelRescuePartial: 'Only the current window was reset. Saved panel state could not be verified.',
      panelRescueError: 'Could not fully reset side panels. Check the app version and retry.',
      panelRescuePosTitle: 'Sidebar recovery quick dock',
      panelRescuePosDesc: 'Optionally dock a recovery button in the left sidebar navigation or conversation bar (never on the floating orb or chat area) to reset frozen side panels',
      panelRescuePosOff: 'Off',
      panelRescuePosSidebarNav: 'Left nav',
      panelRescuePosSidebarBar: 'Sidebar bar',
      wsTreeCtxTitle: 'Workspace file tree context menu',
      wsTreeCtxDesc: 'Adds safe open, new file/folder, rename, copy/cut/paste, and Trash-only delete (never hard-deletes) to the Workspace file tree',
      auxFileTabsTitle: 'Native sidebar multi-file tabs & HTML dual preview',
      auxFileTabsDesc: 'Open multiple files as native side-panel tabs with optimistic-lock editing and sandboxed local HTML render/source preview',
      wsTreeSingleClickTabTitle: 'Single-click file tree opens new sidebar tab',
      wsTreeSingleClickTabDesc: 'When on, clicking a file in the Workspace tree opens a new sidebar tab instead of replacing the current preview',
      localHtmlGuardDesc: 'Intercept huge or minified single-line local HTML clicks before built-in source preview freezes and offer one-click external browser open',
      composerDraftPersistenceTitle: 'Recover unsent drafts',
      draftOptions: 'Draft settings',
      draftInterval: 'Autosave',
      draftDays: 'Days to keep',
      draftCount: 'Conversations',
      draftCapacity: 'Storage (MiB)',
      draftAttachments: 'Back up attachments',
      draftFilesHelp: 'Both switches must be on to save original images, audio, videos and documents the editor can read. Files share the storage limit with text. Choose and confirm which files to reattach when restoring.',
      draftPruneHelp: 'The oldest drafts and their files are removed first. Saving lower limits can delete them immediately.',
      draftRecommended: 'Restore defaults',
      draftApply: 'Save',
      draftSaved: 'Settings saved',
      draftInvalid: 'Enter whole numbers within the indicated ranges.',
      draftFailed: 'Could not finish saving or pruning. Check the folder and try again.',
      composerDraftFolderBtn: 'Choose folder',
      composerDraftSetFolderBtn: 'Set save folder',
      composerDraftMoveFolderBtn: 'Change & move folder',
      composerDraftOpenBtn: 'Open folder',
      composerDraftResetBtn: 'Reset to default',
      composerDraftPathLabel: 'Current folder',
      composerDraftDefault: 'Default folder',
      composerDraftCustom: 'Custom folder',
      composerDraftHint: 'Works out of the box using the default folder; choosing a new folder moves existing drafts. Use a private local folder outside cloud sync.',
      composerDraftMoving: 'Choosing a folder or moving drafts…',
      composerDraftMoved: 'Folder updated. Moved {n} drafts.',
      composerDraftSame: 'Already using this folder.',
      composerDraftFailed: 'Move failed. Check the folder and free space. Your original drafts are still available.',
      composerDraftErrPermission: 'Write permission denied. Choose a local folder writable by your account.',
      composerDraftErrLocked: 'Draft files are locked or in use. Close other windows using them and retry.',
      composerDraftErrDiskFull: 'Not enough free space on the target drive. Free up space or pick another drive.',
      composerDraftErrNotFound: 'The selected folder no longer exists. Choose an existing local folder.',
      composerDraftErrPathTooLong: 'The selected folder path exceeds the OS path length limit. Choose a shallower local folder.',
      composerDraftMissingDir: 'The custom drafts folder was deleted or is unavailable. Click "Reset to default", choose a new folder, or click "Clear drafts" to reset.',
      composerDraftErrInvalid: 'Invalid folder path. Choose a standard local folder outside network drives or internal draft folders.',
      composerDraftErrSymlink: 'Unsupported network or cross-boundary symlink detected. Choose a standard local folder.',
      composerDraftErrUploadBusy: 'Attachments are still uploading. Wait for upload completion before moving drafts.',
      composerDraftOpenFailed: 'Could not open the current drafts folder. Verify that it still exists.',
      composerDraftOccupied: 'The destination is in use. Choose an empty folder.',
      composerDraftPending: 'Cleanup is incomplete. Reconnect the original drive and retry. Both folders may still contain drafts.',
      composerDraftCancel: 'Cancelled. The location is unchanged.',
      composerDraftUnavailable: 'Open the desktop app to choose a drafts folder.',
      composerDraftPersistenceDesc: 'Off. No new drafts are saved.',
      draftTextOn: 'Saving unsent text on this device.',
      draftFilesOn: 'Saving unsent text and files on this device.',
      draftWhat: 'When on, one unencrypted draft per chat is saved on this device, with up to 100 KiB of text. Return to the chat to restore it. The app handles queued messages. Turning this off keeps existing backups.',
      draftClearConfirm: 'Clear all draft backups? This permanently deletes saved text and file copies from every chat. Original files are kept.',
      composerDraftClearBtn: 'Clear all drafts',
      sidebarContextMenuModeTitle: 'Sidebar conversation right-click menu',
      sidebarContextMenuModeDesc: 'Enhanced uses plugin menu, Compatible adds status & export to native menu, Native keeps host menu',
      sidebarContextMenuModeEnhanced: 'Enhanced',
      sidebarContextMenuModeCompat: 'Compatible',
      sidebarContextMenuModeNative: 'Native',
      sidebarContextMenuCompatUnsupportedDesc: 'Enhanced uses plugin menu and Native keeps host menu (Compatible mode requires main-process patching and is unavailable in native plugin mode)',
      sidebarContextMenuCompatUnsupportedHint: 'Compatible mode requires patching the host main process and is unavailable in native plugin mode',
      exportSessionTitle: 'Export current conversation',
      exportSessionDesc: 'Export raw conversation history to formatted PDF, Markdown, or standalone HTML with intact links',
      exportSessionBtn: 'Share & Export',
      shareButtonPositionTitle: 'Share button position',
      shareButtonPositionDesc: 'Choose where the conversation share button docks, hidden by default and available in the header or corners',
      shareButtonPosOff: 'Hidden',
      shareButtonPosTopRight: 'Top right',
      shareButtonPosTopLeft: 'Top left',
      shareButtonPosBottomRight: 'Bottom right',
      shareButtonPosBottomLeft: 'Bottom left',
      shareButtonShowLabelTitle: 'Show share button label',
      shareButtonShowLabelDesc: 'Show only a clean share icon when off to save space, or display the Share label when on',
      turnBranchTitle: 'Branch turn into new chat',
      turnBranchDesc: 'Inject a branch action in each message toolbar to fork a conversation from that turn (off by default)',
      sidebarQuickPinTitle: 'Sidebar quick pin button',
      sidebarQuickPinDesc: 'Show a quick pin button beside each sidebar conversation row; turn off to keep native sidebar rows untouched',
      sidebarAccountWidgetTitle: 'Sidebar bottom account & quota card',
      sidebarAccountWidgetDesc: 'Show the compact account quota and quick-switch card at the sidebar bottom; turn off to keep the native footer',
      classicTopbarShowQuotaTitle: 'Show quota ring in Classic Bar',
      classicTopbarShowQuotaDesc: 'Show the account remaining quota ring and window tag in Classic Bar; turn off to hide it',
      classicTopbarShowContextTitle: 'Show context ring in Classic Bar',
      classicTopbarShowContextDesc: 'Show the current session context usage ring and percentage in Classic Bar; turn off to hide it',
      classicTopbarShowSpeedTitle: 'Show generation speed in Classic Bar',
      classicTopbarShowSpeedDesc: 'Show output speed and waiting indicator in Classic Bar; turn off to hide it',
      classicTopbarShowTokensTitle: 'Show total tokens in Classic Bar',
      classicTopbarShowTokensDesc: 'Show the cumulative token usage entry in Classic Bar; turn off to hide it',
      classicTopbarShowCliTitle: 'Show CLI launcher in Classic Bar',
      classicTopbarShowCliDesc: 'Show the quick CLI terminal launcher button in Classic Bar; turn off to hide it',
      topbarOverviewModeToggleTitle: 'Show compact/full mode toggle in title bar',
      topbarOverviewModeToggleDesc: 'Show the Compact/Full mode toggle button in the top-right title bar; you can still switch in Settings or the Command Palette',
      topbarStorageBadgeTitle: 'Show session storage badge in title bar',
      topbarStorageBadgeDesc: 'Show the current session local disk usage pill and breakdown popover in the title bar; turn off to hide it',
      sidebarCommunityEntryTitle: 'Show Community entry in sidebar',
      sidebarCommunityEntryDesc: 'Show the Community entry in the left navigation rail; turn off to hide it while keeping Command Palette access',
      sidebarBatchManageTitle: 'Show Batch Manage button in sidebar',
      sidebarBatchManageDesc: 'Show the multi-select Batch Manage button above the sidebar session list; turn off to exit selection and hide it',
      sidebarStorageBadgeTitle: 'Show session storage size in sidebar',
      sidebarStorageBadgeDesc: 'Show local disk size beside each sidebar session row; when both storage toggles are off, startup scanning is skipped',
      questionNavCapsuleTitle: 'Show question navigation & bookmarks bar',
      questionNavCapsuleDesc: 'Show the floating Previous/Next Question and Bookmarks capsule on the right side of chat; keeps the Command Palette and shortcuts'
    })
  });

  const SETTING_VERSION_TAG_STORAGE_KEY = 'ag_show_setting_version_tags';

  const SETTING_VERSION_TAG_I18N = Object.freeze({
    'zh-CN': Object.freeze({
      title: '设置项显示引入版本标签',
      desc: '在每项设置名称下方显示该功能引入的版本号，方便直观区分新旧功能'
    }),
    'zh-TW': Object.freeze({
      title: '設定項目顯示引入版本標籤',
      desc: '在每項設定名稱下方顯示該功能引入的版本號，方便直覺區分新舊功能'
    }),
    en: Object.freeze({
      title: 'Show introduced version tag on settings',
      desc: 'Display the version number each setting was introduced below its label to distinguish newer and older options'
    }),
    ja: Object.freeze({
      title: '設定項目に導入バージョンを表示',
      desc: '各設定名の下に導入バージョン番号を表示し、新旧機能をひと目で区別します'
    }),
    ko: Object.freeze({
      title: '설정 항목에 도입 버전 태그 표시',
      desc: '각 설정 이름 아래에 기능이 도입된 버전 번호를 표시하여 신구 기능을 쉽게 구분합니다'
    }),
    es: Object.freeze({
      title: 'Mostrar versión de introducción en ajustes',
      desc: 'Muestra debajo de cada ajuste la versión en que se añadió para distinguir funciones nuevas y antiguas'
    }),
    fr: Object.freeze({
      title: 'Afficher la version d’introduction des réglages',
      desc: 'Affiche sous chaque réglage la version d’ajout pour distinguer les fonctions récentes des anciennes'
    }),
    de: Object.freeze({
      title: 'Einführungsversion bei Einstellungen anzeigen',
      desc: 'Zeigt unter jeder Einstellung die eingeführte Version an, um neue und ältere Funktionen klar zu unterscheiden'
    }),
    'pt-BR': Object.freeze({
      title: 'Mostrar versão de introdução nas configurações',
      desc: 'Exibe abaixo de cada opção a versão em que foi lançada para diferenciar recursos novos e antigos'
    }),
    it: Object.freeze({
      title: 'Mostra versione di introduzione nelle impostazioni',
      desc: 'Mostra sotto ogni impostazione la versione di introduzione per distinguere funzioni nuove e precedenti'
    }),
    ru: Object.freeze({
      title: 'Показывать версию добавления у настроек',
      desc: 'Отображает под названием каждой настройки версию её появления для быстрого различения новых и старых функций'
    }),
    uk: Object.freeze({
      title: 'Показувати версію появи у налаштуваннях',
      desc: 'Відображає під назвою кожного налаштування версію його додавання для зручного розрізнення нових і старих функцій'
    }),
    ar: Object.freeze({
      title: 'عرض إصدار الإضافة أسفل كل إعداد',
      desc: 'يعرض رقم الإصدار الذي أُضيفت فيه كل ميزة أسفل اسم الإعداد لتمييز الميزات الجديدة والقديمة بوضوح'
    }),
    hi: Object.freeze({
      title: 'सेटिंग्स पर परिचय संस्करण टैग दिखाएं',
      desc: 'नई और पुरानी सुविधाओं को आसानी से पहचानने के लिए प्रत्येक सेटिंग के नीचे उसका परिचय संस्करण दिखाता है'
    }),
    id: Object.freeze({
      title: 'Tampilkan tag versi rilis pada pengaturan',
      desc: 'Menampilkan nomor versi saat fitur diperkenalkan di bawah nama pengaturan untuk membedakan fitur baru dan lama'
    }),
    vi: Object.freeze({
      title: 'Hiển thị nhãn phiên bản ra mắt trên mục cài đặt',
      desc: 'Hiển thị số phiên bản tính năng được thêm vào bên dưới tên mục cài đặt để dễ phân biệt tính năng mới và cũ'
    }),
    th: Object.freeze({
      title: 'แสดงป้ายเวอร์ชันที่เปิดตัวใต้รายการตั้งค่า',
      desc: 'แสดงหมายเลขเวอร์ชันที่เพิ่มฟีเจอร์ไว้ใต้ชื่อการตั้งค่าแต่ละรายการเพื่อแยกแยะฟีเจอร์ใหม่และเก่าได้ชัดเจน'
    }),
    tr: Object.freeze({
      title: 'Ayarlarda eklendiği sürüm etiketini göster',
      desc: 'Yeni ve eski özellikleri ayırt etmek için her ayarın adının altında eklendiği sürüm numarasını gösterir'
    }),
    nl: Object.freeze({
      title: 'Introductieversie bij instellingen tonen',
      desc: 'Toont onder elke instelling de versie waarin deze is toegevoegd om nieuwe en oudere opties te onderscheiden'
    }),
    pl: Object.freeze({
      title: 'Pokazuj wersję wprowadzenia przy ustawieniach',
      desc: 'Wyświetla pod nazwą każdego ustawienia numer wersji jego dodania, ułatwiając rozróżnienie nowych i starszych funkcji'
    }),
    'nb-NO': Object.freeze({
      title: 'Vis introdusert versjon på innstillinger',
      desc: 'Viser versjonsnummeret under hver innstilling for enkelt å skille nye og eldre funksjoner'
    })
  });

  const SETTING_VERSION_TAG_LANG_ALIASES = Object.freeze({
    'zh-hk': 'zh-TW',
    'zh-mo': 'zh-TW',
    'zh-hant': 'zh-TW',
    'zh-hans': 'zh-CN',
    'zh-sg': 'zh-CN',
    pt: 'pt-BR',
    nb: 'nb-NO',
    no: 'nb-NO'
  });

  function resolveSettingVersionTagCopy(lang) {
    var norm = '';
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      norm = String(globalThis.__AG_NORMALIZE_PANEL_LANG__(lang) || '');
    } else {
      norm = String(lang || '').trim();
    }
    if (norm && Object.prototype.hasOwnProperty.call(SETTING_VERSION_TAG_I18N, norm)) {
      return SETTING_VERSION_TAG_I18N[norm];
    }
    var low = norm.toLowerCase().replace(/_/g, '-');
    if (low && Object.prototype.hasOwnProperty.call(SETTING_VERSION_TAG_LANG_ALIASES, low)) {
      return SETTING_VERSION_TAG_I18N[SETTING_VERSION_TAG_LANG_ALIASES[low]];
    }
    if (low) {
      var keys = Object.keys(SETTING_VERSION_TAG_I18N);
      for (var i = 0; i < keys.length; i++) {
        if (keys[i].toLowerCase() === low) return SETTING_VERSION_TAG_I18N[keys[i]];
      }
      var prefix = low.split('-')[0];
      for (var j = 0; j < keys.length; j++) {
        if (keys[j].toLowerCase().split('-')[0] === prefix) return SETTING_VERSION_TAG_I18N[keys[j]];
      }
    }
    return SETTING_VERSION_TAG_I18N['zh-CN'];
  }

  function readShowSettingVersionTagsPref(root, settings) {
    if (settings && typeof settings.showSettingVersionTags === 'boolean') {
      return settings.showSettingVersionTags;
    }
    try {
      var doc = (root && root.ownerDocument) || (root && root.nodeType === 9 ? root : null) || (typeof document !== 'undefined' ? document : null);
      var win = (doc && doc.defaultView) || (typeof window !== 'undefined' ? window : null);
      var store = (win && win.localStorage) || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (store && typeof store.getItem === 'function') {
        var saved = store.getItem(SETTING_VERSION_TAG_STORAGE_KEY);
        if (saved === 'false') return false;
        if (saved === 'true') return true;
      }
    } catch { }
    return true;
  }

  function normalizeSettingVersion(rawVersion) {
    if (rawVersion === undefined || rawVersion === null) return '';
    var cleaned = String(rawVersion).trim();
    if (!cleaned) return '';
    return cleaned.replace(/^[vV]+/, '').trim();
  }

  function isSettingNewInCurrentVersion(sinceVersion, currentVersion) {
    var normSince = normalizeSettingVersion(sinceVersion);
    var normCurrent = normalizeSettingVersion(currentVersion);
    return Boolean(normSince && normCurrent && normSince === normCurrent);
  }

  const SETTING_SINCE_VERSIONS = Object.freeze({
    'ag-ns-row-auto-check-update': '0.8.0',
    'check-auto-update': '0.8.0',
    'row-auto-update': '0.8.0',
    'ag-ns-row-proxy-url': '0.8.1',
    'ag-ns-row-custom-colors': '0.8.3',
    'ag-ns-row-client-lang': '0.8.3',
    'ag-ns-row-brand-title': '0.8.3',
    'ag-ns-row-enhance-prompt': '0.8.3',
    'ag-ns-row-enhance-chinese-title': '0.8.3',
    'chk-enhance-chinese-title': '0.8.3',
    'chk-rec-prompt': '0.8.3',
    'chk-rec-title': '0.8.3',
    'chk-rec-lang': '0.8.3',
    'chk-rec-ctx': '0.8.3',
    'ag-ns-row-display-mode': '0.8.4',
    'row-panel-display-mode': '0.8.4',
    'ag-ac-row-autoSwitchCandidates': '0.8.8',
    'ag-ns-row-beta-channel': '0.8.9',
    'check-allow-beta-updates': '0.8.9',
    'row-allow-beta-updates': '0.8.9',
    'ag-ns-row-show-composer-bar': '0.9.0',
    'ag-ns-row-show-turn-footer': '0.9.0',
    'ag-ns-row-rehydrate': '0.9.0',
    'row-composer-quota': '0.9.0',
    'row-turn-footer': '0.9.0',
    'row-palette': '0.9.0',
    'chk-rec-rehydrate': '0.9.0',
    'ag-ns-row-radial-topbar': '0.9.1',
    'ag-ns-row-panel-dock-mode': '0.9.1',
    'ag-ns-row-quick-actions': '0.9.1',
    'ag-ns-row-radial-bottombar': '0.9.1',
    'ag-ns-row-radial-orb': '0.9.1',
    'row-panel-dock-mode': '0.9.1',
    'row-quick-actions': '0.9.1',
    'row-radial-orb': '0.9.1',
    'row-radial-bottombar': '0.9.1',
    'ag-ns-row-theme-mode': '0.9.3',
    'ag-ns-row-next-prompt': '0.9.3',
    'ag-ns-row-panel-lang': '0.9.3',
    'ag-ns-row-auto-compact': '0.9.3',
    'ag-ns-row-proxy-enabled': '0.9.3',
    'ag-ns-row-version-update': '0.9.3',
    'ag-ns-row-diagnostics': '0.9.3',
    'ag-ns-row-clear-cache': '0.9.3',
    'ag-ns-row-autoSwitchEnabled': '0.9.3',
    'ag-ac-row-autoSwitchTarget': '0.9.3',
    'ag-ac-row-autoSwitchRule': '0.9.3',
    'row-next-prompt': '0.9.3',
    'ag-ns-row-cli-icon-color': '0.9.4',
    'ag-ns-row-session-four-views-enabled': '0.9.4',
    'ag-ns-row-session-status-pill-enabled': '0.9.4',
    'ag-ns-row-session-status-pill-lang': '0.9.4',
    'ag-ns-row-profile-home-enabled': '0.9.4',
    'ag-ns-row-aux-coexist-mode': '0.9.4',
    'ag-ns-row-aux-layout-shortcut': '0.9.4',
    'ag-ns-row-speed-display-mode': '0.9.4',
    'ag-ns-row-bar-font-scale': '0.9.4',
    'ag-ns-row-footer-contrast': '0.9.4',
    'ag-ns-row-auto-quota-refresh': '0.9.4',
    'ag-ns-row-autoQuotaRefreshIntervalMin': '0.9.4',
    'ag-ns-row-perTurnQuotaStatsEnabled': '0.9.4',
    'ag-ns-row-shortcuts': '0.9.4',
    'ag-ns-row-autoguard': '0.9.4',
    'ag-ns-row-install-path': '0.9.4',
    'ag-ns-row-host-guard': '0.9.4',
    'ag-ac-row-perTurnQuotaStatsEnabled': '0.9.4',
    'ag-ac-row-directBackupAccountQuotaQueryEnabled': '0.9.4',
    'row-speed-display-mode': '0.9.4',
    'row-session-status-pill': '0.9.4',
    'row-session-status-pill-lang': '0.9.4',
    'ag-ns-row-topbar-usage-style': '0.9.6',
    'ag-ns-row-capsule-metric-font-size': '0.9.6',
    'ag-ns-row-composer-glow-inline': '0.9.9',
    'ag-ns-row-composerBarAlign': '0.9.9',
    'ag-cg-row-enabled': '0.9.9',
    'ag-cg-row-disable-halo': '0.9.9',
    'ag-cg-row-style': '0.9.9',
    'ag-cg-row-trigger': '0.9.9',
    'ag-cg-row-preset': '0.9.9',
    'ag-cg-row-advanced-toggle': '0.9.9',
    'ag-cg-row-weights': '0.9.9',
    'ag-cg-row-period': '0.9.9',
    'ag-cg-row-arc': '0.9.9',
    'ag-cg-row-line-width': '0.9.9',
    'ag-cg-row-intensity': '0.9.9',
    'ag-cg-row-typing-pulse': '0.9.9',
    'ag-cg-row-reset': '0.9.9',
    'ag-cg-row-speed': '1.0.0',
    'ag-ns-row-sidebar-status-icon-enabled': '1.0.2',
    'ag-ns-row-sidebar-status-reserve-space': '1.0.2',
    'ag-ns-row-sidebar-status-filter-bar-enabled': '1.0.2',
    'ag-ns-row-sidebar-status-remember-filter': '1.0.2',
    'ag-ns-row-file-link-context-menu-enabled': '1.0.2',
    'ag-ns-row-export-session': '1.0.2',
    'ag-ns-row-right-pane-native-popover-entry': '1.0.2',
    'ag-ns-row-right-pane-show-recent-turns': '1.0.2',
    'ag-ac-row-autoSwitchAutoRestart': '1.0.2',
    'ag-cg-row-brightness': '1.0.2',
    'ag-cg-row-sharpness': '1.0.2',
    'ag-tfx-row-enabled': '1.0.2',
    'ag-tfx-row-predict-enabled': '1.0.2',
    'ag-tfx-row-trigger-mode': '1.0.2',
    'ag-tfx-row-palette': '1.0.2',
    'ag-tfx-row-advanced-toggle': '1.0.2',
    'ag-tfx-row-beam-range': '1.0.2',
    'ag-tfx-row-beam-spread': '1.0.2',
    'ag-tfx-row-beam-alpha': '1.0.2',
    'ag-tfx-row-particle-density': '1.0.2',
    'ag-tfx-row-ghost-opacity': '1.0.2',
    'ag-tfx-row-accept-sweep': '1.0.2',
    'ag-tfx-row-reset': '1.0.2',
    'ag-dbg-row-enabled': '1.0.2',
    'ag-dbg-row-color-logo': '1.0.2',
    'ag-dbg-row-scope': '1.0.2',
    'ag-dbg-row-spread': '1.0.2',
    'ag-dbg-row-ambient-tint': '1.0.2',
    'ag-dbg-row-translucent-bubbles': '1.0.2',
    'ag-dbg-row-advanced-toggle': '1.0.2',
    'ag-dbg-row-intensity': '1.0.2',
    'ag-dbg-row-speed': '1.0.2',
    'ag-dbg-row-spatial-lag': '1.0.2',
    'ag-dbg-row-depth': '1.0.2',
    'ag-dbg-row-dot-pitch': '1.0.2',
    'ag-dbg-row-dot-glow': '1.0.2',
    'ag-dbg-row-dot-duration': '1.0.2',
    'ag-dbg-row-reset': '1.0.2',
    'ag-dbg-row-dot-trigger': '1.0.3',
    'ag-dbg-row-thinking-mode': '1.0.3',
    'ag-dbg-row-thinking-duration-mode': '1.0.3',
    'ag-dbg-row-thinking-duration-sec': '1.0.3',
    'ag-dbg-row-keep-in-settings': '1.0.4',
    'ag-ns-row-share-button-position': '1.0.5',
    'ag-ns-row-share-button-show-label': '1.0.5',
    'ag-ns-row-mode-presets': '1.0.7',
    'ag-ns-row-show-topbar-theme-switch': '1.0.9',
    'ag-ns-row-sidebar-context-menu-mode': '1.0.15',
    'ag-ns-row-proxy-reset-direct': '1.0.15',
    'ag-ns-row-code-collapse-enabled': '1.0.16',
    'ag-ns-row-code-collapse-threshold': '1.0.16',
    'row-code-block-collapse': '1.0.16',
    'ag-ns-row-turn-branch-enabled': '1.0.17',
    'ag-ns-row-sidebar-quick-pin-enabled': '1.0.17',
    'ag-ns-row-sidebar-account-widget-enabled': '1.0.17',
    'ag-tfx-row-params-toggle': '1.0.19',
    'ag-dbg-row-params-toggle': '1.0.19',
    'ag-ac-row-webhookEnabled': '1.0.21',
    'ag-ac-row-webhookEndpoint': '1.0.21',
    'ag-ac-row-webhookActions': '1.0.21',
    'ag-ns-row-anti-silence-nudge': '1.0.37',
    'ag-ns-row-work-steps-i18n': '1.0.42',
    'ag-tfx-row-predict-backend': '1.0.52',
    'ag-tfx-row-predict-ext-model': '1.0.52',
    'ag-tfx-row-predict-custom-endpoint': '1.0.52',
    'ag-tfx-row-predict-strict-isolation': '1.0.52',
    'ag-ns-row-hover-cards': '1.0.64',
    'row-hover-cards': '1.0.64',
    'ag-ns-row-scheduledQuotaSnapshotEnabled': '1.0.67',
    'ag-ns-row-quotaSnapshotGranularity': '1.0.67',
    'ag-ns-row-quotaAutoStartWeekly': '1.0.67',
    'ag-ns-row-quotaAutoStartFive': '1.0.67',
    'ag-ns-quota-probe': '1.0.67',
    'ag-ns-row-ws-tree-ctx-menu': '1.0.95',
    'ag-ns-row-aux-file-tabs': '1.0.95',
    'ag-ns-row-ws-tree-single-click-tab': '1.0.95',
    'ag-ns-row-local-html-guard-enabled': '1.0.95',
    'ag-ns-row-panel-rescue': '1.0.95',
    'ag-ns-row-panel-rescue-position': '1.0.95',
    'ag-ns-row-inline-media': '1.0.95',
    'ag-ns-row-file-lightbox-enabled': '1.0.95',
    'ag-ns-row-composer-draft-persistence': '1.0.95',
    'ag-ns-row-visual-explain': '1.0.95',
    'ag-ns-row-founder-gold-theme': '1.0.96',
    'ag-star-card-theme-row': '1.0.96',
    'ag-ns-row-compact-auto-open-overview-on-new-session': '1.1.0',
    'ag-ns-row-cc-auto-rebind': '1.1.0',
    'ag-ns-row-question-nav-capsule-enabled': '1.1.21',
    'ag-ns-row-classic-topbar-show-quota': '1.1.22',
    'ag-ns-row-classic-topbar-show-context': '1.1.22',
    'ag-ns-row-classic-topbar-show-speed': '1.1.22',
    'ag-ns-row-classic-topbar-show-tokens': '1.1.22',
    'ag-ns-row-classic-topbar-show-cli': '1.1.22',
    'ag-ns-row-topbar-overview-mode-toggle-enabled': '1.1.22',
    'ag-ns-row-topbar-storage-badge-enabled': '1.1.22',
    'ag-ns-row-sidebar-community-entry-enabled': '1.1.22',
    'ag-ns-row-sidebar-batch-manage-enabled': '1.1.22',
    'ag-ns-row-sidebar-storage-badge-enabled': '1.1.22',
    'ag-cbs-row-auto-sync': '1.1.24',
    'ag-cbs-row-remote-mcp-read': '1.1.24',
    'ag-cbs-row-remote-mcp-switch': '1.1.24',
    'ag-cbs-block-backup': '1.1.24',
    'ag-cbs-block-snapshots': '1.1.24',
    'ag-cbs-block-sync': '1.1.24',
    'ag-ns-row-update-proxy': '1.1.29',
    'update-proxy-settings-block': '1.1.29',
    'ag-ns-row-sidebar-recent-enabled': '1.1.35',
    'ag-ns-row-sidebar-recent-limit': '1.1.35',
    'ag-ns-row-sidebar-recent-sort-by': '1.1.35',
    'ag-ns-row-sidebar-recent-scope': '1.1.35',
    'ag-ns-row-sidebar-recent-sync-filter-limit': '1.1.35',
    'ag-ns-row-code-block-quick-actions-enabled': '1.1.35',
    'ag-ns-row-show-setting-version-tags': '1.1.35'
  });

  const SETTING_SWITCH_SINCE_VERSIONS = Object.freeze({
    autoCheckUpdate: '0.8.0',
    enhanceChineseTitle: '0.8.3',
    betaChannel: '0.8.9',
    showComposerBar: '0.9.0',
    showTurnFooter: '0.9.0',
    radialTopbar: '0.9.1',
    radialBottombar: '0.9.1',
    radialOrb: '0.9.1',
    nextPromptEnabled: '0.9.3',
    autoCompactEnabled: '0.9.3',
    proxyEnabled: '0.9.3',
    autoSwitchEnabled: '0.9.3',
    sessionFourViewsEnabled: '0.9.4',
    sessionStatusPillEnabled: '0.9.4',
    profileHomeEnabled: '0.9.4',
    autoQuotaRefreshEnabled: '0.9.4',
    perTurnQuotaStatsEnabled: '0.9.4',
    directBackupAccountQuotaQueryEnabled: '0.9.4',
    hostGuardEnabled: '0.9.4',
    composerGlowEnabled: '0.9.9',
    sidebarStatusIconEnabled: '1.0.2',
    sidebarStatusReserveSpace: '1.0.2',
    sidebarStatusFilterBarEnabled: '1.0.2',
    sidebarStatusRememberFilter: '1.0.2',
    fileLinkContextMenuEnabled: '1.0.2',
    rightPaneNativePopoverEntry: '1.0.2',
    rightPaneShowRecentTurns: '1.0.2',
    autoSwitchAutoRestart: '1.0.2',
    enabled: '1.0.2',
    predictEnabled: '1.0.2',
    acceptSweep: '1.0.2',
    dynamicBgEnabled: '1.0.2',
    dynamicBgColorLogo: '1.0.2',
    dynamicBgAmbientTint: '1.0.2',
    dynamicBgTranslucentBubbles: '1.0.2',
    dynamicBgKeepInSettings: '1.0.4',
    shareButtonShowLabel: '1.0.5',
    showTopbarThemeSwitch: '1.0.9',
    codeCollapseEnabled: '1.0.16',
    turnBranchEnabled: '1.0.17',
    sidebarQuickPinEnabled: '1.0.17',
    sidebarAccountWidgetEnabled: '1.0.17',
    webhookEnabled: '1.0.21',
    antiSilenceNudgeEnabled: '1.0.37',
    workStepsTranslateEnabled: '1.0.42',
    predictStrictIsolation: '1.0.52',
    hoverCardsEnabled: '1.0.64',
    scheduledQuotaSnapshotEnabled: '1.0.67',
    quotaAutoStartWeekly: '1.0.67',
    quotaAutoStartFive: '1.0.67',
    workspaceFileTreeContextMenuEnabled: '1.0.95',
    auxFileTabsEnabled: '1.0.95',
    workspaceFileTreeSingleClickNewTab: '1.0.95',
    localHtmlGuardEnabled: '1.0.95',
    fileLightboxEnabled: '1.0.95',
    composerDraftPersistenceEnabled: '1.0.95',
    visualExplainEnabled: '1.0.95',
    compactAutoOpenOverviewOnNewSession: '1.1.0',
    cloudCodeAutoRebind: '1.1.0',
    questionNavCapsuleEnabled: '1.1.21',
    classicTopbarShowQuota: '1.1.22',
    classicTopbarShowContext: '1.1.22',
    classicTopbarShowSpeed: '1.1.22',
    classicTopbarShowTokens: '1.1.22',
    classicTopbarShowCli: '1.1.22',
    topbarOverviewModeToggleEnabled: '1.1.22',
    topbarStorageBadgeEnabled: '1.1.22',
    sidebarCommunityEntryEnabled: '1.1.22',
    sidebarBatchManageEnabled: '1.1.22',
    sidebarStorageBadgeEnabled: '1.1.22',
    sidebarRecentEnabled: '1.1.35',
    sidebarRecentSyncFilterLimit: '1.1.35',
    codeBlockQuickActionsEnabled: '1.1.35',
    showSettingVersionTags: '1.1.35'
  });

  function resolveSettingSinceVersionFromKey(rawKey) {
    var key = String(rawKey || '').trim();
    if (!key) return '';
    if (Object.prototype.hasOwnProperty.call(SETTING_SINCE_VERSIONS, key)) {
      return SETTING_SINCE_VERSIONS[key];
    }
    if (Object.prototype.hasOwnProperty.call(SETTING_SWITCH_SINCE_VERSIONS, key)) {
      return SETTING_SWITCH_SINCE_VERSIONS[key];
    }
    if (key.indexOf('ag-tfx-row-') === 0) return '1.0.2';
    if (key.indexOf('ag-dbg-row-') === 0) return '1.0.2';
    if (key.indexOf('ag-cbs-block-') === 0 || key.indexOf('ag-cbs-row-') === 0) return '1.1.24';
    return '';
  }

  function resolveSettingSinceVersion(rowOrKey) {
    if (!rowOrKey) return '';
    if (typeof rowOrKey === 'string') {
      return normalizeSettingVersion(resolveSettingSinceVersionFromKey(rowOrKey));
    }
    var el = rowOrKey;
    var explicitSince = el.getAttribute ? el.getAttribute('data-ag-setting-since') : '';
    if (explicitSince) return normalizeSettingVersion(explicitSince);
    var ownId = el.id || (el.getAttribute ? el.getAttribute('id') : '') || '';
    var hit = resolveSettingSinceVersionFromKey(ownId);
    if (hit) return normalizeSettingVersion(hit);
    if (el.classList && typeof el.classList.contains === 'function' && el.classList.contains('ag-star-card-theme-row')) {
      return '1.0.96';
    }
    var attrKeys = ['data-ag-dbg-switch-row', 'data-ag-tfx-switch-row', 'data-ag-ns-switch', 'data-ag-ac-switch', 'data-switch-row'];
    for (var ai = 0; ai < attrKeys.length; ai++) {
      var av = el.getAttribute ? el.getAttribute(attrKeys[ai]) : '';
      if (av) {
        var aHit = resolveSettingSinceVersionFromKey(av);
        if (aHit) return normalizeSettingVersion(aHit);
      }
    }
    if (typeof el.querySelectorAll === 'function') {
      var swNodes = el.querySelectorAll('[data-ag-ns-switch], [data-ag-ac-switch], [data-ag-dbg-switch-row], [data-ag-tfx-switch-row]');
      for (var si = 0; si < swNodes.length; si++) {
        var sn = swNodes[si];
        var sk = (sn.getAttribute && (sn.getAttribute('data-ag-ns-switch') || sn.getAttribute('data-ag-ac-switch') || sn.getAttribute('data-ag-dbg-switch-row') || sn.getAttribute('data-ag-tfx-switch-row'))) || '';
        var sHit = resolveSettingSinceVersionFromKey(sk);
        if (sHit) return normalizeSettingVersion(sHit);
      }
      var idNodes = el.querySelectorAll('[id]');
      for (var ii = 0; ii < idNodes.length; ii++) {
        var cid = idNodes[ii].id || (idNodes[ii].getAttribute ? idNodes[ii].getAttribute('id') : '') || '';
        if (!cid) continue;
        if (Object.prototype.hasOwnProperty.call(SETTING_SINCE_VERSIONS, cid)) {
          return normalizeSettingVersion(SETTING_SINCE_VERSIONS[cid]);
        }
      }
    }
    return '';
  }

  function resolveCurrentMeterVersion(root, data, explicitVersion) {
    var fromExplicit = normalizeSettingVersion(explicitVersion);
    if (fromExplicit) return fromExplicit;
    var fromData = normalizeSettingVersion(data && data.rendererVersion);
    if (fromData) return fromData;
    var doc = (root && root.ownerDocument) || (root && root.nodeType === 9 ? root : null) || (typeof document !== 'undefined' ? document : null);
    var fromDocEl = normalizeSettingVersion(doc && doc.documentElement && typeof doc.documentElement.getAttribute === 'function'
      ? doc.documentElement.getAttribute('data-ag-meter-version')
      : '');
    if (fromDocEl) return fromDocEl;
    var meterHost = doc && typeof doc.getElementById === 'function' ? doc.getElementById('ag-context-meter') : null;
    var fromMeterHost = normalizeSettingVersion(meterHost && typeof meterHost.getAttribute === 'function'
      ? meterHost.getAttribute('data-meter-version')
      : '');
    if (fromMeterHost) return fromMeterHost;
    var fromRootAttr = normalizeSettingVersion(root && typeof root.getAttribute === 'function'
      ? (root.getAttribute('data-meter-version') || root.getAttribute('data-ag-meter-version'))
      : '');
    if (fromRootAttr) return fromRootAttr;
    var fromHostAttr = normalizeSettingVersion(root && root.host && typeof root.host.getAttribute === 'function'
      ? (root.host.getAttribute('data-meter-version') || root.host.getAttribute('data-ag-meter-version'))
      : '');
    return fromHostAttr;
  }

  function findDirectChildByAttr(parent, attrName, attrVal) {
    if (!parent || !parent.children) return null;
    for (var i = 0; i < parent.children.length; i++) {
      var ch = parent.children[i];
      if (ch && ch.getAttribute && ch.getAttribute(attrName) === attrVal) return ch;
    }
    return null;
  }

  function hasOwnSettingRowId(el) {
    if (!el) return false;
    var cid = el.id || (el.getAttribute ? el.getAttribute('id') : '') || '';
    if (!cid) return false;
    return cid.indexOf('ag-ns-row-') === 0
      || cid.indexOf('ag-ac-row-') === 0
      || cid.indexOf('ag-cg-row-') === 0
      || cid.indexOf('ag-tfx-row-') === 0
      || cid.indexOf('ag-dbg-row-') === 0
      || cid.indexOf('ag-cbs-row-') === 0
      || cid.indexOf('ag-cbs-block-') === 0
      || cid === 'ag-star-card-theme-row'
      || cid === 'ag-ns-quota-probe'
      || cid === 'update-proxy-settings-block'
      || cid.indexOf('row-') === 0;
  }

  function isStandaloneSettingRowElement(el) {
    if (!el || el.nodeType !== 1) return false;
    if (hasOwnSettingRowId(el)) return true;
    if (el.classList && el.classList.contains('ag-star-card-theme-row')) return true;
    if (el.classList && (el.classList.contains('ag-cbs-inline-switch-row') || el.classList.contains('ag-cbs-remote-row') || el.classList.contains('ctx-prefs-row') || el.classList.contains('ctx-toggle-row') || el.classList.contains('ctx-preset-check-item'))) {
      return true;
    }
    if (el.classList && (el.classList.contains('ag-ns-row') || el.classList.contains('ag-ns-shortcut-row') || el.classList.contains('ag-ns-collapse-toggle-row'))) {
      var anc = el.parentElement;
      while (anc) {
        if (hasOwnSettingRowId(anc) || (anc.classList && anc.classList.contains('ag-ns-row'))) {
          return false;
        }
        anc = anc.parentElement;
      }
      return true;
    }
    return false;
  }

  function isElementNestedInsideAnotherSettingRow(node, rowEl) {
    var cur = node && node.parentElement;
    while (cur && cur !== rowEl) {
      if (isStandaloneSettingRowElement(cur)) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  function findSettingRowTextHost(rowEl) {
    if (!rowEl || typeof rowEl.querySelectorAll !== 'function') return null;
    var preferredSelectors = [
      '.ag-ns-row-text',
      '.ctx-prefs-row-main',
      '.ctx-toggle-row-text',
      '.ctx-preset-check-meta'
    ];
    for (var pi = 0; pi < preferredSelectors.length; pi++) {
      var candidates = rowEl.querySelectorAll(preferredSelectors[pi]);
      for (var ci = 0; ci < candidates.length; ci++) {
        var cand = candidates[ci];
        if (!cand || (cand.hasAttribute && cand.hasAttribute('data-i18n'))) continue;
        if (isElementNestedInsideAnotherSettingRow(cand, rowEl)) continue;
        return cand;
      }
    }
    var cbsTitles = rowEl.querySelectorAll('.ag-cbs-block-title');
    for (var bi = 0; bi < cbsTitles.length; bi++) {
      var bt = cbsTitles[bi];
      var btParent = bt && bt.parentElement;
      if (btParent && btParent !== rowEl && !(btParent.hasAttribute && btParent.hasAttribute('data-i18n')) && !isElementNestedInsideAnotherSettingRow(btParent, rowEl)) {
        return btParent;
      }
    }
    if (rowEl.id === 'update-proxy-settings-block' && rowEl.children && rowEl.children.length > 0) {
      var firstChild = rowEl.children[0];
      if (firstChild && !(firstChild.hasAttribute && firstChild.hasAttribute('data-i18n'))) {
        return firstChild;
      }
    }
    var fallbackTitle = rowEl.querySelector('.ag-ns-row-title, .ctx-prefs-row-title, .ctx-toggle-row-title');
    if (fallbackTitle && fallbackTitle.parentElement && !(fallbackTitle.parentElement.hasAttribute && fallbackTitle.parentElement.hasAttribute('data-i18n')) && !isElementNestedInsideAnotherSettingRow(fallbackTitle.parentElement, rowEl)) {
      return fallbackTitle.parentElement;
    }
    return !(rowEl.hasAttribute && rowEl.hasAttribute('data-i18n')) ? rowEl : null;
  }

  function collectSettingRowElements(root) {
    if (!root || typeof root.querySelectorAll !== 'function') return [];
    var selector = [
      '.ag-ns-row',
      '.ag-ns-shortcut-row',
      '.ag-ns-collapse-toggle-row',
      '[id^="ag-ns-row-"]',
      '[id^="ag-ac-row-"]',
      '[id^="ag-cg-row-"]',
      '[id^="ag-tfx-row-"]',
      '[id^="ag-dbg-row-"]',
      '[id^="ag-cbs-row-"]',
      '[id^="ag-cbs-block-"]',
      '#ag-star-card-theme-row',
      '.ag-star-card-theme-row',
      '#ag-ns-quota-probe',
      '.ctx-prefs-row',
      '.ctx-toggle-row',
      '.ctx-preset-check-item',
      '#update-proxy-settings-block'
    ].join(', ');
    var rows = [];
    var seen = new Set();
    var matched = root.querySelectorAll(selector);
    for (var i = 0; i < matched.length; i++) {
      var el = matched[i];
      if (el && !seen.has(el) && isStandaloneSettingRowElement(el)) {
        seen.add(el);
        rows.push(el);
      }
    }
    var standaloneControlIds = ['check-auto-update', 'check-allow-beta-updates', 'chk-enhance-chinese-title'];
    for (var si = 0; si < standaloneControlIds.length; si++) {
      var ctrl = byId(root, standaloneControlIds[si]);
      if (!ctrl) continue;
      var hostRow = (ctrl.closest && ctrl.closest('.ctx-toggle-row, .ctx-prefs-row, label')) || ctrl.parentElement;
      if (hostRow && !seen.has(hostRow)) {
        seen.add(hostRow);
        rows.push(hostRow);
      }
    }
    return rows;
  }

  function syncSettingVersionBadges(root, options) {
    var emptyResult = {
      totalRows: 0,
      taggedCount: 0,
      newCount: 0,
      currentVersion: '',
      showVersionTags: true
    };
    if (!root) return emptyResult;
    var opts = (options && typeof options === 'object') ? options : {};
    var dataObj = opts.data && typeof opts.data === 'object' ? opts.data : opts;
    var settingsObj = (opts.settings && typeof opts.settings === 'object')
      ? opts.settings
      : (dataObj && dataObj.settings && typeof dataObj.settings === 'object' ? dataObj.settings : null);
    var currentVersion = resolveCurrentMeterVersion(root, dataObj, opts.currentVersion);
    var showVersionTags = typeof opts.showVersionTags === 'boolean'
      ? opts.showVersionTags
      : readShowSettingVersionTagsPref(root, settingsObj);
    var doc = root.ownerDocument || (root.nodeType === 9 ? root : null) || (typeof document !== 'undefined' ? document : null);
    var rows = collectSettingRowElements(root);
    var taggedCount = 0;
    var newCount = 0;

    for (var i = 0; i < rows.length; i++) {
      var rowEl = rows[i];
      var sinceVer = resolveSettingSinceVersion(rowEl);
      var textHost = findSettingRowTextHost(rowEl);
      var existingVer = textHost ? findDirectChildByAttr(textHost, 'data-ag-setting-ver', 'true') : null;
      var existingNew = findDirectChildByAttr(rowEl, 'data-ag-setting-new', 'true');

      if (!sinceVer) {
        if (existingVer && typeof existingVer.remove === 'function') existingVer.remove();
        if (existingNew && typeof existingNew.remove === 'function') existingNew.remove();
        if (rowEl.removeAttribute) rowEl.removeAttribute('data-ag-has-new-badge');
        continue;
      }

      if (showVersionTags && textHost && doc) {
        var verLabel = 'v' + sinceVer;
        var verNode = existingVer;
        if (!verNode) {
          verNode = doc.createElement('span');
          verNode.className = 'ag-setting-ver-tag';
          verNode.setAttribute('data-ag-setting-ver', 'true');
          textHost.appendChild(verNode);
        }
        if (verNode.getAttribute('data-since-version') !== sinceVer) {
          verNode.setAttribute('data-since-version', sinceVer);
        }
        if (verNode.textContent !== verLabel) {
          verNode.textContent = verLabel;
        }
        if (verNode.hidden) verNode.hidden = false;
        taggedCount += 1;
      } else if (existingVer && typeof existingVer.remove === 'function') {
        existingVer.remove();
      }

      var isNew = isSettingNewInCurrentVersion(sinceVer, currentVersion);
      if (isNew && doc) {
        var newNode = existingNew;
        if (!newNode) {
          newNode = doc.createElement('span');
          newNode.className = 'ag-setting-new-badge';
          newNode.setAttribute('data-ag-setting-new', 'true');
          newNode.setAttribute('aria-hidden', 'true');
          newNode.textContent = 'New';
          rowEl.appendChild(newNode);
        } else {
          if (newNode.textContent !== 'New') newNode.textContent = 'New';
          if (newNode.getAttribute('aria-hidden') !== 'true') newNode.setAttribute('aria-hidden', 'true');
        }
        if (rowEl.setAttribute) rowEl.setAttribute('data-ag-has-new-badge', 'true');
        newCount += 1;
      } else {
        if (existingNew && typeof existingNew.remove === 'function') existingNew.remove();
        if (rowEl.removeAttribute) rowEl.removeAttribute('data-ag-has-new-badge');
      }
    }

    return {
      totalRows: rows.length,
      taggedCount: taggedCount,
      newCount: newCount,
      currentVersion: currentVersion,
      showVersionTags: showVersionTags
    };
  }

  function resolveLocalExtraCopy(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(lang, LOCAL_EXTRA_I18N, 'settingsExtra');
    }
    var raw = String(lang || 'zh-CN');
    if (raw === 'zh-TW' || /^zh[-_](tw|hk|mo|hant)/i.test(raw)) return LOCAL_EXTRA_I18N['zh-TW'];
    if (/^en/i.test(raw)) return LOCAL_EXTRA_I18N.en;
    return LOCAL_EXTRA_I18N['zh-CN'];
  }

  function showToast(root, message) {
    var toastEl = byId(root, 'ag-ns-toast') || byId(root, 'ag-ac-toast');
    if (!toastEl || !message) return;
    toastEl.textContent = String(message);
    toastEl.classList?.remove?.('is-leaving');
    toastEl.hidden = false;
    if (toastEl._agNsTimer) clearTimeout(toastEl._agNsTimer);
    if (toastEl._agNsLeaveTimer) clearTimeout(toastEl._agNsLeaveTimer);
    toastEl._agNsLeaveTimer = setTimeout(function () {
      toastEl.classList?.add?.('is-leaving');
    }, 2800);
    toastEl._agNsTimer = setTimeout(function () {
      toastEl.hidden = true;
      toastEl.classList?.remove?.('is-leaving');
    }, 3000);
  }

  function buildNativeSettingsPageCss() {
    var cssResult = `
/* =========================================================
 * Context Meter / 压缩进度 / 账号与额度 原生融合样式
 * 对齐宿主 Settings max-w-2xl mx-auto p-6，透明画布卡片与动态 Accent
 * ========================================================= */
:host {
  display: block;
  position: relative;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 0;
  margin: 0;
  padding: 0;
  background: transparent;
  color: var(--foreground, #ececef);
  font-family: var(--ag-host-font-family, inherit);
  font-size: 13px;
  font-weight: var(--ag-host-font-weight, 350);
  line-height: 1.45;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
  font-feature-settings: "cv02", "cv03", "cv04", "cv11", "ss01";
  -webkit-app-region: no-drag;
  app-region: no-drag;
}

:host * {
  -webkit-app-region: no-drag;
  app-region: no-drag;
}

:host([hidden]) {
  display: none !important;
}

b, strong { font-weight: 450; }

:host,
:host([data-theme="dark"]),
:host([data-panel-tone="dark"]) {
  --ag-ns-bg-content: var(--ag-hs-surface, var(--ag-custom-panel-bg, var(--ag-host-bg, var(--background, #181818))));
  --ag-ns-surface: var(--ag-hs-surface, var(--ag-custom-panel-bg, var(--ag-host-bg, var(--background, #181818))));
  --ag-ns-surface-subtle: color-mix(in srgb, var(--ag-ns-text-primary) 5%, var(--ag-ns-surface));
  --ag-ns-bg-card: transparent;
  --ag-ns-bg-modal: var(--ag-panel-card, #1e1e24);
  --ag-ns-border-modal: rgba(255, 255, 255, 0.14);
  --ag-ns-shadow-modal: 0 24px 56px rgba(0, 0, 0, 0.58);
  --ag-ns-modal-risk-fg: #f87171;
  --ag-ns-modal-risk-bg: rgba(239, 68, 68, 0.16);
  --ag-ns-modal-risk-border: rgba(239, 68, 68, 0.34);
  --ag-ns-bg-card-subtle: rgba(255, 255, 255, 0.02);
  --ag-ns-bg-inset: rgba(255, 255, 255, 0.035);
  --ag-ns-bg-seg-track: color-mix(in srgb, var(--ag-ns-text-primary) 6%, var(--ag-ns-surface));
  --ag-ns-bg-seg-active: var(--ag-panel-card, var(--ag-host-card, rgba(255, 255, 255, 0.14)));
  --ag-ns-bg-btn: var(--ag-panel-card, var(--ag-host-card, rgba(255, 255, 255, 0.07)));
  --ag-ns-bg-btn-hover: color-mix(in srgb, var(--ag-ns-text-primary) 10%, var(--ag-ns-bg-btn));
  --ag-ns-bg-input: var(--ag-panel-card, var(--ag-host-card, rgba(255, 255, 255, 0.04)));
  --ag-ns-switch-off: rgba(255, 255, 255, 0.16);
  --ag-ns-switch-off-border: rgba(255, 255, 255, 0.14);
  --ag-ns-switch-on: var(--ag-host-accent, #2f6feb);
  --ag-ns-switch-on-border: rgba(96, 165, 250, 0.34);
  --ag-ns-switch-knob: #FFFFFF;
  --ag-ns-border-card: var(--ag-host-border, #262626);
  --ag-ns-border-divider: var(--ag-host-border, rgba(255, 255, 255, 0.08));
  --ag-ns-border-control: var(--ag-host-border, rgba(255, 255, 255, 0.14));
  --ag-ns-text-primary: var(--ag-host-fg, var(--foreground, #F4F4F4));
  --ag-flag-rim: rgba(255, 255, 255, 0.22);
  --ag-ns-text-secondary: var(--ag-host-fg-secondary, var(--secondary-foreground, #D4D4D4));
  --ag-ns-text-muted: var(--ag-host-fg-muted, var(--muted-foreground, #8E8E8E));
  --ag-ns-seg-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
  /* 底槽：完全透明，只留克制的内凹描边 */
  --ag-ns-glass-track-bg: rgba(255, 255, 255, 0);
  --ag-ns-glass-track-border: rgba(255, 255, 255, 0.08);
  --ag-ns-glass-track-backdrop: saturate(1);
  /* 按压时底槽不再泛灰：深色关闭指针光晕（透镜会把它采样放大） */
  --ag-ns-glass-track-glow-a: rgba(255, 255, 255, 0);
  --ag-ns-glass-track-glow-b: rgba(255, 255, 255, 0);
  --ag-ns-glass-track-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.10), inset 0 1px 2px rgba(0, 0, 0, 0.45), inset 0 -0.5px 0 rgba(255, 255, 255, 0.05);
  --ag-ns-glass-seg-track-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.10), inset 0 1px 2px rgba(0, 0, 0, 0.45), inset 0 -0.5px 0 rgba(255, 255, 255, 0.05);
  /* 静止态按钮：100% 纯透明零填充，靠顶部亮线 + 0.5px 描边 + 深色悬浮投影成形 */
  --ag-ns-glass-pill-bg: rgba(255, 255, 255, 0);
  --ag-ns-glass-pill-backdrop: none;
  --ag-ns-glass-pill-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.34), inset 0 -1px 0 rgba(255, 255, 255, 0.06), inset 0 0 0 0.5px rgba(255, 255, 255, 0.20), 0 4px 12px -2px rgba(0, 0, 0, 0.55), 0 1px 2px rgba(0, 0, 0, 0.50);
  /* 顶部 24% 以内的极淡镜面，中心以下为 0 */
  --ag-ns-glass-sheen: linear-gradient(180deg, rgba(255, 255, 255, 0.045) 0%, rgba(255, 255, 255, 0) 24%);
  /* 透镜：完全透明，只留边缘 */
  --ag-ns-glass-lens-bg: rgba(255, 255, 255, 0);
  --ag-ns-glass-lens-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.55), inset 0 -1px 0 rgba(255, 255, 255, 0.10), inset 0 0 0 0.5px rgba(255, 255, 255, 0.26), 0 14px 28px -10px rgba(0, 0, 0, 0.85), 0 2px 6px rgba(0, 0, 0, 0.55);
  --ag-ns-glass-lens-drop: rgba(0, 0, 0, 0.45);
  /* 镜面高光收进左上角：中心 (16%, 6%)，半径 30%×24%，72% 处衰减为 0，垂直覆盖 ≤ 23% 高度 */
  --ag-ns-glass-lens-glint: radial-gradient(30% 24% at 16% 6%, rgba(255, 255, 255, 0.09), rgba(255, 255, 255, 0) 72%);
  --ag-ns-glass-lens-caustic: radial-gradient(60% 45% at 50% 120%, rgba(170, 200, 255, 0.10), rgba(170, 200, 255, 0) 70%);
  --ag-ns-glass-lens-follow: rgba(255, 255, 255, 0);
  --ag-ns-glass-tab-text: rgba(228, 232, 242, 0.70);
  --ag-ns-glass-tab-text-hover: rgba(248, 250, 252, 0.94);
  --ag-ns-glass-tab-text-active: #FFFFFF;
  --ag-ns-accent: var(--ag-host-accent, var(--primary, #3274f6));
  --ag-ns-accent-fg: var(--ag-host-accent-fg, #ffffff);
  --ag-ns-accent-border: var(--ag-host-accent-border, var(--ag-ns-accent));
  --ag-ns-accent-knob: var(--ag-host-accent-knob, #ffffff);
  --ag-ns-accent-text: var(--ag-host-accent-text, var(--ag-ns-accent));
  --ag-ns-accent-soft: var(--ag-ns-accent-text);
  --ag-ns-accent-ring: color-mix(in srgb, var(--ag-ns-accent-border) 28%, transparent);
  --ag-ns-accent-selected-bg: color-mix(in srgb, var(--ag-ns-accent) 16%, transparent);
  --ag-ns-dd-menu-bg: var(--ag-panel-card, #1e1e22);
  --ag-ns-dd-menu-border: rgba(255, 255, 255, 0.14);
  --ag-ns-dd-menu-shadow: 0 16px 40px rgba(0, 0, 0, 0.62), 0 4px 12px rgba(0, 0, 0, 0.38);
  --ag-ns-dd-item-hover: rgba(255, 255, 255, 0.08);
  --ag-ns-cand-checked-bg: color-mix(in srgb, var(--ag-ns-accent) 15%, transparent);
  --ag-ns-cand-checked-border: color-mix(in srgb, var(--ag-ns-accent) 48%, transparent);
  --ag-ns-ultra-bg: #f4f4f6;
  --ag-ns-ultra-text: #141416;
  --ag-ns-danger: #EF4444;
  --ag-ns-ok: #10B981;
  --ag-ns-warn: #F59E0B;
}

:host([data-theme="light"]:not([data-panel-tone="dark"])),
:host([data-panel-tone="light"]),
:host(:not([data-panel-tone="dark"])) .ag-ns-page[data-theme="light"],
.ag-ns-page[data-panel-tone="light"] {
  --ag-ns-bg-content: var(--ag-hs-surface, var(--ag-custom-panel-bg, var(--ag-host-bg, var(--background, #FFFFFF))));
  --ag-ns-surface: var(--ag-hs-surface, var(--ag-custom-panel-bg, var(--ag-host-bg, var(--background, #FFFFFF))));
  --ag-ns-surface-subtle: color-mix(in srgb, var(--ag-ns-text-primary) 5%, var(--ag-ns-surface));
  --ag-ns-bg-card: transparent;
  --ag-ns-bg-modal: var(--ag-panel-card, #FFFFFF);
  --ag-ns-border-modal: rgba(15, 23, 42, 0.12);
  --ag-ns-shadow-modal: 0 24px 56px rgba(15, 23, 42, 0.18), 0 4px 12px rgba(15, 23, 42, 0.08);
  --ag-ns-modal-risk-fg: #dc2626;
  --ag-ns-modal-risk-bg: rgba(220, 38, 38, 0.10);
  --ag-ns-modal-risk-border: rgba(220, 38, 38, 0.28);
  --ag-ns-bg-card-subtle: rgba(0, 0, 0, 0.015);
  --ag-ns-bg-inset: rgba(0, 0, 0, 0.03);
  --ag-ns-bg-seg-track: color-mix(in srgb, var(--ag-ns-text-primary) 6%, var(--ag-ns-surface));
  --ag-ns-bg-seg-active: var(--ag-panel-card, var(--ag-host-card, #FFFFFF));
  --ag-ns-bg-btn: var(--ag-panel-card, var(--ag-host-card, #FFFFFF));
  --ag-ns-bg-btn-hover: color-mix(in srgb, var(--ag-ns-text-primary) 10%, var(--ag-ns-bg-btn));
  --ag-ns-bg-input: var(--ag-panel-card, var(--ag-host-card, #FFFFFF));
  --ag-ns-switch-off: rgba(15, 23, 42, 0.16);
  --ag-ns-switch-off-border: rgba(15, 23, 42, 0.14);
  --ag-ns-switch-on: var(--ag-host-accent, #1d4ed8);
  --ag-ns-switch-on-border: rgba(29, 78, 216, 0.28);
  --ag-ns-switch-knob: #FFFFFF;
  --ag-ns-border-card: var(--ag-host-border, #E5E5E8);
  --ag-ns-border-divider: var(--ag-host-border, #ECECF0);
  --ag-ns-border-control: var(--ag-host-border, #D4D4DA);
  --ag-ns-text-primary: var(--ag-host-fg, var(--foreground, #141416));
  --ag-flag-rim: rgba(15, 23, 42, 0.22);
  --ag-ns-text-secondary: var(--ag-host-fg-secondary, var(--secondary-foreground, #303036));
  --ag-ns-text-muted: var(--ag-host-fg-muted, var(--muted-foreground, #6A6A72));
  --ag-ns-seg-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0, 0, 0, 0.04);
  /* 浅色底槽与按钮：完全透明透出纯白底色 #FFFFFF，零灰白底、零竖条纹 */
  --ag-ns-glass-track-bg: rgba(255, 255, 255, 0);
  --ag-ns-glass-track-border: rgba(15, 23, 42, 0.08);
  --ag-ns-glass-track-backdrop: saturate(1);
  --ag-ns-glass-track-glow-a: rgba(255, 255, 255, 0);
  --ag-ns-glass-track-glow-b: rgba(255, 255, 255, 0);
  --ag-ns-glass-track-shadow: inset 0 0 0 0.5px rgba(15, 23, 42, 0.10), inset 0 1px 2px rgba(15, 23, 42, 0.03), 0 4px 14px -8px rgba(15, 23, 42, 0.07);
  --ag-ns-glass-seg-track-shadow: inset 0 0 0 0.5px rgba(15, 23, 42, 0.10), inset 0 1px 1.5px rgba(15, 23, 42, 0.025), 0 2px 8px -4px rgba(15, 23, 42, 0.05);
  --ag-ns-glass-pill-bg: rgba(255, 255, 255, 0);
  --ag-ns-glass-pill-backdrop: none;
  --ag-ns-glass-pill-shadow: inset 0 1px 0.5px rgba(255, 255, 255, 0.98), inset 0 0 0 0.5px rgba(15, 23, 42, 0.11), 0 3px 10px -2px rgba(15, 23, 42, 0.10), 0 1px 2px rgba(15, 23, 42, 0.05);
  --ag-ns-glass-sheen: linear-gradient(180deg, rgba(255, 255, 255, 0.35) 0%, rgba(255, 255, 255, 0) 28%);
  --ag-ns-glass-lens-bg: rgba(255, 255, 255, 0);
  --ag-ns-glass-lens-shadow: inset 0 1px 0.5px rgba(255, 255, 255, 0.95), inset 0 -1px 0 rgba(15, 23, 42, 0.08), inset 0 0 0 0.5px rgba(15, 23, 42, 0.10), 0 12px 26px -8px rgba(15, 23, 42, 0.22), 0 2px 6px rgba(15, 23, 42, 0.10);
  --ag-ns-glass-lens-drop: rgba(15, 23, 42, 0.12);
  --ag-ns-glass-lens-glint: radial-gradient(30% 24% at 16% 6%, rgba(255, 255, 255, 0.45), rgba(255, 255, 255, 0) 72%);
  --ag-ns-glass-lens-caustic: radial-gradient(60% 45% at 50% 120%, rgba(120, 150, 220, 0.08), rgba(120, 150, 220, 0) 70%);
  --ag-ns-glass-lens-follow: rgba(255, 255, 255, 0);
  --ag-ns-glass-tab-text: rgba(15, 23, 42, 0.68);
  --ag-ns-glass-tab-text-hover: rgba(15, 23, 42, 0.92);
  --ag-ns-glass-tab-text-active: #0F172A;
  --ag-seg-active-fg-light: #0F172A;
  --ag-ns-accent: var(--ag-host-accent, var(--primary, #3274f6));
  --ag-ns-accent-fg: var(--ag-host-accent-fg, #ffffff);
  --ag-ns-accent-border: var(--ag-host-accent-border, var(--ag-ns-accent));
  --ag-ns-accent-knob: var(--ag-host-accent-knob, #ffffff);
  --ag-ns-accent-text: var(--ag-host-accent-text, var(--ag-ns-accent));
  --ag-ns-accent-soft: var(--ag-ns-accent-text);
  --ag-ns-accent-ring: color-mix(in srgb, var(--ag-ns-accent-border) 24%, transparent);
  --ag-ns-accent-selected-bg: color-mix(in srgb, var(--ag-ns-accent) 12%, transparent);
  --ag-ns-dd-menu-bg: var(--ag-panel-card, #FFFFFF);
  --ag-ns-dd-menu-border: rgba(0, 0, 0, 0.12);
  --ag-ns-dd-menu-shadow: 0 12px 32px rgba(0, 0, 0, 0.14), 0 2px 8px rgba(0, 0, 0, 0.08);
  --ag-ns-dd-item-hover: rgba(0, 0, 0, 0.05);
  --ag-ns-cand-checked-bg: color-mix(in srgb, var(--ag-ns-accent) 10%, transparent);
  --ag-ns-cand-checked-border: color-mix(in srgb, var(--ag-ns-accent) 44%, transparent);
  --ag-ns-ultra-bg: #18181b;
  --ag-ns-ultra-text: #ffffff;
  --ag-ns-danger: #DC2626;
  --ag-ns-ok: #059669;
  --ag-ns-warn: #D97706;
}

.ag-ns-page {
  font-family: inherit;
  overflow: visible;
}

:host::-webkit-scrollbar,
.ag-ns-page *::-webkit-scrollbar { width: 6px; height: 6px; }
:host::-webkit-scrollbar-button,
.ag-ns-page *::-webkit-scrollbar-button { display: none !important; width: 0 !important; height: 0 !important; }
:host::-webkit-scrollbar-track,
.ag-ns-page *::-webkit-scrollbar-track { background: transparent !important; }
:host::-webkit-scrollbar-corner,
.ag-ns-page *::-webkit-scrollbar-corner { background: transparent !important; }
:host::-webkit-scrollbar-thumb,
.ag-ns-page *::-webkit-scrollbar-thumb {
  background: rgba(140, 140, 156, 0.28);
  border-radius: 999px;
}
:host::-webkit-scrollbar-thumb:hover,
.ag-ns-page *::-webkit-scrollbar-thumb:hover {
  background: rgba(140, 140, 156, 0.46);
}
:host([data-theme="light"])::-webkit-scrollbar-thumb,
:host([data-panel-tone="light"])::-webkit-scrollbar-thumb,
:host([data-theme="light"]) .ag-ns-page *::-webkit-scrollbar-thumb,
:host([data-panel-tone="light"]) .ag-ns-page *::-webkit-scrollbar-thumb {
  background: rgba(15, 23, 42, 0.22);
}
:host([data-theme="light"])::-webkit-scrollbar-thumb:hover,
:host([data-panel-tone="light"])::-webkit-scrollbar-thumb:hover,
:host([data-theme="light"]) .ag-ns-page *::-webkit-scrollbar-thumb:hover,
:host([data-panel-tone="light"]) .ag-ns-page *::-webkit-scrollbar-thumb:hover {
  background: rgba(15, 23, 42, 0.36);
}
.ag-ns-presets-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
}
.ag-ns-presets-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.ag-ns-presets-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ag-ns-presets-reset {
  appearance: none;
  border: 1px solid var(--ag-ns-border);
  border-radius: 7px;
  padding: 4px 10px;
  background: var(--ag-ns-surface-2, rgba(128, 128, 138, 0.08));
  color: var(--ag-ns-text-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: background-color 110ms ease, color 110ms ease, transform 90ms cubic-bezier(0.2, 0, 0, 1);
}
.ag-ns-presets-reset:hover {
  background: var(--ag-ns-hover, rgba(128, 128, 138, 0.16));
  color: var(--ag-ns-text-primary);
}
.ag-ns-presets-reset:active {
  transform: scale(0.95) translateY(0.5px);
}
.ag-ns-presets-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
@media (max-width: 620px) {
  .ag-ns-presets-grid { grid-template-columns: 1fr; }
}
@container ag-ns-page (max-width: 560px) {
  .ag-ns-presets-grid { grid-template-columns: 1fr; }
}
.ag-ns-preset-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid var(--ag-ns-border);
  background: var(--ag-ns-surface-2, rgba(128, 128, 138, 0.05));
  user-select: none;
  transition: border-color 120ms ease, background-color 120ms ease;
}
.ag-ns-preset-item:hover {
  border-color: var(--ag-ns-border-strong, rgba(128, 128, 138, 0.28));
}
.ag-ns-preset-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.ag-ns-preset-name {
  font-size: 12.5px;
  font-weight: 400;
  color: var(--ag-ns-text-primary);
  line-height: 1.3;
}
.ag-ns-preset-desc {
  font-size: 11px;
  color: var(--ag-ns-text-secondary);
  line-height: 1.35;
}

.ag-ns-page,
.ag-ns-page *,
.ag-ns-page *::before,
.ag-ns-page *::after {
  box-sizing: border-box;
}

/* 对齐宿主原生 Settings 内容页，统一边距与唯一外层滚动条 */
.ag-ns-page {
  position: relative;
  width: 100%;
  max-width: 820px;
  margin: 0 auto;
  padding: 28px 40px 48px 24px;
  height: auto !important;
  max-height: none !important;
  overflow: visible !important;
  container-type: inline-size;
  container-name: ag-ns-page;
  color: var(--ag-ns-text-primary);
  background: transparent;
  font-family: inherit;
}

.ag-ns-page.is-accounts-wide {
  max-width: 960px;
  container-type: inline-size;
  container-name: accounts ag-ns-page;
}
.ag-ns-page[dir="rtl"] { padding-inline: 24px 40px; }
svg[hidden] {
  display: none !important;
}

.ag-ns-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  margin: 0 0 18px;
  padding-right: 42px;
}
.ag-ns-page[dir="rtl"] .ag-ns-header {
  padding-right: 0;
  padding-left: 42px;
}
.ag-ns-flat-tabs-sticky {
  position: sticky;
  top: 0;
  z-index: 65;
  margin: -14px -16px 6px;
  padding: 14px 16px 14px;
  background: var(--ag-hs-surface, var(--ag-ns-bg-content));
}
.ag-ns-flat-tabs {
  position: relative;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 2px;
  margin: 0;
  /* 第一部分 D5：避让宿主 Close 热区 */
  margin-inline-end: var(--ag-ns-close-safe-end, 12px);
  padding: 4px;
  border-radius: 999px;
  border: none;
  background-color: var(--ag-ns-glass-track-bg);
  /* 单层物理法线边缘亮线，无竖条纹栅格 */
  background-image: var(--ag-glisse-track-rim, none);
  background-size: 100% 100%;
  background-repeat: no-repeat;
  -webkit-backdrop-filter: var(--ag-ns-glass-track-backdrop);
  backdrop-filter: var(--ag-ns-glass-track-backdrop);
  box-shadow: var(--ag-ns-glass-track-shadow);
  isolation: isolate;
  overflow: visible;
  user-select: none;
  -webkit-user-select: none;
  touch-action: pan-y;
}
.ag-ns-flat-tabs::before,
.ag-ns-seg::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  z-index: 0;
  background: radial-gradient(
    circle 240px at var(--lg-x, 50%) 50%,
    var(--ag-ns-glass-track-glow-a, rgba(255, 255, 255, 0.11)),
    var(--ag-ns-glass-track-glow-b, rgba(255, 255, 255, 0.045)) 58%,
    transparent
  );
  opacity: 0;
  transition: opacity 160ms ease;
}
.ag-ns-flat-tabs[data-glisse-lifted="true"]::before,
.ag-ns-seg[data-glisse-lifted="true"]::before {
  opacity: 1;
  transition-duration: 90ms;
}
.ag-ns-flat-tabs[data-glass-dragging="true"] {
  cursor: grabbing;
}
.ag-ns-flat-tabs[data-glass-dragging="true"] .ag-ns-flat-tab {
  cursor: grabbing;
}
.ag-ns-glass-pill,
.ag-glisse-thumb {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  border-radius: 999px;
  pointer-events: none;
  z-index: 1;
  opacity: 0;
  overflow: hidden;
  background-color: var(--ag-ns-glass-pill-bg);
  -webkit-backdrop-filter: var(--ag-ns-glass-pill-backdrop);
  backdrop-filter: var(--ag-ns-glass-pill-backdrop);
  box-shadow: var(--ag-ns-glass-pill-shadow);
  transform-origin: 0 0;
  will-change: transform, opacity;
}
.ag-ns-glass-pill.is-ready,
.ag-glisse-thumb.is-ready {
  opacity: 1;
}
.ag-ns-glass-pill-sheen {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  background: var(--ag-ns-glass-sheen);
  opacity: 0.72;
}
.ag-glisse-lens {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  /* userSpaceOnUse 原点 = border-box 左上角：严禁 padding/border，否则滤镜错位 */
  box-sizing: border-box;
  padding: 0;
  border: 0;
  border-radius: 999px;
  pointer-events: none;
  z-index: 4;
  opacity: 0;
  visibility: hidden;
  overflow: hidden;
  background-color: var(--ag-ns-glass-lens-bg);
  -webkit-backdrop-filter: var(--ag-glisse-lens-filter, saturate(1.3) brightness(1.06));
  backdrop-filter: var(--ag-glisse-lens-filter, saturate(1.3) brightness(1.06));
  box-shadow: var(--ag-ns-glass-lens-shadow);
  transform-origin: 0 0;
  will-change: transform, opacity;
}
/* 底部内焦散微光：只亮下缘，模拟光线穿过水滴后在底边汇聚 */
.ag-glisse-lens::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  background: var(--ag-ns-glass-lens-caustic);
  opacity: calc(0.35 + var(--lg-lift, 0) * 0.65);
}
/* 左上角镜面高光 + 极淡的指针跟随高光（贴顶边），文字中心零雾化 */
.ag-glisse-lens::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  background:
    var(--ag-ns-glass-lens-glint),
    radial-gradient(circle 70px at var(--lg-x, 50%) -12%, var(--ag-ns-glass-lens-follow), transparent 70%);
  opacity: calc(var(--lg-lift, 0) * 0.9);
}
/* 菲涅尔镜面亮边（JS 生成的物理法线 rim PNG） */
.ag-glisse-rim {
  position: absolute;
  inset: 0;
  z-index: 1;
  border-radius: inherit;
  pointer-events: none;
  background-image: var(--ag-glisse-lens-rim, none);
  background-size: 100% 100%;
  background-repeat: no-repeat;
  opacity: calc(0.55 + var(--lg-lift, 0) * 0.45);
}
#ag-ns-root { container: preferences / inline-size; }
#ag-ns-btn-open-composer-glow-tuning::after {
  content: "";
  width: 6px;
  height: 6px;
  margin-inline-start: 3px;
  border-block-end: 1.5px solid;
  border-inline-end: 1.5px solid;
  transform: rotate(-45deg);
}
[dir="rtl"] #ag-ns-btn-open-composer-glow-tuning::after { transform: rotate(45deg); }
@container preferences (max-width: 520px) {
  .ag-ns-flat-tabs {
    padding: 3px;
    gap: 1px;
  }
  .ag-ns-flat-tab {
    min-height: 30px;
    padding: 5px 6px;
    font-size: 11.5px;
  }
}
@container preferences (max-width: 320px) {
  .ag-ns-flat-tabs {
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 96px), 1fr));
    border-radius: 20px;
  }
}
.ag-ns-flat-tab {
  position: relative;
  z-index: 2;
  appearance: none;
  min-width: 0;
  min-height: 34px;
  padding: 6px 10px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--ag-ns-glass-tab-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: var(--ag-host-font-weight, 350);
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  touch-action: pan-y;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: color 160ms cubic-bezier(0.23, 1, 0.32, 1), opacity 160ms ease;
}
.ag-ns-flat-tab:hover {
  color: var(--ag-ns-glass-tab-text-hover);
}
.ag-ns-flat-tab.is-active,
.ag-ns-flat-tab[aria-selected="true"],
.ag-ns-flat-tab[data-glisse-hover="true"] {
  color: var(--ag-ns-glass-tab-text-active);
  font-weight: var(--ag-host-font-weight, 350);
  background: transparent;
  border: none;
  box-shadow: none;
}
.ag-ns-flat-tabs:not(.has-glass-pill) .ag-ns-flat-tab.is-active,
.ag-ns-flat-tabs:not(.has-glass-pill) .ag-ns-flat-tab[aria-selected="true"] {
  background: var(--ag-ns-glass-pill-bg);
  box-shadow: var(--ag-ns-glass-pill-shadow);
}
.ag-ns-flat-tab:focus-visible {
  outline: 2px solid var(--ag-ns-accent, var(--primary, #3274f6));
  outline-offset: 2px;
}

.ag-ns-title-wrap {
  min-width: 0;
  flex: 1 1 260px;
}

.ag-ns-title {
  margin: 0;
  font-size: 22px;
  font-weight: 400;
  line-height: 1.3;
  letter-spacing: -0.015em;
  color: var(--ag-ns-text-primary);
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.ag-ns-subtitle {
  margin: 4px 0 0;
  font-size: 13px;
  font-weight: var(--ag-host-font-weight, 350);
  line-height: 1.45;
  color: var(--ag-ns-text-muted);
}

.ag-ns-header-links {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.ag-ns-flat-tabs > .ag-seg-hover-pill {
  border-radius: 999px;
}

.ag-ns-group {
  position: relative;
  margin: 0 0 20px;
}

@keyframes agNsSlideInRight {
  from { opacity: 0.72; transform: translate3d(8px, 0, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}
@keyframes agNsSlideInLeft {
  from { opacity: 0.72; transform: translate3d(-8px, 0, 0); }
  to { opacity: 1; transform: translate3d(0, 0, 0); }
}
.ag-ns-group[data-ag-ns-flat-tab]:not([hidden])[data-slide-dir="right"] {
  animation: agNsSlideInRight 130ms cubic-bezier(0.22, 1, 0.36, 1);
}
.ag-ns-group[data-ag-ns-flat-tab]:not([hidden])[data-slide-dir="left"] {
  animation: agNsSlideInLeft 130ms cubic-bezier(0.22, 1, 0.36, 1);
}

.ag-ns-group.is-dropdown-open {
  z-index: 60;
}

.ag-ns-group-title {
  margin: 0 0 8px 2px;
  font-size: 13px;
  font-weight: 400;
  line-height: 1.4;
  color: var(--ag-ns-text-primary);
}

.ag-ns-card {
  position: relative;
  border-radius: 12px;
  border: 1px solid var(--ag-ns-border-card);
  background: var(--ag-ns-bg-card);
  overflow: visible;
}

.ag-ns-card.is-dropdown-open {
  z-index: 60;
}

.ag-ns-row:first-child,
.ag-ns-shortcut-row:first-child {
  border-top: none;
  border-top-left-radius: 11px;
  border-top-right-radius: 11px;
}

.ag-ns-row:last-child,
.ag-ns-shortcut-row:last-child,
.ag-ns-collapse-body:last-child {
  border-bottom-left-radius: 11px;
  border-bottom-right-radius: 11px;
}

.ag-ns-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  padding: 12px 16px;
  border-top: 1px solid var(--ag-ns-border-divider);
  transition: background-color 120ms ease;
}

.ag-ns-row[hidden] {
  display: none !important;
}
.ag-ns-row.is-dropdown-open {
  position: relative;
  z-index: 30;
}

.ag-ns-shortcut-row,
.ag-ns-collapse-toggle-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  padding: 12px 16px;
  border-top: 1px solid var(--ag-ns-border-divider);
  transition: background-color 120ms ease;
}

.ag-cbs-block,
.ag-cbs-inline-switch-row,
.ag-cbs-remote-row,
[data-ag-has-new-badge="true"] {
  position: relative;
}

.ag-setting-ver-tag {
  display: block;
  font-size: 9.5px;
  line-height: 1.25;
  margin-top: 2px;
  opacity: 0.44;
  color: var(--ag-ns-text-muted, var(--ag-text-muted, rgba(161, 161, 170, 0.78)));
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
  pointer-events: none;
  user-select: none;
}

.ag-setting-new-badge {
  position: absolute;
  top: 5px;
  right: 12px;
  font-size: 9.5px;
  font-weight: 500;
  line-height: 1;
  padding: 2px 6px;
  border-radius: 999px;
  color: var(--ag-ns-accent, var(--ag-host-accent, #3b82f6));
  background: color-mix(in srgb, var(--ag-ns-accent, var(--ag-host-accent, #3b82f6)) 14%, transparent);
  pointer-events: none;
  user-select: none;
  z-index: 1;
}

.ag-ns-row.is-switch-row,
.ag-ns-shortcut-row.is-switch-row {
  cursor: pointer;
}

.ag-ns-row.is-switch-row:hover,
.ag-ns-shortcut-row.is-switch-row:hover {
  background: var(--ag-ns-bg-card-subtle);
}

.ag-ns-row.is-switch-row[data-switch-disabled="true"] {
  cursor: default;
}

.ag-ns-row.is-switch-row[data-switch-disabled="true"]:hover {
  background: transparent;
}

.ag-ns-row.is-switch-row[data-switch-disabled="true"] .ag-ns-row-title {
  opacity: 0.68;
}

.ag-ns-row-stack {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}

.ag-ns-row-text {
  min-width: 0;
  flex: 1 1 auto;
}

.ag-ns-row:not(.ag-ns-row-stack) > .ag-ns-row-text {
  flex: 1 1 220px;
  min-width: min(220px, 100%);
}

.ag-ns-help-anchor {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 25px;
  height: 25px;
  border-radius: 50%;
  background: transparent;
  border: 0;
  color: var(--ag-ns-text-muted);
  padding: 0;
  cursor: help;
}
.ag-ns-help-anchor:hover, .ag-ns-help-anchor[aria-expanded="true"] {
  color: var(--ag-ns-text-primary);
  background: var(--ag-ns-bg-btn-hover);
}
.ag-ns-help-box[popover] {
  position: fixed;
  inset: auto;
  width: min(310px, calc(100vw - 28px));
  max-height: min(50vh, 400px);
  box-sizing: border-box;
  padding: 12px 14px;
  margin: 0;
  overflow: auto;
  border: 1px solid var(--ag-ns-border-modal);
  border-radius: 11px;
  box-shadow: var(--ag-ns-shadow-modal);
  background: var(--ag-ns-bg-modal);
  color: var(--ag-ns-text-primary);
  font-size: 13px;
  font-weight: 400;
  line-height: 1.6;
  text-align: start;
  overflow-wrap: anywhere;
}
.ag-ns-help-anchor:focus-visible {
  outline: 2px solid var(--ag-ns-accent);
  outline-offset: 2px;
}


.ag-ns-shortcut-row:not(.ag-ns-row-stack) > .ag-ns-row-text {
  flex: 1 1 220px;
  min-width: min(220px, 100%);
}

.ag-ns-row-title {
  font-size: 14px;
  font-weight: var(--ag-host-font-weight, 350);
  line-height: 1.4;
  color: var(--ag-ns-text-primary);
}

.ag-ns-row-desc {
  margin-top: 2px;
  font-size: 12.5px;
  font-weight: var(--ag-host-font-weight, 350);
  line-height: 1.45;
  color: var(--ag-ns-text-muted);
  overflow-wrap: anywhere;
  text-wrap: pretty;
}

#ag-ns-row-composer-draft-persistence { flex-wrap: wrap; }
#ag-ns-row-composer-draft-persistence .ag-ns-row-text { flex: 1 1 230px; }
#ag-ns-row-composer-draft-persistence > .ag-ns-control { gap: 14px; align-items: center; }
#ag-ns-draft-manage, .ag-draft-link, .ag-draft-heading, .ag-draft-label { display: inline-flex; align-items: center; gap: 6px; }
.ag-draft-heading { gap: 2px; }
#ag-ns-draft-manage { min-height: 31px; height: auto; white-space: normal; }
.ag-draft-panel {
  position: fixed;
  inset: 0;
  width: min(526px, calc(100vw - 24px));
  max-width: none;
  max-height: calc(100dvh - 32px);
  box-sizing: border-box;
  margin: auto;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--ag-ns-border-modal);
  border-radius: 18px;
  box-shadow: var(--ag-ns-shadow-modal);
  background: var(--ag-ns-bg-modal);
  color: var(--ag-ns-text-primary);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.48;
  text-align: start;
  overflow-wrap: anywhere;
  color-scheme: inherit;
  container: draft / inline-size;
}
.ag-draft-panel:not([open]) { display: none; }
.ag-draft-panel[open] { display: flex; flex-direction: column; }
.ag-draft-panel::backdrop { background: rgba(0, 0, 0, .45); }
.ag-draft-panel header, .ag-draft-panel footer, .ag-draft-row {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 4px;
}
.ag-draft-panel header, .ag-draft-panel footer {
  flex: none;
  flex-wrap: wrap;
  gap: 10px;
  padding: 16px 22px;
}
.ag-draft-panel h2 { font: inherit; font-size: 17px; font-weight: 500; margin: 0; }
.ag-draft-panel header { justify-content: space-between; padding-block-end: 6px; }
.ag-draft-panel footer { justify-content: flex-end; border-top: 1px solid var(--ag-ns-border-divider); }
.ag-draft-panel .ag-ns-btn { min-height: 32px; border-radius: 9px; height: auto; white-space: normal; }
#ag-ns-draft-save { min-width: 74px; }
.ag-draft-scroll { padding: 0 22px 8px; overflow: auto; overscroll-behavior: contain; }
.ag-draft-row { min-height: 47px; padding-block: 4px; box-sizing: border-box; }
.ag-draft-label { gap: 10px; font-size: 13.5px; font-weight: 450; }
.ag-draft-panel svg, #ag-ns-draft-manage svg { flex-shrink: 0; }
.ag-draft-label svg { color: var(--ag-ns-text-muted); }
.ag-draft-link {
  cursor: pointer;
  min-height: 32px;
  border: none;
  background: transparent;
  border-radius: 8px;
  padding: 3px 7px;
  color: var(--ag-ns-text-secondary);
  font: inherit;
  font-size: 13px;
}
.ag-draft-link:hover { background: var(--ag-ns-bg-btn-hover); }
#ag-ns-draft-recommended { margin-inline-end: -7px; }
#ag-ns-btn-clear-composer-drafts { margin-inline: -7px auto; color: var(--ag-ns-modal-risk-fg); }
#ag-ns-draft-erase-yes { background: #b82323; color: white; border-color: transparent; }
.ag-draft-confirm { width: min(392px, calc(100vw - 24px)); }
.ag-draft-confirm p { margin: 0; padding: 22px; overflow: auto; }
.ag-draft-panel :focus-visible { outline: 2px solid var(--ag-ns-accent); outline-offset: 2px; }
.ag-draft-panel :disabled { cursor: default; opacity: .55; }
.ag-draft-limits { border-block: 1px solid var(--ag-ns-border-divider); padding-block: 9px; margin-block: 8px; }
.ag-draft-step, .ag-draft-times {
  display: flex;
  align-items: stretch;
  box-sizing: border-box;
  background: color-mix(in srgb, var(--ag-ns-text-primary) 6%, transparent);
  border: 1px solid color-mix(in srgb, var(--ag-ns-text-primary) 10%, transparent);
  border-radius: 10px;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.ag-draft-row > :is(.ag-draft-times, .ag-draft-step, .ag-ns-switch, .ag-ns-btn) { margin-inline-start: auto; }
.ag-draft-step { width: 136px; min-height: 32px; align-items: center; }
.ag-draft-step button {
  width: 34px; height: 30px; flex: none; border: 0; border-radius: 8px;
  font: inherit; font-size: 17px; color: var(--ag-ns-text-secondary); cursor: pointer; background: none; padding: 0;
}
.ag-draft-step button:enabled:hover, .ag-draft-times label:hover span { background: var(--ag-ns-bg-btn-hover); }
.ag-draft-step input {
  all: unset; appearance: textfield; -moz-appearance: textfield; display: block; min-width: 0; width: 100%;
  line-height: 1.5; font-weight: 500; color: inherit; text-align: center; cursor: text;
}
.ag-draft-step input::-webkit-inner-spin-button, .ag-draft-step input::-webkit-outer-spin-button { appearance: none; margin: 0; }
.ag-draft-step:focus-within { outline: 2px solid var(--ag-ns-accent); outline-offset: 1px; }
.ag-draft-step input:focus-visible { outline: none; }
.ag-draft-step input[aria-invalid="true"] { box-shadow: inset 0 -2px var(--ag-ns-modal-risk-fg); }
.ag-draft-interval-row { flex-wrap: wrap; gap: 8px; }
.ag-draft-times { max-width: 100%; min-width: 0; padding: 3px; gap: 2px; flex-wrap: wrap; }
.ag-draft-times label { flex: 1 1 auto; position: relative; }
.ag-draft-times span {
  display: grid; place-items: center; min-height: 28px; font-size: 12.5px; border-radius: 7px; padding-inline: 10px;
  color: var(--ag-ns-text-secondary); white-space: nowrap;
}
.ag-draft-times input { position: absolute; opacity: 0; margin: 0; inset: 0; width: 100%; height: 100%; cursor: pointer; }
.ag-draft-times input[type="radio"]:focus-visible + span { outline: 2px solid var(--ag-ns-accent); outline-offset: 1px; }
.ag-draft-times input:checked + span {
  color: var(--ag-ns-text-primary);
  font-weight: 500;
  background: var(--ag-ns-bg-modal);
  box-shadow: 0 1px 3px rgba(0,0,0,.12), inset 0 0 0 1px color-mix(in srgb,var(--ag-ns-text-primary) 22%,transparent);
}
.ag-draft-location { flex-wrap: wrap; gap: 6px; }
.ag-draft-location-actions { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; margin-inline-start: auto; }
.ag-draft-path-box {
  width: 100%;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  line-height: 1.45;
  color: var(--ag-ns-text-secondary);
  background: var(--ag-ns-bg-inset, rgba(128,128,128,0.08));
  border: 1px solid var(--ag-ns-border);
  border-radius: 6px;
  padding: 5px 8px;
  overflow-wrap: anywhere;
  user-select: text;
}
.ag-draft-path-box:empty { display: none; }
#ag-ns-draft-warning:not([hidden]) { color: var(--ag-ns-modal-risk-fg); margin-block: 4px 10px; }
#ag-ns-draft-feedback:empty, #ag-ns-draft-folder-status:empty { display: none; }
#ag-ns-draft-folder-status, #ag-ns-draft-feedback { padding: 0 0 6px; }
@container draft (max-width: 412px) {
  .ag-draft-panel header, .ag-draft-panel footer, .ag-draft-scroll { padding-inline: 15px; }
  .ag-draft-times { width: 100%; }
  .ag-draft-times span { padding-inline: 4px; }
  .ag-draft-step { width: 112px; }
  .ag-draft-step button { width: 28px; }
  .ag-draft-label { font-size: 13px; gap: 6px; }
}
@media (max-height: 360px) {
  .ag-draft-panel[open] { display: block; overflow: auto; }
  .ag-draft-scroll { overflow: visible; }
}

#ag-ns-btn-move-composer-drafts[aria-busy="true"]::before {
  content: "";
  display: inline-block;
  width: 10px;
  height: 10px;
  border: 2px solid currentColor;
  border-inline-end-color: transparent;
  border-radius: 50%;
  margin-inline-end: 5px;
  animation: ag-ns-spin 800ms linear infinite;
}
@media (prefers-reduced-motion: reduce) {
  #ag-ns-btn-move-composer-drafts[aria-busy="true"]::before { animation: none; }
}
.ag-ns-row-desc.is-error { color: var(--ag-ns-danger); }
.ag-ns-row-desc.is-ok { color: var(--ag-ns-ok); }

.ag-ns-control {
  flex: 0 1 auto;
  max-width: 100%;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-wrap: wrap;
}

.ag-ns-control-nowrap {
  flex-wrap: nowrap;
}

.ag-ns-control-pair {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ag-ns-icon {
  width: 14px;
  height: 14px;
  flex: 0 0 auto;
  display: block;
}

.ag-ns-chevron {
  width: 13px;
  height: 13px;
  flex: 0 0 auto;
  display: block;
  transition: transform 140ms ease;
}

.ag-ns-btn[aria-expanded="true"] .ag-ns-chevron {
  transform: rotate(180deg);
}

/* 液态玻璃药丸分段选择器（支持点按丝滑闭式弹簧 + 按住拖拽真光学透镜滑动） */
.ag-ns-seg {
  position: relative;
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  max-width: 100%;
  box-sizing: border-box;
  padding: 3px;
  gap: 2px;
  border-radius: 999px;
  border: none;
  background-color: var(--ag-ns-glass-track-bg);
  background-image: var(--ag-glisse-track-rim, none);
  background-size: 100% 100%;
  background-repeat: no-repeat;
  -webkit-backdrop-filter: var(--ag-ns-glass-track-backdrop);
  backdrop-filter: var(--ag-ns-glass-track-backdrop);
  box-shadow: var(--ag-ns-glass-seg-track-shadow);
  isolation: isolate;
  overflow: visible;
  user-select: none;
  -webkit-user-select: none;
  touch-action: pan-y;
}
.ag-ns-seg[data-glass-multiline="true"] {
  border-radius: 16px;
}
.ag-ns-seg[data-glass-dragging="true"] {
  cursor: grabbing;
}
.ag-ns-seg[data-glass-dragging="true"] .ag-ns-seg-btn {
  cursor: grabbing;
}

.ag-ns-seg-indicator {
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  box-sizing: border-box;
  border-radius: 999px;
  background-color: var(--ag-ns-glass-pill-bg);
  -webkit-backdrop-filter: var(--ag-ns-glass-pill-backdrop);
  backdrop-filter: var(--ag-ns-glass-pill-backdrop);
  box-shadow: var(--ag-ns-glass-pill-shadow);
  pointer-events: none;
  z-index: 1;
  opacity: 0;
  overflow: hidden;
  transform-origin: 0 0;
  will-change: transform, opacity;
}
.ag-ns-seg-indicator.is-ready {
  opacity: 1;
}

.ag-ns-theme-orb { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; margin-right: 8px; padding: 0; border-radius: 999px; border: 1px solid var(--ag-ns-line, rgba(127,127,127,.35)); background: transparent; color: inherit; cursor: pointer; overflow: visible; }
.ag-ns-theme-orb:focus-visible { outline: 2px solid var(--ag-ns-accent, #7849d1); outline-offset: 2px; }
.ag-ns-theme-orb svg { position: absolute; transition: transform 320ms cubic-bezier(.22,1,.36,1), opacity 220ms ease; }
.ag-ns-theme-orb svg,
.ag-ns-theme-orb .ag-ns-theme-particles,
.ag-ns-theme-orb .ag-ns-theme-particles i { pointer-events: none; }
.ag-ns-theme-orb[data-theme-state="light"] .ag-ns-theme-orb-moon { opacity: 0; transform: rotate(-70deg) scale(.4); }
.ag-ns-theme-orb[data-theme-state="dark"] .ag-ns-theme-orb-sun { opacity: 0; transform: rotate(70deg) scale(.4); }
.ag-ns-theme-particles { position: absolute; inset: 0; pointer-events: none; }
.ag-ns-theme-particles i { position: absolute; left: 50%; top: 50%; width: 3px; height: 3px; margin: -1.5px 0 0 -1.5px; border-radius: 50%; background: currentColor; opacity: 0; animation: agNsThemeParticle 520ms cubic-bezier(.22,1,.36,1) forwards; }
@keyframes agNsThemeParticle { 0% { opacity: .95; transform: translate(0,0) scale(1); } 100% { opacity: 0; transform: translate(var(--dx), var(--dy)) scale(.2); } }
@media (prefers-reduced-motion: reduce) { .ag-ns-theme-orb svg { transition: none; } .ag-ns-theme-particles i { animation: none; display: none; } }
.ag-ns-seg-btn {
  position: relative;
  z-index: 2;
  border: none;
  background: transparent;
  color: var(--ag-ns-glass-tab-text);
  font-family: inherit;
  font-size: 12px;
  font-weight: var(--ag-host-font-weight, 350);
  line-height: 1;
  padding: 6px 11px;
  border-radius: 999px;
  cursor: pointer;
  white-space: nowrap;
  user-select: none;
  -webkit-user-select: none;
  touch-action: pan-y;
  transition: color 160ms cubic-bezier(0.23, 1, 0.32, 1), opacity 160ms ease;
}

.ag-ns-seg-btn:hover { color: var(--ag-ns-glass-tab-text-hover); }
.ag-ns-seg-btn:active:not(:disabled) { transform: scale(0.98); }

.ag-ns-seg-btn.is-active,
.ag-ns-seg-btn[data-glisse-hover="true"] {
  background: var(--ag-ns-glass-pill-bg);
  color: var(--ag-ns-glass-tab-text-active);
  font-weight: var(--ag-host-font-weight, 350);
  box-shadow: var(--ag-ns-glass-pill-shadow);
}

.ag-ns-seg.has-slider .ag-ns-seg-btn.is-active,
.ag-ns-seg.has-slider .ag-ns-seg-btn[data-glisse-hover="true"] {
  background: transparent;
  box-shadow: none;
}

/* 统一布尔开关控件：轨道 40x22、滑块 18px、热区至少 40x24、零右侧暗边/缺口、宿主 Accent 与完整交互态 */
.ag-ns-switch-wrap {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 40px;
  min-height: 24px;
}

/* 稳态下置空即隐藏，杜绝冗余已开启/已关闭文字与布局空位 */
.ag-ns-switch-state {
  font-size: 11.5px;
  color: var(--ag-ns-text-muted);
  white-space: nowrap;
}
.ag-ns-switch-state:empty,
.ag-ns-switch-state[hidden] {
  display: none !important;
}
.ag-ns-switch-state[data-tone="busy"] { color: var(--ag-ns-accent); }
.ag-ns-switch-state[data-tone="error"] { color: var(--ag-ns-danger); }
.ag-ns-switch-state[data-tone="warn"] { color: var(--ag-ns-warn); }

.ag-ns-switch {
  position: relative;
  display: inline-block;
  width: 40px;
  height: 22px;
  border-radius: 999px;
  border: 0;
  box-shadow: inset 0 0 0 1px var(--ag-ns-switch-off-border);
  background: var(--ag-ns-switch-off);
  padding: 0;
  margin: 0;
  cursor: pointer;
  flex: 0 0 auto;
  vertical-align: middle;
  transition: background-color 180ms cubic-bezier(0.2, 0.8, 0.2, 1), box-shadow 180ms cubic-bezier(0.2, 0.8, 0.2, 1);
}

/* 扩展交互热区至 44x28（>= 40x24），保持视觉轨道 40x22 利落精致 */
.ag-ns-switch::before {
  content: "";
  position: absolute;
  inset: -3px -2px;
  border-radius: 999px;
}

.ag-ns-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.26);
  transform: translate3d(0, 0, 0);
  transition: transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1), width 140ms cubic-bezier(0.2, 0.8, 0.2, 1);
  will-change: transform;
}

.ag-ns-switch.is-on,
.ag-ns-switch[aria-checked="true"] {
  background: var(--ag-ns-switch-on, #2f6feb);
  box-shadow: inset 0 0 0 1px var(--ag-ns-switch-on-border, transparent);
}

.ag-ns-switch.is-on::after,
.ag-ns-switch[aria-checked="true"]::after {
  transform: translate3d(18px, 0, 0);
  background: #ffffff;
}

.ag-ns-switch:active:not(:disabled):not([aria-disabled="true"])::after {
  width: 21px;
}

.ag-ns-switch.is-on:active:not(:disabled):not([aria-disabled="true"])::after,
.ag-ns-switch[aria-checked="true"]:active:not(:disabled):not([aria-disabled="true"])::after {
  width: 21px;
  transform: translate3d(15px, 0, 0);
}

.ag-ns-switch:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  filter: none;
}

.ag-ns-switch[aria-busy="true"] {
  opacity: 0.62;
  cursor: wait;
}

/* 中性胶囊按钮（仅明确提交使用动态 Accent） */
.ag-ns-btn {
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-btn);
  color: var(--ag-ns-text-primary);
  font-family: inherit;
  font-size: 12px;
  line-height: 1;
  outline: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  font-weight: var(--ag-host-font-weight, 350);
  transition: background-color 130ms ease, border-color 130ms ease, filter 130ms ease;
}

.ag-ns-btn[hidden] { display: none !important; }
.ag-ac-eye-open[hidden],
.ag-ac-eye-closed[hidden] { display: none !important; }
.ag-ns-btn:hover { background: var(--ag-ns-bg-btn-hover); }

.ag-ns-btn.is-primary {
  background: color-mix(in srgb, var(--ag-ns-accent) 88%, #0f172a);
  border-color: var(--ag-ns-accent-border);
  color: #ffffff;
}
.ag-ns-btn.is-primary:hover { filter: brightness(0.96); }
.ag-ns-btn:active:not(:disabled) { transform: scale(0.97); }
.ag-ns-probe-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin: 10px 0;
}
.ag-ns-probe-controls .ag-ns-btn { max-width: 100%; white-space: normal; height: auto; min-height: 29px; font-weight: 400; }
.ag-ns-probe-controls [aria-pressed="true"]::before { content: '✓'; margin-inline-end: 4px; }
#ag-ns-quota-probe { font-variant-numeric: tabular-nums; }
#ag-ns-quota-probe .ag-ns-row-text { width: 100%; min-width: 0; }
#ag-ns-probe-audit summary { cursor: pointer; font-size: 12.5px; font-weight: 400; color: var(--ag-ns-text-sub); user-select: none; }
#ag-ns-probe-result, #ag-ns-probe-history { white-space: pre-line; overflow-wrap: anywhere; line-height: 1.6; font-weight: 400; font-variant-numeric: tabular-nums; }
#ag-ns-probe-history { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--ag-ns-border-divider); }

.ag-ns-btn.is-toggle-on {
  border-color: var(--ag-ns-accent-border);
  background: color-mix(in srgb, var(--ag-ns-accent) 14%, var(--ag-ns-bg-btn));
  color: var(--ag-ns-accent-text);
}

.ag-ns-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}
.ag-ns-btn.is-applied,
.ag-ns-btn.is-applied:disabled {
  opacity: 1;
  cursor: default;
  border-color: color-mix(in srgb, #10b981 42%, var(--ag-ns-border-control));
  background: color-mix(in srgb, #10b981 14%, var(--ag-ns-bg-btn));
  color: #10b981;
  font-weight: 400;
}
.ag-ns-px-control {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.ag-ns-px-preview {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  min-height: 36px;
  border-radius: 10px;
  background: var(--ag-ns-bg-seg, rgba(128,128,128,0.12));
  border: 1px solid var(--ag-ns-border-subtle, rgba(128,128,128,0.2));
}
.ag-ns-px-preview-slot {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 1px;
  min-width: 44px;
  padding: 2px 4px;
}
.ag-ns-px-preview-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ag-ns-text-secondary);
  line-height: 1;
}
.ag-ns-px-preview-val {
  display: inline-block;
  font-size: var(--ag-ns-cap-preview-px, 10px);
  line-height: 1;
  font-weight: 450;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--ag-ns-text-primary);
  transform: none;
}
.ag-ns-px-stepper {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 4px;
  border-radius: 8px;
  background: var(--ag-ns-bg-seg, rgba(128,128,128,0.12));
  border: 1px solid var(--ag-ns-border-subtle, rgba(128,128,128,0.2));
}
.ag-ns-px-step-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--ag-ns-text-primary);
  font-size: 14px;
  font-weight: 450;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.ag-ns-px-step-btn:hover:not(:disabled) { background: var(--ag-ns-bg-btn-hover, rgba(128,128,128,0.18)); }
.ag-ns-px-step-btn:disabled { opacity: 0.38; cursor: not-allowed; }
.ag-ns-px-input {
  width: 40px;
  height: 24px;
  border: none;
  background: transparent;
  color: var(--ag-ns-text-primary);
  font-size: 12.5px;
  font-weight: 450;
  font-variant-numeric: tabular-nums;
  text-align: center;
  outline: none;
}
.ag-ns-px-input:focus,
.ag-ns-px-input:focus-visible {
  outline: none;
  box-shadow: none;
}
.ag-ns-px-input::-webkit-inner-spin-button,
.ag-ns-px-input::-webkit-outer-spin-button { -webkit-appearance: none; margin: 0; }
.ag-ns-px-unit {
  font-size: 11.5px;
  color: var(--ag-ns-text-secondary);
  margin-right: 2px;
}

.ag-ns-btn-danger:hover {
  color: var(--ag-ns-danger);
  border-color: var(--ag-ns-danger);
}

.ag-ns-select,
.ag-ns-input {
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-input);
  color: var(--ag-ns-text-primary);
  font-family: inherit;
  font-size: 12.5px;
  line-height: 1;
  outline: none;
}

.ag-ns-select {
  cursor: pointer;
  padding-right: 22px;
}
.ag-ns-select.is-enhanced { display: none !important; }

.ag-ns-dd-wrap {
  position: relative;
  display: inline-block;
  min-width: 148px;
  max-width: 100%;
  box-sizing: border-box;
}
.ag-ns-dd-wrap[data-dd-key="autoSwitchTarget"] { min-width: 210px; }
.ag-ns-dd-wrap[data-dd-key="autoSwitchMetric"] { min-width: 168px; }
.ag-ns-dd-wrap[data-dd-key="panelLanguage"] { min-width: 224px; }
.ag-ns-dd-wrap[data-dd-key="panelLanguage"] .ag-ns-lang-trigger-inner {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
}
.ag-ns-dd-wrap[data-dd-key="panelLanguage"] .ag-ns-lang-native {
  font-size: 12.5px;
  font-weight: 450;
  color: var(--ag-ns-text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ag-ns-dd-wrap[data-dd-key="panelLanguage"] .ag-ns-lang-en {
  font-size: 11px;
  color: var(--ag-ns-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ag-ns-dd-wrap.is-open { z-index: 200; }

.ag-ns-page[dir="rtl"] {
  direction: rtl;
  text-align: right;
}
.ag-ns-page[dir="rtl"] .ag-ns-hub-chevron {
  transform: scaleX(-1);
}
.ag-ns-page[dir="rtl"] .ag-ns-dd-label {
  text-align: right;
}
.ag-ns-page[dir="rtl"] .ag-ns-dd-menu {
  left: auto;
  right: 0;
}
.ag-ns-page[dir="rtl"] .ag-ns-row-desc code,
.ag-ns-page[dir="rtl"] .ag-ns-input {
  direction: ltr;
  unicode-bidi: isolate;
}
.ag-ns-row-text {
  min-width: 0;
  overflow-wrap: break-word;
}
.ag-ns-row-title,
.ag-ns-row-desc,
.ag-ns-hub-item-title,
.ag-ns-hub-item-desc,
.ag-ns-seg-btn,
.ag-ns-btn {
  overflow-wrap: break-word;
}
.ag-ns-control {
  flex-wrap: wrap;
}

.ag-ns-dd-trigger {
  width: 100%;
  min-height: 30px;
  padding: 5px 10px 5px 12px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-btn);
  color: var(--ag-ns-text-primary);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 400;
  line-height: 1.3;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  user-select: none;
  outline: none;
  transition: background-color 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
}

.ag-ns-dd-trigger:hover { background: var(--ag-ns-bg-btn-hover); }

.ag-ns-dd-trigger:focus-visible,
.ag-ns-dd-wrap.is-open .ag-ns-dd-trigger {
  border-color: var(--ag-ns-accent);
  box-shadow: 0 0 0 2px var(--ag-ns-accent-ring);
  background: var(--ag-ns-bg-btn);
}

.ag-ns-dd-label {
  flex: 1 1 auto;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  text-align: left;
  color: var(--ag-ns-text-primary);
}

.ag-ns-dd-arrow {
  width: 12px;
  height: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  color: var(--ag-ns-text-muted);
  transition: transform 160ms ease, color 140ms ease;
}
.ag-ns-dd-wrap.is-open .ag-ns-dd-arrow {
  transform: rotate(180deg);
  color: var(--ag-ns-text-primary);
}

.ag-ns-dd-menu {
  display: none;
  position: absolute;
  top: calc(100% + 5px);
  left: 0;
  min-width: 100%;
  max-width: min(320px, calc(100vw - 48px));
  max-height: 260px;
  overflow-y: auto;
  overflow-x: hidden;
  background: var(--ag-ns-dd-menu-bg);
  border: 1px solid var(--ag-ns-dd-menu-border);
  border-radius: 10px;
  box-shadow: var(--ag-ns-dd-menu-shadow);
  padding: 4px;
  z-index: 210;
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
  transform-origin: top center;
  pointer-events: none;
  transition: opacity 140ms ease, transform 140ms ease;
}
.ag-ns-dd-wrap.align-right .ag-ns-dd-menu { left: auto; right: 0; }
.ag-ns-dd-wrap.open-up .ag-ns-dd-menu { top: auto; bottom: calc(100% + 5px); transform-origin: bottom center; transform: translateY(4px) scale(0.98); }
.ag-ns-dd-wrap.is-open .ag-ns-dd-menu { display: block; opacity: 1; transform: none; pointer-events: auto; }
.ag-ns-dd-wrap.is-external-popover .ag-ns-dd-menu { display: none !important; opacity: 0 !important; pointer-events: none !important; }
.ag-ns-dd-menu::-webkit-scrollbar { width: 5px; }
.ag-ns-dd-menu::-webkit-scrollbar-thumb { background: rgba(128, 128, 128, 0.32); border-radius: 999px; }

.ag-ns-dd-search-wrap {
  position: sticky;
  top: -4px;
  margin: -4px -4px 4px -4px;
  padding: 6px;
  background: var(--ag-ns-dd-menu-bg);
  border-bottom: 1px solid var(--ag-ns-border-divider);
  z-index: 2;
}
.ag-ns-dd-search-input {
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border-radius: 6px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-input);
  color: var(--ag-ns-text-primary);
  font-family: inherit;
  font-size: 12px;
  outline: none;
}
.ag-ns-dd-search-input:focus,
.ag-ns-dd-search-input:focus-visible {
  outline: none;
  box-shadow: none;
  border-color: var(--ag-ns-border-control);
}

.ag-ns-dd-group {
  padding: 6px 9px 3px;
  margin-top: 3px;
  border-top: 1px solid var(--ag-ns-border-divider);
  font-size: 11px;
  font-weight: 450;
  color: var(--ag-ns-text-muted);
  user-select: none;
}
.ag-ns-dd-group:first-child { margin-top: 0; border-top: none; }

.ag-ns-dd-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 6px;
  font-size: 12.5px;
  line-height: 1.35;
  color: var(--ag-ns-text-secondary);
  cursor: pointer;
  user-select: none;
  transition: background-color 110ms ease, color 110ms ease;
}
.ag-ns-dd-item:hover,
.ag-ns-dd-item.is-focus {
  background: var(--ag-ns-dd-item-hover);
  color: var(--ag-ns-text-primary);
}
.ag-ns-dd-item.is-selected {
  background: var(--ag-ns-accent-selected-bg);
  color: var(--ag-ns-accent);
  font-weight: 400;
}
.ag-ns-dd-item-text {
  flex: 1 1 auto;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ag-ns-dd-check {
  flex: 0 0 auto;
  width: 13px;
  height: 13px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ag-ns-accent);
  opacity: 0;
}
.ag-ns-dd-item.is-selected .ag-ns-dd-check { opacity: 1; }
.ag-ns-dd-empty { padding: 10px 8px; text-align: center; font-size: 12px; color: var(--ag-ns-text-muted); }

.ag-ns-input { width: 210px; }
.ag-ns-input-wide { width: 100%; max-width: 420px; flex: 1 1 220px; }
.ag-ns-input-sm { width: 82px; }
.ag-ns-input::placeholder { color: var(--ag-ns-text-muted); }

.ag-ns-input:focus,
.ag-ns-input:focus-visible {
  outline: none;
  box-shadow: none;
  border-color: var(--ag-ns-border-control);
}

.ag-ns-select:focus,
.ag-ns-btn:focus-visible,
.ag-ns-switch:focus-visible,
.ag-ns-seg-btn:focus-visible,
.ag-ns-color-swatch-btn:focus-visible {
  outline: 2px solid var(--ag-ns-accent);
  outline-offset: 2px;
}

.ag-ns-pill {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 9px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-seg-track);
  color: var(--ag-ns-text-muted);
  font-size: 11px;
  font-weight: 400;
  white-space: nowrap;
}
.ag-ns-pill[hidden] { display: none !important; }
#ag-ns-visual-python { height:auto; min-height:22px; padding:3px 9px; white-space:normal; overflow-wrap:anywhere; }
#ag-ns-row-visual-explain .ag-ns-control { justify-content: flex-start; gap: 12px; flex-wrap: wrap; }
#ag-ns-row-visual-explain .ag-ns-visual-heading .ag-ns-control-pair { justify-content: flex-end; gap: 10px; flex-wrap: nowrap; flex: 0 0 auto; }
#ag-ns-row-visual-explain .ag-ns-rule-link { align-self: center; }
.ag-ns-visual-heading, .ag-ns-visual-title { display: flex; align-items: center; gap: 4px; }
.ag-ns-visual-heading { gap: 14px; width: 100%; justify-content: space-between; }
.ag-ns-visual-heading.ag-ns-shortcut-row { border-top: none; padding: 4px 6px; margin: -4px -6px; border-radius: 8px; width: calc(100% + 12px); box-sizing: border-box; }
.ag-ns-visual-heading .ag-ns-row-text { flex: 1 1 auto; min-width: 0; }
#ag-ns-row-visual-explain[data-visual-enabled="true"] .ag-ns-visual-env-box { border-color: color-mix(in srgb, var(--ag-ns-ok, #10b981) 28%, var(--ag-ns-border)); }
#ag-ns-row-visual-explain[data-visual-enabled="false"] .ag-ns-visual-env-box { opacity: 0.88; }
#ag-ns-visual-detail .ag-ns-row-desc { font-size: inherit; line-height: inherit; color: inherit; }
#ag-ns-visual-detail > :not(:first-child) { margin-block-start: 9px; }
#ag-ns-visual-summary { overflow-wrap: anywhere; }
#ag-ns-visual-sync { align-self:flex-start; max-width:100%; height:auto; min-height:30px; padding:6px 12px; line-height:1.35; white-space:normal; overflow-wrap:anywhere; }
.ag-ns-btn.ag-ns-rule-link { align-self:flex-start; max-width:100%; height:auto; white-space:normal; overflow-wrap:anywhere; }
.ag-ns-btn.ag-ns-rule-link { margin:0; padding:0; border:none; background:none; color:color-mix(in srgb,var(--ag-ns-text-primary) 72%,var(--ag-ns-accent-text)); font-size:inherit; text-decoration:underline; text-underline-offset:3px; }
#ag-ns-row-visual-explain .ag-ns-seg-btn { height:auto; white-space:normal; overflow-wrap:anywhere; }
.ag-ns-visual-env-box {
  display:flex; flex-direction:column; gap:8px; width:100%; padding:10px 12px; border-radius:10px;
  border:1px solid var(--ag-ns-border); background:var(--ag-ns-surface-subtle, rgba(128,128,128,0.06));
}
.ag-ns-visual-env-box[hidden] { display:none !important; }
.ag-ns-visual-env-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
.ag-ns-visual-env-label { font-size:12px; font-weight:500; color:var(--ag-ns-text-primary); }
.ag-ns-visual-env-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; width:100%; }
.ag-ns-visual-env-row .ag-ns-select { flex:1 1 220px; min-width:160px; max-width:100%; }
.ag-ns-visual-deps { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.ag-ns-visual-dep-pill { font-size:11px; padding:2px 8px; border-radius:999px; border:1px solid var(--ag-ns-border); font-variant-numeric:tabular-nums; }
.ag-ns-visual-dep-pill.is-ok { color:var(--ag-ns-ok); border-color:rgba(16,185,129,0.38); background:rgba(16,185,129,0.12); }
.ag-ns-visual-dep-pill.is-miss { color:var(--ag-ns-warn); border-color:rgba(245,158,11,0.4); background:rgba(245,158,11,0.12); }
.ag-ns-pill.is-accent,
.ag-ns-pill[data-stage="active"],
.ag-ns-pill[data-stage="latest"] {
  color: var(--ag-ns-ok);
  border-color: rgba(16, 185, 129, 0.35);
  background: rgba(16, 185, 129, 0.12);
}
.ag-ns-pill[data-stage="downloaded"] {
  color: #38bdf8;
  border-color: rgba(56, 189, 248, 0.35);
  background: rgba(56, 189, 248, 0.14);
}
.ag-ns-pill.is-warn,
.ag-ns-pill[data-stage="pending_restart"],
.ag-ns-pill[data-stage="available"] {
  color: var(--ag-ns-warn);
  border-color: rgba(245, 158, 11, 0.38);
  background: rgba(245, 158, 11, 0.14);
}
.ag-ns-pill.is-danger,
.ag-ns-pill[data-stage="error"] {
  color: var(--ag-ns-danger);
  border-color: rgba(239, 68, 68, 0.38);
  background: rgba(239, 68, 68, 0.14);
}
.ag-ns-pill.is-info {
  color: var(--ag-ns-accent);
  border-color: color-mix(in srgb, var(--ag-ns-accent) 40%, transparent);
  background: color-mix(in srgb, var(--ag-ns-accent) 14%, transparent);
}

.ag-cp-bar-track {
  position: relative;
  width: 100%;
  height: 8px;
  border-radius: 999px;
  overflow: hidden;
  background: var(--ag-ns-bg-seg-track);
  border: 1px solid var(--ag-ns-border-control);
}
.ag-cp-bar-fill {
  height: 100%;
  width: 0%;
  border-radius: 999px;
  background: var(--ag-ns-accent);
  transition: width 220ms cubic-bezier(0.23, 1, 0.32, 1);
}
.ag-cp-bar-track[data-indeterminate="true"] .ag-cp-bar-fill {
  width: 38% !important;
  animation: ag-cp-indeterminate 1.4s ease-in-out infinite;
}
@keyframes ag-cp-indeterminate {
  0% { transform: translateX(-110%); }
  100% { transform: translateX(300%); }
}
.ag-cp-events { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--ag-ns-text-secondary); }
.ag-cp-event-row {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--ag-ns-bg-inset);
}

.ag-ns-inline-feedback { font-size: 12px; line-height: 1.4; color: var(--ag-ns-text-muted); }
.ag-ns-inline-feedback[data-tone="busy"] { color: var(--ag-ns-accent); }
.ag-ns-inline-feedback[data-tone="ok"] { color: var(--ag-ns-ok); }
.ag-ns-inline-feedback[data-tone="warn"] { color: var(--ag-ns-warn); }
.ag-ns-inline-feedback[data-tone="error"] { color: var(--ag-ns-danger); }

.ag-ns-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.ag-ns-kv {
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--ag-ns-bg-inset);
  border: 1px solid var(--ag-ns-border-divider);
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.ag-ns-k { font-size: 11px; color: var(--ag-ns-text-muted); }
.ag-ns-v { font-size: 12px; font-weight: 450; color: var(--ag-ns-text-primary); word-break: break-word; }

.ag-ns-cand-list { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 6px; }
.ag-ns-cand-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 11px 5px 7px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-inset);
  font-size: 12px;
  font-weight: 400;
  color: var(--ag-ns-text-primary);
  cursor: pointer;
  user-select: none;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.ag-ns-cand-chip:hover { border-color: var(--ag-ns-cand-checked-border); }
.ag-ns-cand-chip.is-checked {
  background: var(--ag-ns-cand-checked-bg);
  border-color: var(--ag-ns-cand-checked-border);
}
.ag-ns-cand-chip input[type="checkbox"] {
  appearance: none;
  -webkit-appearance: none;
  position: relative;
  width: 28px;
  height: 16px;
  min-width: 28px;
  min-height: 16px;
  margin: 0;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-switch-off-border);
  background: var(--ag-ns-switch-off);
  flex: 0 0 auto;
  cursor: pointer;
  transition: background-color 160ms ease, border-color 160ms ease;
}
.ag-ns-cand-chip input[type="checkbox"]::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--ag-ns-switch-knob);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28);
  transform: translateX(0);
  transition: transform 160ms cubic-bezier(0.22, 1.2, 0.36, 1);
}
.ag-ns-cand-chip input[type="checkbox"]:checked {
  background: var(--ag-ns-accent);
  border-color: var(--ag-ns-accent-border);
}
.ag-ns-cand-chip input[type="checkbox"]:checked::after {
  transform: translateX(12px);
  background: var(--ag-ns-accent-knob);
}
.ag-ns-cand-chip input[type="checkbox"]:focus-visible {
  outline: 2px solid var(--ag-ns-accent-border);
  outline-offset: 2px;
}

/* 原生设置页 / 账号页通用零裸复选框与单选框兜底基线 */
:where(input[type="checkbox"]:not(.ag-ac-autoswitch-toggle)),
:where(input[type="radio"]:not([name="ag-ns-draft-time"])) {
  appearance: none;
  -webkit-appearance: none;
  width: 15px;
  height: 15px;
  min-width: 15px;
  min-height: 15px;
  margin: 0;
  padding: 0;
  border: 1px solid var(--ag-ns-border-control, rgba(255, 255, 255, 0.24));
  background-color: var(--ag-ns-bg-input, rgba(255, 255, 255, 0.03));
  display: inline-grid;
  place-content: center;
  flex-shrink: 0;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  box-sizing: border-box;
  vertical-align: middle;
  transition: background-color 140ms ease, border-color 140ms ease;
}
:where(input[type="checkbox"]:not(.ag-ac-autoswitch-toggle)) {
  border-radius: 4px;
}
:where(input[type="radio"]:not([name="ag-ns-draft-time"])) {
  border-radius: 50%;
}
:where(input[type="checkbox"]:not(.ag-ac-autoswitch-toggle)):checked {
  background-color: var(--ag-ns-accent, #3274f6);
  border-color: var(--ag-ns-accent-border, var(--ag-ns-accent, #3274f6));
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 12' fill='none' stroke='%23ffffff' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M2.5 6.2 5 8.7 9.6 3.5'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: center;
  background-size: 10.5px 10.5px;
}
:where(input[type="radio"]:not([name="ag-ns-draft-time"]))::after {
  content: "";
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--ag-ns-accent, #3274f6);
  transform: scale(0);
  transition: transform 140ms ease;
}
:where(input[type="radio"]:not([name="ag-ns-draft-time"])):checked {
  border-color: var(--ag-ns-accent-border, var(--ag-ns-accent, #3274f6));
}
:where(input[type="radio"]:not([name="ag-ns-draft-time"])):checked::after {
  transform: scale(1);
}
.ag-ns-cand-active-tag {
  font-size: 10px;
  font-weight: 450;
  padding: 1px 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ag-ns-accent) 18%, transparent);
  color: var(--ag-ns-accent-text);
}

.ag-ns-collapse-body {
  padding: 12px 16px 14px;
  border-top: 1px solid var(--ag-ns-border-divider);
  background: var(--ag-ns-bg-card-subtle);
}
.ag-ns-collapse-body[hidden] { display: none !important; }

.ag-ns-color-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.ag-ns-color-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  border: 1px solid var(--ag-ns-border-divider);
  background: var(--ag-ns-bg-inset);
  cursor: pointer;
}
.ag-ns-color-item[hidden] { display: none !important; }
.ag-ns-color-item:hover { border-color: var(--ag-ns-border-control); }
.ag-ns-color-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.ag-ns-color-name { font-size: 12px; font-weight: 400; color: var(--ag-ns-text-primary); }
.ag-ns-color-hex { font-size: 11px; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: var(--ag-ns-text-muted); }
.ag-ns-color-input { display: none !important; }
.ag-ns-color-swatch-btn {
  width: 24px;
  height: 24px;
  padding: 0;
  border-radius: 6px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--swatch-color, #181818);
  cursor: pointer;
  flex: 0 0 24px;
}
.ag-ns-color-actions { margin-top: 10px; display: flex; justify-content: flex-end; }

.ag-ns-note-box {
  padding: 8px 11px;
  border-radius: 8px;
  background: var(--ag-ns-bg-inset);
  border: 1px solid var(--ag-ns-border-divider);
  font-size: 11.5px;
  line-height: 1.5;
  color: var(--ag-ns-text-secondary);
  white-space: pre-wrap;
  word-break: break-word;
}
.ag-ns-note-box[hidden] { display: none; }
.ag-ns-note-box.is-error { border-color: rgba(239, 68, 68, 0.35); color: var(--ag-ns-danger); }
.ag-ns-note-box.is-ok { border-color: rgba(16, 185, 129, 0.35); color: var(--ag-ns-ok); }

.ag-ns-toast {
  position: sticky;
  bottom: 16px;
  margin: 14px auto 0;
  width: fit-content;
  max-width: 90%;
  padding: 8px 14px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-dd-menu-bg);
  color: var(--ag-ns-text-primary);
  font-size: 12px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.36);
  z-index: 5;
  pointer-events: none;
  opacity: 1;
  transform: translate3d(0, 0, 0);
  transition: opacity 180ms ease, transform 180ms ease;
}
.ag-ns-toast.is-leaving { opacity: 0; transform: translate3d(0, 4px, 0); }
.ag-ns-toast[hidden] { display: none; }

/* =========================================================
 * 同级独立「账号与额度」页样式（高密度左/中/右三区 + 原生主题融合 + 退零再充能动效）
 * ========================================================= */
.ag-ac-hero-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  padding: 13px 16px;
  border-radius: 12px;
  border: 1px solid var(--ag-ns-border-card);
  background: var(--ag-ns-bg-card);
  margin-bottom: 16px;
}
.ag-ac-hero-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1 1 240px;
}
.ag-ac-avatar-ring {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 0;
  flex-shrink: 0;
  aspect-ratio: 1;
  align-self: center;
}
.ag-ac-avatar-ring.is-xs {
  margin-top: 1px;
}
.ag-ac-avatar-ring.is-paid-ring {
  padding: 2px;
  background: conic-gradient(
    from 0deg,
    #6995ff 0deg,
    #a4a6ff 16deg,
    #a9a8ff 34deg,
    #a9a8ff 48deg,
    #9aa4ff 62deg,
    #5f92ff 76deg,
    #3186ff 90deg,
    #3186ff 344deg,
    #6995ff 360deg
  );
  box-shadow: none;
}
.ag-ac-avatar-ring.is-xs.is-paid-ring {
  padding: 1.75px;
}
.ag-ac-avatar-ring-gap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 999px;
  padding: 0;
}
.ag-ac-avatar-ring.is-paid-ring .ag-ac-avatar-ring-gap {
  padding: 1.5px;
  background: var(--ag-hs-surface, var(--ag-ns-bg-content));
}
.ag-ac-avatar-ring.is-xs.is-paid-ring .ag-ac-avatar-ring-gap {
  padding: 1.25px;
}
.ag-ac-avatar {
  width: 36px;
  height: 36px;
  border-radius: 999px;
  flex: none;
  aspect-ratio: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13.5px;
  font-weight: 500;
  color: #ffffff;
  overflow: hidden;
  user-select: none;
  position: relative;
}
.ag-ac-avatar.is-sm { width: 28px; height: 28px; font-size: 11.5px; }
.ag-ac-avatar.is-xs { width: 22px; height: 22px; font-size: 10.5px; margin-top: 0; }
.ag-ac-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
.ag-ac-hero-card,
.ag-ac-hero-left,
.ag-ac-item,
.ag-ac-item-summary,
.ag-ac-id-cell,
.ag-ac-avatar-ring {
  overflow: visible;
}
#ag-ac-root {
  --ag-ns-accent: #2f6feb;
  --ag-ns-accent-fg: #ffffff;
  --ag-ns-accent-border: #3b82f6;
  --ag-ns-accent-text: #93c5fd;
  --ag-ns-accent-soft: #93c5fd;
  --ag-ns-switch-on: #2f6feb;
  --ag-ns-switch-on-border: rgba(96, 165, 250, 0.34);
  --ag-ac-pro-bg: linear-gradient(135deg, #2563eb 0%, #4f46e5 48%, #7c3aed 100%);
  --ag-ac-pro-fg: #ffffff;
  --ag-ac-pro-bd: rgba(196, 181, 253, 0.32);
  --ag-ac-pro-glow: rgba(99, 102, 241, 0.30);
  --ag-ac-pro-inset: inset 0 1px 0 rgba(196, 181, 253, 0.42);
}
:host([data-theme="light"]:not([data-panel-tone="dark"])) #ag-ac-root,
:host([data-panel-tone="light"]) #ag-ac-root,
#ag-ac-root[data-theme="light"],
#ag-ac-root[data-panel-tone="light"] {
  --ag-ns-accent: #1d4ed8;
  --ag-ns-accent-fg: #ffffff;
  --ag-ns-accent-border: #2563eb;
  --ag-ns-accent-text: #1e40af;
  --ag-ns-accent-soft: #1e40af;
  --ag-ns-switch-on: #1d4ed8;
  --ag-ns-switch-on-border: rgba(29, 78, 216, 0.26);
  --ag-ac-pro-bg: linear-gradient(135deg, #dbeafe 0%, #c7d2fe 48%, #ddd6fe 100%);
  --ag-ac-pro-fg: #141418;
  --ag-ac-pro-bd: rgba(79, 70, 229, 0.34);
  --ag-ac-pro-glow: rgba(79, 70, 229, 0.16);
  --ag-ac-pro-inset: inset 0 1px 0 rgba(255, 255, 255, 0.92);
}
.ag-ac-hero-meta { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ag-ac-hero-name-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.ag-ac-hero-name { font-size: 14.5px; font-weight: 450; color: var(--ag-ns-text-primary); }
.ag-ac-hero-email { font-size: 12px; color: var(--ag-ns-text-muted); word-break: break-all; }
.ag-ac-plan-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 13px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-btn);
  color: var(--ag-ns-text-primary);
  font-size: 12px;
  font-weight: 450;
  white-space: nowrap;
}
.ag-ac-plan-pill.is-ultra:not(.ag-plan-tier-badge) {
  background: var(--ag-ns-ultra-bg);
  border-color: var(--ag-ns-ultra-bg);
  color: var(--ag-ns-ultra-text);
}
.ag-ac-plan-pill.is-pro:not(.ag-plan-tier-badge) {
  background: var(--ag-ac-pro-bg);
  border-color: var(--ag-ac-pro-bd);
  color: var(--ag-ac-pro-fg);
  box-shadow: var(--ag-ac-pro-inset), 0 1px 6px var(--ag-ac-pro-glow);
}
.ag-ac-plan-pill.ag-plan-tier-badge {
  height: 28px;
  padding: 0 12px;
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.05em;
  background: var(--t-badge-bg);
  border-color: var(--t-badge-bd, transparent);
  color: var(--t-badge-fg);
  text-shadow: var(--t-badge-shadow, none);
  box-shadow: var(--t-inset), 0 2px 10px var(--t-glow);
}
.ag-ac-mini-tag.ag-plan-tier-badge {
  height: 20px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.04em;
  background: var(--t-badge-bg);
  border-color: var(--t-badge-bd, transparent);
  color: var(--t-badge-fg);
  text-shadow: var(--t-badge-shadow, none);
  box-shadow: var(--t-inset), 0 1px 6px var(--t-glow);
}

.ag-ac-count-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 22px;
  height: 22px;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 450;
  background: var(--ag-ns-bg-seg-track);
  border: 1px solid var(--ag-ns-border-control);
  color: var(--ag-ns-text-secondary);
  font-variant-numeric: tabular-nums;
}

.ag-ac-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.ag-ac-search-wrap {
  position: relative;
  flex: 1 1 190px;
  min-width: 150px;
}
.ag-ac-search-input {
  width: 100%;
  height: 32px;
  padding: 0 12px 0 30px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-input);
  color: var(--ag-ns-text-primary);
  font-size: 12.5px;
  outline: none;
}
.ag-ac-search-input:focus,
.ag-ac-search-input:focus-visible {
  outline: none;
  box-shadow: none;
  border-color: var(--ag-ns-border-control);
}
.ag-ac-search-icon {
  position: absolute;
  left: 10px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--ag-ns-text-muted);
  pointer-events: none;
}

.ag-ac-filter-pills {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  padding: 2px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-seg-track);
}
.ag-ac-filter-btn {
  border: none;
  background: transparent;
  color: var(--ag-ns-text-muted);
  font-size: 11.5px;
  font-weight: 400;
  padding: 5px 10px;
  border-radius: 999px;
  cursor: pointer;
  white-space: nowrap;
}
.ag-ac-filter-btn:hover { color: var(--ag-ns-text-primary); }
.ag-ac-filter-btn.is-active {
  background: var(--ag-ns-bg-seg-active);
  color: var(--ag-ns-text-primary);
  box-shadow: var(--ag-ns-seg-shadow);
}

.is-accounts-wide {
  --ag-ac-columns: minmax(0, 1.1fr) minmax(0, 2fr) 122px;
}
#ag-ac-sort-high-quota {
  position: relative;
  margin-inline-start: 8px;
}
#ag-ac-sort-high-quota::before {
  content: "";
  position: absolute;
  inset-block: 20%;
  inset-inline-start: -7px;
  border-inline-start: 1px solid var(--ag-ns-border-control);
}
.ag-ac-list-header {
  display: grid;
  grid-template-columns: var(--ag-ac-columns);
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--ag-ns-border-divider);
  font-size: 11.5px;
  font-weight: 450;
  color: var(--ag-ns-text-muted);
}
.ag-ac-col-right-head {
  text-align: end;
}

.ag-ac-rows { display: flex; flex-direction: column; }
.ag-ac-rows.is-cards {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  padding: 12px;
}

.ag-ac-item {
  border-top: 1px solid var(--ag-ns-border-divider);
  transition: background-color 140ms ease;
}
.ag-ac-item:first-child { border-top: none; }
.ag-ac-rows.is-cards .ag-ac-item {
  border: 1px solid var(--ag-ns-border-card);
  border-radius: 12px;
  background: var(--ag-ns-bg-card);
  overflow: visible;
  display: flex;
  flex-direction: column;
}

.ag-ac-item.is-switching > .ag-ac-item-summary {
  background: color-mix(in srgb, var(--ag-ns-accent) 12%, transparent);
}

.ag-ac-item-summary {
  display: grid;
  grid-template-columns: var(--ag-ac-columns);
  align-items: center;
  gap: 10px;
  padding: 11px 14px;
  background: transparent;
}
.ag-ac-item:hover > .ag-ac-item-summary {
  background: color-mix(in srgb, var(--ag-ns-text-primary) 2.5%, transparent);
}
.ag-ac-item.is-active > .ag-ac-item-summary {
  background: color-mix(in srgb, var(--ag-ns-accent) 7%, transparent);
}
.ag-ac-rows.is-cards .ag-ac-item-summary {
  grid-template-columns: 1fr;
  gap: 10px;
  padding: 12px;
  flex: 1 1 auto;
}

/* 左区：账号身份 + 真实套餐徽标 + 精简模型能力标签 */
.ag-ac-id-cell {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.ag-ac-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  margin-top: 5px;
  flex: 0 0 7px;
  background: var(--ag-ns-border-control);
}
.ag-ac-status-dot.is-active { background: var(--ag-ns-ok); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ag-ns-ok) 22%, transparent); }
.ag-ac-status-dot.is-danger { background: var(--ag-ns-danger); box-shadow: 0 0 0 3px color-mix(in srgb, var(--ag-ns-danger) 20%, transparent); }
.ag-ac-status-dot.is-warn { background: var(--ag-ns-warn); }

.ag-ac-id-info { display: contents; }
.ag-ac-id-info > :not(.ag-ac-id-email-btn) { grid-column: 1 / -1; }
.ag-ac-id-email-btn {
  min-width: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 100%;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--ag-ns-text-primary);
  font-size: 12.5px;
  font-weight: 450;
  cursor: pointer;
  text-align: start;
}
.ag-ac-id-email-btn:hover { text-decoration: underline; text-underline-offset: 2px; }
.ag-ac-item.is-active .ag-ac-id-email-btn {
  color: var(--ag-ns-accent-text);
}
.ag-ac-id-email-text {
  overflow-wrap: anywhere;
  unicode-bidi: plaintext;
  white-space: normal;
  line-height: 1.35;
}
.ag-ac-id-subname {
  font-size: 11px;
  color: var(--ag-ns-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ag-ac-tag-row { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.ag-ac-mini-tag[hidden] {
  display: none !important;
}
.ag-ac-mini-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10px;
  font-weight: 450;
  line-height: 1.3;
  padding: 1.5px 6px;
  border-radius: 5px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-inset);
  color: var(--ag-ns-text-secondary);
  white-space: nowrap;
}
.ag-ac-mini-tag.is-ultra:not(.ag-plan-tier-badge) { border-radius: 999px; padding: 1.5px 8px; font-weight: 500; letter-spacing: 0.04em; background: var(--ag-ns-ultra-bg); color: var(--ag-ns-ultra-text); border-color: transparent; }
.ag-ac-mini-tag.is-pro:not(.ag-plan-tier-badge) { border-radius: 999px; padding: 1.5px 8px; font-weight: 500; letter-spacing: 0.04em; background: var(--ag-ac-pro-bg); color: var(--ag-ac-pro-fg); border-color: var(--ag-ac-pro-bd); box-shadow: var(--ag-ac-pro-inset), 0 1px 6px var(--ag-ac-pro-glow); }
.ag-ac-mini-tag.is-free:not(.ag-plan-tier-badge) { border-radius: 999px; padding: 1.5px 8px; background: var(--ag-ns-bg-inset); color: var(--ag-ns-text-muted); }
.ag-ac-mini-tag.is-active { background: color-mix(in srgb, var(--ag-ns-ok) 15%, transparent); color: var(--ag-ns-ok); border-color: color-mix(in srgb, var(--ag-ns-ok) 38%, transparent); }
.ag-ac-mini-tag.is-danger { background: rgba(239, 68, 68, 0.14); color: var(--ag-ns-danger); border-color: rgba(239, 68, 68, 0.36); }
.ag-ac-mini-tag.is-warn { background: rgba(245, 158, 11, 0.14); color: var(--ag-ns-warn); border-color: rgba(245, 158, 11, 0.36); }
.ag-ac-mini-tag.is-model-unverified { border-style: dashed; color: var(--ag-ns-text-muted); background: transparent; }
.ag-ac-mini-tag.is-cap-helium { border-color: rgba(147, 197, 253, 0.34); background: rgba(37, 99, 235, 0.10); color: var(--ag-ns-text-primary); }
.ag-ac-mini-tag.is-cap-argon { background: color-mix(in srgb, var(--ag-ns-accent) 14%, transparent); color: var(--ag-ns-accent-text); border-color: color-mix(in srgb, var(--ag-ns-accent-border) 36%, transparent); }
.ag-ac-mini-tag:is(.is-cap-claude, .is-cap-gpt) {
  color: var(--ag-ns-text-secondary);
  background: var(--ag-ns-bg-inset);
}

/* 中区：2 列紧凑多池配额胶囊网格 + 中部细进度条 + 下方剩余 Token 预估标注 */
.ag-ac-pools-cell {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  min-width: 0;
}
.ag-ac-rows.is-cards .ag-ac-pools-cell {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}
.ag-ac-pool-capsule {
  position: relative;
  min-height: 44px;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  gap: 4px;
  padding: 5px 8px 6px;
  border-radius: 8px;
  background: var(--ag-ns-bg-inset);
  border: 1px solid var(--ag-ns-border-divider);
  overflow: clip;
  contain: paint;
  container: pool / inline-size;
  font-size: 10.5px;
  line-height: 1.15;
  font-variant-numeric: tabular-nums;
  min-width: 0;
  transition: border-color 180ms ease, background-color 180ms ease;
}
.ag-ac-pool-top {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 4px;
  min-width: 0;
}
.ag-ac-pool-capsule.is-full-row {
  grid-column: 1 / -1;
}
.ag-ac-pool-capsule.is-argon {
  border-color: color-mix(in srgb, var(--ag-ns-accent) 32%, var(--ag-ns-border-divider));
  background: color-mix(in srgb, var(--ag-ns-accent) 5%, var(--ag-ns-bg-inset));
}
.ag-ac-pool-capsule.is-exhausted {
  border-color: rgba(239, 68, 68, 0.45);
  background: rgba(239, 68, 68, 0.08);
}
.ag-ac-pool-capsule.is-incomplete {
  border-color: var(--ag-ns-border-divider);
  background: color-mix(in srgb, var(--ag-ns-text-muted) 8%, var(--ag-ns-bg-inset));
  opacity: 0.72;
}
.ag-ac-pool-capsule.is-incomplete .ag-ac-pool-name,
.ag-ac-pool-capsule.is-incomplete .ag-ac-pool-pct,
.ag-ac-pool-capsule.is-incomplete .ag-ac-pool-reset {
  color: var(--ag-ns-text-muted);
}
.ag-ac-pool-capsule.is-incomplete .ag-ac-pool-fill {
  background: var(--ag-ns-text-muted);
  opacity: 0.45;
}
.ag-ac-pool-capsule.is-assumed-reset {
  border-style: dashed;
  border-color: color-mix(in srgb, #22c55e 45%, var(--ag-ns-border-divider));
  background: color-mix(in srgb, #22c55e 8%, var(--ag-ns-bg-inset));
}
.ag-ac-pool-capsule.is-assumed-reset .ag-ac-pool-pct {
  color: #22c55e;
  font-size: 11px;
  font-weight: 450;
}
#ag-ns-panel-rescue-dialog:not([open]) { display: none; }
#ag-ns-panel-rescue-dialog {
  max-width: calc(100vw - 32px);
  max-height: calc(100vh - 32px);
  box-sizing: border-box;
  margin: auto;
  overflow: auto;
  overflow-wrap: anywhere;
}
#ag-ns-panel-rescue-dialog::backdrop { background: rgba(0, 0, 0, .56); }
#ag-ns-panel-rescue-dialog .ag-ac-modal-actions { flex-wrap: wrap; }
#ag-ns-panel-rescue-dialog .ag-ns-btn,
#ag-ns-btn-panel-rescue { white-space: normal; height: auto; min-height: 30px; max-width: 200px; }
#ag-ns-panel-rescue-dialog .ag-ns-btn:focus-visible { outline: 2px solid var(--ag-ns-accent); outline-offset: 3px; }
#ag-ns-row-panel-rescue { flex-wrap: wrap; }
#ag-ns-row-panel-rescue .ag-ns-row-text { flex: 1 1 240px; }
.ag-ac-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: rgba(0, 0, 0, 0.62);
}
.ag-ac-modal-backdrop[hidden] {
  display: none !important;
}
.ag-ac-modal-card {
  width: min(460px, 100%);
  border-radius: 14px;
  border: 1px solid var(--ag-ns-border-modal, rgba(255, 255, 255, 0.14));
  background: var(--ag-ns-bg-modal, #1e1e24);
  color: var(--ag-ns-text-primary);
  box-shadow: var(--ag-ns-shadow-modal, 0 24px 56px rgba(0, 0, 0, 0.58));
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ag-ac-modal-title {
  margin: 0;
  font-size: 15px;
  font-weight: 450;
  color: var(--ag-ns-text-primary);
  display: flex;
  align-items: center;
  gap: 8px;
}
.ag-ac-modal-badge-risk {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  white-space: nowrap;
  padding: 2px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 450;
  color: var(--ag-ns-modal-risk-fg, #ef4444);
  background: var(--ag-ns-modal-risk-bg, rgba(239, 68, 68, 0.14));
  border: 1px solid var(--ag-ns-modal-risk-border, rgba(239, 68, 68, 0.32));
}
.ag-ac-modal-body {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--ag-ns-text-secondary);
}
.ag-ac-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 6px;
}
.ag-ns-btn.is-danger {
  background: #dc2626;
  border-color: #dc2626;
  color: #fff;
}
.ag-ns-btn.is-danger:hover {
  background: #b91c1c;
  border-color: #b91c1c;
}
.ag-ac-backup-note {
  font-size: 12px;
  color: var(--ag-ns-text-muted);
  margin-top: 4px;
  line-height: 1.5;
}
.ag-ac-pool-capsule.is-recharging-wait .ag-ac-pool-track {
  animation: ag-ac-track-breathe 1.1s ease-in-out infinite;
}
@keyframes ag-ac-track-breathe {
  0%, 100% { opacity: 0.42; }
  50% { opacity: 0.9; }
}

.ag-ac-pool-track {
  position: relative;
  width: 100%;
  height: 3px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--ag-ns-text-primary) 10%, transparent);
  overflow: hidden;
  pointer-events: none;
}
.ag-ac-pool-fill {
  height: 100%;
  width: 0%;
  border-radius: 999px;
  background: var(--ag-ns-ok);
  will-change: width;
}
.ag-ac-pool-fill[data-tone="warn"] { background: var(--ag-ns-warn); }
.ag-ac-pool-fill[data-tone="danger"] { background: var(--ag-ns-danger); }
.ag-ac-pool-fill[data-tone="muted"] { background: transparent; }
.ag-ac-pool-est {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 2px 6px;
  min-height: 13px;
  padding-top: 2px;
  font-size: 10px;
  line-height: 1.3;
  font-weight: 400;
  color: var(--ag-ns-text-secondary);
  white-space: normal;
  overflow: visible;
}
.ag-ac-pool-est.is-muted {
  color: var(--ag-ns-text-muted);
  opacity: 0.78;
}
.ag-ac-pool-est.is-tier-ref {
  color: var(--ag-ns-text-muted);
}
.ag-ac-pool-est-val {
  min-width: 0;
  overflow-wrap: anywhere;
}
.ag-ac-pool-est-tag {
  max-width: 100%;
  font-size: 9.5px;
  color: var(--ag-ns-text-muted);
  opacity: 0.88;
  overflow-wrap: anywhere;
}
.ag-ac-pool-pacing-warn {
  color: var(--ag-ns-warn);
  font-size: 9.8px;
  font-weight: 450;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ag-ac-pool-left {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  flex: 1 1 auto;
}
.ag-ac-pool-dot {
  width: 5px;
  height: 5px;
  border-radius: 999px;
  flex: 0 0 5px;
  background: var(--ag-ns-accent-text);
}
.ag-ac-pool-dot.is-3p { background: var(--ag-ns-warn); }
.ag-ac-pool-dot.is-argon { background: var(--ag-ns-accent-text); }
.ag-ac-pool-dot.is-muted { background: var(--ag-ns-text-muted); }
.ag-ac-pool-name {
  font-weight: 450;
  color: var(--ag-ns-text-primary);
  direction: ltr;
  unicode-bidi: isolate;
  overflow-wrap: anywhere;
}
.ag-ac-pool-reset {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 2.5px;
  color: var(--ag-ns-text-muted);
  font-size: 10px;
  font-weight: 400;
  white-space: nowrap;
  flex-shrink: 0;
}
.ag-ac-pool-reset[hidden] { display: none; }
.ag-ac-pool-reset.is-soon { color: var(--ag-ns-warn); }
.ag-ac-pool-pct {
  position: relative;
  z-index: 1;
  min-width: 26px;
  text-align: end;
  font-weight: 500;
  font-size: 10.5px;
  color: var(--ag-ns-ok);
  font-variant-numeric: tabular-nums;
  text-wrap: balance;
  overflow-wrap: anywhere;
  flex-shrink: 0;
}
.ag-ac-pool-pct[data-tone="warn"] { color: var(--ag-ns-warn); }
.ag-ac-pool-pct[data-tone="danger"] { color: var(--ag-ns-danger); }
.ag-ac-pool-pct[data-tone="muted"] { color: var(--ag-ns-text-muted); font-weight: 400; }

.ag-ac-pool-empty-banner {
  grid-column: 1 / -1;
  height: 26px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px dashed var(--ag-ns-border-control);
  background: var(--ag-ns-bg-inset);
  color: var(--ag-ns-text-muted);
  font-size: 11px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ag-ac-pool-empty-banner.is-danger {
  border-style: solid;
  border-color: rgba(239, 68, 68, 0.42);
  background: rgba(239, 68, 68, 0.08);
  color: var(--ag-ns-danger);
}

/* 右区：最后使用时间 + 单行精简图标操作组 */
.ag-ac-right-cell {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  min-width: 0;
}
.ag-ac-rows.is-cards .ag-ac-right-cell {
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  padding-top: 4px;
  border-top: 1px solid var(--ag-ns-border-divider);
}
.ag-ac-last-cell {
  font-size: 11px;
  color: var(--ag-ns-text-muted);
  font-variant-numeric: tabular-nums;
  text-align: end;
  text-wrap: balance;
  overflow-wrap: anywhere;
}
.ag-ac-ops-cell {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  justify-content: flex-end;
  width: 122px;
  max-width: 100%;
}
.ag-ac-icon-btn {
  flex: 1 1 0;
  min-width: 30px;
  max-width: 44px;
  height: 27px;
  padding: 0;
  border-radius: 7px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-btn);
  color: var(--ag-ns-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease, transform 120ms ease;
}
.ag-ac-icon-btn:hover:not(:disabled) {
  background: var(--ag-ns-bg-btn-hover);
  color: var(--ag-ns-text-primary);
}
.ag-ac-icon-btn:active:not(:disabled) {
  transform: scale(0.94);
}
.ag-ac-icon-btn:disabled {
  opacity: 0.38;
  cursor: not-allowed;
}
.ag-ac-icon-btn.is-active-mark {
  color: var(--ag-ns-ok);
  border-color: color-mix(in srgb, var(--ag-ns-ok) 36%, transparent);
  background: color-mix(in srgb, var(--ag-ns-ok) 10%, transparent);
  opacity: 0.88;
}
.ag-ac-icon-btn.is-danger:hover:not(:disabled) {
  color: var(--ag-ns-danger);
  border-color: rgba(239, 68, 68, 0.45);
  background: rgba(239, 68, 68, 0.10);
}
.ag-ac-icon-btn.is-expanded {
  color: var(--ag-ns-accent-text);
  border-color: color-mix(in srgb, var(--ag-ns-accent-border) 50%, transparent);
}
.ag-ac-icon-btn.is-spinning svg,
.ag-ns-btn.is-spinning svg {
  animation: ag-ns-spin 760ms linear infinite;
}

.ag-ac-op-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-btn);
  color: var(--ag-ns-text-primary);
  font-size: 11px;
  font-weight: 400;
  cursor: pointer;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.ag-ac-op-btn:hover:not(:disabled) { background: var(--ag-ns-bg-btn-hover); }
.ag-ac-op-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.ag-ac-op-btn.is-primary {
  background: var(--ag-ns-accent);
  border-color: var(--ag-ns-accent-border);
  color: var(--ag-ns-accent-fg);
}
.ag-ac-op-btn.is-danger {
  background: var(--ag-ns-danger);
  border-color: var(--ag-ns-danger);
  color: #ffffff;
}

/* 页内行级确认条（切号 / 移除二次确认，避免被宿主弹窗遮挡） */
.ag-ac-inline-confirm {
  margin: 0 14px 10px;
  padding: 8px 11px;
  border-radius: 9px;
  border: 1px solid color-mix(in srgb, var(--ag-ns-accent) 40%, var(--ag-ns-border-control));
  background: color-mix(in srgb, var(--ag-ns-accent) 9%, var(--ag-ns-bg-inset));
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
.ag-ac-inline-confirm.is-danger {
  border-color: rgba(239, 68, 68, 0.44);
  background: rgba(239, 68, 68, 0.09);
}
.ag-ac-inline-confirm-text {
  font-size: 12px;
  color: var(--ag-ns-text-primary);
  line-height: 1.4;
  flex: 1 1 200px;
}
.ag-ac-inline-confirm-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.ag-ac-detail {
  padding: 12px 14px 14px;
  border-top: 1px solid var(--ag-ns-border-divider);
  background: var(--ag-ns-bg-card-subtle);
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.ag-ac-detail[hidden] { display: none !important; }
.ag-ac-detail-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.ag-ac-rows.is-cards .ag-ac-detail-grid {
  grid-template-columns: 1fr;
}
.ag-ac-detail-card {
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--ag-ns-border-divider);
  background: var(--ag-ns-bg-inset);
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
}
.ag-ac-detail-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: var(--ag-ns-text-muted);
}

.ag-ac-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  border-top: 1px solid var(--ag-ns-border-divider);
  font-size: 11.5px;
  color: var(--ag-ns-text-muted);
}
.ag-ac-pagination[hidden] { display: none !important; }
.ag-ac-page-btns { display: inline-flex; align-items: center; gap: 6px; }

.ag-ac-details-section {
  border-radius: 12px;
  border: 1px solid var(--ag-ns-border-card);
  background: var(--ag-ns-bg-card);
  margin-bottom: 14px;
  overflow: visible;
}
.ag-ac-details-summary {
  list-style: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 16px;
  cursor: pointer;
  font-size: 13px;
  font-weight: 450;
  color: var(--ag-ns-text-primary);
  user-select: none;
}
.ag-ac-details-summary::-webkit-details-marker { display: none; }
.ag-ac-details-body {
  border-top: 1px solid var(--ag-ns-border-divider);
}

.ag-ns-btn.is-busy .ag-ns-icon { animation: ag-ns-spin 800ms linear infinite; }
@keyframes ag-ns-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }

/* 刷新键：前置圆形箭头 + 按压回弹，点击时 .is-spin-once 整圈旋转（由 WAAPI 保底转满 360deg） */
.ag-ns-refresh-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
.ag-ns-refresh-btn svg,
#ag-ac-btn-refresh svg,
.ag-ac-icon-btn svg { flex: none; transform-origin: 50% 50%; }
.ag-ns-btn.ag-ns-refresh-btn:active:not(:disabled),
#ag-ac-btn-refresh:active:not(:disabled) { transform: scale(0.96); }
.ag-ac-icon-btn:active:not(:disabled) { transform: scale(0.93); }

@media (prefers-reduced-motion: reduce) {
  .ag-ns-glass-pill,
  .ag-glisse-thumb,
  .ag-glisse-lens,
  .ag-glisse-rim,
  .ag-ns-glass-pill-sheen,
  .ag-ns-flat-tab,
  .ag-ns-seg-indicator,
  .ag-ns-seg-btn,
  .ag-ns-toast,
  .ag-ns-switch,
  .ag-ns-switch::after,
  .ag-ns-chevron,
  .ag-ns-btn.is-busy .ag-ns-icon,
  .ag-ac-icon-btn.is-spinning svg,
  .ag-ns-btn.is-spinning svg,
  .ag-ac-pool-capsule.is-recharging-wait .ag-ac-pool-track,
  .ag-ac-pool-fill,
  .ag-ns-group[data-ag-ns-flat-tab]:not([hidden])[data-slide-dir="right"],
  .ag-ns-group[data-ag-ns-flat-tab]:not([hidden])[data-slide-dir="left"],
  .ag-cg-range::-webkit-slider-thumb,
  .ag-ns-page input[type="range"]::-webkit-slider-thumb {
    transition: none !important;
    animation: none !important;
    transform: none !important;
  }
  .ag-cp-bar-track[data-indeterminate="true"] .ag-cp-bar-fill {
    animation: none;
    transform: none;
    width: 100% !important;
    opacity: 0.55;
  }
  /* reduced-motion：透镜永不显示（JS lensOn 也为 false，双保险） */
  .ag-glisse-lens {
    visibility: hidden !important;
    opacity: 0 !important;
  }
}

@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  .ag-ns-flat-tabs,
  .ag-ns-seg {
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    background-color: var(--ag-ns-bg-seg-track);
    background-image: none !important;
    border: 1px solid var(--ag-ns-border-control);
    box-shadow: none;
  }
  .ag-ns-glass-pill,
  .ag-glisse-thumb,
  .ag-ns-seg-indicator {
    -webkit-backdrop-filter: none !important;
    backdrop-filter: none !important;
    background-color: var(--ag-ns-bg-seg-active);
    border: 1px solid var(--ag-ns-border-control);
    box-shadow: var(--ag-ns-seg-shadow);
  }
  .ag-glisse-lens,
  .ag-glisse-rim,
  .ag-ns-glass-pill-sheen {
    display: none !important;
  }
  .ag-ns-flat-tab,
  .ag-ns-seg-btn {
    color: var(--ag-ns-text-secondary);
  }
  .ag-ns-flat-tab.is-active,
  .ag-ns-flat-tab[aria-selected="true"],
  .ag-ns-flat-tab[data-glisse-hover="true"],
  .ag-ns-seg-btn.is-active,
  .ag-ns-seg-btn[data-glisse-hover="true"] {
    color: var(--ag-ns-text-primary);
  }
}

@media (forced-colors: active) {
  .ag-glisse-lens,
  .ag-glisse-rim,
  .ag-ns-glass-pill-sheen {
    display: none !important;
  }
  .ag-ns-glass-pill,
  .ag-glisse-thumb,
  .ag-ns-seg-indicator {
    background: Highlight !important;
    box-shadow: none !important;
  }
  .ag-ns-flat-tab.is-active,
  .ag-ns-flat-tab[aria-selected="true"],
  .ag-ns-seg-btn.is-active {
    color: HighlightText !important;
  }
}

@container pool (max-width: 172px) {
  .ag-ac-pool-top { grid-template-columns: minmax(0, 1fr) auto; gap: 3px 4px; }
  .ag-ac-pools-cell[data-has-reset="true"] .ag-ac-pool-top { min-block-size: 30px; align-content: start; }
  .ag-ac-pool-reset { grid-column: 1 / -1; grid-row: 2; justify-self: start; }
}
@container pool (max-width: 130px) {
  .ag-ac-pool-top { grid-template-columns: 1fr; }
  .ag-ac-pool-pct { text-align: start; }
}
@container accounts (max-width: 675px) {
  .ag-ac-rows.is-cards, .ag-ac-detail-grid { grid-template-columns: 1fr; }
  .ag-ac-list-header { display: none; }
  .ag-ac-item-summary { grid-template-columns: 1fr; }
  .ag-ac-right-cell { flex-direction: row; align-items: center; justify-content: space-between; flex-wrap: wrap; }
}
@container accounts (max-width: 348px) {
  .ag-ac-pools-cell, .ag-ac-rows.is-cards .ag-ac-pools-cell { grid-template-columns: 1fr; }
}
@container ag-ns-page (max-width: 560px) {
  .ag-ns-row,
  .ag-ns-collapse-toggle-row { flex-direction: column; align-items: flex-start; gap: 10px; }
  .ag-ns-row:not(.ag-ns-row-stack) > .ag-ns-row-text { flex: 0 1 auto; min-width: 0; width: 100%; }
  .ag-ns-control { width: 100%; justify-content: flex-start; flex-wrap: wrap; }
  .ag-ns-control-nowrap { flex-wrap: wrap; }
  .ag-ns-input { width: 100%; max-width: 280px; }
  .ag-ns-color-grid,
  .ag-ns-grid-2 { grid-template-columns: 1fr; }
}
@media (max-width: 720px) {
  .ag-ns-page { padding: 18px 16px 44px; }
  .ag-ns-row,
  .ag-ns-collapse-toggle-row { flex-direction: column; align-items: flex-start; gap: 10px; }
  .ag-ns-row:not(.ag-ns-row-stack) > .ag-ns-row-text { flex: 0 1 auto; min-width: 0; width: 100%; }
  .ag-ns-control { width: 100%; justify-content: flex-start; flex-wrap: wrap; }
  .ag-ns-control-nowrap { flex-wrap: wrap; }
  .ag-ns-input { width: 100%; max-width: 280px; }
  .ag-ns-color-grid,
  .ag-ns-grid-2,
  .ag-ac-rows.is-cards,
  .ag-ac-detail-grid { grid-template-columns: 1fr; }
  .ag-ac-list-header { display: none; }
  .ag-ac-item-summary { grid-template-columns: 1fr; gap: 8px; }
  .ag-ac-right-cell {
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
  }
}

/* 输入框流光独立设置页专属控件样式（强调色统一走 --ag-ns-accent / --primary） */
.ag-cg-preview-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  min-height: 156px;
  padding: 40px 44px;
  margin-bottom: 18px;
  border-radius: 14px;
  border: 1px solid var(--ag-ns-border-card);
  background: var(--ag-ns-bg-card);
  overflow: hidden;
  box-sizing: border-box;
  isolation: isolate;
}
.ag-cg-preview-stage[data-theme="dark"] {
  background: #141518;
}
.ag-cg-preview-stage[data-theme="light"] {
  background: #f5f6f8;
}
.ag-cg-preview-badge {
  position: absolute;
  top: 10px;
  left: 14px;
  z-index: 4;
  pointer-events: none;
  font-size: 11px;
  font-weight: 400;
  color: var(--ag-ns-text-muted);
  letter-spacing: 0.02em;
}
.ag-cg-preview-shell {
  position: relative;
  z-index: 2;
  width: 100%;
  max-width: 504px;
  min-height: 76px;
  padding: 12px 14px 10px;
  border-radius: 18px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-content);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 10px;
  box-sizing: border-box;
}
.ag-cg-preview-stage[data-theme="dark"] .ag-cg-preview-shell {
  background: #1f2024;
  border-color: rgba(255, 255, 255, 0.09);
}
.ag-cg-preview-stage[data-theme="light"] .ag-cg-preview-shell {
  background: #ffffff;
  border-color: rgba(15, 23, 42, 0.10);
}
.ag-cg-preview-placeholder {
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--ag-ns-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ag-cg-preview-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.ag-cg-preview-meta {
  font-size: 11px;
  color: var(--ag-ns-text-muted);
  opacity: 0.82;
}
.ag-cg-preview-send {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 0;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--ag-ns-accent, var(--primary, #3274f6));
  color: #ffffff;
  cursor: pointer;
  flex-shrink: 0;
  transition: transform 120ms ease, opacity 120ms ease;
}
.ag-cg-preview-send:hover:not(:disabled) {
  transform: scale(1.06);
}
.ag-cg-preview-send:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.ag-cg-preview-canvas {
  position: absolute !important;
  pointer-events: none !important;
  user-select: none !important;
  z-index: 3 !important;
  mix-blend-mode: screen;
}
.ag-cg-preview-canvas[data-theme="light"] {
  mix-blend-mode: normal;
}
.ag-cg-preview-fallback {
  position: absolute !important;
  pointer-events: none !important;
  user-select: none !important;
  box-sizing: border-box !important;
  z-index: 3 !important;
  overflow: visible !important;
}
.ag-cg-preview-fallback .ag-composer-glow-fallback-ring,
.ag-cg-preview-fallback .ag-composer-glow-fallback-halo {
  position: absolute;
  inset: 0;
  pointer-events: none;
  border-radius: inherit;
  box-sizing: border-box;
}
.ag-cg-preview-fallback .ag-composer-glow-fallback-ring {
  padding: var(--ag-cg-line-width, 1.6px);
  background: var(--ag-cg-conic);
  filter: brightness(var(--ag-cg-ring-brightness, 1.38)) saturate(var(--ag-cg-ring-saturate, 1.24));
  -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  mask-composite: exclude;
}
.ag-cg-preview-fallback .ag-composer-glow-fallback-halo {
  inset: calc(0px - var(--ag-cg-halo-outset, var(--ag-cg-halo-inset, 5px)));
  padding: calc(var(--ag-cg-halo-outset, var(--ag-cg-halo-inset, 5px)) + 2px);
  border-radius: calc(var(--ag-cg-radius, 18px) + var(--ag-cg-halo-outset, var(--ag-cg-halo-inset, 5px)));
  background: var(--ag-cg-conic);
  filter: blur(var(--ag-cg-halo-blur, 6px)) brightness(var(--ag-cg-ring-brightness, 1.25)) saturate(var(--ag-cg-ring-saturate, 1.18));
  opacity: var(--ag-cg-halo-opacity, 0.46);
  -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  mask-composite: exclude;
}
.ag-cg-preview-fallback[data-theme="dark"] .ag-composer-glow-fallback-ring,
.ag-cg-preview-fallback[data-theme="dark"] .ag-composer-glow-fallback-halo {
  mix-blend-mode: screen;
}
.ag-cg-preview-fallback[data-theme="light"] .ag-composer-glow-fallback-ring,
.ag-cg-preview-fallback[data-theme="light"] .ag-composer-glow-fallback-halo {
  mix-blend-mode: normal;
}
.ag-cg-preview-fallback[data-anim-state="running"] .ag-composer-glow-fallback-ring,
.ag-cg-preview-fallback[data-anim-state="running"] .ag-composer-glow-fallback-halo {
  animation: ag-cg-spin var(--ag-cg-period, 3.8s) linear infinite;
}
.ag-cg-preview-fallback[data-anim-state="paused"] .ag-composer-glow-fallback-ring,
.ag-cg-preview-fallback[data-anim-state="paused"] .ag-composer-glow-fallback-halo,
.ag-cg-preview-fallback[data-reduced-motion="true"] .ag-composer-glow-fallback-ring,
.ag-cg-preview-fallback[data-reduced-motion="true"] .ag-composer-glow-fallback-halo {
  animation: none !important;
}
@keyframes ag-cg-spin {
  to { --ag-cg-angle: 360deg; }
}
.ag-cg-spectrum-bar {
  width: 100%;
  height: 8px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-control);
  background: linear-gradient(90deg, #EA4335 0%, #EA4335 17%, #FBBC05 28%, #34A853 46%, #4285F4 52%, #5D9BFF 76%, #4285F4 100%);
  transition: opacity 150ms ease;
}
.ag-cg-section-disabled {
  opacity: 0.52;
}
.ag-cg-slider-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px 18px;
  width: 100%;
}
.ag-cg-slider-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.ag-cg-slider-field.is-disabled {
  opacity: 0.48;
}
.ag-cg-slider-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  color: var(--ag-ns-text-secondary);
  font-variant-numeric: tabular-nums;
}
.ag-cg-color-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 400;
}
.ag-cg-swatch {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
}
.ag-cg-val {
  font-size: 12px;
  font-weight: 450;
  color: var(--ag-ns-text-primary);
  font-variant-numeric: tabular-nums;
  flex: 0 0 46px;
  min-width: 46px;
  text-align: right;
  white-space: nowrap;
}
.ag-cg-range-wrap {
  display: inline-flex;
  flex-wrap: nowrap !important;
  align-items: center;
  gap: 10px;
  width: 224px;
  min-width: 210px;
}
.ag-cg-range-wrap .ag-cg-range {
  flex: 1 1 150px;
  min-width: 110px;
  width: auto;
}
.ag-cg-range,
.ag-ns-page input[type="range"] {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  height: 5px;
  border-radius: 999px;
  background: linear-gradient(
    to right,
    var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6))) 0%,
    var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6))) var(--ag-range-pct, 50%),
    var(--ag-range-track-bg, var(--ag-ns-bg-seg-track, rgba(128, 136, 152, 0.24))) var(--ag-range-pct, 50%),
    var(--ag-range-track-bg, var(--ag-ns-bg-seg-track, rgba(128, 136, 152, 0.24))) 100%
  );
  outline: none;
  cursor: pointer;
  accent-color: var(--ag-ns-accent, var(--primary, #3274f6));
}
.ag-cg-range::-webkit-slider-thumb,
.ag-ns-page input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6)));
  border: 2px solid var(--ag-ns-bg-content);
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
  cursor: pointer;
  will-change: transform, box-shadow;
  transform: scale(1);
  transition: transform 150ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 150ms ease;
}
.ag-cg-range:not(:disabled):hover::-webkit-slider-thumb,
.ag-cg-range:not(:disabled):focus-visible::-webkit-slider-thumb,
.ag-ns-page input[type="range"]:not(:disabled):hover::-webkit-slider-thumb,
.ag-ns-page input[type="range"]:not(:disabled):focus-visible::-webkit-slider-thumb {
  transform: scale(1.18);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6))) 26%, transparent), 0 2px 6px rgba(0, 0, 0, 0.35);
}
.ag-cg-range:not(:disabled):active::-webkit-slider-thumb,
.ag-ns-page input[type="range"]:not(:disabled):active::-webkit-slider-thumb {
  transform: scale(1.08);
  box-shadow: 0 0 0 5px color-mix(in srgb, var(--ag-range-accent, var(--ag-ns-accent, var(--primary, #3274f6))) 34%, transparent), 0 1px 4px rgba(0, 0, 0, 0.38);
}
.ag-cg-range:disabled,
.ag-ns-page input[type="range"]:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
.ag-cg-seg-btn:disabled,
.ag-ns-seg-btn:disabled {
  cursor: not-allowed;
  opacity: 0.52;
}
@container ag-ns-page (max-width: 560px) {
  .ag-cg-slider-grid { grid-template-columns: 1fr; }
  .ag-cg-range-wrap { width: 100%; min-width: 0; }
}
@media (max-width: 720px) {
  .ag-cg-slider-grid { grid-template-columns: 1fr; }
  .ag-cg-range-wrap { width: 100%; min-width: 0; }
}
/* Context Viewer 分类目录、子页导航栏与搜索命中柔和聚焦环 */
.ag-ns-hub-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.ag-ns-hub-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  text-align: left;
  padding: 9px 15px;
  border-radius: 11px;
  border: 1px solid var(--ag-ns-border-card);
  background: var(--ag-ns-bg-card);
  color: var(--ag-ns-text-primary);
  cursor: pointer;
  font-family: inherit;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.ag-ns-hub-item:hover {
  background: var(--ag-ns-bg-btn-hover);
  border-color: var(--ag-ns-border-control);
}
.ag-ns-hub-item:focus-visible {
  outline: 2px solid var(--ag-ns-accent, var(--primary, #3274f6));
  outline-offset: 2px;
}
.ag-ns-hub-item-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1 1 auto;
}
.ag-ns-hub-item-title {
  font-size: 14px;
  font-weight: 450;
  color: var(--ag-ns-text-primary);
  line-height: 1.4;
}
.ag-ns-hub-item-desc {
  font-size: 12.5px;
  font-weight: 400;
  color: var(--ag-ns-text-muted);
  line-height: 1.45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.ag-ns-hub-item-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}
.ag-ns-hub-count {
  font-size: 11.5px;
  font-weight: 400;
  color: var(--ag-ns-text-muted);
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-divider);
  background: var(--ag-ns-bg-inset);
  white-space: nowrap;
}
.ag-ns-hub-chevron {
  width: 15px;
  height: 15px;
  color: var(--ag-ns-text-muted);
  flex: none;
}
.ag-ns-subpage-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 18px;
}
.ag-ns-subpage-bar[hidden] {
  display: none !important;
}
.ag-ns-subpage-nav {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.ag-ns-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 8px;
  border: 1px solid var(--ag-ns-border-control);
  background: var(--ag-ns-bg-btn);
  color: var(--ag-ns-text-primary);
  font-size: 12.5px;
  font-weight: 450;
  font-family: inherit;
  cursor: pointer;
  transition: background-color 140ms ease, border-color 140ms ease;
}
.ag-ns-back-btn:hover {
  background: var(--ag-ns-bg-btn-hover);
  border-color: var(--ag-ns-border-control);
}
.ag-ns-back-btn:focus-visible {
  outline: 2px solid var(--ag-ns-accent, var(--primary, #3274f6));
  outline-offset: 2px;
}
.ag-ns-breadcrumb {
  font-size: 12px;
  color: var(--ag-ns-text-muted);
  user-select: none;
}
.ag-ns-search-focus {
  border-radius: 10px !important;
  box-shadow: 0 0 0 1px var(--ag-ns-border-control), 0 0 0 3px color-mix(in srgb, var(--ag-ns-accent, var(--primary, #3274f6)) 62%, transparent) !important;
  transition: box-shadow 260ms ease !important;
}
.ag-ac-hero-api-value {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  margin-top: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-card);
  background: var(--ag-ns-bg-inset);
  color: var(--ag-ns-text-secondary);
  font-size: 11.5px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  line-height: 1.35;
}
.ag-ac-api-value-line {
  text-wrap: pretty;
  font-size: 11px;
  color: var(--ag-ns-text-secondary);
  font-variant-numeric: tabular-nums;
  line-height: 1.38;
  white-space: normal;
  overflow-wrap: anywhere;
}
.ag-ac-api-value-line.is-zero {
  color: var(--ag-ns-text-muted);
}
.ag-ac-partial-history-banner {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 6px;
  padding: 4px 10px;
  border-radius: 8px;
  border: 1px solid color-mix(in srgb, #f59e0b 45%, var(--ag-ns-border-card));
  background: color-mix(in srgb, #f59e0b 12%, var(--ag-ns-bg-inset));
  color: var(--ag-ns-text-primary);
  font-size: 11.5px;
  line-height: 1.4;
}
.ag-ac-partial-history-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 6px;
  padding: 1px 6px;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, #f59e0b 50%, var(--ag-ns-border-card));
  background: color-mix(in srgb, #f59e0b 14%, var(--ag-ns-bg-inset));
  color: var(--ag-ns-text-primary);
  font-size: 10.5px;
  font-weight: 500;
  line-height: 1.3;
  vertical-align: middle;
}
.ag-ns-group[hidden],
.ag-ns-hub[hidden],
#ag-ns-header-hub[hidden] {
  display: none !important;
}
.ag-ns-row-title-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.ag-ns-row.is-sub-disabled {
  opacity: 0.50;
  transition: opacity 150ms ease;
}
.ag-ns-row.is-sub-disabled .ag-ns-control,
.ag-ns-row.is-sub-disabled button,
.ag-ns-row.is-sub-disabled input,
.ag-ns-row.is-sub-disabled select {
  cursor: not-allowed;
}
.ag-ns-unit-input-wrap {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--ag-ns-border-control);
  border-radius: 8px;
  background: var(--ag-ns-bg-input);
  padding: 0 8px 0 4px;
  height: 30px;
  gap: 2px;
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.ag-ns-unit-input-wrap:focus-within {
  outline: none;
  box-shadow: none;
  border-color: var(--ag-ns-border-control);
}
.ag-ns-unit-input-wrap .ag-ns-input {
  border: none !important;
  background: transparent !important;
  box-shadow: none !important;
  height: 28px;
  min-height: 28px;
  width: 52px;
  padding: 0 4px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.ag-ns-unit-suffix {
  font-size: 12px;
  font-weight: 400;
  color: var(--ag-ns-text-muted);
  user-select: none;
  flex-shrink: 0;
}
.ag-ns-btn-compact {
  height: 26px;
  min-height: 26px;
  padding: 0 10px;
  font-size: 11.5px;
}
.ag-ns-pill-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ag-ns-sub-note-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  margin-left: 6px;
  border-radius: 999px;
  border: 1px solid var(--ag-ns-border-card);
  background: var(--ag-ns-bg-inset);
  color: var(--ag-ns-text-muted);
  font-size: 10.5px;
  font-weight: 400;
  vertical-align: middle;
}
.ag-ac-restart-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
  padding: 9px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--ag-ns-accent, #3274f6) 42%, var(--ag-ns-border-card));
  background: color-mix(in srgb, var(--ag-ns-accent, #3274f6) 10%, var(--ag-ns-bg-card));
  font-size: 12px;
  color: var(--ag-ns-text-primary);
}
.ag-ac-restart-bar[hidden] {
  display: none !important;
}
` + (typeof AG_UI_FEEDBACK_CSS === 'string' ? ('\n' + AG_UI_FEEDBACK_CSS) : '') + (resolveTypingPredictionFxHelper()?.buildTypingPredictionSettingsCss?.() || '') + (resolveDynamicBgHelper()?.buildDynamicBgSettingsCss?.() || '') + (resolveStarBadgeHelper()?.buildStarBadgeCss?.() || '') + (resolveQuickPortalHelper()?.buildQuickPortalCss?.() || '') + (typeof globalThis !== 'undefined' && typeof globalThis.AGPlanPageRedesign?.buildMetallicTierBadgeCss === 'function' ? ('\n' + globalThis.AGPlanPageRedesign.buildMetallicTierBadgeCss({ scope: '', lightScope: ':host([data-theme="light"]), :host([data-panel-tone="light"])' })) : '');
    // @ag-ide-exclude-start:config-backup-sync
    var cbsCss = resolveConfigBackupSyncHelper()?.buildConfigBackupSyncCss?.() || '';
    if (cbsCss) cssResult += '\n' + cbsCss;
    // @ag-ide-exclude-end:config-backup-sync
    return cssResult;
  }

  function buildNativeSettingsPageHtml() {
    var cfgSyncCardHtml = '';
    // @ag-ide-exclude-start:config-backup-sync
    cfgSyncCardHtml = resolveConfigBackupSyncHelper()?.buildConfigBackupSyncCardHtml?.() || '';
    // @ag-ide-exclude-end:config-backup-sync
    return `
<section id="ag-ns-root" class="ag-ns-page" aria-label="Context Viewer 设置" data-i18n-aria="ns.settings.aria" data-ag-ns-view="flat" data-ag-ns-flat-active="panel">
  <header id="ag-ns-header-hub" class="ag-ns-header">
    <div class="ag-ns-title-wrap">
      <h1 id="ag-ns-title" class="ag-ns-title">Context Viewer</h1>
      <p id="ag-ns-subtitle" class="ag-ns-subtitle" data-i18n="hostSettings.subtitle">按功能分类浏览插件设置，或通过左侧搜索框直达任意开关与参数</p>
    </div>` + (resolveQuickPortalHelper()?.buildQuickPortalSettingsBarHtml?.() || '') + `
  </header>

  <div class="ag-ns-flat-tabs-sticky">
  <nav id="ag-ns-flat-tabs" class="ag-ns-flat-tabs" role="tablist" aria-label="Context Viewer 设置分类" data-i18n-aria="ns.flatTabs.aria">
    <span class="ag-ns-glass-pill ag-glisse-thumb" aria-hidden="true"><span class="ag-ns-glass-pill-sheen"></span></span>
    <button type="button" id="ag-ns-flat-tab-panel" class="ag-ns-flat-tab is-active" role="tab" aria-selected="true" data-ag-ns-flat-trigger="panel" data-i18n="ns.flatTab.panel">面板与顶栏</button>
    <button type="button" id="ag-ns-flat-tab-sidebar" class="ag-ns-flat-tab" role="tab" aria-selected="false" data-ag-ns-flat-trigger="sidebar" data-i18n="ns.flatTab.sidebar">侧栏与对话</button>
    <button type="button" id="ag-ns-flat-tab-visual" class="ag-ns-flat-tab" role="tab" aria-selected="false" data-ag-ns-flat-trigger="visual" data-i18n="ns.flatTab.visual">视觉与预测</button>
    <button type="button" id="ag-ns-flat-tab-kernel" class="ag-ns-flat-tab" role="tab" aria-selected="false" data-ag-ns-flat-trigger="kernel" data-i18n="ns.flatTab.kernel">压缩与内核</button>
    <button type="button" id="ag-ns-flat-tab-about" class="ag-ns-flat-tab" role="tab" aria-selected="false" data-ag-ns-flat-trigger="about" data-i18n="ns.flatTab.about">语言与关于</button>
    <span class="ag-glisse-lens" aria-hidden="true"><span class="ag-glisse-rim"></span></span>
  </nav>
  </div>

  <div id="ag-ns-subpage-bar" class="ag-ns-subpage-bar" hidden>
    <div class="ag-ns-subpage-nav">
      <button type="button" id="ag-ns-btn-back-hub" class="ag-ns-back-btn" data-ag-ns-back-hub="true">
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 3.5 6 8l4.5 4.5"/></svg>
        <span data-i18n="ns.cat.back">返回 Context Viewer</span>
      </button>
      <span id="ag-ns-breadcrumb" class="ag-ns-breadcrumb">Context Viewer</span>
    </div>
    <h1 id="ag-ns-subpage-title" class="ag-ns-title">Context Viewer</h1>
  </div>

  <!-- 兼容占位目录（主视图已采用顶部扁平分段标签原地直出开关） -->
  <div id="ag-ns-hub" class="ag-ns-hub" hidden>
    <div id="ag-ns-hub-list" class="ag-ns-hub-list" role="list">
      <button type="button" id="ag-ns-cat-appearance" class="ag-ns-hub-item" data-ag-ns-cat="about" role="listitem"><span class="ag-ns-hub-item-title" data-i18n="ns.flatTab.about">语言与关于</span></button>
      <button type="button" id="ag-ns-cat-topbar" class="ag-ns-hub-item" data-ag-ns-cat="panel" role="listitem"><span class="ag-ns-hub-item-title" data-i18n="ns.flatTab.panel">面板与顶栏</span></button>
      <button type="button" id="ag-ns-cat-session" class="ag-ns-hub-item" data-ag-ns-cat="sidebar" role="listitem"><span class="ag-ns-hub-item-title" data-i18n="ns.flatTab.sidebar">侧栏与对话</span></button>
      <button type="button" id="ag-ns-cat-bottombar" class="ag-ns-hub-item" data-ag-ns-cat="sidebar" role="listitem"><span class="ag-ns-hub-item-title" data-i18n="ns.flatTab.sidebar">侧栏与对话</span></button>
      <button type="button" id="ag-ns-cat-accounts" class="ag-ns-hub-item" data-ag-ns-cat="sidebar" role="listitem"><span class="ag-ns-hub-item-title" data-i18n="ns.cat.accounts.title">账号与额度</span></button>
      <button type="button" id="ag-ns-cat-compaction" class="ag-ns-hub-item" data-ag-ns-cat="kernel" role="listitem"><span class="ag-ns-hub-item-title" data-i18n="ns.flatTab.kernel">压缩与内核</span></button>
      <button type="button" id="ag-ns-cat-models" class="ag-ns-hub-item" data-ag-ns-cat="models" role="listitem"><span class="ag-ns-hub-item-title" data-i18n="modelsPage.navLabel">模型提供方</span></button>
      <button type="button" id="ag-ns-cat-glow" class="ag-ns-hub-item" data-ag-ns-cat="visual" role="listitem"><span class="ag-ns-hub-item-title" data-i18n="ns.cat.glow.title">输入框流光</span></button>
      <button type="button" id="ag-ns-cat-network" class="ag-ns-hub-item" data-ag-ns-cat="kernel" role="listitem"><span class="ag-ns-hub-item-title" data-i18n="ns.cat.network.title">网络与代理</span></button>
      <button type="button" id="ag-ns-cat-updates" class="ag-ns-hub-item" data-ag-ns-cat="about" role="listitem"><span class="ag-ns-hub-item-title" data-i18n="ns.cat.updates.title">更新与诊断</span></button>
    </div>
  </div>

  <!-- 视觉与预测：输入框流光直达控制卡 -->
  <div id="ag-ns-sec-composer-glow-inline" class="ag-ns-group" data-ag-ns-subpage="appearance" data-ag-ns-flat-tab="visual" hidden>
    <h2 class="ag-ns-group-title" data-i18n="composerGlow.navLabel">输入框流光</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-composer-glow-inline" class="ag-ns-shortcut-row is-switch-row" data-switch-row="composerGlowEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-composerGlowEnabled" class="ag-ns-row-title" data-i18n="composerGlow.enabled.title">开启输入框流光边框</div>
          <div id="ag-ns-desc-composerGlowEnabled" class="ag-ns-row-desc" data-i18n="ns.cat.glow.desc">聊天输入框边缘四色流光、样式、触发时机、流动速度、色彩预设与高级光学参数</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-btn-open-composer-glow-tuning" class="ag-ns-btn" data-ag-ns-cat="composer-glow" data-i18n="ns.flat.openGlowTuning">参数调优</button>
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-composerGlowEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="composerGlowEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-composerGlowEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="composerGlowEnabled" aria-labelledby="ag-ns-title-composerGlowEnabled" aria-describedby="ag-ns-desc-composerGlowEnabled"></button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 语言与关于：外观与主题 -->
  <div id="ag-ns-sec-appearance" class="ag-ns-group" data-section-id="ui-slim-prefs-card" data-ag-ns-subpage="appearance" data-ag-ns-flat-tab="about" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.group.appearance">外观与主题</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-theme-mode" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="ns.themeMode.title">插件与客户端主题</div>
          <div id="ag-ns-theme-desc" class="ag-ns-row-desc" data-i18n="ns.themeMode.desc">选择浅色或深色将同步整个 Antigravity 客户端，选择跟随宿主则还原宿主控制</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-theme-orb" class="ag-ns-theme-orb" data-ag-ns-action="toggleThemeOrb" data-theme-state="light" aria-pressed="false" aria-label="切换浅色与深色" data-i18n-aria="ns.themeOrb.aria" title="切换浅色与深色" data-i18n-title="ns.themeOrb.aria">
            <svg class="ag-ns-theme-orb-sun" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M18.7 5.3L17 7M7 17l-1.7 1.7"/></svg>
            <svg class="ag-ns-theme-orb-moon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.2 14.3A8.4 8.4 0 0 1 9.7 3.8 8.4 8.4 0 1 0 20.2 14.3z"/></svg>
            <span class="ag-ns-theme-particles" aria-hidden="true"></span>
          </button>
          <div class="ag-ns-seg" role="radiogroup" data-ag-ns-seg="themeMode">
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="auto" data-i18n="ns.themeMode.auto">跟随宿主</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="light" data-i18n="ns.themeMode.light">浅色</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="dark" data-i18n="ns.themeMode.dark">深色</button>
          </div>
        </div>
      </div>` + (resolveStarBadgeHelper()?.buildFounderThemeRowHtml?.() || '') + `

      <div id="ag-ns-row-show-topbar-theme-switch" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-showTopbarThemeSwitch" class="ag-ns-row-title">左上角明暗主题切换</div>
          <div id="ag-ns-desc-showTopbarThemeSwitch" class="ag-ns-row-desc">在窗口左上角菜单栏显示浅色、自动、深色快捷切换开关，关闭后隐藏该入口</div>
        </div>
        <div class="ag-ns-control">
          <span id="ag-ns-status-showTopbarThemeSwitch" class="ag-ns-switch-state" data-ag-ns-sw-status="showTopbarThemeSwitch" hidden></span>
          <button type="button" id="ag-ns-sw-showTopbarThemeSwitch" class="ag-ns-switch" role="switch" aria-checked="true" aria-labelledby="ag-ns-title-showTopbarThemeSwitch" aria-describedby="ag-ns-desc-showTopbarThemeSwitch" data-ag-ns-switch="showTopbarThemeSwitch"></button>
        </div>
      </div>

      <div id="ag-ns-row-cli-icon-color" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-cliIconColorMode" class="ag-ns-row-title">CLI 图标颜色</div>
          <div id="ag-ns-desc-cliIconColorMode" class="ag-ns-row-desc">自定义右上角终端入口图标配色，支持跟随客户端强调色、单色或调色板自选</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-cliIconColorMode" aria-describedby="ag-ns-desc-cliIconColorMode" data-ag-ns-seg="cliIconColorMode">
            <button type="button" id="ag-ns-btn-cli-color-accent" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="accent" data-value="accent">跟随强调色</button>
            <button type="button" id="ag-ns-btn-cli-color-mono" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="mono" data-value="mono">纯白或中性单色</button>
            <button type="button" id="ag-ns-btn-cli-color-custom" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="custom" data-value="custom">自定义颜色</button>
          </div>
          <div id="ag-ns-cli-custom-swatch-wrap" class="ag-ns-color-item" data-ag-ns-color-pick="cliIcon" hidden style="padding:4px 8px;min-height:30px;gap:8px;cursor:pointer;">
            <span class="ag-ns-color-hex" data-ag-ns-color-hex="cliIcon">#3274F6</span>
            <input type="color" class="ag-ns-color-input" data-ag-ns-color="cliIcon" value="#3274f6" tabindex="-1" aria-hidden="true" />
            <button type="button" id="ag-ns-swatch-cliIcon" class="ag-ns-color-swatch-btn" data-ag-ns-swatch="cliIcon" aria-labelledby="ag-ns-title-cliIconColorMode"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-custom-colors" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="ns.colors.title">指标与背景颜色自定义</div>
          <div class="ag-ns-row-desc" data-i18n="ns.colors.desc">自定义面板背景、上下文圆环、速率与 Token 色值</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-toggle-colors" class="ag-ns-btn" aria-expanded="false" aria-controls="ag-ns-colors-body">
            <span id="ag-ns-toggle-colors-label" data-i18n="ns.colors.expand">展开设置</span>
            <svg class="ag-ns-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
      </div>

      <div id="ag-ns-colors-body" class="ag-ns-collapse-body" hidden>
        <div class="ag-ns-color-grid">
          <div class="ag-ns-color-item" data-ag-ns-color-pick="panelBg">
            <span class="ag-ns-color-meta">
              <span id="ag-ns-color-name-panelBg" class="ag-ns-color-name" data-i18n="ns.colors.panelBg">面板背景</span>
              <span class="ag-ns-color-hex" data-ag-ns-color-hex="panelBg">#181818</span>
            </span>
            <input type="color" class="ag-ns-color-input" data-ag-ns-color="panelBg" value="#181818" tabindex="-1" aria-hidden="true" />
            <button type="button" class="ag-ns-color-swatch-btn" data-ag-ns-swatch="panelBg" aria-labelledby="ag-ns-color-name-panelBg"></button>
          </div>
          <div class="ag-ns-color-item" data-ag-ns-color-pick="ringUsed">
            <span class="ag-ns-color-meta">
              <span id="ag-ns-color-name-ringUsed" class="ag-ns-color-name" data-i18n="settings.colors.ringUsed">圆环已用部分</span>
              <span class="ag-ns-color-hex" data-ag-ns-color-hex="ringUsed">#E6E6EB</span>
            </span>
            <input type="color" class="ag-ns-color-input" data-ag-ns-color="ringUsed" value="#e6e6eb" tabindex="-1" aria-hidden="true" />
            <button type="button" class="ag-ns-color-swatch-btn" data-ag-ns-swatch="ringUsed" aria-labelledby="ag-ns-color-name-ringUsed"></button>
          </div>
          <div class="ag-ns-color-item" data-ag-ns-color-pick="ringTrack">
            <span class="ag-ns-color-meta">
              <span id="ag-ns-color-name-ringTrack" class="ag-ns-color-name" data-i18n="settings.colors.ringTrack">圆环轨道</span>
              <span class="ag-ns-color-hex" data-ag-ns-color-hex="ringTrack">#52525B</span>
            </span>
            <input type="color" class="ag-ns-color-input" data-ag-ns-color="ringTrack" value="#52525b" tabindex="-1" aria-hidden="true" />
            <button type="button" class="ag-ns-color-swatch-btn" data-ag-ns-swatch="ringTrack" aria-labelledby="ag-ns-color-name-ringTrack"></button>
          </div>
          <div class="ag-ns-color-item" data-ag-ns-color-pick="contextText">
            <span class="ag-ns-color-meta">
              <span id="ag-ns-color-name-contextText" class="ag-ns-color-name" data-i18n="settings.colors.contextText">上下文用量文字</span>
              <span class="ag-ns-color-hex" data-ag-ns-color-hex="contextText">#ECECEF</span>
            </span>
            <input type="color" class="ag-ns-color-input" data-ag-ns-color="contextText" value="#ececef" tabindex="-1" aria-hidden="true" />
            <button type="button" class="ag-ns-color-swatch-btn" data-ag-ns-swatch="contextText" aria-labelledby="ag-ns-color-name-contextText"></button>
          </div>
          <div class="ag-ns-color-item" data-ag-ns-color-pick="speedText">
            <span class="ag-ns-color-meta">
              <span id="ag-ns-color-name-speedText" class="ag-ns-color-name" data-i18n="settings.colors.speedText">输出速度</span>
              <span class="ag-ns-color-hex" data-ag-ns-color-hex="speedText">#38BDF8</span>
            </span>
            <input type="color" class="ag-ns-color-input" data-ag-ns-color="speedText" value="#38bdf8" tabindex="-1" aria-hidden="true" />
            <button type="button" class="ag-ns-color-swatch-btn" data-ag-ns-swatch="speedText" aria-labelledby="ag-ns-color-name-speedText"></button>
          </div>
          <div class="ag-ns-color-item" data-ag-ns-color-pick="tokenTotal">
            <span class="ag-ns-color-meta">
              <span id="ag-ns-color-name-tokenTotal" class="ag-ns-color-name" data-i18n="settings.colors.tokenTotal">累计 token 用量</span>
              <span class="ag-ns-color-hex" data-ag-ns-color-hex="tokenTotal">#3274F6</span>
            </span>
            <input type="color" class="ag-ns-color-input" data-ag-ns-color="tokenTotal" value="#3274f6" tabindex="-1" aria-hidden="true" />
            <button type="button" class="ag-ns-color-swatch-btn" data-ag-ns-swatch="tokenTotal" aria-labelledby="ag-ns-color-name-tokenTotal"></button>
          </div>
          <div class="ag-ns-color-item" data-ag-ns-color-pick="tokenAccent">
            <span class="ag-ns-color-meta">
              <span id="ag-ns-color-name-tokenAccent" class="ag-ns-color-name" data-i18n="settings.colors.tokenAccent">其他 token 指标</span>
              <span class="ag-ns-color-hex" data-ag-ns-color-hex="tokenAccent">#38BDF8</span>
            </span>
            <input type="color" class="ag-ns-color-input" data-ag-ns-color="tokenAccent" value="#38bdf8" tabindex="-1" aria-hidden="true" />
            <button type="button" class="ag-ns-color-swatch-btn" data-ag-ns-swatch="tokenAccent" aria-labelledby="ag-ns-color-name-tokenAccent"></button>
          </div>
        </div>
        <div class="ag-ns-color-actions">
          <button type="button" id="ag-ns-reset-colors" class="ag-ns-btn" data-i18n="settings.colors.resetAll">全部恢复跟随主题</button>
        </div>
      </div>
    </div>` + (resolveStarBadgeHelper()?.buildStarBadgeSettingsCardHtml?.() || '') + `
  </div>
` + (resolveTypingPredictionFxHelper()?.buildTypingPredictionSettingsHtml?.() || '') + (resolveDynamicBgHelper()?.buildDynamicBgSettingsHtml?.() || '') + `

  <!-- 面板与顶栏：顶栏 -->
  <div id="ag-ns-sec-topbar" class="ag-ns-group" data-group-area="topbar" data-ag-ns-subpage="topbar" data-ag-ns-flat-tab="panel">
    <h2 class="ag-ns-group-title" data-i18n="ns.group.topbar">顶栏</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-topbar-usage-style" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-topbarUsageStyle" class="ag-ns-row-title">右上角用量呈现</div>
          <div id="ag-ns-desc-topbarUsageStyle" class="ag-ns-row-desc">在五槽位图标胶囊与经典数字条间直接切换 · 经典条展示额度、上下文、速率、总量与 CLI</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-topbarUsageStyle" aria-describedby="ag-ns-desc-topbarUsageStyle" data-ag-ns-seg="topbarUsageStyle">
            <button type="button" id="ag-ns-btn-topbar-usage-capsule" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="capsule" data-value="capsule">五槽位胶囊</button>
            <button type="button" id="ag-ns-btn-topbar-usage-classic" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="classic" data-value="classic">经典数字条</button>
            <button type="button" id="ag-ns-btn-topbar-usage-off" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="off" data-value="off">隐藏</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-capsule-metric-font-size" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-capsuleMetricFontSize" class="ag-ns-row-title" data-i18n="ns.capsuleFontSize.title">五槽位胶囊读数字号</div>
          <div id="ag-ns-desc-capsuleMetricFontSize" class="ag-ns-row-desc" data-i18n="ns.capsuleFontSize.desc">独立调节五槽位胶囊中生成速度（tok/s）与首字等待时间（TTFT）的实际像素字号（8–14px），保留图标在上、数字在下，不影响底栏与回复尾标</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-px-control">
            <div id="ag-ns-capsule-font-preview" class="ag-ns-px-preview" aria-labelledby="ag-ns-title-capsuleMetricFontSize" style="--ag-ns-cap-preview-px: 10px;">
              <span class="ag-ns-px-preview-slot">
                <span class="ag-ns-px-preview-icon" aria-hidden="true">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17a8 8 0 1 1 14 0"/><path d="M12 13l4-4"/></svg>
                </span>
                <span id="ag-ns-cap-preview-speed" class="ag-ns-px-preview-val">84 tok/s</span>
              </span>
              <span class="ag-ns-px-preview-slot">
                <span class="ag-ns-px-preview-icon" aria-hidden="true">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h12"/><path d="M6 22h12"/><path d="M7 2v4l5 6-5 6v4"/><path d="M17 2v4l-5 6 5 6v4"/></svg>
                </span>
                <span id="ag-ns-cap-preview-ttft" class="ag-ns-px-preview-val">1.2s</span>
              </span>
            </div>
            <div class="ag-ns-px-stepper" role="group" aria-labelledby="ag-ns-title-capsuleMetricFontSize">
              <button type="button" id="ag-ns-btn-capsule-font-dec" class="ag-ns-px-step-btn" aria-label="-" aria-describedby="ag-ns-title-capsuleMetricFontSize">−</button>
              <input type="number" id="ag-ns-input-capsuleMetricFontSize" class="ag-ns-px-input" min="8" max="14" step="1" value="10" aria-labelledby="ag-ns-title-capsuleMetricFontSize" />
              <span class="ag-ns-px-unit">px</span>
              <button type="button" id="ag-ns-btn-capsule-font-inc" class="ag-ns-px-step-btn" aria-label="+" aria-describedby="ag-ns-title-capsuleMetricFontSize">+</button>
            </div>
            <button type="button" id="ag-ns-btn-capsule-font-reset" class="ag-ns-btn">恢复默认</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-radial-topbar" class="ag-ns-row is-switch-row" data-switch-row="radialTopbar">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-radialTopbar" class="ag-ns-row-title" data-i18n="settings.radial.topbar.title">顶栏径向展开</div>
          <div id="ag-ns-radialTopbar-desc" class="ag-ns-row-desc" data-i18n="ns.radialTopbar.desc">点击顶栏上下文圆环原地收缩为正圆并向下展开 180° 扇形</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-radialTopbar" class="ag-ns-switch-state" data-ag-ns-sw-status="radialTopbar" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-radialTopbar" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="radialTopbar" aria-labelledby="ag-ns-title-radialTopbar" aria-describedby="ag-ns-radialTopbar-desc"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-classic-topbar-show-quota" class="ag-ns-row is-switch-row" data-switch-row="classicTopbarShowQuota">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-classicTopbarShowQuota" class="ag-ns-row-title">经典顶栏显示额度环</div>
          <div id="ag-ns-desc-classicTopbarShowQuota" class="ag-ns-row-desc">在经典数字条中显示账号剩余额度圆环与时间窗口，关闭后隐藏该项</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-classicTopbarShowQuota" class="ag-ns-switch-state" data-ag-ns-sw-status="classicTopbarShowQuota" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-classicTopbarShowQuota" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="classicTopbarShowQuota" aria-labelledby="ag-ns-title-classicTopbarShowQuota" aria-describedby="ag-ns-desc-classicTopbarShowQuota"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-classic-topbar-show-context" class="ag-ns-row is-switch-row" data-switch-row="classicTopbarShowContext">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-classicTopbarShowContext" class="ag-ns-row-title">经典顶栏显示上下文环</div>
          <div id="ag-ns-desc-classicTopbarShowContext" class="ag-ns-row-desc">在经典数字条中显示当前会话上下文占用圆环与百分比，关闭后隐藏该项</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-classicTopbarShowContext" class="ag-ns-switch-state" data-ag-ns-sw-status="classicTopbarShowContext" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-classicTopbarShowContext" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="classicTopbarShowContext" aria-labelledby="ag-ns-title-classicTopbarShowContext" aria-describedby="ag-ns-desc-classicTopbarShowContext"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-classic-topbar-show-speed" class="ag-ns-row is-switch-row" data-switch-row="classicTopbarShowSpeed">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-classicTopbarShowSpeed" class="ag-ns-row-title">经典顶栏显示生成速率</div>
          <div id="ag-ns-desc-classicTopbarShowSpeed" class="ag-ns-row-desc">在经典数字条中显示当前会话输出速度与等待沙漏图标，关闭后隐藏该项</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-classicTopbarShowSpeed" class="ag-ns-switch-state" data-ag-ns-sw-status="classicTopbarShowSpeed" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-classicTopbarShowSpeed" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="classicTopbarShowSpeed" aria-labelledby="ag-ns-title-classicTopbarShowSpeed" aria-describedby="ag-ns-desc-classicTopbarShowSpeed"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-classic-topbar-show-tokens" class="ag-ns-row is-switch-row" data-switch-row="classicTopbarShowTokens">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-classicTopbarShowTokens" class="ag-ns-row-title">经典顶栏显示累计 Token</div>
          <div id="ag-ns-desc-classicTopbarShowTokens" class="ag-ns-row-desc">在经典数字条中显示累计 Token 用量汇总入口，关闭后隐藏该项</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-classicTopbarShowTokens" class="ag-ns-switch-state" data-ag-ns-sw-status="classicTopbarShowTokens" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-classicTopbarShowTokens" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="classicTopbarShowTokens" aria-labelledby="ag-ns-title-classicTopbarShowTokens" aria-describedby="ag-ns-desc-classicTopbarShowTokens"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-classic-topbar-show-cli" class="ag-ns-row is-switch-row" data-switch-row="classicTopbarShowCli">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-classicTopbarShowCli" class="ag-ns-row-title">经典顶栏显示 CLI 入口</div>
          <div id="ag-ns-desc-classicTopbarShowCli" class="ag-ns-row-desc">在经典数字条中显示快速启动 CLI 终端的按钮，关闭后隐藏该项</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-classicTopbarShowCli" class="ag-ns-switch-state" data-ag-ns-sw-status="classicTopbarShowCli" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-classicTopbarShowCli" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="classicTopbarShowCli" aria-labelledby="ag-ns-title-classicTopbarShowCli" aria-describedby="ag-ns-desc-classicTopbarShowCli"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-topbar-overview-mode-toggle-enabled" class="ag-ns-row is-switch-row" data-switch-row="topbarOverviewModeToggleEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-topbarOverviewModeToggleEnabled" class="ag-ns-row-title">顶栏显示精简/完整模式切换图标</div>
          <div id="ag-ns-desc-topbarOverviewModeToggleEnabled" class="ag-ns-row-desc">在标题栏右上角显示精简模式与完整模式的切换按钮，关闭后仍可在设置或命令面板切换</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-topbarOverviewModeToggleEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="topbarOverviewModeToggleEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-topbarOverviewModeToggleEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="topbarOverviewModeToggleEnabled" aria-labelledby="ag-ns-title-topbarOverviewModeToggleEnabled" aria-describedby="ag-ns-desc-topbarOverviewModeToggleEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-topbar-storage-badge-enabled" class="ag-ns-row is-switch-row" data-switch-row="topbarStorageBadgeEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-topbarStorageBadgeEnabled" class="ag-ns-row-title">顶栏显示会话存储占用</div>
          <div id="ag-ns-desc-topbarStorageBadgeEnabled" class="ag-ns-row-desc">在会话标题栏显示当前会话本地磁盘占用胶囊与明细浮卡，关闭后隐藏该入口</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-topbarStorageBadgeEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="topbarStorageBadgeEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-topbarStorageBadgeEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="topbarStorageBadgeEnabled" aria-labelledby="ag-ns-title-topbarStorageBadgeEnabled" aria-describedby="ag-ns-desc-topbarStorageBadgeEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-recent-enabled" class="ag-ns-row is-switch-row" data-switch-row="sidebarRecentEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarRecentEnabled" class="ag-ns-row-title">侧栏显示「最近会话」分区</div>
          <div id="ag-ns-desc-sidebarRecentEnabled" class="ag-ns-row-desc">在已置顶上方展示固定数量滑窗，自动淘汰较早会话且不触碰系统置顶</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sidebarRecentEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="sidebarRecentEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sidebarRecentEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="sidebarRecentEnabled" aria-labelledby="ag-ns-title-sidebarRecentEnabled" aria-describedby="ag-ns-desc-sidebarRecentEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-recent-limit" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarRecentLimit" class="ag-ns-row-title">最近会话最多显示数量</div>
          <div id="ag-ns-desc-sidebarRecentLimit" class="ag-ns-row-desc">超出该数量的较早会话自动滑出窗口，默认 5 条（范围 1 至 30 条）</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-px-control">
            <div class="ag-ns-px-stepper" role="group" aria-labelledby="ag-ns-title-sidebarRecentLimit">
              <button type="button" id="ag-ns-btn-sidebar-recent-dec" class="ag-ns-px-step-btn" aria-label="-">−</button>
              <input type="number" id="ag-ns-input-sidebarRecentLimit" class="ag-ns-px-input" min="1" max="30" step="1" value="5" aria-labelledby="ag-ns-title-sidebarRecentLimit" />
              <span id="ag-ns-unit-sidebarRecentLimit" class="ag-ns-px-unit">条</span>
              <button type="button" id="ag-ns-btn-sidebar-recent-inc" class="ag-ns-px-step-btn" aria-label="+">+</button>
            </div>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-recent-sort-by" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarRecentSortBy" class="ag-ns-row-title">最近会话排序口径</div>
          <div id="ag-ns-desc-sidebarRecentSortBy" class="ag-ns-row-desc">按最近活跃、最新创建或状态优先级动态排序</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-sidebarRecentSortBy" aria-describedby="ag-ns-desc-sidebarRecentSortBy" data-ag-ns-seg="sidebarRecentSortBy">
            <button type="button" id="ag-ns-btn-recent-sort-last-active" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="last_active" data-value="last_active">最近活跃</button>
            <button type="button" id="ag-ns-btn-recent-sort-created-at" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="created_at" data-value="created_at">最新创建</button>
            <button type="button" id="ag-ns-btn-recent-sort-status-priority" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="status_priority" data-value="status_priority">状态优先</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-recent-scope" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarRecentScope" class="ag-ns-row-title">最近会话覆盖范围</div>
          <div id="ag-ns-desc-sidebarRecentScope" class="ag-ns-row-desc">跨全部项目聚合，或仅展示当前工作区项目</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-sidebarRecentScope" aria-describedby="ag-ns-desc-sidebarRecentScope" data-ag-ns-seg="sidebarRecentScope">
            <button type="button" id="ag-ns-btn-recent-scope-all" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="all" data-value="all">全部项目</button>
            <button type="button" id="ag-ns-btn-recent-scope-current" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="current_project" data-value="current_project">仅当前项目</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-recent-sync-filter-limit" class="ag-ns-row is-switch-row" data-switch-row="sidebarRecentSyncFilterLimit">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarRecentSyncFilterLimit" class="ag-ns-row-title">状态筛选同步截断前 N 条</div>
          <div id="ag-ns-desc-sidebarRecentSyncFilterLimit" class="ag-ns-row-desc">激活顶部状态筛选条时自动启用「最近 N 条」截断，默认关闭</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sidebarRecentSyncFilterLimit" class="ag-ns-switch-state" data-ag-ns-sw-status="sidebarRecentSyncFilterLimit" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sidebarRecentSyncFilterLimit" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="sidebarRecentSyncFilterLimit" aria-labelledby="ag-ns-title-sidebarRecentSyncFilterLimit" aria-describedby="ag-ns-desc-sidebarRecentSyncFilterLimit"></button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 视觉与预测：视图与状态装饰 -->
  <div id="ag-ns-sec-visual-overlays" class="ag-ns-group" data-group-area="session" data-ag-ns-subpage="session" data-ag-ns-flat-tab="visual" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.group.visualOverlays">视图与状态装饰</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-session-four-views-enabled" class="ag-ns-row is-switch-row" data-switch-row="sessionFourViewsEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sessionFourViewsEnabled" class="ag-ns-row-title">会话内检视视图</div>
          <div id="ag-ns-desc-sessionFourViewsEnabled" class="ag-ns-row-desc">在主会话标题下方显示对话、时间线、完整工作台与 Swarm 页签，关闭后完全回到原生界面</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sessionFourViewsEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="sessionFourViewsEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sessionFourViewsEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="sessionFourViewsEnabled" aria-labelledby="ag-ns-title-sessionFourViewsEnabled" aria-describedby="ag-ns-desc-sessionFourViewsEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-session-status-pill-enabled" class="ag-ns-row is-switch-row" data-switch-row="sessionStatusPillEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sessionStatusPillEnabled" class="ag-ns-row-title">会话状态胶囊</div>
          <div id="ag-ns-desc-sessionStatusPillEnabled" class="ag-ns-row-desc">在会话标题右侧显示状态胶囊与一键归档菜单，仅限会话页展示</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sessionStatusPillEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="sessionStatusPillEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sessionStatusPillEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="sessionStatusPillEnabled" aria-labelledby="ag-ns-title-sessionStatusPillEnabled" aria-describedby="ag-ns-desc-sessionStatusPillEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-session-status-pill-lang" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sessionStatusPillLang" class="ag-ns-row-title">状态胶囊语言</div>
          <div id="ag-ns-desc-sessionStatusPillLang" class="ag-ns-row-desc">选择状态胶囊标签语言，支持跟随插件语言或强制中英文</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-sessionStatusPillLang" aria-describedby="ag-ns-desc-sessionStatusPillLang" data-ag-ns-seg="sessionStatusPillLang">
            <button type="button" id="ag-ns-btn-status-pill-lang-auto" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="auto" data-value="auto">跟随插件</button>
            <button type="button" id="ag-ns-btn-status-pill-lang-zh" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="zh" data-value="zh">中文</button>
            <button type="button" id="ag-ns-btn-status-pill-lang-en" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="en" data-value="en">English</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-status-icon-enabled" class="ag-ns-row is-switch-row" data-switch-row="sidebarStatusIconEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarStatusIconEnabled" class="ag-ns-row-title">侧栏显示会话状态图标</div>
          <div id="ag-ns-desc-sidebarStatusIconEnabled" class="ag-ns-row-desc">在左侧会话标题左侧常驻显示对应状态的动态图标，关闭后立即移除</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sidebarStatusIconEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="sidebarStatusIconEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sidebarStatusIconEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="sidebarStatusIconEnabled" aria-labelledby="ag-ns-title-sidebarStatusIconEnabled" aria-describedby="ag-ns-desc-sidebarStatusIconEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-status-reserve-space" class="ag-ns-row is-switch-row" data-switch-row="sidebarStatusReserveSpace">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarStatusReserveSpace" class="ag-ns-row-title">未设状态保留对齐空位</div>
          <div id="ag-ns-desc-sidebarStatusReserveSpace" class="ag-ns-row-desc">为未设置状态的会话保留图标宽度占位，使侧栏标题左边缘对齐</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sidebarStatusReserveSpace" class="ag-ns-switch-state" data-ag-ns-sw-status="sidebarStatusReserveSpace" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sidebarStatusReserveSpace" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="sidebarStatusReserveSpace" aria-labelledby="ag-ns-title-sidebarStatusReserveSpace" aria-describedby="ag-ns-desc-sidebarStatusReserveSpace"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-status-filter-bar-enabled" class="ag-ns-row is-switch-row" data-switch-row="sidebarStatusFilterBarEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarStatusFilterBarEnabled" class="ag-ns-row-title">侧栏显示状态筛选条</div>
          <div id="ag-ns-desc-sidebarStatusFilterBarEnabled" class="ag-ns-row-desc">在已置顶分组上方显示各状态计数与待我处理筛选胶囊，支持多选过滤</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sidebarStatusFilterBarEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="sidebarStatusFilterBarEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sidebarStatusFilterBarEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="sidebarStatusFilterBarEnabled" aria-labelledby="ag-ns-title-sidebarStatusFilterBarEnabled" aria-describedby="ag-ns-desc-sidebarStatusFilterBarEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-status-remember-filter" class="ag-ns-row is-switch-row" data-switch-row="sidebarStatusRememberFilter">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarStatusRememberFilter" class="ag-ns-row-title">记住侧栏状态筛选</div>
          <div id="ag-ns-desc-sidebarStatusRememberFilter" class="ag-ns-row-desc">重启客户端后保留上次激活的侧栏状态筛选条件，默认关闭</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sidebarStatusRememberFilter" class="ag-ns-switch-state" data-ag-ns-sw-status="sidebarStatusRememberFilter" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sidebarStatusRememberFilter" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="sidebarStatusRememberFilter" aria-labelledby="ag-ns-title-sidebarStatusRememberFilter" aria-describedby="ag-ns-desc-sidebarStatusRememberFilter"></button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 侧栏与对话：高频生产力功能 -->
  <div id="ag-ns-sec-session" class="ag-ns-group" data-group-area="session" data-ag-ns-subpage="session" data-ag-ns-flat-tab="sidebar" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.flatTab.sidebar">侧栏与对话</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-profile-home-enabled" class="ag-ns-row is-switch-row" data-switch-row="profileHomeEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-profileHomeEnabled" class="ag-ns-row-title">个人 Token 用量主页</div>
          <div id="ag-ns-desc-profileHomeEnabled" class="ag-ns-row-desc">在主内容区提供独立个人用量主页与左起热力图，关闭后隐藏全部入口并移除页面</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-profileHomeEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="profileHomeEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-profileHomeEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="profileHomeEnabled" aria-labelledby="ag-ns-title-profileHomeEnabled" aria-describedby="ag-ns-desc-profileHomeEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-file-link-context-menu-enabled" class="ag-ns-row is-switch-row" data-switch-row="fileLinkContextMenuEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-fileLinkContextMenuEnabled" class="ag-ns-row-title">对话文件链接右键定位</div>
          <div id="ag-ns-desc-fileLinkContextMenuEnabled" class="ag-ns-row-desc">右键点击对话中的本地文件链接时提供安全打开、选择打开方式、文件夹定位与复制路径</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-fileLinkContextMenuEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="fileLinkContextMenuEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-fileLinkContextMenuEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="fileLinkContextMenuEnabled" aria-labelledby="ag-ns-title-fileLinkContextMenuEnabled" aria-describedby="ag-ns-desc-fileLinkContextMenuEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-ws-tree-ctx-menu" class="ag-ns-row is-switch-row" data-switch-row="workspaceFileTreeContextMenuEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-workspaceFileTreeContextMenuEnabled" class="ag-ns-row-title"></div>
          <div id="ag-ns-desc-workspaceFileTreeContextMenuEnabled" class="ag-ns-row-desc"></div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-workspaceFileTreeContextMenuEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="workspaceFileTreeContextMenuEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-workspaceFileTreeContextMenuEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="workspaceFileTreeContextMenuEnabled" aria-labelledby="ag-ns-title-workspaceFileTreeContextMenuEnabled" aria-describedby="ag-ns-desc-workspaceFileTreeContextMenuEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-aux-file-tabs" class="ag-ns-row is-switch-row" data-switch-row="auxFileTabsEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-auxFileTabsEnabled" class="ag-ns-row-title"></div>
          <div id="ag-ns-desc-auxFileTabsEnabled" class="ag-ns-row-desc"></div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-auxFileTabsEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="auxFileTabsEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-auxFileTabsEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="auxFileTabsEnabled" aria-labelledby="ag-ns-title-auxFileTabsEnabled" aria-describedby="ag-ns-desc-auxFileTabsEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-ws-tree-single-click-tab" class="ag-ns-row is-switch-row" data-switch-row="workspaceFileTreeSingleClickNewTab">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-workspaceFileTreeSingleClickNewTab" class="ag-ns-row-title"></div>
          <div id="ag-ns-desc-workspaceFileTreeSingleClickNewTab" class="ag-ns-row-desc"></div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-workspaceFileTreeSingleClickNewTab" class="ag-ns-switch-state" data-ag-ns-sw-status="workspaceFileTreeSingleClickNewTab" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-workspaceFileTreeSingleClickNewTab" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="workspaceFileTreeSingleClickNewTab" aria-labelledby="ag-ns-title-workspaceFileTreeSingleClickNewTab" aria-describedby="ag-ns-desc-workspaceFileTreeSingleClickNewTab"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-local-html-guard-enabled" class="ag-ns-row is-switch-row" data-switch-row="localHtmlGuardEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-localHtmlGuardEnabled" class="ag-ns-row-title">大体积本地 HTML 防卡死保护</div>
          <div id="ag-ns-desc-localHtmlGuardEnabled" class="ag-ns-row-desc">点击超大或压缩单行本地 HTML 文件时拦截内置源码预览，提示一键在外部浏览器打开</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-localHtmlGuardEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="localHtmlGuardEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-localHtmlGuardEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="localHtmlGuardEnabled" aria-labelledby="ag-ns-title-localHtmlGuardEnabled" aria-describedby="ag-ns-desc-localHtmlGuardEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-panel-rescue" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" id="ag-ns-panel-rescue-title">侧栏救援</div>
          <div class="ag-ns-row-desc" id="ag-ns-panel-rescue-desc"></div>
          <div class="ag-ns-row-desc" id="ag-ns-panel-rescue-status" role="status" aria-live="polite" hidden></div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-btn-panel-rescue" class="ag-ns-btn" aria-haspopup="dialog" aria-controls="ag-ns-panel-rescue-dialog">清除侧栏状态</button>
        </div>
      </div>
      <div id="ag-ns-row-panel-rescue-position" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-panelRescueButtonPosition" class="ag-ns-row-title"></div>
          <div id="ag-ns-desc-panelRescueButtonPosition" class="ag-ns-row-desc"></div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-panelRescueButtonPosition" aria-describedby="ag-ns-desc-panelRescueButtonPosition" data-ag-ns-seg="panelRescueButtonPosition">
            <button type="button" id="ag-ns-btn-rescue-pos-off" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="off" data-value="off"></button>
            <button type="button" id="ag-ns-btn-rescue-pos-sidebar-nav" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="sidebar-nav" data-value="sidebar-nav"></button>
            <button type="button" id="ag-ns-btn-rescue-pos-sidebar-bar" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="sidebar-panel-bar" data-value="sidebar-panel-bar"></button>
          </div>
        </div>
      </div>
      <dialog id="ag-ns-panel-rescue-dialog" class="ag-ac-modal-card" aria-labelledby="ag-ns-panel-rescue-question" aria-describedby="ag-ns-panel-rescue-risk">
        <h3 class="ag-ac-modal-title" id="ag-ns-panel-rescue-question"></h3>
        <p class="ag-ac-modal-body" id="ag-ns-panel-rescue-risk"></p>
        <div class="ag-ac-modal-actions">
          <button type="button" id="ag-ns-panel-rescue-cancel" class="ag-ns-btn" autofocus>取消</button>
          <button type="button" id="ag-ns-panel-rescue-apply" class="ag-ns-btn is-danger">确认清除</button>
        </div>
      </dialog>

      <div id="ag-ns-row-inline-media" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-inlineMediaMode" class="ag-ns-row-title" data-i18n="media.title">对话内直接渲染本地图片链接</div>
          <div id="ag-ns-desc-inlineMediaMode" class="ag-ns-row-desc" data-i18n="media.desc">折叠时只显示数量。展开后读取可见的本机图片，每张最多 20 MiB。</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-inlineMediaMode" aria-describedby="ag-ns-desc-inlineMediaMode" data-ag-ns-seg="inlineMediaMode">
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="expanded" data-value="expanded" data-i18n="media.expanded">展开</button>
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="collapsed" data-value="collapsed" data-i18n="media.collapsed">折叠</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="off" data-value="off" data-i18n="media.off">关闭</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-file-lightbox-enabled" class="ag-ns-row is-switch-row" data-switch-row="fileLightboxEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-fileLightboxEnabled" class="ag-ns-row-title" data-i18n="media.lightbox.title">启用图片与视频灯箱预览</div>
          <div id="ag-ns-desc-fileLightboxEnabled" class="ag-ns-row-desc" data-i18n="media.lightbox.desc">点击媒体链接、聊天附件或双击文件树图片视频时使用增强灯箱查看；关闭后完全放行宿主原生预览，独立于上方内联渲染设置。</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-fileLightboxEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="fileLightboxEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-fileLightboxEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="fileLightboxEnabled" aria-labelledby="ag-ns-title-fileLightboxEnabled" aria-describedby="ag-ns-desc-fileLightboxEnabled"></button>
          </div>
        </div>
      </div>
      <div id="ag-ns-row-question-nav-capsule-enabled" class="ag-ns-row is-switch-row" data-switch-row="questionNavCapsuleEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-questionNavCapsuleEnabled" class="ag-ns-row-title" data-i18n="settings.questionNavCapsule.title">显示提问导航悬浮条</div>
          <div id="ag-ns-desc-questionNavCapsuleEnabled" class="ag-ns-row-desc" data-i18n="settings.questionNavCapsule.desc">在聊天区右侧显示上一提问、下一提问和书签。关闭后仍可使用快捷键。</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-questionNavCapsuleEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="questionNavCapsuleEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-questionNavCapsuleEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="questionNavCapsuleEnabled" aria-labelledby="ag-ns-title-questionNavCapsuleEnabled" aria-describedby="ag-ns-desc-questionNavCapsuleEnabled"></button>
          </div>
        </div>
      </div>
      <div id="ag-ns-row-code-collapse-enabled" class="ag-ns-row is-switch-row" data-switch-row="codeCollapseEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-codeCollapseEnabled" class="ag-ns-row-title" data-i18n="settings.codeCollapse.title">长代码块自动折叠</div>
          <div id="ag-ns-desc-codeCollapseEnabled" class="ag-ns-row-desc" data-i18n="settings.codeCollapse.desc">聊天中超过设定行数的代码块自动折叠预览，底部提供展开与复制按钮，关闭后立即恢复原样</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-codeCollapseEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="codeCollapseEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-codeCollapseEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="codeCollapseEnabled" aria-labelledby="ag-ns-title-codeCollapseEnabled" aria-describedby="ag-ns-desc-codeCollapseEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-code-collapse-threshold" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-codeCollapseThreshold" class="ag-ns-row-title" data-i18n="settings.codeCollapse.thresholdTitle">代码块自动折叠行数</div>
          <div id="ag-ns-desc-codeCollapseThreshold" class="ag-ns-row-desc" data-i18n="settings.codeCollapse.thresholdDesc">超过此行数时自动折叠代码块，默认 12 行（范围 3 至 200 行）</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-px-control">
            <div class="ag-ns-px-stepper" role="group" aria-labelledby="ag-ns-title-codeCollapseThreshold">
              <button type="button" id="ag-ns-btn-code-collapse-dec" class="ag-ns-px-step-btn" aria-label="-">−</button>
              <input type="number" id="ag-ns-input-codeCollapseThreshold" class="ag-ns-px-input" min="3" max="200" step="1" value="12" aria-labelledby="ag-ns-title-codeCollapseThreshold" />
              <span class="ag-ns-px-unit" data-i18n="settings.codeCollapse.thresholdUnit">行</span>
              <button type="button" id="ag-ns-btn-code-collapse-inc" class="ag-ns-px-step-btn" aria-label="+">+</button>
            </div>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-code-block-quick-actions-enabled" class="ag-ns-row is-switch-row" data-switch-row="codeBlockQuickActionsEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-codeBlockQuickActionsEnabled" class="ag-ns-row-title" data-i18n="settings.codeBlockActions.title">代码块快捷操作按钮</div>
          <div id="ag-ns-desc-codeBlockQuickActionsEnabled" class="ag-ns-row-desc" data-i18n="settings.codeBlockActions.desc">在聊天代码块头部集成另存为与用默认编辑器打开图标，关闭后立即隐藏</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-codeBlockQuickActionsEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="codeBlockQuickActionsEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-codeBlockQuickActionsEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="codeBlockQuickActionsEnabled" aria-labelledby="ag-ns-title-codeBlockQuickActionsEnabled" aria-describedby="ag-ns-desc-codeBlockQuickActionsEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-turn-branch-enabled" class="ag-ns-row is-switch-row" data-switch-row="turnBranchEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-turnBranchEnabled" class="ag-ns-row-title">每轮消息分支到新聊天</div>
          <div id="ag-ns-desc-turnBranchEnabled" class="ag-ns-row-desc">在每轮消息工具栏注入分支菜单按钮，可将对话从指定轮次分支到新聊天，默认关闭</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-turnBranchEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="turnBranchEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-turnBranchEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="turnBranchEnabled" aria-labelledby="ag-ns-title-turnBranchEnabled" aria-describedby="ag-ns-desc-turnBranchEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-quick-pin-enabled" class="ag-ns-row is-switch-row" data-switch-row="sidebarQuickPinEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarQuickPinEnabled" class="ag-ns-row-title">侧栏会话快捷置顶小图钉</div>
          <div id="ag-ns-desc-sidebarQuickPinEnabled" class="ag-ns-row-desc">在左侧栏会话行旁显示快捷置顶小图钉按钮，关闭后完全保留宿主原生会话行</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sidebarQuickPinEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="sidebarQuickPinEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sidebarQuickPinEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="sidebarQuickPinEnabled" aria-labelledby="ag-ns-title-sidebarQuickPinEnabled" aria-describedby="ag-ns-desc-sidebarQuickPinEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-account-widget-enabled" class="ag-ns-row is-switch-row" data-switch-row="sidebarAccountWidgetEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarAccountWidgetEnabled" class="ag-ns-row-title">侧栏底部账号与额度快捷卡</div>
          <div id="ag-ns-desc-sidebarAccountWidgetEnabled" class="ag-ns-row-desc">在左侧栏底部展示账号额度与快速切号卡片，关闭后完全保留宿主原生底部账号条</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sidebarAccountWidgetEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="sidebarAccountWidgetEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sidebarAccountWidgetEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="sidebarAccountWidgetEnabled" aria-labelledby="ag-ns-title-sidebarAccountWidgetEnabled" aria-describedby="ag-ns-desc-sidebarAccountWidgetEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-community-entry-enabled" class="ag-ns-row is-switch-row" data-switch-row="sidebarCommunityEntryEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarCommunityEntryEnabled" class="ag-ns-row-title">侧栏显示社区讨论入口</div>
          <div id="ag-ns-desc-sidebarCommunityEntryEnabled" class="ag-ns-row-desc">在左侧主导航栏显示社区讨论入口，关闭后隐藏侧栏按钮但保留命令面板访问</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sidebarCommunityEntryEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="sidebarCommunityEntryEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sidebarCommunityEntryEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="sidebarCommunityEntryEnabled" aria-labelledby="ag-ns-title-sidebarCommunityEntryEnabled" aria-describedby="ag-ns-desc-sidebarCommunityEntryEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-batch-manage-enabled" class="ag-ns-row is-switch-row" data-switch-row="sidebarBatchManageEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarBatchManageEnabled" class="ag-ns-row-title">侧栏显示批量管理按钮</div>
          <div id="ag-ns-desc-sidebarBatchManageEnabled" class="ag-ns-row-desc">在左侧会话列表上方显示多选批量管理按钮，关闭后退出多选并隐藏该入口</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sidebarBatchManageEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="sidebarBatchManageEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sidebarBatchManageEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="sidebarBatchManageEnabled" aria-labelledby="ag-ns-title-sidebarBatchManageEnabled" aria-describedby="ag-ns-desc-sidebarBatchManageEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-storage-badge-enabled" class="ag-ns-row is-switch-row" data-switch-row="sidebarStorageBadgeEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarStorageBadgeEnabled" class="ag-ns-row-title">侧栏显示会话存储体积</div>
          <div id="ag-ns-desc-sidebarStorageBadgeEnabled" class="ag-ns-row-desc">在左侧每条会话行右侧显示本地磁盘占用大小，与顶栏存储开关同关时跳过启动扫盘</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-sidebarStorageBadgeEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="sidebarStorageBadgeEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-sidebarStorageBadgeEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="sidebarStorageBadgeEnabled" aria-labelledby="ag-ns-title-sidebarStorageBadgeEnabled" aria-describedby="ag-ns-desc-sidebarStorageBadgeEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-sidebar-context-menu-mode" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-sidebarContextMenuMode" class="ag-ns-row-title">侧栏会话右键菜单</div>
          <div id="ag-ns-desc-sidebarContextMenuMode" class="ag-ns-row-desc">增强用插件菜单，兼容在原生菜单追加状态与导出，原始仅保留原生菜单</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-sidebarContextMenuMode" aria-describedby="ag-ns-desc-sidebarContextMenuMode" data-ag-ns-seg="sidebarContextMenuMode">
            <button type="button" id="ag-ns-btn-sidebar-ctx-enhanced" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="enhanced" data-value="enhanced">增强模式</button>
            <button type="button" id="ag-ns-btn-sidebar-ctx-compat" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="compat" data-value="compat">兼容模式</button>
            <button type="button" id="ag-ns-btn-sidebar-ctx-native" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="native" data-value="native">原始模式</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-export-session" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-exportSession" class="ag-ns-row-title">导出当前会话</div>
          <div id="ag-ns-desc-exportSession" class="ag-ns-row-desc">将当前会话原始记录导出为 PDF 模板文档、保留超链接的 Markdown 或单文件 HTML</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-btn-export-session" class="ag-ns-btn" data-ag-ns-action="exportSession">分享与导出</button>
        </div>
      </div>

      <div id="ag-ns-row-share-button-position" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-shareButtonPosition" class="ag-ns-row-title">分享按钮位置</div>
          <div id="ag-ns-desc-shareButtonPosition" class="ag-ns-row-desc">选择会话分享按钮的停靠位置，默认隐藏，可按需开启右上角、左上角与会话底角悬浮按钮</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-shareButtonPosition" aria-describedby="ag-ns-desc-shareButtonPosition" data-ag-ns-seg="shareButtonPosition">
            <button type="button" id="ag-ns-btn-share-pos-off" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="off" data-value="off">隐藏</button>
            <button type="button" id="ag-ns-btn-share-pos-top-right" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="top-right" data-value="top-right">右上角</button>
            <button type="button" id="ag-ns-btn-share-pos-top-left" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="top-left" data-value="top-left">左上角</button>
            <button type="button" id="ag-ns-btn-share-pos-bottom-right" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="bottom-right" data-value="bottom-right">右下角</button>
            <button type="button" id="ag-ns-btn-share-pos-bottom-left" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="bottom-left" data-value="bottom-left">左下角</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-share-button-show-label" class="ag-ns-row is-switch-row" data-switch-row="shareButtonShowLabel">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-shareButtonShowLabel" class="ag-ns-row-title">分享按钮显示文字</div>
          <div id="ag-ns-desc-shareButtonShowLabel" class="ag-ns-row-desc">关闭时仅显示简洁分享图标节省界面空间，开启后同时展示分享文字</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-shareButtonShowLabel" class="ag-ns-switch-state" data-ag-ns-sw-status="shareButtonShowLabel" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-shareButtonShowLabel" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="shareButtonShowLabel" aria-labelledby="ag-ns-title-shareButtonShowLabel" aria-describedby="ag-ns-desc-shareButtonShowLabel"></button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 面板与顶栏：面板模式与停靠 -->
  <div id="ag-ns-sec-panel-mode" class="ag-ns-group" data-group-area="session" data-ag-ns-subpage="session" data-ag-ns-flat-tab="panel">
    <h2 class="ag-ns-group-title" data-i18n="ns.group.panelMode">面板模式与停靠</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-display-mode" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-displayMode" class="ag-ns-row-title">面板显示模式</div>
          <div id="ag-ns-desc-displayMode" class="ag-ns-row-desc">精简模式嵌入原生概览右栏只看上下文与额度，完整模式保留全部卡片与自定义模块排序</div>
        </div>
        <div class="ag-ns-control" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-displayMode" aria-describedby="ag-ns-desc-displayMode" data-ag-ns-seg="displayMode">
            <button type="button" id="ag-ns-btn-display-mode-full" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="full" data-value="full">完整模式</button>
            <button type="button" id="ag-ns-btn-display-mode-compact" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="compact" data-value="compact">精简模式</button>
          </div>
          <button type="button" id="ag-ns-btn-open-dual-mode-showcase" class="ag-ns-presets-reset" data-testid="ag-ns-open-dual-mode-showcase">对比预览双模式</button>
        </div>
      </div>

      <div id="ag-ns-row-mode-presets" class="ag-ns-presets-card" data-testid="ag-ns-mode-presets-editor" data-editing-mode="compact">
        <div class="ag-ns-presets-head">
          <div class="ag-ns-row-text">
            <div id="ag-ns-title-modePresets" class="ag-ns-row-title">编辑模式预设模块</div>
            <div id="ag-ns-desc-modePresets" class="ag-ns-row-desc">分别为精简模式与完整模式勾选需要展示的辅助模块，两套配置互不覆盖、切换即生效</div>
          </div>
          <div class="ag-ns-presets-head-actions">
            <div class="ag-ns-seg" role="tablist" data-ag-ns-preset-tabs="true">
              <button type="button" id="ag-ns-preset-tab-compact" class="ag-ns-seg-btn is-active" role="tab" aria-selected="true" data-preset-mode="compact">精简模式预设</button>
              <button type="button" id="ag-ns-preset-tab-full" class="ag-ns-seg-btn" role="tab" aria-selected="false" data-preset-mode="full">完整模式预设</button>
            </div>
            <button type="button" id="ag-ns-btn-mode-presets-reset" class="ag-ns-presets-reset" data-testid="ag-ns-mode-presets-reset">恢复默认</button>
          </div>
        </div>
        <div class="ag-ns-presets-grid" data-ag-ns-preset-grid="true">
          <div class="ag-ns-preset-item" data-preset-feature="sessionStatusPill">
            <div class="ag-ns-preset-meta">
              <span id="ag-ns-preset-name-sessionStatusPill" class="ag-ns-preset-name">会话状态胶囊</span>
              <span id="ag-ns-preset-desc-sessionStatusPill" class="ag-ns-preset-desc">标题旁表情状态与快捷归档</span>
            </div>
            <button type="button" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-preset-sw="sessionStatusPill"></button>
          </div>
          <div class="ag-ns-preset-item" data-preset-feature="composerStatusBar">
            <div class="ag-ns-preset-meta">
              <span id="ag-ns-preset-name-composerStatusBar" class="ag-ns-preset-name">底部状态栏</span>
              <span id="ag-ns-preset-desc-composerStatusBar" class="ag-ns-preset-desc">轮次、速度、缓存命中与额度</span>
            </div>
            <button type="button" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-preset-sw="composerStatusBar"></button>
          </div>
          <div class="ag-ns-preset-item" data-preset-feature="topbarUsage">
            <div class="ag-ns-preset-meta">
              <span id="ag-ns-preset-name-topbarUsage" class="ag-ns-preset-name">顶栏进度/额度条</span>
              <span id="ag-ns-preset-desc-topbarUsage" class="ag-ns-preset-desc">顶部上下文占用与 5H/7D 余额</span>
            </div>
            <button type="button" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-preset-sw="topbarUsage"></button>
          </div>
          <div class="ag-ns-preset-item" data-preset-feature="radialOrb">
            <div class="ag-ns-preset-meta">
              <span id="ag-ns-preset-name-radialOrb" class="ag-ns-preset-name">快捷悬浮球</span>
              <span id="ag-ns-preset-desc-radialOrb" class="ag-ns-preset-desc">环形快捷功能入口</span>
            </div>
            <button type="button" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-preset-sw="radialOrb"></button>
          </div>
          <div class="ag-ns-preset-item" data-preset-feature="sessionFourViews">
            <div class="ag-ns-preset-meta">
              <span id="ag-ns-preset-name-sessionFourViews" class="ag-ns-preset-name">会话内检视视图</span>
              <span id="ag-ns-preset-desc-sessionFourViews" class="ag-ns-preset-desc">对话、时间线、完整工作台与 Swarm</span>
            </div>
            <button type="button" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-preset-sw="sessionFourViews"></button>
          </div>
          <div class="ag-ns-preset-item" data-preset-feature="profileHome">
            <div class="ag-ns-preset-meta">
              <span id="ag-ns-preset-name-profileHome" class="ag-ns-preset-name">个人主页与侧栏入口</span>
              <span id="ag-ns-preset-desc-profileHome" class="ag-ns-preset-desc">独立 Token 用量主页与热力图</span>
            </div>
            <button type="button" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-preset-sw="profileHome"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-right-pane-native-popover-entry" class="ag-ns-row is-switch-row" data-switch-row="rightPaneNativePopoverEntry">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-rightPaneNativePopoverEntry" class="ag-ns-row-title">内置上下文浮层右栏入口</div>
          <div id="ag-ns-desc-rightPaneNativePopoverEntry" class="ag-ns-row-desc">在客户端内置上下文浮层底部增加打开右栏会话详情的入口按钮</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-rightPaneNativePopoverEntry" class="ag-ns-switch-state" data-ag-ns-sw-status="rightPaneNativePopoverEntry" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-rightPaneNativePopoverEntry" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="rightPaneNativePopoverEntry" aria-labelledby="ag-ns-title-rightPaneNativePopoverEntry" aria-describedby="ag-ns-desc-rightPaneNativePopoverEntry"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-right-pane-show-recent-turns" class="ag-ns-row is-switch-row" data-switch-row="rightPaneShowRecentTurns">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-rightPaneShowRecentTurns" class="ag-ns-row-title">右栏显示近期相邻轮次</div>
          <div id="ag-ns-desc-rightPaneShowRecentTurns" class="ag-ns-row-desc">在右栏会话详情首屏展示最近数轮同口径变化、独立缓存读取与消息跳转按钮</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-rightPaneShowRecentTurns" class="ag-ns-switch-state" data-ag-ns-sw-status="rightPaneShowRecentTurns" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-rightPaneShowRecentTurns" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="rightPaneShowRecentTurns" aria-labelledby="ag-ns-title-rightPaneShowRecentTurns" aria-describedby="ag-ns-desc-rightPaneShowRecentTurns"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-compact-auto-open-overview-on-new-session" class="ag-ns-row is-switch-row" data-switch-row="compactAutoOpenOverviewOnNewSession">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-compactAutoOpenOverviewOnNewSession" class="ag-ns-row-title">新会话自动展开概览栏</div>
          <div id="ag-ns-desc-compactAutoOpenOverviewOnNewSession" class="ag-ns-row-desc">精简模式下新建或切换至新会话时自动展开一次右侧概览栏；当前会话手动收起后不再弹回</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-compactAutoOpenOverviewOnNewSession" class="ag-ns-switch-state" data-ag-ns-sw-status="compactAutoOpenOverviewOnNewSession" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-compactAutoOpenOverviewOnNewSession" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="compactAutoOpenOverviewOnNewSession" aria-labelledby="ag-ns-title-compactAutoOpenOverviewOnNewSession" aria-describedby="ag-ns-desc-compactAutoOpenOverviewOnNewSession"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-panel-dock-mode" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-panelDockMode" class="ag-ns-row-title" data-i18n="ns.panelDockMode.title">面板显示位置</div>
          <div id="ag-ns-desc-panelDockMode" class="ag-ns-row-desc" data-i18n="ns.panelDockMode.desc">切换详情面板打开时的承载容器</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-panelDockMode" aria-describedby="ag-ns-desc-panelDockMode" data-ag-ns-seg="panelDockMode">
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="popover" data-i18n="settings.panelDockMode.popover">顶栏浮层</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="aux" data-i18n="settings.panelDockMode.aux">右侧辅助栏</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="page" data-i18n="settings.panelDockMode.page">独立页面</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-aux-coexist-mode" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-auxCoexistMode" class="ag-ns-row-title">辅助栏布局模式</div>
          <div id="ag-ns-desc-auxCoexistMode" class="ag-ns-row-desc">在标签页与并排布局之间切换，并与辅助栏顶栏保持同步</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-auxCoexistMode" aria-describedby="ag-ns-desc-auxCoexistMode" data-ag-ns-seg="auxCoexistMode">
            <button type="button" id="ag-ns-btn-aux-coexist-tab" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="tab" data-value="tab">标签页</button>
            <button type="button" id="ag-ns-btn-aux-coexist-split" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="split" data-value="split">并排</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-aux-layout-shortcut" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-auxLayoutShortcut" class="ag-ns-row-title">布局切换快捷键</div>
          <div id="ag-ns-desc-auxLayoutShortcut" class="ag-ns-row-desc">无辅助栏时按下该组合键在标签页与并排之间切换，点击输入框后按下新组合键即可修改</div>
        </div>
        <div class="ag-ns-control ag-ns-control-nowrap">
          <input type="text" id="ag-ns-input-auxLayoutShortcut" class="ag-ns-input" readonly value="Ctrl+Alt+L" data-ag-ns-shortcut="auxLayoutShortcut" aria-labelledby="ag-ns-title-auxLayoutShortcut" aria-describedby="ag-ns-desc-auxLayoutShortcut" style="width:120px;text-align:center;font-family:monospace;cursor:pointer" />
          <button type="button" id="ag-ns-btn-reset-auxLayoutShortcut" class="ag-ns-btn" data-ag-ns-shortcut-reset="auxLayoutShortcut">恢复默认</button>
        </div>
      </div>

      <div class="ag-ns-row" id="ag-ns-row-quick-actions">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="settings.quickActions.title">当前会话快捷操作条</div>
          <div id="ag-ns-dock-feedback" class="ag-ns-row-desc" data-i18n="settings.quickActions.desc">一行完成打开、复制与跳转</div>
        </div>
        <div class="ag-ns-control ag-ns-control-nowrap">
          <button type="button" class="ag-ns-btn" data-ag-ns-action="openRight" data-i18n="settings.dock.openRightBtn">在右侧打开</button>
          <button type="button" class="ag-ns-btn" data-ag-ns-action="openPage" data-i18n="settings.dock.fbPage">独立页面</button>
          <button type="button" class="ag-ns-btn" data-ag-ns-action="copyUrl" data-i18n="settings.dock.fbCopyUrl">复制链接</button>
          <button type="button" class="ag-ns-btn" data-ag-ns-action="openExternal" data-i18n="settings.dock.openExternalBtn">外部浏览器</button>
        </div>
      </div>
    </div>
  </div>

  <!-- 侧栏与对话：底栏与回复统计 -->
  <div id="ag-ns-sec-bottombar" class="ag-ns-group" data-group-area="bottombar" data-ag-ns-subpage="bottombar" data-ag-ns-flat-tab="sidebar" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.group.bottombar">底栏</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-show-composer-bar" class="ag-ns-row is-switch-row" data-switch-row="showComposerBar">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-showComposerBar" class="ag-ns-row-title" data-i18n="ns.showComposerBar.title">底栏状态条</div>
          <div id="ag-ns-desc-showComposerBar" class="ag-ns-row-desc" data-i18n="ns.showComposerBar.desc">在输入框底部展示当前上下文、速率、缓存命中与额度摘要</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-showComposerBar" class="ag-ns-switch-state" data-ag-ns-sw-status="showComposerBar" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-showComposerBar" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="showComposerBar" aria-labelledby="ag-ns-title-showComposerBar" aria-describedby="ag-ns-desc-showComposerBar"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-hover-cards" class="ag-ns-row is-switch-row" data-switch-row="hoverCardsEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-hoverCardsEnabled" class="ag-ns-row-title" data-i18n="settings.hoverCards.label">悬停详情卡片</div>
          <div id="ag-ns-desc-hoverCardsEnabled" class="ag-ns-row-desc" data-i18n="settings.hoverCards.desc">鼠标悬停在输入框底栏指标与回复汇总脚标上时弹出浮窗卡片，精简与完整模式通用</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-hoverCardsEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="hoverCardsEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-hoverCardsEnabled" class="ag-ns-switch" role="switch" aria-checked="true" data-ag-ns-switch="hoverCardsEnabled" aria-labelledby="ag-ns-title-hoverCardsEnabled" aria-describedby="ag-ns-desc-hoverCardsEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-radial-bottombar" class="ag-ns-row is-switch-row" data-switch-row="radialBottombar">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-radialBottombar" class="ag-ns-row-title" data-i18n="settings.radial.bottombar.title">底栏径向展开</div>
          <div id="ag-ns-radialBottombar-desc" class="ag-ns-row-desc" data-i18n="ns.radialBottombar.desc">点击底栏上下文入口原地收缩为正圆并向上展开 180° 扇形</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-radialBottombar" class="ag-ns-switch-state" data-ag-ns-sw-status="radialBottombar" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-radialBottombar" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="radialBottombar" aria-labelledby="ag-ns-title-radialBottombar" aria-describedby="ag-ns-radialBottombar-desc"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-composerBarAlign" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-composerBarAlign" class="ag-ns-row-title" data-i18n="ns.composerBarAlign.title">底栏对齐方式</div>
          <div id="ag-ns-desc-composerBarAlign" class="ag-ns-row-desc" data-i18n="ns.composerBarAlign.desc">设置输入框下方状态条的水平排布方式，支持居中、靠右或左右均匀铺开</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-composerBarAlign" aria-describedby="ag-ns-desc-composerBarAlign" data-ag-ns-seg="composerBarAlign">
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="spread" data-i18n="ns.composerBarAlign.spread">铺开</button>
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="center" data-i18n="ns.composerBarAlign.center">居中</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="right" data-i18n="ns.composerBarAlign.right">靠右</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 悬浮圆环（归属顶栏与胶囊子页） -->
  <div id="ag-ns-sec-floating" class="ag-ns-group" data-group-area="floating" data-ag-ns-subpage="topbar" data-ag-ns-flat-tab="visual" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.group.floating">悬浮圆环</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-radial-orb" class="ag-ns-row is-switch-row" data-switch-row="radialOrb">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-radialOrb" class="ag-ns-row-title" data-i18n="settings.radial.orb.title">悬浮圆环</div>
          <div id="ag-ns-desc-radialOrb" class="ag-ns-row-desc" data-i18n="ns.radialOrb.desc">窗口顶层可拖拽悬浮球，点击展开 360° 六瓣花环</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-radialOrb" class="ag-ns-switch-state" data-ag-ns-sw-status="radialOrb" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-radialOrb" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="radialOrb" aria-labelledby="ag-ns-title-radialOrb" aria-describedby="ag-ns-desc-radialOrb"></button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 统计显示（归属底栏与回复统计子页） -->
  <div id="ag-ns-sec-interaction" class="ag-ns-group" data-section-id="ctx-prefs-group-display" data-group-area="stats" data-ag-ns-subpage="bottombar" data-ag-ns-flat-tab="sidebar" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.group.stats">统计显示</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-show-turn-footer" class="ag-ns-row is-switch-row" data-switch-row="showTurnFooter">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-showTurnFooter" class="ag-ns-row-title" data-i18n="settings.turnFooter.label">每轮回复尾部统计</div>
          <div id="ag-ns-desc-showTurnFooter" class="ag-ns-row-desc" data-i18n="ns.turnFooter.desc">在助手回复操作栏末尾显示本轮模型、用量与耗时微标</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-showTurnFooter" class="ag-ns-switch-state" data-ag-ns-sw-status="showTurnFooter" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-showTurnFooter" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="showTurnFooter" aria-labelledby="ag-ns-title-showTurnFooter" aria-describedby="ag-ns-desc-showTurnFooter"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-speed-display-mode" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-speedDisplayMode" class="ag-ns-row-title" data-i18n="ns.speedMode.title">实时速度显示口径</div>
          <div id="ag-ns-desc-speedDisplayMode" class="ag-ns-row-desc" data-i18n="ns.speedMode.desc">切换顶栏、当前会话与回复尾标的速率口径，独立速度对比页口径保持不变</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-speedDisplayMode" aria-describedby="ag-ns-desc-speedDisplayMode" data-ag-ns-seg="speedDisplayMode">
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="stream" data-i18n="ns.speedMode.streaming">累计流式</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="e2e" data-i18n="ns.speedMode.e2e">端到端</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-bar-font-scale" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-barFontScale" class="ag-ns-row-title" data-i18n="ns.barFontScale.title">底栏与回复尾标字号</div>
          <div id="ag-ns-desc-barFontScale" class="ag-ns-row-desc" data-i18n="ns.barFontScale.desc">调节底栏状态条与助手回复尾部统计的字号档位</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-barFontScale" aria-describedby="ag-ns-desc-barFontScale" data-ag-ns-seg="barFontScale">
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="compact" data-i18n="ns.barFontScale.compact">紧凑</button>
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="standard" data-i18n="ns.barFontScale.standard">标准</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="large" data-i18n="ns.barFontScale.large">放大</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-footer-contrast" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-footerContrast" class="ag-ns-row-title" data-i18n="ns.footerContrast.title">回复尾标对比度</div>
          <div id="ag-ns-desc-footerContrast" class="ag-ns-row-desc" data-i18n="ns.footerContrast.desc">浅色高分屏下可切换增强对比度以提升可读性</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-footerContrast" aria-describedby="ag-ns-desc-footerContrast" data-ag-ns-seg="footerContrast">
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="standard" data-i18n="ns.footerContrast.standard">标准</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="high" data-i18n="ns.footerContrast.high">增强</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-composer-draft-persistence" class="ag-ns-row is-switch-row" data-switch-row="composerDraftPersistenceEnabled">
        <div class="ag-ns-row-text">
          <div class="ag-draft-heading"><div id="ag-ns-title-composerDraftPersistenceEnabled" class="ag-ns-row-title">未发送草稿恢复</div>
            <button type="button" class="ag-ns-help-anchor" id="ag-ns-draft-about" aria-labelledby="ag-ns-title-composerDraftPersistenceEnabled" popovertarget="ag-ns-draft-info" aria-details="ag-ns-draft-info"><svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-5m0-3v-.05"/></svg></button>
          </div>
          <div id="ag-ns-desc-composerDraftPersistenceEnabled" class="ag-ns-row-desc"></div>
        </div>
        <div class="ag-ns-control">
          <button type="button" class="ag-ns-btn" id="ag-ns-draft-manage" aria-haspopup="dialog" aria-controls="ag-ns-draft-options"><svg width="15" height="15" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h6m4 0h8M3 18h10m4 0h4M3 12h2m4 0h12"/><circle cx="11" cy="6" r="2"/><circle cx="7" cy="12" r="2"/><circle cx="15" cy="18" r="2"/></svg><span id="ag-ns-draft-manage-label"></span></button>
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-composerDraftPersistenceEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="composerDraftPersistenceEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-composerDraftPersistenceEnabled" class="ag-ns-switch" role="switch" aria-labelledby="ag-ns-title-composerDraftPersistenceEnabled" aria-describedby="ag-ns-desc-composerDraftPersistenceEnabled" aria-checked="false" data-ag-ns-switch="composerDraftPersistenceEnabled"></button>
          </div>
        </div>
      </div>
      <div popover="auto" class="ag-ns-help-box" id="ag-ns-draft-info"></div>
      <dialog class="ag-draft-panel" id="ag-ns-draft-options" aria-labelledby="ag-ns-draft-heading">
        <header><h2 id="ag-ns-draft-heading"></h2>
          <button type="button" id="ag-ns-draft-recommended" class="ag-draft-link"><svg width="15" height="15" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/></svg><span id="ag-ns-draft-reset-label"></span></button>
        </header>
        <div class="ag-draft-scroll">
          <div class="ag-draft-row ag-draft-interval-row">
            <div class="ag-draft-label"><svg width="17" height="17" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span id="ag-ns-draft-label-interval"></span></div>
            <div class="ag-draft-times" role="radiogroup" id="ag-ns-draft-interval" aria-labelledby="ag-ns-draft-label-interval">
              <label><input type="radio" name="ag-ns-draft-time" value="5"><span></span></label>
              <label><input type="radio" name="ag-ns-draft-time" value="15"><span></span></label>
              <label><input type="radio" name="ag-ns-draft-time" value="30"><span></span></label>
              <label><input type="radio" name="ag-ns-draft-time" value="60"><span></span></label>
              <label><input type="radio" name="ag-ns-draft-time" value="120"><span></span></label>
            </div>
          </div>
          <div class="ag-draft-row">
            <div class="ag-draft-label"><svg width="17" height="17" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m20 11-8.4 8.4a5.6 5.6 0 1 1-8-8l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 1 1-2.8-2.8l8-8"/></svg><span id="ag-ns-draft-file-label"></span></div>
            <button type="button" class="ag-ns-help-anchor" id="ag-ns-draft-attachments-info" aria-labelledby="ag-ns-draft-file-label" popovertarget="ag-ns-draft-file-hint" aria-details="ag-ns-draft-file-hint"><svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-5m0-3v-.05"/></svg></button>
            <button type="button" role="switch" class="ag-ns-switch" id="ag-ns-draft-files" aria-checked="false" aria-labelledby="ag-ns-draft-file-label" aria-describedby="ag-ns-draft-file-hint"></button>
          </div>
          <div popover="auto" class="ag-ns-help-box" id="ag-ns-draft-file-hint"></div>
          <div class="ag-draft-limits">
            <div class="ag-draft-row"><label class="ag-draft-label" for="ag-ns-draft-days"><svg width="17" height="17" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4m8-4v4M3 10h18M8 15h3"/></svg><span id="ag-ns-draft-label-days"></span></label><div class="ag-draft-step" dir="ltr"><button type="button" id="ag-ns-draft-days-less" data-ag-draft-step="-1">−</button><input id="ag-ns-draft-days" type="number" min="1" max="90" inputmode="numeric" required step="1"><button type="button" id="ag-ns-draft-days-more" data-ag-draft-step="1">+</button></div></div>
            <div class="ag-draft-row"><label class="ag-draft-label" for="ag-ns-draft-count"><svg width="17" height="17" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-8.8 8.2c-1.3 0-2.8-.2-4-.9L3 20.5l1.4-4.7a8.5 8.5 0 0 1-1.4-4.3C3 6.8 7 3.3 12 3.3c5.1 0 9 3.4 9 8.2ZM8 10h8m-8 4h5"/></svg><span id="ag-ns-draft-label-count"></span></label><div class="ag-draft-step" dir="ltr"><button type="button" id="ag-ns-draft-count-less" data-ag-draft-step="-5">−</button><input id="ag-ns-draft-count" type="number" min="1" max="200" inputmode="numeric" required step="1"><button type="button" id="ag-ns-draft-count-more" data-ag-draft-step="5">+</button></div></div>
            <div class="ag-draft-row"><label class="ag-draft-label" for="ag-ns-draft-mib"><svg width="17" height="17" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 4 16 4 16 0v-13M4 12c0 4 16 4 16 0"/></svg><span id="ag-ns-draft-label-mib"></span></label><button type="button" class="ag-ns-help-anchor" id="ag-ns-draft-budget-info" aria-labelledby="ag-ns-draft-label-mib" popovertarget="ag-ns-draft-prune-hint" aria-details="ag-ns-draft-prune-hint"><svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-5m0-3v-.05"/></svg></button><div class="ag-draft-step" dir="ltr"><button type="button" id="ag-ns-draft-mib-less" data-ag-draft-step="-64">−</button><input id="ag-ns-draft-mib" type="number" min="1" max="4096" inputmode="numeric" required step="1"><button type="button" id="ag-ns-draft-mib-more" data-ag-draft-step="64">+</button></div></div>
          </div>
          <div popover="auto" class="ag-ns-help-box" id="ag-ns-draft-prune-hint"></div>
          <div id="ag-ns-draft-warning" class="ag-ns-row-desc" hidden></div>
          <div class="ag-draft-row ag-draft-location">
            <div class="ag-draft-label"><svg width="17" height="17" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zm0 2h18"/></svg><span id="ag-ns-draft-folder-label"></span></div>
            <button type="button" class="ag-ns-help-anchor" id="ag-ns-draft-folder-info" aria-labelledby="ag-ns-draft-folder-label" popovertarget="ag-ns-draft-location-hint" aria-details="ag-ns-draft-location-hint"><svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-5m0-3v-.05"/></svg></button>
            <div class="ag-draft-location-actions">
              <button type="button" id="ag-ns-btn-open-composer-drafts" class="ag-ns-btn" data-ag-ns-action="openComposerDraftFolder"></button>
              <button type="button" id="ag-ns-btn-reset-composer-drafts" class="ag-ns-btn" data-ag-ns-action="resetComposerDraftFolder" hidden></button>
              <button type="button" id="ag-ns-btn-move-composer-drafts" class="ag-ns-btn" data-ag-ns-action="chooseComposerDraftFolder" aria-describedby="ag-ns-draft-folder-status"></button>
            </div>
            <div id="ag-ns-draft-folder-path" class="ag-draft-path-box" dir="ltr"></div>
          </div>
          <div popover="auto" class="ag-ns-help-box" id="ag-ns-draft-location-hint"></div>
          <div id="ag-ns-draft-folder-status" class="ag-ns-row-desc" role="status" aria-live="polite" aria-atomic="true"></div>
          <div id="ag-ns-draft-feedback" class="ag-ns-row-desc" role="status" aria-live="polite"></div>
        </div>
        <footer>
          <button type="button" id="ag-ns-btn-clear-composer-drafts" class="ag-draft-link"><svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3m3 0-.9 13a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L6 6m4 4v7m4-7v7"/></svg><span id="ag-ns-draft-clear-label"></span></button>
          <button type="button" class="ag-ns-btn" id="ag-ns-draft-cancel" data-i18n="personalInstructions.cancel">取消</button>
          <button type="button" class="ag-ns-btn is-primary" id="ag-ns-draft-save"></button>
        </footer>
      </dialog>
      <dialog id="ag-ns-draft-erase" class="ag-draft-panel ag-draft-confirm" aria-labelledby="ag-ns-draft-erase-text">
        <p id="ag-ns-draft-erase-text"></p>
        <footer>
          <button type="button" class="ag-ns-btn" id="ag-ns-draft-keep" data-i18n="personalInstructions.cancel" autofocus>取消</button>
          <button type="button" class="ag-ns-btn" id="ag-ns-draft-erase-yes" data-ag-ns-action="clearComposerDrafts"></button>
        </footer>
      </dialog>
    </div>
  </div>

  <!-- 子页 5：账号与额度（额度查询与看板直达） -->
  <div id="ag-ns-sec-quota-prefs" class="ag-ns-group" data-group-area="accounts" data-ag-ns-subpage="accounts" data-ag-ns-flat-tab="sidebar" hidden>
    <h2 class="ag-ns-group-title" data-i18n="accountsPage.navLabel">账号与额度</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-auto-quota-refresh" class="ag-ns-row is-switch-row" data-switch-row="autoQuotaRefreshEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-autoQuotaRefreshEnabled" class="ag-ns-row-title" data-i18n="ns.autoQuota.title">自动查询额度</div>
          <div id="ag-ns-desc-autoQuotaRefreshEnabled" class="ag-ns-row-desc" data-i18n="ns.autoQuota.desc">关闭后所有自动查询一律使用缓存，仅手动点击刷新时查询，降低频繁请求风控风险</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-autoQuotaRefreshEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="autoQuotaRefreshEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-autoQuotaRefreshEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="autoQuotaRefreshEnabled" aria-labelledby="ag-ns-title-autoQuotaRefreshEnabled" aria-describedby="ag-ns-desc-autoQuotaRefreshEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-autoQuotaRefreshIntervalMin" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-autoQuotaRefreshIntervalMin" class="ag-ns-row-title" data-i18n="ns.autoQuotaInterval.title">自动查询间隔</div>
          <div id="ag-ns-desc-autoQuotaRefreshIntervalMin" class="ag-ns-row-desc" data-i18n="ns.autoQuotaInterval.desc">全局限速最短间隔，窗口在后台时至少 30 分钟，不提供低于 15 分钟选项</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-autoQuotaRefreshIntervalMin" aria-describedby="ag-ns-desc-autoQuotaRefreshIntervalMin" data-ag-ns-seg="autoQuotaRefreshIntervalMin">
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="15" data-i18n="ns.autoQuotaInterval.15m">15 分钟</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="30" data-i18n="ns.autoQuotaInterval.30m">30 分钟</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="60" data-i18n="ns.autoQuotaInterval.60m">60 分钟</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-scheduledQuotaSnapshotEnabled" class="ag-ns-row is-switch-row" data-switch-row="scheduledQuotaSnapshotEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-scheduledQuotaSnapshotEnabled" class="ag-ns-row-title" data-i18n="ns.quotaSnapshot.title"></div>
          <div id="ag-ns-desc-scheduledQuotaSnapshotEnabled" class="ag-ns-row-desc" data-i18n="ns.quotaSnapshot.desc"></div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-scheduledQuotaSnapshotEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="scheduledQuotaSnapshotEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-scheduledQuotaSnapshotEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="scheduledQuotaSnapshotEnabled" aria-labelledby="ag-ns-title-scheduledQuotaSnapshotEnabled" aria-describedby="ag-ns-desc-scheduledQuotaSnapshotEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-quotaSnapshotGranularity" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-quotaSnapshotGranularity" class="ag-ns-row-title" data-i18n="ns.quotaGranularity.title"></div>
          <div id="ag-ns-desc-quotaSnapshotGranularity" class="ag-ns-row-desc" data-i18n="ns.quotaGranularity.desc"></div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-quotaSnapshotGranularity" aria-describedby="ag-ns-desc-quotaSnapshotGranularity" data-ag-ns-seg="quotaSnapshotGranularity">
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="6h" data-i18n="ns.quotaGranularity.six"></button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="daily" data-i18n="ns.quotaGranularity.daily"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-perTurnQuotaStatsEnabled" class="ag-ns-row is-switch-row" data-switch-row="perTurnQuotaStatsEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-perTurnQuotaStatsEnabled" class="ag-ns-row-title" data-i18n="ns.perTurnQuota.title">每轮额度统计</div>
          <div id="ag-ns-desc-perTurnQuotaStatsEnabled" class="ag-ns-row-desc" data-i18n="ns.perTurnQuota.desc">每轮对话前后刷新一次当前账号的额度，用来统计每轮和每天的用量. 请求由 Antigravity 客户端自己发出，和你手动打开额度面板时一样. </div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-perTurnQuotaStatsEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="perTurnQuotaStatsEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-perTurnQuotaStatsEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="perTurnQuotaStatsEnabled" aria-labelledby="ag-ns-title-perTurnQuotaStatsEnabled" aria-describedby="ag-ns-desc-perTurnQuotaStatsEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-quotaAutoStartWeekly" class="ag-ns-row is-switch-row" data-switch-row="quotaAutoStartWeekly">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-quotaAutoStartWeekly" class="ag-ns-row-title" data-i18n="ns.qStart.title"></div>
          <div id="ag-ns-desc-quotaAutoStartWeekly" class="ag-ns-row-desc" data-i18n="ns.qStart.desc"></div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-quotaAutoStartWeekly" class="ag-ns-switch-state" data-ag-ns-sw-status="quotaAutoStartWeekly" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-quotaAutoStartWeekly" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="quotaAutoStartWeekly" aria-labelledby="ag-ns-title-quotaAutoStartWeekly" aria-describedby="ag-ns-desc-quotaAutoStartWeekly"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-quotaAutoStartFive" class="ag-ns-row is-switch-row" data-switch-row="quotaAutoStartFive">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-quotaAutoStartFive" class="ag-ns-row-title" data-i18n="ns.qFive.title"></div>
          <div id="ag-ns-desc-quotaAutoStartFive" class="ag-ns-row-desc" data-i18n="ns.qFive.desc"></div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-quotaAutoStartFive" class="ag-ns-switch-state" data-ag-ns-sw-status="quotaAutoStartFive" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-quotaAutoStartFive" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="quotaAutoStartFive" aria-labelledby="ag-ns-title-quotaAutoStartFive" aria-describedby="ag-ns-desc-quotaAutoStartFive"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-quota-probe" class="ag-ns-row ag-ns-row-stack">
        <div class="ag-ns-row-text">
          <div id="ag-ns-probe-pools" class="ag-ns-row-title" data-i18n="ns.qProbe.pools"></div>
          <div class="ag-ns-probe-controls" role="group" aria-labelledby="ag-ns-probe-pools">
            <button type="button" class="ag-ns-btn" data-quota-pool="shared_gemini_main" aria-pressed="false" data-i18n="ns.qProbe.main"></button>
            <button type="button" class="ag-ns-btn" data-quota-pool="shared_3p_pool" aria-pressed="false" data-i18n="ns.qProbe.third"></button>
            <button type="button" class="ag-ns-btn" data-quota-pool="shared_gemini_carbon" aria-pressed="false" data-i18n="ns.qProbe.carbon"></button>
          </div>
          <div id="ag-ns-probe-result" class="ag-ns-row-desc" role="status" aria-live="polite"></div>
          <div class="ag-ns-probe-controls">
            <button type="button" class="ag-ns-btn ag-ns-refresh-btn" data-quota-check="dry_run"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.72"/><path d="M13.5 2.8v2.7h-2.7"/></svg><span data-i18n="ns.qProbe.preview"></span></button>
            <button type="button" class="ag-ns-btn" data-quota-check="clear_cooldown" data-i18n="ns.qProbe.clear"></button>
          </div>
          <details id="ag-ns-probe-audit">
            <summary data-i18n="ns.qProbe.audit"></summary>
            <div id="ag-ns-probe-history" class="ag-ns-row-desc"></div>
          </details>
        </div>
      </div>

      <div id="ag-ns-row-shortcuts" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="ns.shortcuts.title">账号与数据面板直达</div>
          <div class="ag-ns-row-desc" data-i18n="ns.shortcuts.desc">账号与规则已迁移至左侧同级账号与额度页，额度看板与历史用量可由此快速打开</div>
        </div>
        <div class="ag-ns-control">
          <button id="ag-hs-btn-open-accounts" class="ag-ns-btn" type="button" data-ag-ns-action="openAccountsTab" data-i18n="accountsPage.navLabel">账号与额度</button>
          <button id="ag-hs-btn-open-quota" class="ag-ns-btn" type="button" data-ag-ns-action="openQuotaBoard" data-i18n="hostSettings.btn.quota">模型额度看板</button>
          <button id="ag-hs-btn-open-tokens" class="ag-ns-btn" type="button" data-ag-ns-action="openTokensBoard" data-i18n="hostSettings.btn.tokens">已记录用量</button>
        </div>
      </div>
    </div>
  </div>

  <!-- 实验功能 · 额外消耗额度（归属会话与面板子页） -->
  <div id="ag-ns-sec-experimental" class="ag-ns-group" data-group-area="experimental" data-ag-ns-subpage="session" data-ag-ns-flat-tab="visual" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.group.experimental">实验功能 · 额外消耗额度</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-next-prompt" class="ag-ns-row is-switch-row" data-switch-row="nextPromptEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-nextPromptEnabled" class="ag-ns-row-title" data-i18n="settings.nextPrompt.label">下一句预测建议</div>
          <div id="ag-ns-desc-nextPromptEnabled" class="ag-ns-row-desc" data-i18n="ns.nextPrompt.desc">默认关闭 · 开启后每轮结束会调用当前账号模型并消耗额外额度，按 Tab 填入草稿</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-nextPromptEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="nextPromptEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-nextPromptEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="nextPromptEnabled" aria-labelledby="ag-ns-title-nextPromptEnabled" aria-describedby="ag-ns-desc-nextPromptEnabled"></button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 客户端界面语言与品牌（归属外观与语言子页） -->
  <div id="ag-ns-sec-i18n" class="ag-ns-group" data-section-id="client-brand-lang-card" data-ag-ns-subpage="appearance" data-ag-ns-flat-tab="about" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.group.i18n">客户端界面语言与品牌</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-client-lang" class="ag-ns-row ag-ns-row-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="ns.clientLang.title">Antigravity 客户端界面语言</div>
            <div id="ag-ns-i18n-desc" class="ag-ns-row-desc" data-i18n="settings.clientLang.detecting">正在检测桌面端汉化运行状态…</div>
          </div>
          <span id="ag-ns-i18n-badge" class="ag-ns-pill">当前是英语客户端</span>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div class="ag-ns-seg" role="radiogroup" data-ag-ns-seg="clientLanguage">
            <button type="button" id="ag-ns-btn-client-zh" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="zh-CN">简体中文</button>
            <button type="button" id="ag-ns-btn-client-en" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="en">English</button>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <button type="button" id="ag-ns-btn-apply-client-lang" class="ag-ns-btn is-primary" data-ag-ns-action="applyClientLang" data-i18n="settings.clientLang.applyRestart">应用并重启</button>
            <button type="button" id="ag-ns-btn-client-lang-restart-client" class="ag-ns-btn is-primary" data-ag-ns-action="restartHost" data-i18n="ns.btn.restartClientNow" hidden>立即重启客户端</button>
          </div>
        </div>
        <div id="ag-ns-client-lang-feedback" class="ag-ns-note-box" hidden></div>
      </div>

      <div id="ag-ns-row-work-steps-i18n" class="ag-ns-row is-switch-row" data-switch-row="workStepsTranslateEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-workStepsTranslateEnabled" class="ag-ns-row-title" data-i18n="ns.workStepsI18n.title">实时工作步骤与思考过程汉化</div>
          <div id="ag-ns-desc-workStepsTranslateEnabled" class="ag-ns-row-desc" data-i18n="ns.workStepsI18n.desc">将对话中 Thought / Running / Ran 等实时步骤与展开的思考碎碎念自动汉化为中文，并引导新对话直接输出中文步骤，保留文件名与代码原样.</div>
        </div>
        <div class="ag-ns-control">
          <span id="ag-ns-status-workStepsTranslateEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="workStepsTranslateEnabled" aria-live="polite" hidden></span>
          <button type="button" id="ag-ns-sw-workStepsTranslateEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="workStepsTranslateEnabled" aria-labelledby="ag-ns-title-workStepsTranslateEnabled" aria-describedby="ag-ns-desc-workStepsTranslateEnabled"></button>
        </div>
      </div>

      <div id="ag-ns-row-brand-title" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="ns.brand.title">左上角品牌文字显示</div>
          <div id="ag-ns-brand-desc" class="ag-ns-row-desc" data-i18n="ns.brand.desc">仅作用于宿主左上角品牌位，不影响插件面板语言</div>
        </div>
        <div class="ag-ns-control" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <div class="ag-ns-seg" role="radiogroup" data-ag-ns-seg="brandTitle">
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="english" data-i18n="enhance.brand.english">Antigravity</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="hidden" data-i18n="enhance.brand.hidden">隐藏</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="translated" data-i18n="enhance.brand.translated">反重力</button>
          </div>
          <button type="button" id="ag-ns-btn-brand-restart-client" class="ag-ns-btn is-primary" data-ag-ns-action="restartHost" data-i18n="ns.btn.restartClientNow" hidden>立即重启客户端</button>
        </div>
      </div>

      <div id="ag-ns-row-panel-lang" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="ns.panelLang.title">插件面板语言</div>
          <div class="ag-ns-row-desc" data-i18n="ns.panelLang.desc">仅控制 Context Viewer 面板与设置语言，不随宿主界面切换</div>
        </div>
        <div class="ag-ns-control">
          <select id="ag-ns-sel-panelLanguage" class="ag-ns-select" data-ag-ns-select="panelLanguage" aria-label="插件面板语言" data-i18n-aria="ns.panelLang.title">
            <option value="zh-CN">简体中文</option>
            <option value="zh-TW">繁體中文</option>
            <option value="en">English</option>
            <option value="ja">日本語</option>
            <option value="ko">한국어</option>
            <option value="es">Español</option>
            <option value="fr">Français</option>
            <option value="de">Deutsch</option>
            <option value="pt-BR">Português (Brasil)</option>
            <option value="it">Italiano</option>
            <option value="ru">Русский</option>
            <option value="uk">Українська</option>
            <option value="ar">العربية</option>
            <option value="hi">हिन्दी</option>
            <option value="id">Bahasa Indonesia</option>
            <option value="vi">Tiếng Việt</option>
            <option value="th">ไทย</option>
            <option value="tr">Türkçe</option>
            <option value="nl">Nederlands</option>
            <option value="pl">Polski</option>
            <option value="nb-NO">Norsk bokmål</option>
          </select>
        </div>
      </div>

      <div id="ag-ns-row-show-setting-version-tags" class="ag-ns-row is-switch-row" data-switch-row="showSettingVersionTags">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-showSettingVersionTags" class="ag-ns-row-title">设置项显示引入版本标签</div>
          <div id="ag-ns-desc-showSettingVersionTags" class="ag-ns-row-desc">在每项设置名称下方显示该功能引入的版本号，方便直观区分新旧功能</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-showSettingVersionTags" class="ag-ns-switch-state" data-ag-ns-sw-status="showSettingVersionTags" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-showSettingVersionTags" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ns-switch="showSettingVersionTags" aria-labelledby="ag-ns-title-showSettingVersionTags" aria-describedby="ag-ns-desc-showSettingVersionTags"></button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 子页 6：压缩与回答规则 -->
  <div id="ag-ns-sec-enhance" class="ag-ns-group" data-section-id="rehydrate-hook-card" data-ag-ns-subpage="compaction" data-ag-ns-flat-tab="kernel" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.group.enhance">压缩恢复与回答规则</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-rehydrate" class="ag-ns-row ag-ns-row-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="rehydrate.card.title">改善 AGY 有损压缩</div>
            <div class="ag-ns-row-desc" data-i18n="ns.rehydrate.desc">压缩后自动从本地记录把最初要求、最近原话与刚改文件补回给 AI</div>
          </div>
          <span id="ag-ns-rehydrate-badge" class="ag-ns-pill" data-i18n="settings.common.reading">读取中…</span>
        </div>
        <div class="ag-ns-grid-2">
          <div class="ag-ns-kv">
            <span class="ag-ns-k" data-i18n="rehydrate.stat.hook">当前状态</span>
            <span id="ag-ns-rehydrate-hook" class="ag-ns-v">--</span>
          </div>
          <div class="ag-ns-kv">
            <span class="ag-ns-k" data-i18n="rehydrate.stat.python">Python 运行环境</span>
            <span id="ag-ns-rehydrate-python" class="ag-ns-v">--</span>
          </div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-btn-rehydrate-install-py" class="ag-ns-btn is-primary" hidden data-ag-ns-action="rehydrateInstallPython" data-i18n="rehydrate.btn.installPython">一键安装 Python 3.12</button>
          <button type="button" id="ag-ns-btn-rehydrate-enable" class="ag-ns-btn" data-ag-ns-action="rehydrateEnable" data-i18n="rehydrate.btn.enable">开启</button>
          <button type="button" id="ag-ns-btn-rehydrate-disable" class="ag-ns-btn" data-ag-ns-action="rehydrateDisable" data-i18n="rehydrate.btn.disable">停用</button>
          <button type="button" id="ag-ns-btn-rehydrate-refresh" class="ag-ns-btn ag-ns-refresh-btn" data-ag-ns-action="rehydrateRefresh"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.72"/><path d="M13.5 2.8v2.7h-2.7"/></svg><span data-i18n="models.btn.refreshStatus">刷新状态</span></button>
          <button type="button" id="ag-ns-btn-open-compact-progress" class="ag-ns-btn" data-ag-ns-action="openCompactionProgress" data-i18n="ns.flat.openCompactProgress">查看实时进度</button>
        </div>
        <div id="ag-ns-rehydrate-feedback" class="ag-ns-inline-feedback" role="status" aria-live="polite"></div>
      </div>

      <div id="ag-ns-row-auto-compact" class="ag-ns-row is-switch-row" data-switch-row="autoCompactEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-autoCompactEnabled" class="ag-ns-row-title" data-i18n="ns.autoCompact.title">达到阈值时自动发送压缩命令</div>
          <div id="ag-ns-autocompact-desc" class="ag-ns-row-desc" data-i18n="ns.autoCompact.desc">默认关闭 · 独立于压缩后恢复，停用上方恢复卡时会同步关闭此开关</div>
        </div>
        <div class="ag-ns-control ag-ns-control-pair">
          <span class="ag-ns-unit-input-wrap" title="50–99%">
            <input id="ag-ns-inp-autoCompactThreshold" class="ag-ns-input ag-ns-input-sm" type="number" min="50" max="99" value="85" data-ag-ns-input="autoCompactThreshold" aria-labelledby="ag-ns-title-autoCompactEnabled" />
            <span class="ag-ns-unit-suffix" aria-hidden="true">%</span>
          </span>
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-autoCompactEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="autoCompactEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-autoCompactEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="autoCompactEnabled" aria-labelledby="ag-ns-title-autoCompactEnabled" aria-describedby="ag-ns-autocompact-desc"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-anti-silence-nudge" class="ag-ns-row ag-ns-row-stack" data-switch-row="antiSilenceNudgeEnabled">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="ag-ns-row-text">
            <div id="ag-ns-title-antiSilenceNudgeEnabled" class="ag-ns-row-title" data-i18n="nudge.card.title">防长链静默进度汇报（边干边说）</div>
            <div id="ag-ns-desc-antiSilenceNudgeEnabled" class="ag-ns-row-desc" data-i18n="nudge.card.desc">连续 5 步或 60 秒静默调用工具时轻推 1 次进展汇报，同步管理 Hook 与 GEMINI.md 规则（默认关闭）.</div>
          </div>
          <div class="ag-ns-control ag-ns-control-pair">
            <span id="ag-ns-nudge-badge" class="ag-ns-pill" data-i18n="settings.common.reading">读取中…</span>
            <div class="ag-ns-switch-wrap">
              <span id="ag-ns-status-antiSilenceNudgeEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="antiSilenceNudgeEnabled" aria-live="polite" hidden></span>
              <button type="button" id="ag-ns-sw-antiSilenceNudgeEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="antiSilenceNudgeEnabled" aria-labelledby="ag-ns-title-antiSilenceNudgeEnabled" aria-describedby="ag-ns-desc-antiSilenceNudgeEnabled"></button>
            </div>
          </div>
        </div>
        <div id="ag-ns-nudge-feedback" class="ag-ns-inline-feedback" role="status" aria-live="polite"></div>
      </div>

      <div id="ag-ns-row-visual-explain" class="ag-ns-row ag-ns-row-stack" data-switch-row="visualExplainEnabled" data-visual-enabled="false">
        <div class="ag-ns-visual-heading ag-ns-shortcut-row" data-switch-hit-area="visualExplainEnabled">
          <div class="ag-ns-row-text">
            <div class="ag-ns-visual-title">
              <div id="ag-ns-title-visualExplainEnabled" class="ag-ns-row-title" data-i18n="visualExplain.title">图文辅助讲解</div>
              <button type="button" class="ag-ns-help-anchor" id="ag-ns-visual-info" aria-labelledby="ag-ns-title-visualExplainEnabled" popovertarget="ag-ns-visual-detail" aria-details="ag-ns-visual-detail"><svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-5m0-3v-.05"/></svg></button>
            </div>
            <div class="ag-ns-row-desc" id="ag-ns-visual-summary" data-i18n="visualExplain.summary">开启后会将图表讲解规则写入 ~/.gemini/GEMINI.md，可能增加用量。</div>
          </div>
          <div class="ag-ns-control ag-ns-control-pair">
            <span id="ag-ns-visual-badge" class="ag-ns-pill" data-i18n="settings.common.reading">读取中…</span>
            <div class="ag-ns-switch-wrap">
              <span id="ag-ns-status-visualExplainEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="visualExplainEnabled" aria-live="polite" hidden></span>
              <button type="button" id="ag-ns-sw-visualExplainEnabled" class="ag-ns-switch" role="switch" aria-checked="false" disabled data-ag-ns-switch="visualExplainEnabled" aria-labelledby="ag-ns-title-visualExplainEnabled" aria-describedby="ag-ns-visual-summary"></button>
            </div>
          </div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-visualExplainEnabled" aria-describedby="ag-ns-visual-mode-help" data-ag-ns-seg="visualExplainMode">
            <button type="button" class="ag-ns-seg-btn is-active" disabled role="radio" aria-checked="true" data-val="lite" data-value="lite" data-i18n="visualExplain.lite">轻量省额</button>
            <button type="button" class="ag-ns-seg-btn" disabled role="radio" aria-checked="false" data-val="balanced" data-value="balanced" data-i18n="visualExplain.balanced">图文并重</button>
          </div>
          <button type="button" class="ag-ns-btn ag-ns-rule-link" id="ag-ns-visual-media-settings" data-i18n="visualExplain.mediaSettings" hidden>图片预览设置</button>
        </div>
        <div popover="auto" class="ag-ns-help-box" id="ag-ns-visual-detail">
          <div id="ag-ns-desc-visualExplainEnabled" class="ag-ns-row-desc" data-i18n="visualExplain.desc">开启后在 ~/.gemini/GEMINI.md 写入受管规则，引导模型按需用图表、流程图或本机 Python 讲解。关闭时只移除此规则。生成图表或调用工具会增加回复 Token 与操作步骤，可能加快 5H / 7D 额度消耗。</div>
          <div id="ag-ns-visual-mode-help" class="ag-ns-row-desc">优先使用轻量组件和数据图。仅在明确要求插画或写实图时调用生图模型。</div>
          <div class="ag-ns-row-desc"><span id="ag-ns-visual-media-hint"></span></div>
          <span id="ag-ns-visual-python" class="ag-ns-pill" aria-live="polite"></span>
        </div>
        <div id="ag-ns-visual-env-box" class="ag-ns-visual-env-box" hidden>
          <div class="ag-ns-visual-env-head">
            <span class="ag-ns-visual-env-label" data-i18n="visualExplain.envTitle">绘图 Python 环境（虚拟环境优先）</span>
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
              <span id="ag-ns-visual-env-tier" class="ag-ns-pill" hidden></span>
              <button type="button" class="ag-ns-btn" id="ag-ns-visual-reprobe" data-ag-ns-action="visualExplainReprobe" data-i18n="visualExplain.envReprobe">重新探测</button>
            </div>
          </div>
          <div class="ag-ns-visual-env-row" id="ag-ns-visual-env-select-row">
            <select id="ag-ns-visual-env-select" class="ag-ns-select" data-ag-ns-select="visualExplainPythonPath" aria-label="Plotting Python environment"></select>
            <button type="button" class="ag-ns-btn is-primary" id="ag-ns-visual-install-deps" data-ag-ns-action="visualExplainInstallDeps" data-i18n="visualExplain.installDeps" hidden>一键安装缺失绘图库</button>
          </div>
          <div id="ag-ns-visual-deps-pills" class="ag-ns-visual-deps"></div>
          <div id="ag-ns-visual-env-msg" class="ag-ns-inline-feedback" role="status" aria-live="polite" hidden></div>
        </div>
        <div id="ag-ns-visual-feedback" class="ag-ns-inline-feedback" role="status" aria-live="polite"></div>
        <button type="button" class="ag-ns-btn" id="ag-ns-visual-sync" data-ag-ns-action="visualExplainSync" data-i18n="visualExplain.sync" aria-describedby="ag-ns-visual-feedback" hidden>同步当前选项</button>
      </div>

      <div id="ag-ns-row-autoguard" class="ag-ns-row ag-ns-row-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="autoguard.card.title">Auto 智能审批护栏 · Win10 可用</div>
            <div class="ag-ns-row-desc" data-i18n="ns.autoguard.desc">在输入框 Turbo 菜单补充 Auto 档位：常规操作免点确认，高危命令与跨工作区修改强制弹窗拦截</div>
          </div>
          <span id="ag-ns-autoguard-badge" class="ag-ns-pill" data-i18n="settings.common.reading">读取中…</span>
        </div>
        <div class="ag-ns-control" style="justify-content:space-between;width:100%;flex-wrap:wrap;gap:8px">
          <div class="ag-ns-seg" role="radiogroup" data-ag-ns-seg="autoGuardMode">
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="smart" data-i18n="autoguard.mode.smart">智能平衡</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="strict_auto" data-i18n="autoguard.mode.strict_auto">严格白名单</button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="guard_only" data-i18n="autoguard.mode.guard_only">仅高危护栏</button>
          </div>
          <div class="ag-ns-actions" style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" id="ag-ns-btn-autoguard-enable" class="ag-ns-btn is-primary" data-ag-ns-action="autoguardEnable" data-i18n="autoguard.btn.enable">开启</button>
            <button type="button" id="ag-ns-btn-autoguard-disable" class="ag-ns-btn" data-ag-ns-action="autoguardDisable" data-i18n="autoguard.btn.disable">停用</button>
            <button type="button" id="ag-ns-btn-autoguard-remove" class="ag-ns-btn" data-ag-ns-action="autoguardRemove" data-i18n="autoguard.btn.remove">卸载移除</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-enhance-prompt" class="ag-ns-row ag-ns-row-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="enhance.prompt.title">回答与工具使用规则</div>
            <div id="ag-ns-enhance-desc" class="ag-ns-row-desc" data-i18n="ns.enhance.desc">调整语言服务提示模板档位并支持恢复官方默认</div>
          </div>
          <div class="ag-ns-pill-actions">
            <span id="ag-ns-enhance-badge" class="ag-ns-pill" data-i18n="settings.common.reading">读取中…</span>
            <button type="button" id="ag-ns-btn-enhance-restart-ls" class="ag-ns-btn ag-ns-btn-compact" data-ag-ns-action="restartLanguageServer" data-i18n="enhance.btn.restartLsNow">立即重启语言服务</button>
          </div>
        </div>
        <div class="ag-ns-control" style="justify-content:space-between;width:100%;flex-wrap:wrap;gap:8px">
          <div class="ag-ns-seg" role="radiogroup" data-ag-ns-seg="enhancePromptTier">
            <button type="button" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="0"><span data-i18n="enhance.tier.0.short">0档·官方原版</span></button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="1"><span data-i18n="enhance.tier.1.short">1档·仅去推销</span></button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="2"><span data-i18n="enhance.tier.2.short">2档·原版精简</span></button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="3"><span data-i18n="enhance.tier.3.short">3档·核心重写</span></button>
            <button type="button" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="4"><span data-i18n="enhance.tier.4.short">4档·精简+防幻觉</span></button>
          </div>
          <div class="ag-ns-control">
            <button type="button" id="ag-ns-btn-enhance-apply" class="ag-ns-btn is-primary" data-ag-ns-action="enhanceApply" data-i18n="enhance.btn.applyAndRestartLs">应用并重启语言服务</button>
            <button type="button" class="ag-ns-btn ag-ns-btn-danger" data-ag-ns-action="enhanceRestoreAll" data-i18n="enhance.restoreAll.btn">全部恢复官方默认</button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-enhance-chinese-title" class="ag-ns-row is-switch-row" data-switch-row="enhanceChineseTitle">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-enhanceChineseTitle" class="ag-ns-row-title" data-i18n="enhance.titlePatch.label">自动生成简体中文会话标题</div>
          <div id="ag-ns-desc-enhanceChineseTitle" class="ag-ns-row-desc" data-i18n="ns.enhanceTitle.desc">等长替换会话命名提示词，支持随时恢复英文</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-enhanceChineseTitle" class="ag-ns-switch-state" data-ag-ns-sw-status="enhanceChineseTitle" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-enhanceChineseTitle" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="enhanceChineseTitle" aria-labelledby="ag-ns-title-enhanceChineseTitle" aria-describedby="ag-ns-desc-enhanceChineseTitle"></button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 子页 7：网络与代理 -->
  <div id="ag-ns-sec-proxy" class="ag-ns-group" data-section-id="proxy-notun-drawer" data-ag-ns-subpage="network" data-ag-ns-flat-tab="kernel" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.group.proxy">免 TUN 代理与网络</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-proxy-enabled" class="ag-ns-row is-switch-row" data-switch-row="proxyEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-proxyEnabled" class="ag-ns-row-title" data-i18n="ns.proxyEnabled.title">启用本地免 TUN 代理</div>
          <div id="ag-ns-proxy-desc" class="ag-ns-row-desc" data-i18n="ns.proxyEnabled.desc">无需开启系统级虚拟网卡即可接管模型请求</div>
        </div>
        <div class="ag-ns-control">
          <span id="ag-ns-proxy-badge" class="ag-ns-pill" hidden></span>
          <button type="button" id="ag-ns-btn-proxy-restart-client" class="ag-ns-btn is-primary ag-ns-btn-compact" data-ag-ns-action="restartHost" data-i18n="ns.btn.restartClientNow" hidden>立即重启客户端</button>
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-proxyEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="proxyEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-proxyEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="proxyEnabled" aria-labelledby="ag-ns-title-proxyEnabled" aria-describedby="ag-ns-proxy-desc"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-proxy-url" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="ns.proxyUrl.title">代理地址</div>
          <div class="ag-ns-row-desc" data-i18n="ns.proxyUrl.desc">填写本地 HTTP 或 SOCKS5 代理端口</div>
        </div>
        <div class="ag-ns-control ag-ns-control-pair">
          <input type="text" id="ag-ns-input-proxyUrl" class="ag-ns-input" data-ag-ns-input="proxyUrl" placeholder="http://127.0.0.1:7897" autocomplete="off" spellcheck="false" />
          <button type="button" id="ag-ns-btn-test-proxy" class="ag-ns-btn" data-ag-ns-action="testProxy" data-i18n="ns.proxy.test">测试连通性</button>
          <button type="button" id="ag-ns-btn-apply-proxy" class="ag-ns-btn" data-ag-ns-action="applyProxy" data-i18n="ns.proxyUrl.apply">应用</button>
        </div>
      </div>

      <div id="ag-ns-row-proxy-reset-direct" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="ns.proxyResetDirect.title">关闭代理并恢复直连</div>
          <div class="ag-ns-row-desc" data-i18n="ns.proxyResetDirect.desc">关闭免 TUN 代理，并清除插件写入的启动参数与环境变量，不删除你自己的代理设置</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-btn-proxy-reset-direct" class="ag-ns-btn" data-ag-ns-action="disableProxyDirect" data-i18n="ns.proxyResetDirect.btn">关闭代理并恢复直连</button>
        </div>
      </div>

      <div id="ag-ns-row-cc-auto-rebind" class="ag-ns-row is-switch-row" data-switch-row="cloudCodeAutoRebind">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-cloudCodeAutoRebind" class="ag-ns-row-title" data-i18n="sidecar.ctxProxyAutoRebindTitle">防失绑自动重连</div>
          <div id="ag-ns-desc-cloudCodeAutoRebind" class="ag-ns-row-desc" data-i18n="sidecar.ctxProxyAutoRebindDesc">对抗 2.42+ agy 周期重置上下文代理；重连会刷新 LS 缓存，可能中断原生语音/听写，普通会话不受影响</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-cloudCodeAutoRebind" class="ag-ns-switch-state" data-ag-ns-sw-status="cloudCodeAutoRebind" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-cloudCodeAutoRebind" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="cloudCodeAutoRebind" aria-labelledby="ag-ns-title-cloudCodeAutoRebind" aria-describedby="ag-ns-desc-cloudCodeAutoRebind"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-proxy-feedback" class="ag-ns-note-box" hidden></div>
      <div id="ag-ns-cc-proxy-feedback" class="ag-ns-note-box" hidden></div>
    </div>
  </div>

  <!-- 子页 8：更新、恢复与诊断 -->
  <div id="ag-ns-sec-update" class="ag-ns-group" data-section-id="settings-about-update-card" data-ag-ns-subpage="updates" data-ag-ns-flat-tab="about" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.group.update">版本更新与宿主路径</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-version-update" class="ag-ns-row ag-ns-row-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="ag-ns-row-text">
            <div id="ag-hs-sec-version" class="ag-ns-row-title" data-i18n="hostSettings.sec.version">插件版本与运行状态</div>
            <div id="ag-ns-update-meta" class="ag-ns-row-desc">Stable · --</div>
          </div>
          <span id="ag-hs-update-stage-pill" class="ag-ns-pill" data-stage="idle">未检查</span>
        </div>
        <div class="ag-ns-grid-2">
          <div class="ag-ns-kv">
            <span id="ag-hs-lbl-frontend" class="ag-ns-k" data-i18n="hostSettings.lbl.frontend">前端界面版本</span>
            <span id="ag-hs-val-frontend" class="ag-ns-v">--</span>
          </div>
          <div class="ag-ns-kv">
            <span id="ag-hs-lbl-backend" class="ag-ns-k" data-i18n="hostSettings.lbl.backend">后台采集版本</span>
            <span id="ag-hs-val-backend" class="ag-ns-v">--</span>
          </div>
          <div class="ag-ns-kv">
            <span id="ag-hs-lbl-bridge" class="ag-ns-k" data-i18n="hostSettings.lbl.bridge">通信通道</span>
            <span id="ag-hs-val-bridge" class="ag-ns-v">--</span>
          </div>
          <div class="ag-ns-kv">
            <span id="ag-hs-lbl-target" class="ag-ns-k" data-i18n="hostSettings.lbl.target">目标版本</span>
            <span id="ag-hs-val-target" class="ag-ns-v">--</span>
          </div>
        </div>
        <div id="ag-hs-update-detail" class="ag-ns-note-box"></div>
        <div class="ag-ns-control">
          <button type="button" id="ag-hs-btn-check-update" class="ag-ns-btn ag-ns-refresh-btn" data-ag-ns-action="checkUpdate"><svg class="ag-ns-icon" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 0 1-9.38 3.9M2.5 8a5.5 5.5 0 0 1 9.38-3.9"/><path d="M12.2 1.9v2.5h-2.5M3.8 14.1v-2.5h2.5"/></svg><span id="ag-hs-btn-check-update-label" data-i18n="hostSettings.btn.check">检查更新</span></button>
          <button type="button" id="ag-hs-btn-apply-update" class="ag-ns-btn is-primary" hidden data-ag-ns-action="applyUpdate" data-i18n="update.applyNow">立即下载更新</button>
          <button type="button" id="ag-hs-btn-restart-host" class="ag-ns-btn is-primary" hidden data-ag-ns-action="restartHost" data-i18n="update.restartBtn">重启客户端生效</button>
          <button type="button" id="ag-hs-btn-verify-runtime" class="ag-ns-btn" data-ag-ns-action="verifyRuntime" data-i18n="hostSettings.btn.verify">校验运行态</button>
          <button type="button" id="ag-hs-btn-release-page" class="ag-ns-btn" data-ag-ns-action="openReleasePage" data-i18n="update.viewRelease">查看更新日志</button>
        </div>
      </div>

      <div id="ag-ns-row-update-proxy" class="ag-ns-row ag-ns-row-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="ag-ns-row-text">
            <div id="ag-ns-title-updateProxyMode" class="ag-ns-row-title" data-i18n="ns.updateProxy.title">更新代理网络</div>
            <div id="ag-ns-desc-updateProxyMode" class="ag-ns-row-desc" data-i18n="ns.updateProxy.desc">控制插件内检查更新与下载资产包时的联网方式，默认自动复用系统或插件代理</div>
          </div>
          <div class="ag-ns-control">
            <div class="ag-ns-seg" role="radiogroup" aria-labelledby="ag-ns-title-updateProxyMode" aria-describedby="ag-ns-desc-updateProxyMode" data-ag-ns-seg="updateProxyMode">
              <button type="button" id="ag-ns-btn-update-proxy-auto" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="auto" data-update-proxy-mode="auto" data-i18n="ns.updateProxy.modeAuto">自动（系统 / 插件代理）</button>
              <button type="button" id="ag-ns-btn-update-proxy-custom" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="custom" data-update-proxy-mode="custom" data-i18n="ns.updateProxy.modeCustom">自定义代理</button>
              <button type="button" id="ag-ns-btn-update-proxy-direct" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="direct" data-update-proxy-mode="direct" data-i18n="ns.updateProxy.modeDirect">仅直连</button>
            </div>
          </div>
        </div>
        <div id="ag-ns-update-proxy-custom-wrap" class="ag-ns-control" style="width:100%" hidden>
          <input type="text" id="ag-ns-input-updateProxyUrl" class="ag-ns-input ag-ns-input-wide" data-ag-ns-input="updateProxyUrl" placeholder="http://127.0.0.1:7890 / socks5://127.0.0.1:1080" data-i18n-aria="ns.updateProxy.urlLabel" aria-label="自定义代理地址" autocomplete="off" spellcheck="false" />
        </div>
        <div id="ag-ns-update-proxy-feedback" class="ag-ns-note-box" role="status" aria-live="polite" hidden></div>
      </div>

      <div id="ag-ns-row-auto-check-update" class="ag-ns-row is-switch-row" data-switch-row="autoCheckUpdate">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-autoCheckUpdate" class="ag-ns-row-title" data-i18n="ns.autoCheckUpdate.title">启动时自动检查更新但不自动安装</div>
          <div id="ag-ns-desc-autoCheckUpdate" class="ag-ns-row-desc" data-i18n="ns.autoCheckUpdate.desc">发现新版本时仅在界面内提示</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-autoCheckUpdate" class="ag-ns-switch-state" data-ag-ns-sw-status="autoCheckUpdate" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-autoCheckUpdate" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="autoCheckUpdate" aria-labelledby="ag-ns-title-autoCheckUpdate" aria-describedby="ag-ns-desc-autoCheckUpdate"></button>
          </div>
        </div>
      </div>

      <div id="ag-ns-row-beta-channel" class="ag-ns-row is-switch-row" data-switch-row="betaChannel">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-betaChannel" class="ag-ns-row-title" data-i18n="hostSettings.beta.label">接收预发布测试版本</div>
          <div id="ag-ns-desc-betaChannel" class="ag-ns-row-desc" data-i18n="hostSettings.beta.desc">开启后检查更新可获取 Beta 通道版本</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-betaChannel" class="ag-ns-switch-state" data-ag-ns-sw-status="betaChannel" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-betaChannel" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="betaChannel" aria-labelledby="ag-ns-title-betaChannel" aria-describedby="ag-ns-desc-betaChannel"></button>
          </div>
        </div>
      </div>

    </div>
  </div>

  <!-- 压缩与内核：常驻守护与宿主路径 -->
  <div id="ag-ns-sec-host-guard" class="ag-ns-group" data-section-id="settings-host-guard-card" data-ag-ns-subpage="updates" data-ag-ns-flat-tab="kernel" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.hostGuard.title">宿主更新后自动恢复</h2>
    <div class="ag-ns-card">
      <!-- 自定义 Antigravity 安装路径 -->
      <div class="ag-ns-row ag-ns-row-stack" id="ag-ns-row-install-path">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="ns.installPath.title">Antigravity 实际安装路径</div>
            <div id="ag-ns-install-path-desc" class="ag-ns-row-desc" data-i18n="ns.installPath.desc">支持非默认盘安装目录或 resources/app.asar 路径，留空时自动探测</div>
          </div>
          <span id="ag-ns-install-path-badge" class="ag-ns-pill" hidden></span>
        </div>
        <div id="ag-ns-install-path-detected" class="ag-ns-note-box"></div>
        <div class="ag-ns-control" style="width:100%">
          <input type="text" id="ag-ns-input-hostInstallPath" class="ag-ns-input ag-ns-input-wide" data-ag-ns-input="hostInstallPath" placeholder="F:\\Apps\\Antigravity" autocomplete="off" spellcheck="false" />
          <button type="button" id="ag-ns-btn-browse-install-path" class="ag-ns-btn" data-ag-ns-action="browseHostInstallPath" data-i18n="ns.installPath.browse">选择路径</button>
          <button type="button" id="ag-ns-btn-save-install-path" class="ag-ns-btn is-primary" data-ag-ns-action="saveHostInstallPath" data-i18n="ns.installPath.save">保存路径</button>
          <button type="button" id="ag-ns-btn-clear-install-path" class="ag-ns-btn" data-ag-ns-action="clearHostInstallPath" data-i18n="ns.installPath.clear">恢复自动探测</button>
        </div>
        <div id="ag-ns-install-path-feedback" class="ag-ns-note-box" hidden></div>
      </div>

      <div class="ag-ns-row ag-ns-row-stack is-switch-row" id="ag-ns-row-host-guard" data-switch-row="hostGuardEnabled">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="ag-ns-row-text">
            <div id="ag-ns-title-hostGuardEnabled" class="ag-ns-row-title" data-i18n="ns.hostGuard.title">宿主更新后自动恢复</div>
            <div id="ag-ns-host-guard-desc" class="ag-ns-row-desc" data-i18n="ns.hostGuard.desc">开启后常驻监听宿主覆盖并在安全时机自动恢复已启用模块</div>
          </div>
          <div class="ag-ns-control">
            <span id="ag-ns-host-guard-badge" class="ag-ns-pill" hidden></span>
            <div class="ag-ns-switch-wrap">
              <span id="ag-ns-status-hostGuardEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="hostGuardEnabled" aria-live="polite" hidden></span>
              <button type="button" id="ag-ns-sw-hostGuardEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ns-switch="hostGuardEnabled" aria-labelledby="ag-ns-title-hostGuardEnabled" aria-describedby="ag-ns-host-guard-desc"></button>
            </div>
          </div>
        </div>
        <div id="ag-ns-host-guard-meta" class="ag-ns-note-box"></div>
        <div id="ag-ns-host-guard-legacy-prompt" class="ag-ns-note-box" hidden style="display:flex;flex-direction:column;gap:8px;border:1px solid var(--ag-warn-border, rgba(245,158,11,.35));padding:10px 12px;border-radius:8px;">
          <div id="ag-ns-host-guard-legacy-desc" data-i18n="ns.hostGuard.legacyPromptDesc">旧版本检测到自动恢复当前处于关闭状态，无法判断是卸载导致还是手动关闭，请选择后续策略</div>
          <div class="ag-ns-control">
            <button type="button" id="ag-ns-btn-host-guard-legacy-enable" class="ag-ns-btn is-primary" data-ag-ns-action="hostGuardLegacyEnable" data-i18n="ns.hostGuard.legacyPromptEnable">开启自动恢复</button>
            <button type="button" id="ag-ns-btn-host-guard-legacy-keepoff" class="ag-ns-btn" data-ag-ns-action="hostGuardLegacyKeepOff" data-i18n="ns.hostGuard.legacyPromptKeepOff">保持关闭</button>
          </div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-btn-host-guard-check" class="ag-ns-btn" data-ag-ns-action="hostGuardCheck" data-i18n="ns.hostGuard.btnCheck">刷新状态</button>
          <button type="button" id="ag-ns-btn-host-guard-recover" class="ag-ns-btn is-primary" hidden data-ag-ns-action="hostGuardRecover" data-i18n="ns.hostGuard.btnRecover">立即恢复</button>
        </div>
      </div>
    </div>
  </div>

  <!-- 配置备份、跨设备同步与 Remote Control MCP 联动（语言与关于） -->
  ` + cfgSyncCardHtml + `

  <!-- 本地数据与诊断（语言与关于） -->
  <div id="ag-ns-sec-data" class="ag-ns-group" data-section-id="settings-diag-card" data-ag-ns-subpage="updates" data-ag-ns-flat-tab="about" hidden>
    <h2 class="ag-ns-group-title" data-i18n="ns.group.data">本地数据与诊断</h2>
    <div class="ag-ns-card">
      <div id="ag-ns-row-diagnostics" class="ag-ns-row ag-ns-row-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="ag-ns-row-text">
            <div id="ag-hs-sec-diag" class="ag-ns-row-title" data-i18n="hostSettings.sec.diag">诊断日志与状态导出</div>
            <div class="ag-ns-row-desc" data-i18n="ns.exportDiag.desc">用于排查采集异常或备份当前运行态信息</div>
          </div>
          <div class="ag-ns-control">
            <button type="button" id="ag-hs-btn-copy-diag" class="ag-ns-btn" data-ag-ns-action="copyDiag" data-i18n="hostSettings.btn.copyDiag">复制诊断信息</button>
            <button type="button" id="ag-ns-btn-export-diag" class="ag-ns-btn" data-ag-ns-action="exportDiag" data-i18n="ns.exportDiag.btn">导出诊断包</button>
          </div>
        </div>
        <div id="ag-hs-diag-summary" class="ag-ns-note-box"></div>
      </div>

      <div id="ag-ns-row-clear-cache" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="ns.clearCache.title">清理本地统计缓存</div>
          <div id="ag-ns-cache-size-desc" class="ag-ns-row-desc">当前占用 0 KB · 清理不影响原有配置项</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-btn-clear-cache" class="ag-ns-btn ag-ns-btn-danger" data-ag-ns-action="clearCache" data-i18n="ns.clearCache.btn">清理缓存</button>
        </div>
      </div>
    </div>
  </div>

  <!-- 下一句预测开启时，若总开关未开启则弹出同一个风险确认框 -->
  <div id="ag-ns-direct-query-confirm" class="ag-ac-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ag-ns-dq-confirm-title" hidden>
    <div class="ag-ac-modal-card">
      <h3 id="ag-ns-dq-confirm-title" class="ag-ac-modal-title">
        <span data-i18n="ns.directBackupQuota.confirmTitle">确认开启「允许插件直接请求 Google 接口（有封号风险）」？</span>
        <span class="ag-ac-modal-badge-risk" data-i18n="ns.riskBadge">风险提示</span>
      </h3>
      <p id="ag-ns-dq-confirm-body" class="ag-ac-modal-body" data-i18n="ns.directBackupQuota.confirmNextPromptBody">下一句预测会使用当前账号的额度直接请求 Google 模型接口，需要先开启「允许插件直接请求 Google 接口（有封号风险）」. Google 曾告知其他第三方工具，这类请求可能导致账号被标记或受限. 确认后将同时开启这两个开关；取消则两个都保持关闭. </p>
      <div class="ag-ac-modal-actions">
        <button type="button" id="ag-ns-dq-confirm-cancel" class="ag-ns-btn" data-i18n="ns.directBackupQuota.confirmCancel">保持关闭</button>
        <button type="button" id="ag-ns-dq-confirm-ok" class="ag-ns-btn is-danger" data-i18n="ns.directBackupQuota.confirmOk">我已知晓风险，确认开启</button>
      </div>
    </div>
  </div>

  <div id="ag-ns-toast" class="ag-ns-toast" role="status" aria-live="polite" hidden></div>
</section>
`.trim();
  }

  function closeAllNativeDropdowns(container, exceptWrap) {
    if (!container || typeof container.querySelectorAll !== 'function') return;
    var openWraps = container.querySelectorAll('.ag-ns-dd-wrap.is-open, .ag-ns-dd-wrap.is-external-popover');
    for (var i = 0; i < openWraps.length; i++) {
      var w = openWraps[i];
      if (w === exceptWrap) continue;
      if (w._agNsDdCtrl && typeof w._agNsDdCtrl.close === 'function') {
        w._agNsDdCtrl.close(false);
        continue;
      }
      w.classList?.remove?.('is-open', 'is-external-popover', 'open-up', 'align-right');
      var trig = w.querySelector ? w.querySelector('.ag-ns-dd-trigger') : null;
      if (trig) {
        trig.setAttribute?.('aria-expanded', 'false');
        trig.removeAttribute?.('aria-activedescendant');
      }
    }
    var raised = container.querySelectorAll('.ag-ns-row.is-dropdown-open, .ag-ns-card.is-dropdown-open, .ag-ns-group.is-dropdown-open, .ag-ac-details-section.is-dropdown-open');
    for (var j = 0; j < raised.length; j++) {
      if (exceptWrap && raised[j].contains && raised[j].contains(exceptWrap)) continue;
      raised[j].classList?.remove?.('is-dropdown-open');
    }
  }

  function collectNativeSelectEntries(sel) {
    var entries = [];
    if (!sel) return entries;
    var pushOpt = function (o) {
      if (!o || o.hidden || o.disabled) return;
      entries.push({
        value: String(o.value ?? ''),
        label: String(o.textContent || o.text || o.value || '').trim()
      });
    };
    var kids = sel.children ? Array.from(sel.children) : [];
    if (kids.length > 0) {
      for (var i = 0; i < kids.length; i++) {
        var child = kids[i];
        var tag = String(child?.tagName || '').toUpperCase();
        if (tag === 'OPTGROUP') {
          var subKids = child.children ? Array.from(child.children) : [];
          var visibleSub = [];
          for (var s = 0; s < subKids.length; s++) {
            if (subKids[s] && !subKids[s].hidden && !subKids[s].disabled) {
              visibleSub.push(subKids[s]);
            }
          }
          if (visibleSub.length > 0) {
            var gLabel = String(child.getAttribute?.('label') || child.label || '').trim();
            if (gLabel) entries.push({ isGroup: true, label: gLabel });
            for (var v = 0; v < visibleSub.length; v++) pushOpt(visibleSub[v]);
          }
        } else if (tag === 'OPTION') {
          pushOpt(child);
        }
      }
    }
    if (entries.length === 0 && sel.options) {
      var allOpts = Array.from(sel.options);
      for (var a = 0; a < allOpts.length; a++) pushOpt(allOpts[a]);
    }
    return entries;
  }

  function hasVisibleLegacyEmptyPlaceholder(sel) {
    if (!sel) return false;
    if (sel.getAttribute?.('data-legacy-placeholder') === 'true') return true;
    var opts = sel.options ? Array.from(sel.options) : [];
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      if (o && String(o.value ?? '') === '' && o.disabled && !o.hidden) {
        return true;
      }
    }
    return false;
  }

  function resolveNativeSelectLabel(sel) {
    if (!sel) return '';
    if (hasVisibleLegacyEmptyPlaceholder(sel)) {
      var opts0 = sel.options ? Array.from(sel.options) : [];
      for (var p = 0; p < opts0.length; p++) {
        if (opts0[p] && String(opts0[p].value ?? '') === '' && opts0[p].disabled && !opts0[p].hidden) {
          return String(opts0[p].textContent || opts0[p].text || '').trim();
        }
      }
    }
    var curVal = String(sel.value ?? '');
    var opts = sel.options ? Array.from(sel.options) : [];
    for (var i = 0; i < opts.length; i++) {
      if (String(opts[i].value ?? '') === curVal) {
        return String(opts[i].textContent || opts[i].text || curVal).trim();
      }
    }
    var entries = collectNativeSelectEntries(sel);
    for (var j = 0; j < entries.length; j++) {
      if (!entries[j].isGroup) return entries[j].label;
    }
    return curVal;
  }

  var _agNsDdInstanceSeq = 0;

  function enhanceNativeSelect(container, sel) {
    if (!container || !sel || sel._agNsDdCtrl) return sel?._agNsDdCtrl || null;
    var doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc || typeof doc.createElement !== 'function' || !sel.parentNode) return null;

    var ddBaseId = sel.id ? sel.id : ('ag-ns-dd-' + (++_agNsDdInstanceSeq));
    var key = sel.getAttribute?.('data-ag-ns-select') || sel.id || '';
    sel.classList?.add?.('is-enhanced');
    sel.setAttribute?.('aria-hidden', 'true');
    sel.setAttribute?.('tabindex', '-1');

    var wrap = doc.createElement('div');
    wrap.className = 'ag-ns-dd-wrap';
    wrap.setAttribute('data-dd-key', key);
    if (sel.id) wrap.setAttribute('data-dd-for', sel.id);

    var trigger = doc.createElement('button');
    trigger.type = 'button';
    trigger.className = 'ag-ns-dd-trigger';
    if (sel.id) trigger.id = sel.id + '-trigger';
    trigger.setAttribute('role', 'combobox');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', ddBaseId + '-menu');

    var labelEl = doc.createElement('span');
    labelEl.className = 'ag-ns-dd-label';

    var arrowEl = doc.createElement('span');
    arrowEl.className = 'ag-ns-dd-arrow';
    arrowEl.setAttribute('aria-hidden', 'true');
    arrowEl.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.25 6 7.75l3.5-3.5"/></svg>';

    trigger.appendChild(labelEl);
    trigger.appendChild(arrowEl);

    var menu = doc.createElement('div');
    menu.className = 'ag-ns-dd-menu';
    menu.setAttribute('role', 'listbox');
    menu.id = ddBaseId + '-menu';

    wrap.appendChild(trigger);
    wrap.appendChild(menu);
    sel.parentNode.insertBefore(wrap, sel.nextSibling);

    function extractLabelNodeText(lblNode) {
      if (!lblNode) return '';
      var containsControl = Boolean(
        typeof lblNode.contains === 'function'
        && (lblNode.contains(sel) || lblNode.contains(wrap))
      );
      if (containsControl) {
        if (typeof lblNode.cloneNode === 'function') {
          var cloned = lblNode.cloneNode(true);
          if (cloned && typeof cloned.querySelectorAll === 'function') {
            var toStrip = cloned.querySelectorAll('select, .ag-ns-dd-wrap');
            for (var s = 0; s < toStrip.length; s++) {
              toStrip[s].remove?.();
            }
            return String(cloned.textContent || '').replace(/\s+/g, ' ').trim();
          }
        }
        var childList = lblNode.childNodes ? Array.from(lblNode.childNodes) : [];
        if (childList.length) {
          var chunks = [];
          for (var c = 0; c < childList.length; c++) {
            var ch = childList[c];
            if (!ch || ch === sel || ch === wrap) continue;
            if (ch.nodeType === 1 && (String(ch.tagName || '').toUpperCase() === 'SELECT' || ch.classList?.contains?.('ag-ns-dd-wrap'))) continue;
            var piece = String(ch.textContent ?? ch.nodeValue ?? '').trim();
            if (piece) chunks.push(piece);
          }
          if (chunks.length) return chunks.join(' ').replace(/\s+/g, ' ').trim();
        }
      }
      return String(lblNode.textContent || '').replace(/\s+/g, ' ').trim();
    }

    function resolveSelectAccessibleLabel() {
      var directAria = String(sel.getAttribute?.('aria-label') || '').trim();
      if (directAria) return directAria;
      var parts = [];
      if (sel.labels && sel.labels.length) {
        for (var li = 0; li < sel.labels.length; li++) {
          var lt = extractLabelNodeText(sel.labels[li]);
          if (lt) parts.push(lt);
        }
      }
      if (!parts.length && sel.id) {
        var searchScope = (typeof sel.getRootNode === 'function' ? sel.getRootNode() : null) || container || doc;
        var allLabels = searchScope && typeof searchScope.querySelectorAll === 'function'
          ? searchScope.querySelectorAll('label[for]')
          : [];
        for (var fi = 0; fi < allLabels.length; fi++) {
          if (allLabels[fi].getAttribute?.('for') === sel.id) {
            var ft = extractLabelNodeText(allLabels[fi]);
            if (ft) parts.push(ft);
          }
        }
      }
      if (!parts.length && typeof sel.closest === 'function') {
        var wrapLabel = sel.closest('label');
        if (wrapLabel) {
          var wt = extractLabelNodeText(wrapLabel);
          if (wt) parts.push(wt);
        }
      }
      if (parts.length) return parts.join(' ');
      if (!String(sel.getAttribute?.('aria-labelledby') || '').trim() && typeof sel.closest === 'function') {
        var rowEl = sel.closest('.ag-ns-row');
        var rowTitle = rowEl && typeof rowEl.querySelector === 'function' ? rowEl.querySelector('.ag-ns-row-title') : null;
        var rt = String(rowTitle?.textContent || '').replace(/\s+/g, ' ').trim();
        if (rt) return rt;
      }
      return '';
    }

    function syncTriggerAriaAttributes() {
      var labelledBy = String(sel.getAttribute?.('aria-labelledby') || '').trim();
      if (labelledBy) {
        trigger.setAttribute('aria-labelledby', labelledBy);
      } else {
        trigger.removeAttribute?.('aria-labelledby');
      }
      var ariaLabelText = resolveSelectAccessibleLabel();
      if (ariaLabelText) {
        trigger.setAttribute('aria-label', ariaLabelText);
      } else {
        trigger.removeAttribute?.('aria-label');
      }
      var describedBy = String(sel.getAttribute?.('aria-describedby') || '').trim();
      if (describedBy) {
        trigger.setAttribute('aria-describedby', describedBy);
      } else {
        trigger.removeAttribute?.('aria-describedby');
      }
    }

    function syncActiveDescendant(activeItemEl) {
      var searchInputEl = menu.querySelector ? menu.querySelector('.ag-ns-dd-search-input') : null;
      var activeId = (activeItemEl && activeItemEl.id) ? String(activeItemEl.id) : '';
      if (activeId) {
        trigger.setAttribute('aria-activedescendant', activeId);
        if (searchInputEl) searchInputEl.setAttribute('aria-activedescendant', activeId);
      } else {
        trigger.removeAttribute?.('aria-activedescendant');
        if (searchInputEl) searchInputEl.removeAttribute?.('aria-activedescendant');
      }
    }

    var focusIdx = -1;
    var visibleOpts = [];
    var currentFilterKw = '';
    var lastRenderedSig = '';
    var lastMenuSearchMode = null;
    var lastMenuLang = '';
    var isPanelLangWheel = key === 'panelLanguage';
    var activeLangWheelOverlay = null;

    function resolvePanelLangMeta(code) {
      var redesign = typeof globalThis !== 'undefined' ? globalThis.AGPlanPageRedesign : null;
      var c = String(code || 'zh-CN');
      var nativeTxt = resolveNativeSelectLabel(sel);
      var enTxt = '';
      if (redesign && typeof redesign.getLanguageWheelCatalog === 'function') {
        var cat = redesign.getLanguageWheelCatalog(null, c);
        var hit = cat && cat.find ? cat.find(function (x) { return x.code === c; }) : null;
        if (hit) {
          nativeTxt = hit.nativeLabel || nativeTxt;
          enTxt = hit.enLabel || '';
        }
      }
      var flagSvg = (redesign && typeof redesign.renderLanguageFlagSvg === 'function')
        ? redesign.renderLanguageFlagSvg(c, 18)
        : '';
      return { code: c, nativeTxt: nativeTxt, enTxt: enTxt, flagSvg: flagSvg };
    }

    function detectSettingsThemeMode() {
      var hostNode = container && container.getRootNode ? container.getRootNode().host : null;
      var pageNode = container && container.closest ? container.closest('.ag-ns-page') : null;
      var themeAttr = (hostNode && (hostNode.getAttribute?.('data-theme') || hostNode.getAttribute?.('data-panel-tone')))
        || (pageNode && (pageNode.getAttribute?.('data-theme') || pageNode.getAttribute?.('data-panel-tone')))
        || (doc?.documentElement?.getAttribute?.('data-theme'))
        || '';
      return String(themeAttr).toLowerCase() === 'light' ? 'light' : 'dark';
    }

    function focusTriggerNoScroll() {
      if (typeof trigger.focus !== 'function') return;
      try { trigger.focus({ preventScroll: true }); } catch { trigger.focus(); }
    }

    function getUiLangHint() {
      var selLang = container.querySelector ? container.querySelector('[data-ag-ns-select="panelLanguage"]') : null;
      if (selLang && selLang.value) return selLang.value;
      var activeSeg = container.querySelector ? container.querySelector('[data-ag-ns-seg="panelLanguage"] .ag-ns-seg-btn.is-active') : null;
      return activeSeg?.getAttribute?.('data-val') || 'zh-CN';
    }

    function computeEntriesSig(entries, kw) {
      var parts = [String(kw || '')];
      for (var i = 0; i < entries.length; i++) {
        parts.push(entries[i].isGroup ? ('G:' + entries[i].label) : ('O:' + entries[i].value + '=' + entries[i].label));
      }
      return parts.join('|');
    }

    function updateSelectedVisualInPlace() {
      var isLegacy = hasVisibleLegacyEmptyPlaceholder(sel);
      var curVal = isLegacy ? '' : String(sel.value ?? '');
      var itemEls = menu.querySelectorAll ? menu.querySelectorAll('.ag-ns-dd-item') : [];
      for (var i = 0; i < itemEls.length; i++) {
        var itemEl = itemEls[i];
        var v = String(itemEl.getAttribute?.('data-value') ?? '');
        var isSel = !isLegacy && v === curVal;
        itemEl.classList?.toggle?.('is-selected', isSel);
        itemEl.setAttribute?.('aria-selected', isSel ? 'true' : 'false');
      }
    }

    function closeMenu(restoreFocus) {
      if (activeLangWheelOverlay) {
        var overlayToClose = activeLangWheelOverlay;
        activeLangWheelOverlay = null;
        try { overlayToClose.close({ restoreFocus: false }); } catch { }
      }
      wrap.classList?.remove?.('is-open', 'is-external-popover', 'open-up', 'align-right');
      menu.hidden = false;
      menu.removeAttribute?.('aria-hidden');
      trigger.setAttribute('aria-expanded', 'false');
      var row = wrap.closest ? wrap.closest('.ag-ns-row') : null;
      var card = wrap.closest ? wrap.closest('.ag-ns-card, .ag-ac-details-section') : null;
      var group = wrap.closest ? wrap.closest('.ag-ns-group') : null;
      if (row) row.classList?.remove?.('is-dropdown-open');
      if (card) card.classList?.remove?.('is-dropdown-open');
      if (group) group.classList?.remove?.('is-dropdown-open');
      focusIdx = -1;
      syncActiveDescendant(null);
      if (restoreFocus) focusTriggerNoScroll();
    }

    function selectEntry(entry) {
      if (!entry || entry.disabled) return;
      var wasLegacyPlaceholder = hasVisibleLegacyEmptyPlaceholder(sel);
      var changed = wasLegacyPlaceholder || (String(sel.value ?? '') !== String(entry.value ?? ''));
      if (wasLegacyPlaceholder) {
        sel.removeAttribute?.('data-legacy-placeholder');
        var opts = sel.options ? Array.from(sel.options) : [];
        for (var p = 0; p < opts.length; p++) {
          if (opts[p] && String(opts[p].value ?? '') === '' && opts[p].disabled) {
            opts[p].hidden = true;
          }
        }
      }
      sel.value = entry.value;
      syncLabel();
      closeMenu(true);
      if (changed) {
        if (typeof Event !== 'undefined') {
          sel.dispatchEvent?.(new Event('change', { bubbles: true }));
        } else {
          sel.dispatchEvent?.({ type: 'change', target: sel });
        }
      }
    }

    function setKeyboardFocus(nextIdx) {
      var itemEls = menu.querySelectorAll ? menu.querySelectorAll('.ag-ns-dd-item') : [];
      if (!itemEls.length) {
        focusIdx = -1;
        syncActiveDescendant(null);
        return;
      }
      focusIdx = Math.max(0, Math.min(nextIdx, itemEls.length - 1));
      for (var i = 0; i < itemEls.length; i++) {
        itemEls[i].classList?.toggle?.('is-focus', i === focusIdx);
      }
      syncActiveDescendant(itemEls[focusIdx] || null);
      try { itemEls[focusIdx]?.scrollIntoView?.({ block: 'nearest' }); } catch { }
    }

    function renderMenuItems(filterKw, forceRebuild) {
      var listBox = menu.querySelector ? menu.querySelector('.ag-ns-dd-list') : null;
      if (!listBox) return;

      var kw = String(filterKw || '').trim().toLowerCase();
      currentFilterKw = kw;
      var allEntries = collectNativeSelectEntries(sel);
      var sig = computeEntriesSig(allEntries, kw);
      if (!forceRebuild && sig === lastRenderedSig && listBox.children && listBox.children.length > 0) {
        updateSelectedVisualInPlace();
        return;
      }
      lastRenderedSig = sig;
      var menuScrollGuard = captureSettingsScrollGuard(menu, listBox, [listBox]);

      if (typeof listBox.replaceChildren === 'function') listBox.replaceChildren();
      else listBox.innerHTML = '';

      var isLegacy = hasVisibleLegacyEmptyPlaceholder(sel);
      var curVal = isLegacy ? '' : String(sel.value ?? '');
      var filtered = [];
      var pendingGroup = null;
      visibleOpts = [];

      for (var i = 0; i < allEntries.length; i++) {
        var entry = allEntries[i];
        if (entry.isGroup) {
          pendingGroup = entry;
          continue;
        }
        var hit = !kw || entry.label.toLowerCase().indexOf(kw) >= 0 || entry.value.toLowerCase().indexOf(kw) >= 0;
        if (hit) {
          if (pendingGroup) {
            filtered.push(pendingGroup);
            pendingGroup = null;
          }
          filtered.push(entry);
          visibleOpts.push(entry);
        }
      }

      if (visibleOpts.length === 0) {
        var lang = getUiLangHint();
        var emptyDiv = doc.createElement('div');
        emptyDiv.className = 'ag-ns-dd-empty';
        emptyDiv.setAttribute('role', 'status');
        emptyDiv.setAttribute('aria-live', 'polite');
        var tFnEmpty = typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function' ? globalThis.__AG_T_FOR_LANG__ : null;
        emptyDiv.textContent = tFnEmpty ? tFnEmpty(lang, 'common.noMatchingOptions') : 'No matching options';
        listBox.appendChild(emptyDiv);
        focusIdx = -1;
        syncActiveDescendant(null);
        return;
      }

      focusIdx = -1;
      var activeOptEl = null;
      var optCursor = 0;
      for (var j = 0; j < filtered.length; j++) {
        var it = filtered[j];
        if (it.isGroup) {
          var gEl = doc.createElement('div');
          gEl.className = 'ag-ns-dd-group';
          gEl.setAttribute('role', 'presentation');
          gEl.textContent = it.label;
          listBox.appendChild(gEl);
          continue;
        }
        var optIdx = optCursor++;
        var isSel = !isLegacy && it.value === curVal;
        var itemEl = doc.createElement('div');
        itemEl.id = ddBaseId + '-opt-' + optIdx;
        itemEl.className = 'ag-ns-dd-item' + (isSel ? ' is-selected' : '');
        itemEl.setAttribute('role', 'option');
        itemEl.setAttribute('aria-selected', isSel ? 'true' : 'false');
        itemEl.setAttribute('data-value', it.value);
        itemEl.setAttribute('data-index', String(optIdx));
        itemEl.title = it.label;

        var txt = doc.createElement('span');
        txt.className = 'ag-ns-dd-item-text';
        txt.textContent = it.label;

        var chk = doc.createElement('span');
        chk.className = 'ag-ns-dd-check';
        chk.setAttribute('aria-hidden', 'true');
        chk.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.2 6.3 4.9 9l4.9-5.8"/></svg>';

        itemEl.appendChild(txt);
        itemEl.appendChild(chk);
        listBox.appendChild(itemEl);
        if (isSel) {
          focusIdx = optIdx;
          activeOptEl = itemEl;
        }
      }
      if (wrap.classList?.contains?.('is-open')) {
        syncActiveDescendant(activeOptEl);
      }
      if (!kw) restoreSettingsScrollGuard(menuScrollGuard);
    }

    menu.addEventListener('mousedown', function (ev) {
      var itemNode = ev.target && ev.target.closest ? ev.target.closest('.ag-ns-dd-item') : null;
      if (itemNode && menu.contains(itemNode)) {
        ev.preventDefault?.();
      }
    });
    menu.addEventListener('click', function (ev) {
      var itemNode = ev.target && ev.target.closest ? ev.target.closest('.ag-ns-dd-item') : null;
      if (!itemNode || !menu.contains(itemNode)) return;
      ev.stopPropagation?.();
      var val = String(itemNode.getAttribute?.('data-value') ?? '');
      var hit = null;
      for (var i = 0; i < visibleOpts.length; i++) {
        if (String(visibleOpts[i].value ?? '') === val) { hit = visibleOpts[i]; break; }
      }
      if (!hit) {
        var fresh = collectNativeSelectEntries(sel);
        for (var j = 0; j < fresh.length; j++) {
          if (!fresh[j].isGroup && String(fresh[j].value ?? '') === val) { hit = fresh[j]; break; }
        }
      }
      if (hit) selectEntry(hit);
    });

    function buildMenu() {
      var allEntries = collectNativeSelectEntries(sel);
      var optionCount = 0;
      for (var i = 0; i < allEntries.length; i++) {
        if (!allEntries[i].isGroup) optionCount++;
      }
      var wantSearch = optionCount > 8;
      var lang = wantSearch ? getUiLangHint() : '';
      var existingList = menu.querySelector ? menu.querySelector('.ag-ns-dd-list') : null;
      var existingSearch = menu.querySelector ? menu.querySelector('.ag-ns-dd-search-input') : null;
      if (
        existingList
        && lastMenuSearchMode === wantSearch
        && Boolean(existingSearch) === wantSearch
        && (!wantSearch || lastMenuLang === lang)
      ) {
        if (existingSearch && existingSearch.value) {
          existingSearch.value = '';
        }
        renderMenuItems('', false);
        return existingSearch;
      }

      if (typeof menu.replaceChildren === 'function') menu.replaceChildren();
      else menu.innerHTML = '';
      lastRenderedSig = '';
      currentFilterKw = '';
      lastMenuSearchMode = wantSearch;
      lastMenuLang = lang;

      var searchInput = null;
      if (wantSearch) {
        var sWrap = doc.createElement('div');
        sWrap.className = 'ag-ns-dd-search-wrap';
        searchInput = doc.createElement('input');
        searchInput.type = 'text';
        searchInput.className = 'ag-ns-dd-search-input';
        var tFnSearch = typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function' ? globalThis.__AG_T_FOR_LANG__ : null;
        searchInput.placeholder = tFnSearch ? tFnSearch(lang, 'common.searchPlaceholder') : 'Search...';
        searchInput.setAttribute('aria-label', searchInput.placeholder);
        searchInput.addEventListener('click', function (ev) { ev?.stopPropagation?.(); });
        searchInput.addEventListener('compositionstart', function () { searchInput._agComposing = true; });
        searchInput.addEventListener('compositionend', function (ev) {
          searchInput._agComposing = false;
          renderMenuItems(ev.target ? ev.target.value : '', false);
        });
        searchInput.addEventListener('input', function (ev) {
          if (searchInput._agComposing || ev?.isComposing) return;
          renderMenuItems(ev.target ? ev.target.value : '', false);
        });
        searchInput.addEventListener('keydown', handleOpenKeydown);
        sWrap.appendChild(searchInput);
        menu.appendChild(sWrap);
      }

      var listBox = doc.createElement('div');
      listBox.className = 'ag-ns-dd-list';
      menu.appendChild(listBox);

      renderMenuItems('', true);
      return searchInput;
    }

    function openMenu() {
      if (trigger.disabled || sel.disabled) return;
      closeAllNativeDropdowns(container, wrap);
      var redesign = typeof globalThis !== 'undefined' ? globalThis.AGPlanPageRedesign : null;
      if (isPanelLangWheel && redesign && typeof redesign.openLanguageWheelPopover === 'function') {
        var curLang = String(sel.value || 'zh-CN');
        wrap.classList?.add?.('is-external-popover', 'is-open');
        menu.hidden = true;
        menu.setAttribute?.('aria-hidden', 'true');
        trigger.setAttribute('aria-expanded', 'true');
        var tFn = typeof globalThis !== 'undefined' && typeof globalThis.__AG_T_FOR_LANG__ === 'function'
          ? function (k) { return globalThis.__AG_T_FOR_LANG__(curLang, k); }
          : function (k) { return nsT(k, null, k); };
        activeLangWheelOverlay = redesign.openLanguageWheelPopover({
          doc: doc,
          win: typeof window !== 'undefined' ? window : null,
          triggerEl: trigger,
          scopeEl: (trigger.closest && trigger.closest('.ag-ns-page')) || (container.querySelector && container.querySelector('.ag-ns-page')) || container,
          currentLang: curLang,
          theme: detectSettingsThemeMode(),
          t: tFn,
          onClose: function () {
            activeLangWheelOverlay = null;
            wrap.classList?.remove?.('is-open', 'is-external-popover', 'open-up', 'align-right');
            menu.hidden = false;
            menu.removeAttribute?.('aria-hidden');
            trigger.setAttribute('aria-expanded', 'false');
          },
          onSelect: function (nextCode) {
            activeLangWheelOverlay = null;
            wrap.classList?.remove?.('is-open', 'is-external-popover', 'open-up', 'align-right');
            menu.hidden = false;
            menu.removeAttribute?.('aria-hidden');
            trigger.setAttribute('aria-expanded', 'false');
            selectEntry({ value: nextCode, label: nextCode, disabled: false });
          }
        });
        if (activeLangWheelOverlay) return;
        wrap.classList?.remove?.('is-external-popover', 'is-open');
        menu.hidden = false;
        menu.removeAttribute?.('aria-hidden');
        trigger.setAttribute('aria-expanded', 'false');
      }
      wrap.classList?.remove?.('is-external-popover');
      menu.hidden = false;
      menu.removeAttribute?.('aria-hidden');
      var searchInput = buildMenu();

      try {
        var rect = trigger.getBoundingClientRect ? trigger.getBoundingClientRect() : null;
        var rootHost = container.getRootNode ? container.getRootNode().host : null;
        var hostRect = rootHost && rootHost.getBoundingClientRect ? rootHost.getBoundingClientRect() : null;
        var viewBottom = hostRect && hostRect.height > 0 ? Math.min(hostRect.bottom, (typeof window !== 'undefined' ? window.innerHeight : 900)) : (typeof window !== 'undefined' ? window.innerHeight : 900);
        var viewTop = hostRect && hostRect.height > 0 ? Math.max(hostRect.top, 0) : 0;
        var viewRight = hostRect && hostRect.width > 0 ? hostRect.right : (typeof window !== 'undefined' ? window.innerWidth : 1200);
        if (rect && rect.height > 0) {
          var spaceBelow = viewBottom - rect.bottom;
          var spaceAbove = rect.top - viewTop;
          var openUp = spaceBelow < 240 && spaceAbove > spaceBelow;
          if (openUp) wrap.classList?.add?.('open-up');
          else wrap.classList?.remove?.('open-up');
          var availDirSpace = Math.floor((openUp ? spaceAbove : spaceBelow) - 14);
          if (Number.isFinite(availDirSpace) && availDirSpace > 0) {
            menu.style.maxHeight = Math.max(120, Math.min(260, availDirSpace)) + 'px';
          }
          if (rect.left + Math.max(rect.width, 200) > viewRight - 10) wrap.classList?.add?.('align-right');
          else wrap.classList?.remove?.('align-right');
        }
      } catch {
        wrap.classList?.remove?.('open-up', 'align-right');
      }

      var row = wrap.closest ? wrap.closest('.ag-ns-row') : null;
      var card = wrap.closest ? wrap.closest('.ag-ns-card, .ag-ac-details-section') : null;
      var group = wrap.closest ? wrap.closest('.ag-ns-group') : null;
      if (row) row.classList?.add?.('is-dropdown-open');
      if (card) card.classList?.add?.('is-dropdown-open');
      if (group) group.classList?.add?.('is-dropdown-open');

      wrap.classList?.add?.('is-open');
      trigger.setAttribute('aria-expanded', 'true');
      if (focusIdx >= 0) {
        setKeyboardFocus(focusIdx);
      } else {
        syncActiveDescendant(null);
      }

      if (searchInput && typeof searchInput.focus === 'function') {
        try { searchInput.focus({ preventScroll: true }); } catch { searchInput.focus(); }
      }
    }

    function handleOpenKeydown(ev) {
      if (!wrap.classList?.contains?.('is-open') || activeLangWheelOverlay) return;
      if (ev?.isComposing || ev?.keyCode === 229 || ev?.target?._agComposing) return;
      var isSearchTarget = Boolean(ev.target && ev.target.classList && ev.target.classList.contains('ag-ns-dd-search-input'));
      var hasSearchVal = isSearchTarget && String(ev.target.value || '').length > 0;
      if (ev.key === 'ArrowDown') {
        ev.preventDefault?.();
        setKeyboardFocus(focusIdx < 0 ? 0 : focusIdx + 1);
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault?.();
        setKeyboardFocus(focusIdx <= 0 ? 0 : focusIdx - 1);
      } else if (ev.key === 'Home') {
        if (hasSearchVal) return;
        ev.preventDefault?.();
        setKeyboardFocus(0);
      } else if (ev.key === 'End') {
        if (hasSearchVal) return;
        ev.preventDefault?.();
        setKeyboardFocus(Math.max(0, visibleOpts.length - 1));
      } else if (ev.key === 'Enter') {
        ev.preventDefault?.();
        if (focusIdx >= 0 && visibleOpts[focusIdx]) selectEntry(visibleOpts[focusIdx]);
        else if (visibleOpts.length === 1) selectEntry(visibleOpts[0]);
      } else if (ev.key === 'Escape') {
        ev.preventDefault?.();
        if (hasSearchVal) {
          ev.target.value = '';
          renderMenuItems('', false);
          return;
        }
        closeMenu(true);
      } else if (ev.key === 'Tab') {
        closeMenu(false);
      }
    }

    trigger.addEventListener('click', function (ev) {
      ev?.stopPropagation?.();
      if (wrap.classList?.contains?.('is-open')) closeMenu(false);
      else openMenu();
    });

    trigger.addEventListener('keydown', function (ev) {
      var isOpen = Boolean(wrap.classList?.contains?.('is-open'));
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault?.();
        if (isOpen && ev.key === 'Enter') handleOpenKeydown(ev);
        else if (isOpen) closeMenu(false);
        else openMenu();
      } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        ev.preventDefault?.();
        if (!isOpen) openMenu();
        else handleOpenKeydown(ev);
      } else if (ev.key === 'Escape' && isOpen) {
        ev.preventDefault?.();
        closeMenu(true);
      }
    });

    function escLangHtml(s) {
      return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function syncLabel() {
      var txt = resolveNativeSelectLabel(sel);
      if (isPanelLangWheel) {
        var meta = resolvePanelLangMeta(sel.value || 'zh-CN');
        var showEn = meta.enTxt && meta.enTxt !== meta.nativeTxt;
        if (meta.flagSvg) {
          var nextSig = meta.code + '|' + meta.nativeTxt + '|' + meta.enTxt;
          if (labelEl._agLangSig !== nextSig) {
            labelEl._agLangSig = nextSig;
            labelEl.innerHTML = '<span class="ag-ns-lang-trigger-inner">'
              + meta.flagSvg
              + '<span class="ag-ns-lang-native" lang="' + escLangHtml(meta.code) + '">' + escLangHtml(meta.nativeTxt) + '</span>'
              + (showEn ? '<span class="ag-ns-lang-en" lang="en">' + escLangHtml(meta.enTxt) + '</span>' : '')
              + '</span>';
          }
        } else if (labelEl.textContent !== txt) {
          labelEl.textContent = txt;
        }
        trigger.title = showEn ? (meta.nativeTxt + ' · ' + meta.enTxt) : meta.nativeTxt;
      } else {
        if (labelEl.textContent !== txt) labelEl.textContent = txt;
        trigger.title = txt;
      }
      trigger.disabled = Boolean(sel.disabled);
      syncTriggerAriaAttributes();
      if (wrap.classList?.contains?.('is-open') && !activeLangWheelOverlay) {
        renderMenuItems(currentFilterKw, false);
      }
    }

    syncLabel();
    var ctrl = { wrap: wrap, trigger: trigger, menu: menu, sync: syncLabel, close: closeMenu, open: openMenu };
    sel._agNsDdCtrl = ctrl;
    wrap._agNsDdCtrl = ctrl;
    return ctrl;
  }

  function syncAllNativeSelectDropdowns(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return;
    var selects = container.querySelectorAll('[data-ag-ns-select], select.ag-ns-select, [data-ag-tfx-select]');
    for (var i = 0; i < selects.length; i++) {
      var ctrl = selects[i]._agNsDdCtrl || enhanceNativeSelect(container, selects[i]);
      if (ctrl && typeof ctrl.sync === 'function') ctrl.sync();
    }
  }

  var GLISSE_REST = [1024, 58.9, 676, 47.8];
  var GLISSE_DRAG = [2500, 94, 576, 44.2];
  var GLISSE_LENS_PROFILE = {
    dark: {
      zoom: 1.32, squeeze: 1.6, dispersion: 0.05, bezel: 11, superellipse: 2.6,
      filterTail: 'saturate(1.10)',
      rimShine: 0.82, rimEdge: [205, 225, 255, 0.30], trackShine: 0.20
    },
    light: {
      zoom: 1.28, squeeze: 1.4, dispersion: 0.035, bezel: 11, superellipse: 2.6,
      filterTail: 'saturate(1.10)',
      rimShine: 0.66, rimEdge: [15, 23, 42, 0.14], trackShine: 0.20
    }
  };
  var GLISSE_LENS_HALF_RATIO = 0.45;
  var GLISSE_FILTER_CACHE_MAX = 16;
  var GLISSE_SVG_NS = 'http://www.w3.org/2000/svg';

  function advanceGlisseSpring(s, dt) {
    if (!(dt > 0)) return;
    var x = s.value - s.target;
    var v = s.velocity;
    var half = s.damping * 0.5;
    var discriminant = half * half - s.stiffness;
    if (Math.abs(discriminant) < 1e-4) {
      var decay = Math.exp(-half * dt);
      var b = v + half * x;
      s.value = s.target + decay * (x + b * dt);
      s.velocity = decay * (v - half * b * dt);
    } else if (discriminant > 0) {
      var root = Math.sqrt(discriminant);
      var r1 = -half + root;
      var r2 = -half - root;
      var a = (v - r2 * x) / (r1 - r2);
      var b2 = x - a;
      var e1 = Math.exp(r1 * dt);
      var e2 = Math.exp(r2 * dt);
      s.value = s.target + a * e1 + b2 * e2;
      s.velocity = a * r1 * e1 + b2 * r2 * e2;
    } else {
      var omega = Math.sqrt(-discriminant);
      var decay2 = Math.exp(-half * dt);
      var cos = Math.cos(omega * dt);
      var sin = Math.sin(omega * dt);
      s.value = s.target + decay2 * (x * cos + ((v + half * x) / omega) * sin);
      s.velocity = decay2 * (v * cos - ((half * v + s.stiffness * x) / omega) * sin);
    }
  }

  var GLISSE_BEZEL = (function () {
    var samples = new Float32Array(256);
    var most = 0;
    for (var i = 0; i < samples.length; i++) {
      var t = Math.max(0.004, i / (samples.length - 1));
      var surface = Math.pow(1 - Math.pow(1 - t, 4), 0.25);
      var incident = Math.atan(Math.pow(1 - t, 3) / Math.pow(surface, 3));
      var refracted = Math.asin(Math.sin(incident) / 1.5);
      samples[i] = Math.tan(incident - refracted) * (0.6 + surface);
      if (samples[i] > most) most = samples[i];
    }
    for (var j = 0; j < samples.length; j++) {
      samples[j] = most > 0 ? (samples[j] / most) : 0;
    }
    return samples;
  })();

  function glisseBezelSample(t) {
    var clamped = t < 0 ? 0 : (t > 1 ? 1 : t);
    var at = clamped * (GLISSE_BEZEL.length - 1);
    var lower = Math.floor(at);
    var upper = lower + 1 < GLISSE_BEZEL.length ? lower + 1 : lower;
    var a = GLISSE_BEZEL[lower];
    return a + (GLISSE_BEZEL[upper] - a) * (at - lower);
  }

  function glisseEdgeOf(x, y, halfW, halfH, radius, out) {
    var qx = Math.abs(x) - halfW + radius;
    var qy = Math.abs(y) - halfH + radius;
    if (qx > 0 && qy > 0) {
      var len = Math.hypot(qx, qy);
      out.distance = len - radius;
      out.x = len > 0 ? (qx / len) : 0;
      out.y = len > 0 ? (qy / len) : 0;
    } else if (qx > qy) {
      out.distance = qx - radius;
      out.x = 1;
      out.y = 0;
    } else {
      out.distance = qy - radius;
      out.x = 0;
      out.y = 1;
    }
  }

  function glisseRoundedDistance(x, y, halfW, halfH, radius) {
    var qx = Math.abs(x) - halfW + radius;
    var qy = Math.abs(y) - halfH + radius;
    return Math.hypot(qx > 0 ? qx : 0, qy > 0 ? qy : 0) + Math.min(qx > qy ? qx : qy, 0) - radius;
  }

  var _glisseBezelMapCache = new Map();
  var _glisseRimUrlCache = new Map();
  var _glisseRootSvgMap = typeof WeakMap === 'function' ? new WeakMap() : null;
  var _glisseFilterSeq = 0;

  function glisseEncodeRgbaToPng(doc, cols, rows, rgba) {
    if (!doc || typeof doc.createElement !== 'function') return '';
    try {
      var canvas = doc.createElement('canvas');
      canvas.width = cols;
      canvas.height = rows;
      var ctx = canvas.getContext && canvas.getContext('2d');
      if (!ctx || typeof ctx.createImageData !== 'function') return '';
      var img = ctx.createImageData(cols, rows);
      img.data.set(rgba);
      ctx.putImageData(img, 0, 0);
      return canvas.toDataURL('image/png');
    } catch (err) {
      return '';
    }
  }

  function buildGlisseBezelMaps(doc, width, height, radius, depth, density) {
    var w = Math.max(24, Math.round(width));
    var h = Math.max(16, Math.round(height));
    var r = Math.min(w * 0.5, h * 0.5, Math.max(0, Math.round(radius)));
    var d = Math.min(Math.min(w, h) * 0.48, Math.max(4, Math.round(depth)));
    var dens = density > 0 ? density : 1;
    var key = w + '|' + h + '|' + r + '|' + d + '|' + dens;
    var cached = _glisseBezelMapCache.get(key);
    if (cached) return cached;

    var cols = Math.max(16, Math.round(w * dens));
    var rows = Math.max(12, Math.round(h * dens));
    var across = new Uint8ClampedArray(cols * rows * 4);
    var down = new Uint8ClampedArray(cols * rows * 4);
    var halfW = w * 0.5;
    var halfH = h * 0.5;
    var round = Math.min(halfW, halfH, Math.max(r, d));

    for (var row = 0; row < rows; row++) {
      var y = ((row + 0.5) / rows) * h - halfH;
      for (var col = 0; col < cols; col++) {
        var x = ((col + 0.5) / cols) * w - halfW;
        var i = (row * cols + col) * 4;
        var edge = glisseRoundedDistance(x, y, halfW, halfH, r);
        var axVal = 128;
        var dyVal = 128;
        if (edge < 0 && -edge < d && d > 0) {
          var qx = Math.abs(x) - halfW + round;
          var qy = Math.abs(y) - halfH + round;
          var px = 0;
          var py = 0;
          if (qx > 0 && qy > 0) {
            var len = Math.hypot(qx, qy);
            if (len > 0) {
              px = (x < 0 ? -1 : 1) * (qx / len);
              py = (y < 0 ? -1 : 1) * (qy / len);
            }
          } else if (qx > qy) {
            px = x < 0 ? -1 : 1;
          } else {
            py = y < 0 ? -1 : 1;
          }
          var amount = glisseBezelSample(-edge / d);
          axVal = Math.round((0.5 - 0.5 * px * amount) * 255);
          dyVal = Math.round((0.5 - 0.5 * py * amount) * 255);
        }
        across[i] = across[i + 1] = across[i + 2] = axVal;
        across[i + 3] = 255;
        down[i] = down[i + 1] = down[i + 2] = dyVal;
        down[i + 3] = 255;
      }
    }

    var acrossUrl = glisseEncodeRgbaToPng(doc, cols, rows, across);
    var downUrl = glisseEncodeRgbaToPng(doc, cols, rows, down);
    if (!acrossUrl || !downUrl) return null;
    var res = { across: acrossUrl, down: downUrl, width: w, height: h, depth: d };
    _glisseBezelMapCache.set(key, res);
    return res;
  }

  var _glisseMagMapCache = new Map();

  function buildGlisseMagnifierMap(doc, width, height, radius, cfg) {
    var c = cfg || {};
    var w = Math.max(24, Math.round(width));
    var h = Math.max(16, Math.round(height));
    var r = Math.min(w * 0.5, h * 0.5, Math.max(0, Math.round(radius)));
    var zoom = Math.min(1.6, Math.max(1, Number(c.zoom) || 1.2));
    var n = Math.min(4, Math.max(2, Number(c.superellipse) || 2.6));
    var bezel = Math.max(4, Math.min(h * 0.5 * 0.8, Number(c.bezel) || 10));
    var squeeze = Math.min(Math.max(0, Number(c.squeeze) || 0), (bezel / 6.75) * 0.95);
    var dens = c.density > 0 ? c.density : 2;
    var disp = Math.min(0.12, Math.max(0, Number(c.dispersion) || 0));
    var key = w + '|' + h + '|' + r + '|' + zoom.toFixed(3) + '|' + n + '|' + bezel.toFixed(2) + '|' + squeeze.toFixed(2) + '|' + dens + '|' + disp.toFixed(3);
    var cached = _glisseMagMapCache.get(key);
    if (cached) {
      _glisseMagMapCache.delete(key);
      _glisseMagMapCache.set(key, cached);
      return cached;
    }

    var cols = Math.max(16, Math.round(w * dens));
    var rows = Math.max(12, Math.round(h * dens));
    var halfW = w * 0.5;
    var halfH = h * 0.5;
    var alpha = 1 - 1 / zoom;
    var dxs = new Float32Array(cols * rows);
    var dys = new Float32Array(cols * rows);
    var ws = new Float32Array(cols * rows);
    var maxAbs = 0;
    var at = { distance: 0, x: 0, y: 0 };

    for (var row = 0; row < rows; row++) {
      var y = ((row + 0.5) / rows) * h - halfH;
      var v = Math.abs(y) / halfH;
      for (var col = 0; col < cols; col++) {
        var x = ((col + 0.5) / cols) * w - halfW;
        var idx = row * cols + col;
        glisseEdgeOf(x, y, halfW, halfH, r, at);
        var depth = -at.distance;
        if (!(depth > 0)) continue;
        var ox = 0;
        var oy = 0;
        var u = Math.abs(x) / halfW;
        var rho = Math.pow(Math.pow(u, n) + Math.pow(v, n), 1 / n);
        if (rho < 1) {
          var k = 1 - rho * rho;
          var fall = alpha * k * k;
          ox -= x * fall;
          oy -= y * fall;
        }
        if (squeeze > 0 && depth < bezel) {
          var t = depth / bezel;
          var g = 6.75 * t * (1 - t) * (1 - t);
          var nx = (x < 0 ? -1 : 1) * at.x;
          var ny = (y < 0 ? -1 : 1) * at.y;
          ox += nx * squeeze * g;
          oy += ny * squeeze * g;
        }
        var wEdge = depth < bezel ? (1 - depth / bezel) : 0;
        ws[idx] = wEdge * wEdge;
        dxs[idx] = ox;
        dys[idx] = oy;
        var m = Math.max(Math.abs(ox), Math.abs(oy));
        if (m > maxAbs) maxAbs = m;
      }
    }

    var S = Math.max(0.5, maxAbs * 2 * (1 + disp) * 1.04);
    var encodeMap = function (sign) {
      var rgba = new Uint8ClampedArray(cols * rows * 4);
      for (var j = 0; j < cols * rows; j++) {
        var f = 1 + sign * disp * ws[j];
        var o = j * 4;
        rgba[o] = Math.round((0.5 + (dxs[j] * f) / S) * 255);
        rgba[o + 1] = Math.round((0.5 + (dys[j] * f) / S) * 255);
        rgba[o + 2] = 128;
        rgba[o + 3] = 255;
      }
      return glisseEncodeRgbaToPng(doc, cols, rows, rgba);
    };
    var url = encodeMap(0);
    if (!url) return null;
    var hasDisp = disp > 0.001;
    var urlR = hasDisp ? (encodeMap(1) || url) : url;
    var urlB = hasDisp ? (encodeMap(-1) || url) : url;
    var res = { url: url, urlR: urlR, urlB: urlB, dispersion: disp, scale: S, maxOffset: maxAbs, width: w, height: h, key: key };
    _glisseMagMapCache.set(key, res);
    if (_glisseMagMapCache.size > GLISSE_FILTER_CACHE_MAX) {
      _glisseMagMapCache.delete(_glisseMagMapCache.keys().next().value);
    }
    return res;
  }

  function buildGlisseRimUrl(doc, width, height, radius, shine, edgeRgba, density) {
    var w = Math.max(24, Math.round(width));
    var h = Math.max(16, Math.round(height));
    var r = Math.min(w * 0.5, h * 0.5, Math.max(0, Math.round(radius)));
    var dens = density > 0 ? density : 1.5;
    var edge = edgeRgba || [255, 255, 255, 0.14];
    var key = 'rim|' + w + '|' + h + '|' + r + '|' + shine.toFixed(2) + '|' + edge.join(',') + '|' + dens;
    var cached = _glisseRimUrlCache.get(key);
    if (cached) return cached;

    var RIM_WIDTH = 1.35;
    var EDGE_WIDTH = 0.65;
    var cols = Math.max(16, Math.round(w * dens));
    var rows = Math.max(12, Math.round(h * dens));
    var data = new Uint8ClampedArray(cols * rows * 4);
    var halfW = w * 0.5;
    var halfH = h * 0.5;
    var halfPx = 0.5 / dens;
    var band = 2 * RIM_WIDTH + 2 / dens;
    var at = { distance: 0, x: 0, y: 0 };

    for (var row = 0; row < rows; row++) {
      var y = ((row + 0.5) / rows) * h - halfH;
      var downDist = halfH - Math.abs(y);
      var inner = downDist > band ? (halfW - Math.max(band, downDist < r ? r : 0)) : 0;
      var skipFrom = inner > 0 ? Math.ceil(((halfW - inner) / w) * cols) : cols;
      var skipTo = cols - skipFrom;
      for (var col = 0; col < cols; col++) {
        if (col === skipFrom && skipTo > skipFrom) col = skipTo;
        var x = ((col + 0.5) / cols) * w - halfW;
        glisseEdgeOf(x, y, halfW, halfH, r, at);
        var depth = -at.distance;
        if (depth < -halfPx || depth > 2 * RIM_WIDTH) continue;
        var nx = (x < 0 ? -1 : 1) * at.x;
        var ny = (y < 0 ? -1 : 1) * at.y;
        var facing = Math.abs(nx + ny);
        var along = Math.max(0, depth) / (RIM_WIDTH * Math.sqrt(Math.max(1, facing)));
        var cover = Math.min(1, Math.max(0, (depth + halfPx) * dens));
        var lined = Math.min(1, Math.max(0, (Math.min(EDGE_WIDTH, depth + halfPx) - Math.max(0, depth - halfPx)) * dens));
        var light = along < 1 ? shine * Math.pow(Math.min(1, facing), 1.45) * (1 - Math.pow(along, 1.5)) * cover : 0;
        var line = edge[3] * lined * (1 - light);
        var alpha = light + line;
        if (alpha <= 0) continue;
        var i = (row * cols + col) * 4;
        data[i] = Math.round((255 * light + edge[0] * line) / alpha);
        data[i + 1] = Math.round((255 * light + edge[1] * line) / alpha);
        data[i + 2] = Math.round((255 * light + edge[2] * line) / alpha);
        data[i + 3] = Math.round(255 * Math.min(1, alpha));
      }
    }

    var url = glisseEncodeRgbaToPng(doc, cols, rows, data);
    if (url) _glisseRimUrlCache.set(key, url);
    return url;
  }

  function buildGlisseAlongRimUrl(doc, width, height, radius, shine, density) {
    var w = Math.max(32, Math.round(width / 4) * 4);
    var h = Math.max(18, Math.round(height));
    var r = Math.min(w * 0.5, h * 0.5, Math.max(0, Math.round(radius)));
    var dens = density > 0 ? density : 1;
    var key = 'along|' + w + '|' + h + '|' + r + '|' + shine.toFixed(2) + '|' + dens;
    var cached = _glisseRimUrlCache.get(key);
    if (cached) return cached;

    var RIM_WIDTH = 1.22;
    var GLOW = 0.31;
    var GLOW_FALL = 2.1;
    var GLOW_REACH = 7;
    var cols = Math.max(24, Math.round(w * dens));
    var rows = Math.max(12, Math.round(h * dens));
    var data = new Uint8ClampedArray(cols * rows * 4);
    var halfW = w * 0.5;
    var halfH = h * 0.5;
    var halfPx = 0.5 / dens;
    var band = GLOW_REACH + 2 / dens;
    var at = { distance: 0, x: 0, y: 0 };

    for (var row = 0; row < rows; row++) {
      var y = ((row + 0.5) / rows) * h - halfH;
      if (halfH - Math.abs(y) > band) continue;
      for (var col = 0; col < cols; col++) {
        var x = ((col + 0.5) / cols) * w - halfW;
        glisseEdgeOf(x, y, halfW, halfH, r, at);
        var depth = -at.distance;
        if (depth < -halfPx || depth > GLOW_REACH) continue;
        var facing = at.y;
        if (facing <= 0) continue;
        var inside = depth > 0 ? depth : 0;
        var along = inside / RIM_WIDTH;
        var line = along < 1 ? (1 - Math.pow(along, 1.5)) : 0;
        var glow = GLOW * Math.exp(-inside / GLOW_FALL) * (1 - inside / GLOW_REACH);
        var alpha = shine * (facing * facing * facing) * Math.max(line, glow) * Math.min(1, Math.max(0, (depth + halfPx) * dens));
        if (alpha <= 0) continue;
        var i = (row * cols + col) * 4;
        data[i] = data[i + 1] = data[i + 2] = 255;
        data[i + 3] = Math.round(255 * Math.min(1, alpha));
      }
    }

    var url = glisseEncodeRgbaToPng(doc, cols, rows, data);
    if (url) _glisseRimUrlCache.set(key, url);
    return url;
  }

  function createGlisseSvgEl(doc, tag, attrs) {
    var el = doc.createElementNS(GLISSE_SVG_NS, tag);
    if (attrs) {
      var keys = Object.keys(attrs);
      for (var i = 0; i < keys.length; i++) {
        el.setAttribute(keys[i], String(attrs[keys[i]]));
      }
    }
    return el;
  }

  function ensureGlisseSvgFilter(trackEl, doc, width, height, radius, depth) {
    if (!trackEl || !doc || typeof doc.createElementNS !== 'function') return null;
    var rootNode = typeof trackEl.getRootNode === 'function' ? trackEl.getRootNode() : doc;
    var mountParent = (rootNode && rootNode.nodeType === 11) ? rootNode : (doc.body || doc.documentElement);
    if (!mountParent || typeof mountParent.appendChild !== 'function') return null;

    var store = _glisseRootSvgMap ? _glisseRootSvgMap.get(mountParent) : null;
    if (!store || !store.svg || store.svg.isConnected === false) {
      var existingSvg = typeof mountParent.querySelector === 'function' ? mountParent.querySelector('svg[data-ag-glisse-svg-defs="1"]') : null;
      var defsEl = existingSvg && typeof existingSvg.querySelector === 'function' ? existingSvg.querySelector('defs') : null;
      if (!existingSvg) {
        existingSvg = createGlisseSvgEl(doc, 'svg', {
          'data-ag-glisse-svg-defs': '1',
          width: '0',
          height: '0',
          'aria-hidden': 'true'
        });
        existingSvg.style.position = 'absolute';
        existingSvg.style.width = '0';
        existingSvg.style.height = '0';
        existingSvg.style.overflow = 'hidden';
        existingSvg.style.pointerEvents = 'none';
        defsEl = createGlisseSvgEl(doc, 'defs');
        existingSvg.appendChild(defsEl);
        mountParent.appendChild(existingSvg);
      } else if (!defsEl) {
        defsEl = createGlisseSvgEl(doc, 'defs');
        existingSvg.appendChild(defsEl);
      }
      store = { svg: existingSvg, defs: defsEl, filters: new Map() };
      if (_glisseRootSvgMap) _glisseRootSvgMap.set(mountParent, store);
    }

    var fw = Math.max(24, Number(width.toFixed(1)));
    var fh = Math.max(16, Number(height.toFixed(1)));
    var qw = Math.max(24, Math.round(fw));
    var qh = Math.max(16, Math.round(fh));
    var qr = Math.min(qw * 0.5, qh * 0.5, Math.round(radius));
    var qd = Math.min(Math.min(qw, qh) * 0.42, Math.max(6, Math.round(depth)));
    var reach = Math.min(9.5, Math.max(5.5, qh * 0.23));
    var fKey = fw + '|' + fh + '|' + qr + '|' + qd + '|' + reach.toFixed(2);
    var existingId = store.filters.get(fKey);
    if (existingId && store.defs.querySelector && store.defs.querySelector('#' + existingId)) {
      return existingId;
    }

    var maps = buildGlisseBezelMaps(doc, qw, qh, qr, qd, 2);
    if (!maps) return null;

    var filterId = 'ag-glisse-lens-filter-' + (++_glisseFilterSeq);
    var filterEl = createGlisseSvgEl(doc, 'filter', {
      id: filterId,
      filterUnits: 'userSpaceOnUse',
      primitiveUnits: 'userSpaceOnUse',
      x: '0',
      y: '0',
      width: String(fw),
      height: String(fh),
      'color-interpolation-filters': 'sRGB'
    });

    filterEl.appendChild(createGlisseSvgEl(doc, 'feFlood', {
      x: '0',
      y: '0',
      width: String(fw),
      height: String(fh),
      'flood-color': 'rgb(128, 128, 128)',
      result: 'neutral'
    }));
    filterEl.appendChild(createGlisseSvgEl(doc, 'feImage', {
      href: maps.across,
      x: '0',
      y: '0',
      width: String(fw),
      height: String(fh),
      preserveAspectRatio: 'none',
      result: 'across-raw'
    }));
    filterEl.appendChild(createGlisseSvgEl(doc, 'feImage', {
      href: maps.down,
      x: '0',
      y: '0',
      width: String(fw),
      height: String(fh),
      preserveAspectRatio: 'none',
      result: 'down-raw'
    }));
    filterEl.appendChild(createGlisseSvgEl(doc, 'feComposite', {
      in: 'across-raw',
      in2: 'neutral',
      operator: 'over',
      result: 'across-grey'
    }));
    filterEl.appendChild(createGlisseSvgEl(doc, 'feComposite', {
      in: 'down-raw',
      in2: 'neutral',
      operator: 'over',
      result: 'down-grey'
    }));
    var halfAcross = createGlisseSvgEl(doc, 'feComponentTransfer', { in: 'across-grey', result: 'across-pull' });
    halfAcross.appendChild(createGlisseSvgEl(doc, 'feFuncA', { type: 'linear', slope: '0', intercept: '0.5' }));
    var halfDown = createGlisseSvgEl(doc, 'feComponentTransfer', { in: 'down-grey', result: 'down-pull' });
    halfDown.appendChild(createGlisseSvgEl(doc, 'feFuncA', { type: 'linear', slope: '0', intercept: '0.5' }));
    filterEl.appendChild(halfAcross);
    filterEl.appendChild(halfDown);

    var channels = [
      '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.3333 0',
      '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 0.3333 0',
      '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 0.3333 0'
    ];
    var scales = [reach * 1.06, reach * 1.0, reach * 0.94];
    for (var c = 0; c < 3; c++) {
      var sc = scales[c].toFixed(2);
      filterEl.appendChild(createGlisseSvgEl(doc, 'feDisplacementMap', {
        in: 'SourceGraphic',
        in2: 'across-pull',
        scale: sc,
        xChannelSelector: 'R',
        yChannelSelector: 'A',
        result: 'ax-' + c
      }));
      filterEl.appendChild(createGlisseSvgEl(doc, 'feDisplacementMap', {
        in: 'ax-' + c,
        in2: 'down-pull',
        scale: sc,
        xChannelSelector: 'A',
        yChannelSelector: 'R',
        result: 'ray-' + c
      }));
      filterEl.appendChild(createGlisseSvgEl(doc, 'feColorMatrix', {
        in: 'ray-' + c,
        type: 'matrix',
        values: channels[c],
        result: 'ch-' + c
      }));
    }
    filterEl.appendChild(createGlisseSvgEl(doc, 'feComposite', {
      in: 'ch-0',
      in2: 'ch-1',
      operator: 'arithmetic',
      k2: '1',
      k3: '1',
      result: 'ch-01'
    }));
    filterEl.appendChild(createGlisseSvgEl(doc, 'feComposite', {
      in: 'ch-01',
      in2: 'ch-2',
      operator: 'arithmetic',
      k2: '1',
      k3: '1',
      result: 'spread'
    }));
    filterEl.appendChild(createGlisseSvgEl(doc, 'feColorMatrix', {
      in: 'spread',
      type: 'matrix',
      values: '3 0 0 0 0  0 3 0 0 0  0 0 3 0 0  0 0 0 1 0',
      result: 'out'
    }));

    store.defs.appendChild(filterEl);
    store.filters.set(fKey, filterId);
    return filterId;
  }

  var _glisseFilterIdByKey = new Map();
  var _glisseDefsStores = new Set();
  var _glissePinnedFilterIds = new Map();

  function isGlisseFilterPinned(id) {
    var pinned = false;
    _glissePinnedFilterIds.forEach(function (ids) { if (ids && ids.indexOf(id) !== -1) pinned = true; });
    return pinned;
  }

  function touchGlisseFilterKey(fKey, id) {
    _glisseFilterIdByKey.delete(fKey);
    _glisseFilterIdByKey.set(fKey, id);
    if (_glisseFilterIdByKey.size <= GLISSE_FILTER_CACHE_MAX) return;
    var it = _glisseFilterIdByKey.keys();
    var guard = _glisseFilterIdByKey.size;
    while (_glisseFilterIdByKey.size > GLISSE_FILTER_CACHE_MAX && guard-- > 0) {
      var oldKey = it.next().value;
      var oldId = _glisseFilterIdByKey.get(oldKey);
      if (isGlisseFilterPinned(oldId)) continue;
      _glisseFilterIdByKey.delete(oldKey);
      _glisseDefsStores.forEach(function (store) {
        try {
          var el = store.defs && store.defs.querySelector ? store.defs.querySelector('#' + oldId) : null;
          if (el) {
            if (el.parentNode && typeof el.parentNode.removeChild === 'function') {
              el.parentNode.removeChild(el);
            } else if (typeof el.remove === 'function') {
              el.remove();
            }
          }
          if (store.filters) store.filters.delete(oldKey);
        } catch (e) { }
      });
    }
  }

  function getGlisseDefsStore(doc, mountParent) {
    if (!mountParent || typeof mountParent.appendChild !== 'function') return null;
    var store = _glisseRootSvgMap ? _glisseRootSvgMap.get(mountParent) : null;
    if (store && store.svg && store.svg.isConnected !== false) {
      _glisseDefsStores.add(store);
      return store;
    }
    var existingSvg = typeof mountParent.querySelector === 'function' ? mountParent.querySelector('svg[data-ag-glisse-svg-defs="1"]') : null;
    var defsEl = existingSvg && typeof existingSvg.querySelector === 'function' ? existingSvg.querySelector('defs') : null;
    if (!existingSvg) {
      existingSvg = createGlisseSvgEl(doc, 'svg', { 'data-ag-glisse-svg-defs': '1', width: '0', height: '0', 'aria-hidden': 'true' });
      existingSvg.style.position = 'absolute';
      existingSvg.style.width = '0';
      existingSvg.style.height = '0';
      existingSvg.style.overflow = 'hidden';
      existingSvg.style.pointerEvents = 'none';
      defsEl = createGlisseSvgEl(doc, 'defs');
      existingSvg.appendChild(defsEl);
      mountParent.appendChild(existingSvg);
    } else if (!defsEl) {
      defsEl = createGlisseSvgEl(doc, 'defs');
      existingSvg.appendChild(defsEl);
    }
    store = { svg: existingSvg, defs: defsEl, filters: new Map() };
    if (_glisseRootSvgMap) _glisseRootSvgMap.set(mountParent, store);
    _glisseDefsStores.add(store);
    return store;
  }

  function resolveGlisseSurfaceColor(trackEl, isLight) {
    var fallback = isLight ? 'rgb(255, 255, 255)' : 'rgb(24, 24, 24)';
    try {
      var doc = trackEl && trackEl.ownerDocument ? trackEl.ownerDocument : (typeof document !== 'undefined' ? document : null);
      var view = (doc && doc.defaultView) ? doc.defaultView : (typeof window !== 'undefined' ? window : null);
      if (!view || typeof view.getComputedStyle !== 'function') return fallback;
      var stepUp = function (node) {
        if (!node) return null;
        if (node.parentElement) return node.parentElement;
        var rn = typeof node.getRootNode === 'function' ? node.getRootNode() : null;
        return (rn && rn.host && rn.host !== node) ? rn.host : null;
      };
      var el = stepUp(trackEl);
      var steps = 0;
      while (el && steps < 40) {
        steps += 1;
        var cs = view.getComputedStyle(el);
        var bg = String((cs && cs.backgroundColor) || '');
        var m = bg.match(/rgba?\(([^)]+)\)/i);
        if (m) {
          var parts = m[1].split(/[\s,\/]+/).filter(Boolean);
          if (parts.length >= 3) {
            var rVal = parseFloat(parts[0]);
            var gVal = parseFloat(parts[1]);
            var bVal = parseFloat(parts[2]);
            var alpha = 1;
            if (parts.length >= 4) {
              var aRaw = parts[3];
              alpha = aRaw.indexOf('%') !== -1 ? (parseFloat(aRaw) / 100) : parseFloat(aRaw);
            }
            if (Number.isFinite(rVal) && Number.isFinite(gVal) && Number.isFinite(bVal) && Number.isFinite(alpha) && alpha >= 0.98) {
              return 'rgb(' + Math.round(rVal) + ', ' + Math.round(gVal) + ', ' + Math.round(bVal) + ')';
            }
          }
        }
        if (doc && el === doc.documentElement) break;
        var next = stepUp(el);
        if (!next || next === el) break;
        el = next;
      }
    } catch (e) { }
    return fallback;
  }

  function buildGlisseMagnifierFilterEl(doc, id, fw, fh, map, cfg) {
    var filterEl = createGlisseSvgEl(doc, 'filter', {
      id: id,
      filterUnits: 'userSpaceOnUse',
      primitiveUnits: 'userSpaceOnUse',
      x: '0', y: '0', width: String(fw), height: String(fh),
      'color-interpolation-filters': 'sRGB'
    });
    filterEl.appendChild(createGlisseSvgEl(doc, 'feFlood', {
      x: '0', y: '0', width: String(fw), height: String(fh),
      'flood-color': 'rgb(128, 128, 128)', result: 'neutral'
    }));
    filterEl.appendChild(createGlisseSvgEl(doc, 'feImage', {
      href: map.url, x: '0', y: '0', width: String(fw), height: String(fh),
      preserveAspectRatio: 'none', result: 'map-raw'
    }));
    filterEl.appendChild(createGlisseSvgEl(doc, 'feComposite', {
      in: 'map-raw', in2: 'neutral', operator: 'over', result: 'map'
    }));

    var srcIn = 'SourceGraphic';
    if (cfg && cfg.surface) {
      filterEl.appendChild(createGlisseSvgEl(doc, 'feFlood', {
        x: '0', y: '0', width: String(fw), height: String(fh),
        'flood-color': cfg.surface, 'flood-opacity': '1', result: 'surface'
      }));
      filterEl.appendChild(createGlisseSvgEl(doc, 'feComposite', {
        in: 'SourceGraphic', in2: 'surface', operator: 'over', result: 'flat'
      }));
      srcIn = 'flat';
    }
    var S = map.scale;
    var disp = Math.min(0.12, Math.max(0, Number(cfg && cfg.dispersion) || 0));
    if (disp <= 0.001 || !map.urlR || !map.urlB || map.urlR === map.url) {
      filterEl.appendChild(createGlisseSvgEl(doc, 'feDisplacementMap', {
        in: srcIn, in2: 'map', scale: S.toFixed(3),
        xChannelSelector: 'R', yChannelSelector: 'G', result: 'out'
      }));
      return filterEl;
    }
    var extraMaps = [['map-r-raw', 'map-r', map.urlR], ['map-b-raw', 'map-b', map.urlB]];
    for (var mi = 0; mi < extraMaps.length; mi++) {
      filterEl.appendChild(createGlisseSvgEl(doc, 'feImage', {
        href: extraMaps[mi][2], x: '0', y: '0', width: String(fw), height: String(fh),
        preserveAspectRatio: 'none', result: extraMaps[mi][0]
      }));
      filterEl.appendChild(createGlisseSvgEl(doc, 'feComposite', {
        in: extraMaps[mi][0], in2: 'neutral', operator: 'over', result: extraMaps[mi][1]
      }));
    }
    var channels = [
      '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 0.3333 0',
      '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 0.3333 0',
      '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 0.3333 0'
    ];
    var mapIns = ['map-r', 'map', 'map-b'];
    for (var ci = 0; ci < 3; ci++) {
      filterEl.appendChild(createGlisseSvgEl(doc, 'feDisplacementMap', {
        in: srcIn, in2: mapIns[ci], scale: S.toFixed(3),
        xChannelSelector: 'R', yChannelSelector: 'G', result: 'ray-' + ci
      }));
      filterEl.appendChild(createGlisseSvgEl(doc, 'feColorMatrix', {
        in: 'ray-' + ci, type: 'matrix', values: channels[ci], result: 'ch-' + ci
      }));
    }
    filterEl.appendChild(createGlisseSvgEl(doc, 'feComposite', { in: 'ch-0', in2: 'ch-1', operator: 'arithmetic', k2: '1', k3: '1', result: 'ch-01' }));
    filterEl.appendChild(createGlisseSvgEl(doc, 'feComposite', { in: 'ch-01', in2: 'ch-2', operator: 'arithmetic', k2: '1', k3: '1', result: 'spread' }));
    filterEl.appendChild(createGlisseSvgEl(doc, 'feColorMatrix', {
      in: 'spread', type: 'matrix', values: '3 0 0 0 0  0 3 0 0 0  0 0 3 0 0  0 0 0 1 0', result: 'out'
    }));
    return filterEl;
  }

  function ensureGlisseMagnifierFilter(trackEl, doc, width, height, radius, cfg) {
    if (!trackEl || !doc || typeof doc.createElementNS !== 'function') return null;
    var fw = Math.max(24, Number(Number(width).toFixed(1)));
    var fh = Math.max(16, Number(Number(height).toFixed(1)));
    var map = buildGlisseMagnifierMap(doc, fw, fh, radius, cfg);
    if (!map) return null;
    var disp = Math.min(0.12, Math.max(0, Number(cfg && cfg.dispersion) || 0));
    var fKey = 'mag|' + fw + '|' + fh + '|' + map.key + '|' + disp.toFixed(3) + '|' + String((cfg && cfg.surface) || '');
    var id = _glisseFilterIdByKey.get(fKey);
    if (!id) {
      id = 'ag-glisse-mag-' + (++_glisseFilterSeq);
    }
    touchGlisseFilterKey(fKey, id);
    var parents = [];
    var rootNode = typeof trackEl.getRootNode === 'function' ? trackEl.getRootNode() : null;
    if (rootNode && rootNode.nodeType === 11) parents.push(rootNode);
    var docParent = doc.body || doc.documentElement;
    if (docParent && parents.indexOf(docParent) === -1) parents.push(docParent);
    var mounted = false;
    for (var p = 0; p < parents.length; p++) {
      var store = getGlisseDefsStore(doc, parents[p]);
      if (!store || !store.defs) continue;
      if (typeof store.defs.querySelector === 'function' && store.defs.querySelector('#' + id)) {
        mounted = true;
        continue;
      }
      store.defs.appendChild(buildGlisseMagnifierFilterEl(doc, id, fw, fh, map, cfg));
      store.filters.set(fKey, id);
      mounted = true;
    }
    return mounted ? id : null;
  }

  function detectGlisseLightTheme(trackEl, doc) {
    try {
      var rootNode = typeof trackEl.getRootNode === 'function' ? trackEl.getRootNode() : null;
      var hostEl = rootNode && rootNode.host ? rootNode.host : null;
      var checkAttr = function (el) {
        if (!el || typeof el.getAttribute !== 'function') return null;
        var dt = el.getAttribute('data-panel-tone') || el.getAttribute('data-theme');
        if (dt === 'light') return true;
        if (dt === 'dark') return false;
        return null;
      };
      var v = checkAttr(hostEl);
      if (v !== null) return v;
      if (trackEl.closest) {
        var nearest = trackEl.closest('[data-theme], [data-panel-tone]');
        v = checkAttr(nearest);
        if (v !== null) return v;
      }
      var docEl = doc && doc.documentElement ? doc.documentElement : null;
      v = checkAttr(docEl);
      if (v !== null) return v;
      if (docEl && docEl.classList && (docEl.classList.contains('light-theme') || docEl.classList.contains('light'))) {
        return true;
      }
    } catch (e) { }
    return false;
  }

  function bindLiquidGlassPillTabs(trackEl, options) {
    if (!trackEl) return null;

    var opts = Object.assign({}, options || {});
    var itemSelector = opts.itemSelector || '.ag-ns-flat-tab, .ag-ns-seg-btn';
    var pillClass = opts.pillClass || 'ag-ns-glass-pill';
    var readyTrackClass = opts.readyTrackClass || 'has-glass-pill';

    var rootScopeForRegistry = typeof trackEl.getRootNode === 'function' ? trackEl.getRootNode() : null;
    if (rootScopeForRegistry && rootScopeForRegistry._agGlassPillCtrls instanceof Set) {
      rootScopeForRegistry._agGlassPillCtrls.forEach(function (entry) {
        if (!entry || !entry.ctrl || !entry.trackEl) {
          rootScopeForRegistry._agGlassPillCtrls.delete(entry);
          return;
        }
        if (entry.trackEl !== trackEl && entry.trackEl.isConnected === false) {
          try { entry.ctrl.destroy(); } catch (e) { }
          rootScopeForRegistry._agGlassPillCtrls.delete(entry);
        }
      });
    }

    if (trackEl._agGlassPillCtrl) {
      var prevCtrl = trackEl._agGlassPillCtrl;
      var prevCfg = prevCtrl._config || null;
      var configChanged = Boolean(
        prevCfg && (
          prevCfg.itemSelector !== itemSelector
          || prevCfg.pillClass !== pillClass
          || prevCfg.readyTrackClass !== readyTrackClass
        )
      );
      var shouldRecreate = Boolean(
        opts.reinit === true
        || opts.forceRebind === true
        || configChanged
        || prevCtrl.isDestroyed?.() === true
        || typeof prevCtrl.setOptions !== 'function'
      );
      if (!shouldRecreate) {
        if (options) {
          prevCtrl.setOptions(options);
        }
        return prevCtrl;
      }
      try { prevCtrl.destroy?.(); } catch (e) { }
    }

    var isSegControl = pillClass === 'ag-ns-seg-indicator' || Boolean(trackEl.classList?.contains?.('ag-ns-seg'));
    var growX = typeof opts.growX === 'number' ? opts.growX : (isSegControl ? 18 : 24);
    var growY = typeof opts.growY === 'number' ? opts.growY : (isSegControl ? 10 : 14);
    var doc = trackEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
    var win = (doc && doc.defaultView) ? doc.defaultView : (typeof window !== 'undefined' ? window : null);
    var ctrl = null;
    var registryEntry = null;
    var isTrackDisconnected = function () {
      return trackEl.isConnected === false;
    };
    var destroyIfTrackDisconnected = function () {
      if (isTrackDisconnected()) {
        if (ctrl) ctrl.destroy();
        return true;
      }
      return false;
    };

    var ensureThumbEl = function () {
      var el = trackEl.querySelector ? trackEl.querySelector(':scope > .' + pillClass) : null;
      if (!el && doc && typeof doc.createElement === 'function') {
        el = doc.createElement('span');
        el.className = pillClass + ' ag-glisse-thumb';
        el.setAttribute('aria-hidden', 'true');
        if (trackEl.firstChild) trackEl.insertBefore(el, trackEl.firstChild);
        else trackEl.appendChild(el);
      } else if (el && el.classList && !el.classList.contains('ag-glisse-thumb')) {
        el.classList.add('ag-glisse-thumb');
      }
      if (el && doc && typeof doc.createElement === 'function') {
        var sheen = el.querySelector ? el.querySelector(':scope > .ag-ns-glass-pill-sheen') : null;
        if (!sheen) {
          sheen = doc.createElement('span');
          sheen.className = 'ag-ns-glass-pill-sheen';
          sheen.setAttribute('aria-hidden', 'true');
          el.appendChild(sheen);
        }
      }
      return el;
    };

    var ensureLensEl = function () {
      var el = trackEl.querySelector ? trackEl.querySelector(':scope > .ag-glisse-lens') : null;
      if (!el && doc && typeof doc.createElement === 'function') {
        el = doc.createElement('span');
        el.className = 'ag-glisse-lens';
        el.setAttribute('aria-hidden', 'true');
        trackEl.appendChild(el);
      }
      if (el && doc && typeof doc.createElement === 'function') {
        var rim = el.querySelector ? el.querySelector(':scope > .ag-glisse-rim') : null;
        if (!rim) {
          rim = doc.createElement('span');
          rim.className = 'ag-glisse-rim';
          rim.setAttribute('aria-hidden', 'true');
          el.appendChild(rim);
        }
      }
      return el;
    };

    var pillEl = ensureThumbEl();
    var lensEl = ensureLensEl();

    var reducedMotionMql = null;
    var reducedMotionCached = null;
    var reducedMotionSubscribed = false;
    var onReducedMotionChange = function (ev) {
      if (destroyed || destroyIfTrackDisconnected()) return;
      reducedMotionCached = Boolean(ev && ev.matches);
    };
    try {
      if (win && typeof win.matchMedia === 'function') {
        reducedMotionMql = win.matchMedia('(prefers-reduced-motion: reduce)');
        if (reducedMotionMql) {
          reducedMotionCached = Boolean(reducedMotionMql.matches);
          if (typeof reducedMotionMql.addEventListener === 'function') {
            reducedMotionMql.addEventListener('change', onReducedMotionChange);
            reducedMotionSubscribed = true;
          } else if (typeof reducedMotionMql.addListener === 'function') {
            reducedMotionMql.addListener(onReducedMotionChange);
            reducedMotionSubscribed = true;
          }
        }
      }
    } catch (e) {
      reducedMotionMql = null;
      reducedMotionCached = null;
    }

    var isReducedMotion = function () {
      if (reducedMotionSubscribed && reducedMotionCached !== null) return reducedMotionCached;
      if (reducedMotionMql) return Boolean(reducedMotionMql.matches);
      try {
        return Boolean(win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
      } catch (e) {
        return false;
      }
    };

    var isReducedTransparency = function () {
      try {
        return Boolean(
          win && typeof win.matchMedia === 'function' &&
          win.matchMedia('(prefers-reduced-transparency: reduce), (prefers-contrast: more)').matches
        );
      } catch (e) {
        return false;
      }
    };

    var clamp = function (v, lo, hi) {
      return v < lo ? lo : (v > hi ? hi : v);
    };

    var getItems = function () {
      if (!trackEl.querySelectorAll) return [];
      return Array.from(trackEl.querySelectorAll(itemSelector)).filter(function (b) {
        return b && !b.hidden;
      });
    };

    var getEnabledItems = function () {
      return getItems().filter(function (b) {
        return !b.disabled && b.getAttribute?.('aria-disabled') !== 'true';
      });
    };

    var isItemActive = function (btn) {
      if (!btn) return false;
      if (typeof opts.isActive === 'function') return Boolean(opts.isActive(btn));
      return Boolean(
        btn.classList?.contains?.('is-active') ||
        btn.getAttribute?.('aria-selected') === 'true' ||
        btn.getAttribute?.('aria-checked') === 'true'
      );
    };

    var getActiveItem = function () {
      var items = getItems();
      for (var i = 0; i < items.length; i++) {
        if (isItemActive(items[i])) return items[i];
      }
      return items[0] || null;
    };

    var measureItemRect = function (btn, trackRect, clientLeft, clientTop, scaleX, scaleY) {
      if (!btn) return null;
      if (trackRect && trackRect.width > 0 && typeof btn.getBoundingClientRect === 'function') {
        var br = btn.getBoundingClientRect();
        if (br && br.width > 0 && br.height > 0) {
          return {
            btn: btn,
            x: (br.left - trackRect.left) / scaleX - clientLeft,
            y: (br.top - trackRect.top) / scaleY - clientTop,
            w: br.width / scaleX,
            h: br.height / scaleY
          };
        }
      }
      var ow = btn.offsetWidth || 0;
      var oh = btn.offsetHeight || 0;
      if (!(ow > 0 && oh > 0)) return null;
      return {
        btn: btn,
        x: btn.offsetLeft || 0,
        y: btn.offsetTop || 0,
        w: ow,
        h: oh
      };
    };

    var cachedRects = [];
    var trackBounds = { minX: 0, maxX: 0, minY: 0, maxY: 0, isMultiLine: false, width: 0, height: 0 };
    var baseW = 0;
    var baseH = 0;
    var lastOpticsKey = '';
    var activeFilterId = '';
    var lensFilterIds = { full: '', half: '' };
    var lensFilterTier = '';
    var lensFilterTail = '';
    var lensVisible = null;
    var lastLiftVar = -1;
    var pinToken = {};

    var refreshOpticsIfNeeded = function (force) {
      if (!pillEl || !lensEl || !doc) return;
      if (isReducedTransparency()) return;
      var tw = trackBounds.width;
      var th = trackBounds.height;
      if (!(tw > 0 && th > 0 && baseW > 0 && baseH > 0)) return;
      var isLight = detectGlisseLightTheme(trackEl, doc);
      var prof = isLight ? GLISSE_LENS_PROFILE.light : GLISSE_LENS_PROFILE.dark;
      var surface = resolveGlisseSurfaceColor(trackEl, isLight);
      var dpr = Math.min((win && win.devicePixelRatio) ? win.devicePixelRatio : 1, 2);
      var lw = Math.round(baseW + growX);
      var lh = Math.round(baseH + growY);
      var key = 'M3|' + (isLight ? 'L' : 'D') + '|' + surface + '|' + Math.round(tw / 4) * 4 + '|' + Math.round(th) + '|' + lw + '|' + lh + '|' + Math.round(baseW) + '|' + Math.round(baseH) + '|' + dpr.toFixed(1);
      if (!force && key === lastOpticsKey) return;
      lastOpticsKey = key;

      var trackRadius = trackBounds.isMultiLine ? 16 : (th * 0.5);
      var trackRimUrl = buildGlisseAlongRimUrl(doc, tw, th, trackRadius, prof.trackShine, 1);
      if (trackRimUrl && trackEl.style) {
        trackEl.style.setProperty('--ag-glisse-track-rim', 'url("' + trackRimUrl + '")');
      }

      var lensRimUrl = buildGlisseRimUrl(doc, lw, lh, lh * 0.5, prof.rimShine, prof.rimEdge, dpr);
      if (lensRimUrl && lensEl.style) {
        lensEl.style.setProperty('--ag-glisse-lens-rim', 'url("' + lensRimUrl + '")');
      }

      var radius = baseH * 0.5;
      var bezel = Math.min(baseH * 0.36, prof.bezel);
      var fullCfg = {
        zoom: prof.zoom, squeeze: prof.squeeze, dispersion: prof.dispersion,
        bezel: bezel, superellipse: prof.superellipse, density: 2, surface: surface
      };
      var halfCfg = {
        zoom: 1 + (prof.zoom - 1) * GLISSE_LENS_HALF_RATIO,
        squeeze: prof.squeeze * 0.6,
        dispersion: prof.dispersion * 0.5,
        bezel: bezel, superellipse: prof.superellipse, density: 2, surface: surface
      };
      var fullId = ensureGlisseMagnifierFilter(trackEl, doc, baseW, baseH, radius, fullCfg);
      if (fullId) _glissePinnedFilterIds.set(pinToken, [fullId]);
      var halfId = ensureGlisseMagnifierFilter(trackEl, doc, baseW, baseH, radius, halfCfg) || fullId;
      if (!fullId) {
        fullId = halfId = ensureGlisseSvgFilter(trackEl, doc, baseW, baseH, radius, bezel);
      }
      lensFilterTail = prof.filterTail;
      lensFilterIds.full = fullId || '';
      lensFilterIds.half = halfId || '';
      _glissePinnedFilterIds.set(pinToken, [lensFilterIds.full, lensFilterIds.half]);
      lensFilterTier = '';
      if (fullId && lensEl.style) {
        activeFilterId = fullId;
        lensEl.style.setProperty('--ag-glisse-lens-filter', 'url("#' + fullId + '") ' + lensFilterTail);
        lensEl.setAttribute('data-glisse-filter-id', fullId);
      }
    };

    var applyLensFilterTier = function (lift) {
      var next = lensFilterTier;
      if (!next) next = lift >= 0.5 ? 'full' : 'half';
      else if (next === 'half' && lift >= 0.6) next = 'full';
      else if (next === 'full' && lift <= 0.45) next = 'half';
      if (next === lensFilterTier) return;
      var id = lensFilterIds[next];
      if (!id || !lensEl || !lensEl.style) return;
      lensFilterTier = next;
      activeFilterId = id;
      lensEl.style.setProperty('--ag-glisse-lens-filter', 'url("#' + id + '") ' + lensFilterTail);
      lensEl.setAttribute('data-glisse-filter-id', id);
      lensEl.setAttribute('data-glisse-tier', next);
    };

    var refreshMeasurements = function () {
      var items = getItems();
      var tr = typeof trackEl.getBoundingClientRect === 'function' ? trackEl.getBoundingClientRect() : null;
      var cl = Number(trackEl.clientLeft || 0);
      var ct = Number(trackEl.clientTop || 0);
      var ow = trackEl.offsetWidth || 0;
      var oh = trackEl.offsetHeight || 0;
      var scaleX = (ow > 0 && tr && tr.width > 0) ? (tr.width / ow) : 1;
      var scaleY = (oh > 0 && tr && tr.height > 0) ? (tr.height / oh) : 1;
      var list = [];
      var minX = Infinity;
      var maxRight = -Infinity;
      var minY = Infinity;
      var maxY = -Infinity;
      var sumW = 0;
      var sumH = 0;
      for (var i = 0; i < items.length; i++) {
        var r = measureItemRect(items[i], tr, cl, ct, scaleX, scaleY);
        if (!r) continue;
        list.push(r);
        sumW += r.w;
        sumH += r.h;
        if (r.x < minX) minX = r.x;
        if (r.x + r.w > maxRight) maxRight = r.x + r.w;
        if (r.y < minY) minY = r.y;
        if (r.y > maxY) maxY = r.y;
      }
      cachedRects = list;
      if (list.length > 0) {
        trackBounds.minX = minX;
        trackBounds.maxX = maxRight;
        trackBounds.minY = minY;
        trackBounds.maxY = maxY;
        trackBounds.isMultiLine = (maxY - minY) > 4;
        trackBounds.width = ow > 0 ? ow : ((tr && tr.width > 0) ? tr.width : (maxRight - minX));
        trackBounds.height = oh > 0 ? oh : ((tr && tr.height > 0) ? tr.height : list[0].h);
        if (trackEl.classList?.contains?.('ag-ns-seg')) {
          trackEl.setAttribute?.('data-glass-multiline', trackBounds.isMultiLine ? 'true' : 'false');
        }
        var nextBaseW = sumW / list.length;
        var nextBaseH = sumH / list.length;
        if (nextBaseW > 0 && nextBaseH > 0 && (Math.abs(nextBaseW - baseW) > 0.25 || Math.abs(nextBaseH - baseH) > 0.25)) {
          baseW = nextBaseW;
          baseH = nextBaseH;
          if (pillEl && pillEl.style) {
            pillEl.style.width = baseW.toFixed(2) + 'px';
            pillEl.style.height = baseH.toFixed(2) + 'px';
          }
          if (lensEl && lensEl.style) {
            lensEl.style.width = baseW.toFixed(2) + 'px';
            lensEl.style.height = baseH.toFixed(2) + 'px';
          }
        }
        refreshOpticsIfNeeded(false);
      }
      return list;
    };

    var findRectForBtn = function (btn) {
      for (var i = 0; i < cachedRects.length; i++) {
        if (cachedRects[i].btn === btn) return cachedRects[i];
      }
      return null;
    };

    var spX = { value: 0, target: 0, velocity: 0, stiffness: GLISSE_REST[0], damping: GLISSE_REST[1] };
    var spY = { value: 0, target: 0, velocity: 0, stiffness: GLISSE_REST[0], damping: GLISSE_REST[1] };
    var spW = { value: 0, target: 0, velocity: 0, stiffness: GLISSE_REST[0], damping: GLISSE_REST[1] };
    var spH = { value: 0, target: 0, velocity: 0, stiffness: GLISSE_REST[0], damping: GLISSE_REST[1] };
    var spLift = { value: 0, target: 0, velocity: 0, stiffness: GLISSE_REST[2], damping: GLISSE_REST[3] };

    var tuneSprings = function (profile) {
      spX.stiffness = spY.stiffness = spW.stiffness = spH.stiffness = profile[0];
      spX.damping = spY.damping = spW.damping = spH.damping = profile[1];
      spLift.stiffness = profile[2];
      spLift.damping = profile[3];
    };

    var hasInitialSnap = false;
    var rafId = 0;
    var lastTs = 0;
    var frameCount = 0;
    var lastFrameJsMs = 0;
    var maxFrameJsMs = 0;
    var destroyed = false;

    var isPointerDown = false;
    var isDragging = false;
    var activePointerId = null;
    var gestureBox = null;
    var startClientX = 0;
    var startClientY = 0;
    var grabOffsetX = 0;
    var grabOffsetY = 0;
    var pointerVx = 0;
    var pointerVy = 0;
    var lastPointerX = 0;
    var lastPointerY = 0;
    var lastPointerTs = 0;
    var hoveredBtn = null;
    var pressedBtn = null;
    var pendingTargetBtn = null;
    var pendingTargetUntil = 0;
    var bypassClickSuppress = false;
    var suppressNativeClickUntil = 0;

    var gestureArmed = false;
    var gestureUpAt = 0;
    var absorbUntil = 0;
    var foreignDownAt = 0;
    var postSwitchGuardUntil = 0;
    var eatStrayUntil = 0;
    var lastStripRect = null;
    var disarmTimer = 0;

    var nowMs = function () {
      return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    };

    var pathHasTrack = function (e) {
      try {
        var path = typeof e.composedPath === 'function' ? e.composedPath() : null;
        if (path && path.length) return path.indexOf(trackEl) !== -1;
      } catch (err) { }
      var t = e && e.target;
      return Boolean(t && (t === trackEl || (typeof trackEl.contains === 'function' && trackEl.contains(t))));
    };

    var stopHard = function (e) {
      try { e.preventDefault(); } catch (err) { }
      try { e.stopImmediatePropagation(); } catch (err) { e.stopPropagation?.(); }
    };

    var disarmGesture = function () {
      gestureArmed = false;
      absorbUntil = 0;
      if (disarmTimer && win && typeof win.clearTimeout === 'function') win.clearTimeout(disarmTimer);
      disarmTimer = 0;
    };

    var setHoveredBtn = function (nextBtn) {
      if (hoveredBtn === nextBtn) return;
      if (hoveredBtn && hoveredBtn.removeAttribute) {
        hoveredBtn.removeAttribute('data-glisse-hover');
      }
      hoveredBtn = nextBtn || null;
      if (hoveredBtn && hoveredBtn.setAttribute) {
        hoveredBtn.setAttribute('data-glisse-hover', 'true');
      }
    };

    var updatePointerGlow = function (ptrX) {
      if (!(trackBounds.width > 0)) return;
      var trackPct = clamp((ptrX / trackBounds.width) * 100, 0, 100).toFixed(1) + '%';
      if (trackEl.style) trackEl.style.setProperty('--lg-x', trackPct);
      if (lensEl && lensEl.style && spW.value > 0) {
        var lensPct = clamp(((ptrX - spX.value) / spW.value) * 100, 0, 100).toFixed(1) + '%';
        lensEl.style.setProperty('--lg-x', lensPct);
      }
    };

    var paintFrame = function (isActiveMotion) {
      if (!pillEl) pillEl = ensureThumbEl();
      if (!lensEl) lensEl = ensureLensEl();
      if (!pillEl || !pillEl.style || !(baseW > 0 && baseH > 0)) return;

      var x = spX.value;
      var y = spY.value;
      var w = spW.value;
      var h = spH.value;
      var lift = clamp(spLift.value, 0, 1.15);
      var liftClamped = clamp(lift, 0, 1);

      var thumbSx = w / baseW;
      var thumbSy = h / baseH;
      pillEl.style.transform = 'translate3d(' + x.toFixed(2) + 'px, ' + y.toFixed(2) + 'px, 0) scale(' + thumbSx.toFixed(4) + ', ' + thumbSy.toFixed(4) + ')';
      pillEl.style.opacity = clamp(1 - liftClamped * 4, 0, 1).toFixed(3);

      var lensOn = (liftClamped > 0.015 || isPointerDown || isDragging) && !isReducedMotion();
      if (lensEl && lensEl.style) {
        var effGrowX = Math.min(growX, Math.max(10, w * 0.34));
        var effGrowY = Math.min(growY, Math.max(8, h * 0.50));
        var curGrowX = effGrowX * lift;
        var curGrowY = effGrowY * lift;
        var velStretch = isActiveMotion ? clamp(Math.abs(spX.velocity) * 0.000018, 0, 0.03) : 0;
        var lensW = w + curGrowX;
        var lensH = h + curGrowY;
        var lensX = x - curGrowX * 0.5;
        var lensY = y - curGrowY * 0.5;
        var lensSx = (lensW / baseW) * (1 + velStretch);
        var lensSy = (lensH / baseH) * (1 - velStretch * 0.35);
        lensEl.style.transform = 'translate3d(' + lensX.toFixed(2) + 'px, ' + lensY.toFixed(2) + 'px, 0) scale(' + lensSx.toFixed(4) + ', ' + lensSy.toFixed(4) + ')';
        lensEl.style.opacity = lensOn ? clamp(liftClamped * 4, 0, 1).toFixed(3) : '0';
        if (lensVisible !== lensOn) {
          lensVisible = lensOn;
          lensEl.style.visibility = lensOn ? 'visible' : 'hidden';
        }
        if (Math.abs(liftClamped - lastLiftVar) > 0.01 || (liftClamped === 0 && lastLiftVar !== 0)) {
          lastLiftVar = liftClamped;
          lensEl.style.setProperty('--lg-lift', liftClamped.toFixed(3));
          lensEl.style.setProperty('--lg-lift-y', Math.max(1, lensSy).toFixed(3));
        }
        if (lensOn) applyLensFilterTier(liftClamped);
      }

      if (lensOn) {
        pillEl.classList?.add?.('is-lens-active');
        lensEl?.classList?.add?.('is-lens-active');
      } else {
        pillEl.classList?.remove?.('is-lens-active');
        lensEl?.classList?.remove?.('is-lens-active');
      }
      pillEl.classList?.add?.('is-ready');
      trackEl.classList?.add?.(readyTrackClass);
    };

    var stopLoop = function () {
      if (rafId && win && typeof win.cancelAnimationFrame === 'function') {
        win.cancelAnimationFrame(rafId);
      }
      rafId = 0;
      lastTs = 0;
    };

    var snapToRect = function (r) {
      if (!r) return;
      stopLoop();
      spX.value = spX.target = r.x;
      spY.value = spY.target = r.y;
      spW.value = spW.target = r.w;
      spH.value = spH.target = r.h;
      spX.velocity = spY.velocity = spW.velocity = spH.velocity = 0;
      spLift.value = spLift.target = 0;
      spLift.velocity = 0;
      hasInitialSnap = true;
      paintFrame(false);
    };

    var stepLoop = function (now) {
      rafId = 0;
      if (destroyed || destroyIfTrackDisconnected()) return;
      var tStart = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      frameCount += 1;
      var dt = lastTs ? clamp((now - lastTs) / 1000, 0.0005, 0.08) : (1 / 60);
      lastTs = now;

      if (!isPointerDown && !isDragging) {
        var posDist = Math.abs(spX.target - spX.value) + Math.abs(spY.target - spY.value);
        spLift.target = posDist > 10 ? 0.95 : 0;
      } else {
        spLift.target = 1;
      }

      advanceGlisseSpring(spX, dt);
      advanceGlisseSpring(spY, dt);
      advanceGlisseSpring(spW, dt);
      advanceGlisseSpring(spH, dt);
      advanceGlisseSpring(spLift, dt);

      var settled = !isPointerDown && !isDragging &&
        Math.abs(spX.target - spX.value) < 0.12 &&
        Math.abs(spY.target - spY.value) < 0.12 &&
        Math.abs(spW.target - spW.value) < 0.12 &&
        Math.abs(spH.target - spH.value) < 0.12 &&
        Math.abs(spX.velocity) < 0.8 &&
        Math.abs(spY.velocity) < 0.8 &&
        Math.abs(spW.velocity) < 0.8 &&
        Math.abs(spH.velocity) < 0.8 &&
        Math.abs(spLift.value) < 0.008 &&
        Math.abs(spLift.velocity) < 0.05;

      if (settled) {
        spX.value = spX.target;
        spY.value = spY.target;
        spW.value = spW.target;
        spH.value = spH.target;
        spX.velocity = spY.velocity = spW.velocity = spH.velocity = 0;
        spLift.value = spLift.target = 0;
        spLift.velocity = 0;
        paintFrame(false);
        lastTs = 0;
      } else {
        paintFrame(true);
        if (win && typeof win.requestAnimationFrame === 'function') {
          rafId = win.requestAnimationFrame(stepLoop);
        }
      }

      var tEnd = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      lastFrameJsMs = tEnd - tStart;
      if (lastFrameJsMs > maxFrameJsMs) maxFrameJsMs = lastFrameJsMs;
    };

    var startLoop = function () {
      if (rafId || destroyed) return;
      if (win && typeof win.requestAnimationFrame === 'function') {
        lastTs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        rafId = win.requestAnimationFrame(stepLoop);
      } else {
        snapToRect({ x: spX.target, y: spY.target, w: spW.target, h: spH.target });
      }
    };

    var commitSelection = function (btn, source) {
      if (!btn || btn.disabled || btn.getAttribute?.('aria-disabled') === 'true') return;
      postSwitchGuardUntil = nowMs() + 320;
      if (typeof opts.onSelect === 'function') {
        var run = function () {
          if (!destroyed) opts.onSelect(btn, { source: source || 'pointer' });
        };
        if (opts.deferSelect !== false && win && typeof win.setTimeout === 'function') {
          win.setTimeout(run, 0);
        } else {
          run();
        }
        return;
      }
      var containClick = function (ev) { ev.stopPropagation(); };
      bypassClickSuppress = true;
      trackEl.addEventListener('click', containClick, false);
      try {
        btn.click?.();
      } finally {
        bypassClickSuppress = false;
        trackEl.removeEventListener('click', containClick, false);
      }
    };
    var selectItemProgrammatically = function (btn) { commitSelection(btn, 'drag'); };

    var interpolateDimensionsAt = function (centerX, centerY) {
      var enabledRects = [];
      for (var k = 0; k < cachedRects.length; k++) {
        var item = cachedRects[k];
        if (item.btn && !item.btn.disabled && item.btn.getAttribute?.('aria-disabled') !== 'true') {
          enabledRects.push(item);
        }
      }
      if (!enabledRects.length) return { w: spW.value, h: spH.value, y: spY.value };
      var bestRowY = enabledRects[0].y;
      var bestRowDist = Infinity;
      for (var i = 0; i < enabledRects.length; i++) {
        var d = Math.abs((enabledRects[i].y + enabledRects[i].h * 0.5) - centerY);
        if (d < bestRowDist) {
          bestRowDist = d;
          bestRowY = enabledRects[i].y;
        }
      }
      var rowRects = enabledRects.filter(function (r) { return Math.abs(r.y - bestRowY) <= 6; });
      rowRects.sort(function (a, b) { return a.x - b.x; });
      if (rowRects.length === 1) return { w: rowRects[0].w, h: rowRects[0].h, y: rowRects[0].y };
      var firstCx = rowRects[0].x + rowRects[0].w * 0.5;
      if (centerX <= firstCx) return { w: rowRects[0].w, h: rowRects[0].h, y: rowRects[0].y };
      var last = rowRects[rowRects.length - 1];
      var lastCx = last.x + last.w * 0.5;
      if (centerX >= lastCx) return { w: last.w, h: last.h, y: last.y };
      for (var j = 0; j < rowRects.length - 1; j++) {
        var a = rowRects[j];
        var b = rowRects[j + 1];
        var acx = a.x + a.w * 0.5;
        var bcx = b.x + b.w * 0.5;
        if (centerX >= acx && centerX <= bcx) {
          var t = bcx > acx ? (centerX - acx) / (bcx - acx) : 0;
          return {
            w: a.w + (b.w - a.w) * t,
            h: a.h + (b.h - a.h) * t,
            y: a.y + (b.y - a.y) * t
          };
        }
      }
      return { w: last.w, h: last.h, y: last.y };
    };

    var findNearestEnabledRect = function (cx, cy) {
      var best = null;
      var bestDist = Infinity;
      for (var i = 0; i < cachedRects.length; i++) {
        var r = cachedRects[i];
        if (!r.btn || r.btn.disabled || r.btn.getAttribute?.('aria-disabled') === 'true') continue;
        var dx = (r.x + r.w * 0.5) - cx;
        var dy = trackBounds.isMultiLine ? ((r.y + r.h * 0.5) - cy) * 2.2 : 0;
        var dist = dx * dx + dy * dy;
        if (dist < bestDist) {
          bestDist = dist;
          best = r;
        }
      }
      return best;
    };

    var sync = function (syncOpts) {
      if (destroyed || isPointerDown || isDragging) return;
      var so = syncOpts || {};
      var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      var list = refreshMeasurements();
      if (!list.length) {
        hasInitialSnap = false;
        stopLoop();
        return;
      }
      var activeBtn = getActiveItem();
      if (pendingTargetBtn) {
        if (activeBtn === pendingTargetBtn || now > pendingTargetUntil) {
          pendingTargetBtn = null;
        } else {
          activeBtn = pendingTargetBtn;
        }
      }
      var activeRect = findRectForBtn(activeBtn) || list[0];
      if (!activeRect) return;

      var shouldAnimate = so.animate !== false && hasInitialSnap && !isReducedMotion();
      if (!shouldAnimate) {
        snapToRect(activeRect);
        return;
      }
      tuneSprings(GLISSE_REST);
      spX.target = activeRect.x;
      spY.target = activeRect.y;
      spW.target = activeRect.w;
      spH.target = activeRect.h;
      var delta = Math.abs(spX.target - spX.value) + Math.abs(spY.target - spY.value) + Math.abs(spW.target - spW.value) + Math.abs(spH.target - spH.value);
      if (delta > 0.25) {
        if (delta > 16) {
          spLift.target = 0.88;
        }
        startLoop();
      } else {
        snapToRect(activeRect);
      }
    };

    var updateDragPosition = function (clientX, clientY) {
      if (!gestureBox || !(gestureBox.width > 0)) return;
      var ptrX = (clientX - gestureBox.left) / gestureBox.scaleX - gestureBox.clientLeft;
      var ptrY = (clientY - gestureBox.top) / gestureBox.scaleY - gestureBox.clientTop;
      var interp = interpolateDimensionsAt(ptrX, trackBounds.isMultiLine ? ptrY : (trackBounds.minY + spH.value * 0.5));
      var rawX = ptrX - clamp(grabOffsetX, 8, Math.max(8, interp.w - 8));
      var minX = trackBounds.minX;
      var maxX = Math.max(minX, trackBounds.maxX - interp.w);
      var clampedX = rawX;
      if (rawX < minX) clampedX = minX + (rawX - minX) * 0.16;
      else if (rawX > maxX) clampedX = maxX + (rawX - maxX) * 0.16;

      var clampedY = interp.y;
      if (trackBounds.isMultiLine) {
        var rawY = ptrY - clamp(grabOffsetY, 6, Math.max(6, interp.h - 6));
        if (rawY < trackBounds.minY) clampedY = trackBounds.minY + (rawY - trackBounds.minY) * 0.16;
        else if (rawY > trackBounds.maxY) clampedY = trackBounds.maxY + (rawY - trackBounds.maxY) * 0.16;
        else clampedY = rawY;
      }

      tuneSprings(GLISSE_DRAG);
      spX.target = clampedX;
      spY.target = clampedY;
      spW.target = interp.w;
      spH.target = interp.h;
      spLift.target = 1;

      var hoveredRect = findNearestEnabledRect(clampedX + interp.w * 0.5, clampedY + interp.h * 0.5);
      setHoveredBtn(hoveredRect ? hoveredRect.btn : null);
      updatePointerGlow(ptrX);

      if (isReducedMotion()) {
        if (hoveredRect) snapToRect(hoveredRect);
      } else {
        startLoop();
      }
    };

    var removeWindowDragListeners = function () {
      if (!win || typeof win.removeEventListener !== 'function') return;
      win.removeEventListener('pointermove', onWindowPointerMove, true);
      win.removeEventListener('pointerup', onWindowPointerUp, true);
      win.removeEventListener('pointercancel', onWindowPointerCancel, true);
    };

    var finishPointerSession = function (e, isCancel) {
      if (!isPointerDown) return;
      if (activePointerId !== null && e && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      isPointerDown = false;
      var wasDragging = isDragging;
      isDragging = false;
      var boxSnap = gestureBox;
      var downBtn = pressedBtn;
      gestureBox = null;
      pressedBtn = null;
      removeWindowDragListeners();

      activePointerId = null;
      trackEl.removeAttribute?.('data-glass-dragging');
      trackEl.removeAttribute?.('data-glisse-lifted');
      lensEl?.removeAttribute?.('data-pressed');
      setHoveredBtn(null);

      var now = nowMs();
      gestureUpAt = now;
      absorbUntil = now + 450;
      if (disarmTimer && win && typeof win.clearTimeout === 'function') win.clearTimeout(disarmTimer);
      disarmTimer = win && typeof win.setTimeout === 'function' ? win.setTimeout(disarmGesture, 470) : 0;

      tuneSprings(GLISSE_REST);
      spLift.target = 0;
      if (!cachedRects.length) refreshMeasurements();

      var settleRect = null;
      var shouldSelect = false;

      if (!isCancel) {
        if (wasDragging) {
          suppressNativeClickUntil = now + 140;
          var idleSinceMove = now - lastPointerTs;
          var effVx = idleSinceMove > 50 ? 0 : (Math.abs(pointerVx) > Math.abs(spX.velocity) ? pointerVx : spX.velocity);
          var effVy = idleSinceMove > 50 ? 0 : (Math.abs(pointerVy) > Math.abs(spY.velocity) ? pointerVy : spY.velocity);
          var projCx = spX.value + spW.value * 0.5 + clamp(effVx * 0.028, -36, 36);
          var projCy = spY.value + spH.value * 0.5 + clamp(effVy * 0.02, -24, 24);
          settleRect = findNearestEnabledRect(projCx, projCy);
          shouldSelect = Boolean(settleRect && settleRect.btn);
        } else if (boxSnap && e) {
          var nearBar = e.clientY >= boxSnap.top - 24 && e.clientY <= boxSnap.bottom + 24
            && e.clientX >= boxSnap.left - 24 && e.clientX <= boxSnap.left + boxSnap.width + 24;
          if (nearBar) {
            var ptrX = (e.clientX - boxSnap.left) / boxSnap.scaleX - boxSnap.clientLeft;
            var ptrY = (e.clientY - boxSnap.top) / boxSnap.scaleY - boxSnap.clientTop;
            settleRect = findRectForBtn(downBtn) || findNearestEnabledRect(ptrX, ptrY);
            if (settleRect && settleRect.btn) {
              suppressNativeClickUntil = now + 140;
              shouldSelect = true;
            }
          }
        }
      }

      if (!settleRect) {
        settleRect = findRectForBtn(getActiveItem()) || cachedRects[0];
      }

      if (settleRect && settleRect.btn) {
        if (shouldSelect) {
          pendingTargetBtn = settleRect.btn;
          pendingTargetUntil = now + 450;
          if (!isItemActive(settleRect.btn) || wasDragging) {
            if (typeof opts.onOptimisticSelect === 'function') {
              try { opts.onOptimisticSelect(settleRect.btn); } catch { }
            } else if (trackEl.hasAttribute?.('data-ag-ns-seg') || trackEl.hasAttribute?.('data-ag-cg-seg') || trackEl.id === 'ag-ac-view-toggle') {
              var allSegItems = getItems();
              for (var si = 0; si < allSegItems.length; si++) {
                var isPicked = allSegItems[si] === settleRect.btn;
                allSegItems[si].classList?.toggle?.('is-active', isPicked);
                allSegItems[si].setAttribute?.('aria-checked', isPicked ? 'true' : 'false');
              }
            }
            commitSelection(settleRect.btn, wasDragging ? 'drag' : 'tap');
          }
        }
        if (isReducedMotion()) {
          snapToRect(settleRect);
        } else {
          spX.target = settleRect.x;
          spY.target = settleRect.y;
          spW.target = settleRect.w;
          spH.target = settleRect.h;
          startLoop();
        }
      }
    };

    var onWindowPointerMove = function (e) {
      if (destroyed || destroyIfTrackDisconnected()) return;
      if (!isPointerDown) return;
      if (activePointerId !== null && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
      var dx = e.clientX - startClientX;
      var dy = e.clientY - startClientY;
      var dist = Math.hypot(dx, dy);

      if (!isDragging) {
        if (gestureBox && gestureBox.width > 0) {
          updatePointerGlow((e.clientX - gestureBox.left) / gestureBox.scaleX - gestureBox.clientLeft);
        }
        if (Math.abs(dx) < 4 && (!trackBounds.isMultiLine || dist < 5)) return;
        isDragging = true;
        trackEl.setAttribute?.('data-glass-dragging', 'true');
      }

      var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      var dtSec = Math.max(0.002, (now - lastPointerTs) / 1000);
      var instVx = (e.clientX - lastPointerX) / dtSec;
      var instVy = (e.clientY - lastPointerY) / dtSec;
      pointerVx = pointerVx * 0.45 + instVx * 0.55;
      pointerVy = pointerVy * 0.45 + instVy * 0.55;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      lastPointerTs = now;

      updateDragPosition(e.clientX, e.clientY);
    };

    var onWindowPointerUp = function (e) {
      if (destroyed || destroyIfTrackDisconnected()) return;
      finishPointerSession(e, false);
    };

    var onWindowPointerCancel = function (e) {
      if (destroyed || destroyIfTrackDisconnected()) return;
      finishPointerSession(e, true);
    };

    var onTrackLostPointerCapture = function (e) {
      if (destroyed || destroyIfTrackDisconnected()) return;
      if (e && e.target !== trackEl) return;
      if (isPointerDown && isDragging) {
        finishPointerSession(e, false);
      }
    };

    var onTrackPointerDown = function (e) {
      if (destroyed || isPointerDown || destroyIfTrackDisconnected()) return;
      if (e.isPrimary === false) return;
      if (e.button !== undefined && e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (trackEl.getAttribute?.('aria-disabled') === 'true' || trackEl.closest?.('.is-sub-disabled')) return;

      var targetBtn = e.target && e.target.closest ? e.target.closest(itemSelector) : null;
      if (targetBtn && (targetBtn.disabled || targetBtn.getAttribute?.('aria-disabled') === 'true')) return;

      var enabled = getEnabledItems();
      if (enabled.length < 2) return;

      refreshMeasurements();
      if (!cachedRects.length) return;
      if (!hasInitialSnap) {
        var initRect = findRectForBtn(getActiveItem()) || cachedRects[0];
        if (initRect) snapToRect(initRect);
      }

      var tr = typeof trackEl.getBoundingClientRect === 'function' ? trackEl.getBoundingClientRect() : null;
      if (!tr || !(tr.width > 0)) return;
      var cl = Number(trackEl.clientLeft || 0);
      var ct = Number(trackEl.clientTop || 0);
      var ow = trackEl.offsetWidth || tr.width;
      var oh = trackEl.offsetHeight || tr.height;
      var scaleX = ow > 0 ? (tr.width / ow) : 1;
      var scaleY = oh > 0 ? (tr.height / oh) : 1;
      gestureBox = {
        left: tr.left,
        top: tr.top,
        bottom: tr.bottom,
        width: tr.width,
        height: tr.height,
        clientLeft: cl,
        clientTop: ct,
        scaleX: scaleX,
        scaleY: scaleY
      };

      var ptrX = (e.clientX - tr.left) / scaleX - cl;
      var ptrY = (e.clientY - tr.top) / scaleY - ct;

      var pressedRect = findRectForBtn(targetBtn) || findNearestEnabledRect(ptrX, ptrY);
      pressedBtn = pressedRect ? pressedRect.btn : targetBtn;

      var insidePill = ptrX >= spX.value && ptrX <= (spX.value + spW.value) && ptrY >= spY.value && ptrY <= (spY.value + spH.value);
      grabOffsetX = insidePill ? (ptrX - spX.value) : ((pressedRect ? pressedRect.w : spW.value) * 0.5);
      grabOffsetY = insidePill ? (ptrY - spY.value) : ((pressedRect ? pressedRect.h : spH.value) * 0.5);

      isPointerDown = true;
      isDragging = false;
      activePointerId = e.pointerId !== undefined ? e.pointerId : null;
      startClientX = e.clientX;
      startClientY = e.clientY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      lastPointerTs = nowMs();
      pointerVx = 0;
      pointerVy = 0;

      try {
        if (activePointerId !== null && typeof trackEl.setPointerCapture === 'function') {
          trackEl.setPointerCapture(activePointerId);
        }
      } catch (err) { }
      if (disarmTimer && win && typeof win.clearTimeout === 'function') win.clearTimeout(disarmTimer);
      disarmTimer = 0;
      gestureArmed = true;
      absorbUntil = 0;
      lastStripRect = { left: tr.left, top: tr.top, right: tr.right, bottom: tr.bottom };

      trackEl.setAttribute?.('data-glisse-lifted', 'true');
      lensEl?.setAttribute?.('data-pressed', 'true');
      updatePointerGlow(ptrX);
      if (pressedRect) {
        tuneSprings(GLISSE_DRAG);
        spX.target = pressedRect.x;
        spY.target = pressedRect.y;
        spW.target = pressedRect.w;
        spH.target = pressedRect.h;
        spLift.target = 1;
        setHoveredBtn(pressedRect.btn);
        if (!isReducedMotion()) startLoop();
      }

      if (win && typeof win.addEventListener === 'function') {
        win.addEventListener('pointermove', onWindowPointerMove, true);
        win.addEventListener('pointerup', onWindowPointerUp, true);
        win.addEventListener('pointercancel', onWindowPointerCancel, true);
      }
    };

    var onWindowStrayCapture = function (e) {
      if (destroyed || destroyIfTrackDisconnected()) return;
      if (!e || e.isTrusted === false) return;
      var t = nowMs();
      var type = e.type;
      if (t <= eatStrayUntil) {
        stopHard(e);
        if (type === 'click') eatStrayUntil = 0;
        return;
      }
      if (!gestureArmed) return;
      if (!isPointerDown && foreignDownAt > gestureUpAt) {
        disarmGesture();
        return;
      }
      if (type === 'mouseup') {
        if (!pathHasTrack(e)) stopHard(e);
        return;
      }
      if (isPointerDown || t <= absorbUntil) {
        stopHard(e);
        if (type === 'click' && !isPointerDown) disarmGesture();
      }
    };

    var onWindowPointerDownCapture = function (e) {
      if (destroyed || destroyIfTrackDisconnected()) return;
      if (!e || e.isTrusted === false) return;
      if (e.button !== undefined && e.button !== 0) return;
      if (pathHasTrack(e)) return;
      foreignDownAt = nowMs();
      if (!opts.ghostGuard) return;
      if (!lastStripRect || foreignDownAt > postSwitchGuardUntil) return;
      var r = lastStripRect;
      var inGhostZone = e.clientX >= r.left - 10 && e.clientX <= r.right + 32
        && e.clientY >= r.top - 16 && e.clientY <= r.bottom + 16;
      if (!inGhostZone) return;
      stopHard(e);
      eatStrayUntil = foreignDownAt + 600;
    };

    var onTrackClickCapture = function (e) {
      if (destroyed || destroyIfTrackDisconnected()) return;
      if (bypassClickSuppress) return;
      if (!e || e.isTrusted === false || e.detail === 0) return;
      if (suppressNativeClickUntil > 0) {
        var now = nowMs();
        if (now <= suppressNativeClickUntil) {
          suppressNativeClickUntil = 0;
          stopHard(e);
          return;
        }
        suppressNativeClickUntil = 0;
      }
    };

    var onTrackClickBubble = function (e) {
      if (destroyed || destroyIfTrackDisconnected()) return;
      if (opts.containClicks && e) e.stopPropagation();
      if (isPointerDown || isDragging) return;
      if (typeof Promise === 'function') {
        Promise.resolve().then(function () {
          if (!destroyed && !isPointerDown && !isDragging && !destroyIfTrackDisconnected()) sync({ animate: true });
        });
      } else {
        sync({ animate: true });
      }
    };

    if (typeof trackEl.addEventListener === 'function') {
      trackEl.addEventListener('pointerdown', onTrackPointerDown);
      trackEl.addEventListener('lostpointercapture', onTrackLostPointerCapture);
      trackEl.addEventListener('click', onTrackClickCapture, true);
      trackEl.addEventListener('click', onTrackClickBubble, false);
    }
    var STRAY_TYPES = ['mouseup', 'click', 'auxclick', 'dblclick'];
    if (win && typeof win.addEventListener === 'function') {
      win.addEventListener('pointerdown', onWindowPointerDownCapture, true);
      for (var sti = 0; sti < STRAY_TYPES.length; sti++) {
        win.addEventListener(STRAY_TYPES[sti], onWindowStrayCapture, true);
      }
    }

    var themeMo = null;
    if (typeof MutationObserver === 'function') {
      try {
        var rootNodeForMo = typeof trackEl.getRootNode === 'function' ? trackEl.getRootNode() : null;
        var hostForMo = rootNodeForMo && rootNodeForMo.host ? rootNodeForMo.host : null;
        themeMo = new MutationObserver(function () {
          if (destroyed || destroyIfTrackDisconnected()) return;
          refreshOpticsIfNeeded(false);
        });
        if (hostForMo) {
          themeMo.observe(hostForMo, { attributes: true, attributeFilter: ['data-theme', 'data-panel-tone', 'class'] });
        }
        if (doc && doc.documentElement) {
          themeMo.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
        }
      } catch (err) {
        themeMo = null;
      }
    }

    var ro = null;
    if (typeof ResizeObserver === 'function') {
      try {
        ro = new ResizeObserver(function () {
          if (destroyed || destroyIfTrackDisconnected()) return;
          if (isPointerDown || isDragging) return;
          if (!(trackEl.offsetWidth > 0 && trackEl.offsetHeight > 0)) {
            hasInitialSnap = false;
            stopLoop();
            return;
          }
          sync({ animate: false });
        });
        ro.observe(trackEl);
        var obsItems = getItems();
        for (var oi = 0; oi < obsItems.length; oi++) {
          ro.observe(obsItems[oi]);
        }
      } catch (err) {
        ro = null;
      }
    }

    ctrl = {
      _config: {
        itemSelector: itemSelector,
        pillClass: pillClass,
        readyTrackClass: readyTrackClass
      },
      sync: sync,
      setOptions: function (next) {
        if (!next) return;
        if (typeof next.onSelect === 'function') opts.onSelect = next.onSelect;
        if (typeof next.containClicks === 'boolean') opts.containClicks = next.containClicks;
        if (typeof next.deferSelect === 'boolean') opts.deferSelect = next.deferSelect;
        if (typeof next.ghostGuard === 'boolean') opts.ghostGuard = next.ghostGuard;
      },
      refreshOptics: function () { refreshOpticsIfNeeded(true); },
      isDestroyed: function () { return destroyed; },
      isAnimating: function () { return rafId !== 0; },
      isDragging: function () { return isDragging; },
      isLifted: function () { return isPointerDown || isDragging || spLift.value > 0.04; },
      getFrameCount: function () { return frameCount; },
      getState: function () {
        return {
          x: spX.value,
          y: spY.value,
          w: spW.value,
          h: spH.value,
          vx: spX.velocity,
          vy: spY.velocity,
          lift: spLift.value,
          baseW: baseW,
          baseH: baseH,
          filterId: activeFilterId,
          hasInitialSnap: hasInitialSnap,
          isPointerDown: isPointerDown,
          isAnimating: rafId !== 0,
          isDragging: isDragging,
          frameCount: frameCount,
          lastFrameJsMs: lastFrameJsMs,
          maxFrameJsMs: maxFrameJsMs
        };
      },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        isPointerDown = false;
        isDragging = false;
        activePointerId = null;
        gestureBox = null;
        pressedBtn = null;
        stopLoop();
        removeWindowDragListeners();
        setHoveredBtn(null);
        if (typeof trackEl.removeEventListener === 'function') {
          trackEl.removeEventListener('pointerdown', onTrackPointerDown);
          trackEl.removeEventListener('lostpointercapture', onTrackLostPointerCapture);
          trackEl.removeEventListener('click', onTrackClickCapture, true);
          trackEl.removeEventListener('click', onTrackClickBubble, false);
        }
        if (win && typeof win.removeEventListener === 'function') {
          win.removeEventListener('pointerdown', onWindowPointerDownCapture, true);
          for (var sdi = 0; sdi < STRAY_TYPES.length; sdi++) {
            win.removeEventListener(STRAY_TYPES[sdi], onWindowStrayCapture, true);
          }
        }
        disarmGesture();
        _glissePinnedFilterIds.delete(pinToken);
        if (reducedMotionMql && reducedMotionSubscribed) {
          try {
            if (typeof reducedMotionMql.removeEventListener === 'function') {
              reducedMotionMql.removeEventListener('change', onReducedMotionChange);
            } else if (typeof reducedMotionMql.removeListener === 'function') {
              reducedMotionMql.removeListener(onReducedMotionChange);
            }
          } catch (e) { }
          reducedMotionSubscribed = false;
        }
        if (themeMo) {
          try { themeMo.disconnect(); } catch (e) { }
          themeMo = null;
        }
        if (ro) {
          try { ro.disconnect(); } catch (e) { }
          ro = null;
        }
        if (registryEntry && rootScopeForRegistry && rootScopeForRegistry._agGlassPillCtrls instanceof Set) {
          rootScopeForRegistry._agGlassPillCtrls.delete(registryEntry);
        }
        if (trackEl._agGlassPillCtrl === ctrl) {
          delete trackEl._agGlassPillCtrl;
        }
      }
    };

    if (rootScopeForRegistry) {
      if (!(rootScopeForRegistry._agGlassPillCtrls instanceof Set)) {
        rootScopeForRegistry._agGlassPillCtrls = new Set();
      }
      registryEntry = { trackEl: trackEl, ctrl: ctrl };
      rootScopeForRegistry._agGlassPillCtrls.add(registryEntry);
    }

    trackEl._agGlassPillCtrl = ctrl;
    sync({ animate: false });
    return ctrl;
  }

  bindLiquidGlassPillTabs.advanceSpring = advanceGlisseSpring;
  bindLiquidGlassPillTabs.buildMagnifierMap = buildGlisseMagnifierMap;
  bindLiquidGlassPillTabs.ensureMagnifierFilter = ensureGlisseMagnifierFilter;
  bindLiquidGlassPillTabs.resolveSurfaceColor = resolveGlisseSurfaceColor;
  bindLiquidGlassPillTabs.FILTER_CACHE_MAX = GLISSE_FILTER_CACHE_MAX;
  bindLiquidGlassPillTabs.LENS_PROFILE = GLISSE_LENS_PROFILE;
  bindLiquidGlassPillTabs.REST = GLISSE_REST;
  bindLiquidGlassPillTabs.DRAG = GLISSE_DRAG;

  function ensureLiquidGlassSegControl(group, extraOpts) {
    if (!group) return null;
    return bindLiquidGlassPillTabs(group, Object.assign({
      itemSelector: '.ag-ns-seg-btn',
      pillClass: 'ag-ns-seg-indicator',
      readyTrackClass: 'has-slider',
      containClicks: true
    }, extraOpts || {}));
  }

  var pendingSettingsFocus = new WeakMap();
  function focusLinkedSetting(root, container) {
    var pending = pendingSettingsFocus.get(container);
    if (!pending) return;
    var row = pending.row;
    var active = root.activeElement;
    var tab = container.getAttribute('data-ag-ns-flat-active');
    if (!row?.isConnected || row.hidden || (tab && tab !== pending.tab)
      || (active && active !== pending.from && active !== row.ownerDocument.body)) {
      pendingSettingsFocus.delete(container);
      return;
    }
    var control = row.querySelector(pending.selector);
    if (control?.disabled) {
      var retry = row.querySelector('#ag-ns-visual-sync');
      if (!retry || retry.hidden || retry.disabled) return;
      control = retry;
    }
    pendingSettingsFocus.delete(container);
    if (!control?.getClientRects?.().length) return;
    row.scrollIntoView?.({ block: 'center', behavior: 'instant' });
    control.focus({ preventScroll: true });
  }

  function resolveSettingsRangeEnhancer() {
    if (typeof enhanceRangeSliders === 'function') return enhanceRangeSliders;
    if (typeof globalThis !== 'undefined' && typeof globalThis.enhanceRangeSliders === 'function') {
      return globalThis.enhanceRangeSliders;
    }
    try {
      if (typeof require === 'function') {
        var fb = require('./ui-feedback.js');
        if (fb && typeof fb.enhanceRangeSliders === 'function') return fb.enhanceRangeSliders;
      }
    } catch (e) { }
    return null;
  }

  function resolveSettingsMagneticGlider() {
    if (typeof attachMagneticSegmentedGlider === 'function') return attachMagneticSegmentedGlider;
    if (typeof globalThis !== 'undefined' && typeof globalThis.attachMagneticSegmentedGlider === 'function') {
      return globalThis.attachMagneticSegmentedGlider;
    }
    try {
      if (typeof require === 'function') {
        var fb = require('./ui-feedback.js');
        if (fb && typeof fb.attachMagneticSegmentedGlider === 'function') return fb.attachMagneticSegmentedGlider;
      }
    } catch (e) { }
    return null;
  }

  function syncSettingsRangeSliders(rootNode) {
    var fn = resolveSettingsRangeEnhancer();
    if (fn && rootNode) {
      try { fn(rootNode); } catch (e) { }
    }
  }

  function initContextSettingsUI(root, callbacks) {
    var container = byId(root, 'ag-ns-root');
    if (!container || container.dataset?.agNsBound === '1') {
      return;
    }
    if (container.dataset) container.dataset.agNsBound = '1';

    var cbs = callbacks || {};

    var panelDialog = byId(root, 'ag-ns-panel-rescue-dialog');
    var panelOpen = byId(root, 'ag-ns-btn-panel-rescue');
    var panelCancel = byId(root, 'ag-ns-panel-rescue-cancel');
    var panelApply = byId(root, 'ag-ns-panel-rescue-apply');
    if (panelDialog && panelOpen && panelCancel && panelApply) {
      panelOpen.addEventListener('click', function () {
        if (panelOpen.disabled || panelDialog.open || !panelDialog.showModal) return;
        panelDialog.showModal();
        panelCancel.focus();
      });
      panelCancel.addEventListener('click', function () { panelDialog.close(); });
      panelDialog.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          panelDialog.close();
        }
      });
      panelApply.addEventListener('click', function (event) {
        if (!event.isTrusted || !panelDialog.open || panelOpen.disabled) return;
        panelDialog.close();
        if (typeof cbs.onAction === 'function') cbs.onAction('resetConversationPanels');
      });
    }

    var draftField = function (name) { return byId(root, 'ag-ns-draft-' + name); };
    var draftOptions = draftField('options');
    if (draftOptions?.showModal) {
      const fields = ['days', 'count', 'mib'];
      const feedback = draftField('feedback');
      const erase = draftField('erase');
      const files = draftField('files');
      const interval = draftField('interval');
      function refreshDraftFields() {
        feedback.textContent = '';
        feedback.dataset.state = '';
        feedback.classList.remove('is-error');
        let lower = false;
        for (const key of fields) {
          const el = draftField(key);
          const value = el.valueAsNumber;
          el.removeAttribute('aria-invalid');
          draftField(key + '-less').disabled = value <= Number(el.min);
          draftField(key + '-more').disabled = value >= Number(el.max);
          if (el.validity.valid && value < Number(draftOptions.dataset[key])) lower = true;
        }
        draftField('warning').hidden = !lower;
      }
      function fillDraftFields(values) {
        for (const key of fields) draftField(key).value = values[key];
        for (const radio of interval.querySelectorAll('input')) radio.checked = radio.value === values.period;
        files.setAttribute('aria-checked', values.files);
        refreshDraftFields();
      }
      draftField('manage').addEventListener('click', function () {
        if (draftOptions.open) return;
        fillDraftFields(draftOptions.dataset);
        draftOptions.showModal();
        draftOptions.querySelector('.ag-draft-scroll').scrollTop = 0;
        interval.querySelector('input:checked')?.focus({ preventScroll: true });
      });
      draftOptions.addEventListener('click', function (event) { event.stopPropagation(); });
      draftOptions.addEventListener('input', refreshDraftFields);
      draftOptions.addEventListener('close', function () {
        draftField('manage').focus({ preventScroll: true });
      });
      draftField('cancel').addEventListener('click', function () { draftOptions.close(); });
      draftField('recommended').addEventListener('click', function () {
        fillDraftFields({ period: '15', days: '7', count: '40', mib: '256', files: 'false' });
      });
      files.addEventListener('click', function () {
        files.setAttribute('aria-checked', String(files.getAttribute('aria-checked') !== 'true'));
        refreshDraftFields();
      });
      for (const step of draftOptions.querySelectorAll('[data-ag-draft-step]')) {
        step.addEventListener('click', function () {
          const input = step.parentElement.querySelector('input');
          const delta = Number(step.dataset.agDraftStep);
          const current = Number.isFinite(input.valueAsNumber) ? Math.round(input.valueAsNumber) : 0;
          input.value = String(Math.max(Number(input.min), Math.min(Number(input.max), current + delta)));
          refreshDraftFields();
        });
      }
      byId(root, 'ag-ns-btn-clear-composer-drafts').addEventListener('click', function () {
        if (!erase.open) erase.showModal();
      });
      draftField('keep').addEventListener('click', function () { erase.close(); });
      draftField('save').addEventListener('click', function () {
        if (!draftOptions.open || typeof cbs.onAction !== 'function') return;
        for (const key of fields) {
          const input = draftField(key);
          if (!input.checkValidity()) {
            feedback.dataset.state = 'invalid';
            feedback.classList.add('is-error');
            feedback.textContent = resolveLocalExtraCopy(container._agNsLastSettings?.panelLanguage).draftInvalid +
              ' (' + input.min + '–' + input.max + ')';
            input.setAttribute('aria-invalid', 'true');
            input.setAttribute('aria-errormessage', feedback.id);
            input.focus();
            return;
          }
        }
        draftOptions.dataset.pending = '1';
        cbs.onAction('saveDraftPolicy', {
          autoSaveSeconds: Number(interval.querySelector('input:checked').value),
          maxAgeDays: draftField('days').valueAsNumber,
          maxEntries: draftField('count').valueAsNumber,
          maxMiB: draftField('mib').valueAsNumber,
          includeAttachments: files.getAttribute('aria-checked') === 'true'
        });
      });
    }
    var flatTabsNav = byId(root, 'ag-ns-flat-tabs');
    var flatTabBtns = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-flat-trigger]') : [];

    var navigateFlatTab = function (tabId) {
      if (!tabId) return;
      pendingSettingsFocus.delete(container);
      if (typeof cbs.onNavigateCategory === 'function') {
        cbs.onNavigateCategory(tabId);
      } else {
        setContextSettingsView(root, { view: 'flat', subpage: tabId });
      }
    };

    var mediaRow = byId(root, 'ag-ns-row-inline-media');
    var mediaText = mediaRow?.querySelector?.('.ag-ns-row-text');
    var mediaLink = byId(root, 'ag-ns-visual-media-settings');
    if (mediaText && mediaLink && mediaLink.ownerDocument) {
      var visualLink = mediaLink.ownerDocument.createElement('button');
      visualLink.type = 'button';
      visualLink.id = 'ag-ns-media-visual-settings';
      visualLink.className = 'ag-ns-btn ag-ns-rule-link';
      visualLink.hidden = true;
      mediaText.appendChild(visualLink);
      var jumpToSetting = function (tab, row, control) {
        navigateFlatTab(tab);
        var pending = { tab: tab, row: row, selector: control, from: root.activeElement };
        pendingSettingsFocus.set(container, pending);
        requestAnimationFrame(function () {
          if (pendingSettingsFocus.get(container) === pending) focusLinkedSetting(root, container);
        });
      };
      mediaLink.addEventListener('click', function () {
        jumpToSetting('sidebar', mediaRow, 'button[aria-checked="true"]');
      });
      visualLink.addEventListener('click', function () {
        jumpToSetting('kernel', byId(root, 'ag-ns-row-visual-explain'), '#ag-ns-sw-visualExplainEnabled');
      });
    }

    if (flatTabsNav) {
      bindLiquidGlassPillTabs(flatTabsNav, {
        itemSelector: '.ag-ns-flat-tab',
        pillClass: 'ag-ns-glass-pill',
        readyTrackClass: 'has-glass-pill',
        containClicks: true,
        ghostGuard: true,
        onSelect: function (btn) {
          var tabId = btn && btn.getAttribute ? btn.getAttribute('data-ag-ns-flat-trigger') : '';
          if (!tabId) return;
          try { btn.focus({ preventScroll: true }); } catch (e) { }
          navigateFlatTab(tabId);
        }
      });
      var attachFlatHover = resolveSettingsMagneticGlider();
      if (attachFlatHover) {
        try { attachFlatHover(flatTabsNav, '.ag-ns-flat-tab', { activePill: false }); } catch (e) { }
      }
    }
    syncSettingsRangeSliders(root);

    for (var fi = 0; fi < flatTabBtns.length; fi++) {
      (function (btn) {
        btn.addEventListener('keydown', function (event) {
          var key = event.key;
          if (event.altKey || event.ctrlKey || event.metaKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
          var tabs = Array.from(flatTabBtns);
          var rtl = container.getAttribute('dir') === 'rtl';
          var step = (key === 'ArrowRight') !== rtl ? 1 : -1;
          var next = key === 'Home' ? 0 : key === 'End' ? tabs.length - 1 : (tabs.indexOf(btn) + step + tabs.length) % tabs.length;
          event.preventDefault();
          event.stopPropagation();
          navigateFlatTab(tabs[next].getAttribute('data-ag-ns-flat-trigger'));
          tabs[next].focus({ preventScroll: true });
        });
        btn.addEventListener('click', function (event) {
          if (event && event.isTrusted && event.detail > 0) return;
          navigateFlatTab(btn.getAttribute('data-ag-ns-flat-trigger'));
        });
      })(flatTabBtns[fi]);
    }

    var catBtns = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-cat]') : [];
    for (var ci = 0; ci < catBtns.length; ci++) {
      (function (btn) {
        btn.addEventListener('click', function () {
          var catId = btn.getAttribute('data-ag-ns-cat');
          if (!catId) return;
          if (typeof cbs.onNavigateCategory === 'function') {
            cbs.onNavigateCategory(catId);
          } else if (catId !== 'glow' && catId !== 'composer-glow' && catId !== 'compact-progress') {
            setContextSettingsView(root, { view: 'flat', subpage: catId });
          }
        });
      })(catBtns[ci]);
    }
    var probeBox = byId(root, 'ag-ns-quota-probe');
    if (probeBox) {
      probeBox.addEventListener('click', function (event) {
        var btn = event.target?.closest?.('[data-quota-pool], [data-quota-check]');
        if (!btn || btn.disabled) return;
        var pool = btn.getAttribute('data-quota-pool');
        var checkAction = btn.getAttribute('data-quota-check');
        if (checkAction === 'dry_run') {
          try {
            var svg = btn.querySelector?.('svg');
            var reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
            if (svg && !reduced && typeof svg.animate === 'function') {
              svg.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
            }
          } catch { }
        }
        cbs.onChange?.(pool ? 'quotaAutoStartPool' : 'quotaAutoStartCheck',
          pool || checkAction, { sourceEl: btn });
      });
      var audit = byId(root, 'ag-ns-probe-audit');
      audit?.addEventListener('toggle', function () {
        if (audit.open) cbs.onChange?.('quotaAutoStartCheck', 'status', { sourceEl: audit });
      });
    }

    var backHubBtn = byId(root, 'ag-ns-btn-back-hub');
    if (backHubBtn) {
      backHubBtn.addEventListener('click', function () {
        if (typeof cbs.onBackToHub === 'function') {
          cbs.onBackToHub();
        } else {
          setContextSettingsView(root, { view: 'hub' });
        }
      });
    }

    var watchAsyncRollback = function (ret, onFail) {
      if (typeof onFail !== 'function') return;
      if (ret && typeof ret.then === 'function') {
        ret.then(function (res) {
          if (res && res.ok === false) onFail();
        }, function () {
          onFail();
        });
      } else if (ret && ret.ok === false) {
        onFail();
      }
    };

    var nsSegOptimistic = container._agNsSegOptimistic || (container._agNsSegOptimistic = new Map());
    var nsSegSeq = 0;
    var applySegVisualInPlace = function (group, val) {
      if (!group) return;
      var btns = group.querySelectorAll ? group.querySelectorAll('.ag-ns-seg-btn') : [];
      var matched = null;
      for (var bi = 0; bi < btns.length; bi++) {
        var isAct = btns[bi].getAttribute('data-val') === String(val ?? '');
        btns[bi].classList?.toggle?.('is-active', isAct);
        btns[bi].setAttribute?.('aria-checked', isAct ? 'true' : 'false');
        if (isAct) matched = btns[bi];
      }
      if (matched) group._agGlassPillCtrl?.sync?.({ animate: true });
    };

    var segGroups = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-seg]') : [];
    for (var i = 0; i < segGroups.length; i++) {
      (function (group) {
        var key = group.getAttribute('data-ag-ns-seg');
        var readPrevSegVal = function () {
          var prevEntry = nsSegOptimistic.get(key);
          if (prevEntry && prevEntry.committedValue !== undefined) return prevEntry.committedValue;
          var allBtns = group.querySelectorAll ? group.querySelectorAll('.ag-ns-seg-btn') : [];
          for (var ab = 0; ab < allBtns.length; ab++) {
            if (allBtns[ab].classList?.contains?.('is-active') || allBtns[ab].getAttribute?.('aria-checked') === 'true') {
              return allBtns[ab].getAttribute('data-val');
            }
          }
          var lastSettings = container._agNsLastSettings;
          return (lastSettings && lastSettings[key] !== undefined) ? String(lastSettings[key]) : '';
        };
        var emitSegChange = function (btn) {
          if (!btn || !group.contains(btn) || btn.disabled || btn.getAttribute?.('aria-disabled') === 'true') return;
          var val = btn.getAttribute('data-val');
          var prevVal = readPrevSegVal();
          var mySeq = ++nsSegSeq;
          applySegVisualInPlace(group, val);
          nsSegOptimistic.set(key, {
            value: String(val ?? ''),
            committedValue: String(prevVal ?? ''),
            seq: mySeq,
            untilMs: Date.now() + 1200
          });
          if (typeof cbs.onChange === 'function') {
            var ret;
            try {
              ret = cbs.onChange(key, val, { sourceEl: btn });
            } catch (err) {
              if (nsSegOptimistic.get(key)?.seq === mySeq) {
                nsSegOptimistic.delete(key);
                applySegVisualInPlace(group, prevVal);
              }
              throw err;
            }
            watchAsyncRollback(ret, function () {
              if (nsSegOptimistic.get(key)?.seq === mySeq) {
                nsSegOptimistic.delete(key);
                applySegVisualInPlace(group, prevVal);
              }
            });
          }
        };
        ensureLiquidGlassSegControl(group, {
          onOptimisticSelect: function (btn) {
            if (!btn || btn.disabled || btn.getAttribute?.('aria-disabled') === 'true') return;
            var prevVal = readPrevSegVal();
            var val = btn.getAttribute('data-val');
            applySegVisualInPlace(group, val);
            if (!nsSegOptimistic.has(key)) {
              nsSegOptimistic.set(key, {
                value: String(val ?? ''),
                committedValue: String(prevVal ?? ''),
                seq: nsSegSeq,
                untilMs: Date.now() + 500
              });
            }
          },
          onSelect: function (btn) { emitSegChange(btn); }
        });
        group.addEventListener('click', function (e) {
          if (e && e.isTrusted && e.detail > 0) return;
          var btn = e.target && e.target.closest ? e.target.closest('.ag-ns-seg-btn') : null;
          emitSegChange(btn);
        });
        group.addEventListener('keydown', function (e) {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          var k = String(e.key || '');
          if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'ArrowUp' && k !== 'ArrowDown' && k !== 'Home' && k !== 'End') return;
          var btn = e.target && e.target.closest ? e.target.closest('.ag-ns-seg-btn') : null;
          if (!btn || !group.contains(btn)) return;
          var enabledBtns = Array.from(group.querySelectorAll('.ag-ns-seg-btn')).filter(function (b) { return b && !b.disabled && !b.hidden; });
          var curIdx = enabledBtns.indexOf(btn);
          if (curIdx < 0 || enabledBtns.length < 2) return;
          var rtl = container.getAttribute('dir') === 'rtl';
          var nextIdx = curIdx;
          if (k === 'Home') nextIdx = 0;
          else if (k === 'End') nextIdx = enabledBtns.length - 1;
          else {
            var forward = (k === 'ArrowRight' && !rtl) || (k === 'ArrowLeft' && rtl) || k === 'ArrowDown';
            nextIdx = (curIdx + (forward ? 1 : -1) + enabledBtns.length) % enabledBtns.length;
          }
          var nextBtn = enabledBtns[nextIdx];
          if (!nextBtn || nextBtn === btn) return;
          e.preventDefault();
          e.stopPropagation();
          nextBtn.focus({ preventScroll: true });
          nextBtn.click();
        });
      })(segGroups[i]);
    }

    var showcaseBtn = byId(root, 'ag-ns-btn-open-dual-mode-showcase');
    if (showcaseBtn) {
      showcaseBtn.addEventListener('click', function () {
        if (typeof cbs.onChange === 'function') {
          cbs.onChange('openDualModeShowcase', true, { sourceEl: showcaseBtn });
        }
      });
    }

    var presetEditor = container.querySelector ? container.querySelector('#ag-ns-row-mode-presets') : null;
    if (presetEditor) {
      var presetTabWrap = presetEditor.querySelector('[data-ag-ns-preset-tabs="true"]');
      if (presetTabWrap) {
        ensureLiquidGlassSegControl(presetTabWrap);
        presetTabWrap.addEventListener('keydown', function (e) {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          var tabBtn = e.target && e.target.closest ? e.target.closest('[data-preset-mode]') : null;
          if (!tabBtn) return;
          var allTabs = Array.from(presetTabWrap.querySelectorAll('[data-preset-mode]')).filter(function (b) { return b && !b.disabled; });
          var curIdx = allTabs.indexOf(tabBtn);
          if (curIdx < 0 || allTabs.length < 2) return;
          e.preventDefault();
          var nextIdx = e.key === 'Home' ? 0 : (e.key === 'End' ? allTabs.length - 1 : (curIdx + (e.key === 'ArrowRight' ? 1 : -1) + allTabs.length) % allTabs.length);
          allTabs[nextIdx]?.focus?.({ preventScroll: true });
          allTabs[nextIdx]?.click?.();
        });
        presetTabWrap.addEventListener('click', function (e) {
          var tabBtn = e.target && e.target.closest ? e.target.closest('[data-preset-mode]') : null;
          if (!tabBtn) return;
          var nextTab = tabBtn.getAttribute('data-preset-mode') === 'full' ? 'full' : 'compact';
          presetEditor.setAttribute('data-editing-mode', nextTab);
          presetEditor.setAttribute('data-user-picked-tab', 'true');
          var allTabs = presetTabWrap.querySelectorAll('[data-preset-mode]');
          for (var ti = 0; ti < allTabs.length; ti++) {
            var act = allTabs[ti].getAttribute('data-preset-mode') === nextTab;
            allTabs[ti].classList.toggle('is-active', act);
            allTabs[ti].setAttribute('aria-selected', act ? 'true' : 'false');
          }
          if (presetEditor._lastPresetsObj) {
            var curMap = presetEditor._lastPresetsObj[nextTab] || {};
            var sws = presetEditor.querySelectorAll('[data-ag-ns-preset-sw]');
            for (var si = 0; si < sws.length; si++) {
              var fk = sws[si].getAttribute('data-ag-ns-preset-sw');
              var on = Boolean(curMap[fk]);
              sws[si].classList.toggle('is-on', on);
              sws[si].setAttribute('aria-checked', on ? 'true' : 'false');
            }
          }
          var topbarItemOnTab = presetEditor.querySelector('[data-preset-feature="topbarUsage"]');
          if (topbarItemOnTab) topbarItemOnTab.hidden = (nextTab === 'compact');
          presetTabWrap._agGlassPillCtrl?.sync?.({ animate: true });
        });
      }
      var presetGrid = presetEditor.querySelector('[data-ag-ns-preset-grid="true"]');
      if (presetGrid) {
        var presetSwSeqMap = new Map();
        presetGrid.addEventListener('click', function (e) {
          var itemEl = e.target && e.target.closest ? e.target.closest('[data-preset-feature]') : null;
          if (!itemEl) return;
          var fk = itemEl.getAttribute('data-preset-feature');
          var swBtn = itemEl.querySelector('[data-ag-ns-preset-sw]');
          if (!fk || !swBtn) return;
          var editMode = presetEditor.getAttribute('data-editing-mode') === 'full' ? 'full' : 'compact';
          var prevOn = swBtn.getAttribute('aria-checked') === 'true';
          var nextOn = !prevOn;
          var seqKey = editMode + ':' + fk;
          var mySeq = (presetSwSeqMap.get(seqKey) || 0) + 1;
          presetSwSeqMap.set(seqKey, mySeq);
          swBtn.classList.toggle('is-on', nextOn);
          swBtn.setAttribute('aria-checked', nextOn ? 'true' : 'false');
          if (typeof cbs.onChange === 'function') {
            var ret;
            try {
              ret = cbs.onChange('displayModePresetToggle', { mode: editMode, feature: fk, enabled: nextOn }, { sourceEl: swBtn });
            } catch (err) {
              if (presetSwSeqMap.get(seqKey) === mySeq) {
                swBtn.classList.toggle('is-on', prevOn);
                swBtn.setAttribute('aria-checked', prevOn ? 'true' : 'false');
              }
              throw err;
            }
            watchAsyncRollback(ret, function () {
              if (presetSwSeqMap.get(seqKey) === mySeq) {
                swBtn.classList.toggle('is-on', prevOn);
                swBtn.setAttribute('aria-checked', prevOn ? 'true' : 'false');
              }
            });
          }
        });
      }
      var presetResetBtn = presetEditor.querySelector('#ag-ns-btn-mode-presets-reset');
      if (presetResetBtn) {
        presetResetBtn.addEventListener('click', function () {
          var editMode = presetEditor.getAttribute('data-editing-mode') === 'full' ? 'full' : 'compact';
          if (typeof cbs.onChange === 'function') {
            cbs.onChange('displayModePresetsReset', editMode, { sourceEl: presetResetBtn });
          }
        });
      }
    }

    function hasNonEmptyTextSelection(targetRoot) {
      try {
        if (typeof targetRoot?.getSelection === 'function') {
          const srSel = String(targetRoot.getSelection()?.toString?.() || '').trim();
          if (srSel.length > 0) return true;
        }
        const winObj = container.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
        if (typeof winObj?.getSelection === 'function') {
          const wSel = String(winObj.getSelection()?.toString?.() || '').trim();
          if (wSel.length > 0) return true;
        }
      } catch { }
      return false;
    }

    var nsSwitchOptimistic = container._agNsSwitchOptimistic || (container._agNsSwitchOptimistic = new Map());
    var nsSwitchSeq = 0;
    var applyNsSwitchOptimistic = function (swBtn, swKey, val, ttlMs) {
      if (!swBtn || !swKey) return 0;
      var nextBool = Boolean(val);
      swBtn.classList?.toggle?.('is-on', nextBool);
      swBtn.setAttribute?.('aria-checked', nextBool ? 'true' : 'false');
      nsSwitchSeq += 1;
      nsSwitchOptimistic.set(swKey, { value: nextBool, seq: nsSwitchSeq, untilMs: Date.now() + (ttlMs || 1200) });
      return nsSwitchSeq;
    };
    var rollbackNsSwitchOptimistic = function (swBtn, swKey, expectedSeq, prevBool) {
      var cur = nsSwitchOptimistic.get(swKey);
      if (!cur || cur.seq !== expectedSeq) return;
      nsSwitchOptimistic.delete(swKey);
      if (swBtn) {
        swBtn.classList?.toggle?.('is-on', Boolean(prevBool));
        swBtn.setAttribute?.('aria-checked', prevBool ? 'true' : 'false');
      }
    };

    var switches = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-switch]') : [];
    for (var j = 0; j < switches.length; j++) {
      (function (sw) {
        var key = sw.getAttribute('data-ag-ns-switch');
        var hitRow = sw.closest ? sw.closest('[data-switch-hit-area], .ag-ns-row, .ag-ns-shortcut-row') : null;
        var row = sw.closest ? sw.closest('.ag-ns-row, .ag-ns-shortcut-row') : null;
        if (hitRow) {
          hitRow.classList?.add?.('is-switch-row');
          var titleScope = hitRow || row;
          var titleEl = titleScope.querySelector ? titleScope.querySelector('.ag-ns-row-title') : null;
          var descEl = titleScope.querySelector ? titleScope.querySelector('.ag-ns-row-desc') : null;
          if (!titleEl && row && row !== titleScope && row.querySelector) titleEl = row.querySelector('.ag-ns-row-title');
          if (!descEl && row && row !== titleScope && row.querySelector) descEl = row.querySelector('.ag-ns-row-desc');
          if (titleEl && !titleEl.id && key) titleEl.id = 'ag-ns-title-' + key;
          if (descEl && !descEl.id && key) descEl.id = 'ag-ns-desc-' + key;
          if (titleEl && titleEl.id && !sw.getAttribute('aria-labelledby')) {
            sw.setAttribute('aria-labelledby', titleEl.id);
          }
          if (descEl && descEl.id && !sw.getAttribute('aria-describedby')) {
            sw.setAttribute('aria-describedby', descEl.id);
          }
          if (descEl && descEl.id) {
            sw.setAttribute('data-base-describedby', descEl.id);
          }
          hitRow.addEventListener('click', function (ev) {
            var tNode = ev && ev.target;
            if (tNode === sw) return;
            if (tNode && typeof tNode.closest === 'function') {
              if (tNode.closest('button, input, select, textarea, a, label, .ag-ns-dd-wrap, .ag-ns-seg, .ag-ns-visual-env-box, .ag-ns-help-box, .ag-ns-inline-feedback, [role="switch"], [role="combobox"], [role="radiogroup"]')) {
                return;
              }
            }
            if (hasNonEmptyTextSelection(root)) return;
            if (sw.disabled || sw.getAttribute('aria-disabled') === 'true') {
              var disabledHint = sw.getAttribute('data-disabled-hint') || '';
              if (disabledHint) showToast(root, disabledHint);
              return;
            }
            if (sw.getAttribute('aria-busy') === 'true') return;
            sw.click();
          });
        }
        sw.addEventListener('click', function () {
          if (sw.disabled || sw.getAttribute('aria-disabled') === 'true') {
            var swDisabledHint = sw.getAttribute('data-disabled-hint') || '';
            if (swDisabledHint) showToast(root, swDisabledHint);
            return;
          }
          if (sw.getAttribute('aria-busy') === 'true') return;
          var nextVal = sw.getAttribute('aria-checked') !== 'true';
          if (key === 'nextPromptEnabled' && nextVal) {
            var lastSettings = container._agNsLastSettings || {};
            if (doesPredictionTouchGoogleDirectApi(lastSettings) && lastSettings.directBackupAccountQuotaQueryEnabled !== true) {
              var nsDqModal = byId(root, 'ag-ns-direct-query-confirm');
              if (nsDqModal) {
                nsDqModal._agLastTrigger = sw;
                nsDqModal.hidden = false;
                try { byId(root, 'ag-ns-dq-confirm-cancel')?.focus?.({ preventScroll: true }); } catch { }
                return;
              }
            }
          }
          var prevVal = !nextVal;
          var mySwSeq = applyNsSwitchOptimistic(sw, key, nextVal, 1200);
          if (key === 'questionNavCapsuleEnabled') {
            var qnWin = container.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
            try {
              var qnStore = (qnWin && qnWin.localStorage) || (typeof localStorage !== 'undefined' ? localStorage : null);
              if (qnStore && typeof qnStore.setItem === 'function') {
                qnStore.setItem('ag_question_nav_capsule_enabled', nextVal ? 'true' : 'false');
              }
            } catch { }
            try {
              if (qnWin && typeof qnWin.dispatchEvent === 'function') {
                var CEvt = typeof qnWin.CustomEvent === 'function' ? qnWin.CustomEvent : (typeof CustomEvent === 'function' ? CustomEvent : null);
                var ev = CEvt
                  ? new CEvt('ag:question-nav-capsule-toggle', { detail: { enabled: nextVal, source: 'settings-ui' } })
                  : { type: 'ag:question-nav-capsule-toggle', detail: { enabled: nextVal, source: 'settings-ui' } };
                qnWin.dispatchEvent(ev);
              }
            } catch { }
          }
          if (key === 'showSettingVersionTags') {
            var vtWin = container.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
            try {
              var vtStore = (vtWin && vtWin.localStorage) || (typeof localStorage !== 'undefined' ? localStorage : null);
              if (vtStore && typeof vtStore.setItem === 'function') {
                vtStore.setItem(SETTING_VERSION_TAG_STORAGE_KEY, nextVal ? 'true' : 'false');
              }
            } catch { }
            if (container._agNsLastSettings && typeof container._agNsLastSettings === 'object') {
              container._agNsLastSettings.showSettingVersionTags = nextVal;
            }
            syncSettingVersionBadges(root, {
              data: container._agNsLastRenderData || { settings: container._agNsLastSettings || {} },
              showVersionTags: nextVal
            });
            try {
              if (vtWin && typeof vtWin.dispatchEvent === 'function') {
                var VtEvt = typeof vtWin.CustomEvent === 'function' ? vtWin.CustomEvent : (typeof CustomEvent === 'function' ? CustomEvent : null);
                var vtEv = VtEvt
                  ? new VtEvt('ag:setting-version-tags-toggle', { detail: { enabled: nextVal, source: 'settings-ui' } })
                  : { type: 'ag:setting-version-tags-toggle', detail: { enabled: nextVal, source: 'settings-ui' } };
                vtWin.dispatchEvent(vtEv);
              }
            } catch { }
          }
          if (typeof cbs.onChange === 'function') {
            var swRet;
            try {
              swRet = cbs.onChange(key, nextVal, { sourceEl: sw });
            } catch (err) {
              rollbackNsSwitchOptimistic(sw, key, mySwSeq, prevVal);
              throw err;
            }
            watchAsyncRollback(swRet, function () {
              rollbackNsSwitchOptimistic(sw, key, mySwSeq, prevVal);
            });
          }
        });
      })(switches[j]);
    }

    (function bindQuestionNavExternalSync() {
      var qnWin = container.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
      if (!qnWin || typeof qnWin.addEventListener !== 'function' || container._agNsQuestionNavSyncBound) return;
      container._agNsQuestionNavSyncBound = true;
      var syncQuestionNavSwitchDom = function (nextEnabled) {
        var swBtn = byId(root, 'ag-ns-sw-questionNavCapsuleEnabled');
        if (!swBtn) return;
        var isOnVal = Boolean(nextEnabled);
        swBtn.classList?.toggle?.('is-on', isOnVal);
        swBtn.setAttribute?.('aria-checked', isOnVal ? 'true' : 'false');
        if (container._agNsLastSettings && typeof container._agNsLastSettings === 'object') {
          container._agNsLastSettings.questionNavCapsuleEnabled = isOnVal;
        }
        if (nsSwitchOptimistic) nsSwitchOptimistic.delete('questionNavCapsuleEnabled');
      };
      var onCustomToggle = function (ev) {
        if (container.isConnected === false) {
          try { qnWin.removeEventListener('ag:question-nav-capsule-toggle', onCustomToggle); } catch { }
          return;
        }
        var detail = ev && ev.detail;
        if (!detail || typeof detail.enabled !== 'boolean') return;
        if (detail.source === 'settings-ui') return;
        syncQuestionNavSwitchDom(detail.enabled);
      };
      var onStorageSync = function (ev) {
        if (container.isConnected === false) {
          try { qnWin.removeEventListener('storage', onStorageSync); } catch { }
          return;
        }
        if (!ev || ev.key !== 'ag_question_nav_capsule_enabled') return;
        syncQuestionNavSwitchDom(ev.newValue !== 'false');
      };
      qnWin.addEventListener('ag:question-nav-capsule-toggle', onCustomToggle);
      qnWin.addEventListener('storage', onStorageSync);
    })();

    var nsDirectQueryModal = byId(root, 'ag-ns-direct-query-confirm');
    var closeNsDirectQueryConfirm = function () {
      if (nsDirectQueryModal) {
        nsDirectQueryModal.hidden = true;
        var prevTrig = nsDirectQueryModal._agLastTrigger;
        nsDirectQueryModal._agLastTrigger = null;
        try { if (prevTrig && prevTrig.isConnected !== false) prevTrig.focus?.({ preventScroll: true }); } catch { }
      }
    };
    var nsDqCancelBtn = byId(root, 'ag-ns-dq-confirm-cancel');
    if (nsDqCancelBtn) {
      nsDqCancelBtn.addEventListener('click', closeNsDirectQueryConfirm);
    }
    var nsDqOkBtn = byId(root, 'ag-ns-dq-confirm-ok');
    if (nsDqOkBtn) {
      nsDqOkBtn.addEventListener('click', function () {
        closeNsDirectQueryConfirm();
        if (typeof cbs.onChange === 'function') {
          cbs.onChange('nextPromptEnableWithDirect', true, { confirmed: true, sourceEl: byId(root, 'ag-ns-sw-nextPromptEnabled') || nsDqOkBtn });
        }
      });
    }
    if (nsDirectQueryModal) {
      nsDirectQueryModal.addEventListener('click', function (ev) {
        if (ev.target === nsDirectQueryModal) closeNsDirectQueryConfirm();
      });
    }
    var nsOwnerDoc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
    var trapModalFocusTab = function (modalEl, ev) {
      if (!modalEl || modalEl.hidden || ev.key !== 'Tab') return false;
      var focusables = Array.from(modalEl.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
        .filter(function (el) { return !el.hidden; });
      if (!focusables.length) return false;
      var cur = (root && root.activeElement) || nsOwnerDoc?.activeElement || null;
      var idx = focusables.indexOf(cur);
      ev.preventDefault?.();
      ev.stopPropagation?.();
      var nextIdx = idx < 0
        ? (ev.shiftKey ? focusables.length - 1 : 0)
        : (idx + (ev.shiftKey ? -1 : 1) + focusables.length) % focusables.length;
      try { focusables[nextIdx]?.focus?.({ preventScroll: true }); } catch { }
      return true;
    };
    if (nsOwnerDoc && typeof nsOwnerDoc.addEventListener === 'function') {
      nsOwnerDoc.addEventListener('keydown', function (ev) {
        if (nsDirectQueryModal && !nsDirectQueryModal.hidden) {
          if (ev.key === 'Escape') {
            ev.preventDefault?.();
            ev.stopPropagation?.();
            closeNsDirectQueryConfirm();
          } else if (ev.key === 'Tab') {
            trapModalFocusTab(nsDirectQueryModal, ev);
          }
        }
      }, true);
    }

    var selects = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-select], select.ag-ns-select, [data-ag-tfx-select]') : [];
    for (var k = 0; k < selects.length; k++) {
      (function (sel) {
        var key = sel.getAttribute('data-ag-ns-select');
        enhanceNativeSelect(container, sel);
        sel.addEventListener('change', function () {
          if (sel._agNsDdCtrl && typeof sel._agNsDdCtrl.sync === 'function') {
            sel._agNsDdCtrl.sync();
          }
          if (key && typeof cbs.onChange === 'function') {
            cbs.onChange(key, sel.value, { sourceEl: sel });
          }
        });
      })(selects[k]);
    }

    container.addEventListener('click', function (e) {
      if (!e.target?.closest?.('.ag-ns-dd-wrap')) {
        closeAllNativeDropdowns(container, null);
      }
    });

    var ownerDoc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (ownerDoc && typeof ownerDoc.addEventListener === 'function') {
      if (!ownerDoc._agNsActiveContainers) ownerDoc._agNsActiveContainers = new Set();
      ownerDoc._agNsActiveContainers.add(container);
      if (!ownerDoc._agNsDdOutsideBound) {
        ownerDoc._agNsDdOutsideBound = true;
        ownerDoc.addEventListener('click', function (e) {
          var path = typeof e.composedPath === 'function' ? e.composedPath() : [];
          for (var p = 0; p < path.length; p++) {
            if (path[p]?.classList?.contains?.('ag-ns-dd-wrap')) return;
          }
          for (var box of ownerDoc._agNsActiveContainers) {
            if (box && box.isConnected) closeAllNativeDropdowns(box, null);
          }
        });
      }
    }

    var inputs = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-input]') : [];
    for (var inpIdx = 0; inpIdx < inputs.length; inpIdx++) {
      (function (inp) {
        var key = inp.getAttribute('data-ag-ns-input');
        inp.addEventListener('input', function () {
          if (typeof cbs.onChange === 'function') {
            cbs.onChange(key, inp.value, { sourceEl: inp, eventType: 'input' });
          }
        });
        if (key === 'proxyUrl') {
          inp.addEventListener('input', function () {
            if (typeof container._agNsSyncProxyUrlButtons === 'function') container._agNsSyncProxyUrlButtons();
          });
          inp.addEventListener('keydown', function (ev) {
            if (ev && ev.key === 'Enter' && !ev.isComposing && ev.keyCode !== 229) {
              ev.preventDefault?.();
              var applyProxyBtn = byId(root, 'ag-ns-btn-apply-proxy');
              if (applyProxyBtn && !applyProxyBtn.disabled) applyProxyBtn.click();
            }
          });
        }
        if (key === 'hostInstallPath') {
          inp.addEventListener('input', function () {
            if (typeof container._agNsSyncInstallPathButtons === 'function') container._agNsSyncInstallPathButtons();
          });
        }
        if (key === 'updateProxyUrl') {
          var commitUpdateProxyUrl = function () {
            if (typeof cbs.onChange === 'function') {
              cbs.onChange(key, String(inp.value || '').trim(), { sourceEl: inp, eventType: 'commit' });
            }
          };
          inp.addEventListener('change', commitUpdateProxyUrl);
          inp.addEventListener('keydown', function (ev) {
            if (ev && ev.key === 'Enter' && !ev.isComposing && ev.keyCode !== 229) {
              ev.preventDefault?.();
              commitUpdateProxyUrl();
            }
          });
        }
        if (key === 'autoCompactThreshold') {
          var commitCompactPct = function () {
            var rawStr = String(inp.value ?? '').trim();
            var n = rawStr === '' ? NaN : Number(rawStr);
            var clamped = Number.isFinite(n) ? Math.max(50, Math.min(99, Math.round(n))) : 85;
            if (String(clamped) !== String(inp.value)) inp.value = String(clamped);
            if (typeof cbs.onChange === 'function') {
              cbs.onChange(key, String(clamped), { sourceEl: inp, eventType: 'commit' });
            }
          };
          inp.addEventListener('blur', commitCompactPct);
          inp.addEventListener('keydown', function (ev) {
            if (ev && ev.key === 'Enter' && !ev.isComposing && ev.keyCode !== 229) {
              ev.preventDefault?.();
              commitCompactPct();
              inp.blur?.();
            }
          });
        }
      })(inputs[inpIdx]);
    }

    var shortcutInputs = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-shortcut]') : [];
    for (var scIdx = 0; scIdx < shortcutInputs.length; scIdx++) {
      (function (scInp) {
        var key = scInp.getAttribute('data-ag-ns-shortcut');
        scInp.addEventListener('keydown', function (ev) {
          if (!ev) return;
          var rawKey = String(ev.key || '');
          if (rawKey === 'Tab') return;
          ev.preventDefault?.();
          ev.stopPropagation?.();
          if (rawKey === 'Escape') {
            scInp.blur?.();
            return;
          }
          if (/^(Control|Alt|Shift|Meta)$/i.test(rawKey)) return;
          var parts = [];
          if (ev.ctrlKey) parts.push('Ctrl');
          if (ev.metaKey) parts.push('Meta');
          if (ev.altKey) parts.push('Alt');
          if (ev.shiftKey) parts.push('Shift');
          if (parts.length === 0) return;
          var mainKey = rawKey.length === 1 ? rawKey.toUpperCase() : rawKey;
          parts.push(mainKey);
          var combo = parts.join('+');
          scInp.value = combo;
          var pairedReset = container.querySelector ? container.querySelector('[data-ag-ns-shortcut-reset="' + key + '"]') : null;
          if (pairedReset) pairedReset.disabled = (combo === 'Ctrl+Alt+L');
          if (typeof cbs.onChange === 'function') {
            cbs.onChange(key, combo, { sourceEl: scInp, eventType: 'shortcut' });
          }
        });
      })(shortcutInputs[scIdx]);
    }

    var shortcutResetBtns = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-shortcut-reset]') : [];
    for (var srIdx = 0; srIdx < shortcutResetBtns.length; srIdx++) {
      (function (btn) {
        var key = btn.getAttribute('data-ag-ns-shortcut-reset');
        btn.addEventListener('click', function () {
          var targetInp = container.querySelector ? container.querySelector('[data-ag-ns-shortcut="' + key + '"]') : null;
          if (targetInp) targetInp.value = 'Ctrl+Alt+L';
          btn.disabled = true;
          if (typeof cbs.onChange === 'function') {
            cbs.onChange(key, 'Ctrl+Alt+L', { sourceEl: btn, eventType: 'shortcut-reset' });
          }
        });
      })(shortcutResetBtns[srIdx]);
    }

    var syncCapsuleFontButtonsState = function (clampedPx, decBtn, incBtn, resetBtn) {
      if (decBtn) {
        var decDisabled = clampedPx <= 8;
        decBtn.disabled = decDisabled;
        if (decDisabled) {
          var decMinHint = nsT('ns.capsuleFont.minHint', null, 'Minimum font size reached (8px)');
          decBtn.setAttribute('data-disabled-hint', decMinHint);
          decBtn.title = decMinHint;
        } else {
          decBtn.removeAttribute('data-disabled-hint');
          decBtn.title = nsT('ns.capsuleFont.decTitle', null, 'Decrease capsule metric font size');
        }
      }
      if (incBtn) {
        var incDisabled = clampedPx >= 14;
        incBtn.disabled = incDisabled;
        if (incDisabled) {
          var incMaxHint = nsT('ns.capsuleFont.maxHint', null, 'Maximum font size reached (14px)');
          incBtn.setAttribute('data-disabled-hint', incMaxHint);
          incBtn.title = incMaxHint;
        } else {
          incBtn.removeAttribute('data-disabled-hint');
          incBtn.title = nsT('ns.capsuleFont.incTitle', null, 'Increase capsule metric font size');
        }
      }
      if (resetBtn) {
        var resetDisabled = clampedPx === 10;
        resetBtn.disabled = resetDisabled;
        if (resetDisabled) {
          var resetDefHint = nsT('ns.capsuleFont.defaultHint', null, 'Already at default font size (10px)');
          resetBtn.setAttribute('data-disabled-hint', resetDefHint);
          resetBtn.title = resetDefHint;
        } else {
          resetBtn.removeAttribute('data-disabled-hint');
          resetBtn.title = nsT('ns.capsuleFont.resetTitle', null, 'Reset to default (10px)');
        }
      }
    };
    var capFontInp = byId(root, 'ag-ns-input-capsuleMetricFontSize');
    var capFontDec = byId(root, 'ag-ns-btn-capsule-font-dec');
    var capFontInc = byId(root, 'ag-ns-btn-capsule-font-inc');
    var capFontReset = byId(root, 'ag-ns-btn-capsule-font-reset');
    var capFontPreview = byId(root, 'ag-ns-capsule-font-preview');
    var applyCapsuleFontUiAndEmit = function (rawPx, sourceEl, evType) {
      var rawStr = String(rawPx ?? '').trim();
      var n = rawStr === '' ? NaN : Number(rawStr);
      if (!Number.isFinite(n)) n = 10;
      var clamped = Math.max(8, Math.min(14, Math.round(n)));
      if (capFontInp) capFontInp.value = String(clamped);
      syncCapsuleFontButtonsState(clamped, capFontDec, capFontInc, capFontReset);
      if (capFontPreview && capFontPreview.style) {
        capFontPreview.style.setProperty('--ag-ns-cap-preview-px', clamped + 'px');
      }
      if (typeof cbs.onChange === 'function') {
        cbs.onChange('capsuleMetricFontSize', clamped, { sourceEl: sourceEl, eventType: evType });
      }
    };
    if (capFontInp) {
      capFontInp.addEventListener('input', function () {
        var rawStr = String(capFontInp.value ?? '').trim();
        var v = rawStr === '' ? NaN : Number(rawStr);
        if (Number.isFinite(v) && v >= 8 && v <= 14) {
          applyCapsuleFontUiAndEmit(v, capFontInp, 'input');
        }
      });
      capFontInp.addEventListener('change', function () {
        applyCapsuleFontUiAndEmit(capFontInp.value, capFontInp, 'change');
      });
      capFontInp.addEventListener('blur', function () {
        applyCapsuleFontUiAndEmit(capFontInp.value, capFontInp, 'blur');
      });
    }
    if (capFontDec) {
      capFontDec.addEventListener('click', function () {
        var cur = Number(capFontInp ? capFontInp.value : 10);
        applyCapsuleFontUiAndEmit((Number.isFinite(cur) ? cur : 10) - 1, capFontDec, 'dec');
      });
    }
    if (capFontInc) {
      capFontInc.addEventListener('click', function () {
        var cur = Number(capFontInp ? capFontInp.value : 10);
        applyCapsuleFontUiAndEmit((Number.isFinite(cur) ? cur : 10) + 1, capFontInc, 'inc');
      });
    }
    if (capFontReset) {
      capFontReset.addEventListener('click', function () {
        applyCapsuleFontUiAndEmit(10, capFontReset, 'reset');
      });
    }

    var codeCollapseThresholdInp = byId(root, 'ag-ns-input-codeCollapseThreshold');
    var codeCollapseDec = byId(root, 'ag-ns-btn-code-collapse-dec');
    var codeCollapseInc = byId(root, 'ag-ns-btn-code-collapse-inc');
    var applyCodeCollapseThresholdUi = function (rawLines, sourceEl, evType) {
      var rawStr = String(rawLines ?? '').trim();
      var n = rawStr === '' ? NaN : Number(rawStr);
      if (!Number.isFinite(n)) n = 12;
      var clamped = Math.max(3, Math.min(200, Math.round(n)));
      if (codeCollapseThresholdInp) codeCollapseThresholdInp.value = String(clamped);
      if (codeCollapseDec) codeCollapseDec.disabled = clamped <= 3;
      if (codeCollapseInc) codeCollapseInc.disabled = clamped >= 200;
      if (typeof cbs.onChange === 'function') {
        cbs.onChange('codeCollapseThresholdLines', clamped, { sourceEl: sourceEl, eventType: evType });
      }
    };
    if (codeCollapseThresholdInp) {
      codeCollapseThresholdInp.addEventListener('input', function () {
        var rawStr = String(codeCollapseThresholdInp.value ?? '').trim();
        var v = rawStr === '' ? NaN : Number(rawStr);
        if (Number.isFinite(v) && v >= 3 && v <= 200) {
          applyCodeCollapseThresholdUi(v, codeCollapseThresholdInp, 'input');
        }
      });
      codeCollapseThresholdInp.addEventListener('change', function () {
        applyCodeCollapseThresholdUi(codeCollapseThresholdInp.value, codeCollapseThresholdInp, 'change');
      });
      codeCollapseThresholdInp.addEventListener('blur', function () {
        applyCodeCollapseThresholdUi(codeCollapseThresholdInp.value, codeCollapseThresholdInp, 'blur');
      });
    }
    if (codeCollapseDec) {
      codeCollapseDec.addEventListener('click', function () {
        var cur = Number(codeCollapseThresholdInp ? codeCollapseThresholdInp.value : 12);
        applyCodeCollapseThresholdUi((Number.isFinite(cur) ? cur : 12) - 1, codeCollapseDec, 'dec');
      });
    }
    if (codeCollapseInc) {
      codeCollapseInc.addEventListener('click', function () {
        var cur = Number(codeCollapseThresholdInp ? codeCollapseThresholdInp.value : 12);
        applyCodeCollapseThresholdUi((Number.isFinite(cur) ? cur : 12) + 1, codeCollapseInc, 'inc');
      });
    }

    var sidebarRecentLimitInp = byId(root, 'ag-ns-input-sidebarRecentLimit');
    var sidebarRecentDec = byId(root, 'ag-ns-btn-sidebar-recent-dec');
    var sidebarRecentInc = byId(root, 'ag-ns-btn-sidebar-recent-inc');
    var applySidebarRecentLimitUi = function (rawVal, sourceEl, evType) {
      var rawStr = String(rawVal ?? '').trim();
      var n = rawStr === '' ? NaN : Number(rawStr);
      if (!Number.isFinite(n)) n = 5;
      var clamped = Math.max(1, Math.min(30, Math.round(n)));
      if (sidebarRecentLimitInp) sidebarRecentLimitInp.value = String(clamped);
      if (sidebarRecentDec) sidebarRecentDec.disabled = clamped <= 1;
      if (sidebarRecentInc) sidebarRecentInc.disabled = clamped >= 30;
      if (typeof cbs.onChange === 'function') {
        cbs.onChange('sidebarRecentLimit', clamped, { sourceEl: sourceEl, eventType: evType });
      }
    };
    if (sidebarRecentLimitInp) {
      sidebarRecentLimitInp.addEventListener('input', function () {
        var rawStr = String(sidebarRecentLimitInp.value ?? '').trim();
        var v = rawStr === '' ? NaN : Number(rawStr);
        if (Number.isFinite(v) && v >= 1 && v <= 30) {
          applySidebarRecentLimitUi(v, sidebarRecentLimitInp, 'input');
        }
      });
      sidebarRecentLimitInp.addEventListener('change', function () {
        applySidebarRecentLimitUi(sidebarRecentLimitInp.value, sidebarRecentLimitInp, 'change');
      });
      sidebarRecentLimitInp.addEventListener('blur', function () {
        applySidebarRecentLimitUi(sidebarRecentLimitInp.value, sidebarRecentLimitInp, 'blur');
      });
    }
    if (sidebarRecentDec) {
      sidebarRecentDec.addEventListener('click', function () {
        var cur = Number(sidebarRecentLimitInp ? sidebarRecentLimitInp.value : 5);
        applySidebarRecentLimitUi((Number.isFinite(cur) ? cur : 5) - 1, sidebarRecentDec, 'dec');
      });
    }
    if (sidebarRecentInc) {
      sidebarRecentInc.addEventListener('click', function () {
        var cur = Number(sidebarRecentLimitInp ? sidebarRecentLimitInp.value : 5);
        applySidebarRecentLimitUi((Number.isFinite(cur) ? cur : 5) + 1, sidebarRecentInc, 'inc');
      });
    }

    var toggleColorsBtn = byId(root, 'ag-ns-toggle-colors');
    var toggleColorsLabel = byId(root, 'ag-ns-toggle-colors-label');
    var colorsBody = byId(root, 'ag-ns-colors-body');
    if (toggleColorsBtn && colorsBody) {
      toggleColorsBtn.addEventListener('click', function () {
        var nextOpen = colorsBody.hidden;
        colorsBody.hidden = !nextOpen;
        toggleColorsBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        if (toggleColorsLabel) {
          var expandTxt = toggleColorsBtn.getAttribute('data-label-expand') || '展开设置';
          var collapseTxt = toggleColorsBtn.getAttribute('data-label-collapse') || '收起设置';
          toggleColorsLabel.textContent = nextOpen ? collapseTxt : expandTxt;
        }
      });
    }

    var colorInputs = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-color]') : [];
    for (var m = 0; m < colorInputs.length; m++) {
      (function (input) {
        var colorKey = input.getAttribute('data-ag-ns-color');
        input.addEventListener('input', function () {
          var hexUpper = String(input.value || '').toUpperCase();
          var hexLabel = container.querySelector ? container.querySelector('[data-ag-ns-color-hex="' + colorKey + '"]') : null;
          if (hexLabel) hexLabel.textContent = hexUpper;
          var swBtn = container.querySelector ? container.querySelector('[data-ag-ns-swatch="' + colorKey + '"]') : null;
          if (swBtn) swBtn.style.setProperty('--swatch-color', input.value);
          if (typeof cbs.onColorChange === 'function') {
            cbs.onColorChange(colorKey, input.value);
          }
        });
      })(colorInputs[m]);
    }

    var colorCards = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-color-pick]') : [];
    for (var cpIdx = 0; cpIdx < colorCards.length; cpIdx++) {
      (function (cardEl) {
        var colorKey = cardEl.getAttribute('data-ag-ns-color-pick');
        cardEl.addEventListener('click', function (ev) {
          ev?.stopPropagation?.();
          var nameNode = cardEl.querySelector ? cardEl.querySelector('.ag-ns-color-name') : null;
          var swBtn = cardEl.querySelector ? cardEl.querySelector('[data-ag-ns-swatch]') : cardEl;
          var rect = swBtn && typeof swBtn.getBoundingClientRect === 'function' ? swBtn.getBoundingClientRect() : null;
          if (typeof cbs.onAction === 'function') {
            cbs.onAction('openColorPicker', {
              colorKey: colorKey,
              label: nameNode ? String(nameNode.textContent || '').trim() : colorKey,
              rect: rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height } : null
            });
          }
        });
      })(colorCards[cpIdx]);
    }

    var resetColorsBtn = byId(root, 'ag-ns-reset-colors');
    if (resetColorsBtn) {
      resetColorsBtn.addEventListener('click', function () {
        if (typeof cbs.onResetColors === 'function') cbs.onResetColors();
      });
    }

    var actionBtns = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-action]') : [];
    for (var n = 0; n < actionBtns.length; n++) {
      (function (btn) {
        var actionName = btn.getAttribute('data-ag-ns-action');
        btn.addEventListener('click', function (event) {
          var payload = null;
          if (actionName === 'clearComposerDrafts') {
            const confirm = byId(root, 'ag-ns-draft-erase');
            if (!event.isTrusted || !confirm?.open) return;
            confirm.close();
          }
          if (actionName === 'applyProxy' || actionName === 'testProxy') {
            var proxyInput = byId(root, 'ag-ns-input-proxyUrl');
            payload = { proxyUrl: proxyInput ? String(proxyInput.value || '').trim() : '' };
          } else if (actionName === 'saveHostInstallPath') {
            var pathInp = byId(root, 'ag-ns-input-hostInstallPath');
            payload = { customPath: pathInp ? String(pathInp.value || '').trim() : '' };
          }
          if (actionName === 'toggleThemeOrb') {
            if (event) event.stopPropagation();
            emitThemeOrbParticles(btn);
            if (typeof cbs.onAction === 'function') {
              setTimeout(function () { cbs.onAction(actionName, payload); }, 0);
            }
            return;
          }
          if (typeof cbs.onAction === 'function') {
            cbs.onAction(actionName, payload);
          }
        });
      })(actionBtns[n]);
    }

    var tfxHelper = resolveTypingPredictionFxHelper();
    if (tfxHelper && typeof tfxHelper.initTypingPredictionSettings === 'function') {
      tfxHelper.initTypingPredictionSettings(root, {
        onPatch: function (patch) {
          if (typeof cbs.onTypingPredictionFxChange === 'function') {
            cbs.onTypingPredictionFxChange(patch);
          } else if (typeof cbs.onChange === 'function') {
            cbs.onChange('typingPredictionFxPatch', patch);
          }
        },
        onReset: function () {
          if (typeof cbs.onTypingPredictionFxReset === 'function') {
            cbs.onTypingPredictionFxReset();
          } else if (typeof cbs.onAction === 'function') {
            cbs.onAction('resetTypingPredictionFx', null);
          }
        },
        loadExternalModels: typeof cbs.loadExternalModels === 'function'
          ? cbs.loadExternalModels
          : function () {
            if (typeof callCustomModelsBackend === 'function') {
              return callCustomModelsBackend({ action: 'get' });
            }
            return Promise.resolve(null);
          },
        onOpenModelsPage: typeof cbs.onOpenModelsPage === 'function'
          ? cbs.onOpenModelsPage
          : function () {
            var navBtn = (typeof document !== 'undefined' && document.getElementById)
              ? document.getElementById('ag-cm-host-settings-models-nav')
              : null;
            if (navBtn && typeof navBtn.click === 'function') {
              navBtn.click();
            }
          }
      });
    }

    var dbgHelper = resolveDynamicBgHelper();
    if (dbgHelper && typeof dbgHelper.initDynamicBgSettings === 'function') {
      dbgHelper.initDynamicBgSettings(root, {
        onPatch: function (patch) {
          if (typeof cbs.onDynamicBgChange === 'function') {
            cbs.onDynamicBgChange(patch);
          } else if (typeof cbs.onChange === 'function') {
            cbs.onChange('dynamicBgPatch', patch);
          }
        },
        onReset: function () {
          if (typeof cbs.onDynamicBgReset === 'function') {
            cbs.onDynamicBgReset();
          } else if (typeof cbs.onAction === 'function') {
            cbs.onAction('resetDynamicBg', null);
          }
        }
      });
    }

    var starHelper = resolveStarBadgeHelper();
    if (starHelper && typeof starHelper.initStarBadgeSettings === 'function') {
      starHelper.initStarBadgeSettings(root, {
        onVerify: function (payload) {
          if (typeof cbs.onAction === 'function') cbs.onAction('starBadgeVerify', payload);
        },
        onOneClickStar: function () {
          if (typeof cbs.onAction === 'function') cbs.onAction('starBadgeOneClickStar', null);
        },
        onToggleTheme: function () {
          if (typeof cbs.onAction === 'function') cbs.onAction('starBadgeToggleTheme', null);
        },
        onToggleHeaderPrompt: function () {
          if (typeof cbs.onAction === 'function') cbs.onAction('starBadgeToggleHeaderPrompt', null);
        },
        onOpenRepo: function () {
          if (typeof cbs.onAction === 'function') cbs.onAction('starBadgeOpenRepo', null);
        },
        onJumpToClaim: function (payload) {
          if (typeof cbs.onAction === 'function') cbs.onAction('starBadgeJumpToClaim', payload || { from: 'appearance-theme' });
        },
        onBackToPrevious: function () {
          if (typeof cbs.onAction === 'function') cbs.onAction('starBadgeBackPrev', null);
        }
      });
    }

    var qpHelper = resolveQuickPortalHelper();
    if (qpHelper && typeof qpHelper.initQuickPortalSettings === 'function') {
      qpHelper.initQuickPortalSettings(root, {
        t: typeof cbs.t === 'function' ? cbs.t : (typeof t === 'function' ? t : null),
        getRuntimeMeta: typeof cbs.getQuickPortalRuntimeMeta === 'function' ? cbs.getQuickPortalRuntimeMeta : undefined,
        onOpenIssue: function (url) {
          if (typeof cbs.onAction === 'function') cbs.onAction('quickPortalOpenIssue', { url: url });
          else qpHelper.openExternalUrlSafe?.(url);
        },
        onOpenPr: function (url) {
          if (typeof cbs.onAction === 'function') cbs.onAction('quickPortalOpenPr', { url: url, target: 'contributing' });
          else qpHelper.openExternalUrlSafe?.(url);
        },
        onOpenPrCompare: function (url) {
          if (typeof cbs.onAction === 'function') cbs.onAction('quickPortalOpenPr', { url: url, target: 'compare' });
          else qpHelper.openExternalUrlSafe?.(url);
        },
        onOpenGuestbook: function (url) {
          if (typeof cbs.onAction === 'function') cbs.onAction('quickPortalOpenGuestbook', { url: url });
          else qpHelper.openExternalUrlSafe?.(url);
        },
        onCopyAiPrompt: function (promptText) {
          if (typeof cbs.onAction === 'function') return cbs.onAction('quickPortalCopyAiPrompt', { promptText: promptText });
          return qpHelper.copyTextSafe?.(promptText);
        }
      });
    }

    // @ag-ide-exclude-start:config-backup-sync
    var cbsHelper = resolveConfigBackupSyncHelper();
    if (cbsHelper && typeof cbsHelper.initConfigBackupSyncSettings === 'function') {
      cbsHelper.initConfigBackupSyncSettings(root, {
        t: typeof cbs.t === 'function' ? cbs.t : (typeof t === 'function' ? t : null),
        onSettingChange: function (key, value, meta) {
          if (container._agNsLastSettings && typeof container._agNsLastSettings === 'object') {
            container._agNsLastSettings[key] = Boolean(value);
          }
          if (typeof cbs.onChange === 'function') {
            cbs.onChange(key, Boolean(value), meta);
          }
        },
        onRefreshSettings: function (detail) {
          if (typeof cbs.onAction === 'function') {
            cbs.onAction('refreshConfigSyncSettings', detail || null);
          }
        }
      });
    }
    // @ag-ide-exclude-end:config-backup-sync
  }

  function emitThemeOrbParticles(btn) {
    try {
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
      var layer = btn.querySelector ? btn.querySelector('.ag-ns-theme-particles') : null;
      if (!layer || typeof document === 'undefined') return 0;
      var N = 10;
      for (var i = 0; i < N; i++) {
        var p = document.createElement('i');
        var ang = (Math.PI * 2 * i) / N;
        var dist = 16 + (i % 3) * 4;
        p.style.setProperty('--dx', (Math.cos(ang) * dist).toFixed(1) + 'px');
        p.style.setProperty('--dy', (Math.sin(ang) * dist).toFixed(1) + 'px');
        layer.appendChild(p);
        (function (node) { setTimeout(function () { if (node.parentNode) node.parentNode.removeChild(node); }, 560); })(p);
      }
      return N;
    } catch (e) { return 0; }
  }

  function renderQuotaProbe(root, settings, status) {
    var box = byId(root, 'ag-ns-quota-probe');
    if (!box) return;
    var ui = status.quotaProbe || {};
    var pools = settings.quotaAutoStartPools || [];
    var on = settings.quotaAutoStartWeekly === true;
    var msg = key => nsT('ns.qProbe.' + key);
    var names = { shared_gemini_main: 'main', shared_3p_pool: 'third', shared_gemini_carbon: 'carbon' };
    var stamp = at => Number.isFinite(at) && at > 0 && at <= 8640000000000000 ? new Date(at).toLocaleString() : '';
    var target = entry => [
      Object.hasOwn(names, entry.poolKey) ? msg(names[entry.poolKey]) : entry.poolKey,
      entry.windowKey === 'weekly' ? '7D' : entry.windowKey === '5h' ? '5H' : '',
      entry.modelId
    ].filter(Boolean).join(' · ');
    var resultText = (reason, attempted = false) => {
      if (reason === 'verified') return msg('verified');
      if (reason === 'no_pools_selected') return msg('select');
      if (reason === 'channel_unverified') return msg('blocked');
      if (reason === 'no_eligible_model_in_pool') return msg('noModel');
      if (reason === 'in_flight' || reason === 'user_busy') return msg('activeSession');
      if (reason === 'cooldown') return msg('inCooldown');
      if (reason === 'circuit_open' || reason === 'account_blocked' || reason === 'reset_time_not_advanced_after_retries'
          || /^http_(401|403|429)$/.test(reason)) return msg('blocked');
      return msg(attempted ? 'failed' : 'skipped');
    };
    for (var btn of box.querySelectorAll('[data-quota-pool]')) {
      var checked = pools.includes(btn.getAttribute('data-quota-pool'));
      btn.setAttribute('aria-pressed', String(checked));
      btn.classList.toggle('is-toggle-on', checked);
      btn.disabled = !on || !!ui.saving;
    }
    for (var action of box.querySelectorAll('[data-quota-check]')) {
      var kind = action.getAttribute('data-quota-check');
      action.disabled = ui.busy || (kind === 'dry_run' && (!on || !pools.length));
      if (kind === 'dry_run') {
        action.classList?.toggle?.('is-spinning', Boolean(ui.busy && !ui.saving && !ui.readingAudit));
      }
    }
    var text = msg(!on ? 'disabled' : !pools.length ? 'select' : 'ready');
    if (ui.busy && !ui.readingAudit) text = msg('busy');
    else if (ui.error) text = msg('error');
    else if (ui.cleared) text = msg('cleared');
    else if (!on || !pools.length) text = msg(!on ? 'disabled' : 'select');
    else if (ui.skipped) text = ui.skipped === 'weekly_disabled' ? msg('disabled') : resultText(ui.skipped);
    else if (Array.isArray(ui.targets)) {
      text = ui.targets.filter(Boolean).map(v => [target(v), v.skipped && resultText(v.skipped)]
        .filter(Boolean).join(' · ')).join('\n') || msg('noTargets');
    }
    var result = byId(root, 'ag-ns-probe-result');
    if (result && result.textContent !== text) result.textContent = text;
    var history = byId(root, 'ag-ns-probe-history');
    if (!history || !byId(root, 'ag-ns-probe-audit')?.open) return;
    var lines = [];
    for (var c of (Array.isArray(ui.cooldowns) ? ui.cooldowns : [])) {
      if (!c) continue;
      var until = stamp(c.untilMs);
      var paused = c.reason === 'account_blocked' || c.reason === 'circuit_open'
        || c.reason === 'reset_time_not_advanced_after_retries' || /^http_/.test(c.reason);
      lines.push([c.account, target(c), msg(paused ? 'blocked' : until ? 'cooldown' : 'inCooldown'), until].filter(Boolean).join(' · '));
    }
    if (ui.pendingCleanup) lines.push(msg('pending') + ' · ' + ui.pendingCleanup);
    for (var a of (Array.isArray(ui.audit) ? ui.audit : [])) {
      if (!a) continue;
      const duration = Number.isFinite(a.durationMs) ? a.durationMs + ' ms' : '';
      lines.push([stamp(a.atMs), a.account, target(a), duration, resultText(a.result, true)].filter(Boolean).join(' · '));
    }
    var body = lines.join('\n') || msg(ui.readingAudit ? 'busy' : ui.error ? 'error' : 'none');
    if (history.textContent !== body) history.textContent = body;
  }

  function renderContextSettingsUI(root, data) {
    var container = byId(root, 'ag-ns-root');
    if (!container || !data) return;
    var hadPendingLinkedFocus = Boolean(container._agNsPendingLinkedFocus || data.linkedSettingKey || data.focusSettingKey);
    var nsScrollGuard = hadPendingLinkedFocus ? null : captureSettingsScrollGuard(root, container);

    var settings = data.settings || {};
    var colors = data.colors || {};
    var status = data.status || {};
    var swFbMap = status.switchFeedback || {};
    container._agNsLastSettings = settings;
    container._agNsLastRenderData = data;

    var syncSegSlider = function (group) {
      var ctrl = ensureLiquidGlassSegControl(group);
      if (ctrl && typeof ctrl.sync === 'function') ctrl.sync({ animate: true });
    };

    var flatTabsNavRender = byId(root, 'ag-ns-flat-tabs');
    if (flatTabsNavRender) {
      var flatCtrl = bindLiquidGlassPillTabs(flatTabsNavRender, {
        itemSelector: '.ag-ns-flat-tab',
        pillClass: 'ag-ns-glass-pill',
        readyTrackClass: 'has-glass-pill'
      });
      if (flatCtrl && typeof flatCtrl.sync === 'function') flatCtrl.sync({ animate: true });
    }

    var isGroupHidden = function (el) {
      if (!el) return true;
      if (el.hidden) return true;
      return Boolean(el.closest && el.closest('[hidden]'));
    };

    var nsSegOptMap = container._agNsSegOptimistic || null;
    var segGroups = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-seg]') : [];
    for (var i = 0; i < segGroups.length; i++) {
      var group = segGroups[i];
      var segKey = group.getAttribute('data-ag-ns-seg');
      var curVal = settings[segKey] !== undefined ? String(settings[segKey]) : '';
      if (nsSegOptMap && segKey && nsSegOptMap.has(segKey)) {
        var segOpt = nsSegOptMap.get(segKey);
        var segFb = swFbMap[segKey] || null;
        if (segKey === 'inlineMediaMode' && settings.savingInlineMediaMode === true && segOpt) {
          segOpt.sawSaving = true;
        }
        if (segKey === 'visualExplainMode' && status.visualExplain && status.visualExplain.tone === 'busy' && segOpt) {
          segOpt.sawSaving = true;
        }
        var inlineMediaSettled = segKey === 'inlineMediaMode' && segOpt && segOpt.sawSaving && settings.savingInlineMediaMode === false;
        var visualModeFailed = segKey === 'visualExplainMode' && status.visualExplain && status.visualExplain.tone === 'error';
        var visualModeSettled = segKey === 'visualExplainMode' && segOpt && segOpt.sawSaving && (!status.visualExplain || status.visualExplain.tone !== 'busy');
        if ((segFb && segFb.tone === 'error') || visualModeFailed || visualModeSettled || inlineMediaSettled) {
          nsSegOptMap.delete(segKey);
        } else if (segOpt && Date.now() < segOpt.untilMs) {
          if (curVal === segOpt.value) {
            nsSegOptMap.delete(segKey);
          } else {
            curVal = segOpt.value;
          }
        } else {
          nsSegOptMap.delete(segKey);
        }
      }
      var btns = group.querySelectorAll ? group.querySelectorAll('.ag-ns-seg-btn') : [];
      var matchedActive = null;
      var activeChanged = false;
      for (var b = 0; b < btns.length; b++) {
        var isActive = btns[b].getAttribute('data-val') === curVal;
        var wasActive = btns[b].classList?.contains?.('is-active') === true;
        if (wasActive !== isActive) activeChanged = true;
        btns[b].classList?.toggle?.('is-active', isActive);
        if (btns[b].getAttribute?.('aria-checked') !== (isActive ? 'true' : 'false')) {
          btns[b].setAttribute?.('aria-checked', isActive ? 'true' : 'false');
        }
        if (isActive) matchedActive = btns[b];
      }
      if (matchedActive && (activeChanged || !group._agGlassPillCtrl) && !isGroupHidden(group)) {
        syncSegSlider(group);
      }
    }

    var extraSegs = container.querySelectorAll ? container.querySelectorAll('.ag-ns-seg:not([data-ag-ns-seg])') : [];
    for (var es = 0; es < extraSegs.length; es++) {
      if (!isGroupHidden(extraSegs[es])) syncSegSlider(extraSegs[es]);
    }
    syncSettingsRangeSliders(root);

    var themeOrb = container.querySelector ? container.querySelector('#ag-ns-theme-orb') : null;
    if (themeOrb) {
      var activeThemeNow = settings.activeTheme === 'dark' ? 'dark' : 'light';
      themeOrb.setAttribute('data-theme-state', activeThemeNow);
      themeOrb.setAttribute('aria-pressed', activeThemeNow === 'dark' ? 'true' : 'false');
    }

    var applySubRowDisabled = function (rowId, isDisabled, hintText) {
      var rowEl = byId(root, rowId);
      if (!rowEl) return;
      rowEl.classList?.toggle?.('is-sub-disabled', Boolean(isDisabled));
      rowEl.setAttribute?.('data-switch-disabled', isDisabled ? 'true' : 'false');
      rowEl.setAttribute?.('aria-disabled', isDisabled ? 'true' : 'false');
      if (isDisabled && hintText) rowEl.setAttribute?.('title', hintText);
      else if (!isDisabled) rowEl.removeAttribute?.('title');
      var ctrlNodes = rowEl.querySelectorAll ? rowEl.querySelectorAll('button, input, select') : [];
      for (var ci = 0; ci < ctrlNodes.length; ci++) {
        ctrlNodes[ci].disabled = Boolean(isDisabled);
        if (isDisabled && hintText) ctrlNodes[ci].setAttribute?.('data-disabled-hint', hintText);
        else if (!isDisabled) ctrlNodes[ci].removeAttribute?.('data-disabled-hint');
      }
    };

    var topbarStyleNow = settings.topbarUsageStyle || (settings.mainCapsuleEnabled === false ? 'off' : 'capsule');
    var topbarHidden = settings.topbarMode === 'hidden' || topbarStyleNow === 'off';
    var capsuleFontDisabled = topbarHidden || topbarStyleNow !== 'capsule';
    var statusPillOff = settings.sessionStatusPillEnabled === false;
    var dockNotAux = settings.panelDockMode !== 'aux';
    var isFullDisplayMode = settings.displayMode !== 'compact';
    var sidebarIconOff = settings.sidebarStatusIconEnabled === false;
    var sidebarFilterBarOff = sidebarIconOff || settings.sidebarStatusFilterBarEnabled === false;
    var sidebarRecentOff = settings.sidebarRecentEnabled !== true;
    var sidebarRecentDisabledHint = resolveLocalExtraCopy(settings.panelLanguage).sidebarRecentNeedEnabledHint;
    var composerOff = settings.showComposerBar === false;
    var turnFooterOff = settings.showTurnFooter === false;
    var autoQuotaOff = settings.autoQuotaRefreshEnabled === false;
    applySubRowDisabled('ag-ns-row-quotaSnapshotGranularity',
      settings.scheduledQuotaSnapshotEnabled !== true || Boolean(swFbMap.scheduledQuotaSnapshotEnabled?.busy),
      nsT('ns.quotaSnapshot.title'));
    var shareBtnOff = !settings.shareButtonPosition || settings.shareButtonPosition === 'off';

    applySubRowDisabled('ag-ns-row-capsule-metric-font-size', capsuleFontDisabled, nsT('ns.subDisabled.needCapsule', null, 'Applies to 5-slot capsule mode only'));
    applySubRowDisabled('ag-ns-row-session-status-pill-lang', statusPillOff, nsT('ns.subDisabled.needStatusPill', null, 'Enable session status pill first'));
    applySubRowDisabled('ag-ns-row-aux-coexist-mode', dockNotAux, nsT('ns.subDisabled.needAuxDock', null, 'Applies when docked to the right sidebar'));
    applySubRowDisabled('ag-ns-row-aux-layout-shortcut', dockNotAux, nsT('ns.subDisabled.needAuxDock', null, 'Applies when docked to the right sidebar'));
    var compactOnlyHint = nsT('ns.subDisabled.compactOnly', null, 'Compact mode only');
    applySubRowDisabled('ag-ns-row-right-pane-native-popover-entry', isFullDisplayMode, compactOnlyHint);
    applySubRowDisabled('ag-ns-row-right-pane-show-recent-turns', isFullDisplayMode, compactOnlyHint);
    applySubRowDisabled('ag-ns-row-compact-auto-open-overview-on-new-session', isFullDisplayMode, compactOnlyHint);
    applySubRowDisabled('ag-ns-row-sidebar-status-reserve-space', sidebarIconOff, nsT('ns.subDisabled.needSidebarIcon', null, 'Enable sidebar status icons first'));
    applySubRowDisabled('ag-ns-row-sidebar-status-filter-bar-enabled', sidebarIconOff, nsT('ns.subDisabled.needSidebarIcon', null, 'Enable sidebar status icons first'));
    applySubRowDisabled('ag-ns-row-sidebar-status-remember-filter', sidebarFilterBarOff, nsT('ns.subDisabled.needSidebarFilter', null, 'Enable sidebar status filter bar first'));
    applySubRowDisabled('ag-ns-row-sidebar-recent-limit', sidebarRecentOff, sidebarRecentDisabledHint);
    applySubRowDisabled('ag-ns-row-sidebar-recent-sort-by', sidebarRecentOff, sidebarRecentDisabledHint);
    applySubRowDisabled('ag-ns-row-sidebar-recent-scope', sidebarRecentOff, sidebarRecentDisabledHint);
    applySubRowDisabled('ag-ns-row-sidebar-recent-sync-filter-limit', sidebarRecentOff, sidebarRecentDisabledHint);
    applySubRowDisabled('ag-ns-row-composerBarAlign', composerOff, nsT('ns.radialBottombar.disabledHint', null, 'Bottom status bar is off'));
    applySubRowDisabled('ag-ns-row-bar-font-scale', composerOff && turnFooterOff, nsT('ns.radialBottombar.disabledHint', null, 'Bottom status bar is off'));
    applySubRowDisabled('ag-ns-row-footer-contrast', turnFooterOff, nsT('ns.subDisabled.needTurnFooter', null, 'Enable per-turn footer stats first'));
    applySubRowDisabled('ag-ns-row-autoQuotaRefreshIntervalMin', autoQuotaOff, nsT('ns.subDisabled.needAutoQuota', null, 'Enable auto quota refresh first'));
    var quotaWeeklyOff = settings.quotaAutoStartWeekly !== true;
    applySubRowDisabled('ag-ns-row-quotaAutoStartFive', quotaWeeklyOff, nsT('ns.qProbe.need'));
    renderQuotaProbe(root, settings, status);
    applySubRowDisabled('ag-ns-row-share-button-show-label', shareBtnOff, nsT('ns.subDisabled.needShareBtn', null, 'Share button is hidden'));

    var autoCompactOn = settings.autoCompactEnabled === true;
    var autoCompactInp = byId(root, 'ag-ns-inp-autoCompactThreshold');
    if (autoCompactInp) {
      autoCompactInp.disabled = !autoCompactOn;
      var autoCompactWrap = autoCompactInp.closest ? autoCompactInp.closest('.ag-ns-unit-input-wrap') : autoCompactInp.parentElement;
      if (autoCompactWrap && autoCompactWrap.classList) {
        autoCompactWrap.classList.toggle('is-sub-disabled', !autoCompactOn);
      }
    }

    for (const trigger of container.querySelectorAll?.('.ag-ns-help-anchor') || []) {
      if (trigger.__agNsHelpPopoverBound) continue;
      const explanation = byId(root, trigger.getAttribute('popovertarget'));
      if (!explanation?.addEventListener) continue;
      trigger.__agNsHelpPopoverBound = true;
      trigger.addEventListener('click', function (event) { event.stopPropagation(); });
      explanation.addEventListener('toggle', function (event) {
        const open = event.newState === 'open';
        trigger.setAttribute('aria-expanded', String(open));
        if (!open) return;
        const { left, top, bottom, width } = trigger.getBoundingClientRect();
        const w = explanation.offsetWidth;
        const h = explanation.offsetHeight;
        const bounds = trigger.closest('dialog')?.getBoundingClientRect();
        const inset = bounds && bounds.width >= w + 20 ? bounds : { left: 0, right: window.innerWidth };
        const x = Math.min(left + (width - w) / 2, inset.right - w - 10);
        const y = bottom + h + 18 > window.innerHeight ? top - h - 6 : bottom + 6;
        explanation.style.left = Math.max(inset.left + 10, x) + 'px';
        explanation.style.top = Math.max(8, Math.min(y, window.innerHeight - h - 8)) + 'px';
      });
    }

    var switches = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-switch]') : [];
    var nsOptMap = container._agNsSwitchOptimistic || null;
    for (var j = 0; j < switches.length; j++) {
      var sw = switches[j];
      var swKey = sw.getAttribute('data-ag-ns-switch');
      var fb = swFbMap[swKey] || null;
      var isOn = Boolean(settings[swKey]);
      if (swKey === 'questionNavCapsuleEnabled' && settings[swKey] === undefined) {
        try {
          var qnWinRead = container.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
          var qnStoreRead = (qnWinRead && qnWinRead.localStorage) || (typeof localStorage !== 'undefined' ? localStorage : null);
          var qnSaved = qnStoreRead && typeof qnStoreRead.getItem === 'function' ? qnStoreRead.getItem('ag_question_nav_capsule_enabled') : null;
          isOn = qnSaved !== 'false';
        } catch {
          isOn = true;
        }
      }
      if (swKey === 'showSettingVersionTags' && settings[swKey] === undefined) {
        isOn = readShowSettingVersionTagsPref(root, settings);
      }
      if (swKey === 'quotaAutoStartFive' && quotaWeeklyOff) isOn = false;
      if (swKey === 'nextPromptEnabled' && doesPredictionTouchGoogleDirectApi(settings) && settings.directBackupAccountQuotaQueryEnabled === false) {
        isOn = false;
      }
      var isBusy = Boolean(fb && fb.busy);
      var derivedDisabled = (swKey === 'radialTopbar' && topbarHidden) || (swKey === 'radialBottombar' && composerOff)
        || (swKey === 'quotaAutoStartFive' && quotaWeeklyOff)
        || (swKey === 'perTurnQuotaStatsEnabled' && autoQuotaOff)
        || (swKey === 'shareButtonShowLabel' && shareBtnOff)
        || (swKey === 'sidebarStatusReserveSpace' && sidebarIconOff)
        || (swKey === 'sidebarStatusFilterBarEnabled' && sidebarIconOff)
        || (swKey === 'sidebarStatusRememberFilter' && sidebarFilterBarOff)
        || (swKey === 'sidebarRecentSyncFilterLimit' && sidebarRecentOff)
        || ((swKey === 'rightPaneNativePopoverEntry' || swKey === 'rightPaneShowRecentTurns' || swKey === 'compactAutoOpenOverviewOnNewSession') && isFullDisplayMode);
      var effSwOn = isOn && !(swKey === 'perTurnQuotaStatsEnabled' && autoQuotaOff);
      if (nsOptMap && swKey && nsOptMap.has(swKey)) {
        var optEntry = nsOptMap.get(swKey);
        var visualFailed = swKey === 'visualExplainEnabled' && status.visualExplain && status.visualExplain.tone === 'error';
        if ((fb && fb.tone === 'error') || visualFailed) {
          nsOptMap.delete(swKey);
        } else if (optEntry && Date.now() < optEntry.untilMs && !derivedDisabled) {
          if (effSwOn === optEntry.value) {
            nsOptMap.delete(swKey);
          } else {
            effSwOn = optEntry.value;
          }
        } else {
          nsOptMap.delete(swKey);
        }
      }
      sw.classList?.toggle?.('is-on', effSwOn);
      sw.setAttribute?.('aria-checked', effSwOn ? 'true' : 'false');
      sw.disabled = Boolean(isBusy || (fb && fb.disabled) || derivedDisabled);
      if (isBusy) sw.setAttribute?.('aria-busy', 'true');
      else sw.removeAttribute?.('aria-busy');

      var swHitRow = sw.closest ? sw.closest('[data-switch-hit-area], .ag-ns-row, .ag-ns-shortcut-row') : null;
      var swRow = sw.closest ? sw.closest('.ag-ns-row, .ag-ns-shortcut-row') : null;
      if (swHitRow) {
        swHitRow.setAttribute?.('data-switch-disabled', sw.disabled ? 'true' : 'false');
      }
      if (swRow) {
        swRow.setAttribute?.('data-switch-disabled', sw.disabled ? 'true' : 'false');
        if (derivedDisabled) swRow.classList?.add?.('is-sub-disabled');
        else if (swKey === 'radialTopbar' || swKey === 'radialBottombar' || swKey === 'perTurnQuotaStatsEnabled') {
          swRow.classList?.remove?.('is-sub-disabled');
        }
      }

      var derivedHint = '';
      if (derivedDisabled) {
        if (swKey === 'radialTopbar') derivedHint = status.radialTopbarDisabledHint || nsT('ns.radialTopbar.disabledHint', null, 'Topbar entry is hidden');
        else if (swKey === 'radialBottombar') derivedHint = status.radialBottombarDisabledHint || nsT('ns.radialBottombar.disabledHint', null, 'Bottom status bar is off');
        else if (swKey === 'quotaAutoStartFive') derivedHint = nsT('ns.qProbe.need');
        else if (swKey === 'perTurnQuotaStatsEnabled') derivedHint = nsT('ns.subDisabled.needAutoQuota', null, 'Enable auto quota refresh first');
        else if (swKey === 'shareButtonShowLabel') derivedHint = nsT('ns.subDisabled.needShareBtn', null, 'Share button is hidden');
        else if (swKey === 'sidebarStatusReserveSpace' || swKey === 'sidebarStatusFilterBarEnabled') derivedHint = nsT('ns.subDisabled.needSidebarIcon', null, 'Enable sidebar status icons first');
        else if (swKey === 'sidebarStatusRememberFilter') derivedHint = nsT('ns.subDisabled.needSidebarFilter', null, 'Enable sidebar status filter bar first');
        else if (swKey === 'sidebarRecentSyncFilterLimit') derivedHint = sidebarRecentDisabledHint;
        else if (swKey === 'rightPaneNativePopoverEntry' || swKey === 'rightPaneShowRecentTurns' || swKey === 'compactAutoOpenOverviewOnNewSession') derivedHint = compactOnlyHint;
      }
      if (sw.disabled) {
        var resolvedHint = derivedHint || (fb && fb.text && !fb.busy ? String(fb.text) : '') || (swRow && swRow.getAttribute ? swRow.getAttribute('title') : '') || '';
        if (resolvedHint) sw.setAttribute?.('data-disabled-hint', resolvedHint);
      } else {
        sw.removeAttribute?.('data-disabled-hint');
      }

      var stEl = container.querySelector ? container.querySelector('[data-ag-ns-sw-status="' + swKey + '"]') : null;
      var baseDescId = sw.getAttribute?.('data-base-describedby') || '';
      if (!baseDescId) {
        var existingDescBy = String(sw.getAttribute?.('aria-describedby') || '').trim();
        if (existingDescBy) {
          baseDescId = existingDescBy.split(/\s+/).filter(function (idTok) { return idTok && (!stEl || idTok !== stEl.id); }).join(' ');
          if (baseDescId) sw.setAttribute?.('data-base-describedby', baseDescId);
        }
      }
      if (stEl) {
        var dynamicTone = fb && fb.tone && fb.tone !== 'idle';
        var showDynamicText = Boolean(fb && fb.text && (fb.busy || dynamicTone));
        var inlineDerivedHint = '';
        if (!showDynamicText && derivedDisabled) {
          if (swKey === 'radialTopbar') inlineDerivedHint = derivedHint;
          else if (swKey === 'quotaAutoStartFive') inlineDerivedHint = derivedHint;
          else if (swKey === 'radialBottombar') inlineDerivedHint = derivedHint;
          else if (swKey === 'rightPaneNativePopoverEntry' || swKey === 'rightPaneShowRecentTurns' || swKey === 'compactAutoOpenOverviewOnNewSession') inlineDerivedHint = compactOnlyHint;
        }
        var finalText = showDynamicText ? String(fb.text) : inlineDerivedHint;
        stEl.textContent = finalText;
        stEl.hidden = !finalText;
        stEl.setAttribute('data-tone', showDynamicText ? (fb.tone || 'busy') : 'idle');
        if (stEl.id) {
          var describedIds = [baseDescId, finalText ? stEl.id : ''].filter(Boolean).join(' ');
          if (describedIds) sw.setAttribute?.('aria-describedby', describedIds);
        }
      }
    }

    var selects = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-select]') : [];
    for (var k = 0; k < selects.length; k++) {
      var sel = selects[k];
      var selKey = sel.getAttribute('data-ag-ns-select');
      if (settings[selKey] !== undefined && sel.value !== String(settings[selKey]) && root.activeElement !== sel) {
        sel.value = String(settings[selKey]);
      }
    }
    syncAllNativeSelectDropdowns(container);

    var proxyInput = byId(root, 'ag-ns-input-proxyUrl');
    if (proxyInput && typeof settings.proxyUrl === 'string' && root.activeElement !== proxyInput) {
      if (proxyInput.value !== settings.proxyUrl) proxyInput.value = settings.proxyUrl;
    }
    var updateProxyWrap = byId(root, 'ag-ns-update-proxy-custom-wrap');
    var updateProxyInput = byId(root, 'ag-ns-input-updateProxyUrl');
    var updateProxyModeOpt = nsSegOptMap && nsSegOptMap.has('updateProxyMode') ? nsSegOptMap.get('updateProxyMode') : null;
    var effectiveUpdateProxyMode = (updateProxyModeOpt && Date.now() < updateProxyModeOpt.untilMs)
      ? String(updateProxyModeOpt.value || 'auto')
      : String(settings.updateProxyMode || 'auto');
    if (updateProxyWrap) {
      var showCustomUpdateProxy = effectiveUpdateProxyMode === 'custom';
      updateProxyWrap.hidden = !showCustomUpdateProxy;
      if (updateProxyWrap.style) updateProxyWrap.style.display = showCustomUpdateProxy ? 'flex' : 'none';
    }
    if (updateProxyInput && typeof settings.updateProxyUrl === 'string' && root.activeElement !== updateProxyInput) {
      if (updateProxyInput.value !== settings.updateProxyUrl) updateProxyInput.value = settings.updateProxyUrl;
    }
    var updateProxyFb = byId(root, 'ag-ns-update-proxy-feedback');
    if (updateProxyFb) {
      if (status.updateProxyFeedbackText) {
        updateProxyFb.hidden = false;
        updateProxyFb.textContent = status.updateProxyFeedbackText;
        updateProxyFb.className = 'ag-ns-note-box ' + (status.updateProxyFeedbackTone === 'error' ? 'is-error' : (status.updateProxyFeedbackTone === 'ok' ? 'is-ok' : ''));
      } else {
        updateProxyFb.hidden = true;
        updateProxyFb.textContent = '';
        updateProxyFb.className = 'ag-ns-note-box';
      }
    }
    var syncProxyUrlButtons = function () {
      var curProxyVal = String((proxyInput ? proxyInput.value : settings.proxyUrl) || '').trim();
      var savedProxyVal = String(status.savedProxyUrl || '').trim();
      var proxyTestBtn = byId(root, 'ag-ns-btn-test-proxy');
      var proxyApplyBtn = byId(root, 'ag-ns-btn-apply-proxy');
      var isEmptyProxy = curProxyVal.length === 0;
      var proxyBusy = Boolean(status.proxyBusy);
      var proxyError = status.proxyFeedbackTone === 'error';
      var proxyAppliedNow = Boolean(!proxyBusy && !isEmptyProxy && status.proxyEnabled && savedProxyVal && curProxyVal === savedProxyVal && !proxyError);
      var emptyHint = nsT('ns.proxyUrl.desc', null, 'Enter a local HTTP or SOCKS5 proxy address');
      var busyHint = nsT('ns.rehydrate.busyHint', null, 'Checking or applying status, please wait');
      var appliedHint = nsT('btn.appliedHint', null, 'Settings are active. Modify any option to apply again.');
      if (proxyTestBtn) {
        var disTest = Boolean(proxyBusy || isEmptyProxy);
        var disTestText = proxyBusy ? busyHint : emptyHint;
        proxyTestBtn.disabled = disTest;
        if (disTest) {
          proxyTestBtn.title = disTestText;
          proxyTestBtn.setAttribute('data-disabled-hint', disTestText);
        } else {
          proxyTestBtn.removeAttribute('title');
          proxyTestBtn.removeAttribute('data-disabled-hint');
        }
      }
      if (proxyApplyBtn) {
        var disApply = Boolean(proxyBusy || isEmptyProxy || proxyAppliedNow);
        proxyApplyBtn.disabled = disApply;
        proxyApplyBtn.classList?.toggle?.('is-applied', proxyAppliedNow);
        proxyApplyBtn.classList?.toggle?.('is-primary', !disApply);
        proxyApplyBtn.setAttribute('data-apply-state', proxyBusy ? 'busy' : (proxyAppliedNow ? 'applied' : (proxyError ? 'error' : (isEmptyProxy ? 'empty' : 'dirty'))));
        proxyApplyBtn.textContent = proxyBusy
          ? nsT('extModels.btn.applying', null, 'Applying…')
          : (proxyAppliedNow
            ? nsT('btn.appliedCheck', null, '✓ Applied')
            : nsT('ns.proxyUrl.apply', null, 'Apply'));
        if (disApply) {
          var disApplyText = proxyBusy ? busyHint : (proxyAppliedNow ? appliedHint : emptyHint);
          proxyApplyBtn.title = disApplyText;
          proxyApplyBtn.setAttribute('data-disabled-hint', disApplyText);
        } else {
          proxyApplyBtn.removeAttribute('title');
          proxyApplyBtn.removeAttribute('data-disabled-hint');
        }
      }
    };
    container._agNsSyncProxyUrlButtons = syncProxyUrlButtons;
    syncProxyUrlButtons();

    var capFontPxRaw = Number(settings.capsuleMetricFontSize);
    var capFontPx = Number.isFinite(capFontPxRaw) ? Math.max(8, Math.min(14, Math.round(capFontPxRaw))) : 10;
    var capFontInpSync = byId(root, 'ag-ns-input-capsuleMetricFontSize');
    if (capFontInpSync && root.activeElement !== capFontInpSync && capFontInpSync.value !== String(capFontPx)) {
      capFontInpSync.value = String(capFontPx);
    }
    var capFontDecSync = byId(root, 'ag-ns-btn-capsule-font-dec');
    var capFontIncSync = byId(root, 'ag-ns-btn-capsule-font-inc');
    var capFontResetSync = byId(root, 'ag-ns-btn-capsule-font-reset');
    var applyDisabledStateSync = function (btn, isDis, disHint, enTitle) {
      if (!btn) return;
      btn.disabled = isDis;
      if (isDis) {
        btn.setAttribute('data-disabled-hint', disHint);
        btn.title = disHint;
      } else {
        btn.removeAttribute('data-disabled-hint');
        btn.title = enTitle;
      }
    };
    applyDisabledStateSync(capFontDecSync, capsuleFontDisabled || capFontPx <= 8, nsT('ns.capsuleFont.minHint', null, 'Minimum font size reached (8px)'), nsT('ns.capsuleFont.decTitle', null, 'Decrease capsule metric font size'));
    applyDisabledStateSync(capFontIncSync, capsuleFontDisabled || capFontPx >= 14, nsT('ns.capsuleFont.maxHint', null, 'Maximum font size reached (14px)'), nsT('ns.capsuleFont.incTitle', null, 'Increase capsule metric font size'));
    applyDisabledStateSync(capFontResetSync, capsuleFontDisabled || capFontPx === 10, nsT('ns.capsuleFont.defaultHint', null, 'Already at default font size (10px)'), nsT('ns.capsuleFont.resetTitle', null, 'Reset to default (10px)'));
    if (capFontInpSync) capFontInpSync.disabled = capsuleFontDisabled;
    var capFontPreviewSync = byId(root, 'ag-ns-capsule-font-preview');
    if (capFontPreviewSync && capFontPreviewSync.style) {
      capFontPreviewSync.style.setProperty('--ag-ns-cap-preview-px', capFontPx + 'px');
    }

    var installPathInput = byId(root, 'ag-ns-input-hostInstallPath');
    if (installPathInput && typeof settings.hostInstallPath === 'string' && root.activeElement !== installPathInput) {
      if (installPathInput.value !== settings.hostInstallPath) installPathInput.value = settings.hostInstallPath;
    }
    var installDetected = byId(root, 'ag-ns-install-path-detected');
    if (installDetected) {
      if (status.hostInstallDetectedText) {
        installDetected.hidden = false;
        installDetected.textContent = status.hostInstallDetectedText;
      } else {
        installDetected.hidden = true;
      }
    }
    var installBadge = byId(root, 'ag-ns-install-path-badge');
    if (installBadge) {
      if (status.hostInstallBadgeText) {
        installBadge.hidden = false;
        installBadge.textContent = status.hostInstallBadgeText;
        installBadge.className = 'ag-ns-pill ' + (status.hostInstallBadgeClass || '');
      } else {
        installBadge.hidden = true;
      }
    }
    var installFb = byId(root, 'ag-ns-install-path-feedback');
    if (installFb) {
      if (status.hostInstallFeedbackText) {
        installFb.hidden = false;
        installFb.textContent = status.hostInstallFeedbackText;
        installFb.className = 'ag-ns-note-box ' + (status.hostInstallFeedbackTone === 'error' ? 'is-error' : (status.hostInstallFeedbackTone === 'ok' ? 'is-ok' : ''));
      } else {
        installFb.hidden = true;
      }
    }
    var clearInstallBtn = byId(root, 'ag-ns-btn-clear-install-path');
    var saveInstallBtn = byId(root, 'ag-ns-btn-save-install-path');
    var syncInstallPathButtons = function () {
      var curInstallDraft = String((installPathInput ? installPathInput.value : settings.hostInstallPath) || '').trim();
      var savedInstallPath = String(status.savedCustomInstallPath || '').trim();
      var hasInstallDraftChange = curInstallDraft !== savedInstallPath && curInstallDraft.length > 0;
      if (clearInstallBtn) {
        var clearDis = Boolean(status.hostInstallBusy || (!status.hasCustomInstallPath && !curInstallDraft));
        clearInstallBtn.disabled = clearDis;
        if (clearDis) {
          var clearHint = status.hostInstallBusy
            ? nsT('ns.installPath.busyHint', null, 'Updating path setting, please wait')
            : nsT('ns.installPath.autoHint', null, 'Already using auto-detected path');
          clearInstallBtn.title = clearHint;
          clearInstallBtn.setAttribute('data-disabled-hint', clearHint);
        } else {
          clearInstallBtn.removeAttribute('title');
          clearInstallBtn.removeAttribute('data-disabled-hint');
        }
      }
      if (saveInstallBtn) {
        var installAppliedNow = Boolean(!status.hostInstallBusy && savedInstallPath && curInstallDraft === savedInstallPath);
        var saveDis = Boolean(status.hostInstallBusy || !hasInstallDraftChange);
        saveInstallBtn.disabled = saveDis;
        saveInstallBtn.classList?.toggle?.('is-applied', installAppliedNow);
        saveInstallBtn.classList?.toggle?.('is-primary', hasInstallDraftChange && !status.hostInstallBusy);
        saveInstallBtn.setAttribute('data-apply-state', status.hostInstallBusy ? 'busy' : (installAppliedNow ? 'applied' : (hasInstallDraftChange ? 'dirty' : 'empty')));
        saveInstallBtn.textContent = status.hostInstallBusy
          ? nsT('extModels.btn.applying', null, 'Applying…')
          : (installAppliedNow
            ? nsT('btn.appliedCheck', null, '✓ Applied')
            : nsT('ns.installPath.save', null, 'Save Path'));
        if (saveDis) {
          var saveHint = status.hostInstallBusy
            ? nsT('ns.installPath.busyHint', null, 'Updating path setting, please wait')
            : (installAppliedNow
              ? nsT('btn.appliedHint', null, 'Settings are active. Modify any option to apply again.')
              : nsT('ns.installPath.autoHint', null, 'Already using auto-detected path'));
          saveInstallBtn.title = saveHint;
          saveInstallBtn.setAttribute('data-disabled-hint', saveHint);
        } else {
          saveInstallBtn.removeAttribute('title');
          saveInstallBtn.removeAttribute('data-disabled-hint');
        }
      }
    };
    container._agNsSyncInstallPathButtons = syncInstallPathButtons;
    syncInstallPathButtons();
    var browseInstallBtn = byId(root, 'ag-ns-btn-browse-install-path');
    if (browseInstallBtn) browseInstallBtn.disabled = Boolean(status.hostInstallBusy);

    var acThInput = byId(root, 'ag-ns-inp-autoCompactThreshold');
    if (acThInput && settings.autoCompactThreshold !== undefined && root.activeElement !== acThInput) {
      var acThStr = String(settings.autoCompactThreshold);
      if (acThInput.value !== acThStr) acThInput.value = acThStr;
    }
    if (acThInput) acThInput.disabled = Boolean(status.autoCompactBusy || !autoCompactOn);

    var colorKeys = ['panelBg', 'ringUsed', 'ringTrack', 'contextText', 'speedText', 'tokenTotal', 'tokenAccent', 'cliIcon'];
    for (var c = 0; c < colorKeys.length; c++) {
      var ck = colorKeys[c];
      if (!colors[ck]) continue;
      var colorInput = container.querySelector ? container.querySelector('[data-ag-ns-color="' + ck + '"]') : null;
      var colorHex = container.querySelector ? container.querySelector('[data-ag-ns-color-hex="' + ck + '"]') : null;
      var colorSwatch = container.querySelector ? container.querySelector('[data-ag-ns-swatch="' + ck + '"]') : null;
      if (colorInput && String(colorInput.value || '').toLowerCase() !== String(colors[ck]).toLowerCase()) {
        colorInput.value = colors[ck];
      }
      if (colorHex) colorHex.textContent = String(colors[ck]).toUpperCase();
      if (colorSwatch) {
        colorSwatch.style.setProperty('--swatch-color', colors[ck]);
        colorSwatch.style.background = colors[ck];
      }
    }

    var cliCustomWrap = byId(root, 'ag-ns-cli-custom-swatch-wrap');
    if (cliCustomWrap) {
      cliCustomWrap.hidden = settings.cliIconColorMode !== 'custom';
    }
    var extraCopy = resolveLocalExtraCopy(settings.panelLanguage);
    var setTextById = function (id, txt) {
      var n = byId(root, id);
      if (!n || txt == null) return;
      var s = String(txt);
      if (n.textContent !== s) n.textContent = s;
    };
    var staticExtraLang = String(settings.panelLanguage || 'zh-CN');
    var needStaticExtraCopy = container._agNsLastStaticExtraLang !== staticExtraLang;
    if (needStaticExtraCopy) {
      container._agNsLastStaticExtraLang = staticExtraLang;
      setTextById('ag-ns-title-cliIconColorMode', extraCopy.cliColorTitle);
      setTextById('ag-ns-desc-cliIconColorMode', extraCopy.cliColorDesc);
      setTextById('ag-ns-btn-cli-color-accent', extraCopy.cliColorAccent);
      setTextById('ag-ns-btn-cli-color-mono', extraCopy.cliColorMono);
      setTextById('ag-ns-btn-cli-color-custom', extraCopy.cliColorCustom);
      var cliSwatchBtn = byId(root, 'ag-ns-swatch-cliIcon');
      if (cliSwatchBtn) cliSwatchBtn.setAttribute('aria-label', extraCopy.cliColorPickAria);
      setTextById('ag-ns-title-auxCoexistMode', extraCopy.auxCoexistTitle);
      setTextById('ag-ns-desc-auxCoexistMode', extraCopy.auxCoexistDesc);
      setTextById('ag-ns-btn-aux-coexist-tab', extraCopy.auxCoexistTab);
      setTextById('ag-ns-btn-aux-coexist-split', extraCopy.auxCoexistSplit);
      setTextById('ag-ns-title-auxLayoutShortcut', extraCopy.auxLayoutShortcutTitle);
      setTextById('ag-ns-desc-auxLayoutShortcut', extraCopy.auxLayoutShortcutDesc);
      setTextById('ag-ns-btn-reset-auxLayoutShortcut', extraCopy.auxLayoutShortcutReset);
      setTextById('ag-ns-title-mainCapsuleEnabled', extraCopy.mainCapsuleTitle);
      setTextById('ag-ns-desc-mainCapsuleEnabled', extraCopy.mainCapsuleDesc);
      setTextById('ag-ns-title-topbarUsageStyle', extraCopy.topbarUsageStyleTitle);
      setTextById('ag-ns-desc-topbarUsageStyle', extraCopy.topbarUsageStyleDesc);
      setTextById('ag-ns-btn-topbar-usage-capsule', extraCopy.topbarUsageStyleCapsule);
      setTextById('ag-ns-btn-topbar-usage-classic', extraCopy.topbarUsageStyleClassic);
      setTextById('ag-ns-btn-topbar-usage-off', extraCopy.topbarUsageStyleOff);
      setTextById('ag-ns-title-showTopbarThemeSwitch', extraCopy.showTopbarThemeSwitchTitle);
      setTextById('ag-ns-desc-showTopbarThemeSwitch', extraCopy.showTopbarThemeSwitchDesc);
      var versionTagCopy = resolveSettingVersionTagCopy(data.lang || settings.panelLanguage || 'zh-CN');
      setTextById('ag-ns-title-showSettingVersionTags', versionTagCopy.title);
      setTextById('ag-ns-desc-showSettingVersionTags', versionTagCopy.desc);
      setTextById('ag-ns-title-sessionFourViewsEnabled', extraCopy.sessionFourViewsTitle);
      setTextById('ag-ns-desc-sessionFourViewsEnabled', extraCopy.sessionFourViewsDesc);
      setTextById('ag-ns-title-profileHomeEnabled', extraCopy.profileHomeTitle);
      setTextById('ag-ns-desc-profileHomeEnabled', extraCopy.profileHomeDesc);
      setTextById('ag-ns-title-sessionStatusPillEnabled', extraCopy.statusPillTitle);
      setTextById('ag-ns-desc-sessionStatusPillEnabled', extraCopy.statusPillDesc);
      setTextById('ag-ns-title-sessionStatusPillLang', extraCopy.statusPillLangTitle);
      setTextById('ag-ns-desc-sessionStatusPillLang', extraCopy.statusPillLangDesc);
      setTextById('ag-ns-btn-status-pill-lang-auto', extraCopy.statusPillLangAuto);
      setTextById('ag-ns-btn-status-pill-lang-zh', extraCopy.statusPillLangZh);
      setTextById('ag-ns-btn-status-pill-lang-en', extraCopy.statusPillLangEn);
      setTextById('ag-ns-title-displayMode', extraCopy.displayModeTitle);
      setTextById('ag-ns-desc-displayMode', extraCopy.displayModeDesc);
      setTextById('ag-ns-btn-display-mode-full', extraCopy.displayModeFull);
      setTextById('ag-ns-btn-display-mode-compact', extraCopy.displayModeCompact);
      setTextById('ag-ns-btn-open-dual-mode-showcase', extraCopy.displayModeCompareBtn);
      setTextById('ag-ns-title-modePresets', extraCopy.modePresetsTitle);
      setTextById('ag-ns-desc-modePresets', extraCopy.modePresetsDesc);
      setTextById('ag-ns-preset-tab-compact', extraCopy.modePresetsTabCompact);
      setTextById('ag-ns-preset-tab-full', extraCopy.modePresetsTabFull);
      setTextById('ag-ns-btn-mode-presets-reset', extraCopy.modePresetsReset);
      setTextById('ag-ns-btn-capsule-font-reset', extraCopy.modePresetsReset);
      setTextById('ag-ns-preset-name-sessionStatusPill', extraCopy.modePresetsItemStatusPill);
      setTextById('ag-ns-preset-desc-sessionStatusPill', extraCopy.modePresetsItemStatusPillDesc);
      setTextById('ag-ns-preset-name-composerStatusBar', extraCopy.modePresetsItemComposerBar);
      setTextById('ag-ns-preset-desc-composerStatusBar', extraCopy.modePresetsItemComposerBarDesc);
      setTextById('ag-ns-preset-name-topbarUsage', extraCopy.modePresetsItemTopbarUsage);
      setTextById('ag-ns-preset-desc-topbarUsage', extraCopy.modePresetsItemTopbarUsageDesc);
      setTextById('ag-ns-preset-name-radialOrb', extraCopy.modePresetsItemRadialOrb);
      setTextById('ag-ns-preset-desc-radialOrb', extraCopy.modePresetsItemRadialOrbDesc);
      setTextById('ag-ns-preset-name-sessionFourViews', extraCopy.modePresetsItemFourViews);
      setTextById('ag-ns-preset-desc-sessionFourViews', extraCopy.modePresetsItemFourViewsDesc);
      setTextById('ag-ns-preset-name-profileHome', extraCopy.modePresetsItemProfileHome);
      setTextById('ag-ns-preset-desc-profileHome', extraCopy.modePresetsItemProfileHomeDesc);
    }

    var presetEditorEl = byId(root, 'ag-ns-row-mode-presets');
    if (presetEditorEl && settings.displayModePresets && typeof settings.displayModePresets === 'object') {
      presetEditorEl._lastPresetsObj = settings.displayModePresets;
      if (presetEditorEl.getAttribute('data-user-picked-tab') !== 'true') {
        var initEditMode = settings.displayMode === 'compact' ? 'compact' : 'full';
        presetEditorEl.setAttribute('data-editing-mode', initEditMode);
      }
      var curEditMode = presetEditorEl.getAttribute('data-editing-mode') === 'full' ? 'full' : 'compact';
      var tabBtns = presetEditorEl.querySelectorAll ? presetEditorEl.querySelectorAll('[data-preset-mode]') : [];
      for (var pti = 0; pti < tabBtns.length; pti++) {
        var tAct = tabBtns[pti].getAttribute('data-preset-mode') === curEditMode;
        tabBtns[pti].classList?.toggle?.('is-active', tAct);
        tabBtns[pti].setAttribute?.('aria-selected', tAct ? 'true' : 'false');
      }
      var activeMap = settings.displayModePresets[curEditMode] || {};
      var pSws = presetEditorEl.querySelectorAll ? presetEditorEl.querySelectorAll('[data-ag-ns-preset-sw]') : [];
      for (var psi = 0; psi < pSws.length; psi++) {
        var pKey = pSws[psi].getAttribute('data-ag-ns-preset-sw');
        var pOn = Boolean(activeMap[pKey]);
        pSws[psi].classList?.toggle?.('is-on', pOn);
        pSws[psi].setAttribute?.('aria-checked', pOn ? 'true' : 'false');
      }
      var topbarItemSync = presetEditorEl.querySelector ? presetEditorEl.querySelector('[data-preset-feature="topbarUsage"]') : null;
      if (topbarItemSync) topbarItemSync.hidden = (curEditMode === 'compact');
      var presetTabWrapSync = presetEditorEl.querySelector ? presetEditorEl.querySelector('[data-ag-ns-preset-tabs="true"]') : null;
      if (presetTabWrapSync) syncSegSlider(presetTabWrapSync);
    }
    setTextById('ag-ns-title-rightPaneNativePopoverEntry', extraCopy.rightPaneNativePopoverTitle);
    setTextById('ag-ns-desc-rightPaneNativePopoverEntry', extraCopy.rightPaneNativePopoverDesc);
    setTextById('ag-ns-title-rightPaneShowRecentTurns', extraCopy.rightPaneRecentTurnsTitle);
    setTextById('ag-ns-desc-rightPaneShowRecentTurns', extraCopy.rightPaneRecentTurnsDesc);
    setTextById('ag-ns-title-compactAutoOpenOverviewOnNewSession', extraCopy.compactAutoOpenOverviewTitle);
    setTextById('ag-ns-desc-compactAutoOpenOverviewOnNewSession', extraCopy.compactAutoOpenOverviewDesc);
    setTextById('ag-ns-title-sidebarStatusIconEnabled', extraCopy.sidebarStatusIconTitle);
    setTextById('ag-ns-desc-sidebarStatusIconEnabled', extraCopy.sidebarStatusIconDesc);
    setTextById('ag-ns-title-sidebarStatusReserveSpace', extraCopy.sidebarStatusReserveSpaceTitle);
    setTextById('ag-ns-desc-sidebarStatusReserveSpace', extraCopy.sidebarStatusReserveSpaceDesc);
    setTextById('ag-ns-title-sidebarStatusFilterBarEnabled', extraCopy.sidebarStatusFilterBarTitle);
    setTextById('ag-ns-desc-sidebarStatusFilterBarEnabled', extraCopy.sidebarStatusFilterBarDesc);
    setTextById('ag-ns-title-sidebarStatusRememberFilter', extraCopy.sidebarStatusRememberFilterTitle);
    setTextById('ag-ns-desc-sidebarStatusRememberFilter', extraCopy.sidebarStatusRememberFilterDesc);
    setTextById('ag-ns-title-sidebarRecentEnabled', extraCopy.sidebarRecentEnabledTitle);
    setTextById('ag-ns-desc-sidebarRecentEnabled', extraCopy.sidebarRecentEnabledDesc);
    setTextById('ag-ns-title-sidebarRecentLimit', extraCopy.sidebarRecentLimitTitle);
    setTextById('ag-ns-desc-sidebarRecentLimit', extraCopy.sidebarRecentLimitDesc);
    setTextById('ag-ns-unit-sidebarRecentLimit', extraCopy.sidebarRecentLimitUnit);
    setTextById('ag-ns-title-sidebarRecentSortBy', extraCopy.sidebarRecentSortByTitle);
    setTextById('ag-ns-desc-sidebarRecentSortBy', extraCopy.sidebarRecentSortByDesc);
    setTextById('ag-ns-btn-recent-sort-last-active', extraCopy.sidebarRecentSortLastActive);
    setTextById('ag-ns-btn-recent-sort-created-at', extraCopy.sidebarRecentSortCreatedAt);
    setTextById('ag-ns-btn-recent-sort-status-priority', extraCopy.sidebarRecentSortStatusPriority);
    setTextById('ag-ns-title-sidebarRecentScope', extraCopy.sidebarRecentScopeTitle);
    setTextById('ag-ns-desc-sidebarRecentScope', extraCopy.sidebarRecentScopeDesc);
    setTextById('ag-ns-btn-recent-scope-all', extraCopy.sidebarRecentScopeAll);
    setTextById('ag-ns-btn-recent-scope-current', extraCopy.sidebarRecentScopeCurrentProject);
    setTextById('ag-ns-title-sidebarRecentSyncFilterLimit', extraCopy.sidebarRecentSyncFilterTitle);
    setTextById('ag-ns-desc-sidebarRecentSyncFilterLimit', extraCopy.sidebarRecentSyncFilterDesc);
    var sbRecEnabledNow = settings.sidebarRecentEnabled === true;
    var sbRecRawStr = settings.sidebarRecentLimit === undefined || settings.sidebarRecentLimit === null
      ? ''
      : String(settings.sidebarRecentLimit).trim();
    var sbRecParsed = sbRecRawStr === '' ? NaN : Number(sbRecRawStr);
    var sbRecLimitNow = Number.isFinite(sbRecParsed)
      ? Math.max(1, Math.min(30, Math.round(sbRecParsed)))
      : 5;
    var sbRecLimitInp = byId(root, 'ag-ns-input-sidebarRecentLimit');
    if (sbRecLimitInp) {
      if (root.activeElement !== sbRecLimitInp && sbRecLimitInp.value !== String(sbRecLimitNow)) {
        sbRecLimitInp.value = String(sbRecLimitNow);
      }
      sbRecLimitInp.disabled = !sbRecEnabledNow;
    }
    var sbRecDecBtn = byId(root, 'ag-ns-btn-sidebar-recent-dec');
    var sbRecIncBtn = byId(root, 'ag-ns-btn-sidebar-recent-inc');
    if (sbRecDecBtn) sbRecDecBtn.disabled = !sbRecEnabledNow || sbRecLimitNow <= 1;
    if (sbRecIncBtn) sbRecIncBtn.disabled = !sbRecEnabledNow || sbRecLimitNow >= 30;
    setTextById('ag-ns-title-fileLinkContextMenuEnabled', extraCopy.fileLinkContextMenuTitle);
    setTextById('ag-ns-desc-fileLinkContextMenuEnabled', extraCopy.fileLinkContextMenuDesc);
    var rescueButton = byId(root, 'ag-ns-btn-panel-rescue');
    var rescueStatus = byId(root, 'ag-ns-panel-rescue-status');
    setTextById('ag-ns-panel-rescue-title', extraCopy.panelRescueTitle);
    setTextById('ag-ns-panel-rescue-desc', extraCopy.panelRescueDesc);
    setTextById('ag-ns-btn-panel-rescue', extraCopy.panelRescueBtn);
    setTextById('ag-ns-panel-rescue-question', extraCopy.panelRescueQuestion);
    setTextById('ag-ns-panel-rescue-risk', extraCopy.panelRescueRisk);
    setTextById('ag-ns-panel-rescue-cancel', extraCopy.panelRescueCancel);
    setTextById('ag-ns-panel-rescue-apply', extraCopy.panelRescueApply);
    if (rescueButton && rescueStatus) {
      var rescueKind = settings.panelRescueState || '';
      rescueButton.disabled = rescueKind === 'busy' || !byId(root, 'ag-ns-panel-rescue-dialog')?.showModal;
      rescueButton.setAttribute('aria-busy', String(rescueKind === 'busy'));
      rescueStatus.hidden = !rescueKind;
      rescueStatus.setAttribute('data-state', rescueKind);
      rescueStatus.classList?.toggle?.('is-error', ['failed', 'unsupported', 'liveOnly'].includes(rescueKind));
      rescueStatus.classList?.toggle?.('is-ok', rescueKind === 'done');
      setTextById('ag-ns-panel-rescue-status', {
        done: extraCopy.panelRescueDone, restart: extraCopy.panelRescueRestart, liveOnly: extraCopy.panelRescuePartial,
        busy: extraCopy.panelRescueBusy, unsupported: extraCopy.panelRescueError, failed: extraCopy.panelRescueError
      }[rescueKind] || '');
    }
    setTextById('ag-ns-title-localHtmlGuardEnabled', extraCopy.localHtmlGuardTitle);
    setTextById('ag-ns-desc-localHtmlGuardEnabled', extraCopy.localHtmlGuardDesc);
    setTextById('ag-ns-title-workspaceFileTreeContextMenuEnabled', extraCopy.wsTreeCtxTitle);
    setTextById('ag-ns-desc-workspaceFileTreeContextMenuEnabled', extraCopy.wsTreeCtxDesc);
    setTextById('ag-ns-title-auxFileTabsEnabled', extraCopy.auxFileTabsTitle);
    setTextById('ag-ns-desc-auxFileTabsEnabled', extraCopy.auxFileTabsDesc);
    setTextById('ag-ns-title-workspaceFileTreeSingleClickNewTab', extraCopy.wsTreeSingleClickTabTitle);
    setTextById('ag-ns-desc-workspaceFileTreeSingleClickNewTab', extraCopy.wsTreeSingleClickTabDesc);
    setTextById('ag-ns-title-panelRescueButtonPosition', extraCopy.panelRescuePosTitle);
    setTextById('ag-ns-desc-panelRescueButtonPosition', extraCopy.panelRescuePosDesc);
    setTextById('ag-ns-btn-rescue-pos-off', extraCopy.panelRescuePosOff);
    setTextById('ag-ns-btn-rescue-pos-sidebar-nav', extraCopy.panelRescuePosSidebarNav);
    setTextById('ag-ns-btn-rescue-pos-sidebar-bar', extraCopy.panelRescuePosSidebarBar);
    setTextById('ag-ns-title-composerDraftPersistenceEnabled', extraCopy.composerDraftPersistenceTitle);
    var policy = settings.composerDraftPolicy || {};
    var draftPolicyField = function (name) { return byId(root, 'ag-ns-draft-' + name); };
    var draftOptions = draftPolicyField('options');
    var draftMove = byId(root, 'ag-ns-btn-move-composer-drafts');
    var draftOpen = byId(root, 'ag-ns-btn-open-composer-drafts');
    var draftReset = byId(root, 'ag-ns-btn-reset-composer-drafts');
    var draftPathEl = byId(root, 'ag-ns-draft-folder-path');
    var draftClear = byId(root, 'ag-ns-btn-clear-composer-drafts');
    var draftNote = byId(root, 'ag-ns-draft-folder-status');
    var draftState = status.draftFolderState || {};
    var draftMeta = settings.composerDraftMeta && typeof settings.composerDraftMeta === 'object' ? settings.composerDraftMeta : null;
    var draftCountNum = Number.isFinite(Number(draftMeta?.draftCount)) ? Number(draftMeta.draftCount) : 0;
    var draftMoving = draftState.kind === 'moving';
    var savingDrafts = status.draftPolicyState === 'busy';
    var draftActive = settings.composerDraftPersistenceEnabled === true;
    setTextById('ag-ns-desc-composerDraftPersistenceEnabled', draftActive
      ? (policy.includeAttachments ? extraCopy.draftFilesOn : extraCopy.draftTextOn)
      : extraCopy.composerDraftPersistenceDesc);
    if (draftOptions?.showModal) {
      Object.assign(draftOptions.dataset, {
        period: policy.autoSaveSeconds || 15, days: policy.maxAgeDays || 7, count: policy.maxEntries || 40,
        mib: policy.maxMiB || 256, files: policy.includeAttachments === true
      });
      const labels = {
        'manage-label': 'draftOptions', heading: 'draftOptions', info: 'draftWhat',
        'label-interval': 'draftInterval', 'label-days': 'draftDays', 'label-count': 'draftCount',
        'label-mib': 'draftCapacity', 'prune-hint': 'draftPruneHelp', warning: 'draftPruneHelp',
        'file-label': 'draftAttachments', 'file-hint': 'draftFilesHelp', save: 'draftApply',
        'reset-label': 'draftRecommended', 'location-hint': 'composerDraftHint',
        'clear-label': 'composerDraftClearBtn', 'erase-yes': 'composerDraftClearBtn', 'erase-text': 'draftClearConfirm'
      };
      for (const name of Object.keys(labels)) setTextById('ag-ns-draft-' + name, extraCopy[labels[name]]);
      for (const key of ['days', 'count', 'mib']) {
        const description = extraCopy[labels['label-' + key]];
        const input = draftPolicyField(key);
        input.title = description + ' (' + input.min + '–' + input.max + ')';
        for (const suffix of ['less', 'more']) {
          const step = draftPolicyField(key + '-' + suffix);
          step.setAttribute('aria-label', description + ' ' + step.textContent + Math.abs(Number(step.dataset.agDraftStep)));
          step.disabled = savingDrafts || (suffix === 'less' ? input.valueAsNumber <= Number(input.min) : input.valueAsNumber >= Number(input.max));
        }
      }
      const times = draftPolicyField('interval');
      if (times.dataset.lang !== (settings.panelLanguage || 'en')) {
        times.dataset.lang = settings.panelLanguage || 'en';
        for (const radio of times.querySelectorAll('input')) {
          const seconds = Number(radio.value);
          const unit = seconds < 60 ? 'second' : 'minute';
          const amount = seconds < 60 ? seconds : seconds / 60;
          try {
            radio.nextElementSibling.textContent =
              new Intl.NumberFormat(times.dataset.lang, { style: 'unit', unit, unitDisplay: 'narrow' }).format(amount);
          } catch { radio.nextElementSibling.textContent = seconds + ' s'; }
        }
      }
      for (const control of draftOptions.querySelectorAll('input, #ag-ns-draft-recommended')) control.disabled = savingDrafts;
      draftPolicyField('files').disabled = savingDrafts || !status.draftPickerAvailable;
      draftPolicyField('save').disabled = savingDrafts || draftMoving;
      draftPolicyField('manage').disabled = savingDrafts;
      const feedback = draftPolicyField('feedback');
      if (draftOptions.dataset.pending === '1' && status.draftPolicyState) {
        feedback.dataset.state = status.draftPolicyState;
        feedback.classList.toggle('is-error', status.draftPolicyState === 'failed');
        setTextById('ag-ns-draft-feedback', savingDrafts ? '…' : status.draftPolicyState === 'saved' ? extraCopy.draftSaved : extraCopy.draftFailed);
        if (!savingDrafts) {
          draftOptions.dataset.pending = '0';
          if (status.draftPolicyState === 'saved' && draftOptions.open) draftOptions.close();
        }
      }
    }
    if (draftMove) {
      draftMove.disabled = draftMoving || savingDrafts || !status.draftPickerAvailable;
      draftMove.setAttribute('aria-busy', String(draftMoving));
      setTextById('ag-ns-btn-move-composer-drafts', draftCountNum > 0
        ? (extraCopy.composerDraftMoveFolderBtn || extraCopy.composerDraftFolderBtn)
        : (extraCopy.composerDraftSetFolderBtn || extraCopy.composerDraftFolderBtn));
    }
    if (draftOpen) {
      draftOpen.disabled = draftMoving || savingDrafts || !status.draftPickerAvailable;
      setTextById('ag-ns-btn-open-composer-drafts', extraCopy.composerDraftOpenBtn || 'Open folder');
    }
    if (draftReset) {
      var isCustomDraftLoc = Boolean(draftMeta?.isCustom) || Boolean(draftMeta?.unavailable) || Boolean(draftMeta?.missingDir)
        || (settings.composerDraftFolder && settings.composerDraftFolder !== 'default');
      draftReset.hidden = !isCustomDraftLoc;
      draftReset.disabled = draftMoving || savingDrafts || !status.draftPickerAvailable || !isCustomDraftLoc;
      setTextById('ag-ns-btn-reset-composer-drafts', extraCopy.composerDraftResetBtn || 'Reset to default');
    }
    if (draftPathEl) {
      var displayDir = String(draftMeta?.currentDir || '').trim();
      draftPathEl.textContent = displayDir ? ((extraCopy.composerDraftPathLabel || 'Current folder') + ': ' + displayDir) : '';
    }
    if (draftClear) draftClear.disabled = draftMoving || savingDrafts;
    if (draftNote) {
      var draftFolder = settings.composerDraftFolder || 'default';
      var draftLabel = draftFolder === 'default' ? extraCopy.composerDraftDefault
        : (/^[A-Z]:$/.test(draftFolder) ? draftFolder + ' … ' : '') + extraCopy.composerDraftCustom;
      var isMissingCustomDir = Boolean(draftMeta?.missingDir) || (draftFolder === 'unavailable' && Boolean(draftMeta?.isCustom));
      var draftKind = draftState.kind || (draftFolder === 'pending' ? 'pending' : isMissingCustomDir ? 'missing' : draftFolder === 'unavailable' ? 'failed' : 'idle');
      var draftErrText = {
        permission_denied: extraCopy.composerDraftErrPermission,
        file_locked: extraCopy.composerDraftErrLocked,
        disk_full: extraCopy.composerDraftErrDiskFull,
        path_not_found: extraCopy.composerDraftErrNotFound,
        path_too_long: extraCopy.composerDraftErrPathTooLong,
        invalid_folder: extraCopy.composerDraftErrInvalid,
        symlink_unsafe: extraCopy.composerDraftErrSymlink,
        upload_busy: extraCopy.composerDraftErrUploadBusy,
        open_failed: extraCopy.composerDraftOpenFailed
      }[draftState.errorCode || ''];
      var draftText = (draftKind === 'failed' && draftErrText) ? draftErrText : ({
        moving: extraCopy.composerDraftMoving, cancelled: extraCopy.composerDraftCancel,
        moved: extraCopy.composerDraftMoved.replace('{n}', String(draftState.count || 0)),
        same: extraCopy.composerDraftSame, failed: extraCopy.composerDraftFailed,
        missing: extraCopy.composerDraftMissingDir || extraCopy.composerDraftErrNotFound,
        occupied: extraCopy.composerDraftOccupied, pending: extraCopy.composerDraftPending,
        unavailable: extraCopy.composerDraftUnavailable
      }[draftKind] || (status.draftPickerAvailable ? '' : extraCopy.composerDraftUnavailable));
      draftNote.setAttribute('data-state', draftKind);
      draftNote.classList?.toggle?.('is-error', ['pending', 'failed', 'occupied', 'missing'].includes(draftKind));
      draftNote.classList?.toggle?.('is-ok', draftKind === 'moved');
      setTextById('ag-ns-draft-folder-label', draftLabel);
      setTextById('ag-ns-draft-folder-status', draftText);
    }
    setTextById('ag-ns-title-sidebarContextMenuMode', extraCopy.sidebarContextMenuModeTitle);
    var compatSupported = status.sidebarContextMenuCompatSupported !== false;
    setTextById(
      'ag-ns-desc-sidebarContextMenuMode',
      compatSupported ? extraCopy.sidebarContextMenuModeDesc : extraCopy.sidebarContextMenuCompatUnsupportedDesc
    );
    setTextById('ag-ns-btn-sidebar-ctx-enhanced', extraCopy.sidebarContextMenuModeEnhanced);
    setTextById('ag-ns-btn-sidebar-ctx-compat', extraCopy.sidebarContextMenuModeCompat);
    setTextById('ag-ns-btn-sidebar-ctx-native', extraCopy.sidebarContextMenuModeNative);
    var compatModeBtn = byId(root, 'ag-ns-btn-sidebar-ctx-compat');
    if (compatModeBtn) {
      compatModeBtn.disabled = !compatSupported;
      compatModeBtn.setAttribute?.('aria-disabled', compatSupported ? 'false' : 'true');
      if (!compatSupported) {
        compatModeBtn.setAttribute?.('data-disabled-hint', extraCopy.sidebarContextMenuCompatUnsupportedHint);
        compatModeBtn.setAttribute?.('title', extraCopy.sidebarContextMenuCompatUnsupportedHint);
      } else {
        compatModeBtn.removeAttribute?.('data-disabled-hint');
        compatModeBtn.removeAttribute?.('title');
      }
    }
    setTextById('ag-ns-title-exportSession', extraCopy.exportSessionTitle);
    setTextById('ag-ns-desc-exportSession', extraCopy.exportSessionDesc);
    setTextById('ag-ns-btn-export-session', extraCopy.exportSessionBtn);
    setTextById('ag-ns-title-shareButtonPosition', extraCopy.shareButtonPositionTitle);
    setTextById('ag-ns-desc-shareButtonPosition', extraCopy.shareButtonPositionDesc);
    setTextById('ag-ns-btn-share-pos-off', extraCopy.shareButtonPosOff);
    setTextById('ag-ns-btn-share-pos-top-right', extraCopy.shareButtonPosTopRight);
    setTextById('ag-ns-btn-share-pos-top-left', extraCopy.shareButtonPosTopLeft);
    setTextById('ag-ns-btn-share-pos-bottom-right', extraCopy.shareButtonPosBottomRight);
    setTextById('ag-ns-btn-share-pos-bottom-left', extraCopy.shareButtonPosBottomLeft);
    setTextById('ag-ns-title-shareButtonShowLabel', extraCopy.shareButtonShowLabelTitle);
    setTextById('ag-ns-desc-shareButtonShowLabel', extraCopy.shareButtonShowLabelDesc);
    setTextById('ag-ns-title-turnBranchEnabled', extraCopy.turnBranchTitle);
    setTextById('ag-ns-desc-turnBranchEnabled', extraCopy.turnBranchDesc);
    setTextById('ag-ns-title-sidebarQuickPinEnabled', extraCopy.sidebarQuickPinTitle);
    setTextById('ag-ns-desc-sidebarQuickPinEnabled', extraCopy.sidebarQuickPinDesc);
    setTextById('ag-ns-title-sidebarAccountWidgetEnabled', extraCopy.sidebarAccountWidgetTitle);
    setTextById('ag-ns-desc-sidebarAccountWidgetEnabled', extraCopy.sidebarAccountWidgetDesc);
    setTextById('ag-ns-title-classicTopbarShowQuota', extraCopy.classicTopbarShowQuotaTitle);
    setTextById('ag-ns-desc-classicTopbarShowQuota', extraCopy.classicTopbarShowQuotaDesc);
    setTextById('ag-ns-title-classicTopbarShowContext', extraCopy.classicTopbarShowContextTitle);
    setTextById('ag-ns-desc-classicTopbarShowContext', extraCopy.classicTopbarShowContextDesc);
    setTextById('ag-ns-title-classicTopbarShowSpeed', extraCopy.classicTopbarShowSpeedTitle);
    setTextById('ag-ns-desc-classicTopbarShowSpeed', extraCopy.classicTopbarShowSpeedDesc);
    setTextById('ag-ns-title-classicTopbarShowTokens', extraCopy.classicTopbarShowTokensTitle);
    setTextById('ag-ns-desc-classicTopbarShowTokens', extraCopy.classicTopbarShowTokensDesc);
    setTextById('ag-ns-title-classicTopbarShowCli', extraCopy.classicTopbarShowCliTitle);
    setTextById('ag-ns-desc-classicTopbarShowCli', extraCopy.classicTopbarShowCliDesc);
    setTextById('ag-ns-title-topbarOverviewModeToggleEnabled', extraCopy.topbarOverviewModeToggleTitle);
    setTextById('ag-ns-desc-topbarOverviewModeToggleEnabled', extraCopy.topbarOverviewModeToggleDesc);
    setTextById('ag-ns-title-topbarStorageBadgeEnabled', extraCopy.topbarStorageBadgeTitle);
    setTextById('ag-ns-desc-topbarStorageBadgeEnabled', extraCopy.topbarStorageBadgeDesc);
    setTextById('ag-ns-title-sidebarCommunityEntryEnabled', extraCopy.sidebarCommunityEntryTitle);
    setTextById('ag-ns-desc-sidebarCommunityEntryEnabled', extraCopy.sidebarCommunityEntryDesc);
    setTextById('ag-ns-title-sidebarBatchManageEnabled', extraCopy.sidebarBatchManageTitle);
    setTextById('ag-ns-desc-sidebarBatchManageEnabled', extraCopy.sidebarBatchManageDesc);
    setTextById('ag-ns-title-sidebarStorageBadgeEnabled', extraCopy.sidebarStorageBadgeTitle);
    setTextById('ag-ns-desc-sidebarStorageBadgeEnabled', extraCopy.sidebarStorageBadgeDesc);
    setTextById('ag-ns-title-questionNavCapsuleEnabled', extraCopy.questionNavCapsuleTitle);
    setTextById('ag-ns-desc-questionNavCapsuleEnabled', extraCopy.questionNavCapsuleDesc);
    var shortcutInpEl = byId(root, 'ag-ns-input-auxLayoutShortcut');
    var shortcutResetEl = byId(root, 'ag-ns-btn-reset-auxLayoutShortcut');
    if (shortcutInpEl) {
      shortcutInpEl.setAttribute('aria-label', extraCopy.auxLayoutShortcutAria);
      if (typeof settings.auxLayoutShortcut === 'string' && settings.auxLayoutShortcut && root.activeElement !== shortcutInpEl) {
        if (shortcutInpEl.value !== settings.auxLayoutShortcut) shortcutInpEl.value = settings.auxLayoutShortcut;
      }
      if (shortcutResetEl) {
        var curShortcutVal = String(shortcutInpEl.value || settings.auxLayoutShortcut || 'Ctrl+Alt+L').trim() || 'Ctrl+Alt+L';
        shortcutResetEl.disabled = (curShortcutVal === 'Ctrl+Alt+L');
        shortcutResetEl.title = shortcutResetEl.disabled ? `${extraCopy.auxLayoutShortcutTitle} (Ctrl+Alt+L)` : '';
      }
    }
    var ccEnabledNow = settings.codeCollapseEnabled === true;
    var ccRawStr = settings.codeCollapseThresholdLines === undefined || settings.codeCollapseThresholdLines === null
      ? ''
      : String(settings.codeCollapseThresholdLines).trim();
    var ccParsed = ccRawStr === '' ? NaN : Number(ccRawStr);
    var ccThresholdNow = Number.isFinite(ccParsed)
      ? Math.max(3, Math.min(200, Math.round(ccParsed)))
      : 12;
    var ccThresholdInp = byId(root, 'ag-ns-input-codeCollapseThreshold');
    if (ccThresholdInp) {
      if (root.activeElement !== ccThresholdInp && ccThresholdInp.value !== String(ccThresholdNow)) {
        ccThresholdInp.value = String(ccThresholdNow);
      }
      ccThresholdInp.disabled = !ccEnabledNow;
    }
    var ccDecBtn = byId(root, 'ag-ns-btn-code-collapse-dec');
    var ccIncBtn = byId(root, 'ag-ns-btn-code-collapse-inc');
    if (ccDecBtn) ccDecBtn.disabled = !ccEnabledNow || ccThresholdNow <= 3;
    if (ccIncBtn) ccIncBtn.disabled = !ccEnabledNow || ccThresholdNow >= 200;
    var ccThresholdRow = byId(root, 'ag-ns-row-code-collapse-threshold');
    if (ccThresholdRow) {
      ccThresholdRow.classList?.toggle?.('is-sub-disabled', !ccEnabledNow);
      ccThresholdRow.setAttribute?.('aria-disabled', ccEnabledNow ? 'false' : 'true');
      if (ccThresholdRow.style) ccThresholdRow.style.opacity = '';
    }

    var themeDesc = byId(root, 'ag-ns-theme-desc');
    if (themeDesc && status.themeSyncDescText) {
      themeDesc.textContent = status.themeSyncDescText;
      themeDesc.classList?.toggle?.('is-error', status.themeSyncError === true);
    }

    var i18nBadge = byId(root, 'ag-ns-i18n-badge');
    if (i18nBadge && status.clientLangBadgeText) {
      i18nBadge.textContent = status.clientLangBadgeText;
      i18nBadge.className = 'ag-ns-pill ' + (status.clientLangBadgeClass || '');
    }
    var i18nDesc = byId(root, 'ag-ns-i18n-desc');
    if (i18nDesc && status.clientLangDescText) i18nDesc.textContent = status.clientLangDescText;
    var applyClientLangBtn = byId(root, 'ag-ns-btn-apply-client-lang');
    if (applyClientLangBtn) {
      var langAlreadyEffective = Boolean(status.clientLangAlreadyEffective) && !Boolean(status.clientLangPendingRestart);
      applyClientLangBtn.disabled = Boolean(status.clientLangBusy || langAlreadyEffective);
      applyClientLangBtn.classList?.toggle?.('is-applied', langAlreadyEffective && !status.clientLangBusy);
      applyClientLangBtn.classList?.toggle?.('is-primary', !langAlreadyEffective && !status.clientLangBusy);
      applyClientLangBtn.setAttribute('data-apply-state', status.clientLangBusy ? 'busy' : (langAlreadyEffective ? 'applied' : 'dirty'));
      if (langAlreadyEffective) {
        applyClientLangBtn.textContent = nsT('btn.appliedCheck', null, '✓ Applied');
        applyClientLangBtn.title = nsT('btn.appliedHint', null, 'Settings are active. Modify any option to apply again.');
      } else if (status.clientLangBtnText) {
        applyClientLangBtn.textContent = status.clientLangBtnText;
        applyClientLangBtn.removeAttribute?.('title');
      }
    }
    var clientLangRestartBtn = byId(root, 'ag-ns-btn-client-lang-restart-client');
    if (clientLangRestartBtn) {
      clientLangRestartBtn.hidden = !Boolean(status.clientLangPendingRestart);
      clientLangRestartBtn.disabled = Boolean(status.clientLangBusy);
    }
    var curBrandVal = String(settings.brandTitle || 'english');
    if (container._agNsInitialBrandTitle === undefined) {
      container._agNsInitialBrandTitle = curBrandVal;
    }
    var brandRestartBtn = byId(root, 'ag-ns-btn-brand-restart-client');
    if (brandRestartBtn) {
      var brandPending = Boolean(status.brandTitlePendingRestart) || (curBrandVal !== container._agNsInitialBrandTitle);
      brandRestartBtn.hidden = !brandPending;
    }
    var clientLangFb = byId(root, 'ag-ns-client-lang-feedback');
    if (clientLangFb) {
      if (status.clientLangFeedback) {
        clientLangFb.hidden = false;
        clientLangFb.textContent = status.clientLangFeedback;
        clientLangFb.className = 'ag-ns-note-box ' + (status.clientLangFeedbackOk === false ? 'is-error' : (status.clientLangFeedbackOk === true ? 'is-ok' : ''));
      } else {
        clientLangFb.hidden = true;
      }
    }

    var rehydrateBadge = byId(root, 'ag-ns-rehydrate-badge');
    if (rehydrateBadge && status.rehydrateBadgeText) {
      rehydrateBadge.textContent = status.rehydrateBadgeText;
      rehydrateBadge.className = 'ag-ns-pill ' + (status.rehydrateBadgeClass || '');
    }
    var rehydrateHookEl = byId(root, 'ag-ns-rehydrate-hook');
    if (rehydrateHookEl && status.rehydrateHookText !== undefined) rehydrateHookEl.textContent = status.rehydrateHookText;
    var rehydratePyEl = byId(root, 'ag-ns-rehydrate-python');
    if (rehydratePyEl && status.rehydratePythonText !== undefined) rehydratePyEl.textContent = status.rehydratePythonText;
    var btnRehydratePy = byId(root, 'ag-ns-btn-rehydrate-install-py');
    if (btnRehydratePy) btnRehydratePy.hidden = !status.rehydrateShowInstallPy;
    var btnRehydrateEn = byId(root, 'ag-ns-btn-rehydrate-enable');
    var btnRehydrateDis = byId(root, 'ag-ns-btn-rehydrate-disable');
    var btnRehydrateRef = byId(root, 'ag-ns-btn-rehydrate-refresh');
    if (btnRehydrateEn) {
      var enDis = Boolean(status.rehydrateBusy || status.rehydrateDisableEnable);
      btnRehydrateEn.disabled = enDis;
      if (status.rehydrateEnableBtnText) btnRehydrateEn.textContent = status.rehydrateEnableBtnText;
      if (enDis) {
        var enHint = status.rehydrateBusy
          ? nsT('ns.rehydrate.busyHint', null, 'Checking or applying status, please wait')
          : nsT('ns.rehydrate.alreadyOnHint', null, 'Already enabled');
        btnRehydrateEn.title = enHint;
        btnRehydrateEn.setAttribute('data-disabled-hint', enHint);
      } else {
        btnRehydrateEn.removeAttribute('title');
        btnRehydrateEn.removeAttribute('data-disabled-hint');
      }
    }
    if (btnRehydrateDis) {
      var disDis = Boolean(status.rehydrateBusy || status.rehydrateDisableDisable);
      btnRehydrateDis.disabled = disDis;
      if (status.rehydrateDisableBtnText) btnRehydrateDis.textContent = status.rehydrateDisableBtnText;
      if (disDis) {
        var disHint = status.rehydrateBusy
          ? nsT('ns.rehydrate.busyHint', null, 'Checking or applying status, please wait')
          : nsT('ns.rehydrate.alreadyOffHint', null, 'Already disabled');
        btnRehydrateDis.title = disHint;
        btnRehydrateDis.setAttribute('data-disabled-hint', disHint);
      } else {
        btnRehydrateDis.removeAttribute('title');
        btnRehydrateDis.removeAttribute('data-disabled-hint');
      }
    }
    if (btnRehydrateRef) btnRehydrateRef.disabled = Boolean(status.rehydrateBusy);
    var rhFbEl = byId(root, 'ag-ns-rehydrate-feedback');
    if (rhFbEl) {
      rhFbEl.textContent = status.rehydrateFeedbackText || '';
      rhFbEl.setAttribute('data-tone', status.rehydrateFeedbackTone || 'idle');
    }

    var autoCompactDescEl = byId(root, 'ag-ns-autocompact-desc');
    if (autoCompactDescEl) {
      if (status.rehydrateEnabled === false) {
        autoCompactDescEl.textContent = nsT('ns.autoCompact.needRehydrateHint', null, 'Works best with the compaction recovery hook above, currently disabled');
      } else {
        autoCompactDescEl.textContent = nsT('ns.autoCompact.desc', null, 'Off by default');
      }
    }

    var nudgeBadge = byId(root, 'ag-ns-nudge-badge');
    if (nudgeBadge && status.nudgeBadgeText) {
      nudgeBadge.textContent = status.nudgeBadgeText;
      nudgeBadge.className = 'ag-ns-pill ' + (status.nudgeBadgeClass || '');
    }
    var nudgeFbEl = byId(root, 'ag-ns-nudge-feedback');
    if (nudgeFbEl) {
      nudgeFbEl.textContent = status.nudgeFeedbackText || '';
      nudgeFbEl.setAttribute('data-tone', status.nudgeFeedbackTone || 'idle');
    }

    var agBadge = byId(root, 'ag-ns-autoguard-badge');
    if (agBadge && status.autoGuardBadgeText) {
      agBadge.textContent = status.autoGuardBadgeText;
      agBadge.className = 'ag-ns-pill ' + (status.autoGuardBadgeClass || '');
    }
    var btnAgEn = byId(root, 'ag-ns-btn-autoguard-enable');
    var btnAgDis = byId(root, 'ag-ns-btn-autoguard-disable');
    var btnAgRem = byId(root, 'ag-ns-btn-autoguard-remove');
    if (btnAgEn) {
      var agEnDis = Boolean(status.autoGuardBusy || status.autoGuardDisableEnable);
      btnAgEn.disabled = agEnDis;
      btnAgEn.classList?.toggle?.('is-primary', !agEnDis);
      if (agEnDis) {
        var agEnHint = nsT('ns.btn.alreadyActive', null, 'Already active');
        btnAgEn.title = agEnHint;
        btnAgEn.setAttribute('data-disabled-hint', agEnHint);
      } else {
        btnAgEn.removeAttribute?.('title');
        btnAgEn.removeAttribute?.('data-disabled-hint');
      }
    }
    if (btnAgDis) {
      var agDisDis = Boolean(status.autoGuardBusy || status.autoGuardDisableDisable);
      btnAgDis.disabled = agDisDis;
      if (agDisDis) {
        var agDisHint = nsT('autoguard.status.disabled', null, 'Disabled');
        btnAgDis.title = agDisHint;
        btnAgDis.setAttribute('data-disabled-hint', agDisHint);
      } else {
        btnAgDis.removeAttribute?.('title');
        btnAgDis.removeAttribute?.('data-disabled-hint');
      }
    }
    if (btnAgRem) {
      var agRemDis = Boolean(status.autoGuardBusy || status.autoGuardDisableRemove);
      btnAgRem.disabled = agRemDis;
      if (agRemDis) {
        var agRemHint = nsT('autoguard.status.notInstalled', null, 'Not installed');
        btnAgRem.title = agRemHint;
        btnAgRem.setAttribute('data-disabled-hint', agRemHint);
      } else {
        btnAgRem.removeAttribute?.('title');
        btnAgRem.removeAttribute?.('data-disabled-hint');
      }
    }

    var enhBadge = byId(root, 'ag-ns-enhance-badge');
    if (enhBadge && status.enhanceBadgeText) {
      enhBadge.textContent = status.enhanceBadgeText;
      enhBadge.className = 'ag-ns-pill ' + (status.enhanceBadgeClass || '');
    }
    var enhApplyBtn = byId(root, 'ag-ns-btn-enhance-apply');
    if (enhApplyBtn) {
      var enhAppliedClean = Boolean(
        !status.enhanceBusy &&
        !status.enhanceUnsupported &&
        status.enhanceHasStatus &&
        status.enhanceDirty === false &&
        !status.enhanceError
      );
      enhApplyBtn.disabled = Boolean(status.enhanceBusy || status.enhanceUnsupported || enhAppliedClean);
      enhApplyBtn.classList?.toggle?.('is-applied', enhAppliedClean);
      enhApplyBtn.classList?.toggle?.('is-primary', !status.enhanceBusy && !status.enhanceUnsupported && !enhAppliedClean);
      enhApplyBtn.setAttribute('data-apply-state', status.enhanceBusy ? 'busy' : (enhAppliedClean ? 'applied' : (status.enhanceError ? 'error' : 'dirty')));
      enhApplyBtn.textContent = status.enhanceBusy
        ? nsT('enhance.btn.applyAndRestartLsBusy', null, 'Applying & Restarting…')
        : (enhAppliedClean
          ? nsT('btn.appliedCheck', null, '✓ Applied')
          : nsT('enhance.btn.applyAndRestartLs', null, 'Apply & Restart LS'));
      if (enhAppliedClean) {
        enhApplyBtn.title = nsT('btn.appliedHint', null, 'Settings are active. Modify any option to apply again.');
      } else {
        enhApplyBtn.removeAttribute?.('title');
      }
    }
    var enhRestartLsBtn = byId(root, 'ag-ns-btn-enhance-restart-ls');
    if (enhRestartLsBtn) {
      var lsRestartBusy = Boolean(status.enhanceRestartLsBusy || status.enhanceBusy);
      var lsPending = Boolean(status.enhancePendingLsRestart);
      enhRestartLsBtn.disabled = Boolean(lsRestartBusy || status.enhanceUnsupported);
      enhRestartLsBtn.classList?.toggle?.('is-primary', lsPending && !lsRestartBusy);
      enhRestartLsBtn.textContent = status.enhanceRestartLsBusy
        ? nsT('enhance.btn.restartLsBusy', null, 'Restarting LS…')
        : nsT('enhance.btn.restartLsNow', null, 'Restart LS Now');
    }

    var proxyBadge = byId(root, 'ag-ns-proxy-badge');
    if (proxyBadge) {
      if (status.proxyDynamicBadgeText) {
        proxyBadge.hidden = false;
        proxyBadge.textContent = status.proxyDynamicBadgeText;
        proxyBadge.className = 'ag-ns-pill ' + (status.proxyBadgeClass || '');
      } else {
        proxyBadge.hidden = true;
        proxyBadge.textContent = '';
      }
    }
    var proxyRestartBtn = byId(root, 'ag-ns-btn-proxy-restart-client');
    if (proxyRestartBtn) {
      proxyRestartBtn.hidden = !Boolean(status.proxyPendingRestart);
    }
    var proxyDesc = byId(root, 'ag-ns-proxy-desc');
    if (proxyDesc && status.proxyDescText) proxyDesc.textContent = status.proxyDescText;
    var proxyFeedbackBox = byId(root, 'ag-ns-proxy-feedback');
    if (proxyFeedbackBox) {
      var pfText = String(status.proxyFeedbackText || '').trim();
      var pfTone = String(status.proxyFeedbackTone || '').trim();
      if (pfText) {
        proxyFeedbackBox.hidden = false;
        proxyFeedbackBox.textContent = pfText;
        proxyFeedbackBox.setAttribute('data-tone', pfTone || 'info');
      } else {
        proxyFeedbackBox.hidden = true;
        proxyFeedbackBox.textContent = '';
        proxyFeedbackBox.removeAttribute('data-tone');
      }
    }

    var ccProxyFeedbackBox = byId(root, 'ag-ns-cc-proxy-feedback');
    if (ccProxyFeedbackBox) {
      var ccfText = String(status.cloudCodeContextFeedbackText || '').trim();
      var ccfTone = String(status.cloudCodeContextFeedbackTone || '').trim();
      if (ccfText) {
        ccProxyFeedbackBox.hidden = false;
        ccProxyFeedbackBox.textContent = ccfText;
        ccProxyFeedbackBox.setAttribute('data-tone', ccfTone || 'info');
      } else {
        ccProxyFeedbackBox.hidden = true;
        ccProxyFeedbackBox.textContent = '';
        ccProxyFeedbackBox.removeAttribute('data-tone');
      }
    }

    var updateMeta = byId(root, 'ag-ns-update-meta');
    if (updateMeta) {
      var channelText = settings.betaChannel ? 'Beta' : 'Stable';
      var versionText = status.version || '--';
      updateMeta.textContent = channelText + ' · ' + versionText;
    }

    var checkUpdateBtn = byId(root, 'ag-hs-btn-check-update');
    if (checkUpdateBtn) {
      var busy = Boolean(status.checkingUpdate);
      checkUpdateBtn.disabled = busy;
      checkUpdateBtn.classList?.toggle?.('is-busy', busy);
    }

    var hgBadge = byId(root, 'ag-ns-host-guard-badge');
    if (hgBadge) {
      if (status.hostGuardDynamicBadgeText) {
        hgBadge.hidden = false;
        hgBadge.textContent = status.hostGuardDynamicBadgeText;
        hgBadge.className = 'ag-ns-pill ' + (status.hostGuardBadgeClass || '');
      } else {
        hgBadge.hidden = true;
        hgBadge.textContent = '';
      }
    }
    var hgMeta = byId(root, 'ag-ns-host-guard-meta');
    if (hgMeta) {
      if (status.hostGuardMetaText) {
        hgMeta.hidden = false;
        hgMeta.textContent = status.hostGuardMetaText;
      } else {
        hgMeta.hidden = true;
      }
    }
    var hgRecoverBtn = byId(root, 'ag-ns-btn-host-guard-recover');
    if (hgRecoverBtn) {
      hgRecoverBtn.hidden = !status.hostGuardShowRecover;
      hgRecoverBtn.disabled = Boolean(status.hostGuardBusy);
    }
    var hgCheckBtn = byId(root, 'ag-ns-btn-host-guard-check');
    if (hgCheckBtn) hgCheckBtn.disabled = Boolean(status.hostGuardBusy);
    var hgLegacyPrompt = byId(root, 'ag-ns-host-guard-legacy-prompt');
    if (hgLegacyPrompt) {
      hgLegacyPrompt.hidden = !status.hostGuardLegacyPromptNeeded;
      hgLegacyPrompt.style.display = status.hostGuardLegacyPromptNeeded ? 'flex' : 'none';
    }
    var hgLegacyEnableBtn = byId(root, 'ag-ns-btn-host-guard-legacy-enable');
    if (hgLegacyEnableBtn) hgLegacyEnableBtn.disabled = Boolean(status.hostGuardBusy);
    var hgLegacyKeepOffBtn = byId(root, 'ag-ns-btn-host-guard-legacy-keepoff');
    if (hgLegacyKeepOffBtn) hgLegacyKeepOffBtn.disabled = Boolean(status.hostGuardBusy);

    var inlineMediaRow = byId(root, 'ag-ns-row-inline-media');
    if (inlineMediaRow) {
      inlineMediaRow.hidden = settings.inlineMediaAvailable === false;
      var mediaModes = inlineMediaRow.querySelectorAll?.('[data-ag-ns-seg] button') || [];
      mediaModes.forEach(function (btn) { btn.disabled = settings.savingInlineMediaMode === true; });
    }
    var fileLightboxRow = byId(root, 'ag-ns-row-file-lightbox-enabled');
    if (fileLightboxRow) {
      fileLightboxRow.hidden = settings.inlineMediaAvailable === false;
    }
    var hideDesktopUiToggles = settings.desktopUiTogglesAvailable === false;
    var desktopToggleRowIds = [
      'ag-ns-row-classic-topbar-show-quota',
      'ag-ns-row-classic-topbar-show-context',
      'ag-ns-row-classic-topbar-show-speed',
      'ag-ns-row-classic-topbar-show-tokens',
      'ag-ns-row-classic-topbar-show-cli',
      'ag-ns-row-topbar-overview-mode-toggle-enabled',
      'ag-ns-row-topbar-storage-badge-enabled',
      'ag-ns-row-sidebar-community-entry-enabled',
      'ag-ns-row-sidebar-batch-manage-enabled',
      'ag-ns-row-sidebar-storage-badge-enabled'
    ];
    for (var dti = 0; dti < desktopToggleRowIds.length; dti++) {
      var dtiRow = byId(root, desktopToggleRowIds[dti]);
      if (dtiRow) dtiRow.hidden = hideDesktopUiToggles;
    }
    var questionNavCapsuleRow = byId(root, 'ag-ns-row-question-nav-capsule-enabled');
    if (questionNavCapsuleRow) {
      questionNavCapsuleRow.hidden = hideDesktopUiToggles || settings.questionNavCapsuleAvailable === false;
    }

    var cacheDesc = byId(root, 'ag-ns-cache-size-desc');
    if (cacheDesc && status.cacheDescText) cacheDesc.textContent = status.cacheDescText;

    var resolvedT = typeof data.t === 'function' ? data.t : (typeof t === 'function' ? t : undefined);
    var visualCard = byId(root, 'ag-ns-row-visual-explain');
    if (visualCard && resolvedT) {
      var visual = status.visualExplain || {};
      var visualEnabledOn = settings.visualExplainEnabled === true;
      visualCard.setAttribute('data-visual-enabled', visualEnabledOn ? 'true' : 'false');
      var visualBadge = byId(root, 'ag-ns-visual-badge');
      if (visualBadge) {
        if (visual.tone === 'busy' || (visual.hasPython == null && visual.disabled !== false && visual.tone !== 'error')) {
          visualBadge.textContent = resolvedT('settings.common.reading');
          visualBadge.className = 'ag-ns-pill';
        } else if (visual.retry || (visual.tone === 'error' && visual.hasPython == null)) {
          visualBadge.textContent = resolvedT('nudge.status.unread');
          visualBadge.className = 'ag-ns-pill is-danger';
        } else if (visual.drift === true) {
          visualBadge.textContent = resolvedT('nudge.status.broken');
          visualBadge.className = 'ag-ns-pill is-warn';
        } else if (visualEnabledOn) {
          visualBadge.textContent = resolvedT('nudge.status.enabled');
          visualBadge.className = 'ag-ns-pill is-accent';
        } else {
          visualBadge.textContent = resolvedT('nudge.status.off');
          visualBadge.className = 'ag-ns-pill';
        }
      }
      var plotBadge = byId(root, 'ag-ns-visual-python');
      if (plotBadge) {
        plotBadge.textContent = visual.hasPython === true ? resolvedT('visualExplain.ready')
          : visual.hasPython === false ? resolvedT('visualExplain.missing') : resolvedT('settings.common.reading');
        plotBadge.className = 'ag-ns-pill' + (visual.hasPython === true ? ' is-accent' : '');
        plotBadge.hidden = visual.hasPython == null && visual.tone === 'error';
      }
      setTextById('ag-ns-visual-mode-help', settings.visualExplainMode === 'balanced'
        ? resolvedT('visualExplain.balancedHelp') : resolvedT('visualExplain.liteHelp'));
      var mediaSettings = byId(root, 'ag-ns-visual-media-settings');
      var visualSettings = byId(root, 'ag-ns-media-visual-settings');
      var canPreview = settings.inlineMediaAvailable === true && !!visualSettings;
      if (mediaSettings) mediaSettings.hidden = !canPreview;
      if (visualSettings) {
        visualSettings.hidden = !canPreview;
        visualSettings.textContent = resolvedT('visualExplain.settings');
      }
      setTextById('ag-ns-visual-media-hint', !canPreview ? resolvedT('visualExplain.mediaUnavailable')
        : settings.inlineMediaMode === 'expanded' ? resolvedT('visualExplain.mediaExpanded')
        : settings.inlineMediaMode === 'collapsed' ? resolvedT('visualExplain.mediaCollapsed')
        : resolvedT('visualExplain.mediaOff'));
      var visualFeedback = byId(root, 'ag-ns-visual-feedback');
      if (visualFeedback) {
        visualFeedback.textContent = visual.message || '';
        visualFeedback.setAttribute('data-tone', visual.tone || 'idle');
        visualFeedback.hidden = !visual.message;
      }
      var visualSync = byId(root, 'ag-ns-visual-sync');
      if (visualSync) {
        var visualSyncLabel = visual.retry ? 'visualExplain.retry' : 'visualExplain.sync';
        visualSync.setAttribute('data-i18n', visualSyncLabel);
        visualSync.textContent = resolvedT(visualSyncLabel);
        visualSync.hidden = !visual.drift && !visual.retry;
        visualSync.disabled = !visual.retry && visual.disabled !== false;
      }
      var visualModes = visualCard.querySelectorAll?.('[data-ag-ns-seg] button') || [];
      visualModes.forEach(function (btn) {
        btn.disabled = visual.disabled !== false;
      });
      var envBox = byId(root, 'ag-ns-visual-env-box');
      var envState = status.visualExplainEnv || null;
      if (envBox) {
        if (!envState || envState.supported === false) {
          envBox.hidden = true;
        } else {
          envBox.hidden = false;
          var envs = Array.isArray(envState.environments) ? envState.environments : [];
          var sel = envState.selected || envs[0] || null;
          var tierPill = byId(root, 'ag-ns-visual-env-tier');
          if (tierPill) {
            if (sel) {
              tierPill.hidden = false;
              if (sel.isManagedVenv === true) {
                tierPill.textContent = resolvedT('visualExplain.tierManagedVenv') + ' · ' + (sel.version || '3');
                tierPill.className = 'ag-ns-pill is-accent';
              } else if (sel.installStrategy === 'unsupported' || sel.isEmbeddable === true) {
                tierPill.textContent = resolvedT('visualExplain.tierEmbeddable') + ' · ' + (sel.version || '3');
                tierPill.className = 'ag-ns-pill is-warn';
              } else if (sel.installStrategy === 'managed_venv') {
                tierPill.textContent = (sel.tierLabel || 'Python') + ' · ' + (sel.version || '3') + ' · ' + resolvedT('visualExplain.tierBaseProtected');
                tierPill.className = 'ag-ns-pill is-warn';
              } else {
                tierPill.textContent = (sel.tierLabel || 'Python') + ' · ' + (sel.version || '3');
                tierPill.className = 'ag-ns-pill' + (sel.tier === 1 ? ' is-accent' : '');
              }
              tierPill.title = sel.executable || '';
            } else {
              tierPill.hidden = true;
            }
          }
          var envSel = byId(root, 'ag-ns-visual-env-select');
          var envRow = byId(root, 'ag-ns-visual-env-select-row');
          if (envSel) {
            var managedTierText = resolvedT('visualExplain.tierManagedVenv');
            var sig = managedTierText + '\n' + envs.map(function (e) {
              return (e.executable || '') + '|' + (e.name || '') + '|' + (e.version || '') + '|' + (e.installStrategy || '') + '|' + (e.isManagedVenv ? '1' : '0');
            }).join('\n');
            if (envSel.dataset.agEnvSig !== sig) {
              envSel.dataset.agEnvSig = sig;
              envSel.replaceChildren();
              envs.forEach(function (e) {
                var opt = document.createElement('option');
                opt.value = e.executable || '';
                var optTier = e.isManagedVenv === true
                  ? managedTierText
                  : (e.tierLabel || 'Python');
                opt.textContent = optTier + ' · ' + (e.name || 'Python') + ' (' + (e.version || '3') + ') — ' + (e.executable || '');
                envSel.appendChild(opt);
              });
            }
            if (sel && sel.executable) envSel.value = sel.executable;
            envSel.disabled = envState.busy === true || envState.installing === true || envs.length === 0;
            envSel.hidden = envs.length === 0;
            if (typeof enhanceNativeSelect === 'function') enhanceNativeSelect(container, envSel);
          }
          if (envRow) envRow.hidden = envs.length === 0;
          var reprobeBtn = byId(root, 'ag-ns-visual-reprobe');
          if (reprobeBtn) reprobeBtn.disabled = envState.busy === true || envState.installing === true;
          var depsBox = byId(root, 'ag-ns-visual-deps-pills');
          if (depsBox) {
            var depsSig = sel && sel.packages
              ? ['matplotlib', 'pillow', 'numpy', 'seaborn'].map(function (pkg) { return pkg + ':' + (sel.packages[pkg] === true ? '1' : '0'); }).join('|')
              : 'none';
            if (depsBox.getAttribute('data-deps-sig') !== depsSig) {
              depsBox.setAttribute('data-deps-sig', depsSig);
              var docDeps = depsBox.ownerDocument || (typeof document !== 'undefined' ? document : null);
              var nextDepsNodes = [];
              if (docDeps && sel && sel.packages) {
                ['matplotlib', 'pillow', 'numpy', 'seaborn'].forEach(function (pkg) {
                  var sp = docDeps.createElement('span');
                  var ok = sel.packages[pkg] === true;
                  sp.className = 'ag-ns-visual-dep-pill ' + (ok ? 'is-ok' : 'is-miss');
                  sp.textContent = (ok ? '✓ ' : '✗ ') + pkg;
                  nextDepsNodes.push(sp);
                });
              }
              if (typeof depsBox.replaceChildren === 'function') depsBox.replaceChildren.apply(depsBox, nextDepsNodes);
              else {
                depsBox.innerHTML = '';
                nextDepsNodes.forEach(function (n) { depsBox.appendChild(n); });
              }
            }
          }
          var installBtn = byId(root, 'ag-ns-visual-install-deps');
          if (installBtn) {
            var miss = Array.isArray(sel?.missingCore) ? sel.missingCore : [];
            var isUnsupported = Boolean(sel && (sel.installStrategy === 'unsupported' || sel.isEmbeddable === true));
            var usesManagedVenv = Boolean(sel && sel.installStrategy === 'managed_venv');
            installBtn.hidden = !sel || miss.length === 0;
            installBtn.disabled = envState.installing === true || envState.busy === true || isUnsupported;
            installBtn.title = isUnsupported
              ? resolvedT('visualExplain.installHintEmbeddable')
              : (usesManagedVenv ? resolvedT('visualExplain.installHintManagedVenv') : '');
            installBtn.textContent = envState.installing === true
              ? resolvedT('visualExplain.installingDeps')
              : (usesManagedVenv ? resolvedT('visualExplain.installIntoManagedVenv') : resolvedT('visualExplain.installDeps'));
          }
          var envMsg = byId(root, 'ag-ns-visual-env-msg');
          if (envMsg) {
            var msgText = envState.message || (!envs.length && !envState.busy ? resolvedT('visualExplain.envNone') : '');
            envMsg.textContent = msgText;
            envMsg.setAttribute('data-tone', envState.tone || (envs.length ? 'idle' : 'warn'));
            envMsg.hidden = !msgText;
          }
        }
      }
      focusLinkedSetting(root, container);
    }
    var resolvedLightTheme = typeof data.isLightTheme === 'boolean'
      ? data.isLightTheme
      : (settings.activeTheme ? settings.activeTheme !== 'dark' : false);
    var tfxHelper = resolveTypingPredictionFxHelper();
    if (tfxHelper && typeof tfxHelper.renderTypingPredictionSettings === 'function' && settings.typingPredictionFx) {
      tfxHelper.renderTypingPredictionSettings(root, settings.typingPredictionFx, {
        lang: data.lang || settings.panelLanguage || 'zh-CN',
        t: resolvedT,
        isLightTheme: resolvedLightTheme,
        enhanceSelect: function (sel) { return enhanceNativeSelect(container, sel); },
        predictorDiagnostics: status.typingPredictorDiagnostics || null,
        ...(Array.isArray(data.externalModelsList) ? { externalModelsList: data.externalModelsList } : {})
      });
      syncAllNativeSelectDropdowns(container);
    }

    var dbgHelper = resolveDynamicBgHelper();
    if (dbgHelper && typeof dbgHelper.renderDynamicBgSettings === 'function' && settings.dynamicBg) {
      dbgHelper.renderDynamicBgSettings(root, settings.dynamicBg, {
        lang: data.lang || settings.panelLanguage || 'zh-CN',
        t: resolvedT,
        isLightTheme: resolvedLightTheme
      });
    }

    var starHelper = resolveStarBadgeHelper();
    if (starHelper && typeof starHelper.renderStarBadgeSettings === 'function') {
      var starMeta = status.starBadgeUi || {};
      starHelper.renderStarBadgeSettings(root, settings.starBadge || null, {
        t: resolvedT,
        locale: data.dateLocale || data.lang || settings.panelLanguage || 'en-US',
        busy: Boolean(starMeta.busy),
        statusMessage: starMeta.statusMessage || '',
        statusTone: starMeta.statusTone || '',
        returnSource: starMeta.returnSource || null,
        oneClickStarAvailable: Boolean(starMeta.oneClickStarAvailable),
        detectedGithubUser: starMeta.detectedGithubUser || null
      });
    }

    var qpHelper = resolveQuickPortalHelper();
    if (qpHelper && typeof qpHelper.renderQuickPortalSettings === 'function') {
      qpHelper.renderQuickPortalSettings(root, {
        t: resolvedT,
        runtimeMeta: status.quickPortalMeta || null
      });
    }

    // @ag-ide-exclude-start:config-backup-sync
    var cbsHelper = resolveConfigBackupSyncHelper();
    if (cbsHelper && typeof cbsHelper.renderConfigBackupSyncSettings === 'function') {
      cbsHelper.renderConfigBackupSyncSettings(root, {
        t: resolvedT,
        settings: settings,
        lang: data.lang || settings.panelLanguage || 'zh-CN',
        isLightTheme: resolvedLightTheme
      });
    }
    // @ag-ide-exclude-end:config-backup-sync

    syncSettingVersionBadges(root, {
      data: data,
      showVersionTags: readShowSettingVersionTagsPref(root, settings)
    });

    if (data.toastMessage) showToast(root, data.toastMessage);
    if (nsScrollGuard && !container._agNsPendingLinkedFocus) {
      restoreSettingsScrollGuard(nsScrollGuard);
    }
  }

  function buildCompactionProgressPageHtml() {
    return `
<section id="ag-cp-root" class="ag-ns-page">
  <header class="ag-ns-header">
    <div class="ag-ns-title-wrap">
      <h1 class="ag-ns-title" data-i18n="compactProgress.title">压缩进度</h1>
      <p id="ag-cp-subtitle" class="ag-ns-subtitle" data-i18n="compactProgress.subtitle">实时跟踪当前会话上下文压缩阶段、耗时与检查点读数变化</p>
    </div>
    <div class="ag-ns-header-links">
      <button type="button" id="ag-cp-btn-refresh" class="ag-ns-btn ag-ns-refresh-btn"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.72"/><path d="M13.5 2.8v2.7h-2.7"/></svg><span data-i18n="models.btn.refreshStatus">刷新状态</span></button>
      <button type="button" id="ag-cp-btn-open-settings" class="ag-ns-btn" data-i18n="compactProgress.btnBackSettings">返回压缩设置</button>
    </div>
  </header>

  <div id="ag-cp-sec-live" class="ag-ns-group">
    <h2 class="ag-ns-group-title" data-i18n="compactProgress.sec.live">当前压缩任务</h2>
    <div class="ag-ns-card">
      <div class="ag-ns-row ag-ns-row-stack">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div class="ag-ns-row-text">
            <div id="ag-cp-stage-title" class="ag-ns-row-title">--</div>
            <div id="ag-cp-stage-desc" class="ag-ns-row-desc">--</div>
          </div>
          <span id="ag-cp-stage-pill" class="ag-ns-pill">--</span>
        </div>
        <div id="ag-cp-bar-track" class="ag-cp-bar-track" data-indeterminate="false" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-labelledby="ag-cp-stage-title">
          <div id="ag-cp-bar-fill" class="ag-cp-bar-fill"></div>
        </div>
        <div class="ag-ns-grid-2">
          <div class="ag-ns-kv">
            <span class="ag-ns-k" data-i18n="compactProgress.lbl.session">当前会话</span>
            <span id="ag-cp-session" class="ag-ns-v">--</span>
          </div>
          <div class="ag-ns-kv">
            <span class="ag-ns-k" data-i18n="compactProgress.lbl.source">触发来源</span>
            <span id="ag-cp-source" class="ag-ns-v">--</span>
          </div>
          <div class="ag-ns-kv">
            <span class="ag-ns-k" data-i18n="compactProgress.lbl.elapsed">已用时间</span>
            <span id="ag-cp-elapsed" class="ag-ns-v">--</span>
          </div>
          <div class="ag-ns-kv">
            <span class="ag-ns-k" data-i18n="compactProgress.lbl.autoState">自动发送与恢复</span>
            <span id="ag-cp-auto-state" class="ag-ns-v">--</span>
          </div>
        </div>
      </div>
    </div>
  </div>

  <div id="ag-cp-sec-context" class="ag-ns-group">
    <h2 class="ag-ns-group-title" data-i18n="compactProgress.sec.context">压缩前后可信上下文</h2>
    <div class="ag-ns-card">
      <div class="ag-ns-row ag-ns-row-stack">
        <div class="ag-ns-grid-2">
          <div class="ag-ns-kv">
            <span class="ag-ns-k" data-i18n="compactProgress.lbl.before">压缩前实报</span>
            <span id="ag-cp-before" class="ag-ns-v">--</span>
          </div>
          <div class="ag-ns-kv">
            <span class="ag-ns-k" data-i18n="compactProgress.lbl.after">当前最新读数</span>
            <span id="ag-cp-after" class="ag-ns-v">--</span>
          </div>
          <div class="ag-ns-kv">
            <span class="ag-ns-k" data-i18n="compactProgress.lbl.checkpoint">检查点序号</span>
            <span id="ag-cp-checkpoint" class="ag-ns-v">--</span>
          </div>
          <div class="ag-ns-kv">
            <span class="ag-ns-k" data-i18n="compactProgress.lbl.rehydrate">压缩后恢复状态</span>
            <span id="ag-cp-rehydrate" class="ag-ns-v">--</span>
          </div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-cp-btn-manual-compact" class="ag-ns-btn" data-i18n="compactProgress.btnManual">手动触发一次压缩</button>
        </div>
      </div>
    </div>
  </div>

  <div id="ag-cp-sec-events" class="ag-ns-group">
    <h2 class="ag-ns-group-title" data-i18n="compactProgress.sec.events">阶段记录</h2>
    <div class="ag-ns-card">
      <div class="ag-ns-row ag-ns-row-stack">
        <div id="ag-cp-events" class="ag-cp-events" aria-live="polite"></div>
      </div>
    </div>
  </div>
</section>
`.trim();
  }

  function renderCompactionProgressPage(root, data) {
    var container = byId(root, 'ag-cp-root');
    if (!container || !data) return;
    var setText = function (id, val) {
      var node = byId(root, id);
      if (node && node.textContent !== String(val ?? '')) node.textContent = String(val ?? '');
    };
    setText('ag-cp-stage-title', data.stageTitle || '--');
    setText('ag-cp-stage-desc', data.stageDesc || '--');
    var pill = byId(root, 'ag-cp-stage-pill');
    if (pill) {
      pill.textContent = data.stagePill || '--';
      pill.className = 'ag-ns-pill ' + (data.stagePillClass || '');
    }
    var track = byId(root, 'ag-cp-bar-track');
    var fill = byId(root, 'ag-cp-bar-fill');
    if (track && fill) {
      var indeterminate = Boolean(data.indeterminate);
      track.setAttribute('data-indeterminate', indeterminate ? 'true' : 'false');
      if (indeterminate) {
        track.removeAttribute('aria-valuenow');
        track.setAttribute('aria-valuetext', String(data.stagePill || data.stageTitle || ''));
        fill.style.width = '38%';
      } else {
        var pct = Number.isFinite(Number(data.progressPct)) ? Math.max(0, Math.min(100, Number(data.progressPct))) : 0;
        var roundedPct = Math.round(pct);
        track.setAttribute('aria-valuenow', String(roundedPct));
        track.setAttribute('aria-valuetext', roundedPct + '%');
        fill.style.width = pct + '%';
      }
    }
    setText('ag-cp-session', data.sessionLabel || '--');
    setText('ag-cp-source', data.sourceLabel || '--');
    setText('ag-cp-elapsed', data.elapsedLabel || '--');
    setText('ag-cp-auto-state', data.autoStateLabel || '--');
    setText('ag-cp-before', data.beforeContextLabel || '--');
    setText('ag-cp-after', data.afterContextLabel || '--');
    setText('ag-cp-checkpoint', data.checkpointLabel || '--');
    setText('ag-cp-rehydrate', data.rehydrateLabel || '--');
    var manualBtn = byId(root, 'ag-cp-btn-manual-compact');
    if (manualBtn) {
      manualBtn.disabled = Boolean(data.active || data.manualDisabled);
      manualBtn.setAttribute('aria-busy', Boolean(data.active) ? 'true' : 'false');
    }
    var evBox = byId(root, 'ag-cp-events');
    if (evBox) {
      var list = Array.isArray(data.events) ? data.events : [];
      var sig = JSON.stringify(list);
      if (evBox.getAttribute('data-sig') !== sig) {
        var cpScrollGuard = captureSettingsScrollGuard(root, container, [evBox]);
        evBox.setAttribute('data-sig', sig);
        var doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
        var nextEvNodes = [];
        if (doc) {
          if (!list.length) {
            var emptyRow = doc.createElement('div');
            emptyRow.className = 'ag-ns-row-desc';
            emptyRow.textContent = data.emptyEventsText || '--';
            nextEvNodes.push(emptyRow);
          } else {
            for (var i = 0; i < list.length; i++) {
              var row = doc.createElement('div');
              row.className = 'ag-cp-event-row';
              var msg = doc.createElement('span');
              msg.textContent = String(list[i].label || '');
              var tm = doc.createElement('span');
              tm.textContent = String(list[i].time || '');
              row.appendChild(msg);
              row.appendChild(tm);
              nextEvNodes.push(row);
            }
          }
        }
        if (typeof evBox.replaceChildren === 'function') evBox.replaceChildren.apply(evBox, nextEvNodes);
        else {
          evBox.innerHTML = '';
          for (var ei = 0; ei < nextEvNodes.length; ei++) evBox.appendChild(nextEvNodes[ei]);
        }
        restoreSettingsScrollGuard(cpScrollGuard);
      }
    }
  }

  function syncActiveAvatarHatNode(_doc, ringEl) {
    if (!ringEl || typeof ringEl.querySelectorAll !== 'function') return null;
    try {
      var staleHats = ringEl.querySelectorAll('[data-ag-active-avatar-hat]');
      for (var i = 0; i < staleHats.length; i++) staleHats[i].remove?.();
    } catch { }
    return null;
  }

  function buildHostAccountsPageHtml() {
    return `
<section id="ag-ac-root" class="ag-ns-page is-accounts-wide" aria-label="账号与额度" data-i18n-aria="accountsPage.navLabel">
  <!-- 页首：当前账号与 Google 会员等级紧凑身份卡（搜索、筛选、翻页时常驻可见） -->
  <div id="ag-ac-hero-card" class="ag-ac-hero-card">
    <div class="ag-ac-hero-left">
      <span id="ag-ac-hero-avatar-ring" class="ag-ac-avatar-ring" data-paid-ring="false">
        <span class="ag-ac-avatar-ring-gap">
          <div id="ag-ac-hero-avatar" class="ag-ac-avatar" style="background:#2563eb">?</div>
        </span>
      </span>
      <div class="ag-ac-hero-meta">
        <div class="ag-ac-hero-name-row">
          <span id="ag-ac-hero-name" class="ag-ac-hero-name">--</span>
          <span id="ag-ac-hero-active-tag" class="ag-ac-mini-tag is-active" data-i18n="accountsPage.activeUse">当前使用</span>
          <span id="ag-ac-hero-status-tag" class="ag-ac-mini-tag is-danger" hidden></span>
        </div>
        <div id="ag-ac-hero-email" class="ag-ac-hero-email">--</div>
        <div id="ag-ac-hero-api-value" class="ag-ac-hero-api-value" hidden></div>
        <div id="ag-ac-hero-partial-history-warn" class="ag-ac-partial-history-banner" data-partial-history="false" role="status" hidden></div>
      </div>
    </div>
    <div id="ag-ac-hero-plan-pill" class="ag-ac-plan-pill">—</div>
  </div>

  <!-- 页头与真实操作按钮区 -->
  <header class="ag-ns-header" style="margin-bottom:14px">
    <div class="ag-ns-title-wrap">
      <h1 class="ag-ns-title">
        <span data-i18n="accountsPage.heading">账号管理与切换</span>
        <span id="ag-ac-total-badge" class="ag-ac-count-badge">0</span>
      </h1>
      <p id="ag-ac-subtitle" class="ag-ns-subtitle" data-i18n="accountsPage.subtitle">管理已登记账号、查看 5H 与 7D 配额快照与共享池对账</p>
    </div>
    <div class="ag-ns-header-links">
      <button type="button" id="ag-ac-btn-refresh" class="ag-ns-btn" data-ag-ac-action="refreshCurrent">
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.45-3.72"/><path d="M13.5 2.8v2.7h-2.7"/></svg>
        <span data-i18n="accountsPage.btnRefreshCurrent">刷新当前账号</span>
      </button>
      <button type="button" id="ag-ac-btn-import-current" class="ag-ns-btn" data-ag-ac-action="importCurrent" data-i18n="accounts.importCurrent">导入当前</button>
      <button type="button" id="ag-ac-btn-import-tools" class="ag-ns-btn" data-ag-ac-action="importTools" hidden>
        <span id="ag-ac-btn-import-tools-lbl" data-i18n="accountsPage.btnImportTools">导入 Tools</span>
      </button>
      <button type="button" id="ag-ac-btn-add" class="ag-ns-btn is-primary" data-ag-ac-action="addAccount" data-i18n="accountsPage.btnAddAccount">添加账号</button>
    </div>
  </header>

  <div id="ag-ac-feedback" class="ag-ns-note-box" role="status" aria-live="polite" style="margin-bottom:12px" hidden></div>
  <div id="ag-ac-pending-restart-bar" class="ag-ac-restart-bar" hidden>
    <span id="ag-ac-pending-restart-text" data-i18n="accountsPage.pendingRestartHint">账号凭据已更新，重启客户端后立即生效</span>
    <button type="button" id="ag-ac-btn-restart-client" class="ag-ns-btn is-primary ag-ns-btn-compact" data-ag-ac-action="restartHost" data-i18n="ns.btn.restartClientNow">立即重启客户端</button>
  </div>

  <!-- 搜索、真实套餐筛选胶囊、高余量优先、隐藏邮箱与列表/卡片视图切换 -->
  <div class="ag-ac-toolbar">
    <div class="ag-ac-search-wrap">
      <svg class="ag-ac-search-icon" viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="7" cy="7" r="4.5"/><path d="M10.4 10.4 13.8 13.8"/></svg>
      <input type="search" id="ag-ac-search" class="ag-ac-search-input" data-i18n-placeholder="accountsPage.searchPlaceholder" data-i18n-aria="accountsPage.searchPlaceholder" placeholder="搜索账号名、邮箱或备注" autocomplete="off" />
    </div>
    <div id="ag-ac-plan-filters" class="ag-ac-filter-pills" role="tablist" aria-label="按套餐筛选" data-i18n-aria="accountsPage.filterAria"></div>
    <button type="button" id="ag-ac-btn-hide-email" class="ag-ns-btn" aria-pressed="false" data-ag-ac-toggle-hide-email="true" title="隐藏邮箱">
      <svg id="ag-ac-eye-icon" class="ag-ac-eye-open" viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 8s2.4-4 6.5-4 6.5 4 6.5 4-2.4 4-6.5 4-6.5-4-6.5-4Z"/><circle cx="8" cy="8" r="1.9"/></svg>
      <span id="ag-ac-btn-hide-email-lbl" data-i18n="accountsPage.hideEmail">隐藏邮箱</span>
    </button>
    <div class="ag-ns-seg" role="radiogroup" id="ag-ac-view-toggle" aria-labelledby="ag-ac-view-list ag-ac-view-cards">
      <button type="button" id="ag-ac-view-list" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-ac-view="list" data-i18n="accountsPage.viewList">列表</button>
      <button type="button" id="ag-ac-view-cards" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-ac-view="cards" data-i18n="accountsPage.viewCards">卡片</button>
    </div>
  </div>

  <!-- 账号主表格/卡片容器（三区高密度排版） -->
  <div class="ag-ns-group">
    <div class="ag-ns-card">
      <div id="ag-ac-list-header" class="ag-ac-list-header">
        <span data-i18n="accountsPage.colAccount">账号</span>
        <span data-i18n="accountsPage.colQuota">模型配额</span>
        <span class="ag-ac-col-right-head" data-i18n="accountsPage.colActions">操作</span>
      </div>
      <div id="ag-ac-rows" class="ag-ac-rows"></div>
      <div id="ag-ac-pagination" class="ag-ac-pagination" hidden>
        <span id="ag-ac-page-summary" aria-live="polite" aria-atomic="true"></span>
        <div class="ag-ac-page-btns">
          <button type="button" id="ag-ac-page-prev" class="ag-ac-op-btn" data-i18n="accountsPage.pagePrev">上一页</button>
          <span id="ag-ac-page-num" style="font-variant-numeric:tabular-nums">1 / 1</span>
          <button type="button" id="ag-ac-page-next" class="ag-ac-op-btn" data-i18n="accountsPage.pageNext">下一页</button>
        </div>
      </div>
    </div>
  </div>

  <!-- 额度查询与直接调用风控设置卡片 -->
  <div id="ag-ac-sec-quota-policy" class="ag-ns-group" data-section-id="settings-quota-policy-card">
    <div class="ag-ns-card">
      <div id="ag-ac-row-perTurnQuotaStatsEnabled" class="ag-ns-row is-switch-row" data-switch-row="perTurnQuotaStatsEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ac-title-perTurnQuotaStatsEnabled" class="ag-ns-row-title" data-i18n="ns.perTurnQuota.title">每轮额度统计</div>
          <div id="ag-ac-desc-perTurnQuotaStatsEnabled" class="ag-ns-row-desc" data-i18n="ns.perTurnQuota.desc">每轮对话前后刷新一次当前账号的额度，用来统计每轮和每天的用量. 请求由 Antigravity 客户端自己发出，和你手动打开额度面板时一样. </div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <button type="button" id="ag-ac-sw-perTurnQuotaStatsEnabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ac-switch="perTurnQuotaStatsEnabled" aria-labelledby="ag-ac-title-perTurnQuotaStatsEnabled" aria-describedby="ag-ac-desc-perTurnQuotaStatsEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ac-row-directBackupAccountQuotaQueryEnabled" class="ag-ns-row is-switch-row" data-switch-row="directBackupAccountQuotaQueryEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ac-title-directBackupAccountQuotaQueryEnabled" class="ag-ns-row-title" data-i18n="ns.directBackupQuota.title">允许插件直接请求 Google 接口（有封号风险）</div>
          <div id="ag-ac-desc-directBackupAccountQuotaQueryEnabled" class="ag-ns-row-desc" data-i18n="ns.directBackupQuota.desc">开启后，插件会自己请求 Google 的接口，用于：查询备用账号额度、用 Google 登录添加账号、下一句预测. Google 曾告知其他第三方工具，这类请求可能导致账号被标记. 默认关闭，请自行判断是否开启. </div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <button type="button" id="ag-ac-sw-directBackupAccountQuotaQueryEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ac-switch="directBackupAccountQuotaQueryEnabled" aria-labelledby="ag-ac-title-directBackupAccountQuotaQueryEnabled" aria-describedby="ag-ac-desc-directBackupAccountQuotaQueryEnabled"></button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <!-- 页尾独立折叠区 1：历史阈值提醒规则 -->
  <details id="ag-ns-sec-accounts" class="ag-ac-details-section" data-section-id="settings-accounts-card">
    <summary class="ag-ac-details-summary">
      <span data-i18n="accountsPage.secRules">阈值提醒与历史规则</span>
      <span id="ag-ns-autoswitch-pill" class="ag-ns-pill" data-i18n="accountsPage.prodAlertOnlyBadge">本地提醒模式</span>
    </summary>
    <div class="ag-ac-details-body">
      <div id="ag-ns-row-autoSwitchEnabled" class="ag-ns-row is-switch-row" data-switch-row="autoSwitchEnabled">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-autoSwitchEnabled" class="ag-ns-row-title" data-i18n="ns.autoSwitchMaster.title">启用阈值自动切号</div>
          <div id="ag-ns-desc-autoSwitchEnabled" class="ag-ns-row-desc" data-i18n="ns.autoSwitchMaster.desc">开启后按下方监控额度与阈值条件自动评估并切号</div>
          <div id="ag-ns-autoswitch-backup-note" class="ag-ac-backup-note" data-i18n="accounts.autoSwitchBackupNote">备用账号的额度是上次使用时的记录，可能不准. </div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <span id="ag-ns-status-autoSwitchEnabled" class="ag-ns-switch-state" data-ag-ns-sw-status="autoSwitchEnabled" aria-live="polite" hidden></span>
            <button type="button" id="ag-ns-sw-autoSwitchEnabled" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-ac-switch="autoSwitchEnabled" aria-labelledby="ag-ns-title-autoSwitchEnabled" aria-describedby="ag-ns-desc-autoSwitchEnabled"></button>
          </div>
        </div>
      </div>

      <div id="ag-ac-row-autoSwitchTarget" class="ag-ns-row ag-ns-row-stack">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-autoSwitchTarget" class="ag-ns-row-title" data-i18n="accounts.quotaTargetLabel">监控额度</div>
          <div class="ag-ns-row-desc" data-i18n="ns.autoSwitchTarget.desc">可多选 Gemini 或 Claude / GPT 的 5H 与 7D 额度，任一达阈值即切号，候选需全达标</div>
        </div>
        <div class="ag-ns-control" style="width:100%;margin-top:6px;">
          <div id="ag-ns-autoswitch-targets" class="ag-ns-cand-list" role="group" aria-labelledby="ag-ns-title-autoSwitchTarget">
            <label class="ag-ns-cand-chip is-checked" data-target-key="shared_gemini_main:5h">
              <input type="checkbox" value="shared_gemini_main:5h" checked />
              <span data-i18n="accounts.target.gemini5h">Gemini 5H 额度</span>
            </label>
            <label class="ag-ns-cand-chip" data-target-key="shared_gemini_main:7d">
              <input type="checkbox" value="shared_gemini_main:7d" />
              <span data-i18n="accounts.target.gemini7d">Gemini 7D 额度</span>
            </label>
            <label class="ag-ns-cand-chip" data-target-key="shared_3p_pool:5h">
              <input type="checkbox" value="shared_3p_pool:5h" />
              <span data-i18n="accounts.target.claude5h">Claude / GPT 5H 额度</span>
            </label>
            <label class="ag-ns-cand-chip" data-target-key="shared_3p_pool:7d">
              <input type="checkbox" value="shared_3p_pool:7d" />
              <span data-i18n="accounts.target.claude7d">Claude / GPT 7D 额度</span>
            </label>
          </div>
        </div>
      </div>

      <div id="ag-ac-row-autoSwitchRule" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-autoSwitchRule" class="ag-ns-row-title" data-i18n="ns.autoSwitchRule.title">触发口径与阈值百分比</div>
          <div class="ag-ns-row-desc" data-i18n="ns.autoSwitchRule.desc">修改规则后请点击保存规则</div>
        </div>
        <div class="ag-ns-control ag-ns-control-pair">
          <select id="ag-ns-sel-autoSwitchMetric" class="ag-ns-select" data-ag-ns-select="autoSwitchMetric" aria-labelledby="ag-ns-title-autoSwitchRule">
            <option value="remaining_pct" data-i18n="accounts.modeRemaining">剩余额度低于或等于</option>
            <option value="used_pct" data-i18n="accounts.modeUsed">已用额度达到或超过</option>
          </select>
          <span class="ag-ns-unit-input-wrap" title="1–95%">
            <input id="ag-ns-inp-autoSwitchThreshold" class="ag-ns-input ag-ns-input-sm" type="number" min="1" max="95" value="10" data-ag-ns-input="autoSwitchThreshold" aria-labelledby="ag-ns-title-autoSwitchRule" />
            <span class="ag-ns-unit-suffix" aria-hidden="true">%</span>
          </span>
        </div>
      </div>

      <div id="ag-ac-row-autoSwitchAutoRestart" class="ag-ns-row is-switch-row" data-switch-row="autoSwitchAutoRestart">
        <div class="ag-ns-row-text">
          <div id="ag-ns-title-autoSwitchAutoRestart" class="ag-ns-row-title" data-i18n="ns.autoSwitchAutoRestart.title">切号后自动重启客户端</div>
          <div id="ag-ns-desc-autoSwitchAutoRestart" class="ag-ns-row-desc" data-i18n="ns.autoSwitchAutoRestart.desc">开启后在满足空闲单窗条件时自动重启客户端生效. 关闭后切号仅写入凭据并提示手动重启</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-switch-wrap">
            <button type="button" id="ag-ns-sw-autoSwitchAutoRestart" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-ac-switch="autoSwitchAutoRestart" aria-labelledby="ag-ns-title-autoSwitchAutoRestart" aria-describedby="ag-ns-desc-autoSwitchAutoRestart"></button>
          </div>
        </div>
      </div>

      <div class="ag-ns-row ag-ns-row-stack">
        <div id="ag-ns-autoswitch-live-summary" class="ag-ns-note-box"></div>
        <div id="ag-ns-autoswitch-cmd-hint" class="ag-ns-note-box" hidden style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px;">
          <code id="ag-ns-autoswitch-cmd-text" style="font-family:var(--ag-ns-mono,monospace);font-size:12px;word-break:break-all;"></code>
          <button type="button" id="ag-ns-autoswitch-cmd-copy" class="ag-ns-btn" style="flex-shrink:0;" data-i18n="accounts.copyCmd">复制命令</button>
        </div>
      </div>

      <div id="ag-ac-row-autoSwitchCandidates" class="ag-ns-row ag-ns-row-stack">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title-bar">
            <div id="ag-ac-cand-header" class="ag-ns-row-title" data-i18n="accounts.candidatesLabel">允许切入的候选账号</div>
            <span id="ag-ac-cand-status-pill" class="ag-ns-pill" hidden></span>
          </div>
          <div id="ag-ns-autoswitch-candidates" class="ag-ns-cand-list"></div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-ns-btn-save-autoswitch" class="ag-ns-btn is-primary" data-ag-ac-action="saveAutoSwitch" data-i18n="accounts.saveRule">保存切号规则</button>
        </div>
      </div>

      <details id="ag-ac-webhook-details" class="ag-ac-subdetails" style="margin:6px 0 2px;border-top:1px solid var(--ag-ns-border,rgba(255,255,255,0.08));padding-top:6px;">
        <summary style="display:flex;align-items:center;justify-content:space-between;cursor:pointer;padding:6px 4px;font-size:12.5px;font-weight:450;user-select:none;">
          <span data-i18n="ns.webhook.secTitle">切号与低额度 Webhook 通知</span>
          <span id="ag-ac-webhook-pill" class="ag-ns-pill" data-i18n="prefs.stateOff">关闭</span>
        </summary>
        <div class="ag-ac-webhook-body" style="padding-top:4px;">
          <div id="ag-ac-row-webhookEnabled" class="ag-ns-row is-switch-row" data-switch-row="webhookEnabled">
            <div class="ag-ns-row-text">
              <div id="ag-ns-title-webhookEnabled" class="ag-ns-row-title" data-i18n="ns.webhook.enableTitle">启用 Webhook 消息推送</div>
              <div id="ag-ns-desc-webhookEnabled" class="ag-ns-row-desc" data-i18n="ns.webhook.enableDesc">自动切号完成、失败或监控池触及阈值时推送脱敏通知，不含任何令牌或完整邮箱</div>
            </div>
            <div class="ag-ns-control">
              <div class="ag-ns-switch-wrap">
                <button type="button" id="ag-ns-sw-webhookEnabled" class="ag-ns-switch" role="switch" aria-checked="false" aria-labelledby="ag-ns-title-webhookEnabled" aria-describedby="ag-ns-desc-webhookEnabled"></button>
              </div>
            </div>
          </div>

          <div id="ag-ac-row-webhookEndpoint" class="ag-ns-row ag-ns-row-stack">
            <div style="display:flex;gap:8px;flex-wrap:wrap;width:100%;align-items:center;">
              <select id="ag-ns-sel-webhookProvider" class="ag-ns-select" style="min-width:148px;">
                <option value="generic" data-i18n="ns.webhook.provider.generic">通用 JSON POST</option>
                <option value="bark" data-i18n="ns.webhook.provider.bark">Bark (iOS)</option>
                <option value="telegram" data-i18n="ns.webhook.provider.telegram">Telegram Bot</option>
                <option value="feishu" data-i18n="ns.webhook.provider.feishu">飞书机器人</option>
                <option value="wecom" data-i18n="ns.webhook.provider.wecom">企业微信机器人</option>
                <option value="discord" data-i18n="ns.webhook.provider.discord">Discord Webhook</option>
                <option value="slack" data-i18n="ns.webhook.provider.slack">Slack Webhook</option>
              </select>
              <input id="ag-ns-inp-webhookUrl" class="ag-ns-input" style="flex:1;min-width:220px;" type="url" autocomplete="off" spellcheck="false" data-i18n-placeholder="ns.webhook.urlPlaceholder" placeholder="https://..." />
            </div>
            <input id="ag-ns-inp-webhookChatId" class="ag-ns-input" style="margin-top:6px;max-width:280px;" type="text" autocomplete="off" spellcheck="false" data-i18n-placeholder="ns.webhook.chatIdPlaceholder" placeholder="Telegram Chat ID" hidden />
          </div>

          <div id="ag-ac-row-webhookCostBudget" class="ag-ns-row ag-ns-row-stack">
            <div style="display:flex;gap:10px;flex-wrap:wrap;width:100%;align-items:flex-end;">
              <label style="display:flex;flex-direction:column;gap:4px;min-width:128px;flex:1;">
                <span class="ag-ns-row-desc" data-i18n="ns.webhook.dailyCapLabel">每日上限 (USD)</span>
                <input id="ag-ns-inp-wh-dailyCap" class="ag-ns-input" type="number" min="0" step="any" inputmode="decimal" autocomplete="off" placeholder="0" />
              </label>
              <label style="display:flex;flex-direction:column;gap:4px;min-width:128px;flex:1;">
                <span class="ag-ns-row-desc" data-i18n="ns.webhook.monthlyCapLabel">每月上限 (USD)</span>
                <input id="ag-ns-inp-wh-monthlyCap" class="ag-ns-input" type="number" min="0" step="any" inputmode="decimal" autocomplete="off" placeholder="0" />
              </label>
              <label style="display:flex;flex-direction:column;gap:4px;min-width:112px;width:124px;">
                <span class="ag-ns-row-desc" data-i18n="ns.webhook.warningPctLabel">预警阈值 (%)</span>
                <input id="ag-ns-inp-wh-warningPct" class="ag-ns-input" type="number" min="1" max="99" step="1" inputmode="numeric" autocomplete="off" value="80" />
              </label>
            </div>
            <div class="ag-ns-row-desc" style="margin-top:4px;" data-i18n="ns.webhook.costBudgetHint">填 0 或留空表示不启用对应周期费用告警，仅发送通知不拦截请求</div>
          </div>

          <div id="ag-ac-row-webhookActions" class="ag-ns-row ag-ns-row-stack">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;width:100%;">
              <div class="ag-ns-cand-list" style="margin:0;">
                <label id="ag-ns-lbl-wh-success" class="ag-ns-cand-chip is-checked">
                  <input type="checkbox" id="ag-ns-chk-wh-success" checked />
                  <span data-i18n="ns.webhook.evSuccess">切号成功</span>
                </label>
                <label id="ag-ns-lbl-wh-failed" class="ag-ns-cand-chip is-checked">
                  <input type="checkbox" id="ag-ns-chk-wh-failed" checked />
                  <span data-i18n="ns.webhook.evFailed">切号失败</span>
                </label>
                <label id="ag-ns-lbl-wh-low" class="ag-ns-cand-chip is-checked">
                  <input type="checkbox" id="ag-ns-chk-wh-low" checked />
                  <span data-i18n="ns.webhook.evQuotaLow">低额度预警</span>
                </label>
                <label id="ag-ns-lbl-wh-cost-warn" class="ag-ns-cand-chip is-checked">
                  <input type="checkbox" id="ag-ns-chk-wh-cost-warn" checked />
                  <span data-i18n="ns.webhook.evCostWarning">费用预警</span>
                </label>
                <label id="ag-ns-lbl-wh-cost-exceeded" class="ag-ns-cand-chip is-checked">
                  <input type="checkbox" id="ag-ns-chk-wh-cost-exceeded" checked />
                  <span data-i18n="ns.webhook.evCostExceeded">费用超限</span>
                </label>
              </div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <button type="button" id="ag-ns-btn-test-webhook" class="ag-ns-btn" data-i18n="ns.webhook.testBtn">发送测试通知</button>
                <button type="button" id="ag-ns-btn-save-webhook" class="ag-ns-btn is-primary" data-i18n="ns.webhook.saveBtn">保存通知设置</button>
              </div>
            </div>
            <div id="ag-ac-webhook-status" class="ag-ns-row-desc" aria-live="polite" style="margin-top:6px;" hidden></div>
          </div>
        </div>
      </details>
    </div>
  </details>

  <!-- 页尾独立折叠区 2：本机消耗与共享账号额度对照 -->
  <details id="ag-ac-sec-compare" class="ag-ac-details-section">
    <summary class="ag-ac-details-summary">
      <span data-i18n="accountsPage.secCompare">本机消耗与共享账号额度对照</span>
      <span id="ag-ac-compare-count" class="ag-ac-count-badge">0</span>
    </summary>
    <div class="ag-ac-details-body">
      <div id="ag-ac-compare-list" class="ag-ns-row ag-ns-row-stack"></div>
    </div>
  </details>

  <!-- 开启直接请求 Google 接口的二次风险确认框 -->
  <div id="ag-ac-direct-query-confirm" class="ag-ac-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ag-ac-dq-confirm-title" hidden>
    <div class="ag-ac-modal-card">
      <h3 id="ag-ac-dq-confirm-title" class="ag-ac-modal-title">
        <span data-i18n="ns.directBackupQuota.confirmTitle">确认开启「允许插件直接请求 Google 接口（有封号风险）」？</span>
        <span class="ag-ac-modal-badge-risk" data-i18n="ns.riskBadge">风险提示</span>
      </h3>
      <p id="ag-ac-dq-confirm-body" class="ag-ac-modal-body" data-i18n="ns.directBackupQuota.confirmBody">开启后，插件会自己请求 Google 的接口（cloudcode-pa.googleapis.com / oauth2.googleapis.com），用于：查询备用账号额度、用 Google 登录添加账号、下一句预测. Google 曾告知其他第三方工具，这类请求可能导致账号被标记或受限. 开启后仍受全局频率限制约束，是否确认承担风险并开启？</p>
      <div class="ag-ac-modal-actions">
        <button type="button" id="ag-ac-dq-confirm-cancel" class="ag-ns-btn" data-i18n="ns.directBackupQuota.confirmCancel">保持关闭</button>
        <button type="button" id="ag-ac-dq-confirm-ok" class="ag-ns-btn is-danger" data-i18n="ns.directBackupQuota.confirmOk">我已知晓风险，确认开启</button>
      </div>
    </div>
  </div>

  <!-- 关闭直接请求时点击「添加账号」的引导提示框 -->
  <div id="ag-ac-add-blocked-modal" class="ag-ac-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ag-ac-add-blocked-title" hidden>
    <div class="ag-ac-modal-card">
      <h3 id="ag-ac-add-blocked-title" class="ag-ac-modal-title">
        <span data-i18n="accounts.addBlockedTitle">需要开启直接请求，或改用导入当前账号</span>
      </h3>
      <p id="ag-ac-add-blocked-body" class="ag-ac-modal-body" data-i18n="accounts.addBlockedBody">用 Google 登录添加账号需要开启「允许插件直接请求 Google 接口（有封号风险）」. 也可以先在 Antigravity 里登录这个账号，再点「导入当前账号」，不需要开启. </p>
      <div class="ag-ac-modal-actions">
        <button type="button" id="ag-ac-add-blocked-cancel" class="ag-ns-btn" data-i18n="accounts.addBlockedCancelBtn">取消</button>
        <button type="button" id="ag-ac-add-blocked-enable" class="ag-ns-btn" data-i18n="accounts.addBlockedEnableBtn">开启直接请求并登录</button>
        <button type="button" id="ag-ac-add-blocked-import" class="ag-ns-btn is-primary" data-i18n="accounts.addBlockedImportBtn">导入当前账号</button>
      </div>
    </div>
  </div>

  <div id="ag-ac-toast" class="ag-ns-toast" role="status" aria-live="polite" hidden></div>
</section>
`.trim();
  }

  function createAccountsUiLocalState() {
    return {
      searchQuery: '',
      planFilter: 'all',
      sortByHighQuota: false,
      viewMode: 'list',
      page: 1,
      pageSize: 8,
      expandedIds: new Set(),
      revealedEmailIds: new Set(),
      pendingConfirm: null,
      switchingEmail: '',
      refreshingEmails: new Set(),
      refreshMotions: new Map(),
      lastData: null,
      lastHeroSig: '',
      lastFiltersSig: '',
      lastRowsSig: '',
      lastCompareSig: '',
      pointerLockUntil: 0,
      deferredRenderTimer: null,
      deferredData: null,
      searchRafId: null,
      searchRafUsingTimeout: false,
      searchFlushCount: 0,
      itemMap: new Map(),
      switchOptimistic: new Map(),
      switchSeq: 0,
      inlineRowHints: new Map()
    };
  }

  var RETIRED_UI_ACCOUNT_MODEL_RE = /\bargon\b|(?:^|[^a-z0-9])m(?:417|418|419|668|681)\b|\bgemini[-\s._]*(?:3(?:\.[0-9]+)?|2(?:\.[0-9]+)?|1(?:\.[0-9]+)?)[-\s._]*flash\b|\b(?:3\.[0-9]+|2\.[0-9]+)[-\s._]*flash\b|\bflash[-\s._]*(?:image|lite|tiered|thinking|worker)\b|\bnano[-\s._]*banana\b|\bgemini-4-hydrogen-sonar\b|\bgemini-flash-worker-agy\b|^flash$/i;
  var EXTERNAL_UI_CUSTOM_MODEL_RE = /(?:^|[\s:|/])cv-[a-z0-9_-]{6,}\b|\b(?:model_placeholder_m1[5-9]\d{2}|placeholder-m1[5-9]\d{2}|m1[5-9]\d{2})\b|\bproduct:(?:deepseek|qwen|grok|kimi|minimax|zhipu|mistral|openrouter|ollama|other):|\b(?:deepseek|qwen|qwq|grok|kimi|moonshot|minimax|glm|chatglm|zhipu|mistral|mixtral|codestral|devstral|openrouter|ollama|lmstudio|siliconflow|doubao)\b/i;

  function isExcludedUiAccountModel(rawLabel, extraHay, entry) {
    if (entry && typeof entry === 'object') {
      if (entry.isCustom === true || entry.isExternal === true || entry.source === 'custom') return true;
      var v = String(entry.vendor || '').trim().toLowerCase();
      if (v && v !== 'google' && v !== 'anthropic' && v !== 'openai') return true;
    }
    var clean = String(rawLabel == null ? '' : rawLabel).trim();
    var hay = clean + ' ' + String(extraHay == null ? '' : extraHay);
    return !clean || RETIRED_UI_ACCOUNT_MODEL_RE.test(clean) || RETIRED_UI_ACCOUNT_MODEL_RE.test(hay) || EXTERNAL_UI_CUSTOM_MODEL_RE.test(hay);
  }

  function resolveAccountVerifiedModelsMeta(acc, labels, lang, nowMs) {
    var gRef = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    var normLang = (gRef && typeof gRef.__AG_NORMALIZE_PANEL_LANG__ === 'function')
      ? gRef.__AG_NORMALIZE_PANEL_LANG__(lang || 'zh-CN')
      : String(lang || 'zh-CN');
    var trLocal = function (zhCn, zhTw, en, vars) {
      if (gRef && typeof gRef.__AG_TR__ === 'function') return gRef.__AG_TR__(normLang, zhCn, zhTw, en, vars);
      var out = ({ 'zh-CN': zhCn, 'zh-TW': zhTw, en: en })[normLang] || en;
      if (vars && typeof vars === 'object') {
        out = String(out).replace(/\{(\w+)\}/g, function (_, k) { return vars[k] !== undefined ? String(vars[k]) : ''; });
      }
      return out;
    };

    var vm = acc && acc.verifiedModels && typeof acc.verifiedModels === 'object' ? acc.verifiedModels : null;
    var families = [];
    var models = [];
    var verifiedAtMs = Number(vm?.verifiedAtMs || acc?.quotaSnapshot?.verifiedAtMs || acc?.quotaSnapshot?.fetchedAtMs || acc?.lastQuotaUpdatedAtMs || 0) || null;
    var isVerified = false;

    var familyRank = { neon: 0, carbon: 1, helium: 2, hydrogen: 3, orchestrator: 4, claude: 5, gpt: 6, pro: 7 };
    var familyMap = new Map();
    var seenModels = new Set();
    var noteFamilyOnly = function (rawFamily) {
      var clean = String(rawFamily == null ? '' : rawFamily).trim();
      if (!clean || /\bargon\b/i.test(clean) || isExcludedUiAccountModel(clean, '')) return;
      var low = clean.toLowerCase();
      if (/\borchestrator\b/i.test(low)) {
        if (!familyMap.has('Orchestrator')) familyMap.set('Orchestrator', familyRank.orchestrator);
        return;
      }
      var gmM = low.match(/\b(neon|carbon|helium|hydrogen)\b/i);
      if (gmM) {
        var k = gmM[1].toLowerCase();
        var lbl = k.charAt(0).toUpperCase() + k.slice(1);
        if (!familyMap.has(lbl)) familyMap.set(lbl, familyRank[k] != null ? familyRank[k] : 9);
        return;
      }
      if (low.indexOf('claude') >= 0) {
        var cl = (low.indexOf('5.5') >= 0 || low.indexOf('5-5') >= 0) ? 'Claude 5.5' : (low.indexOf('4.6') >= 0 ? 'Claude 4.6' : 'Claude');
        if (cl !== 'Claude' && familyMap.has('Claude')) familyMap.delete('Claude');
        if (cl === 'Claude' && (familyMap.has('Claude 5.5') || familyMap.has('Claude 4.6'))) return;
        if (!familyMap.has(cl)) familyMap.set(cl, familyRank.claude);
        return;
      }
      if (low.indexOf('gpt') >= 0 || low.indexOf('120b') >= 0) {
        var gl = low.indexOf('oss') >= 0 ? 'GPT-OSS' : 'GPT-120B';
        if (!familyMap.has(gl)) familyMap.set(gl, familyRank.gpt);
        return;
      }
      if (!familyMap.has(clean)) familyMap.set(clean, 8);
    };
    var noteModel = function (rawName, extraHay, entry) {
      var clean = String(rawName == null ? '' : rawName).trim();
      var hay = (clean + ' ' + String(extraHay || '')).toLowerCase();
      if (!clean || /\bargon\b/i.test(hay) || isExcludedUiAccountModel(clean, extraHay, entry)) return;
      if (/^(?:chat_\d+|tab_|gemini-flash-worker-agy)$/i.test(clean)) return;
      var lowKey = clean.toLowerCase();
      if (!seenModels.has(lowKey)) {
        seenModels.add(lowKey);
        models.push(clean);
      }
      noteFamilyOnly(clean + ' ' + String(extraHay || ''));
    };

    var collectFromQuotaSnapshot = function (qs) {
      if (!qs || typeof qs !== 'object') return;
      var gm = qs.groupedModels && typeof qs.groupedModels === 'object' ? qs.groupedModels : null;
      if (gm) {
        var bms = Array.isArray(gm.baseModels) ? gm.baseModels : [];
        for (var bi = 0; bi < bms.length; bi++) {
          var bm = bms[bi];
          if (!bm || typeof bm !== 'object' || bm.unavailable || bm.noPermission) continue;
          var pHay = Array.isArray(bm.presets) ? bm.presets.map(function (p) { return (p?.modelId || '') + ' ' + (p?.alias || ''); }).join(' ') : '';
          noteModel(bm.label || bm.productLabel || bm.displayName || bm.defaultModelId || '', (bm.key || '') + ' ' + (bm.productKey || '') + ' ' + (bm.defaultModelId || '') + ' ' + pHay, bm);
        }
        var orch = gm.orchestrator;
        if (orch && typeof orch === 'object' && orch.hasOrchestrator && !orch.allUnavailable) {
          var prs = Array.isArray(orch.presets) ? orch.presets.filter(function (p) { return p && !p.unavailable && !p.noPermission; }) : [];
          if (prs.length > 0) {
            for (var oi = 0; oi < prs.length; oi++) {
              noteModel(prs[oi].label || 'Orchestrator', (prs[oi].modelId || '') + ' ' + (prs[oi].alias || ''), prs[oi]);
            }
          } else {
            noteModel(orch.label || 'Orchestrator', 'orchestrator', orch);
          }
        }
      }
      var snapPools = Array.isArray(qs.pools) ? qs.pools : [];
      for (var pi = 0; pi < snapPools.length; pi++) {
        var pl = snapPools[pi];
        if (!pl || pl.noPermission) continue;
        var pModels = Array.isArray(pl.models) ? pl.models : [];
        for (var mi = 0; mi < pModels.length; mi++) {
          var mm = pModels[mi];
          if (!mm || mm.noPermission) continue;
          var mName = mm.productLabel || mm.label || mm.displayName || mm.productKey || mm.modelId || '';
          var mExtra = [mm.productKey, mm.modelId].concat(Array.isArray(mm.modelIds) ? mm.modelIds : [], Array.isArray(mm.aliases) ? mm.aliases : []).filter(Boolean).join(' ');
          noteModel(mName, mExtra, mm);
        }
      }
      var availArr = Array.isArray(qs.availableModels) ? qs.availableModels : [];
      for (var ai = 0; ai < availArr.length; ai++) {
        var av = availArr[ai];
        if (typeof av === 'string') noteModel(av, av);
        else if (av && typeof av === 'object' && !av.noPermission && !av.disabled) noteModel(av.label || av.displayName || av.name || av.modelId || '', (av.modelId || '') + ' ' + (av.model || ''), av);
      }
      var cfgArr = Array.isArray(qs.clientModelConfigs) ? qs.clientModelConfigs : [];
      for (var ci = 0; ci < cfgArr.length; ci++) {
        var cf = cfgArr[ci];
        if (!cf || typeof cf !== 'object' || cf.noPermission || cf.disabled) continue;
        noteModel(cf.label || cf.displayName || cf.modelId || '', (cf.modelId || '') + ' ' + (cf.modelOrAlias?.model || ''), cf);
      }
    };

    if (vm && vm.status === 'verified' && Array.isArray(vm.families) && vm.families.length > 0) {
      var rawVmModels = Array.isArray(vm.models) ? vm.models : [];
      for (var vmi = 0; vmi < rawVmModels.length; vmi++) {
        noteModel(rawVmModels[vmi], '');
      }
      for (var vfi = 0; vfi < vm.families.length; vfi++) {
        noteFamilyOnly(vm.families[vfi]);
      }
      if (acc?.quotaSnapshot) {
        collectFromQuotaSnapshot(acc.quotaSnapshot);
      }
      if (familyMap.size > 0 || models.length > 0) {
        isVerified = true;
        families = Array.from(familyMap.entries())
          .sort(function (a, b) { return (a[1] - b[1]) || a[0].localeCompare(b[0]); })
          .map(function (entry) { return entry[0]; })
          .filter(function (v) { return v && !/\bargon\b/i.test(v); })
          .filter(function (v) { return !isExcludedUiAccountModel(v, ''); });
        models = models
          .filter(function (v) { return v && !/\bargon\b/i.test(v); })
          .filter(function (v) { return !isExcludedUiAccountModel(v, ''); });
      }
    } else {
      collectFromQuotaSnapshot(acc?.quotaSnapshot);
      if (models.length > 0 || familyMap.size > 0) {
        isVerified = true;
        families = Array.from(familyMap.entries())
          .sort(function (a, b) { return (a[1] - b[1]) || a[0].localeCompare(b[0]); })
          .map(function (entry) { return entry[0]; })
          .filter(function (v) { return v && !/\bargon\b/i.test(v); })
          .filter(function (v) { return !isExcludedUiAccountModel(v, ''); });
      }
    }

    var fallbackCaps = !isVerified
      ? (Array.isArray(acc?.capabilities) ? acc.capabilities : [])
        .map(function (v) { return String(v == null ? '' : v).trim(); })
        .filter(function (v) { return v && !/\bargon\b/i.test(v); })
        .filter(function (v) { return !isExcludedUiAccountModel(v, ''); })
      : [];

    var verifyTimeText = '';
    if (verifiedAtMs > 0) {
      try {
        var vd = new Date(verifiedAtMs);
        var absT = vd.getFullYear() + '/' + String(vd.getMonth() + 1).padStart(2, '0') + '/' + String(vd.getDate()).padStart(2, '0')
          + ' ' + String(vd.getHours()).padStart(2, '0') + ':' + String(vd.getMinutes()).padStart(2, '0');
        var relT = formatRelativeQuotaAge(verifiedAtMs, nowMs, lang);
        verifyTimeText = relT ? (absT + ' · ' + relT) : absT;
      } catch { }
    }

    var tooltip = '';
    if (isVerified) {
      var headLine = verifyTimeText
        ? trLocal('实时核实可用模型 · {time}', '即時核實可用模型 · {time}', 'Live verified models · {time}', { time: verifyTimeText })
        : trLocal('实时核实可用模型', '即時核實可用模型', 'Live verified models');
      var listLine = (models.length ? models : families).join('、');
      tooltip = headLine + (listLine ? ('\n' + trLocal('可用清单：', '可用清單：', 'Available: ') + listLine) : '');
    } else {
      var tierRef = vm?.inferredTierHint || acc?.tierName || acc?.tierCode || (labels && labels.planUnknown) || '';
      tooltip = trLocal(
        '尚未拉取实时模型列表快照，点击刷新或切换账号后自动核实{tier}',
        '尚未取得即時模型清單快照，點擊重新整理或切換帳號後自動核實{tier}',
        'Live model list not verified yet; refresh or switch account to verify{tier}',
        { tier: tierRef ? (' · ' + trLocal('套餐参考：', '方案參考：', 'Tier ref: ') + tierRef) : '' }
      );
    }

    return {
      verified: isVerified,
      families: isVerified ? families : fallbackCaps,
      models: models,
      verifiedAtMs: verifiedAtMs,
      tooltip: tooltip,
      unverifiedLabel: trLocal('模型待核实', '模型待核實', 'Models unverified')
    };
  }

  function isValidAvatarSrcSafe(url) {
    if (typeof url !== 'string') return false;
    var s = url.trim();
    return /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(s) || /^https?:\/\//i.test(s);
  }

  function computePrimaryQuotaScore(acc) {
    if (!acc || acc.suspended) return -2;
    var pools = Array.isArray(acc.quotaSnapshot?.pools) ? acc.quotaSnapshot.pools.filter(Boolean) : [];
    if (!pools.length) return -1;
    var best = -1;
    for (var i = 0; i < pools.length; i++) {
      var pl = pools[i];
      if (!pl || pl.noPermission) continue;
      var bkts = Array.isArray(pl.buckets) ? pl.buckets.filter(Boolean) : [];
      var b5 = bkts.find(function (b) { return b.windowKey === '5h' || b.windowShort === '5h'; });
      var frac = b5?.remainingFraction ?? bkts[0]?.remainingFraction ?? pl.remainingFraction;
      if (frac !== null && frac !== undefined && Number.isFinite(Number(frac))) {
        var score = Number(frac) * 100 + (pl.poolKey === 'shared_gemini_main' ? 0.5 : 0);
        if (score > best) best = score;
      }
    }
    return best;
  }

  function pickAvatarColor(seed) {
    var palette = ['#2563eb', '#059669', '#d97706', '#0891b2', '#db2777', '#4f46e5'];
    var str = String(seed || 'a');
    var h = 0;
    for (var i = 0; i < str.length; i++) h = ((h << 5) - h + str.charCodeAt(i)) | 0;
    return palette[Math.abs(h) % palette.length];
  }

  function fillAvatarBox(doc, box, acc) {
    if (!box || !doc) return;
    var avatarUrl = isValidAvatarSrcSafe(acc?.profilePictureUrl) ? String(acc.profilePictureUrl).trim() : '';
    var fallbackInit = String(acc?.name || acc?.email || '?').trim().charAt(0).toUpperCase() || '?';
    var fallbackBg = pickAvatarColor(acc?.email || acc?.name);
    var nextSig = avatarUrl ? ('img:' + avatarUrl) : ('txt:' + fallbackBg + '|' + fallbackInit);
    if (box.getAttribute?.('data-ag-avatar-sig') === nextSig && ((box.children && box.children.length > 0) || box.textContent === fallbackInit)) {
      return;
    }
    box.setAttribute?.('data-ag-avatar-sig', nextSig);
    if (typeof box.replaceChildren === 'function') box.replaceChildren();
    else box.innerHTML = '';
    if (avatarUrl) {
      var img = doc.createElement('img');
      img.src = avatarUrl;
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', function () {
        try { img.remove(); } catch { }
        box.setAttribute?.('data-ag-avatar-sig', 'txt:' + fallbackBg + '|' + fallbackInit);
        box.style.background = fallbackBg;
        box.textContent = fallbackInit;
      });
      box.style.background = 'transparent';
      box.appendChild(img);
    } else {
      box.style.background = fallbackBg;
      box.textContent = fallbackInit;
    }
  }

  function prefersReducedMotionSafe(node) {
    try {
      var win = (node && node.ownerDocument && node.ownerDocument.defaultView) || (typeof window !== 'undefined' ? window : null);
      if (win && typeof win.matchMedia === 'function') {
        return Boolean(win.matchMedia('(prefers-reduced-motion: reduce)').matches);
      }
    } catch { }
    return false;
  }

  const REL_AGE_OFFLINE_DICT = Object.freeze({
    'zh-CN': Object.freeze({ justNow: '刚刚', minsAgo: '{n} 分钟前', hoursAgo: '{n} 小时前', daysAgo: '{n} 天前' }),
    'zh-TW': Object.freeze({ justNow: '剛剛', minsAgo: '{n} 分鐘前', hoursAgo: '{n} 小時前', daysAgo: '{n} 天前' }),
    en: Object.freeze({ justNow: 'Just now', minsAgo: '{n}m ago', hoursAgo: '{n}h ago', daysAgo: '{n}d ago' })
  });

  function formatRelativeQuotaAge(tsMs, nowMs, lang) {
    var ts = Number(tsMs);
    var now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    if (!Number.isFinite(ts) || ts <= 0) return '';
    var diff = Math.max(0, now - ts);
    var g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    var tLang = (g && typeof g.__AG_T_FOR_LANG__ === 'function') ? g.__AG_T_FOR_LANG__ : null;
    var norm = (g && typeof g.__AG_NORMALIZE_PANEL_LANG__ === 'function') ? g.__AG_NORMALIZE_PANEL_LANG__(lang) : String(lang || 'zh-CN');
    var offline = REL_AGE_OFFLINE_DICT[norm] || REL_AGE_OFFLINE_DICT.en;
    if (diff < 60000) {
      if (tLang) { var hit0 = tLang(norm, 'common.justNow'); if (hit0 && hit0 !== 'common.justNow') return hit0; }
      return offline.justNow;
    }
    var mins = Math.floor(diff / 60000);
    if (mins < 60) {
      if (tLang) { var hit1 = tLang(norm, 'common.minsAgo', { n: mins }); if (hit1 && hit1 !== 'common.minsAgo') return hit1; }
      return offline.minsAgo.replace('{n}', String(mins));
    }
    var hrs = Math.floor(mins / 60);
    if (hrs < 24) {
      if (tLang) { var hit2 = tLang(norm, 'common.hoursAgo', { n: hrs }); if (hit2 && hit2 !== 'common.hoursAgo') return hit2; }
      return offline.hoursAgo.replace('{n}', String(hrs));
    }
    var days = Math.floor(hrs / 24);
    if (tLang) { var hit3 = tLang(norm, 'common.daysAgo', { n: days }); if (hit3 && hit3 !== 'common.daysAgo') return hit3; }
    return offline.daysAgo.replace('{n}', String(days));
  }

  function formatAccountLastUsed(acc, labels, lang, nowMs, opts) {
    if (!acc) return '—';
    var ageTs = Number(acc.lastQuotaUpdatedAtMs || acc.quotaSnapshot?.fetchedAtMs || 0);
    var ageStr = ageTs > 0 ? formatRelativeQuotaAge(ageTs, nowMs, lang) : '';
    if (acc.isActive) return ageStr ? (labels.activeUse + ' · ' + ageStr) : labels.activeUse;
    if (opts && opts.directQueryEnabled === false) {
      if (ageStr) {
        var tpl = (labels && labels.backupLastRecordTag) || '{age} · 切换到该账号后更新';
        return String(tpl).replace('{age}', ageStr);
      }
      return (labels && labels.backupLastRecordNoData) || '切换到该账号后更新';
    }
    if (ageTs > 0) {
      try {
        var d = new Date(ageTs);
        var y = d.getFullYear();
        var mo = String(d.getMonth() + 1).padStart(2, '0');
        var da = String(d.getDate()).padStart(2, '0');
        var hh = String(d.getHours()).padStart(2, '0');
        var mm = String(d.getMinutes()).padStart(2, '0');
        var absStr = y + '/' + mo + '/' + da + ' ' + hh + ':' + mm;
        return ageStr ? (absStr + ' · ' + ageStr) : absStr;
      } catch { }
    }
    if (Number.isFinite(Number(acc.lastUsedAtMs)) && Number(acc.lastUsedAtMs) > 0) {
      try {
        var du = new Date(Number(acc.lastUsedAtMs));
        var yu = du.getFullYear();
        var mou = String(du.getMonth() + 1).padStart(2, '0');
        var dau = String(du.getDate()).padStart(2, '0');
        var hhu = String(du.getHours()).padStart(2, '0');
        var mmu = String(du.getMinutes()).padStart(2, '0');
        return yu + '/' + mou + '/' + dau + ' ' + hhu + ':' + mmu;
      } catch { }
    }
    return '—';
  }

  function resolvePlanBadgeMeta(acc, labels) {
    var code = String(acc?.tierCode || acc?.quotaSnapshot?.planStatus?.planTierKey || '').trim().toUpperCase();
    var spec = String(acc?.tierSpecKey || '').trim().toLowerCase();
    var rawParts = [
      acc?.planLabel,
      acc?.tierName,
      acc?.tierId,
      acc?.quotaSnapshot?.planStatus?.tierName,
      acc?.quotaSnapshot?.planStatus?.tierId,
      typeof acc?.userTier === 'string' ? acc.userTier : (acc?.userTier?.name || acc?.userTier?.id || '')
    ].map(function (v) { return String(v || '').trim(); }).filter(Boolean);
    var raw = rawParts[0] || '';
    var low = rawParts.join(' ').toLowerCase();
    if (spec === 'payg' || code === 'PAYG' || /pay[\s_-]*as[\s_-]*you[\s_-]*go|\bpayg\b|workspace\s+ai\s+credits/.test(low)) {
      return { key: 'payg', badgeText: 'PAYG', pillText: 'Workspace Pay-As-You-Go', cls: 'is-pro' };
    }
    if (spec === 'team_premium' || code === 'TEAM_PREMIUM' || /team[\s_-]*premium|teams_tier_premium/.test(low)) {
      return { key: 'team', badgeText: '5x TEAM', pillText: 'Team Premium', cls: 'is-ultra' };
    }
    if (spec === 'team_standard' || code === 'TEAM_STANDARD' || /team[\s_-]*standard|teams_tier_standard|gemini\s+teams\b|code[\s_-]*assist[\s_-]*standard|^(?:g1[\s_-]*)?standard[\s_-]*tier$/.test(low)) {
      return { key: 'team', badgeText: 'TEAM', pillText: 'Team Standard', cls: 'is-pro' };
    }
    if (spec === 'enterprise' || code === 'ENTERPRISE' || /\benterprise\b|teams_tier_enterprise|code[\s_-]*assist[\s_-]*enterprise/.test(low)) {
      return { key: 'enterprise', badgeText: 'ENTERPRISE', pillText: 'Gemini Enterprise', cls: 'is-ultra' };
    }
    if (code.includes('ULTRA') || low.includes('ultra')) return { key: 'ultra', badgeText: 'ULTRA', pillText: 'Google AI Ultra', cls: 'is-ultra' };
    if (code.includes('PRO') || low.includes('pro')) return { key: 'pro', badgeText: 'PRO', pillText: 'Google AI Pro', cls: 'is-pro' };
    if (code.includes('PLUS') || low.includes('plus')) return { key: 'plus', badgeText: 'PLUS', pillText: 'Google AI Plus', cls: 'is-pro' };
    if (code.includes('FREE') || low.includes('free') || /\bstarter[\s_-]*quota\b/.test(low) || low.includes('免费') || low.includes('免費')) {
      return { key: 'free', badgeText: 'FREE', pillText: 'Free', cls: 'is-free' };
    }
    if (!raw || raw === '未知' || /^unknown$/i.test(raw)) {
      return { key: 'unknown', badgeText: labels.planUnknown, pillText: labels.planUnknown, cls: 'is-free' };
    }
    return { key: raw.toLowerCase(), badgeText: raw, pillText: raw, cls: '' };
  }

  function isPaidPlanForAvatarRing(acc, planMeta, tierMeta) {
    if (!acc) return false;
    if (tierMeta && typeof tierMeta.isPaid === 'boolean') return tierMeta.isPaid;
    var k = String(planMeta?.key || '').trim().toLowerCase();
    return k === 'ultra' || k === 'pro' || k === 'plus' || k === 'team' || k === 'enterprise' || k === 'payg';
  }

  function resolvePlanFilterKey(acc) {
    return resolvePlanBadgeMeta(acc, { planUnknown: 'unknown' }).key;
  }

  function resolvePlanDisplayName(key, labels) {
    if (key === 'all') return labels.filterAll;
    if (key === 'enterprise') return 'Enterprise';
    if (key === 'team') return 'Team';
    if (key === 'payg') return 'PAYG';
    if (key === 'ultra') return 'Ultra';
    if (key === 'pro') return 'Pro';
    if (key === 'plus') return 'Plus';
    if (key === 'free') return 'Free';
    if (key === 'unknown') return labels.planUnknown;
    return key;
  }

  function formatHumanPoolTitle(poolKey, poolTitle) {
    var pk = String(poolKey || '').trim().toLowerCase();
    var pt = String(poolTitle || '').trim();
    if (pk === 'shared_gemini_main' || pk === 'gemini_generic_main') return 'Gemini';
    if (pk === 'shared_3p_pool' || pk === 'claude_gpt_pool') return 'Claude / GPT';
    if (pk === 'shared_gemini_argon') return 'Gemini 4 Argon';
    if (pk === 'shared_gemini_carbon') return 'Gemini 4 Carbon';
    if (pt && !/^shared_|^group_|_main$|_pool$/i.test(pt)) return pt;
    if (pk.includes('argon')) return 'Gemini 4 Argon';
    if (pk.includes('carbon')) return 'Gemini 4 Carbon';
    if (pk.includes('claude') || pk.includes('3p') || pk.includes('gpt')) return 'Claude / GPT';
    if (pk.includes('gemini')) return 'Gemini';
    return 'Model Pool';
  }

  function formatPoolCountdown(resetTimeIso, nowMs) {
    if (!resetTimeIso) return '';
    var ms = Date.parse(resetTimeIso);
    if (!Number.isFinite(ms)) return '';
    var baseNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    var diff = ms - baseNow;
    if (diff <= 0) return '';
    var totalMin = Math.floor(diff / 60000);
    var days = Math.floor(totalMin / 1440);
    var hrs = Math.floor((totalMin % 1440) / 60);
    var mins = totalMin % 60;
    if (days > 0) return days + 'd ' + hrs + 'h';
    if (hrs > 0) return hrs + 'h ' + mins + 'm';
    return Math.max(1, mins) + 'm';
  }

  function isCountdownSoon(resetTimeIso, nowMs) {
    if (!resetTimeIso) return false;
    var ms = Date.parse(resetTimeIso);
    if (!Number.isFinite(ms)) return false;
    var baseNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    var diff = ms - baseNow;
    return diff > 0 && diff <= 2 * 3600 * 1000;
  }

  function resolveQuotaTone(pct, hasVal) {
    if (!hasVal || pct === null || pct === undefined || !Number.isFinite(Number(pct))) return 'muted';
    if (pct <= 15) return 'danger';
    if (pct <= 40) return 'warn';
    return 'ok';
  }

  function formatCompactEstTokens(n) {
    var num = Number(n);
    if (!Number.isFinite(num) || num < 0) return '';
    if (num === 0) return '0';
    if (num >= 1e9) return (num / 1e9).toFixed(num >= 1e10 ? 1 : 2).replace(/\.0+$/, '') + 'B';
    if (num >= 1e6) return (num / 1e6).toFixed(num >= 1e7 ? 1 : 2).replace(/\.0+$/, '') + 'M';
    if (num >= 1e3) return (num / 1e3).toFixed(num >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'K';
    return String(Math.round(num));
  }

  function normalizeEstWindowKey(winHint, bucket) {
    var wk = String(bucket?.windowKey || winHint || '').toLowerCase();
    var ws = String(bucket?.windowShort || '').toLowerCase();
    var bid = String(bucket?.bucketId || '').toLowerCase();
    if (wk === '5h' || ws === '5h' || wk.endsWith(':5h') || bid.includes('5h') || bid.includes('hour')) return '5h';
    if (wk === 'weekly' || wk === '7d' || ws === '7d' || wk.endsWith(':7d') || bid.includes('week') || bid.includes('7d')) return 'weekly';
    return wk || 'primary';
  }

  function formatCompactApiUsd(usd) {
    var n = Number(usd);
    if (!Number.isFinite(n) || n <= 0) return '$0.00';
    if (n >= 1000) return '$' + (n / 1000).toFixed(2).replace(/\.00$/, '') + 'K';
    if (n >= 100) return '$' + Math.round(n);
    if (n >= 10) return '$' + n.toFixed(1).replace(/\.0$/, '');
    return '$' + n.toFixed(2);
  }

  function formatExactApiUsd(usd) {
    var n = Number(usd);
    if (!Number.isFinite(n) || n <= 0) return '$0.00';
    if (n >= 1000) return '$' + n.toFixed(0);
    return '$' + n.toFixed(2);
  }

  function resolveUsageEntryForAccount(acc, usageByScope) {
    if (!acc || !usageByScope || typeof usageByScope !== 'object') return null;
    var candidates = [
      String(acc.accountScopeKey || '').trim().toLowerCase(),
      String(acc.email || '').trim().toLowerCase(),
      String(acc.accountId || '').trim().toLowerCase()
    ].filter(Boolean);
    for (var i = 0; i < candidates.length; i++) {
      if (usageByScope[candidates[i]]) return usageByScope[candidates[i]];
    }
    return null;
  }

  function buildAccountsTokenCalibrationIndex(accounts, data) {
    var byAccount = new Map();
    var usageByScope = Object.create(null);
    var acctList = Array.isArray(accounts) ? accounts : [];
    var parseStrictFinite = function (v) {
      if (v === null || v === undefined || typeof v === 'boolean' || v === '') return NaN;
      var n = Number(v);
      return Number.isFinite(n) ? n : NaN;
    };
    var parseStrictEpochMs = function (v) {
      var n = parseStrictFinite(v);
      if (!Number.isFinite(n) || n <= 0) return NaN;
      return (n > 1e9 && n < 1e11) ? n * 1000 : n;
    };
    var parsedNowMs = parseStrictEpochMs(data?.nowMs);
    var nowMs = Number.isFinite(parsedNowMs) ? parsedNowMs : Date.now();
    var CAL_TTL = { '5h': 7 * 86400000, weekly: 21 * 86400000, primary: 14 * 86400000 };

    if (data && data.accountUsageByScope && typeof data.accountUsageByScope === 'object') {
      Object.keys(data.accountUsageByScope).forEach(function (k) {
        var cleanK = String(k || '').trim().toLowerCase();
        if (cleanK && data.accountUsageByScope[k] && typeof data.accountUsageByScope[k] === 'object') {
          usageByScope[cleanK] = data.accountUsageByScope[k];
        }
      });
    }

    var putAccountEntry = function (scopeKey, poolKey, winKey, totalTokens, source, samples, priority) {
      var cleanScope = String(scopeKey || '').trim().toLowerCase();
      if (!cleanScope || !poolKey) return;
      var tNum = Number(totalTokens);
      if (!Number.isFinite(tNum) || tNum < 15000 || tNum > 1e11) return;
      var subKey = poolKey + '::' + (winKey || 'primary');
      var accMap = byAccount.get(cleanScope);
      if (!accMap) {
        accMap = new Map();
        byAccount.set(cleanScope, accMap);
      }
      var prev = accMap.get(subKey);
      if (!prev || priority >= prev.priority) {
        accMap.set(subKey, { totalTokens: Math.round(tNum), source: source, samples: samples || 1, priority: priority });
      }
    };

    for (var ai = 0; ai < acctList.length; ai++) {
      var a = acctList[ai];
      if (!a) continue;
      var sc = String(a.accountScopeKey || a.email || '').trim().toLowerCase();
      if (!sc) continue;
      var pools = Array.isArray(a.quotaSnapshot?.pools) ? a.quotaSnapshot.pools : [];
      for (var pi = 0; pi < pools.length; pi++) {
        var pl = pools[pi];
        var bkts = Array.isArray(pl?.buckets) ? pl.buckets : [];
        for (var bi = 0; bi < bkts.length; bi++) {
          var bk = bkts[bi];
          var te = bk?.tokenEstimate;
          var teTot = parseStrictFinite(te?.estTotalTokens);
          if (te && Number.isFinite(teTot) && te.estSource !== 'unreliable_cached' && te.estSource !== 'tier_ref') {
            var wk0 = normalizeEstWindowKey('', bk);
            putAccountEntry(sc, pl.poolKey, wk0, teTot, te.estSource || 'calibrated', Number(te.sampleCount) || 1, 3);
          }
        }
      }
    }

    var acctCals = data && data.accountCalibrations && typeof data.accountCalibrations === 'object' ? data.accountCalibrations : null;
    if (acctCals) {
      Object.keys(acctCals).forEach(function (rawScope) {
        var calMap = acctCals[rawScope];
        if (!calMap || typeof calMap !== 'object') return;
        var cleanScope = String(rawScope || '').trim().toLowerCase();
        Object.keys(calMap).forEach(function (entryKey) {
          var entry = calMap[entryKey];
          if (!entry || typeof entry !== 'object') return;
          if (entry.source === 'tier_ref') return;
          var tot = Number(entry.calibratedTotalTokens);
          if (!Number.isFinite(tot) || tot < 15000 || tot > 1e11) return;
          var parts = String(entryKey).split('::');
          if (parts.length < 3) return;
          var pKey = parts[1];
          var wKey = normalizeEstWindowKey(parts[2], null);
          var calAt = Number(entry.calibratedAt || entry.updatedAt || 0);
          var ttl = CAL_TTL[wKey] || CAL_TTL.primary;
          if (calAt > 0 && (nowMs - calAt) > ttl) return;
          if (entry.externalDivergenceInCycle && entry.source === 'cycle') return;
          putAccountEntry(cleanScope, pKey, wKey, tot, entry.source || 'cached', Number(entry.sampleCount) || 1, 2);
        });
      });
    }

    var rawIvs = Array.isArray(data?.rawQuotaIntervals) ? data.rawQuotaIntervals : [];
    var ivSamplesByKey = new Map();
    var pushIvSample = function (ivScope, ivPool, ivWin, ivTokens, usedFrac) {
      if (!ivScope || !ivPool) return;
      if (!Number.isFinite(usedFrac) || usedFrac < 0.02 || usedFrac > 1.0) return;
      if (!Number.isFinite(ivTokens) || ivTokens < 2000) return;
      var impliedTotal = ivTokens / usedFrac;
      if (!Number.isFinite(impliedTotal) || impliedTotal < 15000 || impliedTotal > 1e11) return;
      var aggKey = ivScope + '::' + ivPool + '::' + ivWin;
      var list = ivSamplesByKey.get(aggKey);
      if (!list) {
        list = [];
        ivSamplesByKey.set(aggKey, list);
      }
      list.push({ scope: ivScope, poolKey: ivPool, winKey: ivWin, tokens: ivTokens, usedFrac: usedFrac, impliedTotal: impliedTotal });
    };
    for (var ii = 0; ii < rawIvs.length; ii++) {
      var iv = rawIvs[ii];
      if (!iv || typeof iv !== 'object') continue;
      if (iv.isReliableContinuous === false || iv.hasSamplingGap === true || iv.splitReason) continue;
      var ivTokens = Number(iv.totalTokens);
      var ivScope = String(iv.accountScopeKey || iv.email || '').trim().toLowerCase();
      var ivPool = String(iv.poolKey || '').trim();
      if (!ivScope || !ivPool || !Number.isFinite(ivTokens) || ivTokens < 2000) continue;
      if (iv.bucketDeltas && typeof iv.bucketDeltas === 'object') {
        Object.keys(iv.bucketDeltas).forEach(function (bkWinKey) {
          var bd = iv.bucketDeltas[bkWinKey];
          if (!bd || typeof bd !== 'object') return;
          var bdStartFrac = parseStrictFinite(bd.startRemainingFraction);
          var bdEndFrac = parseStrictFinite(bd.endRemainingFraction);
          var bdDeltaPp = parseStrictFinite(bd.deltaPp);
          var dFrac = (Number.isFinite(bdStartFrac) && Number.isFinite(bdEndFrac))
            ? (bdStartFrac - bdEndFrac)
            : (Number.isFinite(bdDeltaPp) ? (-bdDeltaPp / 100) : NaN);
          pushIvSample(ivScope, ivPool, normalizeEstWindowKey(bkWinKey, null), ivTokens, dFrac);
        });
      } else {
        var dropPp = -Number(iv.deltaPp);
        var ivWin = normalizeEstWindowKey(iv.windowKey || iv.windowShort, null);
        pushIvSample(ivScope, ivPool, ivWin, ivTokens, dropPp / 100);
      }
    }
    ivSamplesByKey.forEach(function (samples) {
      if (!samples.length) return;
      var inliers = samples;
      if (samples.length >= 3) {
        var sorted = samples.map(function (s) { return s.impliedTotal; }).sort(function (a, b) { return a - b; });
        var mid = Math.floor(sorted.length / 2);
        var med = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
        var filtered = samples.filter(function (s) { return s.impliedTotal >= med / 3.5 && s.impliedTotal <= med * 3.5; });
        if (filtered.length > 0) inliers = filtered;
      }
      var sumTokens = 0;
      var sumUsedFrac = 0;
      for (var si = 0; si < inliers.length; si++) {
        sumTokens += inliers[si].tokens;
        sumUsedFrac += inliers[si].usedFrac;
      }
      if (sumUsedFrac >= 0.02 && sumTokens >= 2000) {
        var estTotal = sumTokens / sumUsedFrac;
        putAccountEntry(inliers[0].scope, inliers[0].poolKey, inliers[0].winKey, estTotal, 'history_interval', inliers.length, 1);
      }
    });

    return { byAccount: byAccount, usageByScope: usageByScope };
  }

  function resolveAccountBarTokenEstimate(acc, barSpec, bucket, pool, calIndex, lang) {
    var g = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    var norm = (g && typeof g.__AG_NORMALIZE_PANEL_LANG__ === 'function') ? g.__AG_NORMALIZE_PANEL_LANG__(lang) : String(lang || 'zh-CN');
    var trLocal = function (zhCn, zhTw, en, vars) {
      if (g && typeof g.__AG_TR__ === 'function') return g.__AG_TR__(norm, zhCn, zhTw, en, vars);
      var out = ({ 'zh-CN': zhCn, 'zh-TW': zhTw, en: en })[norm] || en;
      if (vars && typeof vars === 'object') {
        out = String(out).replace(/\{(\w+)\}/g, function (_, k) { return vars[k] !== undefined ? String(vars[k]) : ''; });
      }
      return out;
    };
    if (!barSpec || barSpec.isIncomplete) {
      return null;
    }
    if (barSpec.isEnterpriseShared && (!barSpec.hasVal || barSpec.pct === null || barSpec.pct === undefined)) {
      var entPoolKey = String(pool?.poolKey || '').trim();
      var entUsageEntry = resolveUsageEntryForAccount(acc, calIndex?.usageByScope);
      var entWin7d = entUsageEntry?.poolWindows?.[entPoolKey + '::weekly'] || entUsageEntry?.poolWindows?.[entPoolKey + '::5h'] || null;
      var entEst = bucket?.tokenEstimate || pool?.tokenEstimate || null;
      var entUsedTok = Number(entWin7d?.windowLedgerTokens ?? entEst?.cycleTokensUsed ?? 0);
      var entUsedUsd = Number(entWin7d?.windowCostUsd ?? entEst?.cycleCostUsd ?? NaN);
      if (!Number.isFinite(entUsedTok) || entUsedTok < 0) entUsedTok = 0;
      var entAvgPrice = Number(
        entWin7d?.poolAvgUsdPerM
        ?? entUsageEntry?.poolAvgUsdPerM?.[entPoolKey]
        ?? entUsageEntry?.avgUsdPerMillionTokens
      );
      if ((!Number.isFinite(entUsedUsd) || entUsedUsd <= 0) && entUsedTok > 0 && Number.isFinite(entAvgPrice) && entAvgPrice > 0) {
        entUsedUsd = (entUsedTok / 1e6) * entAvgPrice;
      }
      var isPaygBar = (barSpec.quotaModel || bucket?.quotaModel || pool?.quotaModel) === 'payg_usage';
      if (entUsedTok > 0) {
        var usedShortStr = formatCompactEstTokens(entUsedTok);
        var hasEntUsd = Number.isFinite(entUsedUsd) && entUsedUsd > 0;
        var entUsdStr = hasEntUsd ? formatCompactApiUsd(entUsedUsd) : '';
        return {
          text: isPaygBar
            ? (hasEntUsd
              ? trLocal('7D 计费 {tok} · ≈{usd}', '7D 計費 {tok} · ≈{usd}', '7D billed {tok} · ≈{usd}', { tok: usedShortStr, usd: entUsdStr })
              : trLocal('7D 计费 {tok}', '7D 計費 {tok}', '7D billed {tok}', { tok: usedShortStr }))
            : (hasEntUsd
              ? trLocal('7D 已用 {tok} · ≈{usd}', '7D 已用 {tok} · ≈{usd}', '7D used {tok} · ≈{usd}', { tok: usedShortStr, usd: entUsdStr })
              : trLocal('7D 已用 {tok}', '7D 已用 {tok}', '7D used {tok}', { tok: usedShortStr })),
          tag: isPaygBar
            ? trLocal('按量计费', '按量計費', 'PAYG')
            : trLocal('企业共享池', '企業共享池', 'Shared pool'),
          tooltip: isPaygBar
            ? trLocal('企业 / Workspace 按量计费池，按本机 7D 真实账本核算已消耗 Token 与 API 价值', '企業 / Workspace 按量計費池，依本機 7D 真實帳本核算已消耗 Token 與 API 價值', 'Workspace / Cloud pay-as-you-go pool accounted from 7D local token ledger')
            : trLocal('企业 / 团队席位共享配额池（无个人 5H/7D 重置桶），按本机 7D 真实账本核算消耗与 API 价值', '企業 / 團隊席位共享配額池（無個人 5H/7D 重置桶），依本機 7D 真實帳本核算消耗與 API 價值', 'Enterprise / Team shared quota pool (no consumer 5H/7D reset buckets), accounted from 7D local ledger'),
          estRemainingTokens: null,
          estTotalTokens: null,
          estRemainingApiUsd: null,
          estTotalApiUsd: null,
          usedWindowTokens: Math.round(entUsedTok),
          usedWindowApiUsd: hasEntUsd ? Number(entUsedUsd.toFixed(2)) : 0,
          source: isPaygBar ? 'enterprise_payg' : 'enterprise_shared',
          isMuted: false,
          isTierRef: false
        };
      }
      return {
        text: isPaygBar
          ? trLocal('按 Token API 费率实时计费', '按 Token API 費率即時計算', 'Billed per token at API pricing')
          : trLocal('企业席位共享配额池', '企業席位共享配額池', 'Enterprise shared seat pool'),
        tag: isPaygBar
          ? 'PAYG'
          : trLocal('无个人重置桶', '無個人重置桶', 'Shared'),
        tooltip: isPaygBar
          ? trLocal('Workspace / Cloud 按量计费模式无固定限额桶，产生本机请求后自动核算 7D Token 与 API 金额', 'Workspace / Cloud 按量計費模式無固定限額桶，產生本機請求後自動核算 7D Token 與 API 金額', 'No fixed baseline bucket on PAYG; 7D tokens and API cost calculate automatically once requests run')
          : trLocal('官方企业与团队套餐采用席位共享池（不使用个人 5H/7D 百分比重置桶），产生本机请求后自动核算 7D 消耗', '官方企業與團隊方案採用席位共享池（不使用個人 5H/7D 百分比重置桶），產生本機請求後自動核算 7D 消耗', 'Team & Enterprise plans use shared quota without consumer 5H/7D reset buckets; 7D usage calculates automatically'),
        estRemainingTokens: null,
        estTotalTokens: null,
        estRemainingApiUsd: null,
        estTotalApiUsd: null,
        usedWindowTokens: 0,
        usedWindowApiUsd: 0,
        source: isPaygBar ? 'enterprise_payg' : 'enterprise_shared',
        isMuted: false,
        isTierRef: false
      };
    }
    if (!barSpec.hasVal || barSpec.pct === null || barSpec.pct === undefined) {
      return null;
    }
    if (barSpec.pct <= 0 && !barSpec.assumedReset) {
      return {
        text: trLocal('约剩 0 Token', '約剩 0 Token', 'Est. 0 left'),
        tag: trLocal('已耗尽', '已耗盡', 'Exhausted'),
        tooltip: trLocal('额度已耗尽 (0%)', '額度已耗盡 (0%)', 'Quota exhausted (0%)'),
        estRemainingTokens: 0,
        estTotalTokens: null,
        estRemainingApiUsd: 0,
        estTotalApiUsd: null,
        source: 'exhausted',
        isMuted: true,
        isTierRef: false
      };
    }

    var parseStrictNum = function (v) {
      if (v === null || v === undefined || typeof v === 'boolean' || v === '') return NaN;
      var n = Number(v);
      return Number.isFinite(n) ? n : NaN;
    };
    var rawBucketFrac = parseStrictNum(bucket?.remainingFraction);
    var hasPreciseBucketFrac = !barSpec.assumedReset && Number.isFinite(rawBucketFrac);
    var frac = hasPreciseBucketFrac
      ? Math.max(0, Math.min(1, rawBucketFrac))
      : Math.max(0, Math.min(1, Number(barSpec.pct) / 100));
    var poolKey = String(pool?.poolKey || '').trim();
    var winKey = normalizeEstWindowKey(barSpec.barKey, bucket);
    var scopeKey = String(acc?.accountScopeKey || acc?.email || '').trim().toLowerCase();
    var subKey = poolKey + '::' + winKey;
    var usageEntry = resolveUsageEntryForAccount(acc, calIndex?.usageByScope);
    var poolWin = usageEntry?.poolWindows?.[subKey] || null;
    var avgUsdPerM = Number(
      poolWin?.poolAvgUsdPerM
      ?? usageEntry?.poolAvgUsdPerM?.[poolKey]
      ?? usageEntry?.avgUsdPerMillionTokens
    );

    var buildFormattedResult = function (remTok, totTok, source, tooltipText, explicitRemUsd, explicitTotUsd) {
      var hasExplicitRemUsd = explicitRemUsd !== null && explicitRemUsd !== undefined && Number.isFinite(Number(explicitRemUsd)) && Number(explicitRemUsd) >= 0;
      var remUsd = hasExplicitRemUsd
        ? Number(explicitRemUsd)
        : (Number.isFinite(avgUsdPerM) && avgUsdPerM > 0 && Number.isFinite(remTok) ? (remTok / 1e6) * avgUsdPerM : null);
      var hasExplicitTotUsd = explicitTotUsd !== null && explicitTotUsd !== undefined && Number.isFinite(Number(explicitTotUsd)) && Number(explicitTotUsd) > 0;
      var totUsd = hasExplicitTotUsd
        ? Number(explicitTotUsd)
        : (Number.isFinite(avgUsdPerM) && avgUsdPerM > 0 && Number.isFinite(totTok) ? (totTok / 1e6) * avgUsdPerM : null);
      var remShort = formatCompactEstTokens(remTok);
      var totShort = totTok ? formatCompactEstTokens(totTok) : '';
      var hasUsd = Number.isFinite(totUsd) && totUsd > 0 && Number.isFinite(remUsd) && remUsd >= 0;
      var remUsdStr = hasUsd ? formatCompactApiUsd(remUsd) : '';
      var totUsdStr = hasUsd ? formatCompactApiUsd(totUsd) : '';
      return {
        text: hasUsd
          ? trLocal('约剩 {rem} · ≈{usd}', '約剩 {rem} · ≈{usd}', '~{rem} left · ≈{usd}', { rem: remShort, usd: remUsdStr })
          : trLocal('约剩 {rem}', '約剩 {rem}', '~{rem} left', { rem: remShort }),
        tag: totShort
          ? (hasUsd
            ? trLocal('/ {tot} (满池 ≈{usd})', '/ {tot} (滿池 ≈{usd})', '/ {tot} (pool ≈{usd})', { tot: totShort, usd: totUsdStr })
            : ('/ ' + totShort))
          : '',
        tooltip: tooltipText + (hasUsd ? (' · ' + trLocal('剩余 API 价值 ≈{remUsd} / 满池 ≈{totUsd}', '剩餘 API 價值 ≈{remUsd} / 滿池 ≈{totUsd}', 'API value ≈{remUsd} left / ≈{totUsd} pool', { remUsd: remUsdStr, totUsd: totUsdStr })) : ''),
        estRemainingTokens: remTok,
        estTotalTokens: totTok,
        estRemainingApiUsd: hasUsd ? Number(remUsd.toFixed(2)) : null,
        estTotalApiUsd: hasUsd ? Number(totUsd.toFixed(2)) : null,
        source: source,
        isMuted: false,
        isTierRef: false
      };
    };

    var bEst = bucket?.tokenEstimate;
    var bEstRemNum = parseStrictNum(bEst?.estRemainingTokens);
    var bEstTotNum = parseStrictNum(bEst?.estTotalTokens);
    if (bEst && Number.isFinite(bEstRemNum) && bEst.estSource !== 'unreliable_cached' && bEst.estSource !== 'tier_ref' && !barSpec.assumedReset) {
      var remTok = Math.max(0, Math.round(bEstRemNum));
      var totTok = Number.isFinite(bEstTotNum) && bEstTotNum > 0 ? Math.round(bEstTotNum) : null;
      var remShort1 = bEst.estRemainingShort || formatCompactEstTokens(remTok);
      var totShort1 = totTok ? (bEst.estTotalShort || formatCompactEstTokens(totTok)) : '';
      var tip1 = totShort1
        ? trLocal('预估剩余约 {rem} Token · 倒推满额约 {tot}', '預估剩餘約 {rem} Token · 倒推滿額約 {tot}', 'Estimated remaining ~{rem} tokens (est. pool {tot})', { rem: remShort1, tot: totShort1 })
        : trLocal('预估剩余约 {rem} Token', '預估剩餘約 {rem} Token', 'Estimated remaining ~{rem} tokens', { rem: remShort1 });
      return buildFormattedResult(remTok, totTok, bEst.estSource || 'bucket', tip1, null, null);
    }

    var accEntry = calIndex?.byAccount?.get(scopeKey)?.get(subKey) || null;
    if (accEntry && Number.isFinite(accEntry.totalTokens) && accEntry.totalTokens > 0) {
      var remOwn = Math.max(0, Math.round(accEntry.totalTokens * frac));
      var remOwnShort = formatCompactEstTokens(remOwn);
      var totOwnShort = formatCompactEstTokens(accEntry.totalTokens);
      var tip2 = trLocal(
        '基于本号历史消耗倒推（{n} 组样本）：约剩 {rem} Token · 满额约 {tot}',
        '依本號歷史消耗倒推（{n} 組樣本）：約剩 {rem} Token · 滿額約 {tot}',
        'Estimated from own local history ({n} samples): ~{rem} left / ~{tot} pool',
        { n: accEntry.samples, rem: remOwnShort, tot: totOwnShort }
      );
      return buildFormattedResult(remOwn, accEntry.totalTokens, accEntry.source, tip2, null, null);
    }

    var pctNum = Number(barSpec.pct);
    var usedFrac = hasPreciseBucketFrac ? (1 - frac) : ((100 - pctNum) / 100);
    if (!barSpec.assumedReset && frac > 0 && usedFrac >= 0.02 && poolWin) {
      var winTok = Number(poolWin.windowLedgerTokens);
      var winUsd = Number(poolWin.windowCostUsd);
      if (Number.isFinite(winTok) && winTok >= 5000) {
        var estTotWin = Math.round(winTok / usedFrac);
        if (estTotWin >= 15000 && estTotWin <= 1e11) {
          var estRemWin = Math.max(0, Math.round(estTotWin * frac));
          var estTotUsdWin = (Number.isFinite(winUsd) && winUsd > 0) ? (winUsd / usedFrac) : null;
          var estRemUsdWin = estTotUsdWin != null ? (estTotUsdWin * frac) : null;
          var tip3 = trLocal(
            '基于本周期账本真实消耗直算（已用 {used} / {usedPct}%）：约剩 {rem} Token · 满额约 {tot}',
            '依本週期帳本真實消耗直算（已用 {used} / {usedPct}%）：約剩 {rem} Token · 滿額約 {tot}',
            'Extrapolated from current-window local ledger ({used} used / {usedPct}%): ~{rem} left / ~{tot} pool',
            { used: formatCompactEstTokens(winTok), usedPct: Math.round(usedFrac * 100), rem: formatCompactEstTokens(estRemWin), tot: formatCompactEstTokens(estTotWin) }
          );
          return buildFormattedResult(estRemWin, estTotWin, 'window_ledger', tip3, estRemUsdWin, estTotUsdWin);
        }
      }
    }

    return {
      text: trLocal('待本机消耗后倒推', '待本機消耗後倒推', 'Awaiting local usage'),
      tag: '',
      tooltip: trLocal(
        '该账号在本机产生有效消耗并使额度下降 ≥2% 后，将仅依据本号数据倒推可用量与 API 价值',
        '該帳號在本機產生有效消耗並使額度下降 ≥2% 後，將僅依本號資料倒推可用量與 API 價值',
        'Will extrapolate tokens and API value strictly from this account once local usage drops quota by >=2%'
      ),
      estRemainingTokens: null,
      estTotalTokens: null,
      estRemainingApiUsd: null,
      estTotalApiUsd: null,
      source: 'uncalibrated',
      isMuted: true,
      isTierRef: false
    };
  }

  function buildAccountQuotaBarsSpec(acc, labels, barOpts) {
    var pools = Array.isArray(acc?.quotaSnapshot?.pools) ? acc.quotaSnapshot.pools.filter(Boolean) : [];
    if (!pools.length) return [];
    var bOpts = barOpts || {};
    var gRef = typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : null);
    var normBarLang = (gRef && typeof gRef.__AG_NORMALIZE_PANEL_LANG__ === 'function')
      ? gRef.__AG_NORMALIZE_PANEL_LANG__(bOpts.lang || 'zh-CN')
      : String(bOpts.lang || 'zh-CN');
    var trLocal = function (zhCn, zhTw, en, vars) {
      if (gRef && typeof gRef.__AG_TR__ === 'function') return gRef.__AG_TR__(normBarLang, zhCn, zhTw, en, vars);
      var out = ({ 'zh-CN': zhCn, 'zh-TW': zhTw, en: en })[normBarLang] || en;
      if (vars && typeof vars === 'object') {
        out = String(out).replace(/\{(\w+)\}/g, function (_, k) { return vars[k] !== undefined ? String(vars[k]) : ''; });
      }
      return out;
    };
    var parseBarEpochMs = function (v) {
      if (v === null || v === undefined || typeof v === 'boolean' || v === '') return NaN;
      var n = Number(v);
      if (Number.isFinite(n) && n > 0) return (n > 1e9 && n < 1e11) ? n * 1000 : n;
      return NaN;
    };
    var parsedBarNow = parseBarEpochMs(bOpts.nowMs);
    var nowMs = Number.isFinite(parsedBarNow) ? parsedBarNow : Date.now();

    var assumeBackupReset = Boolean(!acc?.isActive);

    var findPool = function (key) {
      return pools.find(function (p) { return p && p.poolKey === key; }) || null;
    };
    var isIncompleteBucket = function (b) {
      if (!b || typeof b !== 'object') return false;
      var wk = String(b.windowKey || '').toLowerCase();
      var src = String(b.fractionSource || '').toLowerCase();
      return wk === 'quota' || src === 'client_config' || Boolean(b.isIncompleteSource);
    };
    var pickBucket = function (pool, targetWin) {
      if (!pool) return null;
      var bkts = Array.isArray(pool.buckets) ? pool.buckets.filter(Boolean) : [];
      var hit = bkts.find(function (b) {
        if (isIncompleteBucket(b)) return false;
        var wk = String(b.windowKey || '').toLowerCase();
        var ws = String(b.windowShort || '').toLowerCase();
        var bid = String(b.bucketId || '').toLowerCase();
        if (targetWin === '5h') return wk === '5h' || ws === '5h' || bid.includes('5h') || bid.includes('hour');
        return wk === 'weekly' || ws === '7d' || bid.includes('week') || bid.includes('7d');
      }) || null;
      return hit;
    };
    var pickIncompleteBucket = function (pool) {
      if (!pool || pool.noPermission) return null;
      var bkts = Array.isArray(pool.buckets) ? pool.buckets.filter(Boolean) : [];
      var inc = bkts.find(isIncompleteBucket) || null;
      if (inc) return inc;
      if (pool.sourceType === 'model_configs_only' && bkts.length > 0) return bkts[0];
      return null;
    };
    var resolveWindowDurationMs = function (winHint, bucket, isDedicatedWeekly) {
      var h = String(winHint || '').toLowerCase();
      var wk = String(bucket?.windowKey || '').toLowerCase();
      var ws = String(bucket?.windowShort || '').toLowerCase();
      var bid = String(bucket?.bucketId || '').toLowerCase();
      if (wk === '5h' || ws === '5h' || h === '5h' || h.endsWith(':5h') || bid.includes('5h') || bid.includes('hour')) {
        return 5 * 3600 * 1000;
      }
      if (wk === 'weekly' || wk === '7d' || ws === '7d' || h === 'weekly' || h === '7d' || h.endsWith(':7d') || bid.includes('week') || bid.includes('7d') || isDedicatedWeekly) {
        return 7 * 24 * 3600 * 1000;
      }
      return 0;
    };
    var makeBar = function (barKey, labelText, bucket, pool, extraOpts) {
      var opts = extraOpts || {};
      var isEntShared = Boolean(opts.isEnterpriseShared || bucket?.isEnterpriseShared || pool?.isEnterpriseShared);
      var qModel = opts.quotaModel || bucket?.quotaModel || pool?.quotaModel || null;
      var isInc = Boolean(!isEntShared && (opts.isIncomplete || isIncompleteBucket(bucket)));
      var frac = bucket ? bucket.remainingFraction : (opts.allowPoolFallback ? pool?.remainingFraction : null);
      var hasVal = frac !== null && frac !== undefined && typeof frac !== 'boolean' && frac !== '' && Number.isFinite(Number(frac)) && !pool?.noPermission;
      var pct = hasVal ? Math.max(0, Math.min(100, Math.round(Number(frac) * 100))) : null;
      var resetIso = (bucket && (bucket.resetTimeIso || bucket.resetTime)) || (opts.allowPoolFallback ? (pool?.resetTimeIso || pool?.resetTime) : null) || null;
      var rawResetAt = bucket ? parseBarEpochMs(bucket.resetAtMs) : NaN;
      var resetAtMs = Number.isFinite(rawResetAt)
        ? rawResetAt
        : (resetIso ? Date.parse(resetIso) : NaN);
      var recCandidates = [bucket?.fetchedAtMs, acc?.lastQuotaUpdatedAtMs, acc?.quotaSnapshot?.fetchedAtMs, acc?.quotaSnapshot?.updatedAtMs];
      var recordedAtMs = NaN;
      for (var ri = 0; ri < recCandidates.length; ri++) {
        var rNum = parseBarEpochMs(recCandidates[ri]);
        if (Number.isFinite(rNum)) { recordedAtMs = rNum; break; }
      }
      var winDurMs = resolveWindowDurationMs(opts.windowKey || barKey, bucket, Boolean(opts.isDedicatedWeekly));
      var resetPassedByWindow = Boolean(
        !isEntShared
        && !Number.isFinite(resetAtMs)
        && Number.isFinite(recordedAtMs)
        && winDurMs > 0
        && (recordedAtMs + winDurMs) <= nowMs
      );
      var resetPassed = Boolean(
        !isInc
        && !isEntShared
        && !pool?.noPermission
        && (bucket?.isResetPassed || bucket?.resetPassed || (Number.isFinite(resetAtMs) && resetAtMs <= nowMs) || resetPassedByWindow)
      );
      var assumedReset = Boolean(assumeBackupReset && resetPassed);
      if (assumedReset) {
        hasVal = true;
        pct = 100;
      }
      var entBadgeText = isEntShared && !hasVal
        ? (qModel === 'payg_usage' ? 'PAYG' : trLocal('共享池', '共享池', 'Shared'))
        : null;
      var barObj = {
        barKey: barKey,
        label: labelText,
        pct: pct,
        hasVal: hasVal,
        assumedReset: assumedReset,
        isEnterpriseShared: isEntShared,
        quotaModel: qModel,
        displayText: assumedReset ? (labels.backupAssumedReset || '≈ 已重置') : entBadgeText,
        tone: assumedReset ? 'ok' : (isEntShared && !hasVal ? 'ok' : (isInc ? 'muted' : resolveQuotaTone(pct, hasVal))),
        resetIso: resetIso,
        countdownText: (assumedReset || isEntShared) ? '' : formatPoolCountdown(resetIso, nowMs),
        isSoon: (isInc || assumedReset || isEntShared) ? false : isCountdownSoon(resetIso, nowMs),
        dotKind: isInc ? 'muted' : (opts.dotKind || 'gemini'),
        fullRow: Boolean(opts.fullRow),
        isArgon: Boolean(opts.isArgon),
        isIncomplete: isInc
      };
      barObj.tokenEst = resolveAccountBarTokenEstimate(acc, barObj, bucket, pool, bOpts.calIndex || null, bOpts.lang || 'zh-CN');
      if (
        !isInc
        && !assumedReset
        && hasVal
        && pct > 0
        && winDurMs >= 6 * 86400000
        && Number.isFinite(resetAtMs)
        && resetAtMs > nowMs
      ) {
        var coreRef = typeof globalThis !== 'undefined' ? globalThis.__AGContextMeterCore : null;
        var pacingRes = null;
        if (coreRef && typeof coreRef.computeWeeklyQuotaPacing === 'function') {
          pacingRes = coreRef.computeWeeklyQuotaPacing({ remainingPct: pct, resetAtMs: resetAtMs, nowMs: nowMs });
        } else {
          var remH = (resetAtMs - nowMs) / 3600000;
          var elapH = 168 - remH;
          var usedP = 100 - pct;
          if (remH > 0 && remH < 168 && elapH >= 6 && usedP >= 15) {
            var idealP = (elapH / 168) * 100;
            var pMult = Number((usedP / idealP).toFixed(2));
            var burnH = usedP / elapH;
            var hrsLeft = burnH > 0 ? (pct / burnH) : Infinity;
            var shortH = remH - hrsLeft;
            if (pMult >= 1.25 && shortH >= 3) {
              pacingRes = {
                active: true,
                warnEarlyExhaust: true,
                paceMultiplier: pMult,
                paceLabel: pMult.toFixed(1),
                shortfallHoursRounded: Math.max(1, Math.round(shortH))
              };
            }
          }
        }
        if (pacingRes && pacingRes.warnEarlyExhaust) {
          barObj.weeklyPacing = pacingRes;
          barObj.pacingWarnText = nsT(
            'quota.weeklyPacingWarn',
            {
              pace: pacingRes.paceLabel || pacingRes.paceMultiplier.toFixed(1),
              hours: pacingRes.shortfallHoursRounded
            },
            '{pace}x · est. {hours}h early'
          );
        }
      }
      return barObj;
    };

    const quotaCore = typeof __AGContextMeterCore !== 'undefined' ? __AGContextMeterCore : gRef?.__AGContextMeterCore;
    var snapMeta = acc?.quotaSnapshot || null;
    var accTierSig = String(
      (acc?.tierSpecKey || '') + ' '
      + (acc?.tierCode || '') + ' '
      + (acc?.tierKey || '') + ' '
      + (acc?.tierId || '') + ' '
      + (acc?.tierName || '') + ' '
      + (snapMeta?.planTierName || '') + ' '
      + (snapMeta?.planTierKey || '') + ' '
      + (snapMeta?.planTierId || '') + ' '
      + (snapMeta?.planTeamsTier || '')
    ).toLowerCase();
    var hasAnySharedPoolInSnap = pools.some(function (p) { return Boolean(p && p.isEnterpriseShared && !p.noPermission); });
    var entPlanSignal = quotaCore?.classifyEnterpriseOrTeamPlan?.({
      tierSpecKey: acc?.tierSpecKey || null,
      tierCode: acc?.tierCode || null,
      tierKey: acc?.tierKey || acc?.tierCode || snapMeta?.planTierKey || null,
      tierId: acc?.tierId || snapMeta?.planTierId || null,
      teamsTier: acc?.teamsTier || snapMeta?.planTeamsTier || null,
      tierName: acc?.tierName || snapMeta?.planTierName || null,
      planTierName: snapMeta?.planTierName || null,
      planTierKey: snapMeta?.planTierKey || null,
      planTierId: snapMeta?.planTierId || null,
      planTeamsTier: snapMeta?.planTeamsTier || null,
      multiplier: acc?.multiplier ?? null
    }) || null;
    var isEnterpriseAcc = Boolean(
      entPlanSignal?.isEnterpriseOrTeam
      || hasAnySharedPoolInSnap
      || /\b(?:team_standard|team_premium|enterprise|payg)\b|team\s+(?:standard|premium)|gemini\s+enterprise|code[\s_-]*assist[\s_-]*(?:standard|enterprise)|pay[\s_-]*as[\s_-]*you[\s_-]*go/.test(accTierSig)
    );
    var isPaygAcc = Boolean(
      entPlanSignal?.isPayg
      || /\bpayg\b|pay[\s_-]*as[\s_-]*you[\s_-]*go/.test(accTierSig)
    );
    if (isEnterpriseAcc) {
      if (quotaCore?.normalizeEnterprisePool) {
        pools = pools.map(function (p) {
          var norm = quotaCore.normalizeEnterprisePool(p, true, nowMs);
          if (norm && norm.isEnterpriseShared) {
            var shouldBePayg = Boolean(
              isPaygAcc
              || norm.quotaModel === 'payg_usage'
              || (norm.poolKey === 'shared_3p_pool' && (entPlanSignal?.kind === 'team_standard' || entPlanSignal?.kind === 'team_premium' || /team_standard|team_premium/.test(accTierSig)))
            );
            if (shouldBePayg && norm.quotaModel !== 'payg_usage') {
              return { ...norm, quotaModel: 'payg_usage' };
            }
          }
          return norm;
        });
      } else {
        pools = pools.map(function (p) {
          if (!p || p.noPermission || p.isEnterpriseCredits || !Array.isArray(p.buckets) || !p.buckets.length) return p;
          var personal = p.buckets.filter(function (b) {
            if (!b) return false;
            if (b.isEnterpriseCredits) return true;
            var rf = b.remainingFraction;
            if (rf === null || rf === undefined || rf === '' || typeof rf === 'boolean') return false;
            var frac = Number(rf);
            if (!Number.isFinite(frac)) return false;
            var rst = Number(b.resetAtMs) || Date.parse(b.resetTimeIso || b.resetTime || '');
            if (!(Number.isFinite(rst) && rst > nowMs)) return false;
            var wk = String(b.windowKey || '').toLowerCase();
            var ws = String(b.windowShort || '').toLowerCase();
            var is5h = wk === '5h' || ws === '5h';
            var hasUsage = Boolean(b.hasPersonalUsage || Number(b.usedAmount) > 0 || Number(b.consumedTokens) > 0 || (Number(b.limit) > 0 && b.remaining != null));
            if (!is5h && !hasUsage && frac > 0 && frac < 0.015) return false;
            return is5h || frac === 0 || frac >= 0.015 || hasUsage;
          });
          if (personal.length === p.buckets.length) return p;
          if (personal.length) return { ...p, buckets: personal, primaryBucket: personal[0], remainingFraction: personal[0].remainingFraction };
          var qm = isPaygAcc ? 'payg_usage' : (p.quotaModel || 'enterprise_shared');
          var entBkt = { bucketId: qm === 'payg_usage' ? 'enterprise-payg' : 'enterprise-shared', windowKey: qm === 'payg_usage' ? 'payg' : 'shared', windowShort: qm === 'payg_usage' ? 'PAYG' : 'TEAM', isEnterpriseShared: true, quotaModel: qm, remainingFraction: null, hasResetTime: false, resetAtMs: null, isExhausted: false };
          return { ...p, buckets: [entBkt], primaryBucket: entBkt, status: 'available', isEnterpriseShared: true, quotaModel: qm, remainingFraction: null, isExhausted: false, resetTime: null, resetTimeIso: null, resetAtMs: null, hasResetTime: false, countdownText: null };
        });
      }
    }
    var gemPool = findPool('shared_gemini_main');
    var p3Pool = findPool('shared_3p_pool');
    var gem5h = pickBucket(gemPool, '5h');
    var gem7d = pickBucket(gemPool, 'weekly');
    var gemInc = (!gem5h && !gem7d) ? pickIncompleteBucket(gemPool) : null;
    var p35h = pickBucket(p3Pool, '5h');
    var p37d = pickBucket(p3Pool, 'weekly');
    var p3Inc = (!p35h && !p37d) ? pickIncompleteBucket(p3Pool) : null;
    var incompleteLabel = labels.quotaIncompleteLabel || '额度（来源不完整）';

    var bars = [];
    var hasAny5h = Boolean(gem5h || p35h);
    if (hasAny5h) {
      if (gem5h) {
        bars.push(makeBar('gemini:5h', labels.poolGemini5h || 'Gemini 5H', gem5h, gemPool, { dotKind: 'gemini' }));
      }
      if (p35h) {
        bars.push(makeBar('3p:5h', labels.poolClaude5h || 'Claude / GPT 5H', p35h, p3Pool, { dotKind: '3p' }));
      }
    }

    if (gem7d) {
      bars.push(makeBar('gemini:7d', labels.poolGeminiWeekly || 'Gemini 7D', gem7d, gemPool, { dotKind: 'gemini' }));
    } else if (gemPool && !gem5h && !gemPool.noPermission && (gemPool.isEnterpriseShared || (isEnterpriseAcc && gemPool.remainingFraction == null))) {
      var gemEntBkt = (Array.isArray(gemPool.buckets) && gemPool.buckets[0]) || null;
      var gemIsPayg = (gemPool.quotaModel || gemEntBkt?.quotaModel) === 'payg_usage' || isPaygAcc;
      var gemEntLabel = gemIsPayg
        ? trLocal('Gemini 按量池', 'Gemini 按量池', 'Gemini PAYG')
        : trLocal('Gemini 共享池', 'Gemini 共享池', 'Gemini Shared');
      bars.push(makeBar('gemini:enterprise', gemEntLabel, gemEntBkt, gemPool, {
        dotKind: 'gemini',
        isEnterpriseShared: true,
        quotaModel: gemIsPayg ? 'payg_usage' : 'enterprise_shared',
        fullRow: Boolean(!p3Pool || p3Pool.noPermission)
      }));
    } else if (gemInc || (gemPool && !gem5h && !gemPool.noPermission && gemPool.remainingFraction !== null && gemPool.remainingFraction !== undefined)) {
      bars.push(makeBar('gemini:incomplete', incompleteLabel, gemInc, gemPool, { dotKind: 'muted', isIncomplete: true, allowPoolFallback: true }));
    }
    if (p37d) {
      bars.push(makeBar('3p:7d', labels.poolClaudeWeekly || 'Claude / GPT 7D', p37d, p3Pool, { dotKind: '3p' }));
    } else if (p3Pool && !p35h && !p3Pool.noPermission && (p3Pool.isEnterpriseShared || (isEnterpriseAcc && p3Pool.remainingFraction == null))) {
      var p3EntBkt = (Array.isArray(p3Pool.buckets) && p3Pool.buckets[0]) || null;
      var p3IsPayg = (p3Pool.quotaModel || p3EntBkt?.quotaModel) === 'payg_usage' || isPaygAcc || /team_standard|team_premium/.test(accTierSig);
      var p3EntLabel = p3IsPayg
        ? trLocal('Claude / GPT 按量池', 'Claude / GPT 按量池', 'Claude / GPT PAYG')
        : trLocal('Claude / GPT 共享池', 'Claude / GPT 共享池', 'Claude / GPT Shared');
      bars.push(makeBar('3p:enterprise', p3EntLabel, p3EntBkt, p3Pool, {
        dotKind: '3p',
        isEnterpriseShared: true,
        quotaModel: p3IsPayg ? 'payg_usage' : 'enterprise_shared'
      }));
    } else if (p3Inc || (p3Pool && !p35h && !p3Pool.noPermission && p3Pool.remainingFraction !== null && p3Pool.remainingFraction !== undefined)) {
      bars.push(makeBar('3p:incomplete', incompleteLabel, p3Inc, p3Pool, { dotKind: 'muted', isIncomplete: true, allowPoolFallback: true }));
    }

    for (var i = 0; i < pools.length; i++) {
      var pl = pools[i];
      if (!pl || pl.poolKey === 'shared_gemini_main' || pl.poolKey === 'shared_3p_pool') continue;
      if (pl.noPermission) continue;
      var isArgon = pl.poolKey === 'shared_gemini_argon' || String(pl.title || '').toLowerCase().includes('argon');
      var isCarbon = pl.poolKey === 'shared_gemini_carbon' || String(pl.title || '').toLowerCase().includes('carbon');
      var bkt7d = pickBucket(pl, 'weekly') || pickBucket(pl, '5h') || null;
      var isPlEntShared = Boolean(!bkt7d && (pl.isEnterpriseShared || (isEnterpriseAcc && pl.remainingFraction == null)));
      var bktInc = (!bkt7d && !isPlEntShared) ? pickIncompleteBucket(pl) : null;
      var bktPick = bkt7d || bktInc || (Array.isArray(pl.buckets) && pl.buckets[0]) || null;
      var hasAnyVal = isPlEntShared
        || (bktPick && bktPick.remainingFraction !== null && bktPick.remainingFraction !== undefined)
        || (pl.remainingFraction !== null && pl.remainingFraction !== undefined);
      if (!hasAnyVal) continue;
      var isDedicatedIncomplete = Boolean(!bkt7d && !isPlEntShared && (bktInc || isIncompleteBucket(bktPick)));
      var lbl = isDedicatedIncomplete
        ? incompleteLabel
        : (isPlEntShared
          ? ((isCarbon ? 'Gemini 4 Carbon ' : formatHumanPoolTitle(pl.poolKey, pl.title) + ' ') + (isPaygAcc ? 'PAYG' : trLocal('共享池', '共享池', 'Shared')))
          : (isArgon
            ? (labels.poolArgonWeekly || 'Gemini 4 Argon 7D')
            : (isCarbon ? (labels.poolCarbonWeekly || 'Gemini 4 Carbon 7D') : (formatHumanPoolTitle(pl.poolKey, pl.title) + ' ' + (labels.weeklyShort || '7D')))));
      bars.push(makeBar(pl.poolKey + (isPlEntShared ? ':enterprise' : (isDedicatedIncomplete ? ':incomplete' : ':dedicated')), lbl, bktPick, pl, {
        dotKind: isDedicatedIncomplete ? 'muted' : (isArgon ? 'argon' : 'gemini'),
        fullRow: true,
        isArgon: isArgon && !isDedicatedIncomplete,
        isIncomplete: isDedicatedIncomplete,
        isEnterpriseShared: isPlEntShared,
        quotaModel: pl.quotaModel || (isPaygAcc ? 'payg_usage' : 'enterprise_shared'),
        isDedicatedWeekly: !isDedicatedIncomplete,
        allowPoolFallback: true
      }));
    }

    return bars;
  }

  function createIconSvg(doc, kind) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('width', kind === 'clock' ? '10' : '13');
    svg.setAttribute('height', kind === 'clock' ? '10' : '13');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.55');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var addPath = function (d) {
      var p = doc.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    };
    var addCircle = function (cx, cy, r) {
      var c = doc.createElementNS(NS, 'circle');
      c.setAttribute('cx', String(cx));
      c.setAttribute('cy', String(cy));
      c.setAttribute('r', String(r));
      svg.appendChild(c);
    };
    if (kind === 'refresh') {
      addPath('M13.5 8a5.5 5.5 0 1 1-1.45-3.72');
      addPath('M13.5 2.8v2.7h-2.7');
    } else if (kind === 'switch') {
      addPath('M3 5.5h9.5');
      addPath('M9.8 2.8 12.5 5.5 9.8 8.2');
      addPath('M13 10.5H3.5');
      addPath('M6.2 7.8 3.5 10.5 6.2 13.2');
    } else if (kind === 'check') {
      addPath('M3.2 8.2 6.4 11.4 12.8 4.8');
    } else if (kind === 'detail') {
      addCircle(8, 8, 5.8);
      addPath('M8 7.2v3.6');
      addPath('M8 4.9h.01');
    } else if (kind === 'remove') {
      addPath('M3.2 4.4h9.6');
      addPath('M6 4.4V3.2h4v1.2');
      addPath('M4.6 4.4l.6 8.2a1 1 0 0 0 1 .9h3.6a1 1 0 0 0 1-.9l.6-8.2');
    } else if (kind === 'support') {
      addCircle(8, 8, 5.8);
      addPath('M6.4 6.2a1.7 1.7 0 0 1 3.2.8c0 1.1-1.6 1.4-1.6 2.4');
      addPath('M8 11.6h.01');
    } else if (kind === 'clock') {
      addCircle(8, 8, 6);
      addPath('M8 4.8V8l2.2 1.4');
    }
    return svg;
  }

  function cancelMotionTimers(motion) {
    if (!motion) return;
    if (motion.rafId) {
      try { cancelAnimationFrame(motion.rafId); } catch { }
      motion.rafId = 0;
    }
    if (motion.timerId) {
      clearTimeout(motion.timerId);
      motion.timerId = null;
    }
    if (motion.safetyTimerId) {
      clearTimeout(motion.safetyTimerId);
      motion.safetyTimerId = null;
    }
  }

  function abortAllAccountQuotaRefreshMotions(root) {
    var container = byId(root, 'ag-ac-root');
    if (!container) return 0;
    var localState = container._agAcLocalState;
    if (!localState) return 0;
    var cleared = 0;
    if (localState.refreshMotions && localState.refreshMotions.size > 0) {
      localState.refreshMotions.forEach(function (m) {
        cancelMotionTimers(m);
        cleared += 1;
      });
      localState.refreshMotions.clear();
    }
    if (localState.refreshingEmails && localState.refreshingEmails.size > 0) {
      localState.refreshingEmails.clear();
    }
    var topBtn = byId(root, 'ag-ac-btn-refresh');
    if (topBtn) topBtn.classList.remove('is-spinning');
    return cleared;
  }

  function findRowElementByEmail(root, email) {
    if (!root || !email) return null;
    var norm = String(email).trim().toLowerCase();
    var container = byId(root, 'ag-ac-root');
    if (!container || typeof container.querySelectorAll !== 'function') return null;
    var rows = container.querySelectorAll('.ag-ac-item[data-account-email]');
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].getAttribute('data-account-email') || '').toLowerCase() === norm) {
        return rows[i];
      }
    }
    return null;
  }

  function setBarVisualState(barEl, pctNum, tone, hasVal, labelFallback) {
    if (!barEl) return;
    var fill = barEl.querySelector('.ag-ac-pool-fill');
    var pctEl = barEl.querySelector('.ag-ac-pool-pct');
    var safePct = hasVal ? Math.max(0, Math.min(100, pctNum)) : 0;
    if (fill) {
      fill.setAttribute('data-tone', hasVal ? tone : 'muted');
      fill.style.width = safePct + '%';
    }
    if (pctEl) {
      pctEl.setAttribute('data-tone', hasVal ? tone : 'muted');
      pctEl.textContent = hasVal ? (Math.round(safePct) + '%') : (labelFallback || nsT('speed.unknown', null, 'Unknown'));
    }
    barEl.classList.toggle('is-exhausted', Boolean(hasVal && Math.round(safePct) === 0));
  }

  function beginAccountQuotaRefreshMotion(root, email) {
    var container = byId(root, 'ag-ac-root');
    if (!container || !email) return null;
    var localState = container._agAcLocalState;
    if (!localState) return null;
    var norm = String(email).trim().toLowerCase();
    if (!norm) return null;

    var prevMotion = localState.refreshMotions.get(norm);
    if (prevMotion) cancelMotionTimers(prevMotion);

    var prevAccRecord = Array.isArray(localState.lastData?.accounts)
      ? localState.lastData.accounts.find(function (a) { return a && String(a.email || '').trim().toLowerCase() === norm; })
      : null;
    var prevQuotaUpdatedAtMs = Number(prevAccRecord?.lastQuotaUpdatedAtMs || prevAccRecord?.quotaSnapshot?.fetchedAtMs || 0);
    if (localState.inlineRowHints) localState.inlineRowHints.delete(norm);

    localState.refreshingEmails.add(norm);
    var reduced = prefersReducedMotionSafe(container);
    var rowEl = findRowElementByEmail(root, norm);
    var rfBtn = rowEl ? rowEl.querySelector('[data-ac-op="refresh"]') : null;
    if (rfBtn) {
      rfBtn.classList.add('is-spinning');
      rfBtn.setAttribute('aria-busy', 'true');
      rfBtn.disabled = true;
    }
    var topBtn = byId(root, 'ag-ac-btn-refresh');
    if (topBtn && localState.lastData?.activeAccount && String(localState.lastData.activeAccount.email || '').toLowerCase() === norm) {
      topBtn.classList.add('is-spinning');
    }

    var prevSnapshots = new Map();
    var barNodes = rowEl ? Array.from(rowEl.querySelectorAll('.ag-ac-pool-capsule[data-bar-key]')) : [];
    for (var i = 0; i < barNodes.length; i++) {
      var bn = barNodes[i];
      var bk = bn.getAttribute('data-bar-key');
      var curPctAttr = bn.getAttribute('data-bar-pct');
      var hasVal = curPctAttr !== null && curPctAttr !== '' && Number.isFinite(Number(curPctAttr));
      var curPct = hasVal ? Number(curPctAttr) : 0;
      var curTone = bn.getAttribute('data-bar-tone') || 'ok';
      prevSnapshots.set(bk, { pct: curPct, tone: curTone, hasVal: hasVal });
    }

    var noAnimatedBars = reduced || !barNodes.length;
    var motion = {
      seq: ((prevMotion && prevMotion.seq) || 0) + 1,
      email: norm,

      phase: noAnimatedBars ? 'waiting' : 'draining',
      reduced: reduced,
      startedAtMs: Date.now(),
      prevQuotaUpdatedAtMs: prevQuotaUpdatedAtMs,
      drainDurationMs: noAnimatedBars ? 0 : 180,
      pauseDurationMs: noAnimatedBars ? 0 : 50,
      chargeDurationMs: noAnimatedBars ? 0 : 420,
      drainDoneAtMs: noAnimatedBars ? Date.now() : (Date.now() + 180),
      rafId: 0,
      timerId: null,
      safetyTimerId: null,
      prevSnapshots: prevSnapshots,
      pendingResult: null
    };
    motion.safetyTimerId = setTimeout(function () {
      motion.safetyTimerId = null;
      if (localState.refreshMotions.get(norm) === motion) {
        finishMotionCleanup(root, localState, motion);
      }
    }, 25000);
    localState.refreshMotions.set(norm, motion);

    if (noAnimatedBars) {
      for (var r = 0; r < barNodes.length; r++) {
        barNodes[r].classList.add('is-recharging-wait');
      }
      return motion;
    }

    var win = container.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    var rafFn = (win && typeof win.requestAnimationFrame === 'function') ? win.requestAnimationFrame.bind(win) : (fn) => setTimeout(() => fn(Date.now()), 16);
    var startTs = Date.now();
    var stepDrain = function () {
      if (localState.refreshMotions.get(norm) !== motion) return;
      var elapsed = Date.now() - startTs;
      var progress = Math.max(0, Math.min(1, elapsed / motion.drainDurationMs));
      var eased = 1 - Math.pow(1 - progress, 2);
      var curRow = findRowElementByEmail(root, norm);
      var curBars = curRow ? Array.from(curRow.querySelectorAll('.ag-ac-pool-capsule[data-bar-key]')) : [];
      for (var j = 0; j < curBars.length; j++) {
        var bNode = curBars[j];
        var key = bNode.getAttribute('data-bar-key');
        var snap = prevSnapshots.get(key);
        if (!snap || !snap.hasVal) continue;
        var val = snap.pct * (1 - eased);
        setBarVisualState(bNode, val, snap.tone, true);
      }
      if (progress < 1) {
        motion.rafId = rafFn(stepDrain);
      } else {
        motion.rafId = 0;
        motion.phase = 'waiting';
        motion.drainDoneAtMs = Date.now();
        for (var k = 0; k < curBars.length; k++) {
          var bn2 = curBars[k];
          var snap2 = prevSnapshots.get(bn2.getAttribute('data-bar-key'));
          if (snap2 && snap2.hasVal) {
            setBarVisualState(bn2, 0, snap2.tone, true);
            bn2.classList.remove('is-exhausted');
          }
          bn2.classList.add('is-recharging-wait');
        }
        if (motion.pendingResult) {
          var resPayload = motion.pendingResult;
          motion.pendingResult = null;
          runChargeFromZero(root, localState, motion, resPayload);
        }
      }
    };
    motion.rafId = rafFn(stepDrain);
    return motion;
  }

  function runChargeFromZero(root, localState, motion, resultPayload) {
    var norm = motion.email;
    if (localState.refreshMotions.get(norm) !== motion) return;

    var container = byId(root, 'ag-ac-root');
    var ok = Boolean(resultPayload && resultPayload.ok);
    var nextData = (resultPayload && resultPayload.data) || localState.lastData;

    var startCharge = function () {
      if (localState.refreshMotions.get(norm) !== motion) return;
      motion.phase = 'charging';

      localState.refreshingEmails.delete(norm);
      if (nextData) {
        localState.lastData = nextData;
        renderHostAccountsPage(root, nextData, { forceRowEmail: norm, lockZeroForEmail: norm });
      }

      var curRow = findRowElementByEmail(root, norm);
      var curBars = curRow ? Array.from(curRow.querySelectorAll('.ag-ac-pool-capsule[data-bar-key]')) : [];
      var targets = [];
      for (var i = 0; i < curBars.length; i++) {
        var bNode = curBars[i];
        bNode.classList.remove('is-recharging-wait');
        var bk = bNode.getAttribute('data-bar-key');
        var prevSnap = motion.prevSnapshots.get(bk);
        if (!ok && prevSnap && prevSnap.hasVal) {
          targets.push({ node: bNode, targetPct: prevSnap.pct, tone: prevSnap.tone, hasVal: true });
        } else {
          var pctAttr = bNode.getAttribute('data-bar-pct');
          var hasV = pctAttr !== null && pctAttr !== '' && Number.isFinite(Number(pctAttr));
          var tPct = hasV ? Math.max(0, Math.min(100, Number(pctAttr))) : 0;
          var tTone = bNode.getAttribute('data-bar-tone') || resolveQuotaTone(tPct, hasV);
          targets.push({ node: bNode, targetPct: tPct, tone: tTone, hasVal: hasV });
        }
      }

      if (motion.reduced || !targets.length) {
        for (var m = 0; m < targets.length; m++) {
          setBarVisualState(targets[m].node, targets[m].targetPct, targets[m].tone, targets[m].hasVal);
        }
        finishMotionCleanup(root, localState, motion);
        return;
      }

      var win = container && container.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
      var rafFn = (win && typeof win.requestAnimationFrame === 'function') ? win.requestAnimationFrame.bind(win) : (fn) => setTimeout(() => fn(Date.now()), 16);
      var chargeStartTs = Date.now();
      var stepCharge = function () {
        if (localState.refreshMotions.get(norm) !== motion) return;
        var elapsed = Date.now() - chargeStartTs;
        var progress = Math.max(0, Math.min(1, elapsed / motion.chargeDurationMs));
        var eased = 1 - Math.pow(1 - progress, 3);
        for (var tIdx = 0; tIdx < targets.length; tIdx++) {
          var item = targets[tIdx];
          if (!item.hasVal) continue;
          var val = item.targetPct <= 0 ? 0 : (item.targetPct * eased);
          setBarVisualState(item.node, val, item.tone, true);
        }
        if (progress < 1) {
          motion.rafId = rafFn(stepCharge);
        } else {
          motion.rafId = 0;
          for (var fIdx = 0; fIdx < targets.length; fIdx++) {
            var fin = targets[fIdx];
            setBarVisualState(fin.node, fin.targetPct, fin.tone, fin.hasVal);
          }
          finishMotionCleanup(root, localState, motion);
        }
      };
      motion.rafId = rafFn(stepCharge);
    };

    if (motion.pauseDurationMs > 0) {
      motion.phase = 'pausing';
      motion.timerId = setTimeout(function () {
        motion.timerId = null;
        startCharge();
      }, motion.pauseDurationMs);
    } else {
      startCharge();
    }
  }

  function finishMotionCleanup(root, localState, motion) {
    var norm = motion.email;
    cancelMotionTimers(motion);
    if (localState.refreshMotions.get(norm) === motion) {
      localState.refreshMotions.delete(norm);
    }
    localState.refreshingEmails.delete(norm);
    var topBtn = byId(root, 'ag-ac-btn-refresh');
    if (topBtn && localState.refreshingEmails.size === 0) {
      topBtn.classList.remove('is-spinning');
    }
    var curRow = findRowElementByEmail(root, norm);
    var rfBtn = curRow ? curRow.querySelector('[data-ac-op="refresh"]') : null;
    if (rfBtn) {
      rfBtn.classList.remove('is-spinning');
      rfBtn.removeAttribute('aria-busy');
      rfBtn.disabled = false;
    }
    if (localState.lastData) {
      renderHostAccountsPage(root, localState.lastData);
    }
  }

  function mergeFreshOverviewIntoAccountsData(baseData, overviewOrAccount, normEmail) {
    if (!baseData || typeof baseData !== 'object') return baseData;
    var freshAccounts = Array.isArray(overviewOrAccount?.accounts)
      ? overviewOrAccount.accounts
      : (overviewOrAccount && overviewOrAccount.email ? [overviewOrAccount] : []);
    if (!freshAccounts.length) return baseData;
    var freshByEmail = new Map();
    for (var fi = 0; fi < freshAccounts.length; fi++) {
      var fa = freshAccounts[fi];
      if (!fa || !fa.email) continue;
      freshByEmail.set(String(fa.email).trim().toLowerCase(), fa);
    }
    var targetFresh = freshByEmail.get(normEmail);
    var nextAccounts = Array.isArray(baseData.accounts)
      ? baseData.accounts.map(function (oldAcc) {
        if (!oldAcc || !oldAcc.email) return oldAcc;
        var k = String(oldAcc.email).trim().toLowerCase();
        var hit = freshByEmail.get(k);
        if (!hit) return oldAcc;
        return Object.assign({}, oldAcc, hit);
      })
      : freshAccounts.slice();
    var nextActive = baseData.activeAccount;
    if (nextActive && nextActive.email) {
      var actFresh = freshByEmail.get(String(nextActive.email).trim().toLowerCase());
      if (actFresh) nextActive = Object.assign({}, nextActive, actFresh);
    }
    return Object.assign({}, baseData, {
      accounts: nextAccounts,
      activeAccount: nextActive,
      nowMs: Math.max(Date.now(), Number(targetFresh?.lastQuotaUpdatedAtMs || 0))
    });
  }

  function completeAccountQuotaRefreshMotion(root, email, resultPayload) {
    var container = byId(root, 'ag-ac-root');
    if (!container || !email) return false;
    var localState = container._agAcLocalState;
    if (!localState) return false;
    var norm = String(email).trim().toLowerCase();
    var motion = localState.refreshMotions.get(norm);
    var payload = resultPayload ? Object.assign({}, resultPayload) : { ok: true };
    if (payload.overview || payload.account) {
      payload.data = mergeFreshOverviewIntoAccountsData(payload.data || localState.lastData, payload.overview || payload.account, norm);
    }
    if (payload.ok === false && payload.error && localState.inlineRowHints) {
      localState.inlineRowHints.set(norm, { tone: 'error', text: String(payload.error) });
    } else if (payload.ok === true && localState.inlineRowHints) {
      localState.inlineRowHints.delete(norm);
    }

    var dispatchComplete = function (finalPayload) {
      var curMotion = localState.refreshMotions.get(norm);
      if (!curMotion) {
        localState.refreshingEmails.delete(norm);
        if (finalPayload && finalPayload.data) {
          renderHostAccountsPage(root, finalPayload.data, { forceRowEmail: norm });
        }
        return false;
      }
      if (curMotion.phase === 'draining') {
        curMotion.pendingResult = finalPayload || { ok: true };
        return true;
      }
      runChargeFromZero(root, localState, curMotion, finalPayload || { ok: true });
      return true;
    };

    var snapBase = payload.data || localState.lastData;
    var snapAcc = Array.isArray(snapBase?.accounts)
      ? snapBase.accounts.find(function (a) { return a && String(a.email || '').trim().toLowerCase() === norm; })
      : null;
    var snapUpdatedAt = Number(snapAcc?.lastQuotaUpdatedAtMs || snapAcc?.quotaSnapshot?.fetchedAtMs || 0);
    var prevUpdatedAt = Number(motion?.prevQuotaUpdatedAtMs || 0);
    var looksStale = Boolean(
      !payload.overview
      && !payload.account
      && snapAcc
      && (snapUpdatedAt <= prevUpdatedAt)
    );
    var winObj = container.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    var getOverviewFn = winObj?.contextMeterAPI?.getAccountsOverview;
    if (looksStale && typeof getOverviewFn === 'function') {
      Promise.resolve()
        .then(function () { return getOverviewFn(); })
        .then(function (freshOv) {
          if (freshOv && Array.isArray(freshOv.accounts)) {
            payload.data = mergeFreshOverviewIntoAccountsData(payload.data || localState.lastData, freshOv, norm);
          }
          dispatchComplete(payload);
        })
        .catch(function () {
          dispatchComplete(payload);
        });
      return true;
    }

    return dispatchComplete(payload);
  }

  function initHostAccountsPage(root, callbacks) {
    var container = byId(root, 'ag-ac-root');
    if (!container || container.dataset?.agAcBound === '1') return;
    if (container.dataset) container.dataset.agAcBound = '1';

    var cbs = callbacks || {};
    var localState = createAccountsUiLocalState();
    container._agAcLocalState = localState;
    container._agAcCallbacks = cbs;

    var searchEl = byId(root, 'ag-ac-search');
    if (searchEl) {
      var acSearchComposing = false;
      var resolveAcSearchRaf = function () {
        var win = (searchEl.ownerDocument && searchEl.ownerDocument.defaultView)
          || (typeof window !== 'undefined' ? window : null)
          || (typeof globalThis !== 'undefined' ? globalThis : null);
        var rafFn = (win && typeof win.requestAnimationFrame === 'function')
          ? win.requestAnimationFrame.bind(win)
          : (typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null);
        var cafFn = (win && typeof win.cancelAnimationFrame === 'function')
          ? win.cancelAnimationFrame.bind(win)
          : (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null);
        return { raf: rafFn, caf: cafFn };
      };
      var captureSearchFocusSnapshot = function () {
        var ownerDoc = searchEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
        var rootNode = typeof searchEl.getRootNode === 'function' ? searchEl.getRootNode() : null;
        var activeNode = (root && root.activeElement) || (rootNode && rootNode.activeElement) || (ownerDoc && ownerDoc.activeElement) || null;
        var focused = activeNode === searchEl;
        return {
          focused: focused,
          start: focused && typeof searchEl.selectionStart === 'number' ? searchEl.selectionStart : null,
          end: focused && typeof searchEl.selectionEnd === 'number' ? searchEl.selectionEnd : null,
          dir: focused && typeof searchEl.selectionDirection === 'string' ? searchEl.selectionDirection : undefined
        };
      };
      var restoreSearchFocusSnapshot = function (snap) {
        if (!snap || !snap.focused) return;
        var ownerDoc = searchEl.ownerDocument || (typeof document !== 'undefined' ? document : null);
        var rootNode = typeof searchEl.getRootNode === 'function' ? searchEl.getRootNode() : null;
        var activeAfter = (root && root.activeElement) || (rootNode && rootNode.activeElement) || (ownerDoc && ownerDoc.activeElement) || null;
        if (activeAfter !== searchEl && typeof searchEl.focus === 'function') {
          try { searchEl.focus({ preventScroll: true }); } catch { try { searchEl.focus(); } catch { } }
        }
        if (snap.start !== null && snap.end !== null && typeof searchEl.setSelectionRange === 'function') {
          try {
            if (snap.dir) searchEl.setSelectionRange(snap.start, snap.end, snap.dir);
            else searchEl.setSelectionRange(snap.start, snap.end);
          } catch { }
        }
      };
      var cancelScheduledAcSearchRender = function () {
        if (localState.searchRafId === null) return;
        var api = resolveAcSearchRaf();
        if (localState.searchRafUsingTimeout) {
          clearTimeout(localState.searchRafId);
        } else if (typeof api.caf === 'function') {
          api.caf(localState.searchRafId);
        }
        localState.searchRafId = null;
        localState.searchRafUsingTimeout = false;
      };
      var flushAcSearchRenderNow = function () {
        localState.searchRafId = null;
        localState.searchRafUsingTimeout = false;
        if (!localState.lastData) return;
        var focusSnap = captureSearchFocusSnapshot();
        localState.searchFlushCount = (localState.searchFlushCount || 0) + 1;
        renderHostAccountsPage(root, localState.lastData, { forceRows: true, preserveSearchFocus: focusSnap.focused });
        restoreSearchFocusSnapshot(focusSnap);
      };
      var scheduleAcSearchRender = function () {
        if (!localState.lastData) return;
        if (localState.searchRafId !== null) return;
        var api = resolveAcSearchRaf();
        if (typeof api.raf === 'function') {
          localState.searchRafUsingTimeout = false;
          localState.searchRafId = api.raf(flushAcSearchRenderNow);
        } else {
          localState.searchRafUsingTimeout = true;
          localState.searchRafId = setTimeout(flushAcSearchRenderNow, 16);
        }
      };
      searchEl.addEventListener('compositionstart', function () {
        acSearchComposing = true;
      });
      searchEl.addEventListener('compositionend', function () {
        acSearchComposing = false;
        localState.searchQuery = String(searchEl.value || '').trim();
        localState.page = 1;
        scheduleAcSearchRender();
      });
      searchEl.addEventListener('input', function (ev) {
        if (acSearchComposing || ev?.isComposing) return;
        localState.searchQuery = String(searchEl.value || '').trim();
        localState.page = 1;
        scheduleAcSearchRender();
      });
      searchEl.addEventListener('keydown', function (ev) {
        if (ev && ev.key === 'Escape' && (searchEl.value || localState.searchQuery)) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          cancelScheduledAcSearchRender();
          var focusSnap = captureSearchFocusSnapshot();
          searchEl.value = '';
          localState.searchQuery = '';
          localState.page = 1;
          if (focusSnap.focused) {
            focusSnap.start = 0;
            focusSnap.end = 0;
          }
          if (localState.lastData) {
            localState.searchFlushCount = (localState.searchFlushCount || 0) + 1;
            renderHostAccountsPage(root, localState.lastData, { forceRows: true, preserveSearchFocus: focusSnap.focused });
          }
          restoreSearchFocusSnapshot(focusSnap);
        }
      });
    }

    var resolveEventEl = function (ev) {
      var t = ev && ev.target;
      if (!t) return null;
      return (t.nodeType === 3 && t.parentElement) ? t.parentElement : t;
    };

    var viewToggle = byId(root, 'ag-ac-view-toggle');
    if (viewToggle) {
      var syncViewToggleButtons = function (nextView) {
        var vBtns = viewToggle.querySelectorAll ? viewToggle.querySelectorAll('[data-ac-view]') : [];
        for (var vi = 0; vi < vBtns.length; vi++) {
          var isAct = vBtns[vi].getAttribute('data-ac-view') === nextView;
          vBtns[vi].classList?.toggle?.('is-active', isAct);
          vBtns[vi].setAttribute?.('aria-checked', isAct ? 'true' : 'false');
        }
      };
      var applyAccountsViewBtn = function (btn) {
        if (!btn) return;
        var nextView = btn.getAttribute('data-ac-view') === 'cards' ? 'cards' : 'list';
        if (nextView === localState.viewMode) return;
        localState.viewMode = nextView;
        syncViewToggleButtons(nextView);
        if (localState.lastData) renderHostAccountsPage(root, localState.lastData, { forceRows: true });
      };
      viewToggle.addEventListener('click', function (e) {
        if (e && e.isTrusted && e.detail > 0) return;
        var evEl = resolveEventEl(e);
        var btn = evEl && evEl.closest ? evEl.closest('[data-ac-view]') : null;
        applyAccountsViewBtn(btn);
      });
      ensureLiquidGlassSegControl(viewToggle, {
        onOptimisticSelect: function (btn) {
          if (!btn) return;
          syncViewToggleButtons(btn.getAttribute('data-ac-view') === 'cards' ? 'cards' : 'list');
        },
        onSelect: applyAccountsViewBtn
      });
      viewToggle.addEventListener('keydown', function (e) {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        var k = String(e.key || '');
        if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
        var btns = Array.from(viewToggle.querySelectorAll('button[data-ac-view]'));
        var curBtn = resolveEventEl(e)?.closest?.('button[data-ac-view]');
        var idx = btns.indexOf(curBtn);
        if (idx < 0 || btns.length < 2) return;
        e.preventDefault?.();
        var nextIdx = k === 'Home' ? 0 : (k === 'End' ? btns.length - 1 : (idx + (k === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length);
        var nextBtn = btns[nextIdx];
        if (nextBtn) {
          nextBtn.focus?.({ preventScroll: true });
          nextBtn.click?.();
        }
      });
    }

    var hideEmailBtn = byId(root, 'ag-ac-btn-hide-email');
    if (hideEmailBtn) {
      var hideEmailSeq = 0;
      hideEmailBtn.addEventListener('click', function () {
        var prevPressed = hideEmailBtn.getAttribute('aria-pressed') === 'true';
        var nextPressed = !prevPressed;
        var mySeq = ++hideEmailSeq;
        hideEmailBtn.setAttribute('aria-pressed', nextPressed ? 'true' : 'false');
        hideEmailBtn.classList?.toggle?.('is-toggle-on', nextPressed);
        if (typeof cbs.onAction === 'function') {
          var ret;
          try {
            ret = cbs.onAction('toggleHideEmail', null);
          } catch (err) {
            if (hideEmailSeq === mySeq) {
              hideEmailBtn.setAttribute('aria-pressed', prevPressed ? 'true' : 'false');
              hideEmailBtn.classList?.toggle?.('is-toggle-on', prevPressed);
            }
            throw err;
          }
          if (ret && typeof ret.then === 'function') {
            ret.then(function (res) {
              if (res && res.ok === false && hideEmailSeq === mySeq) {
                hideEmailBtn.setAttribute('aria-pressed', prevPressed ? 'true' : 'false');
                hideEmailBtn.classList?.toggle?.('is-toggle-on', prevPressed);
              }
            }, function () {
              if (hideEmailSeq === mySeq) {
                hideEmailBtn.setAttribute('aria-pressed', prevPressed ? 'true' : 'false');
                hideEmailBtn.classList?.toggle?.('is-toggle-on', prevPressed);
              }
            });
          } else if (ret && ret.ok === false && hideEmailSeq === mySeq) {
            hideEmailBtn.setAttribute('aria-pressed', prevPressed ? 'true' : 'false');
            hideEmailBtn.classList?.toggle?.('is-toggle-on', prevPressed);
          }
        }
      });
    }

    var filtersEl = byId(root, 'ag-ac-plan-filters');
    if (filtersEl) {
      filtersEl.addEventListener('keydown', function (e) {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        var k = String(e.key || '');
        if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
        var btns = Array.from(filtersEl.querySelectorAll('button:not([disabled])'));
        var curBtn = resolveEventEl(e)?.closest?.('button');
        var idx = btns.indexOf(curBtn);
        if (idx < 0 || btns.length < 2) return;
        e.preventDefault?.();
        var nextIdx = k === 'Home' ? 0 : (k === 'End' ? btns.length - 1 : (idx + (k === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length);
        btns[nextIdx]?.focus?.({ preventScroll: true });
      });
      filtersEl.addEventListener('click', function (e) {
        var evEl = resolveEventEl(e);
        var sortBtn = evEl && evEl.closest ? evEl.closest('[data-ac-sort]') : null;
        if (sortBtn) {
          localState.sortByHighQuota = !localState.sortByHighQuota;
          localState.page = 1;
          var lbls = localState.lastData?.labels || {};
          showToast(root, localState.sortByHighQuota ? (lbls.sortHighQuotaOn || '已按最高剩余额度优先排序') : (lbls.sortHighQuotaOff || '已恢复默认排序'));
          if (localState.lastData) renderHostAccountsPage(root, localState.lastData, { forceRows: true, forceFilters: true });
          return;
        }
        var btn = evEl && evEl.closest ? evEl.closest('[data-ac-plan-filter]') : null;
        if (!btn) return;
        localState.planFilter = btn.getAttribute('data-ac-plan-filter') || 'all';
        localState.page = 1;
        if (localState.lastData) renderHostAccountsPage(root, localState.lastData, { forceRows: true, forceFilters: true });
      });
    }

    var prevBtn = byId(root, 'ag-ac-page-prev');
    var nextBtn = byId(root, 'ag-ac-page-next');
    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        if (localState.page > 1) {
          localState.page -= 1;
          if (localState.lastData) renderHostAccountsPage(root, localState.lastData, { forceRows: true });
        }
      });
    }
    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        localState.page += 1;
        if (localState.lastData) renderHostAccountsPage(root, localState.lastData, { forceRows: true });
      });
    }

    var rowsBox = byId(root, 'ag-ac-rows');
    if (rowsBox) {
      var lockPointerWindow = function () {
        localState.pointerLockUntil = Date.now() + 320;
      };
      var releasePointerWindow = function () {
        localState.pointerLockUntil = Date.now() + 120;
        if (localState.deferredData && !localState.deferredRenderTimer) {
          localState.deferredRenderTimer = setTimeout(function () {
            localState.deferredRenderTimer = null;
            var d = localState.deferredData;
            localState.deferredData = null;
            if (d) renderHostAccountsPage(root, d);
          }, 140);
        }
      };
      rowsBox.addEventListener('pointerdown', lockPointerWindow);
      rowsBox.addEventListener('mousedown', lockPointerWindow);
      rowsBox.addEventListener('pointerup', releasePointerWindow);
      rowsBox.addEventListener('mouseup', releasePointerWindow);
      rowsBox.addEventListener('pointercancel', releasePointerWindow);

      rowsBox.addEventListener('click', function (e) {
        var target = e.target;
        if (!target || typeof target.closest !== 'function') return;
        var itemEl = target.closest('.ag-ac-item[data-account-id]');
        var stableId = itemEl ? itemEl.getAttribute('data-account-id') : '';
        var acc = stableId ? localState.itemMap.get(stableId) : null;
        var labels = (localState.lastData && localState.lastData.labels) || {};
        var busy = Boolean(localState.lastData && localState.lastData.busy);

        var cancelBtn = target.closest('[data-ac-confirm-cancel]');
        if (cancelBtn) {
          localState.pendingConfirm = null;
          if (localState.lastData) renderHostAccountsPage(root, localState.lastData, { forceRows: true });
          return;
        }
        var goBtn = target.closest('[data-ac-confirm-go]');
        if (goBtn) {
          var pc = localState.pendingConfirm;
          localState.pendingConfirm = null;
          if (localState.lastData) renderHostAccountsPage(root, localState.lastData, { forceRows: true });
          if (pc && typeof cbs.onAction === 'function') {
            cbs.onAction('removeAccountConfirm', { email: pc.email, isActive: Boolean(pc.isActive), account: acc });
          }
          return;
        }
        if (!acc) return;

        var emailBtn = target.closest('[data-ac-email-btn]');
        if (emailBtn) {
          var fullEmail = String(acc.email || '').trim();
          var globalHidden = Boolean(localState.lastData && localState.lastData.hideEmail);
          if (globalHidden) {
            if (localState.revealedEmailIds.has(stableId)) localState.revealedEmailIds.delete(stableId);
            else localState.revealedEmailIds.add(stableId);
            if (localState.lastData) renderHostAccountsPage(root, localState.lastData, { forceRows: true });
          }
          if (fullEmail) {
            try { navigator?.clipboard?.writeText?.(fullEmail); } catch { }
            showToast(root, (labels.emailCopied || '已复制邮箱') + ' · ' + fullEmail);
          }
          return;
        }

        var opBtn = target.closest('[data-ac-op]');
        if (!opBtn) return;
        var op = opBtn.getAttribute('data-ac-op');
        if (op === 'support') {
          if (typeof cbs.onAction === 'function') {
            cbs.onAction('openSupport', { url: acc.supportUrl || 'https://antigravity.google/support', email: acc.email });
          }
          showToast(root, labels.supportBtn || '官方支持');
          return;
        }
        if (op === 'verify') {
          if (busy) {
            showToast(root, labels.busyBlocked || '已有账号操作进行中，请稍候');
            return;
          }
          if (typeof cbs.onAction === 'function') cbs.onAction('verifyAccount', { email: acc.email });
          return;
        }
        if (op === 'refresh') {
          var directSwEl = byId(root, 'ag-ac-sw-directBackupAccountQuotaQueryEnabled');
          var directQueryOn = Boolean(
            (localState.lastData && localState.lastData.directBackupAccountQuotaQueryEnabled)
            || (directSwEl && directSwEl.getAttribute('aria-checked') === 'true')
          );
          if (!acc.isActive && !directQueryOn) {
            showToast(root, labels.backupRefreshNeedDirect || '需要开启「允许插件直接请求 Google 接口（有封号风险）」，或者切换到该账号');
            return;
          }
          var canRefresh = Boolean(acc.isActive || acc.hasRefreshToken || acc.hasAccessToken);
          var normClickEmail = String(acc.email || '').trim().toLowerCase();
          if (!canRefresh) {
            var missingCredMsg = labels.noRefreshCredHint || '缺少 refresh_token 凭据，请重新导入凭据或重新授权';
            if (localState.inlineRowHints) localState.inlineRowHints.set(normClickEmail, { tone: 'warn', text: missingCredMsg });
            showToast(root, missingCredMsg);
            if (localState.lastData) renderHostAccountsPage(root, localState.lastData, { forceRowEmail: normClickEmail });
            return;
          }
          if (busy && !localState.refreshingEmails.has(normClickEmail)) {
            showToast(root, labels.busyBlocked || '已有账号操作进行中，请稍候');
            return;
          }
          if (localState.inlineRowHints) localState.inlineRowHints.delete(normClickEmail);
          opBtn.classList.add('is-spinning');
          opBtn.setAttribute('aria-busy', 'true');
          if (typeof cbs.onAction === 'function') {
            cbs.onAction('refreshAccount', {
              email: acc.email,
              isActive: Boolean(acc.isActive),
              hasRefreshToken: Boolean(acc.hasRefreshToken),
              hasAccessToken: Boolean(acc.hasAccessToken),
              directBackupAccountQuotaQueryEnabled: directQueryOn
            });
          }
          return;
        }
        if (op === 'switch') {
          if (acc.isActive) {
            showToast(root, labels.alreadyActive || '该账号已是当前生效账号');
            return;
          }
          if (acc.suspended) {
            showToast(root, labels.suspendedSwitchBlocked || '该账号已标为服务停用');
            return;
          }
          if (busy) {
            showToast(root, labels.busyBlocked || '已有账号操作进行中，请稍候');
            return;
          }
          if (typeof cbs.onAction === 'function') {
            cbs.onAction('switchAccount', { email: acc.email, account: acc });
          }
          return;
        }
        if (op === 'remove') {
          if (busy) {
            showToast(root, labels.busyBlocked || '已有账号操作进行中，请稍候');
            return;
          }
          var hideEmail = Boolean(localState.lastData && localState.lastData.hideEmail);
          localState.pendingConfirm = {
            type: 'remove',
            email: acc.email,
            displayEmail: hideEmail ? (acc.maskedEmail || acc.email) : (acc.email || acc.maskedEmail),
            stableId: stableId,
            isActive: Boolean(acc.isActive)
          };
          if (localState.lastData) renderHostAccountsPage(root, localState.lastData, { forceRows: true });
        }
      });
    }

    var selects = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-select], select.ag-ns-select, [data-ag-tfx-select]') : [];
    for (var k = 0; k < selects.length; k++) {
      (function (sel) {
        var key = sel.getAttribute('data-ag-ns-select');
        enhanceNativeSelect(container, sel);
        sel.addEventListener('change', function () {
          if (sel._agNsDdCtrl && typeof sel._agNsDdCtrl.sync === 'function') sel._agNsDdCtrl.sync();
          if (key && typeof cbs.onChange === 'function') cbs.onChange(key, sel.value, { sourceEl: sel });
        });
      })(selects[k]);
    }

    container.addEventListener('click', function (e) {
      if (!e.target?.closest?.('.ag-ns-dd-wrap')) {
        closeAllNativeDropdowns(container, null);
      }
    });

    var ownerDoc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (ownerDoc && typeof ownerDoc.addEventListener === 'function') {
      if (!ownerDoc._agNsActiveContainers) ownerDoc._agNsActiveContainers = new Set();
      ownerDoc._agNsActiveContainers.add(container);
      if (!ownerDoc._agNsDdOutsideBound) {
        ownerDoc._agNsDdOutsideBound = true;
        ownerDoc.addEventListener('click', function (e) {
          var path = typeof e.composedPath === 'function' ? e.composedPath() : [];
          for (var p = 0; p < path.length; p++) {
            if (path[p]?.classList?.contains?.('ag-ns-dd-wrap')) return;
          }
          for (var box of ownerDoc._agNsActiveContainers) {
            if (box && box.isConnected) closeAllNativeDropdowns(box, null);
          }
        });
      }
    }

    var setAcSwitchOptimistic = function (swEl, key, val, ttlMs) {
      var nextBool = Boolean(val);
      if (swEl) {
        swEl.classList?.toggle?.('is-on', nextBool);
        swEl.setAttribute?.('aria-checked', nextBool ? 'true' : 'false');
      }
      localState.switchSeq += 1;
      localState.switchOptimistic.set(key, { value: nextBool, seq: localState.switchSeq, untilMs: Date.now() + (ttlMs || 1200) });
      return localState.switchSeq;
    };

    var emitAcSwitchWithRollback = function (swEl, key, nextVal, meta, onRollback) {
      var prevVal = !Boolean(nextVal);
      var mySeq = setAcSwitchOptimistic(swEl, key, nextVal, 1200);
      var rollback = function () {
        var cur = localState.switchOptimistic.get(key);
        if (!cur || cur.seq !== mySeq) return;
        localState.switchOptimistic.delete(key);
        if (swEl) {
          swEl.classList?.toggle?.('is-on', prevVal);
          swEl.setAttribute?.('aria-checked', prevVal ? 'true' : 'false');
        }
        if (typeof onRollback === 'function') onRollback(prevVal);
      };
      if (typeof cbs.onChange !== 'function') return;
      var ret;
      try {
        ret = cbs.onChange(key, nextVal, meta || { sourceEl: swEl });
      } catch (err) {
        rollback();
        throw err;
      }
      if (ret && typeof ret.then === 'function') {
        ret.then(function (res) {
          if (res && res.ok === false) rollback();
        }, rollback);
      } else if (ret && ret.ok === false) {
        rollback();
      }
    };

    var asMasterSw = byId(root, 'ag-ns-sw-autoSwitchEnabled');
    if (asMasterSw) {
      asMasterSw.addEventListener('click', function () {
        if (asMasterSw.disabled || asMasterSw.getAttribute('aria-disabled') === 'true' || asMasterSw.getAttribute('aria-busy') === 'true') {
          var hint = asMasterSw.getAttribute('data-disabled-hint') || '';
          if (hint) showToast(root, hint);
          return;
        }
        var nextVal = asMasterSw.getAttribute('aria-checked') !== 'true';
        emitAcSwitchWithRollback(asMasterSw, 'autoSwitchEnabled', nextVal, { sourceEl: asMasterSw });
      });
    }

    var perTurnSw = byId(root, 'ag-ac-sw-perTurnQuotaStatsEnabled');
    if (perTurnSw) {
      perTurnSw.addEventListener('click', function () {
        if (perTurnSw.disabled || perTurnSw.getAttribute('aria-disabled') === 'true') {
          var hint = perTurnSw.getAttribute('data-disabled-hint') || '';
          if (hint) showToast(root, hint);
          return;
        }
        var nextVal = perTurnSw.getAttribute('aria-checked') !== 'true';
        if (localState.lastData) localState.lastData.perTurnQuotaStatsEnabled = nextVal;
        emitAcSwitchWithRollback(perTurnSw, 'perTurnQuotaStatsEnabled', nextVal, { sourceEl: perTurnSw }, function (prevVal) {
          if (localState.lastData) localState.lastData.perTurnQuotaStatsEnabled = prevVal;
        });
      });
    }

    var directQueryModal = byId(root, 'ag-ac-direct-query-confirm');
    var addBlockedModal = byId(root, 'ag-ac-add-blocked-modal');
    var pendingDirectConfirmAction = '';
    var lastModalTriggerEl = null;
    var restoreModalTriggerFocus = function () {
      var prev = lastModalTriggerEl;
      lastModalTriggerEl = null;
      try { if (prev && prev.isConnected !== false) prev.focus?.({ preventScroll: true }); } catch { }
    };
    var closeDirectQueryConfirm = function () {
      pendingDirectConfirmAction = '';
      if (directQueryModal) directQueryModal.hidden = true;
      restoreModalTriggerFocus();
    };
    var openDirectQueryConfirm = function (afterAction, triggerEl) {
      pendingDirectConfirmAction = String(afterAction || '');
      lastModalTriggerEl = triggerEl || root.activeElement || null;
      if (directQueryModal) {
        directQueryModal.hidden = false;
        try { byId(root, 'ag-ac-dq-confirm-cancel')?.focus?.({ preventScroll: true }); } catch { }
      }
    };
    var closeAddBlockedModal = function () {
      if (addBlockedModal) addBlockedModal.hidden = true;
      restoreModalTriggerFocus();
    };
    var openAddBlockedModal = function (triggerEl) {
      lastModalTriggerEl = triggerEl || root.activeElement || null;
      if (addBlockedModal) {
        addBlockedModal.hidden = false;
        try { byId(root, 'ag-ac-add-blocked-cancel')?.focus?.({ preventScroll: true }); } catch { }
      }
    };
    var directQuerySw = byId(root, 'ag-ac-sw-directBackupAccountQuotaQueryEnabled');
    if (directQuerySw) {
      directQuerySw.addEventListener('click', function () {
        var curOn = directQuerySw.getAttribute('aria-checked') === 'true';
        if (!curOn) {
          openDirectQueryConfirm('', directQuerySw);
          return;
        }
        if (localState.lastData) localState.lastData.directBackupAccountQuotaQueryEnabled = false;
        var acBackupNoteOff = byId(root, 'ag-ns-autoswitch-backup-note');
        if (acBackupNoteOff) acBackupNoteOff.hidden = false;
        emitAcSwitchWithRollback(directQuerySw, 'directBackupAccountQuotaQueryEnabled', false, { sourceEl: directQuerySw }, function (prevVal) {
          if (localState.lastData) localState.lastData.directBackupAccountQuotaQueryEnabled = prevVal;
          var noteEl = byId(root, 'ag-ns-autoswitch-backup-note');
          if (noteEl) noteEl.hidden = prevVal;
        });
      });
    }
    var dqCancelBtn = byId(root, 'ag-ac-dq-confirm-cancel');
    if (dqCancelBtn) {
      dqCancelBtn.addEventListener('click', closeDirectQueryConfirm);
    }
    var dqOkBtn = byId(root, 'ag-ac-dq-confirm-ok');
    if (dqOkBtn) {
      dqOkBtn.addEventListener('click', function () {
        var afterAct = pendingDirectConfirmAction;
        closeDirectQueryConfirm();
        if (localState.lastData) localState.lastData.directBackupAccountQuotaQueryEnabled = true;
        var acBackupNoteOn = byId(root, 'ag-ns-autoswitch-backup-note');
        if (acBackupNoteOn) acBackupNoteOn.hidden = true;
        emitAcSwitchWithRollback(directQuerySw, 'directBackupAccountQuotaQueryEnabled', true, {
          confirmed: true,
          afterAction: afterAct || undefined,
          sourceEl: directQuerySw || dqOkBtn
        }, function (prevVal) {
          if (localState.lastData) localState.lastData.directBackupAccountQuotaQueryEnabled = prevVal;
          var noteEl = byId(root, 'ag-ns-autoswitch-backup-note');
          if (noteEl) noteEl.hidden = prevVal;
        });
        if (afterAct === 'addAccount' && typeof cbs.onAction === 'function') {
          cbs.onAction('addAccount', { afterDirectConfirm: true });
        }
      });
    }
    var addBlockedCancelBtn = byId(root, 'ag-ac-add-blocked-cancel');
    if (addBlockedCancelBtn) {
      addBlockedCancelBtn.addEventListener('click', closeAddBlockedModal);
    }
    var addBlockedImportBtn = byId(root, 'ag-ac-add-blocked-import');
    if (addBlockedImportBtn) {
      addBlockedImportBtn.addEventListener('click', function () {
        closeAddBlockedModal();
        if (typeof cbs.onAction === 'function') {
          cbs.onAction('importCurrent', { source: 'addBlockedModal' });
        }
      });
    }
    var addBlockedEnableBtn = byId(root, 'ag-ac-add-blocked-enable');
    if (addBlockedEnableBtn) {
      addBlockedEnableBtn.addEventListener('click', function () {
        closeAddBlockedModal();
        openDirectQueryConfirm('addAccount');
      });
    }
    if (directQueryModal) {
      directQueryModal.addEventListener('click', function (ev) {
        if (ev.target === directQueryModal) closeDirectQueryConfirm();
      });
    }
    if (addBlockedModal) {
      addBlockedModal.addEventListener('click', function (ev) {
        if (ev.target === addBlockedModal) closeAddBlockedModal();
      });
    }
    var trapAcModalFocusTab = function (modalEl, ev) {
      if (!modalEl || modalEl.hidden || ev.key !== 'Tab') return false;
      var focusables = Array.from(modalEl.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
        .filter(function (el) { return !el.hidden; });
      if (!focusables.length) return false;
      var cur = (root && root.activeElement) || ownerDoc?.activeElement || null;
      var idx = focusables.indexOf(cur);
      ev.preventDefault?.();
      ev.stopPropagation?.();
      var nextIdx = idx < 0
        ? (ev.shiftKey ? focusables.length - 1 : 0)
        : (idx + (ev.shiftKey ? -1 : 1) + focusables.length) % focusables.length;
      try { focusables[nextIdx]?.focus?.({ preventScroll: true }); } catch { }
      return true;
    };
    if (ownerDoc && typeof ownerDoc.addEventListener === 'function') {
      ownerDoc.addEventListener('keydown', function (ev) {
        if (directQueryModal && !directQueryModal.hidden) {
          if (ev.key === 'Escape') {
            ev.preventDefault?.();
            ev.stopPropagation?.();
            closeDirectQueryConfirm();
          } else if (ev.key === 'Tab') {
            trapAcModalFocusTab(directQueryModal, ev);
          }
        } else if (addBlockedModal && !addBlockedModal.hidden) {
          if (ev.key === 'Escape') {
            ev.preventDefault?.();
            ev.stopPropagation?.();
            closeAddBlockedModal();
          } else if (ev.key === 'Tab') {
            trapAcModalFocusTab(addBlockedModal, ev);
          }
        }
      }, true);
    }

    var thInp = byId(root, 'ag-ns-inp-autoSwitchThreshold');
    if (thInp) {
      thInp.addEventListener('input', function () {
        if (typeof cbs.onChange === 'function') cbs.onChange('autoSwitchThreshold', thInp.value, { sourceEl: thInp });
      });
    }

    var targetsWrap = byId(root, 'ag-ns-autoswitch-targets');
    var compatTargetSel = byId(root, 'ag-ns-sel-autoSwitchTarget');
    if (targetsWrap) {
      targetsWrap.addEventListener('change', function (e) {
        var chk = e.target;
        if (!chk || chk.type !== 'checkbox') return;
        var chip = chk.closest ? chk.closest('.ag-ns-cand-chip') : chk.parentNode;
        if (chip && chip.classList) chip.classList.toggle('is-checked', Boolean(chk.checked));
        var checkedTargets = [];
        var allChks = targetsWrap.querySelectorAll ? targetsWrap.querySelectorAll('input[type="checkbox"]') : [];
        for (var ti = 0; ti < allChks.length; ti++) {
          if (allChks[ti].checked && allChks[ti].value) checkedTargets.push(allChks[ti].value);
        }
        if (compatTargetSel) {
          compatTargetSel.value = checkedTargets[0] || '';
          if (compatTargetSel._agNsDdCtrl && typeof compatTargetSel._agNsDdCtrl.sync === 'function') {
            compatTargetSel._agNsDdCtrl.sync();
          }
        }
        if (typeof cbs.onChange === 'function') {
          cbs.onChange('autoSwitchTargets', checkedTargets, { sourceEl: chk });
        }
      });
    }
    if (compatTargetSel) {
      compatTargetSel.addEventListener('change', function () {
        var val = String(compatTargetSel.value || '').trim();
        if (targetsWrap && val) {
          var allChks = targetsWrap.querySelectorAll ? targetsWrap.querySelectorAll('input[type="checkbox"]') : [];
          for (var ti = 0; ti < allChks.length; ti++) {
            var matched = allChks[ti].value === val;
            allChks[ti].checked = matched;
            var chip = allChks[ti].closest ? allChks[ti].closest('.ag-ns-cand-chip') : allChks[ti].parentNode;
            if (chip && chip.classList) chip.classList.toggle('is-checked', matched);
          }
        }
      });
    }

    var autoRestartSw = byId(root, 'ag-ns-sw-autoSwitchAutoRestart');
    if (autoRestartSw) {
      autoRestartSw.addEventListener('click', function () {
        var nextVal = autoRestartSw.getAttribute('aria-checked') !== 'true';
        emitAcSwitchWithRollback(autoRestartSw, 'autoSwitchAutoRestart', nextVal, { sourceEl: autoRestartSw });
      });
    }

    var cmdCopyBtn = byId(root, 'ag-ns-autoswitch-cmd-copy');
    if (cmdCopyBtn) {
      cmdCopyBtn.addEventListener('click', function () {
        var cmdTextEl = byId(root, 'ag-ns-autoswitch-cmd-text');
        var cmdStr = String(cmdTextEl?.textContent || '').trim();
        if (cmdStr) {
          try { navigator?.clipboard?.writeText?.(cmdStr); } catch { }
          showToast(root, nsT('accountsPage.cmdCopied', { cmd: cmdStr }, 'Command copied · ' + cmdStr));
        }
      });
    }

    var candWrap = byId(root, 'ag-ns-autoswitch-candidates');
    if (candWrap) {
      candWrap.addEventListener('change', function (e) {
        var chk = e.target;
        if (!chk || chk.type !== 'checkbox') return;
        var chip = chk.closest ? chk.closest('.ag-ns-cand-chip') : chk.parentNode;
        if (chip && chip.classList) chip.classList.toggle('is-checked', Boolean(chk.checked));
        var checkedEmails = [];
        var allChks = candWrap.querySelectorAll ? candWrap.querySelectorAll('input[type="checkbox"]') : [];
        for (var ci = 0; ci < allChks.length; ci++) {
          if (allChks[ci].checked && allChks[ci].value) checkedEmails.push(allChks[ci].value);
        }
        if (typeof cbs.onChange === 'function') {
          cbs.onChange('autoSwitchCandidates', checkedEmails, { sourceEl: chk });
        }
      });
    }

    var acSwitchRowPairs = [
      ['ag-ac-row-perTurnQuotaStatsEnabled', 'ag-ac-sw-perTurnQuotaStatsEnabled'],
      ['ag-ac-row-directBackupAccountQuotaQueryEnabled', 'ag-ac-sw-directBackupAccountQuotaQueryEnabled'],
      ['ag-ns-row-autoSwitchEnabled', 'ag-ns-sw-autoSwitchEnabled'],
      ['ag-ac-row-autoSwitchAutoRestart', 'ag-ns-sw-autoSwitchAutoRestart'],
      ['ag-ac-row-webhookEnabled', 'ag-ns-sw-webhookEnabled']
    ];
    for (var srIdx = 0; srIdx < acSwitchRowPairs.length; srIdx++) {
      (function (pair) {
        var rowEl = byId(root, pair[0]);
        var swEl = byId(root, pair[1]);
        if (!rowEl || !swEl) return;
        rowEl.addEventListener('click', function (ev) {
          var tNode = ev && ev.target;
          if (tNode === swEl) return;
          if (tNode && typeof tNode.closest === 'function') {
            if (tNode.closest('button, input, select, textarea, a, label, .ag-ns-dd-wrap, .ag-ns-seg, [role="switch"], [role="combobox"]')) {
              return;
            }
          }
          try {
            var winObj = container.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
            if (String(winObj?.getSelection?.()?.toString?.() || '').trim().length > 0) return;
          } catch { }
          if (swEl.disabled || swEl.getAttribute('aria-disabled') === 'true') {
            var disabledHint = swEl.getAttribute('data-disabled-hint') || '';
            if (disabledHint) showToast(root, disabledHint);
            return;
          }
          if (swEl.getAttribute('aria-busy') === 'true') return;
          swEl.click();
        });
      })(acSwitchRowPairs[srIdx]);
    }

    var actionBtns = container.querySelectorAll ? container.querySelectorAll('[data-ag-ac-action]') : [];
    for (var a = 0; a < actionBtns.length; a++) {
      (function (btn) {
        var act = btn.getAttribute('data-ag-ac-action');
        btn.addEventListener('click', function () {
          if (act === 'addAccount') {
            var directOnNow = Boolean(localState.lastData && localState.lastData.directBackupAccountQuotaQueryEnabled);
            if (!directOnNow && addBlockedModal) {
              openAddBlockedModal();
              return;
            }
          }
          if (typeof cbs.onAction === 'function') cbs.onAction(act, null);
        });
      })(actionBtns[a]);
    }

    var whSw = byId(root, 'ag-ns-sw-webhookEnabled');
    var whProv = byId(root, 'ag-ns-sel-webhookProvider');
    var whUrl = byId(root, 'ag-ns-inp-webhookUrl');
    var whChat = byId(root, 'ag-ns-inp-webhookChatId');
    var whChkOk = byId(root, 'ag-ns-chk-wh-success');
    var whChkFail = byId(root, 'ag-ns-chk-wh-failed');
    var whChkLow = byId(root, 'ag-ns-chk-wh-low');
    var whChkCostWarn = byId(root, 'ag-ns-chk-wh-cost-warn');
    var whChkCostExceeded = byId(root, 'ag-ns-chk-wh-cost-exceeded');
    var whDailyCap = byId(root, 'ag-ns-inp-wh-dailyCap');
    var whMonthlyCap = byId(root, 'ag-ns-inp-wh-monthlyCap');
    var whWarnPct = byId(root, 'ag-ns-inp-wh-warningPct');
    var whSaveBtn = byId(root, 'ag-ns-btn-save-webhook');
    var whTestBtn = byId(root, 'ag-ns-btn-test-webhook');
    var whPillLive = byId(root, 'ag-ac-webhook-pill');

    var acThInput = byId(root, 'ag-ns-inp-autoSwitchThreshold');
    if (acThInput) {
      var commitAutoSwitchPct = function () {
        var rawStr = String(acThInput.value ?? '').trim();
        var n = rawStr === '' ? NaN : Number(rawStr);
        var clamped = Number.isFinite(n) ? Math.max(1, Math.min(95, Math.round(n))) : 10;
        if (String(clamped) !== String(acThInput.value)) acThInput.value = String(clamped);
        if (typeof cbs.onChange === 'function') {
          cbs.onChange('autoSwitchThreshold', String(clamped), { sourceEl: acThInput, eventType: 'commit' });
        }
      };
      acThInput.addEventListener('blur', commitAutoSwitchPct);
      acThInput.addEventListener('keydown', function (ev) {
        if (ev && ev.key === 'Enter' && !ev.isComposing && ev.keyCode !== 229) {
          ev.preventDefault?.();
          commitAutoSwitchPct();
          acThInput.blur?.();
        }
      });
    }

    var readWebhookFormPayload = function () {
      var rawDaily = whDailyCap ? String(whDailyCap.value ?? '').trim() : '';
      var rawMonthly = whMonthlyCap ? String(whMonthlyCap.value ?? '').trim() : '';
      var rawWarnPct = whWarnPct ? String(whWarnPct.value ?? '').trim() : '';
      return {
        enabled: whSw ? whSw.getAttribute('aria-checked') === 'true' : false,
        provider: whProv ? String(whProv.value || 'generic') : 'generic',
        url: whUrl ? String(whUrl.value || '').trim() : '',
        telegramChatId: whChat ? String(whChat.value || '').trim() : '',
        events: {
          switchSucceeded: whChkOk ? Boolean(whChkOk.checked) : true,
          switchFailed: whChkFail ? Boolean(whChkFail.checked) : true,
          quotaLow: whChkLow ? Boolean(whChkLow.checked) : true,
          costBudgetWarning: whChkCostWarn ? Boolean(whChkCostWarn.checked) : true,
          costBudgetExceeded: whChkCostExceeded ? Boolean(whChkCostExceeded.checked) : true
        },
        costBudget: {
          dailyCapUSD: rawDaily === '' ? 0 : Number(rawDaily),
          monthlyCapUSD: rawMonthly === '' ? 0 : Number(rawMonthly),
          warningPct: rawWarnPct === '' ? 80 : Number(rawWarnPct)
        }
      };
    };

    var syncWebhookInteractiveButtons = function () {
      var form = readWebhookFormPayload();
      var testBusy = Boolean(localState.lastData && localState.lastData.webhookTestState && localState.lastData.webhookTestState.busy);
      var hasErr = Boolean(localState.lastData && localState.lastData.webhookTestState && localState.lastData.webhookTestState.tone === 'error');
      if (whPillLive) {
        whPillLive.textContent = form.enabled ? nsT('prefs.stateOn', null, 'On') : nsT('prefs.stateOff', null, 'Off');
        whPillLive.className = 'ag-ns-pill ' + (form.enabled ? 'is-active' : 'is-idle');
      }
      if (whTestBtn) {
        var canTest = Boolean(!testBusy && form.url.length > 0);
        whTestBtn.disabled = !canTest;
        if (!canTest) {
          var testDisHint = testBusy
            ? nsT('ns.rehydrate.busyHint', null, 'Checking or applying status, please wait')
            : nsT('ns.webhook.urlPlaceholder', null, 'https://...');
          whTestBtn.title = testDisHint;
          whTestBtn.setAttribute('data-disabled-hint', testDisHint);
        } else {
          whTestBtn.removeAttribute?.('title');
          whTestBtn.removeAttribute?.('data-disabled-hint');
        }
      }
      if (whSaveBtn) {
        var canSaveWh = Boolean(!testBusy && (localState.webhookDirty || hasErr));
        var whAppliedLive = Boolean(!testBusy && !canSaveWh);
        whSaveBtn.disabled = !canSaveWh;
        whSaveBtn.classList?.toggle?.('is-applied', whAppliedLive);
        whSaveBtn.classList?.toggle?.('is-primary', canSaveWh);
        whSaveBtn.setAttribute('data-apply-state', testBusy ? 'busy' : (whAppliedLive ? 'applied' : (hasErr ? 'error' : 'dirty')));
        whSaveBtn.textContent = testBusy
          ? nsT('extModels.btn.applying', null, 'Applying…')
          : (canSaveWh
            ? nsT('ns.webhook.saveBtn', null, 'Save Notification Settings')
            : nsT('btn.appliedCheck', null, '✓ Applied'));
        if (!canSaveWh) {
          var saveDisHint = testBusy
            ? nsT('ns.rehydrate.busyHint', null, 'Checking or applying status, please wait')
            : nsT('btn.appliedHint', null, 'Settings are active. Modify any option to apply again.');
          whSaveBtn.title = saveDisHint;
          whSaveBtn.setAttribute('data-disabled-hint', saveDisHint);
        } else {
          whSaveBtn.removeAttribute?.('title');
          whSaveBtn.removeAttribute?.('data-disabled-hint');
        }
      }
    };
    localState.syncWebhookInteractiveButtons = syncWebhookInteractiveButtons;

    var markWebhookFormDirty = function () {
      localState.webhookDirty = true;
      if (whChat && whProv) {
        whChat.hidden = String(whProv.value || '') !== 'telegram';
      }
      syncWebhookInteractiveButtons();
    };

    if (whSw) {
      whSw.addEventListener('click', function () {
        var nextOn = whSw.getAttribute('aria-checked') !== 'true';
        whSw.classList.toggle('is-on', nextOn);
        whSw.setAttribute('aria-checked', nextOn ? 'true' : 'false');
        markWebhookFormDirty();
      });
    }
    if (whProv) whProv.addEventListener('change', markWebhookFormDirty);
    if (whUrl) whUrl.addEventListener('input', markWebhookFormDirty);
    if (whChat) whChat.addEventListener('input', markWebhookFormDirty);
    if (whDailyCap) whDailyCap.addEventListener('input', markWebhookFormDirty);
    if (whMonthlyCap) whMonthlyCap.addEventListener('input', markWebhookFormDirty);
    if (whWarnPct) whWarnPct.addEventListener('input', markWebhookFormDirty);
    var whCheckPairs = [
      [whChkOk, byId(root, 'ag-ns-lbl-wh-success')],
      [whChkFail, byId(root, 'ag-ns-lbl-wh-failed')],
      [whChkLow, byId(root, 'ag-ns-lbl-wh-low')],
      [whChkCostWarn, byId(root, 'ag-ns-lbl-wh-cost-warn')],
      [whChkCostExceeded, byId(root, 'ag-ns-lbl-wh-cost-exceeded')]
    ];
    for (var wci = 0; wci < whCheckPairs.length; wci++) {
      (function (pair) {
        if (!pair[0]) return;
        pair[0].addEventListener('change', function () {
          if (pair[1] && pair[1].classList) pair[1].classList.toggle('is-checked', Boolean(pair[0].checked));
          markWebhookFormDirty();
        });
      })(whCheckPairs[wci]);
    }
    if (whSaveBtn) {
      whSaveBtn.addEventListener('click', function () {
        if (whSaveBtn.disabled) return;
        localState.webhookSavePending = true;
        if (typeof cbs.onAction === 'function') cbs.onAction('saveWebhook', readWebhookFormPayload());
      });
    }
    if (whTestBtn) {
      whTestBtn.addEventListener('click', function () {
        if (typeof cbs.onAction === 'function') cbs.onAction('testWebhook', readWebhookFormPayload());
      });
    }
  }

  function renderHostAccountsPage(root, data, renderOpts) {
    var container = byId(root, 'ag-ac-root');
    if (!container || !data) return;
    var acScrollGuard = captureSettingsScrollGuard(root, container, [
      byId(root, 'ag-ac-rows'),
      byId(root, 'ag-ac-compare-list'),
      byId(root, 'ag-ns-autoswitch-candidates')
    ]);
    var localState = container._agAcLocalState || createAccountsUiLocalState();
    container._agAcLocalState = localState;
    localState.lastData = data;
    var opts = renderOpts || {};
    var doc = container.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return;

    var hideEmail = Boolean(data.hideEmail);
    var busy = Boolean(data.busy);
    var autoQuotaOn = data.autoQuotaRefreshEnabled !== false;
    var resolveAcOptSwitch = function (swKey, incomingVal) {
      var optMap = localState.switchOptimistic;
      if (!optMap || !optMap.has(swKey)) return incomingVal;
      var entry = optMap.get(swKey);
      if (entry && Date.now() < entry.untilMs) {
        if (incomingVal === entry.value) {
          optMap.delete(swKey);
          return incomingVal;
        }
        return entry.value;
      }
      optMap.delete(swKey);
      return incomingVal;
    };
    var perTurnOn = resolveAcOptSwitch('perTurnQuotaStatsEnabled', data.perTurnQuotaStatsEnabled !== false);
    var directQueryOn = resolveAcOptSwitch('directBackupAccountQuotaQueryEnabled', data.directBackupAccountQuotaQueryEnabled === true);
    if (!busy && localState.switchingEmail) {
      localState.switchingEmail = '';
    }

    var acPerTurnSw = byId(root, 'ag-ac-sw-perTurnQuotaStatsEnabled');
    var acPerTurnRow = byId(root, 'ag-ac-row-perTurnQuotaStatsEnabled');
    if (acPerTurnSw) {
      var effPerTurn = Boolean(autoQuotaOn && perTurnOn);
      acPerTurnSw.classList.toggle('is-on', effPerTurn);
      acPerTurnSw.setAttribute('aria-checked', effPerTurn ? 'true' : 'false');
      acPerTurnSw.disabled = !autoQuotaOn;
      acPerTurnSw.setAttribute('aria-disabled', !autoQuotaOn ? 'true' : 'false');
      if (!autoQuotaOn) {
        acPerTurnSw.setAttribute('data-disabled-hint', (data.labels && data.labels.needAutoQuotaEnabled) || '需开启自动查询额度');
      } else {
        acPerTurnSw.removeAttribute('data-disabled-hint');
      }
      if (acPerTurnRow) {
        acPerTurnRow.setAttribute('data-switch-disabled', !autoQuotaOn ? 'true' : 'false');
        acPerTurnRow.setAttribute('aria-disabled', !autoQuotaOn ? 'true' : 'false');
        acPerTurnRow.classList?.toggle?.('is-sub-disabled', !autoQuotaOn);
        if (acPerTurnRow.style) acPerTurnRow.style.opacity = '';
      }
    }
    var acDirectSw = byId(root, 'ag-ac-sw-directBackupAccountQuotaQueryEnabled');
    if (acDirectSw) {
      acDirectSw.classList.toggle('is-on', directQueryOn);
      acDirectSw.setAttribute('aria-checked', directQueryOn ? 'true' : 'false');
    }
    var acBackupNote = byId(root, 'ag-ns-autoswitch-backup-note');
    if (acBackupNote) {
      acBackupNote.hidden = directQueryOn;
    }

    var labels = Object.assign({
      activeUse: '当前使用',
      planUnknown: '套餐未知',
      unknown: '未知',
      filterAll: '全部',
      sortHighQuota: '高余量优先',
      sortHighQuotaOn: '已按最高剩余额度优先排序',
      sortHighQuotaOff: '已恢复默认排序',
      hideEmail: '隐藏邮箱',
      showEmail: '显示邮箱',
      emptyAccounts: '暂无已登记账号',
      noMatches: '无匹配账号',
      expand: '展开详情',
      collapse: '收起详情',
      switchBtn: '切换账号',
      refreshBtn: '刷新配额',
      removeBtn: '移除账号',
      verifyBtn: '手动核验',
      supportBtn: '联系支持',
      statusSuspended: '服务停用',
      statusReauth: '需要重新登录',
      quotaUnsynced: '未同步',
      quotaUnknown: '未知',
      quotaFailed: '刷新失败',
      updatedAt: '更新于',
      pageSummary: '显示第 {start} 到 {end} 条 · 共 {total} 条',
      emptyCompare: '暂无本机消耗对照记录',
      currentTag: '当前',
      pendingRestartTag: '待重启生效',
      importToolsBtn: '导入 Tools',
      poolGemini5h: 'Gemini 5H',
      poolGeminiWeekly: 'Gemini 7D',
      poolClaude5h: 'Claude / GPT 5H',
      poolClaudeWeekly: 'Claude / GPT 7D',
      poolArgonWeekly: 'Gemini 4 Argon 7D',
      poolCarbonWeekly: 'Gemini 4 Carbon 7D',
      quotaIncompleteLabel: '额度（来源不完整）',
      weeklyShort: '7D',
      confirmSwitchBody: '确认切换当前账号至 {email} 吗',
      confirmRemoveBody: '确认移除账号 {email} 吗，历史用量记录会保留',
      confirmRemoveActiveBody: '确认移除当前活跃账号 {email} 吗，不会自动退出客户端登录',
      confirmRemoveBtn: '确认移除',
      confirmSwitchBtn: '确认切换',
      cancelBtn: '取消',
      revealEmailHint: '点击复制完整邮箱',
      emailCopied: '已复制邮箱',
      noRefreshCredHint: '缺少可刷新凭据，请先重新授权或导入',
      alreadyActive: '该账号已是当前生效账号',
      busyBlocked: '已有账号操作进行中，请稍候',
      suspendedSwitchBlocked: '该账号已标为服务停用',
      needAutoQuotaEnabled: '需开启自动查询额度',
      autoOffClickRefresh: '自动查询已关闭，点击刷新'
    }, data.labels || {});

    var accounts = Array.isArray(data.accounts) ? data.accounts : [];
    var activeAcc = accounts.find(function (a) { return a && a.isActive; }) || data.activeAccount || null;

    var formatEmailText = function (acc, stableId) {
      if (!acc) return '--';
      if (hideEmail && !localState.revealedEmailIds.has(stableId)) {
        return acc.maskedEmail || acc.email || '--';
      }
      return acc.email || acc.maskedEmail || '--';
    };

    var planRedesign = typeof globalThis !== 'undefined' ? globalThis.AGPlanPageRedesign : null;
    var meterCore = typeof globalThis !== 'undefined' ? globalThis.__AGContextMeterCore : null;
    var sharedPlanStatus = data.planStatus || null;
    var sharedPlanUiPrefs = data.planUiPrefs
      || data.planStatus?.planUiPrefs
      || (typeof planRedesign?.getLatestPlanUiPrefs === 'function' ? planRedesign.getLatestPlanUiPrefs() : null)
      || null;
    var resolveSharedTierMeta = function (acc, isCurrentHero) {
      if (!acc) return null;
      var ps = isCurrentHero ? sharedPlanStatus : null;
      if (planRedesign && typeof planRedesign.resolveAccountVisualTierMeta === 'function') {
        var m = planRedesign.resolveAccountVisualTierMeta(acc, ps, meterCore);
        if (m && !m.unknown && m.badgeLabel) return m;
      }
      return null;
    };
    var applyAccountTierPill = function (node, baseClass, acc, fallbackMeta, isCurrentHero) {
      if (!node) return;
      var tierMeta = resolveSharedTierMeta(acc, isCurrentHero);
      if (tierMeta && planRedesign && typeof planRedesign.applyTierBadgeToElement === 'function') {
        node.className = baseClass + (tierMeta.visualTier === 'ultra5' || tierMeta.visualTier === 'ultra20' ? ' is-ultra' : (tierMeta.visualTier === 'pro' ? ' is-pro' : ''));
        planRedesign.applyTierBadgeToElement(node, tierMeta, sharedPlanUiPrefs);
        return;
      }
      if (planRedesign && typeof planRedesign.applyTierBadgeToElement === 'function') {
        planRedesign.applyTierBadgeToElement(node, { unknown: true }, sharedPlanUiPrefs);
      }
      node.textContent = isCurrentHero ? fallbackMeta.pillText : fallbackMeta.badgeText;
      node.title = fallbackMeta.pillText || fallbackMeta.badgeText || '';
      node.className = baseClass + (fallbackMeta.cls ? (' ' + fallbackMeta.cls) : '');
    };

    var heroAvRing = byId(root, 'ag-ac-hero-avatar-ring');
    var heroAv = byId(root, 'ag-ac-hero-avatar');
    var heroName = byId(root, 'ag-ac-hero-name');
    var heroEmail = byId(root, 'ag-ac-hero-email');
    var heroApiValEl = byId(root, 'ag-ac-hero-api-value');
    var heroPartialWarnEl = byId(root, 'ag-ac-hero-partial-history-warn');
    var heroActiveTag = byId(root, 'ag-ac-hero-active-tag');
    var heroStatusTag = byId(root, 'ag-ac-hero-status-tag');
    var heroPlan = byId(root, 'ag-ac-hero-plan-pill');
    var heroPlanMeta = resolvePlanBadgeMeta(activeAcc, labels);
    var heroTierMeta = resolveSharedTierMeta(activeAcc, true);
    var heroShowPaidRing = isPaidPlanForAvatarRing(activeAcc, heroPlanMeta, heroTierMeta);
    var heroEmailText = activeAcc ? (hideEmail ? (activeAcc.maskedEmail || activeAcc.email || '--') : (activeAcc.email || activeAcc.maskedEmail || '--')) : '--';
    var heroUsageObj = resolveUsageEntryForAccount(activeAcc, data.accountUsageByScope);
    var hero7dUsd = Number(heroUsageObj?.rolling7dApiCostUsd || 0);
    var heroTotUsd = Number(heroUsageObj?.totalApiCostUsd || 0);
    var heroPartialHistory = Boolean(heroUsageObj?.partialHistory);
    var heroColdArchiveErr = heroPartialHistory ? String(heroUsageObj?.coldArchiveError || '') : '';
    var heroPartialWarnText = (activeAcc && heroPartialHistory)
      ? nsT('accountsPage.partialHistoryWarning', { file: 'pricing_ledger_v1.cold-archive.sqlite' }, 'Archived history (pricing_ledger_v1.cold-archive.sqlite) could not be read; totals reflect hot-ledger data only')
      : '';
    var heroPartialWarnTip = (activeAcc && heroPartialHistory && heroColdArchiveErr)
      ? nsT('accountsPage.partialHistoryTooltip', { file: 'pricing_ledger_v1.cold-archive.sqlite', error: heroColdArchiveErr }, 'Archived history (pricing_ledger_v1.cold-archive.sqlite) could not be read and is omitted: ' + heroColdArchiveErr)
      : heroPartialWarnText;
    var heroApiText = activeAcc
      ? ((heroTotUsd > 0 || hero7dUsd > 0)
        ? (nsT('accountsPage.heroApiValue', { d7: formatExactApiUsd(hero7dUsd), total: formatExactApiUsd(heroTotUsd) }, '7D API Value ~' + formatExactApiUsd(hero7dUsd) + ' · Total ~' + formatExactApiUsd(heroTotUsd)))
        : (nsT('accountsPage.apiValueZero', null, 'API Value $0.00')))
      : '';
    var heroSig = JSON.stringify([
      activeAcc?.accountId || activeAcc?.email || '',
      activeAcc?.name || '',
      heroEmailText,
      heroApiText,
      heroPartialHistory,
      heroColdArchiveErr,
      heroPartialWarnText,
      activeAcc?.profilePictureUrl ? String(activeAcc.profilePictureUrl).slice(0, 64) : '',
      Boolean(activeAcc?.suspended),
      Boolean(activeAcc?.authInvalid),
      heroShowPaidRing,
      heroTierMeta ? heroTierMeta.visualTier : '',
      heroTierMeta ? heroTierMeta.badgeLabel : heroPlanMeta.pillText,
      sharedPlanUiPrefs?.platinumPreset || '',
      sharedPlanUiPrefs?.goldPreset || '',
      heroPlanMeta.cls,
      labels.activeUse,
      labels.statusSuspended,
      labels.statusReauth
    ]);
    if (heroSig !== localState.lastHeroSig) {
      localState.lastHeroSig = heroSig;
      if (heroAv) fillAvatarBox(doc, heroAv, activeAcc);
      if (heroAvRing) {
        heroAvRing.classList?.toggle?.('is-paid-ring', heroShowPaidRing);
        heroAvRing.setAttribute?.('data-paid-ring', heroShowPaidRing ? 'true' : 'false');
        syncActiveAvatarHatNode(doc, heroAvRing, Boolean(activeAcc), 'achero');
      }
      if (heroName) heroName.textContent = activeAcc ? (activeAcc.name || heroEmailText) : labels.emptyAccounts;
      if (heroEmail) heroEmail.textContent = heroEmailText;
      if (heroApiValEl) {
        heroApiValEl.hidden = !heroApiText;
        heroApiValEl.textContent = heroApiText;
        heroApiValEl.setAttribute?.('data-partial-history', heroPartialHistory ? 'true' : 'false');
      }
      if (heroPartialWarnEl) {
        heroPartialWarnEl.hidden = !heroPartialWarnText;
        heroPartialWarnEl.textContent = heroPartialWarnText;
        heroPartialWarnEl.title = heroPartialWarnTip;
        heroPartialWarnEl.setAttribute?.('data-partial-history', heroPartialHistory ? 'true' : 'false');
      }
      if (heroActiveTag) {
        heroActiveTag.hidden = !activeAcc;
        heroActiveTag.textContent = labels.activeUse;
      }
      if (heroStatusTag) {
        if (activeAcc && activeAcc.suspended) {
          heroStatusTag.hidden = false;
          heroStatusTag.textContent = labels.statusSuspended;
          heroStatusTag.className = 'ag-ac-mini-tag is-danger';
        } else if (activeAcc && activeAcc.authInvalid) {
          heroStatusTag.hidden = false;
          heroStatusTag.textContent = labels.statusReauth;
          heroStatusTag.className = 'ag-ac-mini-tag is-warn';
        } else {
          heroStatusTag.hidden = true;
        }
      }
      if (heroPlan) {
        applyAccountTierPill(heroPlan, 'ag-ac-plan-pill', activeAcc, heroPlanMeta, true);
      }
    }

    var totalBadge = byId(root, 'ag-ac-total-badge');
    if (totalBadge && totalBadge.textContent !== String(accounts.length)) {
      totalBadge.textContent = String(accounts.length);
    }

    var fbBox = byId(root, 'ag-ac-feedback');
    if (fbBox) {
      if (data.feedbackText) {
        fbBox.hidden = false;
        if (fbBox.textContent !== data.feedbackText) fbBox.textContent = data.feedbackText;
        var nextFbCls = 'ag-ns-note-box ' + (data.feedbackTone === 'error' ? 'is-error' : (data.feedbackTone === 'success' ? 'is-ok' : ''));
        if (fbBox.className !== nextFbCls) fbBox.className = nextFbCls;
      } else {
        fbBox.hidden = true;
      }
    }
    var pendingRestartBar = byId(root, 'ag-ac-pending-restart-bar');
    if (pendingRestartBar) {
      var showPendingBar = Boolean(data.pendingRestart);
      pendingRestartBar.hidden = !showPendingBar;
      var prTextEl = byId(root, 'ag-ac-pending-restart-text');
      if (prTextEl && data.pendingRestartText) {
        prTextEl.textContent = data.pendingRestartText;
      }
    }

    var btnRef = byId(root, 'ag-ac-btn-refresh');
    var btnAdd = byId(root, 'ag-ac-btn-add');
    var btnImp = byId(root, 'ag-ac-btn-import-current');
    var btnTools = byId(root, 'ag-ac-btn-import-tools');
    var btnToolsLbl = byId(root, 'ag-ac-btn-import-tools-lbl');
    var activeRefreshing = Boolean(activeAcc && localState.refreshingEmails.has(String(activeAcc.email || '').toLowerCase()));
    if (btnRef) {
      btnRef.disabled = busy || activeRefreshing;
      btnRef.classList.toggle('is-spinning', activeRefreshing);
    }
    if (btnAdd) btnAdd.disabled = busy;
    if (btnImp) btnImp.disabled = busy;
    if (btnTools) {
      btnTools.hidden = !data.toolsAvailable;
      btnTools.disabled = busy;
      if (btnToolsLbl && data.toolsCount > 0) {
        btnToolsLbl.textContent = labels.importToolsBtn + ' (' + data.toolsCount + ')';
      }
    }

    var hideEmailBtn = byId(root, 'ag-ac-btn-hide-email');
    if (hideEmailBtn) {
      hideEmailBtn.setAttribute('aria-pressed', hideEmail ? 'true' : 'false');
      hideEmailBtn.classList.toggle('is-toggle-on', hideEmail);
      hideEmailBtn.title = hideEmail ? labels.showEmail : labels.hideEmail;
      var eyeIcon = byId(root, 'ag-ac-eye-icon') || hideEmailBtn.querySelector('svg');
      var hideLbl = byId(root, 'ag-ac-btn-hide-email-lbl');
      if (eyeIcon) {
        var nextEyeState = hideEmail ? 'closed' : 'open';
        if (eyeIcon.getAttribute('data-eye-state') !== nextEyeState) {
          eyeIcon.setAttribute('data-eye-state', nextEyeState);
          eyeIcon.setAttribute('class', hideEmail ? 'ag-ac-eye-closed' : 'ag-ac-eye-open');
          eyeIcon.innerHTML = hideEmail
            ? '<path d="M2 2l12 12"/><path d="M6.4 6.4a2 2 0 0 0 3.2 3.2"/><path d="M4.2 4.9C2.6 6 1.5 8 1.5 8s2.4 4 6.5 4c1.3 0 2.5-.3 3.5-.9"/><path d="M11.8 11.1C13.4 10 14.5 8 14.5 8s-2.4-4-6.5-4c-.7 0-1.4.1-2 .3"/>'
            : '<path d="M1.5 8s2.4-4 6.5-4 6.5 4 6.5 4-2.4 4-6.5 4-6.5-4-6.5-4Z"/><circle cx="8" cy="8" r="1.9"/>';
        }
      }
      if (hideLbl) hideLbl.textContent = hideEmail ? labels.showEmail : labels.hideEmail;
    }

    var countsByPlan = new Map();
    for (var i = 0; i < accounts.length; i++) {
      var pk = resolvePlanFilterKey(accounts[i]);
      countsByPlan.set(pk, (countsByPlan.get(pk) || 0) + 1);
    }
    var filterOrder = ['all'];
    ['enterprise', 'team', 'payg', 'ultra', 'pro', 'plus', 'free', 'unknown'].forEach(function (k) {
      if (countsByPlan.has(k)) filterOrder.push(k);
    });
    countsByPlan.forEach(function (_cnt, k) {
      if (!filterOrder.includes(k)) filterOrder.push(k);
    });
    if (!filterOrder.includes(localState.planFilter)) localState.planFilter = 'all';

    var filtersStructSig = JSON.stringify([
      filterOrder.map(function (fk) { return fk + ':' + (fk === 'all' ? accounts.length : (countsByPlan.get(fk) || 0)); }),
      labels.filterAll,
      labels.planUnknown,
      labels.sortHighQuota
    ]);
    var filtersEl = byId(root, 'ag-ac-plan-filters');
    if (filtersEl) {
      var needRebuildFilters = filtersStructSig !== localState.lastFiltersStructSig || !filtersEl.children || filtersEl.children.length === 0;
      if (needRebuildFilters) {
        localState.lastFiltersStructSig = filtersStructSig;
        if (typeof filtersEl.replaceChildren === 'function') filtersEl.replaceChildren();
        else filtersEl.innerHTML = '';
        for (var f = 0; f < filterOrder.length; f++) {
          var fk = filterOrder[f];
          var cnt = fk === 'all' ? accounts.length : (countsByPlan.get(fk) || 0);
          var fBtn = doc.createElement('button');
          fBtn.type = 'button';
          fBtn.className = 'ag-ac-filter-btn' + (localState.planFilter === fk ? ' is-active' : '');
          fBtn.setAttribute('data-ac-plan-filter', fk);
          fBtn.setAttribute('role', 'tab');
          fBtn.setAttribute('aria-selected', localState.planFilter === fk ? 'true' : 'false');
          fBtn.textContent = resolvePlanDisplayName(fk, labels) + ' ' + cnt;
          filtersEl.appendChild(fBtn);
        }
        var sortPill = doc.createElement('button');
        sortPill.type = 'button';
        sortPill.id = 'ag-ac-sort-high-quota';
        sortPill.className = 'ag-ac-filter-btn' + (localState.sortByHighQuota ? ' is-active' : '');
        sortPill.setAttribute('data-ac-sort', 'high_quota');
        sortPill.setAttribute('aria-pressed', localState.sortByHighQuota ? 'true' : 'false');
        sortPill.textContent = labels.sortHighQuota;
        filtersEl.appendChild(sortPill);
      } else {
        var planBtns = filtersEl.querySelectorAll ? filtersEl.querySelectorAll('[data-ac-plan-filter]') : [];
        for (var pb = 0; pb < planBtns.length; pb++) {
          var isSelPlan = planBtns[pb].getAttribute('data-ac-plan-filter') === localState.planFilter;
          planBtns[pb].classList?.toggle?.('is-active', isSelPlan);
          planBtns[pb].setAttribute?.('aria-selected', isSelPlan ? 'true' : 'false');
        }
        var sortBtnLive = byId(root, 'ag-ac-sort-high-quota') || (filtersEl.querySelector ? filtersEl.querySelector('[data-ac-sort]') : null);
        if (sortBtnLive) {
          sortBtnLive.classList?.toggle?.('is-active', localState.sortByHighQuota);
          sortBtnLive.setAttribute?.('aria-pressed', localState.sortByHighQuota ? 'true' : 'false');
        }
      }
      localState.lastFiltersSig = filtersStructSig + '|' + localState.planFilter + '|' + (localState.sortByHighQuota ? '1' : '0');
    }

    var viewBtns = container.querySelectorAll ? container.querySelectorAll('[data-ac-view]') : [];
    for (var vb = 0; vb < viewBtns.length; vb++) {
      var isV = viewBtns[vb].getAttribute('data-ac-view') === localState.viewMode;
      viewBtns[vb].classList?.toggle?.('is-active', isV);
      viewBtns[vb].setAttribute?.('aria-checked', isV ? 'true' : 'false');
    }
    var viewToggleSync = byId(root, 'ag-ac-view-toggle');
    if (viewToggleSync) ensureLiquidGlassSegControl(viewToggleSync)?.sync?.({ animate: true });

    var kw = localState.searchQuery.toLowerCase();
    var filtered = accounts.filter(function (acc) {
      if (!acc) return false;
      if (localState.planFilter !== 'all' && resolvePlanFilterKey(acc) !== localState.planFilter) return false;
      if (!kw) return true;
      var hay = [acc.name, acc.email, acc.maskedEmail, acc.note, acc.planLabel, acc.tierName, acc.tierCode].filter(Boolean).join(' ').toLowerCase();
      return hay.indexOf(kw) >= 0;
    });

    if (localState.sortByHighQuota) {
      filtered = filtered.slice().sort(function (a, b) {
        return computePrimaryQuotaScore(b) - computePrimaryQuotaScore(a);
      });
    }

    var totalPages = Math.max(1, Math.ceil(filtered.length / localState.pageSize));
    if (localState.page > totalPages) localState.page = totalPages;
    if (localState.page < 1) localState.page = 1;
    var startIdx = (localState.page - 1) * localState.pageSize;
    var pageItems = filtered.slice(startIdx, startIdx + localState.pageSize);

    if (opts.forceRows && localState.refreshMotions.size > 0) {
      localState.refreshMotions.forEach(function (m) {
        cancelMotionTimers(m);
      });
      localState.refreshMotions.clear();
    }
    var hasActiveMotion = localState.refreshMotions.size > 0;
    var isPointerLocked = Date.now() < localState.pointerLockUntil && !opts.forceRows && !opts.forceRowEmail;
    if (isPointerLocked) {
      localState.deferredData = data;
    }

    var tokenCalIndex = buildAccountsTokenCalibrationIndex(accounts, data);
    var listHeader = byId(root, 'ag-ac-list-header');
    if (listHeader) listHeader.style.display = localState.viewMode === 'cards' ? 'none' : '';

    var rowsSig = JSON.stringify({
      viewMode: localState.viewMode,
      hideEmail: hideEmail,
      busy: busy,
      page: localState.page,
      planFilter: localState.planFilter,
      searchQuery: localState.searchQuery,
      sortByHighQuota: localState.sortByHighQuota,
      switchingEmail: localState.switchingEmail,
      lockZeroForEmail: opts.lockZeroForEmail || '',
      pendingConfirm: localState.pendingConfirm ? [localState.pendingConfirm.type, localState.pendingConfirm.stableId] : null,
      expanded: Array.from(localState.expandedIds).sort(),
      revealed: Array.from(localState.revealedEmailIds).sort(),
      refreshing: Array.from(localState.refreshingEmails).sort(),
      inlineHints: localState.inlineRowHints ? Array.from(localState.inlineRowHints.entries()).sort() : [],
      lang: labels.colActions + '|' + labels.activeUse,
      items: pageItems.map(function (acc) {
        var bars = buildAccountQuotaBarsSpec(acc, labels, { directQueryEnabled: directQueryOn, nowMs: data.nowMs, calIndex: tokenCalIndex, lang: data.lang || 'zh-CN' });
        var uItem = resolveUsageEntryForAccount(acc, tokenCalIndex?.usageByScope || data.accountUsageByScope);
        var vmMeta = resolveAccountVerifiedModelsMeta(acc, labels, data.lang || 'zh-CN', data.nowMs);
        return [
          acc.accountId || acc.accountScopeKey || acc.email,
          acc.email,
          acc.name,
          acc.isActive,
          Boolean(acc.pendingRestartTarget),
          Boolean(acc.pendingManualRestart),
          acc.hasRefreshToken,
          Boolean(acc.hasAccessToken),
          acc.authInvalid,
          acc.suspended,
          acc.suspendedReason || '',
          acc.tierCode || acc.tierName || acc.planLabel || '',
          acc.profilePictureUrl ? String(acc.profilePictureUrl).slice(0, 48) : '',
          acc.lastUsedAtMs || 0,
          acc.lastQuotaUpdatedAtMs || 0,
          acc.lastQuotaError || '',
          (vmMeta.verified ? 'v:' : 'u:') + vmMeta.families.join(','),
          uItem ? (uItem.rolling7dApiCostUsd + ':' + uItem.totalApiCostUsd + ':' + (uItem.partialHistory ? '1' : '0') + ':' + (uItem.coldArchiveError || '')) : '',
          bars.map(function (b) { return b.barKey + ':' + (b.assumedReset ? 'reset' : (b.hasVal ? b.pct : 'u')) + ':' + b.countdownText + ':' + (b.tokenEst ? (b.tokenEst.text + '|' + b.tokenEst.tag) : '') + ':' + (b.pacingWarnText || ''); }).join('|')
        ];
      })
    });

    var skipRowsRebuild = (hasActiveMotion && !opts.forceRows && !opts.forceRowEmail)
      || isPointerLocked
      || (!opts.forceRows && !opts.forceRowEmail && rowsSig === localState.lastRowsSig);

    localState.itemMap.clear();
    for (var mi = 0; mi < pageItems.length; mi++) {
      var mAcc = pageItems[mi];
      var mId = String(mAcc.accountId || mAcc.accountScopeKey || mAcc.email || '');
      localState.itemMap.set(mId, mAcc);
    }

    var rowsBox = byId(root, 'ag-ac-rows');
    if (rowsBox && skipRowsRebuild && localState.lastDirectQueryOn !== directQueryOn) {
      localState.lastDirectQueryOn = directQueryOn;
      var existingItems = rowsBox.querySelectorAll ? rowsBox.querySelectorAll('.ag-ac-item[data-account-id]') : [];
      for (var ei = 0; ei < existingItems.length; ei++) {
        var eNode = existingItems[ei];
        var eId = eNode.getAttribute('data-account-id');
        var eAcc = eId ? localState.itemMap.get(eId) : null;
        if (!eAcc) continue;
        var eLast = eNode.querySelector('.ag-ac-last-cell');
        if (eLast) {
          var nextLastTxt = formatAccountLastUsed(eAcc, labels, data.lang || 'zh-CN', data.nowMs, { directQueryEnabled: directQueryOn });
          if (eLast.textContent !== nextLastTxt) eLast.textContent = nextLastTxt;
        }
        var eRfBtn = eNode.querySelector('[data-ac-op="refresh"]');
        if (eRfBtn) {
          var eBlocked = Boolean(!eAcc.isActive && !directQueryOn);
          var eCanRefresh = !eBlocked && Boolean(eAcc.isActive || eAcc.hasRefreshToken || eAcc.hasAccessToken);
          eRfBtn.setAttribute('data-can-refresh', eCanRefresh ? 'true' : 'false');
          var eTitle = eBlocked
            ? (labels.backupRefreshNeedDirect || '需要开启「允许插件直接请求 Google 接口（有封号风险）」，或者切换到该账号')
            : (eCanRefresh ? labels.refreshBtn : (labels.noRefreshCredHint || '缺少 refresh_token 凭据，请重新导入凭据或重新授权'));
          eRfBtn.title = eTitle;
          eRfBtn.setAttribute('aria-label', eTitle);
        }
      }
    }
    if (rowsBox && !skipRowsRebuild) {
      var acSearchBox = byId(root, 'ag-ac-search');
      var acRootNode = acSearchBox && typeof acSearchBox.getRootNode === 'function' ? acSearchBox.getRootNode() : null;
      var acActiveBefore = (root && root.activeElement) || (acRootNode && acRootNode.activeElement) || (doc && doc.activeElement) || null;
      var acWasSearchFocused = Boolean(acSearchBox && acActiveBefore === acSearchBox);
      var acSelStart = acWasSearchFocused && typeof acSearchBox.selectionStart === 'number' ? acSearchBox.selectionStart : null;
      var acSelEnd = acWasSearchFocused && typeof acSearchBox.selectionEnd === 'number' ? acSearchBox.selectionEnd : null;
      localState.lastDirectQueryOn = directQueryOn;
      localState.lastRowsSig = rowsSig;
      rowsBox.className = 'ag-ac-rows' + (localState.viewMode === 'cards' ? ' is-cards' : '');
      var builtRowNodes = [];

      if (pageItems.length === 0) {
        var emp = doc.createElement('div');
        emp.className = 'ag-ns-row-desc';
        emp.style.padding = '20px 16px';
        emp.style.textAlign = 'center';
        emp.textContent = accounts.length === 0 ? labels.emptyAccounts : labels.noMatches;
        builtRowNodes.push(emp);
      } else {
        for (var r = 0; r < pageItems.length; r++) {
          (function (acc) {
            var stableId = String(acc.accountId || acc.accountScopeKey || acc.email || '');
            var normEmail = String(acc.email || '').trim().toLowerCase();
            var isRowRefreshing = localState.refreshingEmails.has(normEmail);
            var isRowSwitching = Boolean(localState.switchingEmail && localState.switchingEmail === normEmail);
            var lockZero = opts.lockZeroForEmail && String(opts.lockZeroForEmail).toLowerCase() === normEmail;

            var isRowPendingRestart = Boolean(acc.pendingRestartTarget);
            var isRowActive = Boolean(acc.isActive && !isRowPendingRestart);
            var item = doc.createElement('div');
            item.className = 'ag-ac-item' + (isRowActive ? ' is-active' : '') + (isRowPendingRestart ? ' is-pending-restart' : '') + (isRowSwitching ? ' is-switching' : '');
            item.setAttribute('data-account-id', stableId);
            item.setAttribute('data-account-email', normEmail);

            var summary = doc.createElement('div');
            summary.className = 'ag-ac-item-summary';

            var idCell = doc.createElement('div');
            idCell.className = 'ag-ac-id-cell';

            var planMeta = resolvePlanBadgeMeta(acc, labels);
            var rowTierMeta = resolveSharedTierMeta(acc, Boolean(acc.isActive));
            var rowShowPaidRing = isPaidPlanForAvatarRing(acc, planMeta, rowTierMeta);
            var rowAvRing = doc.createElement('span');
            rowAvRing.className = 'ag-ac-avatar-ring is-xs' + (rowShowPaidRing ? ' is-paid-ring' : '');
            rowAvRing.setAttribute('data-paid-ring', rowShowPaidRing ? 'true' : 'false');
            var rowAvGap = doc.createElement('span');
            rowAvGap.className = 'ag-ac-avatar-ring-gap';
            var rowAv = doc.createElement('div');
            rowAv.className = 'ag-ac-avatar is-xs';
            fillAvatarBox(doc, rowAv, acc);
            rowAvGap.appendChild(rowAv);
            rowAvRing.appendChild(rowAvGap);
            if (isRowActive) {
              syncActiveAvatarHatNode(doc, rowAvRing, true, 'acrow');
            }
            idCell.appendChild(rowAvRing);

            var idInfo = doc.createElement('div');
            idInfo.className = 'ag-ac-id-info';

            var emailBtn = doc.createElement('button');
            emailBtn.type = 'button';
            emailBtn.className = 'ag-ac-id-email-btn';
            emailBtn.setAttribute('data-ac-email-btn', stableId);
            emailBtn.title = labels.revealEmailHint;
            var emailTextSpan = doc.createElement('span');
            emailTextSpan.className = 'ag-ac-id-email-text';
            emailTextSpan.textContent = formatEmailText(acc, stableId);
            emailBtn.appendChild(emailTextSpan);
            idInfo.appendChild(emailBtn);

            var tagRow = doc.createElement('div');
            tagRow.className = 'ag-ac-tag-row';

            if (isRowActive) {
              var actTag = doc.createElement('span');
              actTag.className = 'ag-ac-mini-tag is-active';
              actTag.textContent = labels.currentTag;
              tagRow.appendChild(actTag);
            } else if (isRowPendingRestart) {
              var pendTag = doc.createElement('span');
              pendTag.className = 'ag-ac-mini-tag is-warn';
              pendTag.setAttribute('data-ac-pending-restart', 'true');
              pendTag.textContent = labels.pendingRestartTag;
              tagRow.appendChild(pendTag);
            }

            var pTag = doc.createElement('span');
            applyAccountTierPill(pTag, 'ag-ac-mini-tag', acc, planMeta, Boolean(acc.isActive));
            if (acc.tierSource) {
              pTag.setAttribute('data-tier-source', String(acc.tierSource));
              if (acc.tierLockedByOfficial) pTag.setAttribute('data-tier-locked', 'true');
              var curLangTier = data.lang || 'zh-CN';
              var srcHint = acc.tierLockedByOfficial
                ? (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function' ? globalThis.__AG_TR__(curLangTier, '官方接口锁定档位', '官方介面鎖定檔位', 'Official API (Locked)') : 'Official API (Locked)')
                : (acc.tierSource === 'official_ultra_manual_multiplier'
                  ? (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function' ? globalThis.__AG_TR__(curLangTier, '官方 Ultra · 手动 5x/20x 参考', '官方 Ultra · 手動 5x/20x 參考', 'Official Ultra · Manual 5x/20x ref') : 'Official Ultra · Manual 5x/20x ref')
                  : (acc.tierSource === 'manual_override'
                    ? (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function' ? globalThis.__AG_TR__(curLangTier, '手动参考档位', '手動參考檔位', 'Manual reference tier') : 'Manual reference tier')
                    : ''));
              if (srcHint) {
                pTag.title = (pTag.title ? (pTag.title + ' · ') : '') + srcHint;
              }
            }
            tagRow.appendChild(pTag);

            if (acc.suspended) {
              var susTag = doc.createElement('span');
              susTag.className = 'ag-ac-mini-tag is-danger';
              susTag.textContent = labels.statusSuspended;
              tagRow.appendChild(susTag);
            } else if (acc.authInvalid) {
              var reTag = doc.createElement('span');
              reTag.className = 'ag-ac-mini-tag is-warn';
              reTag.textContent = labels.statusReauth;
              tagRow.appendChild(reTag);
            }

            var verifiedMeta = resolveAccountVerifiedModelsMeta(acc, labels, data.lang || 'zh-CN', data.nowMs);
            var caps = (verifiedMeta.families.length ? verifiedMeta.families : (Array.isArray(acc.capabilities) ? acc.capabilities : []))
              .map(function (v) { return String(v == null ? '' : v).trim(); })
              .filter(function (v) { return v && !/\bargon\b/i.test(v); })
              .filter(function (v) { return !isExcludedUiAccountModel(v, ''); });
            if (caps.length > 0) {
              var visibleCaps = caps.slice(0, 6);
              for (var capIdx = 0; capIdx < visibleCaps.length; capIdx++) {
                var capName = visibleCaps[capIdx];
                if (!capName) continue;
                var capLow = capName.toLowerCase();
                var capTag = doc.createElement('span');
                var capCls = capLow.includes('argon')
                  ? ' is-cap-argon'
                  : (capLow.includes('helium')
                    ? ' is-cap-helium'
                    : (capLow.includes('claude') ? ' is-cap-claude' : (capLow.includes('gpt') ? ' is-cap-gpt' : '')));
                capTag.className = 'ag-ac-mini-tag' + capCls + (verifiedMeta.verified ? ' is-model-verified' : ' is-model-unverified');
                capTag.setAttribute('data-ac-model-badge', verifiedMeta.verified ? 'verified' : 'fallback');
                capTag.textContent = capName;
                if (verifiedMeta.tooltip) capTag.title = verifiedMeta.tooltip;
                tagRow.appendChild(capTag);
              }
              if (caps.length > 6) {
                var moreCapTag = doc.createElement('span');
                moreCapTag.className = 'ag-ac-mini-tag is-model-verified';
                moreCapTag.setAttribute('data-ac-model-badge', 'more');
                moreCapTag.textContent = '+' + String(caps.length - 6);
                if (verifiedMeta.tooltip) moreCapTag.title = verifiedMeta.tooltip;
                tagRow.appendChild(moreCapTag);
              }
            } else {
              var unvTag = doc.createElement('span');
              unvTag.className = 'ag-ac-mini-tag is-model-unverified';
              unvTag.setAttribute('data-ac-model-badge', 'unverified');
              unvTag.textContent = verifiedMeta.unverifiedLabel;
              if (verifiedMeta.tooltip) unvTag.title = verifiedMeta.tooltip;
              tagRow.appendChild(unvTag);
            }

            idInfo.appendChild(tagRow);

            var accUsageObj = resolveUsageEntryForAccount(acc, tokenCalIndex?.usageByScope || data.accountUsageByScope);
            var acc7dUsd = Number(accUsageObj?.rolling7dApiCostUsd || 0);
            var accTotUsd = Number(accUsageObj?.totalApiCostUsd || 0);
            var accCycleUsd = Number(accUsageObj?.currentCycleApiCostUsd ?? acc7dUsd);
            var accCacheSaveUsd = Number(accUsageObj?.cacheSavingsUsd || 0);
            var apiLine = doc.createElement('div');
            var hasApiVal = accTotUsd > 0 || acc7dUsd > 0;
            apiLine.className = 'ag-ac-api-value-line' + (hasApiVal ? '' : ' is-zero');
            apiLine.setAttribute('data-ac-api-value', hasApiVal ? 'priced' : 'zero');
            if (hasApiVal) {
              apiLine.setAttribute('data-api-cycle-usd', String(Number(accCycleUsd.toFixed(2))));
              if (accCacheSaveUsd > 0) apiLine.setAttribute('data-api-cache-savings-usd', String(Number(accCacheSaveUsd.toFixed(2))));
              var curLangApi = data.lang || 'zh-CN';
              var tipParts = [
                (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function'
                  ? globalThis.__AG_TR__(curLangApi, '本周期等价 API 价值 ≈' + formatExactApiUsd(accCycleUsd), '本週期等價 API 價值 ≈' + formatExactApiUsd(accCycleUsd), 'Current cycle API value ≈' + formatExactApiUsd(accCycleUsd))
                  : ('Current cycle API value ≈' + formatExactApiUsd(accCycleUsd))),
                (typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function'
                  ? globalThis.__AG_TR__(curLangApi, '累计等价 API 价值 ≈' + formatExactApiUsd(accTotUsd), '累計等價 API 價值 ≈' + formatExactApiUsd(accTotUsd), 'Lifetime API value ≈' + formatExactApiUsd(accTotUsd))
                  : ('Lifetime API value ≈' + formatExactApiUsd(accTotUsd)))
              ];
              if (accCacheSaveUsd > 0.01) {
                tipParts.push(
                  typeof globalThis !== 'undefined' && typeof globalThis.__AG_TR__ === 'function'
                    ? globalThis.__AG_TR__(curLangApi, '缓存命中省下 ≈' + formatExactApiUsd(accCacheSaveUsd), '快取命中省下 ≈' + formatExactApiUsd(accCacheSaveUsd), 'Cache savings ≈' + formatExactApiUsd(accCacheSaveUsd))
                    : ('Cache savings ≈' + formatExactApiUsd(accCacheSaveUsd))
                );
              }
              apiLine.title = tipParts.join(' · ');
            }
            apiLine.textContent = hasApiVal
              ? nsT('accountsPage.rowApiValue', { d7: formatExactApiUsd(acc7dUsd), total: formatExactApiUsd(accTotUsd) }, 'API Value 7D ~' + formatExactApiUsd(acc7dUsd) + ' · Total ~' + formatExactApiUsd(accTotUsd))
              : nsT('accountsPage.apiValueZero', null, 'API Value $0.00');
            if (accUsageObj?.partialHistory) {
              var accColdErr = String(accUsageObj.coldArchiveError || '');
              var partialBadge = doc.createElement('span');
              partialBadge.className = 'ag-ac-partial-history-badge';
              partialBadge.setAttribute('data-partial-history', 'true');
              partialBadge.textContent = nsT('accountsPage.partialHistoryBadge', null, 'Partial history');
              partialBadge.title = accColdErr
                ? nsT('accountsPage.partialHistoryTooltip', { file: 'pricing_ledger_v1.cold-archive.sqlite', error: accColdErr }, 'Archived history (pricing_ledger_v1.cold-archive.sqlite) could not be read and is omitted: ' + accColdErr)
                : nsT('accountsPage.partialHistoryWarning', { file: 'pricing_ledger_v1.cold-archive.sqlite' }, 'Archived history (pricing_ledger_v1.cold-archive.sqlite) could not be read; totals reflect hot-ledger data only');
              apiLine.setAttribute('data-partial-history', 'true');
              apiLine.appendChild(partialBadge);
            }
            idInfo.appendChild(apiLine);

            idCell.appendChild(idInfo);

            var poolsCell = doc.createElement('div');
            poolsCell.className = 'ag-ac-pools-cell';
            var bars = buildAccountQuotaBarsSpec(acc, labels, { directQueryEnabled: directQueryOn, nowMs: data.nowMs, calIndex: tokenCalIndex, lang: data.lang || 'zh-CN' });
            var hasAnyPoolReset = Array.isArray(bars) && bars.some(function (b) { return Boolean(b && b.countdownText); });
            if (hasAnyPoolReset) poolsCell.setAttribute('data-has-reset', 'true');

            if (acc.suspended) {
              var susBanner = doc.createElement('div');
              susBanner.className = 'ag-ac-pool-empty-banner is-danger';
              var susMsg = doc.createElement('span');
              susMsg.textContent = acc.suspendedReason ? (labels.statusSuspended + ' · ' + acc.suspendedReason) : labels.statusSuspended;
              susBanner.appendChild(susMsg);
              poolsCell.appendChild(susBanner);
            } else if (bars.length === 0) {
              var emptyBanner = doc.createElement('div');
              emptyBanner.className = 'ag-ac-pool-empty-banner' + (acc.authInvalid ? ' is-danger' : '');
              emptyBanner.textContent = acc.authInvalid
                ? (labels.statusReauth + (acc.authError ? (' · ' + acc.authError) : ''))
                : (acc.lastQuotaError ? (labels.quotaFailed + ' · ' + acc.lastQuotaError) : labels.quotaUnsynced);
              poolsCell.appendChild(emptyBanner);
            } else {
              for (var bIdx = 0; bIdx < bars.length; bIdx++) {
                var bSpec = bars[bIdx];
                var capEl = doc.createElement('div');
                capEl.className = 'ag-ac-pool-capsule'
                  + (bSpec.fullRow ? ' is-full-row' : '')
                  + (bSpec.isArgon ? ' is-argon' : '')
                  + (bSpec.isIncomplete ? ' is-incomplete' : '')
                  + (bSpec.assumedReset ? ' is-assumed-reset' : '')
                  + (!lockZero && !bSpec.isIncomplete && !bSpec.assumedReset && bSpec.hasVal && bSpec.pct === 0 ? ' is-exhausted' : '');
                capEl.setAttribute('data-bar-key', bSpec.barKey);
                capEl.setAttribute('data-bar-pct', bSpec.hasVal ? String(bSpec.pct) : '');
                capEl.setAttribute('data-bar-tone', bSpec.tone);
                if (bSpec.isIncomplete) capEl.setAttribute('data-incomplete', 'true');
                if (bSpec.assumedReset) capEl.setAttribute('data-assumed-reset', 'true');
                capEl.title = bSpec.label
                  + ' · ' + (bSpec.assumedReset ? (bSpec.displayText || labels.backupAssumedReset || '≈ 已重置') : (bSpec.hasVal ? (bSpec.pct + '%') : (bSpec.isEnterpriseShared && bSpec.displayText ? bSpec.displayText : labels.quotaUnknown)))
                  + (bSpec.countdownText ? (' · ' + bSpec.countdownText) : '')
                  + (!lockZero && bSpec.pacingWarnText ? (' · ' + bSpec.pacingWarnText) : '')
                  + (bSpec.tokenEst && bSpec.tokenEst.tooltip ? ('\n' + bSpec.tokenEst.tooltip) : '');

                var topRow = doc.createElement('div');
                topRow.className = 'ag-ac-pool-top';

                var pLeft = doc.createElement('span');
                pLeft.className = 'ag-ac-pool-left';
                var dot = doc.createElement('span');
                dot.className = 'ag-ac-pool-dot' + (bSpec.dotKind === 'muted' ? ' is-muted' : (bSpec.dotKind === '3p' ? ' is-3p' : (bSpec.dotKind === 'argon' ? ' is-argon' : '')));
                pLeft.appendChild(dot);
                var pName = doc.createElement('span');
                pName.className = 'ag-ac-pool-name';
                pName.textContent = bSpec.label;
                pLeft.appendChild(pName);
                topRow.appendChild(pLeft);

                var pReset = doc.createElement('span');
                pReset.className = 'ag-ac-pool-reset' + (bSpec.isSoon ? ' is-soon' : '');
                if (bSpec.countdownText) {
                  pReset.appendChild(createIconSvg(doc, 'clock'));
                  var cdTxt = doc.createElement('span');
                  cdTxt.textContent = bSpec.countdownText;
                  pReset.appendChild(cdTxt);
                } else {
                  pReset.hidden = true;
                }
                topRow.appendChild(pReset);

                var isEntDisplay = Boolean(bSpec.isEnterpriseShared && !bSpec.hasVal);
                var initPct = lockZero ? 0 : (bSpec.hasVal ? bSpec.pct : (isEntDisplay ? 100 : 0));
                var pPct = doc.createElement('span');
                pPct.className = 'ag-ac-pool-pct';
                pPct.setAttribute('data-tone', (bSpec.hasVal || isEntDisplay) ? bSpec.tone : 'muted');
                pPct.textContent = bSpec.assumedReset
                  ? (bSpec.displayText || labels.backupAssumedReset || '≈ 已重置')
                  : (bSpec.hasVal ? (initPct + '%') : (isEntDisplay ? (bSpec.displayText || 'Shared') : labels.quotaUnknown));
                topRow.appendChild(pPct);
                capEl.appendChild(topRow);

                var track = doc.createElement('div');
                track.className = 'ag-ac-pool-track';
                var fill = doc.createElement('div');
                fill.className = 'ag-ac-pool-fill';
                fill.setAttribute('data-tone', (bSpec.hasVal || isEntDisplay) ? bSpec.tone : 'muted');
                fill.style.width = (bSpec.hasVal || isEntDisplay) ? (initPct + '%') : '0%';
                track.appendChild(fill);
                capEl.appendChild(track);

                var showPacingWarn = Boolean(!lockZero && bSpec.pacingWarnText);
                if (bSpec.tokenEst || showPacingWarn) {
                  var estRow = doc.createElement('div');
                  estRow.className = 'ag-ac-pool-est'
                    + (bSpec.tokenEst && bSpec.tokenEst.isMuted ? ' is-muted' : '')
                    + (bSpec.tokenEst && bSpec.tokenEst.isTierRef ? ' is-tier-ref' : '');
                  if (bSpec.tokenEst) {
                    estRow.setAttribute('data-ac-token-est', bSpec.tokenEst.source || 'unknown');
                    if (bSpec.tokenEst.estRemainingTokens != null) {
                      estRow.setAttribute('data-est-remaining-tokens', String(bSpec.tokenEst.estRemainingTokens));
                    }
                    if (bSpec.tokenEst.estTotalTokens != null) {
                      estRow.setAttribute('data-est-total-tokens', String(bSpec.tokenEst.estTotalTokens));
                    }
                    if (bSpec.tokenEst.tooltip) estRow.title = bSpec.tokenEst.tooltip;
                    var estValSpan = doc.createElement('span');
                    estValSpan.className = 'ag-ac-pool-est-val';
                    estValSpan.textContent = bSpec.tokenEst.text;
                    estRow.appendChild(estValSpan);
                    if (bSpec.tokenEst.tag && !showPacingWarn) {
                      var estTagSpan = doc.createElement('span');
                      estTagSpan.className = 'ag-ac-pool-est-tag';
                      estTagSpan.textContent = bSpec.tokenEst.tag;
                      estRow.appendChild(estTagSpan);
                    }
                  }
                  if (showPacingWarn) {
                    var pacingWarnSpan = doc.createElement('span');
                    pacingWarnSpan.className = 'ag-ac-pool-pacing-warn';
                    pacingWarnSpan.setAttribute('data-ac-pacing-warn', 'true');
                    pacingWarnSpan.textContent = bSpec.pacingWarnText;
                    estRow.appendChild(pacingWarnSpan);
                  }
                  capEl.appendChild(estRow);
                }

                poolsCell.appendChild(capEl);
              }
              if (acc.authInvalid) {
                var reauthBanner = doc.createElement('div');
                reauthBanner.className = 'ag-ac-pool-empty-banner is-danger';
                reauthBanner.setAttribute('data-ac-reauth-banner', 'true');
                reauthBanner.textContent = labels.statusReauth + (acc.authError ? (' · ' + acc.authError) : '');
                poolsCell.appendChild(reauthBanner);
              } else if (acc.lastQuotaError) {
                var staleErrBanner = doc.createElement('div');
                staleErrBanner.className = 'ag-ac-pool-empty-banner is-danger';
                staleErrBanner.setAttribute('data-ac-stale-error', 'true');
                var staleUpdStr = acc.lastQuotaUpdatedAtMs ? new Date(acc.lastQuotaUpdatedAtMs).toLocaleTimeString() : '';
                staleErrBanner.textContent = labels.quotaFailed + ' · ' + acc.lastQuotaError + (staleUpdStr ? (' · ' + labels.updatedAt + ' ' + staleUpdStr) : '');
                poolsCell.appendChild(staleErrBanner);
              } else {
                var rowHint = localState.inlineRowHints ? localState.inlineRowHints.get(normEmail) : null;
                if (rowHint && rowHint.text) {
                  var rowHintBanner = doc.createElement('div');
                  rowHintBanner.className = 'ag-ac-pool-empty-banner' + (rowHint.tone === 'error' ? ' is-danger' : '');
                  rowHintBanner.setAttribute('data-ac-cred-hint', 'true');
                  rowHintBanner.textContent = rowHint.text;
                  poolsCell.appendChild(rowHintBanner);
                } else if (!acc.isActive && directQueryOn && !acc.hasRefreshToken && !acc.hasAccessToken) {
                  var missingCredBanner = doc.createElement('div');
                  missingCredBanner.className = 'ag-ac-pool-empty-banner';
                  missingCredBanner.setAttribute('data-ac-cred-hint', 'true');
                  missingCredBanner.textContent = labels.noRefreshCredHint || '缺少 refresh_token 凭据，请重新导入凭据或重新授权';
                  poolsCell.appendChild(missingCredBanner);
                }
              }
            }

            var rightCell = doc.createElement('div');
            rightCell.className = 'ag-ac-right-cell';

            var lastCell = doc.createElement('div');
            lastCell.className = 'ag-ac-last-cell';
            lastCell.textContent = formatAccountLastUsed(acc, labels, data.lang || 'zh-CN', data.nowMs, { directQueryEnabled: directQueryOn });
            rightCell.appendChild(lastCell);

            var opsCell = doc.createElement('div');
            opsCell.className = 'ag-ac-ops-cell';

            if (acc.suspended) {
              var supBtn = doc.createElement('button');
              supBtn.type = 'button';
              supBtn.className = 'ag-ac-icon-btn';
              supBtn.setAttribute('data-ac-op', 'support');
              supBtn.title = labels.supportBtn;
              supBtn.setAttribute('aria-label', labels.supportBtn);
              supBtn.appendChild(createIconSvg(doc, 'support'));
              opsCell.appendChild(supBtn);

              var verBtn = doc.createElement('button');
              verBtn.type = 'button';
              verBtn.className = 'ag-ac-icon-btn' + (isRowRefreshing ? ' is-spinning' : '');
              verBtn.setAttribute('data-ac-op', 'verify');
              verBtn.title = labels.verifyBtn;
              verBtn.setAttribute('aria-label', labels.verifyBtn);
              verBtn.appendChild(createIconSvg(doc, 'refresh'));
              opsCell.appendChild(verBtn);
            } else {
              var backupRefreshBlocked = Boolean(!acc.isActive && !directQueryOn);
              var canRefresh = !backupRefreshBlocked && Boolean(acc.isActive || acc.hasRefreshToken || acc.hasAccessToken);
              var rfBtn = doc.createElement('button');
              rfBtn.type = 'button';
              rfBtn.className = 'ag-ac-icon-btn' + (isRowRefreshing ? ' is-spinning' : '');
              rfBtn.setAttribute('data-ac-op', 'refresh');
              rfBtn.setAttribute('data-can-refresh', canRefresh ? 'true' : 'false');
              rfBtn.title = backupRefreshBlocked
                ? (labels.backupRefreshNeedDirect || '需要开启「允许插件直接请求 Google 接口（有封号风险）」，或者切换到该账号')
                : (canRefresh ? labels.refreshBtn : (labels.noRefreshCredHint || '缺少 refresh_token 凭据，请重新导入凭据或重新授权'));
              rfBtn.setAttribute('aria-label', rfBtn.title);
              if (isRowRefreshing) {
                rfBtn.disabled = true;
                rfBtn.setAttribute('aria-busy', 'true');
              }
              rfBtn.appendChild(createIconSvg(doc, 'refresh'));
              opsCell.appendChild(rfBtn);

              var swBtn = doc.createElement('button');
              swBtn.type = 'button';
              swBtn.className = 'ag-ac-icon-btn' + (acc.isActive ? ' is-active-mark' : '') + (isRowSwitching ? ' is-spinning' : '');
              swBtn.setAttribute('data-ac-op', 'switch');
              var canSwitch = !acc.isActive && Boolean(acc.hasRefreshToken) && !Boolean(acc.authInvalid);
              swBtn.setAttribute('data-can-switch', canSwitch ? 'true' : 'false');
              swBtn.title = acc.isActive ? labels.activeUse : (canSwitch ? labels.switchBtn : (acc.authInvalid ? labels.statusReauth : labels.noRefreshCredHint));
              swBtn.setAttribute('aria-label', acc.isActive ? labels.activeUse : labels.switchBtn);
              swBtn.appendChild(createIconSvg(doc, isRowSwitching ? 'refresh' : (acc.isActive ? 'check' : 'switch')));
              opsCell.appendChild(swBtn);
            }

            var rmBtn = doc.createElement('button');
            rmBtn.type = 'button';
            rmBtn.className = 'ag-ac-icon-btn is-danger';
            rmBtn.setAttribute('data-ac-op', 'remove');
            rmBtn.title = labels.removeBtn;
            rmBtn.setAttribute('aria-label', labels.removeBtn);
            rmBtn.appendChild(createIconSvg(doc, 'remove'));
            opsCell.appendChild(rmBtn);

            rightCell.appendChild(opsCell);

            summary.appendChild(idCell);
            summary.appendChild(poolsCell);
            summary.appendChild(rightCell);
            item.appendChild(summary);

            if (localState.pendingConfirm && localState.pendingConfirm.stableId === stableId) {
              var pc = localState.pendingConfirm;
              var confirmBar = doc.createElement('div');
              confirmBar.className = 'ag-ac-inline-confirm is-danger';
              confirmBar.setAttribute('data-ac-confirm-type', 'remove');
              var cText = doc.createElement('span');
              cText.className = 'ag-ac-inline-confirm-text';
              var tpl = pc.isActive ? labels.confirmRemoveActiveBody : labels.confirmRemoveBody;
              cText.textContent = String(tpl).replace('{email}', pc.displayEmail || pc.email);

              var cActs = doc.createElement('div');
              cActs.className = 'ag-ac-inline-confirm-actions';
              var btnCancel = doc.createElement('button');
              btnCancel.type = 'button';
              btnCancel.className = 'ag-ac-op-btn';
              btnCancel.setAttribute('data-ac-confirm-cancel', stableId);
              btnCancel.textContent = labels.cancelBtn;
              btnCancel.disabled = busy;

              var btnGo = doc.createElement('button');
              btnGo.type = 'button';
              btnGo.className = 'ag-ac-op-btn is-danger';
              btnGo.setAttribute('data-ac-confirm-go', stableId);
              btnGo.textContent = labels.confirmRemoveBtn;
              btnGo.disabled = busy;

              cActs.appendChild(btnCancel);
              cActs.appendChild(btnGo);
              confirmBar.appendChild(cText);
              confirmBar.appendChild(cActs);
              item.appendChild(confirmBar);
            }

            builtRowNodes.push(item);
          })(pageItems[r]);
        }
      }
      if (typeof rowsBox.replaceChildren === 'function') {
        rowsBox.replaceChildren.apply(rowsBox, builtRowNodes);
      } else {
        rowsBox.innerHTML = '';
        for (var br = 0; br < builtRowNodes.length; br++) rowsBox.appendChild(builtRowNodes[br]);
      }
      if (acWasSearchFocused && acSearchBox) {
        var acActiveAfter = (root && root.activeElement) || (acRootNode && acRootNode.activeElement) || (doc && doc.activeElement) || null;
        if (acActiveAfter !== acSearchBox && typeof acSearchBox.focus === 'function') {
          try { acSearchBox.focus({ preventScroll: true }); } catch { try { acSearchBox.focus(); } catch { } }
        }
        if (acSelStart !== null && acSelEnd !== null && typeof acSearchBox.setSelectionRange === 'function') {
          try { acSearchBox.setSelectionRange(acSelStart, acSelEnd); } catch { }
        }
      }
    }

    var pagBox = byId(root, 'ag-ac-pagination');
    if (pagBox) {
      var showPag = filtered.length > localState.pageSize;
      pagBox.hidden = !showPag;
      if (showPag) {
        var sumEl = byId(root, 'ag-ac-page-summary');
        var numEl = byId(root, 'ag-ac-page-num');
        var pPrev = byId(root, 'ag-ac-page-prev');
        var pNext = byId(root, 'ag-ac-page-next');
        var endNum = Math.min(filtered.length, startIdx + pageItems.length);
        if (sumEl) {
          sumEl.textContent = String(labels.pageSummary)
            .replace('{start}', String(startIdx + 1))
            .replace('{end}', String(endNum))
            .replace('{total}', String(filtered.length));
        }
        if (numEl) numEl.textContent = localState.page + ' / ' + totalPages;
        if (pPrev) pPrev.disabled = localState.page <= 1;
        if (pNext) pNext.disabled = localState.page >= totalPages;
      }
    }

    var agBadge = byId(root, 'ag-ns-autoguard-badge');
    if (agBadge && status.autoGuardBadgeText) {
      agBadge.textContent = status.autoGuardBadgeText;
      agBadge.className = 'ag-ns-pill ' + (status.autoGuardBadgeClass || '');
    }
    var btnAgEn = byId(root, 'ag-ns-btn-autoguard-enable');
    var btnAgDis = byId(root, 'ag-ns-btn-autoguard-disable');
    var btnAgRem = byId(root, 'ag-ns-btn-autoguard-remove');
    if (btnAgEn) btnAgEn.disabled = Boolean(status.autoGuardBusy || status.autoGuardDisableEnable);
    if (btnAgDis) btnAgDis.disabled = Boolean(status.autoGuardBusy || status.autoGuardDisableDisable);
    if (btnAgRem) btnAgRem.disabled = Boolean(status.autoGuardBusy || status.autoGuardDisableRemove);

    var rules = data.rules || {};
    var autoQuotaEnabled = data.autoQuotaRefreshEnabled !== false;

    var acAutoOffBanner = byId(root, 'ag-ac-auto-quota-off-banner');
    if (!autoQuotaEnabled) {
      if (!acAutoOffBanner) {
        var rowsHost = byId(root, 'ag-ac-rows');
        if (rowsHost && rowsHost.parentElement) {
          acAutoOffBanner = doc.createElement('button');
          acAutoOffBanner.type = 'button';
          acAutoOffBanner.id = 'ag-ac-auto-quota-off-banner';
          acAutoOffBanner.className = 'ag-ns-note-box';
          acAutoOffBanner.style.cssText = 'display:block;width:100%;text-align:left;cursor:pointer;margin-bottom:8px;';
          acAutoOffBanner.setAttribute('data-ag-ac-action', 'refreshAll');
          acAutoOffBanner.addEventListener('click', function () {
            var refreshBtnTop = byId(root, 'ag-ac-btn-refresh-all') || byId(root, 'ag-ac-btn-refresh');
            if (refreshBtnTop && typeof refreshBtnTop.click === 'function') refreshBtnTop.click();
          });
          if (typeof rowsHost.parentElement.insertBefore === 'function') {
            rowsHost.parentElement.insertBefore(acAutoOffBanner, rowsHost);
          } else if (typeof rowsHost.parentElement.appendChild === 'function') {
            rowsHost.parentElement.appendChild(acAutoOffBanner);
          }
        }
      }
      if (acAutoOffBanner) {
        acAutoOffBanner.hidden = false;
        acAutoOffBanner.textContent = labels.autoOffClickRefresh || '自动查询已关闭，点击刷新';
      }
    } else if (acAutoOffBanner) {
      acAutoOffBanner.hidden = true;
    }

    var asMasterRow = byId(root, 'ag-ns-row-autoSwitchEnabled');
    var asMasterSw = byId(root, 'ag-ns-sw-autoSwitchEnabled');
    var asMasterStatus = byId(root, 'ag-ns-status-autoSwitchEnabled');
    var asMasterDisabled = !autoQuotaEnabled || Boolean(rules.masterDisabled);
    var asMasterHint = !autoQuotaEnabled
      ? (rules.needAutoQuotaText || labels.needAutoQuotaEnabled || '需开启自动查询额度')
      : String(rules.masterStatusText || '');
    var asMasterOn = resolveAcOptSwitch('autoSwitchEnabled', Boolean(rules.autoSwitchEnabled));
    if (asMasterRow) {
      asMasterRow.setAttribute('data-switch-disabled', asMasterDisabled ? 'true' : 'false');
      asMasterRow.style.opacity = asMasterDisabled ? '0.56' : '';
    }
    if (asMasterSw) {
      asMasterSw.classList?.toggle?.('is-on', asMasterOn && autoQuotaEnabled);
      asMasterSw.setAttribute?.('aria-checked', (asMasterOn && autoQuotaEnabled) ? 'true' : 'false');
      asMasterSw.disabled = asMasterDisabled;
      asMasterSw.setAttribute?.('aria-disabled', asMasterDisabled ? 'true' : 'false');
      if (asMasterHint) asMasterSw.setAttribute('data-disabled-hint', asMasterHint);
      else asMasterSw.removeAttribute('data-disabled-hint');
    }
    if (asMasterStatus) {
      asMasterStatus.textContent = asMasterHint;
      asMasterStatus.hidden = !asMasterHint;
      asMasterStatus.setAttribute('data-tone', !autoQuotaEnabled ? 'warn' : (rules.masterStatusTone || 'idle'));
    }

    var targetSel = byId(root, 'ag-ns-sel-autoSwitchTarget');
    var targetsWrap = byId(root, 'ag-ns-autoswitch-targets');
    var autoRestartSw = byId(root, 'ag-ns-sw-autoSwitchAutoRestart');
    var metricSel = byId(root, 'ag-ns-sel-autoSwitchMetric');
    var thInput = byId(root, 'ag-ns-inp-autoSwitchThreshold');
    var activeTargetsList = Array.isArray(rules.autoSwitchTargets)
      ? rules.autoSwitchTargets.filter(Boolean)
      : (rules.autoSwitchTarget ? [String(rules.autoSwitchTarget)] : []);
    if (targetsWrap) {
      var targetSet = new Set(activeTargetsList);
      var allTgtChks = targetsWrap.querySelectorAll ? targetsWrap.querySelectorAll('input[type="checkbox"]') : [];
      for (var tci = 0; tci < allTgtChks.length; tci++) {
        var tChk = allTgtChks[tci];
        var isChecked = targetSet.has(tChk.value);
        if (tChk.checked !== isChecked) tChk.checked = isChecked;
        var tChip = tChk.closest ? tChk.closest('.ag-ns-cand-chip') : tChk.parentNode;
        if (tChip && tChip.classList) tChip.classList.toggle('is-checked', isChecked);
      }
      targetsWrap.setAttribute('data-selected-targets', activeTargetsList.join(','));
    }
    if (targetSel) {
      var legacyOpt = byId(root, 'ag-ns-opt-legacy-target');
      var primaryTargetVal = activeTargetsList[0] || String(rules.autoSwitchTarget || '');
      var isLegacy = !primaryTargetVal;
      if (legacyOpt) legacyOpt.hidden = !isLegacy;
      if (isLegacy) targetSel.setAttribute('data-legacy-placeholder', 'true');
      else targetSel.removeAttribute('data-legacy-placeholder');
      if (targetSel.value !== primaryTargetVal && root.activeElement !== targetSel) {
        targetSel.value = primaryTargetVal;
      }
    }
    if (autoRestartSw) {
      var autoRestartOn = resolveAcOptSwitch('autoSwitchAutoRestart', rules.autoSwitchAutoRestart !== false);
      autoRestartSw.classList.toggle('is-on', autoRestartOn);
      autoRestartSw.setAttribute('aria-checked', autoRestartOn ? 'true' : 'false');
    }
    if (metricSel && rules.autoSwitchMetric !== undefined && metricSel.value !== String(rules.autoSwitchMetric) && root.activeElement !== metricSel) {
      metricSel.value = String(rules.autoSwitchMetric);
    }
    if (thInput && rules.autoSwitchThreshold !== undefined && root.activeElement !== thInput) {
      var thVal = String(rules.autoSwitchThreshold);
      if (thInput.value !== thVal) thInput.value = thVal;
    }
    syncAllNativeSelectDropdowns(container);

    var asPill = byId(root, 'ag-ns-autoswitch-pill');
    if (asPill && rules.badgeText) {
      asPill.textContent = rules.badgeText;
      asPill.className = 'ag-ns-pill ' + (rules.badgeClass || '');
    }
    var noteMsg = String(rules.noteText || '').trim();
    var asNote = byId(root, 'ag-ns-autoswitch-note');
    var asNoteRow = asNote ? (asNote.closest ? asNote.closest('.ag-ns-row') : asNote.parentElement) : null;
    if (noteMsg) {
      if (!asNote) {
        var rulesBody = byId(root, 'ag-ns-sec-accounts')?.querySelector?.('.ag-ac-details-body');
        if (rulesBody) {
          asNoteRow = doc.createElement('div');
          asNoteRow.className = 'ag-ns-row ag-ns-row-stack';
          asNoteRow.id = 'ag-ns-row-autoswitch-note';
          asNote = doc.createElement('div');
          asNote.id = 'ag-ns-autoswitch-note';
          asNoteRow.appendChild(asNote);
          var masterRow = byId(root, 'ag-ns-row-autoSwitchEnabled');
          if (masterRow && masterRow.parentElement === rulesBody) {
            rulesBody.insertBefore(asNoteRow, masterRow.nextElementSibling || null);
          } else {
            rulesBody.insertBefore(asNoteRow, rulesBody.firstElementChild || null);
          }
        }
      }
      if (asNote) {
        asNote.textContent = noteMsg;
        asNote.className = 'ag-ns-note-box ' + (rules.noteTone === 'error' ? 'is-error' : '');
      }
    } else if (asNoteRow && typeof asNoteRow.remove === 'function') {
      asNoteRow.remove();
    } else if (asNote && typeof asNote.remove === 'function') {
      asNote.remove();
    }
    var asSummary = byId(root, 'ag-ns-autoswitch-live-summary');
    if (asSummary) {
      if (rules.liveSummaryText) {
        asSummary.hidden = false;
        asSummary.textContent = rules.liveSummaryText;
        asSummary.className = 'ag-ns-note-box ' + (rules.liveSummaryTone === 'warn' ? 'is-error' : '');
      } else {
        asSummary.hidden = true;
      }
    }
    var cmdHintBox = byId(root, 'ag-ns-autoswitch-cmd-hint');
    var cmdTextEl = byId(root, 'ag-ns-autoswitch-cmd-text');
    if (cmdHintBox && cmdTextEl) {
      var cmdStr = String(rules.blockedCommandHint || '').trim();
      if (cmdStr) {
        cmdHintBox.hidden = false;
        cmdHintBox.style.display = 'flex';
        cmdTextEl.textContent = cmdStr;
      } else {
        cmdHintBox.hidden = true;
        cmdHintBox.style.display = 'none';
        cmdTextEl.textContent = '';
      }
    }

    var candStatusPill = byId(root, 'ag-ac-cand-status-pill');
    if (candStatusPill) {
      var candListArr = Array.isArray(rules.candidates) ? rules.candidates : [];
      var selectedCandCount = Number.isFinite(Number(rules.selectedCandidateCount))
        ? Number(rules.selectedCandidateCount)
        : candListArr.filter(function (c) { return Boolean(c && c.selected); }).length;
      var switchableCandCount = Number.isFinite(Number(rules.switchableCandidateCount))
        ? Number(rules.switchableCandidateCount)
        : selectedCandCount;
      if (Boolean(rules.autoSwitchEnabled) && selectedCandCount === 0) {
        candStatusPill.hidden = false;
        candStatusPill.className = 'ag-ns-pill is-warn';
        candStatusPill.textContent = rules.noCandidateSelectedWarnText
          || nsT('accountsPage.noCandidateSelectedWarn', null, 'No candidate selected · Auto-switch inactive');
      } else if (selectedCandCount > 0) {
        candStatusPill.hidden = false;
        candStatusPill.className = 'ag-ns-pill' + (switchableCandCount > 0 ? ' is-accent' : '');
        candStatusPill.textContent = rules.candSelectedCountText
          || nsT('accountsPage.candSelectedCount', { selected: selectedCandCount, switchable: switchableCandCount }, 'Selected ' + selectedCandCount + ' · Ready ' + switchableCandCount);
      } else {
        candStatusPill.hidden = true;
        candStatusPill.textContent = '';
      }
    }

    var candWrap = byId(root, 'ag-ns-autoswitch-candidates');
    if (candWrap && Array.isArray(rules.candidates)) {
      var candSig = JSON.stringify(rules.candidates);
      if (candWrap.getAttribute('data-cand-sig') !== candSig) {
        candWrap.setAttribute('data-cand-sig', candSig);
        if (typeof candWrap.replaceChildren === 'function') candWrap.replaceChildren();
        else candWrap.innerHTML = '';
        if (rules.candidates.length === 0) {
          var empCand = doc.createElement('span');
          empCand.className = 'ag-ns-row-desc';
          empCand.textContent = rules.emptyCandidatesText || labels.emptyAccounts;
          candWrap.appendChild(empCand);
        } else {
          for (var ci = 0; ci < rules.candidates.length; ci++) {
            var cItem = rules.candidates[ci];
            var lbl = doc.createElement('label');
            lbl.className = 'ag-ns-cand-chip' + (cItem.selected ? ' is-checked' : '');
            lbl.setAttribute('data-account-id', cItem.accountId || cItem.email || '');
            var chk = doc.createElement('input');
            chk.type = 'checkbox';
            chk.value = cItem.email;
            chk.checked = Boolean(cItem.selected);
            var span = doc.createElement('span');
            span.textContent = cItem.label || (hideEmail ? (cItem.maskedEmail || cItem.email) : (cItem.email || cItem.maskedEmail));
            lbl.appendChild(chk);
            lbl.appendChild(span);
            if (cItem.isActive) {
              var curBadge = doc.createElement('span');
              curBadge.className = 'ag-ns-cand-active-tag';
              curBadge.textContent = labels.currentTag;
              lbl.appendChild(curBadge);
            }
            candWrap.appendChild(lbl);
          }
        }
      }
    }

    var saveAsBtn = byId(root, 'ag-ns-btn-save-autoswitch');
    if (saveAsBtn) {
      var isRuleDirty = rules.dirty === true;
      var hasRuleErr = rules.noteTone === 'error';
      var canSaveRule = Boolean(!busy && (isRuleDirty || hasRuleErr));
      var ruleApplied = Boolean(!busy && !canSaveRule);
      saveAsBtn.disabled = !canSaveRule;
      saveAsBtn.classList?.toggle?.('is-applied', ruleApplied);
      saveAsBtn.classList?.toggle?.('is-primary', canSaveRule);
      saveAsBtn.setAttribute('data-apply-state', busy ? 'busy' : (ruleApplied ? 'applied' : (hasRuleErr ? 'error' : 'dirty')));
      saveAsBtn.textContent = busy
        ? nsT('extModels.btn.applying', null, 'Applying…')
        : (canSaveRule
          ? nsT('accounts.saveRule', null, 'Save Rule')
          : nsT('btn.appliedCheck', null, '✓ Applied'));
      if (!canSaveRule) {
        saveAsBtn.title = nsT('btn.appliedHint', null, 'Settings are active. Modify any option to apply again.');
      } else {
        saveAsBtn.removeAttribute?.('title');
      }
    }

    var whCfg = (data.webhookNotification && typeof data.webhookNotification === 'object')
      ? data.webhookNotification
      : { enabled: false, provider: 'generic', url: '', telegramChatId: '', events: { switchSucceeded: true, switchFailed: true, quotaLow: true } };
    var whTestState = data.webhookTestState || { busy: false, tone: 'idle', text: '' };
    if (localState.webhookSavePending && !whTestState.busy) {
      if (whTestState.tone === 'ok' || (whTestState.tone !== 'error' && data.webhookSaved === true)) {
        localState.webhookDirty = false;
        localState.webhookSavePending = false;
      } else if (whTestState.tone === 'error') {
        localState.webhookSavePending = false;
      }
    }
    var whPillEl = byId(root, 'ag-ac-webhook-pill');
    if (whPillEl) {
      var whOn = Boolean(whCfg.enabled);
      whPillEl.textContent = whOn ? nsT('prefs.stateOn', null, 'On') : nsT('prefs.stateOff', null, 'Off');
      whPillEl.className = 'ag-ns-pill ' + (whOn ? 'is-active' : 'is-idle');
    }
    if (!localState.webhookDirty) {
      var rWhSw = byId(root, 'ag-ns-sw-webhookEnabled');
      if (rWhSw) {
        rWhSw.classList.toggle('is-on', Boolean(whCfg.enabled));
        rWhSw.setAttribute('aria-checked', whCfg.enabled ? 'true' : 'false');
      }
      var rWhProv = byId(root, 'ag-ns-sel-webhookProvider');
      if (rWhProv && rWhProv.value !== String(whCfg.provider || 'generic')) {
        rWhProv.value = String(whCfg.provider || 'generic');
      }
      if (rWhProv && rWhProv._agNsDdCtrl && typeof rWhProv._agNsDdCtrl.sync === 'function') {
        rWhProv._agNsDdCtrl.sync();
      }
      var rWhUrl = byId(root, 'ag-ns-inp-webhookUrl');
      var dispWhUrl = String(whCfg.maskedUrl || whCfg.url || '');
      if (rWhUrl && rWhUrl.value !== dispWhUrl) {
        rWhUrl.value = dispWhUrl;
      }
      var rWhChat = byId(root, 'ag-ns-inp-webhookChatId');
      if (rWhChat) {
        var nextChat = String(whCfg.telegramChatId || '');
        if (rWhChat.value !== nextChat) rWhChat.value = nextChat;
        rWhChat.hidden = String(whCfg.provider || 'generic') !== 'telegram';
      }
      var evs = whCfg.events || {};
      var syncWhChk = function (chkId, lblId, val) {
        var cEl = byId(root, chkId);
        var lEl = byId(root, lblId);
        var bVal = val !== false;
        if (cEl) cEl.checked = bVal;
        if (lEl && lEl.classList) lEl.classList.toggle('is-checked', bVal);
      };
      syncWhChk('ag-ns-chk-wh-success', 'ag-ns-lbl-wh-success', evs.switchSucceeded);
      syncWhChk('ag-ns-chk-wh-failed', 'ag-ns-lbl-wh-failed', evs.switchFailed);
      syncWhChk('ag-ns-chk-wh-low', 'ag-ns-lbl-wh-low', evs.quotaLow);
      syncWhChk('ag-ns-chk-wh-cost-warn', 'ag-ns-lbl-wh-cost-warn', evs.costBudgetWarning);
      syncWhChk('ag-ns-chk-wh-cost-exceeded', 'ag-ns-lbl-wh-cost-exceeded', evs.costBudgetExceeded);
      var cbCfg = (whCfg.costBudget && typeof whCfg.costBudget === 'object') ? whCfg.costBudget : {};
      var rWhDaily = byId(root, 'ag-ns-inp-wh-dailyCap');
      if (rWhDaily) {
        var nextDaily = Number(cbCfg.dailyCapUSD) > 0 ? String(cbCfg.dailyCapUSD) : '';
        if (rWhDaily.value !== nextDaily) rWhDaily.value = nextDaily;
      }
      var rWhMonthly = byId(root, 'ag-ns-inp-wh-monthlyCap');
      if (rWhMonthly) {
        var nextMonthly = Number(cbCfg.monthlyCapUSD) > 0 ? String(cbCfg.monthlyCapUSD) : '';
        if (rWhMonthly.value !== nextMonthly) rWhMonthly.value = nextMonthly;
      }
      var rWhWarnPct = byId(root, 'ag-ns-inp-wh-warningPct');
      if (rWhWarnPct) {
        var warnNum = Number(cbCfg.warningPct);
        var nextWarn = (Number.isFinite(warnNum) && warnNum >= 1 && warnNum <= 99) ? String(Math.round(warnNum)) : '80';
        if (rWhWarnPct.value !== nextWarn) rWhWarnPct.value = nextWarn;
      }
    }
    var rWhTestBtn = byId(root, 'ag-ns-btn-test-webhook');
    var rWhSaveBtn = byId(root, 'ag-ns-btn-save-webhook');
    var curWhUrlVal = String((byId(root, 'ag-ns-inp-webhookUrl')?.value || whCfg.maskedUrl || whCfg.url || '')).trim();
    if (rWhTestBtn) {
      var canTestWh = Boolean(!whTestState.busy && curWhUrlVal.length > 0);
      rWhTestBtn.disabled = !canTestWh;
      if (!canTestWh) {
        var rTestHint = whTestState.busy
          ? nsT('ns.rehydrate.busyHint', null, 'Checking or applying status, please wait')
          : nsT('ns.webhook.urlPlaceholder', null, 'https://...');
        rWhTestBtn.title = rTestHint;
        rWhTestBtn.setAttribute('data-disabled-hint', rTestHint);
      } else {
        rWhTestBtn.removeAttribute?.('title');
        rWhTestBtn.removeAttribute?.('data-disabled-hint');
      }
    }
    if (rWhSaveBtn) {
      var canSaveWhRender = Boolean(!whTestState.busy && (localState.webhookDirty || whTestState.tone === 'error'));
      var whApplied = Boolean(!whTestState.busy && !canSaveWhRender);
      rWhSaveBtn.disabled = !canSaveWhRender;
      rWhSaveBtn.classList?.toggle?.('is-applied', whApplied);
      rWhSaveBtn.classList?.toggle?.('is-primary', canSaveWhRender);
      rWhSaveBtn.setAttribute('data-apply-state', whTestState.busy ? 'busy' : (whApplied ? 'applied' : (whTestState.tone === 'error' ? 'error' : 'dirty')));
      rWhSaveBtn.textContent = whTestState.busy
        ? nsT('extModels.btn.applying', null, 'Applying…')
        : (canSaveWhRender
          ? nsT('ns.webhook.saveBtn', null, 'Save Notification Settings')
          : nsT('btn.appliedCheck', null, '✓ Applied'));
      if (!canSaveWhRender) {
        var rSaveHint = whTestState.busy
          ? nsT('ns.rehydrate.busyHint', null, 'Checking or applying status, please wait')
          : nsT('btn.appliedHint', null, 'Settings are active. Modify any option to apply again.');
        rWhSaveBtn.title = rSaveHint;
        rWhSaveBtn.setAttribute('data-disabled-hint', rSaveHint);
      } else {
        rWhSaveBtn.removeAttribute?.('title');
        rWhSaveBtn.removeAttribute?.('data-disabled-hint');
      }
    }
    if (typeof localState.syncWebhookInteractiveButtons === 'function') {
      localState.syncWebhookInteractiveButtons();
    }
    var rWhStatus = byId(root, 'ag-ac-webhook-status');
    if (rWhStatus) {
      var stTxt = String(whTestState.text || '').trim();
      rWhStatus.hidden = !stTxt;
      if (rWhStatus.textContent !== stTxt) rWhStatus.textContent = stTxt;
      rWhStatus.style.color = whTestState.tone === 'error'
        ? 'var(--ag-ns-danger,#ef4444)'
        : (whTestState.tone === 'ok' ? 'var(--ag-ns-success,#22c55e)' : '');
    }

    var intervals = Array.isArray(data.quotaIntervals) ? data.quotaIntervals : [];
    var cmpCountEl = byId(root, 'ag-ac-compare-count');
    if (cmpCountEl && cmpCountEl.textContent !== String(intervals.length)) cmpCountEl.textContent = String(intervals.length);
    var cmpSig = JSON.stringify([intervals, labels.emptyCompare]);
    var cmpBox = byId(root, 'ag-ac-compare-list');
    if (cmpBox && cmpSig !== localState.lastCompareSig) {
      localState.lastCompareSig = cmpSig;
      if (typeof cmpBox.replaceChildren === 'function') cmpBox.replaceChildren();
      else cmpBox.innerHTML = '';
      if (intervals.length === 0) {
        var ec = doc.createElement('div');
        ec.className = 'ag-ns-row-desc';
        ec.textContent = labels.emptyCompare;
        cmpBox.appendChild(ec);
      } else {
        for (var ivIdx = 0; ivIdx < intervals.length; ivIdx++) {
          var iv = intervals[ivIdx];
          var rowEl = doc.createElement('div');
          rowEl.className = 'ag-ns-kv';
          var topL = doc.createElement('span');
          topL.className = 'ag-ns-v';
          topL.textContent = iv.titleLine || '';
          var botL = doc.createElement('span');
          botL.className = 'ag-ns-k';
          botL.textContent = iv.detailLine || '';
          rowEl.appendChild(topL);
          rowEl.appendChild(botL);
          cmpBox.appendChild(rowEl);
        }
      }
    }

    syncSettingVersionBadges(root, { data: data });

    if (data.toastMessage) showToast(root, data.toastMessage);
    restoreSettingsScrollGuard(acScrollGuard);
  }

  function resolveComposerGlowHelper() {
    if (typeof window !== 'undefined' && window.AGComposerGlow) return window.AGComposerGlow;
    if (typeof globalThis !== 'undefined' && globalThis.AGComposerGlow) return globalThis.AGComposerGlow;
    return null;
  }

  function normalizeGlowConfigLocal(raw) {
    var helper = resolveComposerGlowHelper();
    if (helper && typeof helper.normalizeComposerGlowConfig === 'function') {
      return helper.normalizeComposerGlowConfig(raw);
    }
    var src = (raw && typeof raw === 'object') ? raw : {};
    var defW = { blue: 54, green: 18, yellow: 9, red: 19 };
    return {
      enabled: typeof src.enabled === 'boolean' ? src.enabled : true,
      disableHalo: typeof src.disableHalo === 'boolean' ? src.disableHalo : false,
      style: ['comet', 'ring', 'breathe'].includes(src.style) ? src.style : 'comet',
      trigger: ['on-send', 'has-text', 'on-focus', 'always'].includes(src.trigger) ? src.trigger : 'has-text',
      typingPulse: typeof src.typingPulse === 'boolean' ? src.typingPulse : true,
      colorPreset: ['video', 'cool', 'sparkle', 'founders-gold', 'custom'].includes(src.colorPreset) ? src.colorPreset : 'video',
      weights: (src.weights && typeof src.weights === 'object') ? { ...defW, ...src.weights } : { ...defW },
      periodSec: Number.isFinite(Number(src.periodSec)) ? Math.min(16, Math.max(0.8, Number(src.periodSec))) : 3.8,
      arcRatio: Number.isFinite(Number(src.arcRatio)) ? Math.min(0.85, Math.max(0.15, Number(src.arcRatio))) : 0.74,
      lineWidth: Number.isFinite(Number(src.lineWidth)) ? Math.min(4, Math.max(1, Number(src.lineWidth))) : 1.7,
      glowIntensity: Number.isFinite(Number(src.glowIntensity)) ? Math.min(2, Math.max(0.0, Number(src.glowIntensity))) : 0.92,
      brightness: Number.isFinite(Number(src.brightness)) ? Math.min(2.2, Math.max(0.5, Number(src.brightness))) : 1.35,
      sharpness: Number.isFinite(Number(src.sharpness)) ? Math.min(1.0, Math.max(0.0, Number(src.sharpness))) : 0.72
    };
  }

  function normalizeGlowWeightsLocal(rawWeights) {
    var helper = resolveComposerGlowHelper();
    if (helper && typeof helper.normalizeComposerGlowWeights === 'function') {
      return helper.normalizeComposerGlowWeights(rawWeights);
    }
    var w = rawWeights && typeof rawWeights === 'object' ? rawWeights : { blue: 54, green: 18, yellow: 9, red: 19 };
    var b = Math.max(0, Number(w.blue) || 0);
    var g = Math.max(0, Number(w.green) || 0);
    var y = Math.max(0, Number(w.yellow) || 0);
    var r = Math.max(0, Number(w.red) || 0);
    var sum = b + g + y + r;
    if (sum <= 0) { b = 54; g = 18; y = 9; r = 19; sum = 100; }
    return {
      weights: { blue: b, green: g, yellow: y, red: r },
      fractions: { blue: b / sum, green: g / sum, yellow: y / sum, red: r / sum },
      percents: {
        blue: Math.round((b / sum) * 100),
        green: Math.round((g / sum) * 100),
        yellow: Math.round((y / sum) * 100),
        red: Math.round((r / sum) * 100)
      }
    };
  }

  function buildGlowSpectrumCssLocal(rawWeights, colorPreset) {
    var helper = resolveComposerGlowHelper();
    if (helper && typeof helper.buildSpectrumGradientCss === 'function') {
      return helper.buildSpectrumGradientCss(rawWeights, colorPreset);
    }
    if (colorPreset === 'founders-gold') {
      return 'linear-gradient(90deg, #A86B14 0%, #D89624 22%, #F5C451 48%, #FFF2C2 68%, #E5AA36 86%, #A86B14 100%)';
    }
    var n = normalizeGlowWeightsLocal(rawWeights).fractions;
    var pR = Math.round(n.red * 1000) / 10;
    var pY = Math.round((n.red + n.yellow) * 1000) / 10;
    var pG = Math.round((n.red + n.yellow + n.green) * 1000) / 10;
    return 'linear-gradient(90deg, #EA4335 0%, #EA4335 ' + Math.max(0, pR - 1.5) + '%, #FBBC05 ' + pY + '%, #34A853 ' + pG + '%, #4285F4 ' + Math.min(100, pG + 4) + '%, #5D9BFF ' + Math.min(100, Math.round((pG + n.blue * 55) * 10) / 10) + '%, #4285F4 100%)';
  }

  function buildComposerGlowPageHtml() {
    return `
<section id="ag-cg-root" class="ag-ns-page" aria-labelledby="ag-cg-title">
  <header class="ag-ns-header">
    <div class="ag-ns-title-wrap">
      <h1 id="ag-cg-title" class="ag-ns-title" data-i18n="composerGlow.heading">输入框流光</h1>
      <p id="ag-cg-subtitle" class="ag-ns-subtitle" data-i18n="composerGlow.subtitle">在聊天输入框边缘渲染四色环绕流光与发送加速收束效果</p>
    </div>
    <div class="ag-ns-header-links">
      <button type="button" id="ag-cg-btn-back-hub" class="ag-ns-back-btn" data-ag-back-hub="true">
        <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.5 3.5 6 8l4.5 4.5"/></svg>
        <span data-i18n="ns.cat.back">返回 Context Viewer</span>
      </button>
    </div>
  </header>

  <div id="ag-cg-preview-stage" class="ag-cg-preview-stage" data-theme="dark">
    <span class="ag-cg-preview-badge" data-i18n="composerGlow.preview.label">实时预览</span>
    <div id="ag-cg-preview-shell" class="ag-cg-preview-shell">
      <div id="ag-cg-preview-placeholder" class="ag-cg-preview-placeholder" data-i18n="composerGlow.preview.placeholder">输入任何问题，实时预览四色流光与外晕效果</div>
      <div class="ag-cg-preview-toolbar">
        <span class="ag-cg-preview-meta">Antigravity</span>
        <button type="button" id="ag-cg-preview-send" class="ag-cg-preview-send" aria-label="测试发送" data-i18n-aria="composerGlow.preview.sendTest">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
        </button>
      </div>
    </div>
  </div>

  <div id="ag-cg-group-basic" class="ag-ns-group">
    <h2 class="ag-ns-group-title" data-i18n="composerGlow.group.basic">基础设置</h2>
    <div class="ag-ns-card">
      <div id="ag-cg-row-enabled" class="ag-ns-row is-switch-row" data-ag-cg-switch-row="enabled">
        <div class="ag-ns-row-text">
          <div id="ag-cg-title-enabled" class="ag-ns-row-title" data-i18n="composerGlow.enabled.title">启用输入框流光</div>
          <div class="ag-ns-row-desc" data-i18n="composerGlow.enabled.desc">开启后在聊天输入框边缘显示四色流光，关闭后立即停止渲染并保留当前参数</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-cg-sw-enabled" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-cg-switch="enabled" aria-labelledby="ag-cg-title-enabled"></button>
        </div>
      </div>

      <div id="ag-cg-row-disable-halo" class="ag-ns-row is-switch-row" data-ag-cg-switch-row="disableHalo" data-ag-cg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-cg-title-disable-halo" class="ag-ns-row-title" data-i18n="composerGlow.disableHalo.title">去除光晕</div>
          <div class="ag-ns-row-desc" data-i18n="composerGlow.disableHalo.desc">隐藏外围柔和光晕，仅保留边缘四色光线线条</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-cg-sw-disable-halo" class="ag-ns-switch" role="switch" aria-checked="false" data-ag-cg-switch="disableHalo" aria-labelledby="ag-cg-title-disable-halo"></button>
        </div>
      </div>

      <div id="ag-cg-row-style" class="ag-ns-row" data-ag-cg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="composerGlow.style.title">光效样式</div>
          <div class="ag-ns-row-desc" data-i18n="composerGlow.style.desc">选择光带沿输入框边界环绕与呼吸的呈现形态</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" data-ag-cg-seg="style">
            <button type="button" id="ag-cg-style-comet" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="comet" data-i18n="composerGlow.style.comet">彗星</button>
            <button type="button" id="ag-cg-style-ring" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="ring" data-i18n="composerGlow.style.ring">包围</button>
            <button type="button" id="ag-cg-style-breathe" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="breathe" data-i18n="composerGlow.style.breathe">呼吸</button>
          </div>
        </div>
      </div>

      <div id="ag-cg-row-trigger" class="ag-ns-row" data-ag-cg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="composerGlow.trigger.title">触发时机</div>
          <div class="ag-ns-row-desc" data-i18n="composerGlow.trigger.desc">控制光效在常态下何时显现，非激活状态淡出后自动停止帧调度</div>
        </div>
        <div class="ag-ns-control">
          <div class="ag-ns-seg" role="radiogroup" data-ag-cg-seg="trigger">
            <button type="button" id="ag-cg-trigger-on-send" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="on-send" data-i18n="composerGlow.trigger.onSend">仅发送时</button>
            <button type="button" id="ag-cg-trigger-has-text" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="has-text" data-i18n="composerGlow.trigger.hasText">有字待发时</button>
            <button type="button" id="ag-cg-trigger-on-focus" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="on-focus" data-i18n="composerGlow.trigger.onFocus">输入框聚焦时</button>
            <button type="button" id="ag-cg-trigger-always" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="always" data-i18n="composerGlow.trigger.always">常驻流光</button>
          </div>
        </div>
      </div>

      <div id="ag-cg-row-speed" class="ag-ns-row" data-ag-cg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-cg-title-speed" class="ag-ns-row-title" data-i18n="composerGlow.speed.title">流动速度</div>
          <div class="ag-ns-row-desc" data-i18n="composerGlow.speed.desc">调节光带沿输入框循环流动的快慢，往右更快，范围 0.25 至 4.00 倍</div>
        </div>
        <div class="ag-ns-control ag-cg-range-wrap">
          <input type="range" id="ag-cg-speed" class="ag-cg-range" min="0.25" max="4.0" step="0.05" value="1.0" aria-labelledby="ag-cg-title-speed" aria-valuetext="1.00x" />
          <span id="ag-cg-val-speed" class="ag-cg-val">1.00x</span>
        </div>
      </div>

      <div id="ag-cg-row-brightness" class="ag-ns-row" data-ag-cg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-cg-title-brightness" class="ag-ns-row-title" data-i18n="composerGlow.brightness.title">光效亮度</div>
          <div class="ag-ns-row-desc" data-i18n="composerGlow.brightness.desc">调节核心彩色细线与贴边高光亮度，保留色彩层次不发白，范围 0.50 至 2.20 倍</div>
        </div>
        <div class="ag-ns-control ag-cg-range-wrap">
          <input type="range" id="ag-cg-brightness" class="ag-cg-range" data-ag-cg-slider="brightness" min="0.50" max="2.20" step="0.05" value="1.35" aria-labelledby="ag-cg-title-brightness" aria-valuetext="1.35x" />
          <span id="ag-cg-val-brightness" class="ag-cg-val">1.35x</span>
        </div>
      </div>

      <div id="ag-cg-row-sharpness" class="ag-ns-row" data-ag-cg-subcontrol-row="true">
        <div class="ag-ns-row-text">
          <div id="ag-cg-title-sharpness" class="ag-ns-row-title" data-i18n="composerGlow.sharpness.title">边缘锐利度</div>
          <div class="ag-ns-row-desc" data-i18n="composerGlow.sharpness.desc">控制核心线宽、边缘过渡与外晕收束程度，调高边界更清晰利落，范围 0 至 100%</div>
        </div>
        <div class="ag-ns-control ag-cg-range-wrap">
          <input type="range" id="ag-cg-sharpness" class="ag-cg-range" data-ag-cg-slider="sharpness" min="0.00" max="1.00" step="0.05" value="0.72" aria-labelledby="ag-cg-title-sharpness" aria-valuetext="72%" />
          <span id="ag-cg-val-sharpness" class="ag-cg-val">72%</span>
        </div>
      </div>

      <div id="ag-cg-row-preset" class="ag-ns-row ag-ns-row-stack" data-ag-cg-subcontrol-row="true">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="composerGlow.preset.title">色彩预设</div>
            <div class="ag-ns-row-desc" data-i18n="composerGlow.preset.desc">切换蓝绿黄红四色占比方案，手动调节权重后自动转为自定义</div>
          </div>
          <div class="ag-ns-control">
            <div class="ag-ns-seg" role="radiogroup" data-ag-cg-seg="colorPreset">
              <button type="button" id="ag-cg-preset-video" class="ag-ns-seg-btn is-active" role="radio" aria-checked="true" data-val="video" data-i18n="composerGlow.preset.video">Google</button>
              <button type="button" id="ag-cg-preset-cool" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="cool" data-i18n="composerGlow.preset.cool">冷调克制</button>
              <button type="button" id="ag-cg-preset-sparkle" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="sparkle" data-i18n="composerGlow.preset.sparkle">四角星原标</button>
              <button type="button" id="ag-cg-preset-founders-gold" class="ag-ns-seg-btn ag-cg-preset-founders-locked" role="radio" aria-checked="false" data-val="founders-gold" data-star-locked="true" data-i18n="composerGlow.preset.foundersGoldLocked">✦ 创始流光金 · 锁定 · 前 5,000 Star 专属</button>
              <button type="button" id="ag-cg-preset-custom" class="ag-ns-seg-btn" role="radio" aria-checked="false" data-val="custom" data-i18n="composerGlow.preset.custom">自定义</button>
            </div>
          </div>
        </div>
        <div id="ag-cg-spectrum-preview" class="ag-cg-spectrum-bar" aria-hidden="true"></div>
      </div>
    </div>
  </div>

  <div id="ag-cg-group-advanced" class="ag-ns-group">
    <div class="ag-ns-card">
      <div id="ag-cg-row-advanced-toggle" class="ag-ns-row">
        <div class="ag-ns-row-text">
          <div class="ag-ns-row-title" data-i18n="composerGlow.advanced.title">高级光学与配色参数</div>
          <div class="ag-ns-row-desc" data-i18n="composerGlow.advanced.desc">展开调节四色权重、环绕周期、光带占比、灯丝线宽、外晕强度与打字微脉冲</div>
        </div>
        <div class="ag-ns-control">
          <button type="button" id="ag-cg-toggle-advanced" class="ag-ns-btn" aria-expanded="false" aria-controls="ag-cg-advanced-body">
            <span id="ag-cg-toggle-advanced-label" data-i18n="composerGlow.advanced.expand">展开参数</span>
            <svg class="ag-ns-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M4 6l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </button>
        </div>
      </div>

      <div id="ag-cg-advanced-body" class="ag-ns-collapse-body" hidden>
        <div id="ag-cg-row-weights" class="ag-ns-row ag-ns-row-stack" data-ag-cg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="composerGlow.weights.title">四色权重配比</div>
            <div class="ag-ns-row-desc" data-i18n="composerGlow.weights.desc">蓝绿黄红按比例实时归一化，右侧百分比与实际着色器保持一致</div>
          </div>
          <div class="ag-cg-slider-grid">
            <div class="ag-cg-slider-field" data-ag-cg-weight-field="blue">
              <div class="ag-cg-slider-head">
                <span class="ag-cg-color-label"><span class="ag-cg-swatch" style="background:#4285F4"></span><span id="ag-cg-title-weight-blue" data-i18n="composerGlow.color.blue">谷歌蓝</span></span>
                <span id="ag-cg-pct-blue" class="ag-cg-val">54%</span>
              </div>
              <input type="range" id="ag-cg-weight-blue" class="ag-cg-range" data-ag-cg-weight="blue" min="0" max="100" step="1" value="54" aria-labelledby="ag-cg-title-weight-blue" aria-valuetext="54%" />
            </div>

            <div class="ag-cg-slider-field" data-ag-cg-weight-field="green">
              <div class="ag-cg-slider-head">
                <span class="ag-cg-color-label"><span class="ag-cg-swatch" style="background:#34A853"></span><span id="ag-cg-title-weight-green" data-i18n="composerGlow.color.green">谷歌绿</span></span>
                <span id="ag-cg-pct-green" class="ag-cg-val">18%</span>
              </div>
              <input type="range" id="ag-cg-weight-green" class="ag-cg-range" data-ag-cg-weight="green" min="0" max="100" step="1" value="18" aria-labelledby="ag-cg-title-weight-green" aria-valuetext="18%" />
            </div>

            <div class="ag-cg-slider-field" data-ag-cg-weight-field="yellow">
              <div class="ag-cg-slider-head">
                <span class="ag-cg-color-label"><span class="ag-cg-swatch" style="background:#FBBC05"></span><span id="ag-cg-title-weight-yellow" data-i18n="composerGlow.color.yellow">谷歌黄</span></span>
                <span id="ag-cg-pct-yellow" class="ag-cg-val">9%</span>
              </div>
              <input type="range" id="ag-cg-weight-yellow" class="ag-cg-range" data-ag-cg-weight="yellow" min="0" max="100" step="1" value="9" aria-labelledby="ag-cg-title-weight-yellow" aria-valuetext="9%" />
            </div>

            <div class="ag-cg-slider-field" data-ag-cg-weight-field="red">
              <div class="ag-cg-slider-head">
                <span class="ag-cg-color-label"><span class="ag-cg-swatch" style="background:#EA4335"></span><span id="ag-cg-title-weight-red" data-i18n="composerGlow.color.red">谷歌红</span></span>
                <span id="ag-cg-pct-red" class="ag-cg-val">19%</span>
              </div>
              <input type="range" id="ag-cg-weight-red" class="ag-cg-range" data-ag-cg-weight="red" min="0" max="100" step="1" value="19" aria-labelledby="ag-cg-title-weight-red" aria-valuetext="19%" />
            </div>
          </div>
        </div>

        <div id="ag-cg-row-period" class="ag-ns-row" data-ag-cg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div id="ag-cg-title-period" class="ag-ns-row-title" data-i18n="composerGlow.period.title">环绕周期</div>
            <div class="ag-ns-row-desc" data-i18n="composerGlow.period.desc">光带沿输入框完整环绕一圈所需时间，与流动速度联动，范围 0.8 至 16.0 秒</div>
          </div>
          <div class="ag-ns-control ag-cg-range-wrap">
            <input type="range" id="ag-cg-period" class="ag-cg-range" data-ag-cg-slider="periodSec" min="0.8" max="16.0" step="0.1" value="3.8" aria-labelledby="ag-cg-title-period" aria-valuetext="3.8s" />
            <span id="ag-cg-val-period" class="ag-cg-val">3.8s</span>
          </div>
        </div>

        <div id="ag-cg-row-arc" class="ag-ns-row" data-ag-cg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div id="ag-cg-title-arc" class="ag-ns-row-title" data-i18n="composerGlow.arc.title">光带占比</div>
            <div class="ag-ns-row-desc" data-i18n="composerGlow.arc.desc">彗星光带覆盖周长的比例，仅彗星样式生效，切回时保留原值</div>
          </div>
          <div class="ag-ns-control ag-cg-range-wrap">
            <input type="range" id="ag-cg-arc" class="ag-cg-range" data-ag-cg-slider="arcRatio" min="0.15" max="0.85" step="0.01" value="0.74" aria-labelledby="ag-cg-title-arc" aria-valuetext="74%" />
            <span id="ag-cg-val-arc" class="ag-cg-val">74%</span>
          </div>
        </div>

        <div id="ag-cg-row-line-width" class="ag-ns-row" data-ag-cg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div id="ag-cg-title-line-width" class="ag-ns-row-title" data-i18n="composerGlow.lineWidth.title">灯丝线宽</div>
            <div class="ag-ns-row-desc" data-i18n="composerGlow.lineWidth.desc">输入框边缘高光灯丝芯的粗细，范围 1.0 至 4.0 像素</div>
          </div>
          <div class="ag-ns-control ag-cg-range-wrap">
            <input type="range" id="ag-cg-line-width" class="ag-cg-range" data-ag-cg-slider="lineWidth" min="1.0" max="4.0" step="0.1" value="1.7" aria-labelledby="ag-cg-title-line-width" aria-valuetext="1.7px" />
            <span id="ag-cg-val-line-width" class="ag-cg-val">1.7px</span>
          </div>
        </div>

        <div id="ag-cg-row-intensity" class="ag-ns-row" data-ag-cg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div id="ag-cg-title-intensity" class="ag-ns-row-title" data-i18n="composerGlow.intensity.title">外晕强度</div>
            <div class="ag-ns-row-desc" data-i18n="composerGlow.intensity.desc">控制外围光晕亮度与扩散范围，调低收紧贴边，设为 0 仅保留光线，范围 0.0 至 2.0 倍</div>
          </div>
          <div class="ag-ns-control ag-cg-range-wrap">
            <input type="range" id="ag-cg-intensity" class="ag-cg-range" data-ag-cg-slider="glowIntensity" min="0.0" max="2.0" step="0.02" value="0.92" aria-labelledby="ag-cg-title-intensity" aria-valuetext="0.92x" />
            <span id="ag-cg-val-intensity" class="ag-cg-val">0.92x</span>
          </div>
        </div>

        <div id="ag-cg-row-typing-pulse" class="ag-ns-row is-switch-row" data-ag-cg-switch-row="typingPulse" data-ag-cg-subcontrol-row="true" style="padding:12px 0;">
          <div class="ag-ns-row-text">
            <div id="ag-cg-title-typing-pulse" class="ag-ns-row-title" data-i18n="composerGlow.typingPulse.title">打字微脉冲</div>
            <div class="ag-ns-row-desc" data-i18n="composerGlow.typingPulse.desc">键入内容时为流光叠加轻微提速与柔光呼吸反馈</div>
          </div>
          <div class="ag-ns-control">
            <button type="button" id="ag-cg-sw-typing-pulse" class="ag-ns-switch is-on" role="switch" aria-checked="true" data-ag-cg-switch="typingPulse" aria-labelledby="ag-cg-title-typing-pulse"></button>
          </div>
        </div>

        <div id="ag-cg-row-reset" class="ag-ns-row" data-ag-cg-subcontrol-row="true" style="padding:12px 0 4px;">
          <div class="ag-ns-row-text">
            <div class="ag-ns-row-title" data-i18n="composerGlow.reset.title">恢复默认参数</div>
            <div class="ag-ns-row-desc" data-i18n="composerGlow.reset.desc">仅将输入框流光各项参数恢复为初始默认值，不影响其他插件设置</div>
          </div>
          <div class="ag-ns-control">
            <button type="button" id="ag-cg-btn-reset" class="ag-ns-btn" data-i18n="composerGlow.reset.btn">恢复默认参数</button>
          </div>
        </div>
      </div>
    </div>
  </div>

  <div id="ag-cg-toast" class="ag-ns-toast" role="status" aria-live="polite" hidden></div>
</section>`;
  }

  function initComposerGlowPage(root, handlers) {
    if (!root) return;
    var container = byId(root, 'ag-cg-root') || root;
    if (container.__agCgInitialized) return;
    container.__agCgInitialized = true;

    var onPatch = typeof handlers?.onPatch === 'function' ? handlers.onPatch : function () { };
    var onReset = typeof handlers?.onReset === 'function' ? handlers.onReset : function () { };

    var readCurrentWeightsFromDom = function () {
      var out = {};
      for (var i = 0; i < 4; i++) {
        var k = ['blue', 'green', 'yellow', 'red'][i];
        var inp = byId(root, 'ag-cg-weight-' + k);
        out[k] = inp ? Number(inp.value) : 0;
      }
      return out;
    };

    var swEnabled = byId(root, 'ag-cg-sw-enabled');
    var swDisableHalo = byId(root, 'ag-cg-sw-disable-halo');
    var cgSeqMap = new Map();
    var watchCgPatchRollback = function (ret, seqKey, mySeq, rollback) {
      if (ret && typeof ret.then === 'function') {
        ret.then(function (res) {
          if (res && res.ok === false && cgSeqMap.get(seqKey) === mySeq) rollback();
        }, function () {
          if (cgSeqMap.get(seqKey) === mySeq) rollback();
        });
      } else if (ret && ret.ok === false && cgSeqMap.get(seqKey) === mySeq) {
        rollback();
      }
    };
    var toggleSwitch = function (btn, key) {
      if (!btn || btn.disabled) return;
      var prevVal = btn.getAttribute('aria-checked') === 'true';
      var nextVal = !prevVal;
      var mySeq = (cgSeqMap.get(key) || 0) + 1;
      cgSeqMap.set(key, mySeq);
      btn.classList?.toggle?.('is-on', nextVal);
      btn.setAttribute?.('aria-checked', nextVal ? 'true' : 'false');
      var patch = {};
      patch[key] = nextVal;
      var rollback = function () {
        btn.classList?.toggle?.('is-on', prevVal);
        btn.setAttribute?.('aria-checked', prevVal ? 'true' : 'false');
      };
      var ret;
      try {
        ret = onPatch(patch);
      } catch (err) {
        if (cgSeqMap.get(key) === mySeq) rollback();
        throw err;
      }
      watchCgPatchRollback(ret, key, mySeq, rollback);
    };
    if (swEnabled) {
      swEnabled.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleSwitch(swEnabled, 'enabled');
      });
    }
    if (swDisableHalo) {
      swDisableHalo.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleSwitch(swDisableHalo, 'disableHalo');
      });
    }
    var swTyping = byId(root, 'ag-cg-sw-typing-pulse');
    if (swTyping) {
      swTyping.addEventListener('click', function (e) {
        e.stopPropagation();
        toggleSwitch(swTyping, 'typingPulse');
      });
    }

    var switchRows = root.querySelectorAll ? Array.from(root.querySelectorAll('[data-ag-cg-switch-row]')) : [];
    for (var sr = 0; sr < switchRows.length; sr++) {
      (function (rowEl) {
        rowEl.addEventListener('click', function (e) {
          if (e.target && e.target.closest && e.target.closest('button, input, select')) return;
          var key = rowEl.getAttribute('data-ag-cg-switch-row');
          var btn = key === 'enabled' ? swEnabled : (key === 'disableHalo' ? swDisableHalo : swTyping);
          toggleSwitch(btn, key);
        });
      })(switchRows[sr]);
    }

    var previewStage = byId(root, 'ag-cg-preview-stage');
    var previewShell = byId(root, 'ag-cg-preview-shell');
    var helper = resolveComposerGlowHelper();
    if (previewStage && previewShell && helper && typeof helper.createComposerGlowPreview === 'function') {
      try {
        container.__agCgPreviewCtrl = helper.createComposerGlowPreview(previewStage, previewShell, {
          document: previewStage.ownerDocument || (typeof document !== 'undefined' ? document : null),
          window: (typeof window !== 'undefined' ? window : null)
        });
      } catch {
        container.__agCgPreviewCtrl = null;
      }
    }
    var triggerPreviewSend = function () {
      try { container.__agCgPreviewCtrl?.triggerSendBurst?.(); } catch { }
    };
    var previewSendBtn = byId(root, 'ag-cg-preview-send');
    if (previewSendBtn) previewSendBtn.addEventListener('click', triggerPreviewSend);

    var segGroups = root.querySelectorAll ? Array.from(root.querySelectorAll('[data-ag-cg-seg]')) : [];
    for (var sg = 0; sg < segGroups.length; sg++) {
      (function (groupEl) {
        ensureLiquidGlassSegControl(groupEl);
        var propName = groupEl.getAttribute('data-ag-cg-seg');
        groupEl.addEventListener('keydown', function (e) {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          var k = String(e.key || '');
          if (k !== 'ArrowLeft' && k !== 'ArrowRight' && k !== 'Home' && k !== 'End') return;
          var curBtn = e.target && e.target.closest ? e.target.closest('button[data-val]') : null;
          if (!curBtn || !groupEl.contains(curBtn)) return;
          var enabledBtns = Array.from(groupEl.querySelectorAll('button[data-val]')).filter(function (b) { return b && !b.disabled; });
          var curIdx = enabledBtns.indexOf(curBtn);
          if (curIdx < 0 || enabledBtns.length < 2) return;
          var nextIdx = k === 'Home' ? 0 : (k === 'End' ? enabledBtns.length - 1 : (curIdx + (k === 'ArrowRight' ? 1 : -1) + enabledBtns.length) % enabledBtns.length);
          var nextBtn = enabledBtns[nextIdx];
          if (!nextBtn || nextBtn === curBtn) return;
          e.preventDefault();
          nextBtn.focus({ preventScroll: true });
          nextBtn.click();
        });
        var btns = groupEl.querySelectorAll ? Array.from(groupEl.querySelectorAll('button[data-val]')) : [];
        var syncCgSegVisual = function (targetVal) {
          for (var si = 0; si < btns.length; si++) {
            var isAct = btns[si].getAttribute('data-val') === String(targetVal ?? '');
            btns[si].classList?.toggle?.('is-active', isAct);
            btns[si].setAttribute?.('aria-checked', isAct ? 'true' : 'false');
          }
          groupEl._agGlassPillCtrl?.sync?.({ animate: true });
        };
        for (var bi = 0; bi < btns.length; bi++) {
          (function (btn) {
            btn.addEventListener('click', function () {
              if (btn.disabled) return;
              var val = btn.getAttribute('data-val');
              if (!val) return;
              var prevActiveBtn = btns.find(function (b) { return b.classList?.contains?.('is-active') || b.getAttribute?.('aria-checked') === 'true'; }) || null;
              var prevVal = prevActiveBtn ? prevActiveBtn.getAttribute('data-val') : '';
              if (propName === 'colorPreset') {
                if (val === 'founders-gold' && btn.getAttribute('data-star-locked') === 'true') {
                  var unlockFn = handlers?.onRequestUnlockFoundersGold;
                  if (typeof unlockFn === 'function') {
                    unlockFn({ from: 'composer-glow' });
                  }
                  return;
                }
                var mySeqPreset = (cgSeqMap.get('seg:' + propName) || 0) + 1;
                cgSeqMap.set('seg:' + propName, mySeqPreset);
                syncCgSegVisual(val);
                var helper = resolveComposerGlowHelper();
                var presets = helper?.COMPOSER_GLOW_PRESETS || {
                  video: { blue: 54, green: 18, yellow: 9, red: 19 },
                  cool: { blue: 62, green: 16, yellow: 7, red: 15 },
                  sparkle: { blue: 46, green: 20, yellow: 14, red: 20 },
                  'founders-gold': { blue: 0, green: 8, yellow: 74, red: 18 }
                };
                var pRet;
                if (presets[val]) {
                  for (var pkIdx = 0; pkIdx < 4; pkIdx++) {
                    var pk = ['blue', 'green', 'yellow', 'red'][pkIdx];
                    var wInp = byId(root, 'ag-cg-weight-' + pk);
                    if (wInp) wInp.value = String(presets[val][pk]);
                  }
                  syncSettingsRangeSliders(root);
                  pRet = onPatch({ colorPreset: val, weights: { ...presets[val] } });
                } else if (val === 'custom') {
                  pRet = onPatch({ colorPreset: 'custom', weights: readCurrentWeightsFromDom() });
                }
                watchCgPatchRollback(pRet, 'seg:' + propName, mySeqPreset, function () {
                  if (prevVal) syncCgSegVisual(prevVal);
                });
              } else {
                var mySeqSeg = (cgSeqMap.get('seg:' + propName) || 0) + 1;
                cgSeqMap.set('seg:' + propName, mySeqSeg);
                syncCgSegVisual(val);
                var patch = {};
                patch[propName] = val;
                var segRet = onPatch(patch);
                watchCgPatchRollback(segRet, 'seg:' + propName, mySeqSeg, function () {
                  if (prevVal) syncCgSegVisual(prevVal);
                });
              }
            });
          })(btns[bi]);
        }
      })(segGroups[sg]);
    }

    var advBtn = byId(root, 'ag-cg-toggle-advanced');
    var advBody = byId(root, 'ag-cg-advanced-body');
    var advLbl = byId(root, 'ag-cg-toggle-advanced-label');
    if (advBtn && advBody) {
      advBtn.addEventListener('click', function () {
        var nextOpen = Boolean(advBody.hidden);
        advBody.hidden = !nextOpen;
        advBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        if (advLbl) {
          var expandTxt = advBtn.getAttribute('data-label-expand') || '展开参数';
          var collapseTxt = advBtn.getAttribute('data-label-collapse') || '收起参数';
          advLbl.textContent = nextOpen ? collapseTxt : expandTxt;
        }
      });
    }

    var weightInputs = root.querySelectorAll ? Array.from(root.querySelectorAll('input[data-ag-cg-weight]')) : [];
    for (var wi = 0; wi < weightInputs.length; wi++) {
      (function (inp) {
        var handleWeightInput = function () {
          if (inp.disabled) return;
          var nextWeights = readCurrentWeightsFromDom();
          onPatch({ colorPreset: 'custom', weights: nextWeights });
        };
        inp.addEventListener('input', handleWeightInput);
        inp.addEventListener('change', handleWeightInput);
      })(weightInputs[wi]);
    }

    var speedInp = byId(root, 'ag-cg-speed');
    if (speedInp) {
      var handleSpeedInput = function () {
        if (speedInp.disabled) return;
        var spd = Number(speedInp.value);
        if (!Number.isFinite(spd) || spd <= 0) return;
        var nextPeriod = Math.min(16.0, Math.max(0.8, Math.round((3.8 / spd) * 10) / 10));
        onPatch({ periodSec: nextPeriod });
      };
      speedInp.addEventListener('input', handleSpeedInput);
      speedInp.addEventListener('change', handleSpeedInput);
    }

    var opticalInputs = root.querySelectorAll ? Array.from(root.querySelectorAll('input[data-ag-cg-slider]')) : [];
    for (var oi = 0; oi < opticalInputs.length; oi++) {
      (function (inp) {
        var key = inp.getAttribute('data-ag-cg-slider');
        var handleOptInput = function () {
          if (inp.disabled) return;
          var val = Number(inp.value);
          if (!Number.isFinite(val)) return;
          var patch = {};
          patch[key] = val;
          onPatch(patch);
        };
        inp.addEventListener('input', handleOptInput);
        inp.addEventListener('change', handleOptInput);
      })(opticalInputs[oi]);
    }

    var resetBtn = byId(root, 'ag-cg-btn-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        if (resetBtn.disabled) return;
        onReset();
      });
    }
    syncSettingsRangeSliders(root);
  }

  function renderComposerGlowPage(root, data) {
    if (!root) return;
    var container = byId(root, 'ag-cg-root') || root;
    var cgScrollGuard = captureSettingsScrollGuard(root, container);
    var cfg = normalizeGlowConfigLocal(data?.config || data || {});
    var normW = normalizeGlowWeightsLocal(cfg.weights);
    var disabledAll = !cfg.enabled;
    var isComet = cfg.style === 'comet';

    var swEnabled = byId(root, 'ag-cg-sw-enabled');
    if (swEnabled) {
      swEnabled.setAttribute('aria-checked', cfg.enabled ? 'true' : 'false');
      swEnabled.classList?.toggle?.('is-on', cfg.enabled);
    }

    var swDisableHalo = byId(root, 'ag-cg-sw-disable-halo');
    if (swDisableHalo) {
      swDisableHalo.setAttribute('aria-checked', cfg.disableHalo ? 'true' : 'false');
      swDisableHalo.classList?.toggle?.('is-on', cfg.disableHalo);
      swDisableHalo.disabled = disabledAll;
    }

    var swTyping = byId(root, 'ag-cg-sw-typing-pulse');
    if (swTyping) {
      swTyping.setAttribute('aria-checked', cfg.typingPulse ? 'true' : 'false');
      swTyping.classList?.toggle?.('is-on', cfg.typingPulse);
      swTyping.disabled = disabledAll;
    }

    var subRows = root.querySelectorAll ? Array.from(root.querySelectorAll('[data-ag-cg-subcontrol-row="true"]')) : [];
    for (var rIdx = 0; rIdx < subRows.length; rIdx++) {
      var rowEl = subRows[rIdx];
      rowEl.classList?.toggle?.('ag-cg-section-disabled', disabledAll);
      var swKey = rowEl.getAttribute('data-ag-cg-switch-row');
      if (swKey === 'typingPulse' || swKey === 'disableHalo') {
        rowEl.setAttribute('data-switch-disabled', disabledAll ? 'true' : 'false');
      }
    }

    var starClaimed = Boolean(data?.starBadge?.claimed === true);
    var foundersPresetBtn = byId(root, 'ag-cg-preset-founders-gold');
    if (foundersPresetBtn) {
      foundersPresetBtn.setAttribute('data-star-locked', starClaimed ? 'false' : 'true');
      foundersPresetBtn.classList?.toggle?.('ag-cg-preset-founders-locked', !starClaimed);
      var lblKey = starClaimed ? 'composerGlow.preset.foundersGold' : 'composerGlow.preset.foundersGoldLocked';
      foundersPresetBtn.setAttribute('data-i18n', lblKey);
      foundersPresetBtn.textContent = nsT(lblKey, null, starClaimed ? '✦ Founders Gold' : '✦ Founders Gold · Locked · First 5,000 Stars');
    }

    var syncSeg = function (propName, activeVal) {
      var seg = root.querySelector ? root.querySelector('[data-ag-cg-seg="' + propName + '"]') : null;
      if (!seg) return;
      var btns = seg.querySelectorAll ? Array.from(seg.querySelectorAll('button[data-val]')) : [];
      for (var i = 0; i < btns.length; i++) {
        var b = btns[i];
        var isLockedFounders = propName === 'colorPreset' && b.getAttribute('data-val') === 'founders-gold' && b.getAttribute('data-star-locked') === 'true';
        var isAct = !isLockedFounders && b.getAttribute('data-val') === activeVal;
        b.classList?.toggle?.('is-active', isAct);
        b.setAttribute('aria-checked', isAct ? 'true' : 'false');
        b.disabled = isLockedFounders ? false : disabledAll;
      }
      ensureLiquidGlassSegControl(seg)?.sync?.({ animate: true });
    };
    syncSeg('style', cfg.style);
    syncSeg('trigger', cfg.trigger);
    syncSeg('colorPreset', cfg.colorPreset);

    var specBar = byId(root, 'ag-cg-spectrum-preview');
    if (specBar && specBar.style) {
      specBar.style.background = buildGlowSpectrumCssLocal(cfg.weights, cfg.colorPreset);
    }

    var keys = ['blue', 'green', 'yellow', 'red'];
    for (var kIdx = 0; kIdx < keys.length; kIdx++) {
      var ck = keys[kIdx];
      var inp = byId(root, 'ag-cg-weight-' + ck);
      var pctEl = byId(root, 'ag-cg-pct-' + ck);
      var pctTxt = normW.percents[ck] + '%';
      if (inp) {
        if (root.activeElement !== inp) inp.value = String(cfg.weights[ck]);
        inp.disabled = disabledAll;
        inp.setAttribute('aria-valuetext', pctTxt);
      }
      if (pctEl) pctEl.textContent = pctTxt;
    }

    var speedInp = byId(root, 'ag-cg-speed');
    var speedVal = byId(root, 'ag-cg-val-speed');
    var flowSpeed = Math.round((3.8 / Math.max(0.8, cfg.periodSec)) * 100) / 100;
    var speedTxt = flowSpeed.toFixed(2) + 'x';
    if (speedInp) {
      if (root.activeElement !== speedInp) {
        speedInp.value = String(Math.min(4.0, Math.max(0.25, flowSpeed)));
      }
      speedInp.disabled = disabledAll;
      speedInp.setAttribute('aria-valuetext', speedTxt);
    }
    if (speedVal) speedVal.textContent = speedTxt;

    var periodInp = byId(root, 'ag-cg-period');
    var periodVal = byId(root, 'ag-cg-val-period');
    var periodTxt = cfg.periodSec.toFixed(1) + 's';
    if (periodInp) {
      if (root.activeElement !== periodInp) periodInp.value = String(cfg.periodSec);
      periodInp.disabled = disabledAll;
      periodInp.setAttribute('aria-valuetext', periodTxt);
    }
    if (periodVal) periodVal.textContent = periodTxt;

    var arcRow = byId(root, 'ag-cg-row-arc');
    var arcInp = byId(root, 'ag-cg-arc');
    var arcVal = byId(root, 'ag-cg-val-arc');
    var arcDisabled = disabledAll || !isComet;
    var arcTxt = Math.round(cfg.arcRatio * 100) + '%';
    if (arcRow) arcRow.classList?.toggle?.('ag-cg-section-disabled', arcDisabled);
    if (arcInp) {
      if (root.activeElement !== arcInp) arcInp.value = String(cfg.arcRatio);
      arcInp.disabled = arcDisabled;
      arcInp.setAttribute('aria-valuetext', arcTxt);
    }
    if (arcVal) arcVal.textContent = arcTxt;

    var brightInp = byId(root, 'ag-cg-brightness');
    var brightVal = byId(root, 'ag-cg-val-brightness');
    var brightTxt = cfg.brightness.toFixed(2) + 'x';
    if (brightInp) {
      if (root.activeElement !== brightInp) brightInp.value = String(cfg.brightness);
      brightInp.disabled = disabledAll;
      brightInp.setAttribute('aria-valuetext', brightTxt);
    }
    if (brightVal) brightVal.textContent = brightTxt;

    var sharpInp = byId(root, 'ag-cg-sharpness');
    var sharpVal = byId(root, 'ag-cg-val-sharpness');
    var sharpTxt = Math.round(cfg.sharpness * 100) + '%';
    if (sharpInp) {
      if (root.activeElement !== sharpInp) sharpInp.value = String(cfg.sharpness);
      sharpInp.disabled = disabledAll;
      sharpInp.setAttribute('aria-valuetext', sharpTxt);
    }
    if (sharpVal) sharpVal.textContent = sharpTxt;

    var lwInp = byId(root, 'ag-cg-line-width');
    var lwVal = byId(root, 'ag-cg-val-line-width');
    var lwTxt = cfg.lineWidth.toFixed(1) + 'px';
    if (lwInp) {
      if (root.activeElement !== lwInp) lwInp.value = String(cfg.lineWidth);
      lwInp.disabled = disabledAll;
      lwInp.setAttribute('aria-valuetext', lwTxt);
    }
    if (lwVal) lwVal.textContent = lwTxt;

    var intRow = byId(root, 'ag-cg-row-intensity');
    var intInp = byId(root, 'ag-cg-intensity');
    var intVal = byId(root, 'ag-cg-val-intensity');
    var intDisabled = disabledAll || cfg.disableHalo;
    var intTxt = cfg.glowIntensity.toFixed(2) + 'x';
    if (intRow) intRow.classList?.toggle?.('ag-cg-section-disabled', intDisabled);
    if (intInp) {
      if (root.activeElement !== intInp) intInp.value = String(cfg.glowIntensity);
      intInp.disabled = intDisabled;
      intInp.setAttribute('aria-valuetext', intTxt);
    }
    if (intVal) intVal.textContent = intTxt;
    syncSettingsRangeSliders(root);

    var previewStage = byId(root, 'ag-cg-preview-stage');
    var previewSendBtn = byId(root, 'ag-cg-preview-send');
    var isLightTheme = typeof data?.isLightTheme === 'boolean'
      ? data.isLightTheme
      : (previewStage?.getAttribute?.('data-theme') === 'light');
    if (previewStage) {
      previewStage.setAttribute('data-theme', isLightTheme ? 'light' : 'dark');
    }
    if (previewSendBtn) previewSendBtn.disabled = disabledAll;
    var previewCtrl = container?.__agCgPreviewCtrl || null;
    if (previewCtrl) {
      previewCtrl.setIsLightTheme(isLightTheme);
      previewCtrl.setConfig(cfg);
      if (typeof data?.previewActive === 'boolean') {
        previewCtrl.setActive(data.previewActive);
      }
    }

    var resetBtn = byId(root, 'ag-cg-btn-reset');
    if (resetBtn) resetBtn.disabled = disabledAll;

    var advBtn = byId(root, 'ag-cg-toggle-advanced');
    var advBody = byId(root, 'ag-cg-advanced-body');
    var advLbl = byId(root, 'ag-cg-toggle-advanced-label');
    if (advBtn && data?.labels) {
      if (data.labels.expand) advBtn.setAttribute('data-label-expand', data.labels.expand);
      if (data.labels.collapse) advBtn.setAttribute('data-label-collapse', data.labels.collapse);
      if (advLbl && advBody) {
        advLbl.textContent = advBody.hidden ? (data.labels.expand || advLbl.textContent) : (data.labels.collapse || advLbl.textContent);
      }
    }

    if (data?.toastMessage) {
      var cgToast = byId(root, 'ag-cg-toast');
      if (cgToast) {
        cgToast.textContent = String(data.toastMessage);
        cgToast.hidden = false;
        if (cgToast._agCgToastTimer) clearTimeout(cgToast._agCgToastTimer);
        cgToast._agCgToastTimer = setTimeout(function () { cgToast.hidden = true; }, 2400);
      }
    }
    syncSettingVersionBadges(root, { data: data });
    restoreSettingsScrollGuard(cgScrollGuard);
  }

  var SETTINGS_SUBPAGES = Object.freeze([
    Object.freeze({ id: 'appearance', titleKey: 'ns.cat.appearance.title', descKey: 'ns.cat.appearance.desc', page: 'settings', subpage: 'appearance', itemCount: 6 }),
    Object.freeze({ id: 'topbar', titleKey: 'ns.cat.topbar.title', descKey: 'ns.cat.topbar.desc', page: 'settings', subpage: 'topbar', itemCount: 5 }),
    Object.freeze({ id: 'session', titleKey: 'ns.cat.session.title', descKey: 'ns.cat.session.desc', page: 'settings', subpage: 'session', itemCount: 9 }),
    Object.freeze({ id: 'bottombar', titleKey: 'ns.cat.bottombar.title', descKey: 'ns.cat.bottombar.desc', page: 'settings', subpage: 'bottombar', itemCount: 7 }),
    Object.freeze({ id: 'accounts', titleKey: 'ns.cat.accounts.title', descKey: 'ns.cat.accounts.desc', page: 'settings', subpage: 'accounts', itemCount: 4 }),
    Object.freeze({ id: 'compaction', titleKey: 'ns.cat.compaction.title', descKey: 'ns.cat.compaction.desc', page: 'settings', subpage: 'compaction', itemCount: 5 }),
    Object.freeze({ id: 'models', titleKey: 'ns.cat.models.title', descKey: 'ns.cat.models.desc', page: 'models', subpage: null, itemCount: 6 }),
    Object.freeze({ id: 'glow', titleKey: 'ns.cat.glow.title', descKey: 'ns.cat.glow.desc', page: 'composer-glow', subpage: null, itemCount: 15 }),
    Object.freeze({ id: 'network', titleKey: 'ns.cat.network.title', descKey: 'ns.cat.network.desc', page: 'settings', subpage: 'network', itemCount: 2 }),
    Object.freeze({ id: 'updates', titleKey: 'ns.cat.updates.title', descKey: 'ns.cat.updates.desc', page: 'settings', subpage: 'updates', itemCount: 7 })
  ]);

  var LEGACY_SECTION_ROUTE_MAP = Object.freeze({
    'appearance': { page: 'settings', subpage: 'appearance', targetId: 'ag-ns-sec-appearance' },
    'star-badge': { page: 'settings', subpage: 'appearance', targetId: 'ag-ns-star-badge-card' },
    'ag-ns-star-badge-card': { page: 'settings', subpage: 'appearance', targetId: 'ag-ns-star-badge-card' },
    'ui-slim-prefs-card': { page: 'settings', subpage: 'appearance', targetId: 'ag-ns-sec-appearance' },
    'ag-ns-sec-appearance': { page: 'settings', subpage: 'appearance', targetId: 'ag-ns-sec-appearance' },
    'colors': { page: 'settings', subpage: 'appearance', targetId: 'ag-ns-colors-body', expandTarget: 'colors-drawer' },
    'ag-ns-colors-body': { page: 'settings', subpage: 'appearance', targetId: 'ag-ns-colors-body', expandTarget: 'colors-drawer' },
    'client-brand-lang-card': { page: 'settings', subpage: 'appearance', targetId: 'ag-ns-sec-i18n' },
    'ag-ns-sec-i18n': { page: 'settings', subpage: 'appearance', targetId: 'ag-ns-sec-i18n' },
    'topbar': { page: 'settings', subpage: 'topbar', targetId: 'ag-ns-sec-topbar' },
    'ag-ns-sec-topbar': { page: 'settings', subpage: 'topbar', targetId: 'ag-ns-sec-topbar' },
    'ag-ns-sec-floating': { page: 'settings', subpage: 'topbar', targetId: 'ag-ns-sec-floating' },
    'session': { page: 'settings', subpage: 'session', targetId: 'ag-ns-sec-session' },
    'ag-ns-sec-session': { page: 'settings', subpage: 'session', targetId: 'ag-ns-sec-session' },
    'ag-ns-sec-experimental': { page: 'settings', subpage: 'session', targetId: 'ag-ns-sec-experimental' },
    'bottombar': { page: 'settings', subpage: 'bottombar', targetId: 'ag-ns-sec-bottombar' },
    'ag-ns-sec-bottombar': { page: 'settings', subpage: 'bottombar', targetId: 'ag-ns-sec-bottombar' },
    'ctx-prefs-group-display': { page: 'settings', subpage: 'bottombar', targetId: 'ag-ns-sec-interaction' },
    'ag-ns-sec-interaction': { page: 'settings', subpage: 'bottombar', targetId: 'ag-ns-sec-interaction' },
    'accounts': { page: 'settings', subpage: 'accounts', targetId: 'ag-ns-sec-quota-prefs' },
    'budget': { page: 'profile-billing', subpage: null, targetId: 'direct-tier-trigger', focusField: 'tier' },
    'settings-billing-card': { page: 'profile-billing', subpage: null, targetId: 'direct-tier-trigger', focusField: 'tier' },
    'ag-ns-sec-billing': { page: 'profile-billing', subpage: null, targetId: 'direct-tier-trigger', focusField: 'tier' },
    'ag-ns-sec-quota-prefs': { page: 'settings', subpage: 'accounts', targetId: 'ag-ns-sec-quota-prefs' },
    'compaction': { page: 'settings', subpage: 'compaction', targetId: 'ag-ns-sec-enhance' },
    'rehydrate-hook-card': { page: 'settings', subpage: 'compaction', targetId: 'ag-ns-sec-enhance' },
    'ag-ns-sec-enhance': { page: 'settings', subpage: 'compaction', targetId: 'ag-ns-sec-enhance' },
    'models': { page: 'models', subpage: null, targetId: 'ag-md-root' },
    'settings-models-card': { page: 'models', subpage: null, targetId: 'ag-md-root' },
    'pane-ctx-models': { page: 'models', subpage: null, targetId: 'ag-md-root' },
    'glow': { page: 'composer-glow', subpage: null, targetId: 'ag-cg-root' },
    'composer-glow': { page: 'composer-glow', subpage: null, targetId: 'ag-cg-root' },
    'network': { page: 'settings', subpage: 'network', targetId: 'ag-ns-sec-proxy' },
    'proxy-notun-drawer': { page: 'settings', subpage: 'network', targetId: 'ag-ns-sec-proxy' },
    'ag-ns-sec-proxy': { page: 'settings', subpage: 'network', targetId: 'ag-ns-sec-proxy' },
    'updates': { page: 'settings', subpage: 'updates', targetId: 'ag-ns-sec-update' },
    'settings-about-update-card': { page: 'settings', subpage: 'updates', targetId: 'ag-ns-sec-update' },
    'ag-ns-sec-update': { page: 'settings', subpage: 'updates', targetId: 'ag-ns-sec-update' },
    // @ag-ide-exclude-start:config-backup-sync
    'config-sync': { page: 'settings', subpage: 'updates', targetId: 'ag-ns-sec-config-sync' },
    'settings-config-sync-card': { page: 'settings', subpage: 'updates', targetId: 'ag-ns-sec-config-sync' },
    'ag-ns-sec-config-sync': { page: 'settings', subpage: 'updates', targetId: 'ag-ns-sec-config-sync' },
    'remote-mcp': { page: 'settings', subpage: 'updates', targetId: 'ag-cbs-remote-mcp-card' },
    // @ag-ide-exclude-end:config-backup-sync
    'settings-diag-card': { page: 'settings', subpage: 'updates', targetId: 'ag-ns-sec-data' },
    'ag-ns-sec-data': { page: 'settings', subpage: 'updates', targetId: 'ag-ns-sec-data' },
    'settings-accounts-card': { page: 'settings', subpage: 'accounts', targetId: 'ag-ns-sec-quota-prefs' },
    'ag-ns-sec-accounts': { page: 'accounts', subpage: null, targetId: 'ag-ns-sec-accounts', expandTarget: 'ac-rules-details' },
    'settings-quota-policy-card': { page: 'accounts', subpage: null, targetId: 'ag-ac-sec-quota-policy' }
  });

  function resolveSubpageForSection(sectionOrTargetId) {
    if (!sectionOrTargetId) return null;
    var key = String(sectionOrTargetId).trim();
    if (!key) return null;
    if (LEGACY_SECTION_ROUTE_MAP[key]) {
      return Object.assign({}, LEGACY_SECTION_ROUTE_MAP[key]);
    }
    if (key.indexOf('ag-cg-') === 0) return { page: 'composer-glow', subpage: null, targetId: key };
    if (key.indexOf('ag-md-') === 0) return { page: 'models', subpage: null, targetId: key };
    if (key.indexOf('ag-cp-') === 0) return { page: 'compaction', subpage: null, targetId: key };
    if (key.indexOf('ag-ac-') === 0) return { page: 'accounts', subpage: null, targetId: key };
    return null;
  }

  var FLAT_TAB_IDS = Object.freeze(['panel', 'sidebar', 'visual', 'kernel', 'about']);
  var LEGACY_SUBPAGE_TO_FLAT_TAB = Object.freeze({
    panel: 'panel',
    topbar: 'panel',
    sidebar: 'sidebar',
    session: 'sidebar',
    bottombar: 'sidebar',
    accounts: 'sidebar',
    visual: 'visual',
    glow: 'visual',
    'composer-glow': 'visual',
    kernel: 'kernel',
    compaction: 'kernel',
    network: 'kernel',
    about: 'about',
    appearance: 'about',
    updates: 'about'
  });

  function resolveFlatTabForSettings(root, rawSubpage, targetId) {
    if (targetId && root) {
      var targetEl = byId(root, targetId);
      var groupEl = targetEl && targetEl.closest ? targetEl.closest('[data-ag-ns-flat-tab]') : null;
      var groupTab = groupEl && groupEl.getAttribute ? groupEl.getAttribute('data-ag-ns-flat-tab') : null;
      if (groupTab && FLAT_TAB_IDS.indexOf(groupTab) !== -1) return groupTab;
    }
    var key = String(rawSubpage || '').trim().toLowerCase();
    if (LEGACY_SUBPAGE_TO_FLAT_TAB[key]) return LEGACY_SUBPAGE_TO_FLAT_TAB[key];
    return 'panel';
  }

  function setContextSettingsView(root, opts) {
    var container = byId(root, 'ag-ns-root');
    if (!container) return { view: 'flat', subpage: 'panel' };
    var o = opts || {};
    var prevActive = container.getAttribute('data-ag-ns-flat-active') || 'panel';
    var nextFlatTab = (o.subpage || o.targetId)
      ? resolveFlatTabForSettings(root, o.subpage, o.targetId)
      : (o.view === 'hub' ? 'panel' : (FLAT_TAB_IDS.indexOf(prevActive) !== -1 ? prevActive : 'panel'));

    var prevIdx = FLAT_TAB_IDS.indexOf(prevActive);
    var nextIdx = FLAT_TAB_IDS.indexOf(nextFlatTab);
    var slideDir = (prevActive !== nextFlatTab && prevIdx !== -1 && nextIdx !== -1)
      ? (nextIdx > prevIdx ? 'right' : 'left')
      : '';

    container.setAttribute('data-ag-ns-view', 'flat');
    container.setAttribute('data-ag-ns-active-subpage', nextFlatTab);
    container.setAttribute('data-ag-ns-flat-active', nextFlatTab);
    if (slideDir) container.setAttribute('data-slide-dir', slideDir);
    if (pendingSettingsFocus.get(container)?.tab !== nextFlatTab) pendingSettingsFocus.delete(container);

    var headerHub = byId(root, 'ag-ns-header-hub');
    var hubEl = byId(root, 'ag-ns-hub');
    var subBar = byId(root, 'ag-ns-subpage-bar');
    if (headerHub) headerHub.hidden = false;
    if (hubEl) hubEl.hidden = true;
    if (subBar) subBar.hidden = true;

    var tabBtns = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-flat-trigger]') : [];
    for (var ti = 0; ti < tabBtns.length; ti++) {
      var btn = tabBtns[ti];
      var tid = btn.getAttribute('data-ag-ns-flat-trigger');
      var isAct = (tid === nextFlatTab);
      btn.classList?.toggle?.('is-active', isAct);
      btn.tabIndex = isAct ? 0 : -1;
      btn.setAttribute?.('aria-selected', isAct ? 'true' : 'false');
    }

    var groups = container.querySelectorAll ? container.querySelectorAll('[data-ag-ns-flat-tab], [data-ag-ns-subpage]') : [];
    for (var i = 0; i < groups.length; i++) {
      var g = groups[i];
      var gFlat = g.getAttribute('data-ag-ns-flat-tab') || LEGACY_SUBPAGE_TO_FLAT_TAB[g.getAttribute('data-ag-ns-subpage') || ''] || 'panel';
      var shouldHide = (gFlat !== nextFlatTab);
      if (g.hidden !== shouldHide) g.hidden = shouldHide;
      if (!shouldHide && slideDir) {
        g.setAttribute?.('data-slide-dir', slideDir);
      } else if (shouldHide) {
        g.removeAttribute?.('data-slide-dir');
      }
    }

    var flatTabsEl = byId(root, 'ag-ns-flat-tabs');
    if (flatTabsEl) {
      var flatPillCtrl = bindLiquidGlassPillTabs(flatTabsEl, {
        itemSelector: '.ag-ns-flat-tab',
        pillClass: 'ag-ns-glass-pill',
        readyTrackClass: 'has-glass-pill'
      });
      if (flatPillCtrl && typeof flatPillCtrl.sync === 'function') {
        flatPillCtrl.sync({ animate: true });
      }
    }

    var visibleSegs = container.querySelectorAll ? container.querySelectorAll('.ag-ns-seg') : [];
    for (var vs = 0; vs < visibleSegs.length; vs++) {
      var segEl = visibleSegs[vs];
      var segCtrl = ensureLiquidGlassSegControl(segEl);
      if (segCtrl && typeof segCtrl.sync === 'function') {
        segCtrl.sync({ animate: false });
      }
    }

    return { view: 'flat', subpage: nextFlatTab };
  }

  var SEARCH_EXTRA_COPY = Object.freeze({
    'zh-CN': Object.freeze({
      refreshAll: '刷新全部账号',
      switchBest: '切换到余量充足账号'
    }),
    'zh-TW': Object.freeze({
      refreshAll: '重新整理全部帳號',
      switchBest: '切換至餘量充足帳號'
    }),
    en: Object.freeze({
      refreshAll: 'Refresh All Accounts',
      switchBest: 'Switch to Highest Quota'
    })
  });

  function resolveSearchLangBucket(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return globalThis.__AG_NORMALIZE_PANEL_LANG__(lang);
    }
    var raw = String(lang || 'zh-CN').toLowerCase();
    if (raw.indexOf('zh-tw') !== -1 || raw.indexOf('zh-hk') !== -1 || raw.indexOf('zh-mo') !== -1 || raw.indexOf('hant') !== -1) return 'zh-TW';
    if (raw.indexOf('en') === 0) return 'en';
    return 'zh-CN';
  }

  function resolveSearchExtraCopy(lang) {
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_LOCALIZE_DICT__ === 'function') {
      return globalThis.__AG_LOCALIZE_DICT__(lang, SEARCH_EXTRA_COPY, 'searchExtra');
    }
    var bucket = resolveSearchLangBucket(lang);
    return SEARCH_EXTRA_COPY[bucket] || SEARCH_EXTRA_COPY['zh-CN'];
  }

  var SETTINGS_SEARCH_INDEX_CACHE_MAX = 8;
  var _settingsSearchIndexCache = new Map();
  var _settingsSearchIndexCacheStats = {
    hits: 0,
    misses: 0,
    evictions: 0
  };

  function normalizeSearchCacheLangKey(lang) {
    if (lang === undefined || lang === null || String(lang).trim() === '') return 'default';
    if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_NORMALIZE_PANEL_LANG__ === 'function') {
      return String(globalThis.__AG_NORMALIZE_PANEL_LANG__(lang) || lang).trim().toLowerCase();
    }
    return String(lang).trim().toLowerCase();
  }

  function getPluginSettingsSearchIndexCacheStats() {
    return {
      size: _settingsSearchIndexCache.size,
      maxEntries: SETTINGS_SEARCH_INDEX_CACHE_MAX,
      hits: _settingsSearchIndexCacheStats.hits,
      misses: _settingsSearchIndexCacheStats.misses,
      evictions: _settingsSearchIndexCacheStats.evictions,
      keys: Array.from(_settingsSearchIndexCache.keys())
    };
  }

  function clearPluginSettingsSearchIndexCacheForTest() {
    _settingsSearchIndexCache.clear();
    _settingsSearchIndexCacheStats.hits = 0;
    _settingsSearchIndexCacheStats.misses = 0;
    _settingsSearchIndexCacheStats.evictions = 0;
  }

  function buildPluginSettingsSearchIndex(ctx) {
    var opts = ctx || {};
    var hasCustomTranslator = typeof opts.t === 'function';
    var tr = hasCustomTranslator ? opts.t : function (k) { return k; };
    var langCacheKey = normalizeSearchCacheLangKey(opts.lang);
    var caps = opts.capabilities || {};
    var tfxHelperForSearch = resolveTypingPredictionFxHelper();
    var dbgHelperForSearch = resolveDynamicBgHelper();
    var capKey = [
      caps.toolsAvailable === true ? 1 : 0,
      caps.profileHomeEnabled !== false ? 1 : 0,
      caps.inlineMediaAvailable !== false ? 1 : 0,
      caps.desktopUiTogglesAvailable !== false ? 1 : 0,
      caps.questionNavCapsuleAvailable !== false ? 1 : 0,
      tfxHelperForSearch && typeof tfxHelperForSearch.buildTypingPredictionSearchEntries === 'function' ? 1 : 0,
      dbgHelperForSearch && typeof dbgHelperForSearch.buildDynamicBgSearchEntries === 'function' ? 1 : 0,
      hasCustomTranslator ? 1 : 0
    ].join(':');
    var useCache = opts.bypassCache !== true && opts.forceRefresh !== true;
    var computedProbe = null;

    if (useCache) {
      var cached = _settingsSearchIndexCache.get(langCacheKey);
      if (cached && cached.capKey === capKey) {
        if (cached.trRef === opts.t && (langCacheKey !== 'default' || !hasCustomTranslator)) {
          _settingsSearchIndexCache.delete(langCacheKey);
          _settingsSearchIndexCache.set(langCacheKey, cached);
          _settingsSearchIndexCacheStats.hits += 1;
          return cached.entries;
        }
        computedProbe = hasCustomTranslator
          ? [tr('hostSettings.navLabel'), tr('ns.panelLang.title'), tr('ns.qProbe.pools'), tr('personalInstructions.title')].join('\x1f')
          : 'no-t';
        if (cached.probe === computedProbe) {
          cached.trRef = opts.t;
          _settingsSearchIndexCache.delete(langCacheKey);
          _settingsSearchIndexCache.set(langCacheKey, cached);
          _settingsSearchIndexCacheStats.hits += 1;
          return cached.entries;
        }
      }
    }

    _settingsSearchIndexCacheStats.misses += 1;
    if (computedProbe === null) {
      computedProbe = hasCustomTranslator
        ? [tr('hostSettings.navLabel'), tr('ns.panelLang.title'), tr('ns.qProbe.pools'), tr('personalInstructions.title')].join('\x1f')
        : 'no-t';
    }
    var langBucket = resolveSearchLangBucket(opts.lang);
    var extra = resolveLocalExtraCopy(langBucket);
    var extraSearch = resolveSearchExtraCopy(langBucket);

    var tx = function (key, fallback) {
      var v = tr(key);
      return (v && v !== key) ? String(v) : String(fallback || key);
    };

    var BRAND = tx('hostSettings.navLabel', 'Context Viewer');
    var acSidebarPath = tx('ns.path.hostSidebarAccounts', '设置 › 账号与额度');
    var BRAND_ALIASES = ['Context Viewer', 'Context Meter', 'context viewer', 'context meter', 'acm', '插件设置'];

    var catTitle = function (catId) {
      for (var i = 0; i < SETTINGS_SUBPAGES.length; i++) {
        if (SETTINGS_SUBPAGES[i].id === catId) {
          return tx(SETTINGS_SUBPAGES[i].titleKey, catId);
        }
      }
      return catId;
    };

    var mkPath = function (sectionTitle) {
      return sectionTitle ? (BRAND + ' \u203a ' + sectionTitle) : BRAND;
    };

    var items = [];
    var add = function (def) {
      var sectionTitle = def.sectionTitle || (def.subpage ? catTitle(def.subpage) : '');
      var pathStr = def.path !== undefined
        ? def.path
        : (def.page === 'accounts' && acSidebarPath ? acSidebarPath : mkPath(sectionTitle));
      var kws = BRAND_ALIASES.slice();
      if (sectionTitle) kws.push(sectionTitle);
      if (Array.isArray(def.keywords)) {
        for (var i = 0; i < def.keywords.length; i++) {
          if (def.keywords[i]) kws.push(String(def.keywords[i]));
        }
      }
      var labelStr = String(def.label || '');
      var descStr = def.description ? String(def.description) : '';
      var catTitleStr = sectionTitle || BRAND;
      var entryObj = {
        id: def.id,
        label: labelStr,
        description: descStr,
        path: pathStr,
        categoryTitle: catTitleStr,
        page: def.page || 'settings',
        subpage: def.subpage || null,
        targetId: def.targetId || null,
        targetSelector: def.targetSelector || null,
        expandTarget: def.expandTarget || null,
        focusField: def.focusField || null,
        requiresProfileHome: Boolean(def.requiresProfileHome),
        keywords: kws
      };
      Object.defineProperties(entryObj, {
        _rawLabel: { value: labelStr, enumerable: false, configurable: true },
        _labelLow: { value: labelStr.toLowerCase(), enumerable: false, configurable: true },
        _metaLow: {
          value: [pathStr || '', catTitleStr, descStr, kws.join(' ')].join(' ').toLowerCase(),
          enumerable: false,
          configurable: true
        }
      });
      items.push(entryObj);
    };

    add({
      id: 'category.root',
      label: BRAND,
      description: tx('hostSettings.subtitle', ''),
      path: BRAND,
      page: 'settings',
      subpage: null,
      targetId: 'ag-ns-root',
      keywords: ['Context Viewer', 'Context Meter', '首页', '分类', '目录', 'settings', 'hub']
    });
    for (var ci = 0; ci < SETTINGS_SUBPAGES.length; ci++) {
      var cat = SETTINGS_SUBPAGES[ci];
      if (cat.id === 'glow' || cat.id === 'models') continue;
      var catLbl = tx(cat.titleKey, cat.id);
      add({
        id: 'category.' + cat.id,
        label: catLbl,
        description: tx(cat.descKey, ''),
        path: cat.id === 'accounts' ? mkPath(catLbl) : BRAND,
        page: cat.page,
        subpage: cat.subpage,
        targetId: 'ag-ns-root',
        keywords: [cat.id, catLbl, tx(cat.descKey, '')]
      });
    }

    add({
      id: 'appearance.themeMode',
      label: tx('ns.themeMode.title', '插件与客户端主题'),
      description: tx('ns.themeMode.desc', ''),
      subpage: 'appearance',
      targetId: 'ag-ns-row-theme-mode',
      keywords: ['theme', 'dark', 'light', 'auto', '深色', '浅色', '暗色', '亮色', '跟随宿主', '主题', '日月']
    });
    add({
      id: 'appearance.founderGoldTheme',
      label: tx('starBadge.theme.rowTitle', '流光黑金限定外观'),
      description: tx('starBadge.theme.rowDescLocked', ''),
      subpage: 'appearance',
      targetId: 'ag-ns-row-founder-gold-theme',
      keywords: ['gold', 'founder', 'star', 'badge', 'nameplate', '黑金', '流光金', '铭牌', '限定外观', '主题']
    });
    add({
      id: 'appearance.starHeaderPrompt',
      label: tx('starBadge.card.showHeaderPromptTitle', '顶栏显示 GitHub 点赞提示'),
      description: tx('starBadge.card.showHeaderPromptDesc', ''),
      subpage: 'appearance',
      targetId: 'ag-star-row-header-prompt',
      keywords: ['star', 'github', 'badge', 'prompt', 'header', 'hide', 'dismiss', '顶栏', '点赞', '星标', '提示', '隐藏', '胶囊']
    });
    add({
      id: 'appearance.cliIconColorMode',
      label: extra.cliColorTitle,
      description: extra.cliColorDesc,
      subpage: 'appearance',
      targetId: 'ag-ns-row-cli-icon-color',
      keywords: ['cli', 'icon', 'color', '终端图标', '强调色', '单色', '自定义颜色', '配色']
    });
    add({
      id: 'appearance.customColors',
      label: tx('ns.colors.title', '指标与背景颜色自定义'),
      description: tx('ns.colors.desc', ''),
      subpage: 'appearance',
      targetId: 'ag-ns-row-custom-colors',
      expandTarget: 'colors-drawer',
      keywords: ['color', 'palette', '色值', '配色', '自定义颜色', '调色板', 'Token']
    });
    var colorItems = [
      { key: 'panelBg', i18n: 'ns.colors.panelBg', fb: '面板背景', kw: ['panel bg', 'background', 'surface', '背景色'] },
      { key: 'ringUsed', i18n: 'settings.colors.ringUsed', fb: '圆环已用部分', kw: ['ring used', '圆环', '进度条'] },
      { key: 'ringTrack', i18n: 'settings.colors.ringTrack', fb: '圆环轨道', kw: ['ring track', '圆环底色', '轨道'] },
      { key: 'contextText', i18n: 'settings.colors.contextText', fb: '上下文用量文字', kw: ['context text', '文字颜色', '上下文'] },
      { key: 'speedText', i18n: 'settings.colors.speedText', fb: '输出速度', kw: ['speed color', 'tok/s', '速率颜色'] },
      { key: 'tokenTotal', i18n: 'settings.colors.tokenTotal', fb: '累计 token 用量', kw: ['token total', 'Token', '累计用量颜色'] },
      { key: 'tokenAccent', i18n: 'settings.colors.tokenAccent', fb: '其他 token 指标', kw: ['token accent', 'Token', '指标颜色'] }
    ];
    for (var kIdx = 0; kIdx < colorItems.length; kIdx++) {
      var ciItem = colorItems[kIdx];
      add({
        id: 'appearance.color.' + ciItem.key,
        label: tx(ciItem.i18n, ciItem.fb),
        description: tx('ns.colors.title', '指标与背景颜色自定义'),
        subpage: 'appearance',
        targetId: 'ag-ns-colors-body',
        targetSelector: '[data-ag-ns-color-pick="' + ciItem.key + '"]',
        expandTarget: 'colors-drawer',
        keywords: ['颜色', '色值', 'color'].concat(ciItem.kw)
      });
    }
    add({
      id: 'appearance.color.resetAll',
      label: tx('settings.colors.resetAll', '全部恢复跟随主题'),
      description: tx('ns.colors.title', '指标与背景颜色自定义'),
      subpage: 'appearance',
      targetId: 'ag-ns-reset-colors',
      expandTarget: 'colors-drawer',
      keywords: ['reset colors', '重置颜色', '恢复默认颜色', '跟随主题']
    });
    if (tfxHelperForSearch && typeof tfxHelperForSearch.buildTypingPredictionSearchEntries === 'function') {
      var tfxEntries = tfxHelperForSearch.buildTypingPredictionSearchEntries({
        tx: tx,
        sectionTitle: tx('typingPredictionFx.group.title', '打字预测光效')
      });
      for (var tfi = 0; tfi < tfxEntries.length; tfi++) {
        add(tfxEntries[tfi]);
      }
    }
    if (dbgHelperForSearch && typeof dbgHelperForSearch.buildDynamicBgSearchEntries === 'function') {
      var dbgEntries = dbgHelperForSearch.buildDynamicBgSearchEntries({
        tx: tx,
        sectionTitle: tx('dynamicBg.group.title', '动态光学背景')
      });
      for (var dbi = 0; dbi < dbgEntries.length; dbi++) {
        add(dbgEntries[dbi]);
      }
    }
    add({
      id: 'appearance.clientLanguage',
      label: tx('ns.clientLang.title', 'Antigravity 客户端界面语言'),
      description: tx('settings.clientLang.applyRestart', '应用并重启'),
      subpage: 'appearance',
      targetId: 'ag-ns-row-client-lang',
      keywords: ['language', 'i18n', '汉化', '中文', 'English', '客户端语言', '界面语言']
    });
    add({
      id: 'appearance.workStepsTranslateEnabled',
      label: tx('ns.workStepsI18n.title', '实时工作步骤与思考过程汉化'),
      description: tx('ns.workStepsI18n.desc', ''),
      subpage: 'appearance',
      targetId: 'ag-ns-row-work-steps-i18n',
      keywords: ['work steps', 'thought', 'thinking', 'running', 'ran', 'translate', 'i18n', '工作步骤', '思考过程', '思考碎碎念', '汉化', '实时翻译']
    });
    add({
      id: 'appearance.showTopbarThemeSwitch',
      label: extra.showTopbarThemeSwitchTitle,
      description: extra.showTopbarThemeSwitchDesc,
      subpage: 'appearance',
      targetId: 'ag-ns-row-show-topbar-theme-switch',
      keywords: ['theme', 'light', 'dark', 'topbar', 'tabs', '明暗', '主题切换', '深浅', '左上角', '隐藏']
    });
    add({
      id: 'appearance.brandTitle',
      label: tx('ns.brand.title', '左上角品牌文字显示'),
      description: tx('ns.brand.desc', ''),
      subpage: 'appearance',
      targetId: 'ag-ns-row-brand-title',
      keywords: ['brand', 'Antigravity', '反重力', '品牌', '标题隐藏', '左上角']
    });
    add({
      id: 'appearance.panelLanguage',
      label: tx('ns.panelLang.title', '插件面板语言'),
      description: tx('ns.panelLang.desc', ''),
      subpage: 'appearance',
      targetId: 'ag-ns-row-panel-lang',
      keywords: [
        'panel language', 'language', '语言', '面板语言', '語言', '言語', '언어', 'idioma', 'langue', 'Sprache', 'Язык', 'Мова', 'اللغة', 'भाषा', 'Bahasa', 'Ngôn ngữ', 'ภาษา', 'Dil', 'Taal', 'Język', 'Språk',
        '简体中文', '繁體中文', 'English', '日本語', '한국어', 'Español', 'Français', 'Deutsch', 'Português', 'Italiano', 'Русский', 'Українська', 'العربية', 'हिन्दी', 'Bahasa Indonesia', 'Tiếng Việt', 'ไทย', 'Türkçe', 'Nederlands', 'Polski', 'Norsk bokmål', 'Norsk', 'Norwegian'
      ]
    });
    var verTagSearchCopy = resolveSettingVersionTagCopy(opts.lang);
    add({
      id: 'appearance.showSettingVersionTags',
      label: verTagSearchCopy.title,
      description: verTagSearchCopy.desc,
      subpage: 'appearance',
      targetId: 'ag-ns-row-show-setting-version-tags',
      keywords: ['version', 'tag', 'badge', 'new', 'since', 'introduced', '版本', '版本号', '版本标签', '引入版本', '新功能', '微标']
    });

    add({
      id: 'topbar.mainCapsuleEnabled',
      label: extra.mainCapsuleTitle,
      description: extra.mainCapsuleDesc,
      subpage: 'topbar',
      targetId: 'ag-ns-row-topbar-usage-style',
      keywords: ['capsule', '5-slot', '五槽位', '顶栏胶囊', '主窗胶囊', 'IDE']
    });
    add({
      id: 'topbar.topbarUsageStyle',
      label: extra.topbarUsageStyleTitle,
      description: extra.topbarUsageStyleDesc,
      subpage: 'topbar',
      targetId: 'ag-ns-row-topbar-usage-style',
      keywords: ['topbar style', 'classic', '经典数字条', '五槽位胶囊', '右上角', '用量呈现', '隐藏']
    });
    add({
      id: 'topbar.capsuleMetricFontSize',
      label: tx('ns.capsuleFontSize.title', '五槽位胶囊读数字号'),
      description: tx('ns.capsuleFontSize.desc', ''),
      subpage: 'topbar',
      targetId: 'ag-ns-row-capsule-metric-font-size',
      keywords: ['TTFT', '首字延迟', '首字等待时间', 'tok/s', 'font size', 'pixel', '字号', '像素', '胶囊字号', '读数字号']
    });
    add({
      id: 'topbar.radialTopbar',
      label: tx('settings.radial.topbar.title', '顶栏径向展开'),
      description: tx('ns.radialTopbar.desc', ''),
      subpage: 'topbar',
      targetId: 'ag-ns-row-radial-topbar',
      keywords: ['radial', 'topbar', '扇形', '圆环', '径向']
    });
    if (caps.desktopUiTogglesAvailable !== false) {
      add({
        id: 'topbar.classicTopbarShowQuota',
        label: extra.classicTopbarShowQuotaTitle,
        description: extra.classicTopbarShowQuotaDesc,
        subpage: 'topbar',
        targetId: 'ag-ns-row-classic-topbar-show-quota',
        keywords: ['classic', 'topbar', 'quota', 'ring', '经典顶栏', '额度环', '隐藏']
      });
      add({
        id: 'topbar.classicTopbarShowContext',
        label: extra.classicTopbarShowContextTitle,
        description: extra.classicTopbarShowContextDesc,
        subpage: 'topbar',
        targetId: 'ag-ns-row-classic-topbar-show-context',
        keywords: ['classic', 'topbar', 'context', 'ring', '经典顶栏', '上下文环', '隐藏']
      });
      add({
        id: 'topbar.classicTopbarShowSpeed',
        label: extra.classicTopbarShowSpeedTitle,
        description: extra.classicTopbarShowSpeedDesc,
        subpage: 'topbar',
        targetId: 'ag-ns-row-classic-topbar-show-speed',
        keywords: ['classic', 'topbar', 'speed', 'tok/s', '经典顶栏', '生成速率', '输出速度', '隐藏']
      });
      add({
        id: 'topbar.classicTopbarShowTokens',
        label: extra.classicTopbarShowTokensTitle,
        description: extra.classicTopbarShowTokensDesc,
        subpage: 'topbar',
        targetId: 'ag-ns-row-classic-topbar-show-tokens',
        keywords: ['classic', 'topbar', 'tokens', 'total', '经典顶栏', '累计 Token', '总量', '隐藏']
      });
      add({
        id: 'topbar.classicTopbarShowCli',
        label: extra.classicTopbarShowCliTitle,
        description: extra.classicTopbarShowCliDesc,
        subpage: 'topbar',
        targetId: 'ag-ns-row-classic-topbar-show-cli',
        keywords: ['classic', 'topbar', 'cli', 'terminal', '经典顶栏', 'CLI 入口', '终端', '隐藏']
      });
      add({
        id: 'topbar.topbarOverviewModeToggleEnabled',
        label: extra.topbarOverviewModeToggleTitle,
        description: extra.topbarOverviewModeToggleDesc,
        subpage: 'topbar',
        targetId: 'ag-ns-row-topbar-overview-mode-toggle-enabled',
        keywords: ['topbar', 'overview', 'compact', 'full', 'mode toggle', '顶栏', '精简模式', '完整模式', '切换图标', '隐藏']
      });
      add({
        id: 'topbar.topbarStorageBadgeEnabled',
        label: extra.topbarStorageBadgeTitle,
        description: extra.topbarStorageBadgeDesc,
        subpage: 'topbar',
        targetId: 'ag-ns-row-topbar-storage-badge-enabled',
        keywords: ['topbar', 'storage', 'disk', 'size', 'MB', '顶栏', '存储占用', '磁盘占用', '隐藏']
      });
    }
    add({
      id: 'topbar.radialOrb',
      label: tx('settings.radial.orb.title', '悬浮圆环'),
      description: tx('ns.radialOrb.desc', ''),
      subpage: 'topbar',
      targetId: 'ag-ns-row-radial-orb',
      keywords: ['orb', 'floating', '悬浮球', '六瓣花环', '拖拽', '悬浮圆环']
    });

    add({
      id: 'cvSession.sessionFourViewsEnabled',
      label: extra.sessionFourViewsTitle,
      description: extra.sessionFourViewsDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-session-four-views-enabled',
      keywords: ['four views', 'tabs', '对话', '轨迹', '上下文', 'swarm', '四视角', '标签条']
    });
    add({
      id: 'cvSession.profileHomeEnabled',
      label: extra.profileHomeTitle,
      description: extra.profileHomeDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-profile-home-enabled',
      keywords: ['Token', 'profile', 'heatmap', '热力图', '个人用量', '主页']
    });
    add({
      id: 'cvSession.sessionStatusPillEnabled',
      label: extra.statusPillTitle,
      description: extra.statusPillDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-session-status-pill-enabled',
      keywords: ['status pill', 'archive', '归档', '状态胶囊', '会话状态']
    });
    add({
      id: 'cvSession.sessionStatusPillLang',
      label: extra.statusPillLangTitle,
      description: extra.statusPillLangDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-session-status-pill-lang',
      keywords: ['status pill language', '胶囊语言', '中英文']
    });
    add({
      id: 'cvSession.sidebarStatusIconEnabled',
      label: extra.sidebarStatusIconTitle,
      description: extra.sidebarStatusIconDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-status-icon-enabled',
      keywords: ['sidebar', 'status icon', '侧栏', '会话状态图标', '动态图标']
    });
    add({
      id: 'cvSession.sidebarStatusReserveSpace',
      label: extra.sidebarStatusReserveSpaceTitle,
      description: extra.sidebarStatusReserveSpaceDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-status-reserve-space',
      keywords: ['sidebar', 'align', 'spacer', '未设状态', '保留对齐空位']
    });
    add({
      id: 'cvSession.sidebarStatusFilterBarEnabled',
      label: extra.sidebarStatusFilterBarTitle,
      description: extra.sidebarStatusFilterBarDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-status-filter-bar-enabled',
      keywords: ['sidebar', 'filter', 'needs attention', '状态筛选条', '待我处理', '多选筛选']
    });
    add({
      id: 'cvSession.sidebarStatusRememberFilter',
      label: extra.sidebarStatusRememberFilterTitle,
      description: extra.sidebarStatusRememberFilterDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-status-remember-filter',
      keywords: ['sidebar', 'remember filter', '记住侧栏状态筛选']
    });
    add({
      id: 'cvSession.sidebarRecentEnabled',
      label: extra.sidebarRecentEnabledTitle,
      description: extra.sidebarRecentEnabledDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-recent-enabled',
      keywords: ['sidebar', 'recent sessions', 'sliding window', 'auto pin', '最近会话', '滑窗', '自动淘汰', '自动置顶']
    });
    add({
      id: 'cvSession.sidebarRecentLimit',
      label: extra.sidebarRecentLimitTitle,
      description: extra.sidebarRecentLimitDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-recent-limit',
      keywords: ['sidebar', 'recent limit', 'top n', 'count', '最近会话数量', '显示条数', '最多显示']
    });
    add({
      id: 'cvSession.sidebarRecentSortBy',
      label: extra.sidebarRecentSortByTitle,
      description: extra.sidebarRecentSortByDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-recent-sort-by',
      keywords: ['sidebar', 'recent sort', 'last active', 'created', 'status priority', '最近活跃', '最新创建', '状态优先']
    });
    add({
      id: 'cvSession.sidebarRecentScope',
      label: extra.sidebarRecentScopeTitle,
      description: extra.sidebarRecentScopeDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-recent-scope',
      keywords: ['sidebar', 'recent scope', 'current project', 'all projects', '全部项目', '当前项目']
    });
    add({
      id: 'cvSession.sidebarRecentSyncFilterLimit',
      label: extra.sidebarRecentSyncFilterTitle,
      description: extra.sidebarRecentSyncFilterDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-recent-sync-filter-limit',
      keywords: ['sidebar', 'recent filter sync', 'status filter', '状态筛选联动', '同步截断']
    });
    add({
      id: 'cvSession.fileLinkContextMenuEnabled',
      label: extra.fileLinkContextMenuTitle,
      description: extra.fileLinkContextMenuDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-file-link-context-menu-enabled',
      keywords: ['file link', 'context menu', 'explorer', 'finder', 'open with', '右键定位', '安全打开', '打开方式', '资源管理器', '复制路径']
    });
    add({
      id: 'cvSession.localHtmlGuardEnabled',
      label: extra.localHtmlGuardTitle,
      description: extra.localHtmlGuardDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-local-html-guard-enabled',
      keywords: ['html', 'freeze', 'browser', 'external', '大体积', '防卡死', '外部浏览器', '本地网页']
    });
    add({
      id: 'cvSession.resetConversationPanels',
      label: extra.panelRescueTitle,
      description: extra.panelRescueDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-panel-rescue',
      keywords: ['sidebar recovery', 'reset side panel', 'clear tabs', 'HTML', 'Computer Use', '侧边栏', '救援', '清除侧栏状态', '卡死', '重启', '缓存']
    });
    add({
      id: 'cvSession.panelRescueButtonPosition',
      label: extra.panelRescuePosTitle,
      description: extra.panelRescuePosDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-panel-rescue-position',
      keywords: ['sidebar recovery', 'dock', 'rescue', '侧栏救援', '左侧边栏', '停靠位置']
    });
    add({
      id: 'cvSession.workspaceFileTreeContextMenuEnabled',
      label: extra.wsTreeCtxTitle,
      description: extra.wsTreeCtxDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-ws-tree-ctx-menu',
      keywords: ['workspace', 'file tree', 'context menu', 'trash', 'rename', '文件树', '右键菜单', '回收站', '新建', '重命名']
    });
    add({
      id: 'cvSession.auxFileTabsEnabled',
      label: extra.auxFileTabsTitle,
      description: extra.auxFileTabsDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-aux-file-tabs',
      keywords: ['multi file', 'tabs', 'html preview', 'sandbox', '多标签', '侧栏标签', 'HTML 预览', '沙箱']
    });
    add({
      id: 'cvSession.workspaceFileTreeSingleClickNewTab',
      label: extra.wsTreeSingleClickTabTitle,
      description: extra.wsTreeSingleClickTabDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-ws-tree-single-click-tab',
      keywords: ['single click', 'new tab', 'file tree', '单击', '新标签页']
    });
    if (caps.inlineMediaAvailable !== false) {
      add({
        id: 'cvSession.inlineMediaMode',
        label: tx('media.title', 'Show local image links inline in chat'),
        description: tx('media.desc', ''),
        subpage: 'session',
        targetId: 'ag-ns-row-inline-media',
        keywords: ['image', 'preview', 'video', 'gallery', '图片', '内联', '画廊']
      });
      add({
        id: 'cvSession.fileLightboxEnabled',
        label: tx('media.lightbox.title', 'Enable image & video lightbox preview'),
        description: tx('media.lightbox.desc', ''),
        subpage: 'session',
        targetId: 'ag-ns-row-file-lightbox-enabled',
        keywords: ['lightbox', 'image', 'video', 'native preview', '灯箱', '图片', '视频', '原生预览']
      });
    }
    if (caps.desktopUiTogglesAvailable !== false && caps.questionNavCapsuleAvailable !== false) {
      add({
        id: 'cvSession.questionNavCapsuleEnabled',
        label: tx('settings.questionNavCapsule.title', extra.questionNavCapsuleTitle),
        description: tx('settings.questionNavCapsule.desc', extra.questionNavCapsuleDesc),
        subpage: 'session',
        targetId: 'ag-ns-row-question-nav-capsule-enabled',
        keywords: ['question nav', 'question navigation', 'prev question', 'previous question', 'next question', 'bookmarks', 'floating bar', 'capsule', 'hide', 'collapse', '提问导航', '上一提问', '下一提问', '书签', '悬浮条', '浮窗', '导航', '隐藏', '收起', '关闭']
      });
    }
    add({
      id: 'cvSession.codeCollapseEnabled',
      label: tx('settings.codeCollapse.title', 'Auto-collapse long code blocks'),
      description: tx('settings.codeCollapse.desc', ''),
      subpage: 'session',
      targetId: 'ag-ns-row-code-collapse-enabled',
      keywords: ['code block', 'collapse', 'expand', 'fold', '代码块', '自动折叠', '折叠行数', '展开代码']
    });
    add({
      id: 'cvSession.codeCollapseThresholdLines',
      label: tx('settings.codeCollapse.thresholdTitle', 'Code block collapse threshold'),
      description: tx('settings.codeCollapse.thresholdDesc', ''),
      subpage: 'session',
      targetId: 'ag-ns-row-code-collapse-threshold',
      keywords: ['code block', 'threshold', 'lines', '12', '折叠行数', '代码块行数']
    });
    add({
      id: 'cvSession.codeBlockQuickActionsEnabled',
      label: tx('settings.codeBlockActions.title', 'Code block quick actions'),
      description: tx('settings.codeBlockActions.desc', ''),
      subpage: 'session',
      targetId: 'ag-ns-row-code-block-quick-actions-enabled',
      keywords: ['code block', 'save as', 'open editor', 'quick actions', '代码块', '另存为', '默认编辑器', '快捷操作']
    });
    add({
      id: 'cvSession.sidebarContextMenuMode',
      label: extra.sidebarContextMenuModeTitle,
      description: extra.sidebarContextMenuModeDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-context-menu-mode',
      keywords: ['sidebar', 'context menu', 'right click', 'multi-select', 'enhanced', 'compatible', 'native', '侧栏右键', '右键菜单', '增强模式', '兼容模式', '原始模式', '多选']
    });
    add({
      id: 'cvSession.exportSession',
      label: extra.exportSessionTitle,
      description: extra.exportSessionDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-export-session',
      keywords: ['export', 'markdown', 'html', 'pdf', 'share', 'transcript', '导出会话', '分享', '聊天记录导出', '超链接']
    });
    add({
      id: 'cvSession.shareButtonPosition',
      label: extra.shareButtonPositionTitle,
      description: extra.shareButtonPositionDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-share-button-position',
      keywords: ['share', 'position', 'top right', 'top left', 'bottom right', 'bottom left', '分享按钮位置', '右上角', '左上角', '右下角', '左下角']
    });
    add({
      id: 'cvSession.shareButtonShowLabel',
      label: extra.shareButtonShowLabelTitle,
      description: extra.shareButtonShowLabelDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-share-button-show-label',
      keywords: ['share', 'label', 'icon only', '分享文字', '纯图标', '分享按钮显示文字']
    });
    add({
      id: 'cvSession.turnBranchEnabled',
      label: extra.turnBranchTitle,
      description: extra.turnBranchDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-turn-branch-enabled',
      keywords: ['branch', 'fork', 'turn', 'new chat', '分支', '新聊天', '每轮消息分支']
    });
    add({
      id: 'cvSession.sidebarQuickPinEnabled',
      label: extra.sidebarQuickPinTitle,
      description: extra.sidebarQuickPinDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-quick-pin-enabled',
      keywords: ['sidebar', 'pin', 'quick pin', '侧栏置顶', '小图钉', '快捷置顶']
    });
    add({
      id: 'cvSession.sidebarAccountWidgetEnabled',
      label: extra.sidebarAccountWidgetTitle,
      description: extra.sidebarAccountWidgetDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-sidebar-account-widget-enabled',
      keywords: ['sidebar', 'account', 'quota', 'switch', '侧栏账号', '底部账号卡', '快速切号']
    });
    if (caps.desktopUiTogglesAvailable !== false) {
      add({
        id: 'cvSession.sidebarCommunityEntryEnabled',
        label: extra.sidebarCommunityEntryTitle,
        description: extra.sidebarCommunityEntryDesc,
        subpage: 'session',
        targetId: 'ag-ns-row-sidebar-community-entry-enabled',
        keywords: ['sidebar', 'community', 'lounge', 'issues', '社区讨论', '侧栏', '隐藏']
      });
      add({
        id: 'cvSession.sidebarBatchManageEnabled',
        label: extra.sidebarBatchManageTitle,
        description: extra.sidebarBatchManageDesc,
        subpage: 'session',
        targetId: 'ag-ns-row-sidebar-batch-manage-enabled',
        keywords: ['sidebar', 'batch', 'manage', 'multi-select', '批量管理', '侧栏', '多选', '隐藏']
      });
      add({
        id: 'cvSession.sidebarStorageBadgeEnabled',
        label: extra.sidebarStorageBadgeTitle,
        description: extra.sidebarStorageBadgeDesc,
        subpage: 'session',
        targetId: 'ag-ns-row-sidebar-storage-badge-enabled',
        keywords: ['sidebar', 'storage', 'disk', 'size', '会话体积', '存储体积', '磁盘占用', '侧栏', '隐藏']
      });
    }
    add({
      id: 'cvSession.rightPaneNativePopoverEntry',
      label: extra.rightPaneNativePopoverTitle,
      description: extra.rightPaneNativePopoverDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-right-pane-native-popover-entry',
      keywords: ['right pane', 'context popover', '右栏', '内置上下文浮层', '会话详情入口']
    });
    add({
      id: 'cvSession.rightPaneShowRecentTurns',
      label: extra.rightPaneRecentTurnsTitle,
      description: extra.rightPaneRecentTurnsDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-right-pane-show-recent-turns',
      keywords: ['right pane', 'turn delta', 'cache read', 'message jump', '本轮变化', '缓存读取', '跳到消息', '近期相邻轮次']
    });
    add({
      id: 'cvSession.compactAutoOpenOverviewOnNewSession',
      label: extra.compactAutoOpenOverviewTitle,
      description: extra.compactAutoOpenOverviewDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-compact-auto-open-overview-on-new-session',
      keywords: ['compact', 'overview', 'auto open', 'new session', '精简模式', '新会话', '自动展开', '概览']
    });
    add({
      id: 'cvSession.displayMode',
      label: extra.displayModeTitle,
      description: extra.displayModeDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-display-mode',
      keywords: ['compact', 'full', 'lite', '精简模式', '完整模式', '显示模式', '概览', 'overview']
    });
    add({
      id: 'cvSession.panelDockMode',
      label: tx('ns.panelDockMode.title', '面板显示位置'),
      description: tx('ns.panelDockMode.desc', ''),
      subpage: 'session',
      targetId: 'ag-ns-row-panel-dock-mode',
      keywords: ['dock', 'popover', 'aux', 'page', '顶栏浮层', '右侧辅助栏', '独立页面', '停靠位置']
    });
    add({
      id: 'cvSession.auxCoexistMode',
      label: extra.auxCoexistTitle,
      description: extra.auxCoexistDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-aux-coexist-mode',
      keywords: ['aux', 'split', 'tab', '标签页', '并排', '辅助栏布局']
    });
    add({
      id: 'cvSession.auxLayoutShortcut',
      label: extra.auxLayoutShortcutTitle,
      description: extra.auxLayoutShortcutDesc,
      subpage: 'session',
      targetId: 'ag-ns-row-aux-layout-shortcut',
      keywords: ['shortcut', 'hotkey', 'keybinding', '辅助栏布局快捷键', '布局快捷键', '组合键', 'Ctrl+Alt+L']
    });
    add({
      id: 'cvSession.quickActions',
      label: tx('settings.quickActions.title', '当前会话快捷操作条'),
      description: tx('settings.quickActions.desc', ''),
      subpage: 'session',
      targetId: 'ag-ns-row-quick-actions',
      keywords: ['open right', 'copy url', 'external browser', '在右侧打开', '独立页面', '复制链接', '外部浏览器']
    });
    add({
      id: 'cvSession.nextPromptEnabled',
      label: tx('settings.nextPrompt.label', '下一句预测建议'),
      description: tx('ns.nextPrompt.desc', ''),
      subpage: 'session',
      targetId: 'ag-ns-row-next-prompt',
      keywords: ['next prompt', 'prediction', 'tab', '实验功能', '预测', '下一句', '补全']
    });

    add({
      id: 'bottombar.showComposerBar',
      label: tx('ns.showComposerBar.title', '底栏状态条'),
      description: tx('ns.showComposerBar.desc', ''),
      subpage: 'bottombar',
      targetId: 'ag-ns-row-show-composer-bar',
      keywords: ['composer bar', 'bottom bar', 'status bar', '底栏', '状态条', '缓存命中', '输入框底部']
    });
    add({
      id: 'bottombar.hoverCardsEnabled',
      label: tx('settings.hoverCards.label', '悬停详情卡片'),
      description: tx('settings.hoverCards.desc', ''),
      subpage: 'bottombar',
      targetId: 'ag-ns-row-hover-cards',
      keywords: ['hover', 'hover card', 'tooltip', 'floating card', '悬停', '悬浮', '浮窗', '卡片', '详情卡']
    });
    add({
      id: 'bottombar.radialBottombar',
      label: tx('settings.radial.bottombar.title', '底栏径向展开'),
      description: tx('ns.radialBottombar.desc', ''),
      subpage: 'bottombar',
      targetId: 'ag-ns-row-radial-bottombar',
      keywords: ['radial', 'bottombar', '底栏', '扇形', '径向']
    });
    add({
      id: 'bottombar.composerBarAlign',
      label: tx('ns.composerBarAlign.title', '底栏对齐方式'),
      description: tx('ns.composerBarAlign.desc', ''),
      subpage: 'bottombar',
      targetId: 'ag-ns-row-composerBarAlign',
      keywords: ['align', 'center', 'right', 'spread', '底栏对齐', '居中', '靠右', '铺开']
    });
    add({
      id: 'bottombar.showTurnFooter',
      label: tx('settings.turnFooter.label', '每轮回复尾部统计'),
      description: tx('ns.turnFooter.desc', ''),
      subpage: 'bottombar',
      targetId: 'ag-ns-row-show-turn-footer',
      keywords: ['turn footer', 'TTFT', '首字延迟', '回复尾标', 'Token', '耗时', '微标']
    });
    add({
      id: 'bottombar.speedDisplayMode',
      label: tx('ns.speedMode.title', '实时速度显示口径'),
      description: tx('ns.speedMode.desc', ''),
      subpage: 'bottombar',
      targetId: 'ag-ns-row-speed-display-mode',
      keywords: ['speed', 'streaming', 'e2e', 'tok/s', 'TTFT', '首字延迟', '累计流式', '端到端', '速率口径']
    });
    add({
      id: 'bottombar.barFontScale',
      label: tx('ns.barFontScale.title', '底栏与回复尾标字号'),
      description: tx('ns.barFontScale.desc', ''),
      subpage: 'bottombar',
      targetId: 'ag-ns-row-bar-font-scale',
      keywords: ['font scale', 'compact', 'standard', 'large', '紧凑', '标准', '放大', '字号']
    });
    add({
      id: 'bottombar.footerContrast',
      label: tx('ns.footerContrast.title', '回复尾标对比度'),
      description: tx('ns.footerContrast.desc', ''),
      subpage: 'bottombar',
      targetId: 'ag-ns-row-footer-contrast',
      keywords: ['contrast', 'high contrast', '增强对比度', '浅色', '可读性']
    });

    add({
      id: 'accounts.autoQuotaRefreshEnabled',
      label: tx('ns.autoQuota.title', '自动查询额度'),
      description: tx('ns.autoQuota.desc', ''),
      subpage: 'accounts',
      targetId: 'ag-ns-row-auto-quota-refresh',
      keywords: ['auto quota', 'quota refresh', '额度', '缓存', '风控', '自动刷新']
    });
    add({
      id: 'accounts.autoQuotaRefreshIntervalMin',
      label: tx('ns.autoQuotaInterval.title', '自动查询间隔'),
      description: tx('ns.autoQuotaInterval.desc', ''),
      subpage: 'accounts',
      targetId: 'ag-ns-row-autoQuotaRefreshIntervalMin',
      keywords: ['interval', '15', '30', '60', '查询间隔', '限速', '分钟']
    });
    add({
      id: 'accounts.scheduledQuotaSnapshotEnabled',
      label: tx('ns.quotaSnapshot.title', ''),
      description: tx('ns.quotaSnapshot.desc', ''),
      subpage: 'accounts',
      targetId: 'ag-ns-row-scheduledQuotaSnapshotEnabled',
      keywords: ['7D', 'quota', 'snapshot']
    });
    add({
      id: 'accounts.quotaSnapshotGranularity',
      label: tx('ns.quotaGranularity.title', ''),
      description: tx('ns.quotaGranularity.desc', ''),
      subpage: 'accounts',
      targetId: 'ag-ns-row-quotaSnapshotGranularity',
      keywords: ['7D', '6h', 'midnight']
    });
    add({
      id: 'accounts.perTurnQuotaStatsEnabled',
      label: tx('ns.perTurnQuota.title', '每轮额度统计'),
      description: tx('ns.perTurnQuota.desc', ''),
      subpage: 'accounts',
      targetId: 'ag-ns-row-perTurnQuotaStatsEnabled',
      keywords: ['per turn quota', '额度统计', '每日用量', 'Token']
    });
    add({
      id: 'accounts.quotaAutoStartWeekly',
      label: tx('ns.qStart.title', ''),
      description: tx('ns.qStart.desc', ''),
      subpage: 'accounts',
      targetId: 'ag-ns-row-quotaAutoStartWeekly',
      keywords: ['7D', 'quota', 'auto-start', 'Gemini', 'Claude', 'GPT']
    });
    add({
      id: 'accounts.quotaAutoStartFive',
      label: tx('ns.qFive.title', ''),
      description: tx('ns.qFive.desc', ''),
      subpage: 'accounts',
      targetId: 'ag-ns-row-quotaAutoStartFive',
      keywords: ['5H', 'quota', 'auto-start']
    });
    add({
      id: 'accounts.quotaProbe',
      label: tx('ns.qProbe.pools', ''),
      description: tx('ns.qProbe.preview', '') + ' · ' + tx('ns.qProbe.audit', ''),
      subpage: 'accounts',
      targetId: 'ag-ns-quota-probe',
      keywords: [tx('ns.qProbe.clear', ''), tx('ns.qProbe.main', ''), tx('ns.qProbe.third', ''),
        tx('ns.qProbe.carbon', ''), 'dry run', 'audit', 'cooldown', 'quota pool']
    });
    add({
      id: 'accounts.shortcuts',
      label: tx('ns.shortcuts.title', '账号与数据面板直达'),
      description: tx('ns.shortcuts.desc', ''),
      subpage: 'accounts',
      targetId: 'ag-ns-row-shortcuts',
      keywords: ['shortcuts', '看板', '直达', '数据面板']
    });
    add({
      id: 'accounts.openQuotaBoard',
      label: tx('hostSettings.btn.quota', '模型额度看板'),
      description: tx('ns.shortcuts.title', '账号与数据面板直达'),
      subpage: 'accounts',
      targetId: 'ag-hs-btn-open-quota',
      keywords: ['quota board', '模型额度', '额度看板', '5H', '7D']
    });
    add({
      id: 'accounts.openTokensBoard',
      label: tx('hostSettings.btn.tokens', '已记录用量'),
      description: tx('ns.shortcuts.title', '账号与数据面板直达'),
      subpage: 'accounts',
      targetId: 'ag-hs-btn-open-tokens',
      keywords: ['tokens board', 'Token', '历史用量', '热力图', '已记录用量']
    });
    var profileBillingEnabled = caps.profileHomeEnabled !== false;
    var billingPath = profileBillingEnabled
      ? tx('ns.path.profileBilling', '个人 Token 用量主页 › 套餐价格')
      : (mkPath(catTitle('session')) + ' \u203a ' + extra.profileHomeTitle);
    var billingDisabledDesc = tx('ns.billing.profileDisabledHint', '个人 Token 用量主页当前已关闭，请先开启后再编辑订阅档位、账单地区和显示货币');
    add({
      id: 'accounts.planTier',
      label: tx('ns.planTier.title', '订阅档位'),
      description: profileBillingEnabled ? tx('ns.planTier.desc', '') : billingDisabledDesc,
      path: billingPath,
      page: profileBillingEnabled ? 'profile-billing' : 'settings',
      subpage: profileBillingEnabled ? null : 'session',
      targetId: profileBillingEnabled ? 'direct-tier-trigger' : 'ag-ns-row-profile-home-enabled',
      focusField: 'tier',
      requiresProfileHome: !profileBillingEnabled,
      keywords: ['plan', 'subscription', 'Google AI Pro', 'Ultra', 'Plus', 'Free', '订阅', '套餐', '档位', '费用']
    });
    add({
      id: 'accounts.billingRegion',
      label: tx('ns.billingRegion.onlyTitle', '账单地区'),
      description: profileBillingEnabled ? tx('ns.billingRegion.desc', '') : billingDisabledDesc,
      path: billingPath,
      page: profileBillingEnabled ? 'profile-billing' : 'settings',
      subpage: profileBillingEnabled ? null : 'session',
      targetId: profileBillingEnabled ? 'direct-region-trigger' : 'ag-ns-row-profile-home-enabled',
      focusField: 'region',
      requiresProfileHome: !profileBillingEnabled,
      keywords: ['billing region', 'region', 'country', '账单地区', '定价地区', '国家', '订阅国家']
    });
    add({
      id: 'accounts.displayCurrency',
      label: tx('ns.displayCurrency.onlyTitle', '显示货币'),
      description: profileBillingEnabled ? tx('ns.billingRegion.desc', '') : billingDisabledDesc,
      path: billingPath,
      page: profileBillingEnabled ? 'profile-billing' : 'settings',
      subpage: profileBillingEnabled ? null : 'session',
      targetId: profileBillingEnabled ? 'direct-currency-trigger' : 'ag-ns-row-profile-home-enabled',
      focusField: 'currency',
      requiresProfileHome: !profileBillingEnabled,
      keywords: ['currency', 'USD', 'CNY', 'HKD', 'JPY', 'EUR', 'GBP', '货币', '汇率', '币种', '订阅币种']
    });

    add({
      id: 'compaction.rehydrate',
      label: tx('rehydrate.card.title', '改善 AGY 有损压缩'),
      description: tx('ns.rehydrate.desc', ''),
      subpage: 'compaction',
      targetId: 'ag-ns-row-rehydrate',
      keywords: ['rehydrate', 'compact', 'python', '有损压缩', '压缩恢复', '上下文恢复']
    });
    add({
      id: 'compaction.autoCompact',
      label: tx('ns.autoCompact.title', '达到阈值时自动发送压缩命令'),
      description: tx('ns.autoCompact.desc', ''),
      subpage: 'compaction',
      targetId: 'ag-ns-row-auto-compact',
      keywords: ['auto compact', 'threshold', '自动压缩', '阈值', '百分比']
    });
    add({
      id: 'compaction.antiSilenceNudge',
      label: tx('nudge.card.title', '防长链静默进度汇报（边干边说）'),
      description: tx('nudge.card.desc', ''),
      subpage: 'compaction',
      targetId: 'ag-ns-row-anti-silence-nudge',
      keywords: ['anti-silence', 'nudge', 'progress', 'silent', 'gemini.md', '边干边说', '防静默', '进度汇报', '轻推']
    });
    add({
      id: 'compaction.autoGuard',
      label: tx('autoguard.card.title', 'Auto 智能审批护栏'),
      description: tx('ns.autoguard.desc', ''),
      subpage: 'compaction',
      targetId: 'ag-ns-row-autoguard',
      keywords: ['autoguard', 'turbo', 'whitelist', '审批', '护栏', '白名单', '高危命令']
    });
    add({
      id: 'compaction.enhancePromptTier',
      label: tx('enhance.prompt.title', '回答与工具使用规则'),
      description: tx('ns.enhance.desc', ''),
      subpage: 'compaction',
      targetId: 'ag-ns-row-enhance-prompt',
      keywords: ['prompt tier', 'enhance', '提示词', '档位', '语言服务', '工具规则']
    });
    add({
      id: 'compaction.enhanceChineseTitle',
      label: tx('enhance.titlePatch.label', '自动生成简体中文会话标题'),
      description: tx('ns.enhanceTitle.desc', ''),
      subpage: 'compaction',
      targetId: 'ag-ns-row-enhance-chinese-title',
      keywords: ['chinese title', '会话标题', '中文标题', '命名']
    });

    add({
      id: 'network.proxyEnabled',
      label: tx('ns.proxyEnabled.title', '启用本地免 TUN 代理'),
      description: tx('ns.proxyEnabled.desc', ''),
      subpage: 'network',
      targetId: 'ag-ns-row-proxy-enabled',
      keywords: ['TUN', 'no-tun', 'proxy', 'vpn', '免TUN', '代理', '虚拟网卡', '网络']
    });
    add({
      id: 'network.proxyUrl',
      label: tx('ns.proxyUrl.title', '代理地址'),
      description: tx('ns.proxyUrl.desc', ''),
      subpage: 'network',
      targetId: 'ag-ns-row-proxy-url',
      keywords: ['TUN', 'proxy url', 'HTTP', 'SOCKS5', 'port', '测试连通性', '代理端口', '代理地址']
    });
    add({
      id: 'network.proxyResetDirect',
      label: tx('ns.proxyResetDirect.title', '关闭代理并恢复直连'),
      description: tx('ns.proxyResetDirect.desc', ''),
      subpage: 'network',
      targetId: 'ag-ns-row-proxy-reset-direct',
      keywords: ['proxy', 'direct', 'disable', 'reset', '关闭代理', '恢复直连']
    });
    add({
      id: 'network.cloudCodeAutoRebind',
      label: tx('sidecar.ctxProxyAutoRebindTitle', ''),
      description: tx('sidecar.ctxProxyAutoRebindDesc', ''),
      subpage: 'network',
      targetId: 'ag-ns-row-cc-auto-rebind',
      keywords: ['rebind', 'cloudcode', 'context', '512k', 'voice', 'dictation', '重连', '失绑', '上下文代理']
    });

    add({
      id: 'updates.versionAndUpdate',
      label: tx('hostSettings.sec.version', '运行版本与在线更新'),
      description: tx('hostSettings.btn.check', '检查更新'),
      subpage: 'updates',
      targetId: 'ag-ns-row-version-update',
      keywords: ['update', 'version', 'release', '检查更新', '在线更新', '校验运行态', '更新日志', '版本']
    });
    add({
      id: 'updates.updateProxy',
      label: tx('ns.updateProxy.title', 'Update proxy network'),
      description: tx('ns.updateProxy.desc', ''),
      subpage: 'updates',
      targetId: 'ag-ns-row-update-proxy',
      keywords: ['update proxy', 'proxy', 'socks5', 'http', 'direct', '更新代理', '代理网络', '自定义代理', '直连']
    });
    add({
      id: 'updates.autoCheckUpdate',
      label: tx('ns.autoCheckUpdate.title', '启动时自动检查更新但不自动安装'),
      description: tx('ns.autoCheckUpdate.desc', ''),
      subpage: 'updates',
      targetId: 'ag-ns-row-auto-check-update',
      keywords: ['auto check', 'startup', '自动检查更新', '启动检查']
    });
    add({
      id: 'updates.betaChannel',
      label: tx('hostSettings.beta.label', '接收测试版更新推送'),
      description: tx('hostSettings.beta.desc', ''),
      subpage: 'updates',
      targetId: 'ag-ns-row-beta-channel',
      keywords: ['beta', 'prerelease', '测试版', '预发布', '通道']
    });
    add({
      id: 'updates.hostInstallPath',
      label: tx('ns.installPath.title', 'Antigravity 实际安装路径'),
      description: tx('ns.installPath.desc', ''),
      subpage: 'updates',
      targetId: 'ag-ns-row-install-path',
      keywords: ['install path', 'asar', '安装路径', '安装目录', '自定义路径', '自动探测']
    });
    add({
      id: 'updates.hostGuardEnabled',
      label: tx('ns.hostGuard.title', '宿主更新后自动恢复'),
      description: tx('ns.hostGuard.desc', ''),
      subpage: 'updates',
      targetId: 'ag-ns-row-host-guard',
      keywords: ['host guard', 'auto recover', 'daemon', '自动恢复', '常驻守护', '覆盖恢复']
    });
    add({
      id: 'updates.diagnostics',
      label: tx('hostSettings.sec.diag', '连接与诊断摘要'),
      description: tx('ns.exportDiag.desc', ''),
      subpage: 'updates',
      targetId: 'ag-ns-row-diagnostics',
      keywords: ['diagnostics', 'export', 'copy', '诊断', '导出诊断包', '复制诊断信息', '日志']
    });
    add({
      id: 'updates.clearCache',
      label: tx('ns.clearCache.title', '清理本地统计缓存'),
      description: tx('ns.clearCache.btn', '清理缓存'),
      subpage: 'updates',
      targetId: 'ag-ns-row-clear-cache',
      keywords: ['clear cache', 'cleanup', '清理缓存', '统计缓存', '本地缓存']
    });
    // @ag-ide-exclude-start:config-backup-sync
    add({
      id: 'updates.configBackup',
      label: tx('cfgSync.blockBackupTitle', 'One-Click Backup Export & Import'),
      description: tx('cfgSync.blockBackupDesc', ''),
      subpage: 'updates',
      targetId: 'ag-cbs-block-backup',
      keywords: ['backup', 'export', 'import', 'json', 'aes', 'passphrase', '配置备份', '导出配置', '导入配置', '加密口令']
    });
    add({
      id: 'updates.configSync',
      label: tx('cfgSync.blockSyncTitle', 'Cross-Device Cloud Sync'),
      description: tx('cfgSync.blockSyncDesc', ''),
      subpage: 'updates',
      targetId: 'ag-cbs-block-sync',
      keywords: ['sync', 'cloud', 'gist', 'webdav', 'onedrive', 'icloud', 'nas', '跨设备同步', '云同步', '同步渠道']
    });
    add({
      id: 'updates.configSnapshots',
      label: tx('cfgSync.blockSnapTitle', 'Local Safety Snapshot Rollback'),
      description: tx('cfgSync.blockSnapDesc', ''),
      subpage: 'updates',
      targetId: 'ag-cbs-block-snapshots',
      keywords: ['snapshot', 'rollback', 'restore', '安全快照', '回滚', '还原配置']
    });
    add({
      id: 'updates.remoteControlMcp',
      label: tx('remoteMcp.secTitle', 'Mobile Remote Control Multi-Account MCP'),
      description: tx('remoteMcp.secDesc', ''),
      subpage: 'updates',
      targetId: 'ag-cbs-remote-mcp-card',
      keywords: ['remote control', 'mcp', 'mobile', 'webhook', '手机端', '远程控制', '多账号联动', '远程切号']
    });
    // @ag-ide-exclude-end:config-backup-sync

    var cpPageTitle = tx('compactProgress.navLabel', '压缩进度');
    add({
      id: 'compactProgress.page',
      label: tx('compactProgress.title', '压缩进度'),
      description: tx('compactProgress.subtitle', ''),
      sectionTitle: cpPageTitle,
      path: BRAND,
      page: 'compaction',
      subpage: null,
      targetId: 'ag-cp-root',
      keywords: ['compaction progress', 'checkpoint', '压缩进度', '检查点']
    });
    add({
      id: 'compactProgress.liveTask',
      label: tx('compactProgress.sec.live', '当前压缩任务'),
      description: tx('compactProgress.subtitle', ''),
      sectionTitle: cpPageTitle,
      page: 'compaction',
      subpage: null,
      targetId: 'ag-cp-sec-live',
      keywords: ['compaction task', '压缩任务', '进度条', '耗时']
    });
    add({
      id: 'compactProgress.contextStats',
      label: tx('compactProgress.sec.context', '压缩前后可信上下文'),
      description: tx('compactProgress.lbl.checkpoint', '检查点序号'),
      sectionTitle: cpPageTitle,
      page: 'compaction',
      subpage: null,
      targetId: 'ag-cp-sec-context',
      keywords: ['before', 'after', 'checkpoint', '压缩前', '压缩后', '可信上下文', '检查点']
    });
    add({
      id: 'compactProgress.manualCompact',
      label: tx('compactProgress.btnManual', '手动触发一次压缩'),
      description: tx('compactProgress.sec.context', '压缩前后可信上下文'),
      sectionTitle: cpPageTitle,
      page: 'compaction',
      subpage: null,
      targetId: 'ag-cp-btn-manual-compact',
      keywords: ['manual compact', '手动压缩', '立即压缩']
    });
    add({
      id: 'compactProgress.events',
      label: tx('compactProgress.sec.events', '阶段记录'),
      description: tx('compactProgress.title', '压缩进度'),
      sectionTitle: cpPageTitle,
      page: 'compaction',
      subpage: null,
      targetId: 'ag-cp-sec-events',
      keywords: ['timeline', 'events', '阶段记录', '压缩事件']
    });

    var acPageTitle = tx('accountsPage.navLabel', '账号与额度');
    add({
      id: 'accountsPage.page',
      label: tx('accountsPage.heading', '账号管理与切换'),
      description: tx('accountsPage.subtitle', ''),
      sectionTitle: acPageTitle,
      path: acSidebarPath,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-root',
      keywords: ['accounts', 'quota', '5H', '7D', '账号与额度', '账号管理', '切换账号', '配额']
    });
    add({
      id: 'accountsPage.refreshAll',
      label: extraSearch.refreshAll,
      description: tx('accountsPage.subtitle', ''),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-btn-refresh',
      keywords: ['refresh accounts', '刷新账号', '刷新配额', '批量刷新']
    });
    add({
      id: 'accountsPage.switchBest',
      label: extraSearch.switchBest,
      description: tx('accountsPage.heading', '账号管理与切换'),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-btn-switch-best',
      keywords: ['switch best', 'highest quota', '切号', '余量充足', '一键切号']
    });
    add({
      id: 'accountsPage.importCurrent',
      label: tx('accounts.importCurrent', '导入当前'),
      description: tx('accountsPage.heading', '账号管理与切换'),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-btn-import-current',
      keywords: ['import current', '导入当前账号', '登记账号']
    });
    if (caps.toolsAvailable === true) {
      add({
        id: 'accountsPage.importTools',
        label: tx('accountsPage.btnImportTools', '导入 Tools'),
        description: tx('accountsPage.heading', '账号管理与切换'),
        sectionTitle: acPageTitle,
        page: 'accounts',
        subpage: null,
        targetId: 'ag-ac-btn-import-tools',
        keywords: ['import tools', 'Antigravity Tools', '导入账号']
      });
    }
    add({
      id: 'accountsPage.addAccount',
      label: tx('accountsPage.btnAddAccount', '添加账号'),
      description: tx('accountsPage.heading', '账号管理与切换'),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-btn-add',
      keywords: ['add account', 'oauth', 'login', '添加账号', '新增账号']
    });
    add({
      id: 'accountsPage.searchAccounts',
      label: tx('ns.accountsPage.searchTitle', '搜索已登记账号'),
      description: tx('accountsPage.searchPlaceholder', ''),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-search',
      keywords: ['search accounts', 'filter', '套餐筛选', '查找账号', '筛选账号']
    });
    add({
      id: 'accountsPage.hideEmail',
      label: tx('accountsPage.hideEmail', '隐藏邮箱'),
      description: tx('accountsPage.hideEmailOnToast', ''),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-btn-hide-email',
      keywords: ['hide email', 'privacy', 'mask', '隐藏邮箱', '脱敏', '隐私']
    });
    add({
      id: 'accountsPage.viewMode',
      label: tx('ns.accountsPage.viewModeTitle', '账号列表与卡片视图切换'),
      description: tx('accountsPage.viewList', '列表') + ' / ' + tx('accountsPage.viewCards', '卡片'),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-view-toggle',
      keywords: ['list view', 'card view', '列表', '卡片', '视图切换']
    });
    add({
      id: 'accountsPage.directGoogleQuery',
      label: tx('ns.directBackupQuota.title', '允许插件直接请求 Google 接口'),
      description: tx('ns.directBackupQuota.desc', ''),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-row-directBackupAccountQuotaQueryEnabled',
      keywords: ['direct query', 'google api', '风控', '备用账号额度', '直接请求']
    });
    add({
      id: 'accountsPage.autoSwitchSection',
      label: tx('accountsPage.secRules', '阈值提醒与历史规则'),
      description: tx('ns.autoSwitchRule.desc', ''),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ns-sec-accounts',
      expandTarget: 'ac-rules-details',
      keywords: ['auto switch', 'threshold', 'rules', '阈值提醒', '切号规则']
    });
    add({
      id: 'accountsPage.autoSwitchEnabled',
      label: tx('ns.autoSwitchMaster.title', '启用阈值自动切号'),
      description: tx('ns.autoSwitchMaster.desc', ''),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ns-row-autoSwitchEnabled',
      expandTarget: 'ac-rules-details',
      keywords: ['auto switch', 'master toggle', '自动切号', '总开关']
    });
    add({
      id: 'accountsPage.autoSwitchTarget',
      label: tx('accounts.quotaTargetLabel', '监控额度'),
      description: tx('ns.autoSwitchTarget.desc', ''),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-row-autoSwitchTarget',
      expandTarget: 'ac-rules-details',
      keywords: ['quota target', 'multi target', 'Gemini 5H', 'Gemini 7D', 'Claude', 'GPT', '监控额度', '多条件', '5H', '7D']
    });
    add({
      id: 'accountsPage.autoSwitchAutoRestart',
      label: tx('ns.autoSwitchAutoRestart.title', '切号后自动重启客户端'),
      description: tx('ns.autoSwitchAutoRestart.desc', ''),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-row-autoSwitchAutoRestart',
      expandTarget: 'ac-rules-details',
      keywords: ['auto restart', 'restart client', 'watch persistent', '切号后自动重启', '自动重启', '手动重启', '阻断原因']
    });
    add({
      id: 'accountsPage.autoSwitchRule',
      label: tx('ns.autoSwitchRule.title', '触发口径与阈值百分比'),
      description: tx('ns.autoSwitchRule.desc', ''),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-row-autoSwitchRule',
      expandTarget: 'ac-rules-details',
      keywords: ['metric', 'threshold', 'remaining', 'used', '触发口径', '阈值百分比']
    });
    add({
      id: 'accountsPage.autoSwitchCandidates',
      label: tx('accounts.candidatesLabel', '已登记账号候选池'),
      description: tx('accounts.saveRule', '保存切号规则'),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-row-autoSwitchCandidates',
      expandTarget: 'ac-rules-details',
      keywords: ['candidates', 'save rule', '候选池', '备选账号', '保存切号规则']
    });
    add({
      id: 'accountsPage.webhookNotification',
      label: tx('ns.webhook.secTitle', '切号与低额度 Webhook 通知'),
      description: tx('ns.webhook.enableDesc', ''),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-webhook-details',
      expandTarget: 'ac-rules-details',
      keywords: [
        'webhook', 'bark', 'telegram', 'feishu', 'lark', 'wecom', 'discord', 'slack',
        'notify', 'notification', 'push', 'budget', 'spend', 'cost', 'cap', 'usd',
        tx('ns.webhook.enableTitle', ''),
        tx('ns.webhook.testBtn', ''),
        tx('ns.webhook.evSuccess', ''),
        tx('ns.webhook.evFailed', ''),
        tx('ns.webhook.evQuotaLow', ''),
        tx('ns.webhook.evCostWarning', ''),
        tx('ns.webhook.evCostExceeded', ''),
        tx('ns.webhook.dailyCapLabel', ''),
        tx('ns.webhook.monthlyCapLabel', ''),
        tx('ns.webhook.provider.feishu', ''),
        tx('ns.webhook.provider.wecom', ''),
        tx('ns.webhook.provider.slack', '')
      ]
    });
    add({
      id: 'accountsPage.quotaCompare',
      label: tx('accountsPage.secCompare', '本机消耗与共享账号额度对照'),
      description: tx('accountsPage.subtitle', ''),
      sectionTitle: acPageTitle,
      page: 'accounts',
      subpage: null,
      targetId: 'ag-ac-sec-compare',
      expandTarget: 'ac-compare-details',
      keywords: ['compare', 'reconciliation', '共享池', '对账', '本机消耗', '额度对照']
    });

    var mdPageTitle = tx('modelsPage.navLabel', '模型提供方');
    add({
      id: 'modelSettings-page',
      label: mdPageTitle,
      description: tx('ns.cat.models.desc', '统一或分模型上下文上限、预设档位、能力参考与底座动态解锁状态'),
      sectionTitle: mdPageTitle,
      path: BRAND,
      page: 'models',
      subpage: null,
      targetId: 'ag-md-root',
      keywords: ['model', 'models', 'model provider', 'providers', 'context limit', 'max token', 'unlock', '模型', '模型提供方', '模型设置', '上下文上限', '上下文长度', '解锁', '动态跟随']
    });
    add({
      id: 'modelSettings-scopeMode',
      label: tx('models.mode.unifiedTitle', '所有模型统一设置'),
      description: tx('models.mode.perModelDesc', ''),
      sectionTitle: mdPageTitle,
      page: 'models',
      subpage: null,
      targetId: 'ctx-scope-selector-wrap',
      keywords: ['unified', 'per model', '统一设置', '按模型分别设置', '上下文长度']
    });
    add({
      id: 'modelSettings-unlock',
      label: tx('models.btn.saveApply', '保存并应用'),
      description: tx('models.help.line1', ''),
      sectionTitle: mdPageTitle,
      page: 'models',
      subpage: null,
      targetId: 'ctx-adjust-box',
      keywords: ['unlock', '256k', '512k', 'dynamic', '解锁', '反代', '底座', '预设']
    });

    var cgPageTitle = tx('composerGlow.navLabel', '输入框流光');
    add({
      id: 'composerGlow.page',
      label: tx('composerGlow.heading', '输入框流光'),
      description: tx('composerGlow.subtitle', ''),
      sectionTitle: cgPageTitle,
      path: BRAND,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-root',
      keywords: ['composer glow', 'border glow', '流光', '四色流光', '输入框']
    });
    add({
      id: 'composerGlow.preview',
      label: tx('ns.composerGlow.previewTitle', '输入框流光实时预览与测试发送'),
      description: tx('composerGlow.preview.placeholder', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-preview-stage',
      keywords: ['preview', 'send test', '实时预览', '测试发送', '流光预览']
    });
    add({
      id: 'composerGlow.enabled',
      label: tx('composerGlow.enabled.title', '启用输入框流光'),
      description: tx('composerGlow.enabled.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-enabled',
      keywords: ['enable glow', '流光开关', '启用流光']
    });
    add({
      id: 'composerGlow.brightness',
      label: tx('composerGlow.brightness.title', '光效亮度'),
      description: tx('composerGlow.brightness.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-brightness',
      keywords: ['brightness', 'luminance', '亮度', '光效亮度', '高光', '提亮']
    });
    add({
      id: 'composerGlow.sharpness',
      label: tx('composerGlow.sharpness.title', '边缘锐利度'),
      description: tx('composerGlow.sharpness.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-sharpness',
      keywords: ['sharpness', 'crisp', 'edge', '锐利度', '边缘锐利度', '清晰', '外晕收束']
    });
    add({
      id: 'composerGlow.disableHalo',
      label: tx('composerGlow.disableHalo.title', '去除光晕'),
      description: tx('composerGlow.disableHalo.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-disable-halo',
      keywords: ['halo', 'bloom', '光晕', '外晕', '去除光晕']
    });
    add({
      id: 'composerGlow.style',
      label: tx('composerGlow.style.title', '光效样式'),
      description: tx('composerGlow.style.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-style',
      keywords: ['comet', 'ring', 'breathe', '彗星', '包围', '呼吸', '流光彗星', '整圈流光', '轻呼吸光晕', '光效样式']
    });
    add({
      id: 'composerGlow.trigger',
      label: tx('composerGlow.trigger.title', '触发时机'),
      description: tx('composerGlow.trigger.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-trigger',
      keywords: ['trigger', 'on send', 'has text', 'on focus', 'always', '仅发送时', '有字待发时', '聚焦时', '常驻流光']
    });
    add({
      id: 'composerGlow.speed',
      label: tx('composerGlow.speed.title', '流动速度'),
      description: tx('composerGlow.speed.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-speed',
      keywords: ['flow speed', 'velocity', '流动速度', '流速', '倍速']
    });
    add({
      id: 'composerGlow.colorPreset',
      label: tx('composerGlow.preset.title', '色彩预设'),
      description: tx('composerGlow.preset.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-preset',
      keywords: ['preset', 'Google', '冷调克制', '四角星原标', '自定义', '色彩预设']
    });
    add({
      id: 'composerGlow.advanced',
      label: tx('composerGlow.advanced.title', '高级光学与配色参数'),
      description: tx('composerGlow.advanced.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-advanced-toggle',
      expandTarget: 'cg-advanced',
      keywords: ['advanced', 'optics', '高级光学', '配色参数']
    });
    add({
      id: 'composerGlow.weights',
      label: tx('composerGlow.weights.title', '四色权重配比'),
      description: tx('composerGlow.weights.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-weights',
      expandTarget: 'cg-advanced',
      keywords: ['weights', '谷歌蓝', '谷歌绿', '谷歌黄', '谷歌红', 'blue', 'green', 'yellow', 'red', '四色权重']
    });
    add({
      id: 'composerGlow.periodSec',
      label: tx('composerGlow.period.title', '环绕周期'),
      description: tx('composerGlow.period.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-period',
      expandTarget: 'cg-advanced',
      keywords: ['cycle period', 'seconds', '环绕周期', '周期']
    });
    add({
      id: 'composerGlow.arcRatio',
      label: tx('composerGlow.arc.title', '光带占比'),
      description: tx('composerGlow.arc.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-arc',
      expandTarget: 'cg-advanced',
      keywords: ['arc ratio', 'arc coverage', '彗星', '光带占比', '周长比例']
    });
    add({
      id: 'composerGlow.lineWidth',
      label: tx('composerGlow.lineWidth.title', '灯丝线宽'),
      description: tx('composerGlow.lineWidth.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-line-width',
      expandTarget: 'cg-advanced',
      keywords: ['filament width', 'line width', '灯丝', '线宽', '粗细']
    });
    add({
      id: 'composerGlow.glowIntensity',
      label: tx('composerGlow.intensity.title', '外晕强度'),
      description: tx('composerGlow.intensity.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-intensity',
      expandTarget: 'cg-advanced',
      keywords: ['glow intensity', '外晕强度', '光晕亮度', '扩散']
    });
    add({
      id: 'composerGlow.typingPulse',
      label: tx('composerGlow.typingPulse.title', '打字微脉冲'),
      description: tx('composerGlow.typingPulse.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-typing-pulse',
      expandTarget: 'cg-advanced',
      keywords: ['typing pulse', '打字', '微脉冲', '呼吸反馈']
    });
    add({
      id: 'bottombar.composerDraftPersistenceEnabled',
      label: extra.composerDraftPersistenceTitle,
      description: extra.draftOptions + ' · ' + extra.draftInterval + ' · ' + extra.draftAttachments,
      subpage: 'bottombar',
      targetId: 'ag-ns-row-composer-draft-persistence',
      keywords: ['draft', 'composer', 'unsent', 'recovery', 'crash', '草稿', '防丢', '输入框', '恢复', '清空草稿', '选择文件夹', '草稿目录', '迁移草稿', 'draft folder', 'move drafts', '自动保存', '附件备份', '容量', '淘汰', 'autosave', 'retention', 'files']
    });
    add({
      id: 'compaction.visualExplain',
      label: tx('visualExplain.title', 'Visual explanations'),
      description: tx('visualExplain.desc', ''),
      subpage: 'compaction',
      targetId: 'ag-ns-row-visual-explain',
      keywords: ['visual', 'charts', 'python', 'svg', 'mermaid', 'gemini.md', '图文辅助讲解', '可视化', '图表']
    });
    add({
      id: 'composerGlow.reset',
      label: tx('composerGlow.reset.title', '恢复默认参数'),
      description: tx('composerGlow.reset.desc', ''),
      sectionTitle: cgPageTitle,
      page: 'composer-glow',
      subpage: null,
      targetId: 'ag-cg-row-reset',
      expandTarget: 'cg-advanced',
      keywords: ['reset glow', '恢复默认', '重置流光']
    });

    add({
      id: 'host.personalInstructions',
      label: tx('personalInstructions.title', '自定义回复指令'),
      description: tx('personalInstructions.hint', ''),
      sectionTitle: tx('personalInstructions.title', '自定义回复指令'),
      page: 'host-native',
      subpage: null,
      targetId: 'ag-personal-instructions',
      targetSelector: '.ag-personal-instructions',
      keywords: ['personal instructions', 'custom instructions', 'reply instructions', 'reply language', 'tone', 'format', '自定义回复指令', '回复语言', '语气', '格式', '全局指令']
    });

    if (useCache) {
      if (_settingsSearchIndexCache.has(langCacheKey)) {
        _settingsSearchIndexCache.delete(langCacheKey);
      } else if (_settingsSearchIndexCache.size >= SETTINGS_SEARCH_INDEX_CACHE_MAX) {
        var oldestLangKey = _settingsSearchIndexCache.keys().next().value;
        if (oldestLangKey !== undefined) {
          _settingsSearchIndexCache.delete(oldestLangKey);
          _settingsSearchIndexCacheStats.evictions += 1;
        }
      }
      _settingsSearchIndexCache.set(langCacheKey, {
        capKey: capKey,
        trRef: opts.t,
        probe: computedProbe,
        entries: items
      });
    }

    return items;
  }

  buildPluginSettingsSearchIndex.getCacheStats = getPluginSettingsSearchIndexCacheStats;
  buildPluginSettingsSearchIndex.clearCache = clearPluginSettingsSearchIndexCacheForTest;

  function matchPluginSettingsSearch(entries, rawQuery) {
    var tokens = String(rawQuery || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length || !Array.isArray(entries) || !entries.length) return [];
    var scored = [];
    for (var i = 0; i < entries.length; i++) {
      var entry = entries[i];
      if (!entry || !entry.label) continue;
      var usePrecomputed = typeof entry._labelLow === 'string' && typeof entry._metaLow === 'string' && entry._rawLabel === entry.label;
      var labelLow = usePrecomputed ? entry._labelLow : String(entry.label).toLowerCase();
      var metaLow;
      if (usePrecomputed) {
        metaLow = entry._metaLow;
      } else {
        var metaParts = [entry.path || '', entry.categoryTitle || '', entry.description || ''];
        if (Array.isArray(entry.keywords)) metaParts.push(entry.keywords.join(' '));
        metaLow = metaParts.join(' ').toLowerCase();
      }
      var total = 0;
      for (var tIdx = 0; tIdx < tokens.length; tIdx++) {
        var tok = tokens[tIdx];
        var pts = labelLow.indexOf(tok) === 0
          ? 4
          : (labelLow.indexOf(' ' + tok) !== -1
            ? 3
            : (labelLow.indexOf(tok) !== -1
              ? 2
              : (metaLow.indexOf(tok) !== -1 ? 1 : 0)));
        if (pts === 0) {
          total = 0;
          break;
        }
        total += pts;
      }
      if (total > 0) {
        scored.push({ entry: entry, score: total, idx: i });
      }
    }
    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.idx - b.idx;
    });
    return scored.map(function (s) { return s.entry; });
  }

  var exportedApi = {
    buildNativeSettingsPageCss,
    buildNativeSettingsPageHtml,
    doesPredictionTouchGoogleDirectApi,
    initContextSettingsUI,
    renderContextSettingsUI,
    buildCompactionProgressPageHtml,
    renderCompactionProgressPage,
    buildHostAccountsPageHtml,
    initHostAccountsPage,
    renderHostAccountsPage,
    buildComposerGlowPageHtml,
    initComposerGlowPage,
    renderComposerGlowPage,
    beginAccountQuotaRefreshMotion,
    completeAccountQuotaRefreshMotion,
    abortAllAccountQuotaRefreshMotions,
    buildAccountQuotaBarsSpec,
    buildAccountsTokenCalibrationIndex,
    resolveAccountBarTokenEstimate,
    resolveAccountVerifiedModelsMeta,
    formatHumanPoolTitle,
    SETTINGS_SUBPAGES,
    resolveSubpageForSection,
    setContextSettingsView,
    bindLiquidGlassPillTabs,
    enhanceNativeSelect,
    closeAllNativeDropdowns,
    buildPluginSettingsSearchIndex,
    getPluginSettingsSearchIndexCacheStats,
    clearPluginSettingsSearchIndexCacheForTest,
    matchPluginSettingsSearch,
    SETTING_SINCE_VERSIONS,
    normalizeSettingVersion,
    isSettingNewInCurrentVersion,
    resolveSettingSinceVersion,
    syncSettingVersionBadges
  };
  exportedApi.AGContextSettingsUI = exportedApi;
  if (typeof globalThis !== 'undefined') {
    globalThis.AGContextSettingsUI = exportedApi;
  }
  if (typeof window !== 'undefined') {
    window.AGContextSettingsUI = exportedApi;
  }
  return exportedApi;
})();
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    buildNativeSettingsPageCss,
    buildNativeSettingsPageHtml,
    doesPredictionTouchGoogleDirectApi,
    initContextSettingsUI,
    renderContextSettingsUI,
    buildCompactionProgressPageHtml,
    renderCompactionProgressPage,
    buildHostAccountsPageHtml,
    initHostAccountsPage,
    renderHostAccountsPage,
    buildComposerGlowPageHtml,
    initComposerGlowPage,
    renderComposerGlowPage,
    beginAccountQuotaRefreshMotion,
    completeAccountQuotaRefreshMotion,
    abortAllAccountQuotaRefreshMotions,
    buildAccountQuotaBarsSpec,
    buildAccountsTokenCalibrationIndex,
    resolveAccountBarTokenEstimate,
    resolveAccountVerifiedModelsMeta,
    formatHumanPoolTitle,
    SETTINGS_SUBPAGES,
    resolveSubpageForSection,
    setContextSettingsView,
    bindLiquidGlassPillTabs,
    enhanceNativeSelect,
    closeAllNativeDropdowns,
    buildPluginSettingsSearchIndex,
    getPluginSettingsSearchIndexCacheStats,
    clearPluginSettingsSearchIndexCacheForTest,
    matchPluginSettingsSearch,
    SETTING_SINCE_VERSIONS,
    normalizeSettingVersion,
    isSettingNewInCurrentVersion,
    resolveSettingSinceVersion,
    syncSettingVersionBadges,
    AGContextSettingsUI
  };
}
