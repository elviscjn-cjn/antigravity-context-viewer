/**
 * Antigravity 统一上下文右键分发器与原生风菜单模块 (context-menu-hub.js)
 *
 * 第三方实现参考声明：
 * 对话区本地文件链接选择器与右键弹出交互参考自 agy-powertools (MIT License) 的
 * lib/native-ui.js (showFileContextMenu)。
 *
 * 职责：
 * 1. 作为统一 contextmenu 分发器，避免多模块重复注册冲突。
 * 2. 左侧会话行右键：提供「设置状态 › 9 种状态 / 清除状态」、「导出会话」与「更多原生选项」。
 * 3. 对话区本地文件链接右键：提供「在资源管理器中显示 / 在 Finder 中显示」与「复制文件路径」，
 *    对普通文本、普通网页链接、图片与代码块不做任何拦截，保持宿主原生右键。
 * 4. 暴露幂等 start() / dispose() 以支持运行时热切换与启停门禁。
 */
(function (rootScope) {
  'use strict';

  const CONTEXT_MENU_I18N = {
    'zh-CN': {
      revealWindows: '在资源管理器中显示',
      revealMac: '在 Finder 中显示',
      revealLinux: '在文件管理器中显示',
      openDefault: '使用默认应用打开',
      openAsPlainText: '以纯文本打开',
      openWith: '选择打开方式',
      openInExternalBrowser: '在外部浏览器中打开',
      executableBlockedLabel: '禁止直接运行可执行文件',
      executableBlockedHint: '出于安全考虑已禁止直接运行可执行文件，可使用打开方式或在文件夹中查看',
      openedAsTextHint: '已以纯文本安全打开脚本文件',
      uncBlockedHint: '出于安全考虑已拦截远程网络路径，仅允许复制路径',
      openFailedHint: '无法打开该文件',
      browserOpenedHint: '已在外部浏览器中打开',
      htmlGuardTitle: '检测到大体积或压缩 HTML，内置源码预览易导致卡死',
      htmlGuardSafeRender: '侧栏安全渲染预览',
      htmlGuardOpenBrowser: '外部浏览器打开',
      htmlGuardStillPreview: '仍用内置预览',
      htmlGuardDismiss: '关闭',
      copyFilePath: '复制文件路径',
      copiedPath: '已复制路径',
      parentOpenedHint: '目标文件已删除，已打开所在目录',
      pathNotFoundHint: '路径不存在',
      revealFailedHint: '无法打开文件管理器',
      setStatus: '设置状态',
      clearStatus: '清除状态',
      exportSession: '导出会话',
      nativeMoreOptions: '更多原生选项',
      openInAuxTab: '在侧栏新标签页打开',
      openInLightbox: '灯箱预览',
      treeNewFile: '新建文件',
      treeNewFolder: '新建文件夹',
      treeRename: '重命名',
      treeCopy: '复制',
      treeCut: '剪切',
      treePaste: '粘贴',
      treeTrash: '移至回收站',
      treeCopyAbsPath: '复制绝对路径',
      treeCopyRelPath: '复制相对路径',
      treeCopyName: '复制文件名',
      treePromptNewFile: '输入新文件名',
      treePromptNewFolder: '输入新文件夹名',
      treePromptRename: '输入新名称',
      treeConfirmTrashTitle: '移至系统回收站',
      treeConfirmTrashBody: '确定将此项移至系统回收站？可在回收站中恢复。',
      treeConfirmNonEmptyDir: '此文件夹非空，确定将其移至系统回收站？',
      treeConfirmBtn: '移至回收站',
      treeCancelBtn: '取消',
      treeOkBtn: '确定',
      treeErrOutside: '路径超出当前工作区围栏，已拦截',
      treeErrSymlink: '检测到工作区内软链接或越界目标，已拦截',
      treeErrProtected: '工作区根目录与 .git 资产受保护，禁止修改或删除',
      treeErrTrashUnavailable: '当前环境无系统回收站能力，为防不可逆丢失已拒绝删除',
      treeErrExists: '目标位置已存在同名文件或文件夹',
      treeErrInvalidName: '文件名无效或包含系统保留字符',
      treeErrPathTooLong: '文件路径超过系统长度限制，请缩短名称或目录层级',
      treeErrSelfNest: '不能将文件夹复制或移动到自身或其子目录内',
      treeErrPermission: '系统拒绝访问或无写入权限，请检查目录权限或只读属性',
      treeErrLocked: '文件或目录正被其他程序占用，请关闭占用程序后重试',
      treeErrReservedName: '名称属于 Windows 系统保留设备名，例如 CON 或 NUL，请更换名称',
      treeErrDiskFull: '目标磁盘可用空间不足，请清理磁盘空间后重试',
      treeErrNotFound: '目标文件或目录已不存在，请刷新文件列表后重试',
      treeErrFailed: '文件操作失败，请检查权限后重试',
      treeRefresh: '刷新文件列表',
      openFolderWindows: '在资源管理器中打开',
      openFolderMac: '在 Finder 中打开',
      openFolderLinux: '在文件管理器中打开',
      treeCopiedClip: '已复制，可在目录或空白处右键粘贴',
      treeCutClip: '已剪切，可在目标目录或空白处右键粘贴',
      treeDoneHint: '操作已完成',
      rescueDockBtn: '侧栏救援',
      rescueDockTitle: '一键清除卡死的侧栏面板状态',
      rescueConfirmTitle: '清除所有会话的侧栏状态？',
      rescueConfirmBody: '将清除所有会话记住的侧栏标签与打开状态以解除超长 HTML 卡死，聊天记录、草稿与原文件保留。确定继续吗？',
      rescueConfirmApply: '确认清除',
      rescueDoneToast: '已清除侧栏状态，请重新打开受影响会话',
      rescueRestartToast: '已清理保存的侧栏状态，请重启客户端生效',
      rescueFailToast: '侧栏救援未能完整完成，请检查设置页或重启客户端'
    },
    'zh-TW': {
      revealWindows: '在檔案總管中顯示',
      revealMac: '在 Finder 中顯示',
      revealLinux: '在檔案管理員中顯示',
      openDefault: '使用預設應用程式開啟',
      openAsPlainText: '以純文字開啟',
      openWith: '選擇開啟方式',
      openInExternalBrowser: '在外部瀏覽器中開啟',
      executableBlockedLabel: '禁止直接執行可執行檔',
      executableBlockedHint: '出於安全考量已禁止直接執行可執行檔，可使用開啟方式或在資料夾中檢視',
      openedAsTextHint: '已以純文字安全開啟腳本檔案',
      uncBlockedHint: '出於安全考量已攔截遠端網路路徑，僅允許複製路徑',
      openFailedHint: '無法開啟該檔案',
      browserOpenedHint: '已在外部瀏覽器中開啟',
      htmlGuardTitle: '偵測到大體積或壓縮 HTML，內建原始碼預覽易導致卡死',
      htmlGuardSafeRender: '側欄安全渲染預覽',
      htmlGuardOpenBrowser: '外部瀏覽器開啟',
      htmlGuardStillPreview: '仍用內建預覽',
      htmlGuardDismiss: '關閉',
      copyFilePath: '複製檔案路徑',
      copiedPath: '已複製路徑',
      parentOpenedHint: '目標檔案已刪除，已開啟所在目錄',
      pathNotFoundHint: '路徑不存在',
      revealFailedHint: '無法開啟檔案管理員',
      setStatus: '設定狀態',
      clearStatus: '清除狀態',
      exportSession: '匯出工作階段',
      nativeMoreOptions: '更多原生選項',
      openInAuxTab: '在側欄新分頁開啟',
      openInLightbox: '燈箱預覽',
      treeNewFile: '新增檔案',
      treeNewFolder: '新增資料夾',
      treeRename: '重新命名',
      treeCopy: '複製',
      treeCut: '剪下',
      treePaste: '貼上',
      treeTrash: '移至資源回收筒',
      treeCopyAbsPath: '複製絕對路徑',
      treeCopyRelPath: '複製相對路徑',
      treeCopyName: '複製檔案名稱',
      treePromptNewFile: '輸入新檔案名稱',
      treePromptNewFolder: '輸入新資料夾名稱',
      treePromptRename: '輸入新名稱',
      treeConfirmTrashTitle: '移至系統資源回收筒',
      treeConfirmTrashBody: '確定將此項目移至系統資源回收筒？可在回收筒中還原。',
      treeConfirmNonEmptyDir: '此資料夾非空，確定將其移至系統資源回收筒？',
      treeConfirmBtn: '移至資源回收筒',
      treeCancelBtn: '取消',
      treeOkBtn: '確定',
      treeErrOutside: '路徑超出目前工作區圍欄，已攔截',
      treeErrSymlink: '偵測到工作區內符號連結或越界目標，已攔截',
      treeErrProtected: '工作區根目錄與 .git 資產受保護，禁止修改或刪除',
      treeErrTrashUnavailable: '目前環境無系統回收筒能力，為防不可逆遺失已拒絕刪除',
      treeErrExists: '目標位置已存在同名檔案或資料夾',
      treeErrInvalidName: '檔案名稱無效或包含系統保留字元',
      treeErrPathTooLong: '檔案路徑超過系統長度限制，請縮短名稱或目錄層級',
      treeErrSelfNest: '不能將資料夾複製或移動到自身或其子目錄內',
      treeErrPermission: '系統拒絕存取或無寫入權限，請檢查目錄權限或唯讀屬性',
      treeErrLocked: '檔案或目錄正被其他程式佔用，請關閉佔用程式後重試',
      treeErrReservedName: '名稱屬於 Windows 系統保留裝置名，例如 CON 或 NUL，請更換名稱',
      treeErrDiskFull: '目標磁碟可用空間不足，請清理空間後重試',
      treeErrNotFound: '目標檔案或目錄已不存在，請重新整理列表後重試',
      treeErrFailed: '檔案操作失敗，請檢查權限後重試',
      treeRefresh: '重新整理檔案列表',
      openFolderWindows: '在檔案總管中開啟',
      openFolderMac: '在 Finder 中開啟',
      openFolderLinux: '在檔案管理員中開啟',
      treeCopiedClip: '已複製，可在目錄或空白處右鍵貼上',
      treeCutClip: '已剪下，可在目標目錄或空白處右鍵貼上',
      treeDoneHint: '操作已完成',
      rescueDockBtn: '側欄救援',
      rescueDockTitle: '一鍵清除卡死的側欄面板狀態',
      rescueConfirmTitle: '清除所有對話的側欄狀態？',
      rescueConfirmBody: '將清除所有對話記住的側欄分頁與開啟狀態以解除超長 HTML 卡死，聊天記錄、草稿與原檔保留。確定繼續嗎？',
      rescueConfirmApply: '確認清除',
      rescueDoneToast: '已清除側欄狀態，請重新開啟受影響對話',
      rescueRestartToast: '已清理儲存的側欄狀態，請重啟用戶端生效',
      rescueFailToast: '側欄救援未能完整完成，請檢查設定頁或重啟用戶端'
    },
    en: {
      revealWindows: 'Reveal in File Explorer',
      revealMac: 'Reveal in Finder',
      revealLinux: 'Reveal in File Manager',
      openDefault: 'Open with default app',
      openAsPlainText: 'Open as plain text',
      openWith: 'Open with...',
      openInExternalBrowser: 'Open in external browser',
      executableBlockedLabel: 'Executable direct open blocked',
      executableBlockedHint: 'Direct execution of executable files is blocked for safety; use Open with or reveal in folder',
      openedAsTextHint: 'Opened script safely as plain text',
      uncBlockedHint: 'Remote network paths are blocked for safety; only copying path is allowed',
      openFailedHint: 'Unable to open file',
      browserOpenedHint: 'Opened in external browser',
      htmlGuardTitle: 'Large or minified HTML detected; built-in source preview may freeze',
      htmlGuardSafeRender: 'Safe sidebar preview',
      htmlGuardOpenBrowser: 'Open in browser',
      htmlGuardStillPreview: 'Open built-in preview',
      htmlGuardDismiss: 'Dismiss',
      copyFilePath: 'Copy file path',
      copiedPath: 'File path copied',
      parentOpenedHint: 'File was deleted, opened parent folder instead',
      pathNotFoundHint: 'Path does not exist',
      revealFailedHint: 'Unable to open file manager',
      setStatus: 'Set status',
      clearStatus: 'Clear status',
      exportSession: 'Export conversation',
      nativeMoreOptions: 'More native options',
      openInAuxTab: 'Open in sidebar new tab',
      openInLightbox: 'Open in lightbox',
      treeNewFile: 'New file',
      treeNewFolder: 'New folder',
      treeRename: 'Rename',
      treeCopy: 'Copy',
      treeCut: 'Cut',
      treePaste: 'Paste',
      treeTrash: 'Move to Trash',
      treeCopyAbsPath: 'Copy absolute path',
      treeCopyRelPath: 'Copy relative path',
      treeCopyName: 'Copy file name',
      treePromptNewFile: 'Enter new file name',
      treePromptNewFolder: 'Enter new folder name',
      treePromptRename: 'Enter new name',
      treeConfirmTrashTitle: 'Move to Trash',
      treeConfirmTrashBody: 'Move this item to the system Trash? You can restore it from Trash.',
      treeConfirmNonEmptyDir: 'This folder is not empty. Move it to the system Trash?',
      treeConfirmBtn: 'Move to Trash',
      treeCancelBtn: 'Cancel',
      treeOkBtn: 'OK',
      treeErrOutside: 'Path is outside the active workspace fence',
      treeErrSymlink: 'Blocked interior symlink or out-of-workspace link',
      treeErrProtected: 'Workspace root and .git assets are protected',
      treeErrTrashUnavailable: 'System Trash is unavailable; deletion refused to prevent permanent loss',
      treeErrExists: 'A file or folder with that name already exists',
      treeErrInvalidName: 'Invalid or reserved file name',
      treeErrPathTooLong: 'Path exceeds OS length limit; shorten the name or folder depth',
      treeErrSelfNest: 'Cannot copy or move a folder into itself or a subfolder',
      treeErrPermission: 'Permission denied by OS; check folder permissions or read-only flags',
      treeErrLocked: 'File or folder is in use by another process; close it and retry',
      treeErrReservedName: 'Name is a Windows reserved device name such as CON or NUL; choose another name',
      treeErrDiskFull: 'Insufficient disk space on target drive',
      treeErrNotFound: 'Target file or folder no longer exists; refresh the file list',
      treeErrFailed: 'File operation failed; check permissions and retry',
      treeRefresh: 'Refresh file list',
      openFolderWindows: 'Open in File Explorer',
      openFolderMac: 'Open in Finder',
      openFolderLinux: 'Open in File Manager',
      treeCopiedClip: 'Copied; right-click a folder or blank area to paste',
      treeCutClip: 'Cut; right-click a destination folder or blank area to paste',
      treeDoneHint: 'Done',
      rescueDockBtn: 'Reset panels',
      rescueDockTitle: 'Reset frozen side panel state',
      rescueConfirmTitle: 'Reset side panels for all conversations?',
      rescueConfirmBody: 'Clears remembered side panel tabs and open states so frozen HTML previews stop reopening. Chat history, drafts and files are kept.',
      rescueConfirmApply: 'Reset panels',
      rescueDoneToast: 'Side panels reset. Reopen the affected conversation.',
      rescueRestartToast: 'Saved panel state cleared. Restart the app to take effect.',
      rescueFailToast: 'Could not fully reset side panels. Try from Settings or restart.'
    }
  };

  const VALID_PANEL_RESCUE_POSITIONS = new Set([
    'off', 'sidebar-nav', 'sidebar-panel-bar'
  ]);
  function normalizePanelRescuePosition(raw) {
    const v = String(raw || '').trim().toLowerCase();
    return VALID_PANEL_RESCUE_POSITIONS.has(v) ? v : 'off';
  }

  function readFiberPropsSafe(node, maxDepth = 24) {
    if (!node || typeof node !== 'object') return [];
    const results = [];
    const limit = Math.max(4, Math.min(32, Number(maxDepth) || 24));
    try {
      const keys = Object.keys(node);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k.startsWith('__reactProps$')) {
          const p = node[k];
          if (p && typeof p === 'object') results.push(p);
        } else if (k.startsWith('__reactFiber$')) {
          let fiber = node[k];
          for (let depth = 0; depth < limit && fiber; depth++) {
            if (fiber.memoizedProps && typeof fiber.memoizedProps === 'object') {
              results.push(fiber.memoizedProps);
            }
            if (fiber.child?.memoizedProps && typeof fiber.child.memoizedProps === 'object') {
              results.push(fiber.child.memoizedProps);
            }
            fiber = fiber.return || null;
          }
        }
      }
    } catch { }
    return results;
  }

  function isSingleFileTreeRowCandidate(node, sidebarEl = null) {
    if (!node || node.nodeType !== 1 || node === sidebarEl) return false;
    const role = String(node.getAttribute?.('role') || '').toLowerCase();
    if (role === 'tree' || role === 'group') return false;
    const tid = node.getAttribute?.('data-testid') || '';
    if (tid === 'tab-file-tree-sidebar') return false;
    if (role === 'treeitem' || tid === 'file-tree-node-icon' || node.hasAttribute?.('data-file-list-item')) {
      return true;
    }
    if (node.hasAttribute?.('data-file-path') || node.hasAttribute?.('data-uri') || node.hasAttribute?.('data-local-path')) {
      return true;
    }
    if (typeof node.querySelectorAll === 'function') {
      const treeItems = node.querySelectorAll('[role="treeitem"]');
      if (treeItems && treeItems.length > 0) return false;
      const icons = node.querySelectorAll('[data-testid="file-tree-node-icon"]');
      return Boolean(icons && icons.length === 1);
    }
    return Boolean(node.querySelector?.('[data-testid="file-tree-node-icon"]'));
  }

  function extractWorkspaceTreeNodeFromEvent(targetEl, composedPath = null) {
    if (!targetEl || typeof targetEl !== 'object') return null;
    const nodes = Array.isArray(composedPath) && composedPath.length ? composedPath : [targetEl];
    let sidebarEl = null;
    let rowEl = null;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (!n || n.nodeType !== 1) continue;
      const tid = n.getAttribute?.('data-testid') || '';
      if (tid === 'tab-file-tree-sidebar' || /file-tree|workspace-files/i.test(tid)) {
        if (tid !== 'file-tree-node-icon' && tid !== 'file-tree-vcs-dot') {
          sidebarEl = n;
          break;
        }
      }
      if (!rowEl && isSingleFileTreeRowCandidate(n, sidebarEl)) {
        if (tid === 'file-tree-node-icon') {
          const treeItemAnc = n.closest?.('[role="treeitem"]') || null;
          if (treeItemAnc) {
            rowEl = treeItemAnc;
          } else {
            const p1 = n.parentElement;
            const p2 = p1?.parentElement;
            rowEl = (p2 && isSingleFileTreeRowCandidate(p2, sidebarEl)) ? p2 : p1;
          }
        } else {
          rowEl = n;
        }
      }
    }
    if (!sidebarEl && typeof targetEl.closest === 'function') {
      sidebarEl = targetEl.closest('[data-testid="tab-file-tree-sidebar"], [data-testid*="file-tree"]');
    }
    if (!sidebarEl) return null;
    if (targetEl.closest?.('[data-testid="file-tree-filter-input"], [data-testid="file-tree-filter-clear"], input, textarea, button[aria-label*="refresh" i], button[aria-label*="\u5237\u65b0"]')) {
      return null;
    }
    if (!rowEl && typeof targetEl.closest === 'function') {
      rowEl = targetEl.closest('[role="treeitem"]') || null;
    }
    if (!rowEl && typeof targetEl.closest === 'function') {
      const iconHost = targetEl.closest('[data-testid="file-tree-node-icon"]');
      if (iconHost) {
        const p1 = iconHost.parentElement;
        const p2 = p1?.parentElement;
        rowEl = iconHost.closest?.('[role="treeitem"]')
          || ((p2 && isSingleFileTreeRowCandidate(p2, sidebarEl)) ? p2 : p1);
      } else {
        let cur = targetEl;
        while (cur && cur !== sidebarEl) {
          if (isSingleFileTreeRowCandidate(cur, sidebarEl)) {
            rowEl = cur;
            break;
          }
          cur = cur.parentElement;
        }
      }
    }

    const workspaceRoots = [];
    const seenRoots = new Set();
    const pushRoot = (u) => {
      if (typeof u !== 'string' || !u.trim()) return;
      const clean = decodeLocalPathForCopy(u.trim()) || u.trim();
      if (clean && !seenRoots.has(clean)) { seenRoots.add(clean); workspaceRoots.push(clean); }
    };
    const collectRootsFromProps = (propsList) => {
      for (const props of propsList) {
        if (Array.isArray(props.rootUris)) props.rootUris.forEach(pushRoot);
        if (Array.isArray(props.workspaceUris)) props.workspaceUris.forEach(pushRoot);
        if (typeof props.workspaceUri === 'string') pushRoot(props.workspaceUri);
        if (typeof props.workspaceRoot === 'string') pushRoot(props.workspaceRoot);
      }
    };
    const attrRoot = sidebarEl.getAttribute?.('data-workspace-root') || sidebarEl.getAttribute?.('data-root-uri') || '';
    if (attrRoot) pushRoot(attrRoot);
    collectRootsFromProps(readFiberPropsSafe(sidebarEl, 24));

    if (!rowEl || rowEl === sidebarEl) {
      if (!workspaceRoots.length) {
        const sampleNode = sidebarEl.querySelector?.('[role="treeitem"], [data-testid="file-tree-node-icon"]') || null;
        if (sampleNode) collectRootsFromProps(readFiberPropsSafe(sampleNode, 24));
      }
      return {
        kind: 'blank',
        isBlank: true,
        rowEl: null,
        sidebarEl,
        rawUri: workspaceRoots[0] || '',
        isDirectory: true,
        relativePath: '',
        workspaceRoots,
        source: 'blank-area'
      };
    }

    const iconEl = rowEl.querySelector?.('[data-testid="file-tree-node-icon"]');
    const rowAndIconProps = [...readFiberPropsSafe(iconEl, 24), ...readFiberPropsSafe(rowEl, 24)];
    collectRootsFromProps(rowAndIconProps);

    const explicitAttrs = [
      rowEl.getAttribute?.('data-file-path'),
      rowEl.getAttribute?.('data-local-path'),
      rowEl.getAttribute?.('data-uri'),
      rowEl.getAttribute?.('data-ag-file-path'),
      rowEl.querySelector?.('a[href^="file:"]')?.getAttribute?.('href')
    ];
    for (const raw of explicitAttrs) {
      if (typeof raw === 'string' && raw.trim() && looksLikeLocalPathString(raw.trim())) {
        const isDirAttr = rowEl.getAttribute?.('data-is-directory') === 'true'
          || rowEl.getAttribute?.('data-entry-type') === 'directory'
          || rowEl.hasAttribute?.('aria-expanded');
        return {
          kind: isDirAttr ? 'directory' : 'file',
          isBlank: false,
          rowEl,
          sidebarEl,
          rawUri: raw.trim(),
          isDirectory: isDirAttr,
          relativePath: '',
          workspaceRoots,
          source: 'dom-attr'
        };
      }
    }

    const candidateProps = rowAndIconProps;
    for (const p of candidateProps) {
      const entry = p.entry && typeof p.entry === 'object' ? p.entry : null;
      const rawUri = entry?.uri || p.uri || p.fileUri || p.filePath || p.absolutePath || '';
      if (typeof rawUri === 'string' && rawUri.trim() && (looksLikeLocalPathString(rawUri.trim()) || /^file:/i.test(rawUri.trim()))) {
        const isDirectory = Boolean(
          p.isDirectory === true || entry?.isDirectory === true || entry?.fileType === 2 || p.fileType === 2
        );
        return {
          kind: isDirectory ? 'directory' : 'file',
          isBlank: false,
          rowEl,
          sidebarEl,
          rawUri: rawUri.trim(),
          isDirectory,
          relativePath: typeof p.relativePath === 'string' ? p.relativePath : '',
          workspaceRoots,
          source: 'react-fiber'
        };
      }
    }

    const labelEl = rowEl.querySelector?.('.truncate, span, div:last-child') || rowEl;
    const itemName = String(labelEl?.textContent || '').trim();
    if (!itemName) return null;
    const allRows = Array.from(sidebarEl.querySelectorAll?.('[role="treeitem"], [data-testid="file-tree-node-icon"]') || [])
      .map(ic => (ic.getAttribute?.('role') === 'treeitem' ? ic : (ic.closest?.('[role="treeitem"]') || ic.parentElement?.parentElement || ic.parentElement)))
      .filter((v, idx, arr) => v && arr.indexOf(v) === idx);
    const getDepth = (r) => {
      try { return r.querySelectorAll?.('.w-2\\.5.border-r, [data-tree-indent]').length || 0; }
      catch { return 0; }
    };
    const idx = allRows.indexOf(rowEl);
    const parts = [itemName];
    if (idx > 0) {
      let wantDepth = getDepth(rowEl) - 1;
      for (let i = idx - 1; i >= 0 && wantDepth >= 0; i--) {
        const d = getDepth(allRows[i]);
        if (d === wantDepth) {
          const ancestorName = String((allRows[i].querySelector?.('.truncate') || allRows[i]).textContent || '').trim();
          if (ancestorName) parts.unshift(ancestorName);
          wantDepth--;
        }
      }
    }
    const isDirFallback = rowEl.hasAttribute?.('aria-expanded') === true;
    return {
      kind: isDirFallback ? 'directory' : 'file',
      isBlank: false,
      rowEl,
      sidebarEl,
      rawUri: '',
      isDirectory: isDirFallback,
      relativePath: parts.join('/'),
      workspaceRoots,
      needsBackendVerify: true,
      source: 'tree-hierarchy'
    };
  }

  function triggerWorkspaceTreeRefresh(doc, sidebarEl = null) {
    try {
      const root = sidebarEl || doc?.querySelector?.('[data-testid="tab-file-tree-sidebar"]');
      if (!root || typeof root.querySelectorAll !== 'function') return false;
      const btns = Array.from(root.querySelectorAll('button') || []);
      const refreshRe = /refresh|reload|\u5237\u65b0|\u91cd\u65b0\u6574\u7406/i;
      for (const btn of btns) {
        const label = `${btn.getAttribute?.('aria-label') || ''} ${btn.getAttribute?.('title') || ''} ${btn.getAttribute?.('data-testid') || ''}`;
        if (refreshRe.test(label)) {
          btn.click();
          return true;
        }
        for (const p of readFiberPropsSafe(btn)) {
          if (p.icon === 'refresh' || p.name === 'refresh' || (typeof p.tooltip === 'string' && refreshRe.test(p.tooltip))) {
            btn.click();
            return true;
          }
        }
      }
    } catch { }
    return false;
  }

  const NATIVE_PASSTHROUGH_EXT_RE = /\.(?:md|markdown|mdx|pdf)$/i;
  const PANEL_RESCUE_STYLE_ID = 'ag-panel-rescue-dock-style';

  function safeDecodePercentForPassthrough(input) {
    try {
      return decodeURIComponent(input);
    } catch {
      return String(input || '').replace(/(?:%[0-9A-Fa-f]{2})+/g, (seq) => {
        try { return decodeURIComponent(seq); } catch { return seq; }
      });
    }
  }

  function isNativePassthroughFile(rawUriOrPath) {
    let s = String(rawUriOrPath || '').trim();
    if (!s) return false;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(s)) {
      s = s.split(/[?#]/)[0];
      if (/^file:\/\//i.test(s)) {
        try {
          s = safeDecodePercentForPassthrough(new URL(s).pathname);
        } catch {
          s = safeDecodePercentForPassthrough(s.replace(/^file:\/\/(?:localhost)?/i, ''));
        }
      } else if (/%[0-9A-Fa-f]{2}/.test(s)) {
        s = safeDecodePercentForPassthrough(s);
      }
      s = s.replace(/[\\/]+$/, '');
      return NATIVE_PASSTHROUGH_EXT_RE.test(s);
    }
    s = s.replace(/[\\/]+$/, '');
    if (/%[0-9A-Fa-f]{2}/.test(s)) s = safeDecodePercentForPassthrough(s);
    const lastSep = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
    const base = lastSep >= 0 ? s.slice(lastSep + 1) : s;
    if (!base) return false;
    const stripped = base.replace(/(\.[A-Za-z][A-Za-z0-9]{0,9})[?#].*$/, '$1');
    return NATIVE_PASSTHROUGH_EXT_RE.test(stripped);
  }

  function sanitizeRescueNavBtnClass(refBtn) {
    return String(refBtn?.className || '')
      .split(/\s+/)
      .filter((tok) => tok && !/^(?:bg-|border(?:$|-)|shadow(?:$|-)|ring(?:$|-)|text-(?:foreground|secondary-foreground|muted-foreground|white|black|center|right|end)(?:$|\/)|justify-(?:center|between|around|evenly|end)$|items-(?:start|end|stretch|baseline)$|self-center$|mx-auto$|w-auto$|inline-flex$|is-active$|active$|selected$|font-(?:semibold|bold|extrabold|black|\[\d+\])$|ag-sidebar-insights-nav-btn$|ag-panel-rescue-dock-btn$)/.test(tok))
      .join(' ')
      .trim();
  }

  function isSampledInkMatchingTheme(colorStr, isLightTheme) {
    const m = String(colorStr || '').match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
    if (!m) return false;
    const alpha = m[4] == null ? 1 : Number(m[4]);
    if (!Number.isFinite(alpha) || alpha <= 0.1) return false;
    const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255;
    return isLightTheme ? lum < 0.58 : lum > 0.42;
  }

  function ensurePanelRescueDockHostStyle(doc) {
    if (!doc || !doc.head) return;
    const css = `
      [data-ag-rescue-row="true"][data-ag-rescue-row-pos="sidebar-panel-bar"] {
        display: block !important;
        box-sizing: border-box !important;
        width: 100% !important;
        flex: 0 0 auto !important;
        padding: var(--ag-rescue-bar-row-pad, 2px 8px) !important;
        margin: 0 !important;
      }
      #ag-panel-rescue-dock-btn {
        box-sizing: border-box !important;
        border: none !important;
        border-width: 0px !important;
        background: transparent !important;
        background-color: transparent !important;
        box-shadow: none !important;
        cursor: pointer !important;
        outline: none !important;
        user-select: none !important;
        -webkit-app-region: no-drag !important;
        app-region: no-drag !important;
        color: var(--ag-rescue-inactive-color, var(--secondary-foreground, var(--ag-host-fg, var(--foreground, var(--ag-rescue-fallback-color, inherit))))) !important;
        transition: background-color 120ms ease !important;
      }
      #ag-panel-rescue-dock-btn[data-theme="light"] {
        --ag-rescue-fallback-color: #3f3f46;
        --ag-rescue-hover-bg: var(--ag-panel-row-hover, rgba(10, 10, 12, 0.055));
        --ag-rescue-active-color: var(--ag-host-fg, #18181b);
      }
      #ag-panel-rescue-dock-btn[data-theme="dark"] {
        --ag-rescue-fallback-color: #a1a1aa;
        --ag-rescue-hover-bg: var(--ag-panel-row-hover, rgba(255, 255, 255, 0.06));
        --ag-rescue-active-color: var(--ag-host-fg, #f4f4f5);
      }
      #ag-panel-rescue-dock-btn[data-ag-rescue-pos="sidebar-nav"],
      #ag-panel-rescue-dock-btn[data-ag-rescue-pos="sidebar-panel-bar"] {
        display: flex !important;
        flex-direction: row !important;
        align-items: center !important;
        justify-content: flex-start !important;
        width: 100% !important;
        min-width: 0 !important;
        text-align: left !important;
        gap: var(--ag-rescue-gap, 8px) !important;
        padding: 6px 8px;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 400;
        line-height: 1.35;
        position: static !important;
      }
      #ag-panel-rescue-dock-btn:hover {
        background: var(--sidebar-muted, var(--ag-rescue-hover-bg, rgba(128, 128, 128, 0.10))) !important;
        background-color: var(--sidebar-muted, var(--ag-rescue-hover-bg, rgba(128, 128, 128, 0.10))) !important;
        color: var(--ag-rescue-active-color, var(--foreground, var(--ag-host-fg, inherit))) !important;
      }
      #ag-panel-rescue-dock-btn:focus-visible {
        outline: 2px solid var(--primary, var(--ag-host-accent, #3274f6)) !important;
        outline-offset: -1px !important;
      }
      #ag-panel-rescue-dock-btn .ag-rescue-icon-wrap {
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
        flex: 0 0 auto !important;
        margin: 0 !important;
        padding: 0 !important;
        position: static !important;
        pointer-events: none !important;
      }
      #ag-panel-rescue-dock-btn .ag-rescue-icon {
        display: block !important;
        flex: 0 0 auto !important;
        margin: 0 !important;
        position: static !important;
        pointer-events: none !important;
      }
      #ag-panel-rescue-dock-btn .ag-rescue-lbl {
        flex: 0 1 auto !important;
        min-width: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        text-align: left !important;
        overflow: hidden !important;
        text-overflow: ellipsis !important;
        white-space: nowrap !important;
        pointer-events: none !important;
        font: inherit !important;
        line-height: inherit !important;
        letter-spacing: inherit !important;
        color: inherit !important;
      }
    `;
    const existing = doc.getElementById?.(PANEL_RESCUE_STYLE_ID);
    if (existing) {
      if (existing.textContent !== css) existing.textContent = css;
      return;
    }
    const st = doc.createElement('style');
    st.id = PANEL_RESCUE_STYLE_ID;
    st.textContent = css;
    doc.head.appendChild(st);
  }
  const TREE_MEDIA_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg|bmp|avif|mp4|webm|og[gv]|heic|heif|tiff?|psd|raw|dng|cr[23]|nef|arw|raf|orf|rw2|mkv|avi|mov|m4v|wmv|flv)$/i;
  const SIDEBAR_ROW_SELECTOR = '[data-testid="conversation-row-sidebar"], [data-ag-sb-result-row="true"], [data-ag-recent-row="true"]';
  const SIDEBAR_CONTEXT_MENU_MODES = Object.freeze(['enhanced', 'compat', 'native']);
  const VALID_SIDEBAR_CONTEXT_MENU_MODES = new Set(SIDEBAR_CONTEXT_MENU_MODES);
  const activeContextMenuHubsByDoc = new WeakMap();
  const delegatedNativeContextEvents = new WeakSet();
  let dispatchingDelegatedNativeCtxDepth = 0;

  function getContextMenuHubForDocument(doc) {
    if (!doc || typeof doc !== 'object') return null;
    return activeContextMenuHubsByDoc.get(doc) || null;
  }

  function resolveSidebarRecentApi(winObj = null) {
    if (typeof AGSidebarRecent !== 'undefined' && AGSidebarRecent) return AGSidebarRecent;
    if (rootScope && rootScope.AGSidebarRecent) return rootScope.AGSidebarRecent;
    if (winObj && winObj.AGSidebarRecent) return winObj.AGSidebarRecent;
    if (typeof require === 'function') {
      try { return require('./sidebar-recent.js'); } catch { }
    }
    return null;
  }

  function buildDelegatedContextMenuEvent(winObj, srcEv) {
    const init = {
      bubbles: true,
      cancelable: true,
      button: 2,
      buttons: 2,
      clientX: Number(srcEv?.clientX) || 0,
      clientY: Number(srcEv?.clientY) || 0,
      screenX: Number(srcEv?.screenX) || 0,
      screenY: Number(srcEv?.screenY) || 0
    };
    const MouseCtor = winObj?.MouseEvent || (typeof MouseEvent === 'function' ? MouseEvent : null);
    if (typeof MouseCtor === 'function') {
      try {
        return new MouseCtor('contextmenu', { ...init, view: winObj });
      } catch {
        try {
          return new MouseCtor('contextmenu', init);
        } catch { }
      }
    }
    return { type: 'contextmenu', view: winObj, ...init };
  }

  const RECENT_MENU_ITEM_ICONS = Object.freeze({
    rename: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    pin: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g transform="rotate(45 12 12)"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/></g></svg>',
    pinProject: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><line x1="12" y1="11" x2="12" y2="17"/><line x1="9" y1="14" x2="15" y2="14"/></svg>',
    unread: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="currentColor"/></svg>',
    copy: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    fork: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="5" r="2.5"/><circle cx="6" cy="19" r="2.5"/><circle cx="18" cy="9" r="2.5"/><path d="M6 7.5v9"/><path d="M18 11.5c0 3-2.5 4.5-12 4.5"/></svg>',
    split: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="12" y1="4" x2="12" y2="20"/></svg>',
    archive: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="5" rx="1.5"/><path d="M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M10 13h4"/></svg>',
    trash: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4a1.5 1.5 0 0 1 1.5-1.5h5A1.5 1.5 0 0 1 16 4v2"/><path d="M19 6v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>',
    status: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9 14c.8 1 2 1.5 3 1.5s2.2-.5 3-1.5" stroke-linecap="round"/><circle cx="9.2" cy="10" r="1" fill="currentColor"/><circle cx="14.8" cy="10" r="1" fill="currentColor"/></svg>',
    exportDoc: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>'
  });

  function normalizeSidebarContextMenuMode(raw, fallbackEnabled = true) {
    if (typeof raw === 'string') {
      const v = raw.trim().toLowerCase();
      if (VALID_SIDEBAR_CONTEXT_MENU_MODES.has(v)) return v;
    }
    return fallbackEnabled === false ? 'native' : 'enhanced';
  }

  function isNativeContextMenuCompatSupported(win, options) {
    if (options && typeof options.onStageNativeContextMenu === 'function') return true;
    const api = win && win.contextMeterAPI;
    return typeof api?.stageNativeContextMenu === 'function'
      && typeof api?.onNativeContextMenuAction === 'function';
  }
  const CONVERSATION_SCOPE_SELECTOR = '[data-testid="agent-response"], [data-testid="user-input-step"], [data-testid="conversation-view"], [data-testid="cascade-message"], [data-testid="message-list"], [data-testid="assistant-message"], [data-testid="user-message-content"], [data-testid="mcp-tool-step"], [data-markdown-root], [data-role="assistant"], [data-role="user"]';
  const FILE_LIST_SCOPE_SELECTOR = '[data-testid*="file-list"], [data-testid*="file-tree"], [data-testid*="changed-files"], [data-testid*="artifact-list"], [data-file-list-item]';
  const PLUGIN_VIEW_FILE_SCOPE_SELECTOR = '#ag-context-insights-page, #fsp-root, #panel';
  const EXTRA_FILE_CONTEXT_SCOPE_SELECTOR = '[data-testid*="file-tree"], [data-testid*="file-list"], [data-testid*="artifact"], [data-testid*="changed-files"], [data-file-list-item], #ag-context-insights-page, #fsp-root, #panel';
  const OWN_MENU_OVERLAY_SELECTOR = '#ag-context-menu-hub-host, #ag-html-guard-banner-host, [data-ag-file-preview-actions="true"]';
  const PREVIEW_HEADER_SELECTOR = '[data-testid="file-preview-header"], [data-testid="artifact-preview-header"], [data-testid="preview-header"], [data-file-preview-header="true"]';
  const FILE_LINK_SELECTOR = '[data-uri^="file://"], a[href^="file://"], [data-file-path], [data-local-path], [data-ag-file-path], [data-fsp-pv-path]';
  const PREVIEW_ACTION_STYLE_ID = 'ag-file-preview-actions-style';

  function markMenuPluginNode(node) {
    if (!node) return node;
    if (typeof markPluginOwnedNode === 'function') {
      try { markPluginOwnedNode(node); } catch { }
    } else if (typeof globalThis !== 'undefined' && typeof globalThis.__AG_MARK_PLUGIN_NODE__ === 'function') {
      try { globalThis.__AG_MARK_PLUGIN_NODE__(node); } catch { }
    }
    try {
      if (node.getAttribute?.('data-ag-plugin-i18n') !== 'true') {
        node.setAttribute?.('data-ag-plugin-i18n', 'true');
      }
    } catch { }
    try { node.classList?.add?.('ag-i18n-skip-editor-instance'); } catch { }
    return node;
  }

  function resolveEventComposedPath(ev) {
    try {
      if (ev && typeof ev.composedPath === 'function') {
        const pathArr = ev.composedPath();
        if (Array.isArray(pathArr) && pathArr.length > 0) {
          return pathArr.filter(Boolean);
        }
      }
    } catch { }
    return ev?.target ? [ev.target] : [];
  }

  function resolveEventTarget(ev) {
    const pathArr = resolveEventComposedPath(ev);
    if (pathArr.length > 0) return pathArr[0];
    return ev?.target || null;
  }

  function matchesSelectorSafe(node, selector) {
    if (!node || node.nodeType !== 1) return false;
    try {
      if (typeof node.matches === 'function') return Boolean(node.matches(selector));
    } catch { }
    try {
      if (typeof node.closest === 'function') return node.closest(selector) === node;
    } catch { }
    return false;
  }

  function readExplicitLocalFileAttr(node) {
    if (!node || typeof node.getAttribute !== 'function') return '';
    return node.getAttribute('data-uri')
      || node.getAttribute('href')
      || node.getAttribute('data-file-path')
      || node.getAttribute('data-local-path')
      || node.getAttribute('data-ag-file-path')
      || node.getAttribute('data-fsp-pv-path')
      || '';
  }

  function closestAcrossShadow(node, selector) {
    let cur = node && node.nodeType === 1 ? node : node?.parentElement;
    let hops = 0;
    while (cur && hops < 8) {
      if (typeof cur.closest === 'function') {
        const hit = cur.closest(selector);
        if (hit) return hit;
      }
      const root = typeof cur.getRootNode === 'function' ? cur.getRootNode() : null;
      if (root && root !== cur && root.host && root.host !== cur) {
        cur = root.host;
        hops += 1;
        continue;
      }
      break;
    }
    return null;
  }

  const CLIENT_BLOCKED_BINARY_EXTS = new Set([
    '.exe', '.msi', '.msix', '.msixbundle', '.appx', '.appxbundle', '.msp', '.mst', '.msu', '.msc', '.com', '.scr', '.pif', '.cpl',
    '.dll', '.sys', '.ocx', '.drv', '.app', '.dmg', '.pkg', '.appimage',
    '.jar', '.jnlp', '.lnk', '.url', '.website', '.desktop', '.webloc', '.scf', '.settingcontent-ms',
    '.library-ms', '.searchconnector-ms', '.search-ms',
    '.action', '.workflow', '.terminal', '.inetloc', '.scpt', '.scptd',
    '.appref-ms', '.application', '.gadget', '.diagcab', '.xbap', '.chm',
    '.deb', '.rpm', '.apk', '.ipa', '.run', '.efi', '.iso', '.img', '.vhd', '.vhdx',
    '.pyz', '.pyzw'
  ]);
  const CLIENT_SCRIPT_AS_TEXT_EXTS = new Set([
    '.bat', '.cmd', '.ps1', '.psm1', '.psd1', '.ps1xml', '.psc1', '.pssc', '.ps2', '.ps2xml', '.psc2',
    '.vb', '.vba', '.vbs', '.vbe', '.js', '.jse', '.mjs', '.cjs', '.wsf', '.wsh', '.hta', '.sct', '.wsc',
    '.reg', '.inf', '.sh', '.bash', '.zsh', '.fish', '.command', '.tool', '.csh', '.ksh',
    '.py', '.pyw', '.rb', '.pl', '.php', '.lua', '.awk', '.applescript'
  ]);
  const CLIENT_HTML_EXTS = new Set(['.html', '.htm']);
  const EXTERNAL_BROWSER_BTN_RE = /^(?:open(?:\s+link|\s+page)?\s+(?:in|with)\s+(?:external\s+)?browser|external\s+browser|在外部浏览器中打开|使用外部浏览器打开|在浏览器中打开|在外部瀏覽器中開啟|使用外部瀏覽器開啟)$/i;

  function getMenuCopy(lang) {
    const norm = typeof lang === 'string' && lang ? lang : 'zh-CN';
    if (typeof __AG_LOCALIZE_DICT__ === 'function') {
      return __AG_LOCALIZE_DICT__(norm, CONTEXT_MENU_I18N, 'contextMenuHub');
    }
    return Object.prototype.hasOwnProperty.call(CONTEXT_MENU_I18N, norm)
      ? CONTEXT_MENU_I18N[norm]
      : CONTEXT_MENU_I18N.en;
  }

  function detectClientPlatform(win) {
    try {
      const plat = String(win?.navigator?.userAgentData?.platform || win?.navigator?.platform || win?.navigator?.userAgent || '').toLowerCase();
      if (plat.includes('mac') || plat.includes('darwin')) return 'darwin';
      if (plat.includes('win')) return 'win32';
      return 'linux';
    } catch {
      return 'win32';
    }
  }

  const TRAILING_PATH_LOCATION_RE = /(?:#L\d+(?:[:C]\d+)?(?:-L?\d+(?:[:C]\d+)?)?|:L?\d+(?:[:C]\d+)?(?:-L?\d+(?:[:C]\d+)?)?|\s*\(\d+,\s*\d+\))$/i;

  function stripTrailingPathLocation(rest) {
    let cur = String(rest || '');
    for (let i = 0; i < 3; i += 1) {
      const next = cur.replace(TRAILING_PATH_LOCATION_RE, '');
      if (next === cur) break;
      cur = next;
    }
    return cur;
  }

  function decodeLocalPathForCopy(rawInput, platform = 'win32') {
    const raw = String(rawInput || '').trim();
    if (!raw || /[\x00\r\n]/.test(raw)) return '';
    if (/^(?:https?|javascript|vbscript|data|mailto):/i.test(raw) && !/^[A-Za-z]:[\\/]/.test(raw)) {
      return '';
    }
    let text = raw;
    const hadFile = /^file:\/\//i.test(text);
    if (hadFile) text = text.replace(/^file:\/\/(?:localhost)?/i, '');
    const hashIdx = text.indexOf('#');
    if (hashIdx >= 0) text = text.slice(0, hashIdx);
    const qIdx = text.indexOf('?');
    if (qIdx >= 0) text = text.slice(0, qIdx);
    if (hadFile || /%[0-9a-fA-F]{2}/.test(text)) {
      text = safeDecodePercentForPassthrough(text);
    }
    text = text.replace(/^([A-Za-z]:)?(.*)$/, (_m, drive = '', rest = '') => `${drive}${stripTrailingPathLocation(rest)}`);
    if (/^\/[A-Za-z]:[\\/]/.test(text)) text = text.slice(1);
    const isWin = /^[A-Za-z]:[\\/]/.test(text) || /^\\\\[^\\]+\\[^\\]+/.test(text);
    if (platform === 'win32' || isWin) {
      text = text.replace(/\//g, '\\');
      if (/^[a-z]:\\/.test(text)) text = text[0].toUpperCase() + text.slice(1);
    }
    return text;
  }

  function looksLikeLocalPathString(text) {
    const s = String(text || '').trim();
    if (!s || s.length > 520 || /[\r\n]/.test(s)) return false;
    if (/^file:\/\//i.test(s)) return true;
    if (/^[A-Za-z]:[\\/][^<>|"?*\r\n]+$/.test(s)) return true;
    if (/^\\\\[^\\]+\\[^\\]+/.test(s)) return true;
    if (/^\/(?:Users|home|opt|var|etc|tmp|Volumes|mnt|srv)\/[^<>|"?*\r\n]+$/.test(s)) return true;
    return false;
  }

  function looksLikeExplicitLocalPath(text) {
    if (looksLikeLocalPathString(text)) return true;
    const s = String(text || '').trim();
    if (!s || s.length > 520 || /[\x00-\x1f\x7f\r\n]/.test(s)) return false;

    if (/^\/(?!\/)[^<>|"?*\r\n]+$/.test(s)) return true;
    return false;
  }

  function isClientUncPath(rawInput) {
    if (typeof rawInput !== 'string') return false;
    const s = rawInput.trim();
    if (!s) return false;
    if (/^\\\\/.test(s) || /^\/\//.test(s) || /^[\\/]\\/.test(s) || /^\\\//.test(s)) return true;
    if (/^[\\/]{2,}[?.][\\/]/.test(s)) return true;
    if (/^file:\\\\/i.test(s)) return true;
    if (/^file:\/\//i.test(s)) {
      if (/^file:\/\/(?!\/|localhost(?:\/|$))[^/]+/i.test(s)) return true;
      if (/^file:\/\/\/\/+/i.test(s)) return true;
      const stripped = s.replace(/^file:\/\/(?:localhost)?/i, '');
      let decoded = stripped;
      try { decoded = decodeURIComponent(stripped); } catch { }
      if (/^\/?(?:\\\\|\/\/|\\\/|\/\\)/.test(decoded)) return true;
      if (/^\/?[\\/]{2,}[?.][\\/]/.test(decoded)) return true;
      return false;
    }
    if (/%[0-9a-fA-F]{2}/.test(s)) {
      try {
        const dec = decodeURIComponent(s);
        if (dec !== s && (/^\\\\/.test(dec) || /^\/\//.test(dec) || /^[\\/]\\/.test(dec) || /^\\\//.test(dec))) {
          return true;
        }
      } catch { }
    }
    return false;
  }

  function extractClientExtension(rawInput) {
    const cleanPath = decodeLocalPathForCopy(rawInput, 'win32') || String(rawInput || '').trim();
    if (!cleanPath) return '';
    const segments = cleanPath.split(/[\\/]/);
    let base = String(segments[segments.length - 1] || '').replace(/[\s.]+$/g, '');
    base = stripTrailingPathLocation(base).replace(/[\s.]+$/g, '');
    if (!base) return '';
    const dotIdx = base.lastIndexOf('.');
    if (dotIdx <= 0) return '';
    return base.slice(dotIdx).toLowerCase();
  }

  function classifyLocalFilePathClient(rawUri) {
    const raw = String(rawUri || '').trim();
    if (!raw || isClientUncPath(raw)) {
      return { tier: 'unc_blocked', ext: '', isHtml: false, uncBlocked: true };
    }
    const decoded = decodeLocalPathForCopy(raw, 'win32');
    if (isClientUncPath(decoded)) {
      return { tier: 'unc_blocked', ext: '', isHtml: false, uncBlocked: true };
    }
    const ext = extractClientExtension(raw);
    if (CLIENT_BLOCKED_BINARY_EXTS.has(ext)) {
      return { tier: 'blocked_binary', ext, isHtml: false, uncBlocked: false };
    }
    if (CLIENT_SCRIPT_AS_TEXT_EXTS.has(ext) || !ext) {
      return { tier: 'script_as_text', ext, isHtml: false, uncBlocked: false };
    }
    return {
      tier: 'normal',
      ext,
      isHtml: CLIENT_HTML_EXTS.has(ext),
      uncBlocked: false
    };
  }

  function formatByteSizeCompact(bytes) {
    const n = Number(bytes || 0);
    if (!Number.isFinite(n) || n <= 0) return '0 B';
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    if (n >= 1024) return `${Math.round(n / 1024)} KB`;
    return `${Math.round(n)} B`;
  }

  function extractPreviewHeaderTarget(headerEl) {
    if (!headerEl || typeof headerEl !== 'object') return null;
    if (headerEl.closest?.('[data-ag-ws-owned="true"]')) return null;
    const readTarget = node => {
      for (const attr of ['data-file-path', 'data-local-path', 'data-uri', 'href', 'title']) {
        const value = node.getAttribute?.(attr);
        const explicit = attr === 'data-file-path' || attr === 'data-local-path';
        if (explicit ? looksLikeExplicitLocalPath(value) : looksLikeLocalPathString(value)) return String(value).trim();
      }
      return '';
    };
    const direct = readTarget(headerEl);
    if (direct) return { headerEl, rawUri: direct };
    const nodes = typeof headerEl.querySelectorAll === 'function'
      ? Array.from(headerEl.querySelectorAll('[data-uri], [data-file-path], [data-local-path], a[href^="file://"], [title]') || []).slice(0, 40)
      : (() => {
        const single = headerEl.querySelector?.('[data-uri], [data-file-path], [data-local-path], [title]');
        return single ? [single] : [];
      })();
    for (const pathNode of nodes) {
      if (!pathNode || pathNode.closest?.('[data-ag-ws-owned="true"]')) continue;
      const rawUri = readTarget(pathNode);
      if (rawUri) return { headerEl, rawUri };
    }
    return null;
  }

  function extractExternalBrowserActionTarget(target) {
    if (!target || typeof target !== 'object') return null;
    const el = target.nodeType === 1 ? target : target.parentElement;
    if (!el || typeof el.closest !== 'function') return null;
    if (el.closest('[data-ag-ws-owned="true"]')) return null;
    const btn = el.closest('button, a, [role="button"]');
    if (!btn) return null;
    const aria = String(btn.getAttribute?.('aria-label') || '').trim();
    const title = String(btn.getAttribute?.('title') || '').trim();
    const text = String(btn.textContent || '').trim();
    if (!EXTERNAL_BROWSER_BTN_RE.test(aria) && !EXTERNAL_BROWSER_BTN_RE.test(title) && !EXTERNAL_BROWSER_BTN_RE.test(text)) {
      return null;
    }

    const candidates = [
      btn.getAttribute?.('data-url'),
      btn.getAttribute?.('data-uri'),
      btn.getAttribute?.('href')
    ];
    const container = btn.parentElement?.closest?.('[data-testid*="browser"], [data-testid*="preview"], [data-testid*="webview"], [data-browser-preview]');
    if (!container) return null;
    if (container && (typeof container.querySelectorAll === 'function' || typeof container.querySelector === 'function')) {
      const selectAll = (sel, cap = 20) => (
        typeof container.querySelectorAll === 'function'
          ? Array.from(container.querySelectorAll(sel) || []).slice(0, cap)
          : (() => { const n = container.querySelector(sel); return n ? [n] : []; })()
      );
      candidates.push(container.getAttribute?.('data-url'), container.getAttribute?.('data-uri'), container.getAttribute?.('data-preview-url'));
      for (const frame of selectAll('iframe[src], webview[src]', 8)) {
        candidates.push(frame?.getAttribute?.('src'));
      }
      for (const urlInput of selectAll('input[type="url"], input[data-testid*="url"], input[aria-label*="URL"], input[value^="http"], input[value^="file://"]', 8)) {
        candidates.push(urlInput?.value || urlInput?.getAttribute?.('value'));
      }
      for (const metaNode of selectAll('[data-preview-url], [data-url], [data-uri], [data-file-path], a[href^="http"], a[href^="file://"]', 24)) {
        if (!metaNode || metaNode.closest?.('[data-ag-ws-owned="true"]')) continue;
        candidates.push(
          metaNode.getAttribute?.('data-preview-url'),
          metaNode.getAttribute?.('data-url'),
          metaNode.getAttribute?.('data-uri'),
          metaNode.getAttribute?.('data-file-path'),
          metaNode.getAttribute?.('href')
        );
      }
    }

    for (const raw of candidates) {
      const val = String(raw || '').trim();
      if (!val || /[\x00\r\n]/.test(val)) continue;
      if (/^https?:\/\//i.test(val)) {
        try {
          const parsed = new URL(val);
          if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.hostname) {
            return { targetUrl: parsed.href, kind: 'web', button: btn };
          }
        } catch { }
      } else if (looksLikeLocalPathString(val)) {
        const policy = classifyLocalFilePathClient(val);
        if (policy.isHtml && !policy.uncBlocked) {
          return { targetUrl: val, kind: 'local_html', button: btn };
        }
      }
    }
    return null;
  }

  function extractLocalFileClickTarget(target) {
    const convHit = extractLocalFileTargetFromEvent(target);
    if (convHit) return convHit;
    if (!target || typeof target !== 'object') return null;
    const el = target.nodeType === 1 ? target : target.parentElement;
    if (!el || typeof el.closest !== 'function') return null;
    if (closestAcrossShadow(el, '[data-ag-ws-owned="true"], [data-lexical-editor="true"], [contenteditable="true"], textarea, input, pre')) {
      return null;
    }
    const listItem = closestAcrossShadow(el, FILE_LIST_SCOPE_SELECTOR);
    if (!listItem) return null;
    const explicit = el.closest(FILE_LINK_SELECTOR) || listItem;
    const rawUri = explicit.getAttribute?.('data-uri')
      || explicit.getAttribute?.('href')
      || explicit.getAttribute?.('data-file-path')
      || explicit.getAttribute?.('data-local-path')
      || explicit.getAttribute?.('title')
      || '';
    if (looksLikeLocalPathString(rawUri)) {
      return { rawUri: String(rawUri).trim(), element: explicit };
    }
    return null;
  }

  function extractLocalFileTargetFromEvent(target, composedPath = null) {
    const pathElements = Array.isArray(composedPath)
      ? composedPath
        .map((n) => (n && n.nodeType === 1 ? n : (n && n.nodeType === 3 ? n.parentElement : null)))
        .filter((n) => n && n.nodeType === 1)
      : [];
    const el = pathElements[0] || (target && typeof target === 'object' ? (target.nodeType === 1 ? target : target.parentElement) : null);
    if (!el || (typeof el.closest !== 'function' && pathElements.length === 0)) return null;

    const pathMatches = (selector) => (
      pathElements.some((n) => matchesSelectorSafe(n, selector))
      || Boolean(closestAcrossShadow(el, selector))
    );

    if (pathMatches(OWN_MENU_OVERLAY_SELECTOR)) {
      return null;
    }
    if (pathMatches('[data-lexical-editor="true"], [contenteditable="true"], textarea, input')) {
      return null;
    }
    if (pathMatches('img, video, audio, canvas, pre')) {
      return null;
    }
    const anyAnchor = pathElements.find((n) => matchesSelectorSafe(n, 'a[href]')) || el.closest?.('a[href]');
    if (anyAnchor) {
      const hrefVal = String(anyAnchor.getAttribute?.('href') || '').trim();
      if (/^(?:https?|mailto|tel):/i.test(hrefVal)) {
        return null;
      }
    }

    const inPluginFileView = pathMatches(PLUGIN_VIEW_FILE_SCOPE_SELECTOR);
    if (!inPluginFileView && pathMatches('[data-ag-ws-owned="true"]')) {
      return null;
    }

    const inConversation = pathMatches(CONVERSATION_SCOPE_SELECTOR);
    const inExtraFileScope = inPluginFileView || pathMatches(EXTRA_FILE_CONTEXT_SCOPE_SELECTOR);
    if (!inConversation && !inExtraFileScope) return null;

    for (const node of pathElements) {
      if (matchesSelectorSafe(node, FILE_LINK_SELECTOR)) {
        const rawUri = readExplicitLocalFileAttr(node);
        if (looksLikeExplicitLocalPath(rawUri)) {
          return { rawUri: rawUri.trim(), element: node };
        }
      }
    }
    const explicit = typeof el.closest === 'function' ? el.closest(FILE_LINK_SELECTOR) : null;
    if (explicit) {
      const rawUri = readExplicitLocalFileAttr(explicit);
      if (looksLikeExplicitLocalPath(rawUri)) {
        return { rawUri: rawUri.trim(), element: explicit };
      }
    }

    if (!inConversation) return null;

    const chip = typeof el.closest === 'function' ? el.closest('button, a, [role="link"], [role="button"], span[title], code') : null;
    if (chip && !chip.closest?.('pre')) {
      const titleAttr = String(chip.getAttribute?.('title') || '').trim();
      if (looksLikeLocalPathString(titleAttr)) {
        return { rawUri: titleAttr, element: chip };
      }
      const txt = String(chip.textContent || '').trim();
      if (looksLikeLocalPathString(txt) && txt.length >= 6) {
        return { rawUri: txt, element: chip };
      }
    }

    return null;
  }

  function extractSidebarRowFromEvent(target) {
    if (!target || typeof target !== 'object') return null;
    const el = target.nodeType === 1 ? target : target.parentElement;
    if (!el || typeof el.closest !== 'function') return null;
    const row = el.closest(SIDEBAR_ROW_SELECTOR);
    if (!row) return null;
    const isFilterResultRow = row.getAttribute?.('data-ag-sb-result-row') === 'true'
      || row.getAttribute?.('data-ag-recent-row') === 'true';
    if (!isFilterResultRow && el.closest('[data-ag-ws-owned="true"]')) return null;
    let sessionId = String(row.getAttribute?.('data-cascade-id') || '').trim();
    if (!sessionId) {
      const link = row.querySelector?.('a[href*="/c/"]');
      const href = String(link?.getAttribute?.('href') || '');
      const m = href.match(/\/c\/([a-zA-Z0-9_-]+)/);
      if (m) sessionId = m[1];
    }
    if (!sessionId) return null;

    let sessionTitle = '';
    const titleEl = row.querySelector?.('[data-testid="conversation-title"], span.truncate, a');
    if (titleEl) {
      sessionTitle = String(titleEl.textContent || '').trim();
    }
    if (!sessionTitle) {
      sessionTitle = String(row.textContent || '').replace(/Ctrl\+\d+/gi, '').trim().slice(0, 80);
    }
    return { row, sessionId, sessionTitle };
  }

  function buildMenuCss() {
    const sharedTokens = (typeof AGStatusPill !== 'undefined' && AGStatusPill.SHARED_STATUS_TOKEN_CSS)
      ? AGStatusPill.SHARED_STATUS_TOKEN_CSS
      : '';
    const sharedAnims = (typeof AGStatusPill !== 'undefined' && AGStatusPill.SHARED_STATUS_ANIMATION_CSS)
      ? AGStatusPill.SHARED_STATUS_ANIMATION_CSS
      : '';
    return `
      :host {
        all: initial;
        position: fixed;
        top: 0;
        left: 0;
        width: 0;
        height: 0;
        margin: 0;
        padding: 0;
        border: 0;
        background: transparent;
        box-shadow: none;
        overflow: visible;
        z-index: 2147483645;
        pointer-events: none;
        font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
      }
      :host([hidden]) {
        display: none !important;
      }
      * { box-sizing: border-box; }
      ${sharedTokens}
      ${sharedAnims}
      .ag-cm-menu, .ag-cm-submenu {
        position: fixed;
        min-width: 196px;
        max-height: calc(100vh - 16px);
        overflow-y: auto;
        padding: 5px;
        border-radius: 11px;
        -webkit-app-region: no-drag;
        app-region: no-drag;
        background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, var(--ag-custom-panel-bg, #1d1e23)));
        border: 1px solid var(--ag-host-control-border, var(--ag-host-border, rgba(255, 255, 255, 0.18)));
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.56), 0 2px 8px rgba(0, 0, 0, 0.34);
        color: var(--ag-host-fg, #f4f4f6);
        pointer-events: auto;
        user-select: none;
        will-change: transform, opacity;
        animation: agCmIn 120ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      :host([data-panel-tone="light"]) .ag-cm-menu,
      :host([data-panel-tone="light"]) .ag-cm-submenu,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cm-menu,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cm-submenu,
      :host(:not([data-panel-tone="dark"])) .ag-cm-menu[data-theme="light"],
      :host(:not([data-panel-tone="dark"])) .ag-cm-submenu[data-theme="light"],
      .ag-cm-menu[data-theme="light"], .ag-cm-submenu[data-theme="light"] {
        background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, #ffffff));
        border-color: var(--ag-host-control-border, var(--ag-host-border, rgba(15, 23, 42, 0.18)));
        box-shadow: 0 12px 30px rgba(15, 23, 42, 0.15), 0 2px 8px rgba(15, 23, 42, 0.08);
        color: var(--ag-host-fg, #18181b);
      }
      :host([data-panel-tone="dark"]) .ag-cm-menu,
      :host([data-panel-tone="dark"]) .ag-cm-submenu {
        background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, #1d1e23));
        border-color: var(--ag-host-control-border, var(--ag-host-border, rgba(255, 255, 255, 0.18)));
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.56), 0 2px 8px rgba(0, 0, 0, 0.34);
        color: var(--ag-host-fg, #f4f4f6);
      }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cm-menu,
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cm-submenu {
        background: var(--ag-panel-popover-bg, var(--ag-custom-panel-bg, #ffffff));
        border-color: var(--ag-host-control-border, rgba(15, 23, 42, 0.18));
        box-shadow: 0 12px 30px rgba(15, 23, 42, 0.15), 0 2px 8px rgba(15, 23, 42, 0.08);
        color: var(--ag-panel-popover-fg, #18181b);
      }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cm-menu,
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cm-submenu {
        background: var(--ag-panel-popover-bg, var(--ag-custom-panel-bg, #1d1e23));
        border-color: var(--ag-host-control-border, rgba(255, 255, 255, 0.18));
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.56), 0 2px 8px rgba(0, 0, 0, 0.34);
        color: var(--ag-panel-popover-fg, #f4f4f6);
      }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cm-item { color: var(--ag-panel-popover-fg, #18181b); }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cm-item { color: var(--ag-panel-popover-fg, #f4f4f6); }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cm-item[aria-selected="true"] { color: var(--ag-host-accent-on-soft, var(--ag-panel-popover-fg, #18181b)); }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cm-item[aria-selected="true"] { color: var(--ag-host-accent-on-soft, var(--ag-panel-popover-fg, #f4f4f6)); }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cm-item-icon { color: var(--ag-panel-popover-fg-secondary, #3f3f46); }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cm-item-icon { color: var(--ag-panel-popover-fg-secondary, #d4d4d8); }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cm-item-arrow { color: var(--ag-panel-popover-fg-muted, #52525b); }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cm-item-arrow { color: var(--ag-panel-popover-fg-muted, #b4b4bd); }
      .ag-cm-item {
        display: flex; align-items: center; gap: 8px; width: 100%;
        padding: 6px 9px; border: 0; border-radius: 7px;
        background: transparent; color: var(--ag-host-fg, inherit); cursor: pointer;
        font-family: inherit; font-size: 12.5px; font-weight: 400; text-align: left;
        transition: background-color 110ms ease, color 110ms ease;
      }
      .ag-cm-item:focus-visible { outline: 2px solid var(--ag-host-accent-border, var(--ag-host-fg)); outline-offset: -2px; }
      .ag-cm-item:hover, .ag-cm-item.is-active,
      :host([data-panel-tone="light"]) .ag-cm-item:hover,
      :host([data-panel-tone="light"]) .ag-cm-item.is-active,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cm-item:hover,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cm-item.is-active,
      .ag-cm-menu[data-theme="light"] .ag-cm-item:hover,
      .ag-cm-menu[data-theme="light"] .ag-cm-item.is-active,
      .ag-cm-submenu[data-theme="light"] .ag-cm-item:hover { background: var(--ag-panel-row-bg, rgba(128, 128, 128, 0.12)); }
      .ag-cm-item[aria-selected="true"] {
        background: var(--ag-host-accent-soft-bg, rgba(59, 130, 246, 0.16));
        color: var(--ag-host-accent-on-soft, var(--ag-host-fg, inherit));
        font-weight: 500;
      }
      .ag-cm-item-icon {
        width: 15px; height: 15px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0;
        color: var(--ag-host-fg-secondary, currentColor);
      }
      .ag-cm-item-label { flex: 1; white-space: nowrap; }
      .ag-cm-item-arrow { color: var(--ag-host-fg-muted, currentColor); font-size: 11px; margin-left: 8px; }
      .ag-cm-check { width: 14px; height: 14px; opacity: 0; color: var(--ag-host-accent-on-soft, var(--ag-host-accent-text, #60a5fa)); flex-shrink: 0; }
      :host([data-panel-tone="light"]) .ag-cm-check,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cm-check,
      .ag-cm-submenu[data-theme="light"] .ag-cm-check { color: var(--ag-host-accent-on-soft, var(--ag-host-accent-text, #2563eb)); }
      .ag-cm-item[aria-selected="true"] .ag-cm-check { opacity: 1; }
      .ag-cm-sep { height: 1px; margin: 4px 5px; background: var(--ag-host-border, rgba(255, 255, 255, 0.09)); }
      :host([data-panel-tone="light"]) .ag-cm-sep,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cm-sep,
      :host(:not([data-panel-tone="dark"])) .ag-cm-menu[data-theme="light"] .ag-cm-sep,
      :host(:not([data-panel-tone="dark"])) .ag-cm-submenu[data-theme="light"] .ag-cm-sep { background: var(--ag-host-border, rgba(15, 23, 42, 0.09)); }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-cm-sep { background: rgba(15, 23, 42, 0.10); }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-cm-sep { background: rgba(255, 255, 255, 0.11); }
      .ag-cm-item:disabled, .ag-cm-item[aria-disabled="true"] {
        opacity: 0.52;
        cursor: not-allowed;
        pointer-events: none;
      }
      .ag-cm-item.is-danger { color: #f87171; }
      :host([data-panel-tone="light"]) .ag-cm-item.is-danger,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-cm-item.is-danger,
      :host(:not([data-panel-tone="dark"])) .ag-cm-submenu[data-theme="light"] .ag-cm-item.is-danger { color: #dc2626; }
      .ag-html-guard-bar {
        position: fixed;
        right: 18px;
        bottom: 22px;
        max-width: min(560px, calc(100vw - 36px));
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        padding: 10px 12px;
        border-radius: 11px;
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, #1d1e23)));
        border: 1px solid color-mix(in srgb, #fbbf24 45%, var(--ag-host-border, rgba(251, 191, 36, 0.36)));
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55), 0 2px 8px rgba(0, 0, 0, 0.32);
        color: var(--ag-host-fg, #f4f4f6);
        font-size: 12.5px;
        line-height: 1.4;
        pointer-events: auto;
        user-select: none;
        animation: agCmIn 130ms cubic-bezier(0.22, 1, 0.36, 1) both;
      }
      :host([data-panel-tone="light"]) .ag-html-guard-bar,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-html-guard-bar,
      :host(:not([data-panel-tone="dark"])) .ag-html-guard-bar[data-theme="light"] {
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, #ffffff)));
        border-color: color-mix(in srgb, #d97706 42%, var(--ag-host-border, rgba(217, 119, 6, 0.36)));
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
        color: var(--ag-host-fg, #18181b);
      }
      :host([data-panel-tone="dark"]) .ag-html-guard-bar {
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, #1d1e23)));
        border-color: color-mix(in srgb, #fbbf24 45%, var(--ag-host-border, rgba(251, 191, 36, 0.36)));
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55), 0 2px 8px rgba(0, 0, 0, 0.32);
        color: var(--ag-host-fg, #f4f4f6);
      }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-html-guard-bar {
        background: var(--ag-panel-popover-bg, var(--ag-custom-panel-bg, #ffffff));
        border-color: rgba(217, 119, 6, 0.42);
        box-shadow: 0 12px 28px rgba(15, 23, 42, 0.16);
        color: var(--ag-panel-popover-fg, #18181b);
      }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-html-guard-bar {
        background: var(--ag-panel-popover-bg, var(--ag-custom-panel-bg, #1d1e23));
        border-color: rgba(251, 191, 36, 0.45);
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55), 0 2px 8px rgba(0, 0, 0, 0.32);
        color: var(--ag-panel-popover-fg, #f4f4f6);
      }
      .ag-html-guard-msg {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex: 1 1 240px;
        min-width: 0;
      }
      .ag-html-guard-meta {
        opacity: 0.75;
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
      }
      .ag-html-guard-actions {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .ag-html-guard-btn {
        border: 1px solid var(--ag-host-border, rgba(255, 255, 255, 0.16));
        background: color-mix(in srgb, var(--ag-host-fg, #ffffff) 8%, transparent);
        color: inherit;
        border-radius: 7px;
        padding: 4px 9px;
        font-family: inherit;
        font-size: 12px;
        cursor: pointer;
        white-space: nowrap;
      }
      .ag-html-guard-btn.is-primary {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 55%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 20%, transparent);
        color: var(--ag-host-accent-text, var(--ag-host-accent, var(--primary, #93c5fd)));
        font-weight: 500;
      }
      :host([data-panel-tone="light"]) .ag-html-guard-btn,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-html-guard-btn,
      :host(:not([data-panel-tone="dark"])) .ag-html-guard-bar[data-theme="light"] .ag-html-guard-btn {
        border-color: var(--ag-host-border, rgba(15, 23, 42, 0.14));
        background: color-mix(in srgb, var(--ag-host-fg, #0f172a) 5%, transparent);
      }
      :host([data-panel-tone="light"]) .ag-html-guard-btn.is-primary,
      :host([data-theme="light"]:not([data-panel-tone="dark"])) .ag-html-guard-btn.is-primary,
      :host(:not([data-panel-tone="dark"])) .ag-html-guard-bar[data-theme="light"] .ag-html-guard-btn.is-primary {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 42%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 12%, transparent);
        color: var(--ag-host-accent-text, var(--ag-host-accent, var(--primary, #1d4ed8)));
      }
      :host([data-panel-tone="dark"]) .ag-html-guard-btn {
        border-color: var(--ag-host-border, rgba(255, 255, 255, 0.16));
        background: color-mix(in srgb, var(--ag-host-fg, #ffffff) 8%, transparent);
      }
      :host([data-panel-tone="dark"]) .ag-html-guard-btn.is-primary {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 55%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 20%, transparent);
        color: var(--ag-host-accent-text, var(--ag-host-accent, var(--primary, #93c5fd)));
      }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-html-guard-btn {
        border-color: rgba(15, 23, 42, 0.16);
        background: rgba(15, 23, 42, 0.05);
        color: #18181b;
      }
      :host([data-theme="dark"][data-panel-tone="light"]) .ag-html-guard-btn.is-primary {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 44%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 12%, transparent);
        color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #1d4ed8)) 35%, #0f172a);
      }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-html-guard-btn {
        border-color: rgba(255, 255, 255, 0.18);
        background: rgba(255, 255, 255, 0.08);
        color: #f4f4f6;
      }
      :host([data-theme="light"][data-panel-tone="dark"]) .ag-html-guard-btn.is-primary {
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 55%, transparent);
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #3b82f6)) 22%, transparent);
        color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #93c5fd)) 78%, #ffffff);
      }
      .ag-html-guard-btn:hover { filter: brightness(1.1); }
      .ag-html-guard-btn:focus-visible { outline: 1.5px solid var(--ag-host-accent, var(--primary, #60a5fa)); outline-offset: 1px; }
      @keyframes agCmIn {
        from { opacity: 0; transform: scale(0.96); }
        to { opacity: 1; transform: scale(1); }
      }
      @media (prefers-reduced-motion: reduce) {
        .ag-cm-menu, .ag-cm-submenu {
          animation: none !important;
          transition: none !important;
          will-change: auto;
        }
        .ag-cm-item {
          transition: none !important;
        }
      }
    `;
  }

  function setElementClassFlag(el, className, active) {
    if (!el) return;
    if (el.classList && typeof el.classList.toggle === 'function') {
      el.classList.toggle(className, Boolean(active));
      return;
    }
    const parts = String(el.className || '').split(/\s+/).filter(Boolean);
    const idx = parts.indexOf(className);
    if (active && idx < 0) parts.push(className);
    else if (!active && idx >= 0) parts.splice(idx, 1);
    el.className = parts.join(' ');
  }

  function measureMenuDimensions(el, fallbackW, fallbackH) {
    let w = Number(fallbackW) || 200;
    let h = Number(fallbackH) || 100;
    if (el && typeof el.getBoundingClientRect === 'function') {
      try {
        const rect = el.getBoundingClientRect();
        if (rect && Number(rect.width) > 0) w = Math.ceil(Number(rect.width));
        if (rect && Number(rect.height) > 0) h = Math.ceil(Number(rect.height));
      } catch { }
    } else if (el) {
      if (Number(el.offsetWidth) > 0) w = Math.ceil(Number(el.offsetWidth));
      if (Number(el.offsetHeight) > 0) h = Math.ceil(Number(el.offsetHeight));
    }
    return { width: w, height: h };
  }

  function computeMenuPlacement(x, y, width, height, win, margin = 8) {
    const vw = Math.max(120, Number(win?.innerWidth) || 1280);
    const vh = Math.max(120, Number(win?.innerHeight) || 800);
    const m = Math.max(4, Number(margin) || 8);
    const safeW = Math.max(1, Math.min(Math.round(Number(width) || 200), vw - m * 2));
    const safeH = Math.max(1, Math.min(Math.round(Number(height) || 100), vh - m * 2));
    const px = Number(x) || 0;
    const py = Number(y) || 0;

    const overflowRight = px + safeW + m > vw;
    const flippedX = overflowRight && (px - safeW >= m || px > vw - px);
    const rawLeft = flippedX ? (px - safeW) : px;
    const left = Math.max(m, Math.min(Math.round(rawLeft), Math.max(m, vw - safeW - m)));

    const overflowBottom = py + safeH + m > vh;
    const flippedY = overflowBottom && (py - safeH >= m || py > vh - py);
    const rawTop = flippedY ? (py - safeH) : py;
    const top = Math.max(m, Math.min(Math.round(rawTop), Math.max(m, vh - safeH - m)));

    return {
      left,
      top,
      flippedX,
      flippedY,
      transformOrigin: `${flippedX ? 'right' : 'left'} ${flippedY ? 'bottom' : 'top'}`
    };
  }

  function getDeepActiveElement(doc) {
    let active = doc?.activeElement || null;
    let hops = 0;
    while (active && active.shadowRoot && active.shadowRoot.activeElement && hops < 8) {
      const inner = active.shadowRoot.activeElement;
      if (!inner || inner === active) break;
      active = inner;
      hops += 1;
    }
    return active;
  }

  function getFocusableElements(container) {
    if (!container || typeof container.querySelectorAll !== 'function') return [];
    const nodes = Array.from(container.querySelectorAll('button, input, select, textarea, a[href], [tabindex]') || []);
    return nodes.filter((el) => {
      if (!el || el.disabled || el.hidden) return false;
      if (el.getAttribute?.('aria-disabled') === 'true') return false;
      const ti = el.getAttribute?.('tabindex');
      if (ti !== null && ti !== undefined && ti !== '' && Number(ti) < 0) return false;
      return true;
    });
  }

  function computeSubmenuPlacement(anchorRect, width, height, win, margin = 8) {
    const vw = Math.max(120, Number(win?.innerWidth) || 1280);
    const vh = Math.max(120, Number(win?.innerHeight) || 800);
    const m = Math.max(4, Number(margin) || 8);
    const gap = 4;
    const safeW = Math.max(1, Math.min(Math.round(Number(width) || 196), vw - m * 2));
    const safeH = Math.max(1, Math.min(Math.round(Number(height) || 280), vh - m * 2));
    const aRight = Number(anchorRect?.right ?? 200);
    const aLeft = Number(anchorRect?.left ?? 0);
    const aTop = Number(anchorRect?.top ?? 0);
    const aBottom = Number(anchorRect?.bottom ?? (aTop + 36));

    const fitsRight = aRight + gap + safeW + m <= vw;
    const fitsLeft = aLeft - gap - safeW >= m;
    const narrowFallback = !fitsRight && !fitsLeft;

    let flippedX = false;
    let rawLeft = aRight + gap;
    if (narrowFallback) {
      const spaceLeft = aLeft - m;
      const spaceRight = vw - m - aRight;
      flippedX = spaceLeft > spaceRight;
      rawLeft = flippedX ? (aRight - safeW) : aLeft;
    } else if (!fitsRight) {
      flippedX = true;
      rawLeft = aLeft - safeW - gap;
    }
    const left = Math.max(m, Math.min(Math.round(rawLeft), Math.max(m, vw - safeW - m)));

    let flippedY = false;
    let rawTop = aTop;
    if (narrowFallback) {
      const belowTop = aBottom + gap;
      const aboveTop = aTop - safeH - gap;
      const fitsBelow = belowTop + safeH + m <= vh;
      const fitsAbove = aboveTop >= m;
      if (fitsBelow) {
        flippedY = false;
        rawTop = belowTop;
      } else if (fitsAbove) {
        flippedY = true;
        rawTop = aboveTop;
      } else {
        const spaceBelow = vh - m - belowTop;
        const spaceAbove = (aTop - gap) - m;
        if (spaceBelow >= spaceAbove) {
          flippedY = false;
          rawTop = belowTop;
        } else {
          flippedY = true;
          rawTop = aboveTop;
        }
      }
    } else {
      flippedY = aTop + safeH + m > vh;
      rawTop = flippedY ? (aBottom - safeH) : aTop;
    }
    const top = Math.max(m, Math.min(Math.round(rawTop), Math.max(m, vh - safeH - m)));

    return {
      left,
      top,
      flippedX,
      flippedY,
      narrowFallback,
      transformOrigin: `${flippedX ? 'right' : 'left'} ${flippedY ? 'bottom' : 'top'}`
    };
  }

  function applyMenuPlacement(menuEl, pos) {
    if (!menuEl || !pos) return;
    menuEl.style.left = `${pos.left}px`;
    menuEl.style.top = `${pos.top}px`;
    menuEl.style.transformOrigin = pos.transformOrigin;
    menuEl.setAttribute?.('data-flip-x', pos.flippedX ? 'true' : 'false');
    menuEl.setAttribute?.('data-flip-y', pos.flippedY ? 'true' : 'false');
  }

  function buildPreviewActionsCss() {
    return `
      .ag-fp-actions {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        margin-left: 8px;
        flex-shrink: 0;
        user-select: none;
      }
      .ag-fp-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 24px;
        padding: 0 8px;
        border-radius: 6px;
        border: 1px solid var(--ag-host-border, rgba(148, 163, 184, 0.24));
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, rgba(148, 163, 184, 0.10))));
        color: var(--ag-host-fg, inherit);
        font-size: 11.5px;
        line-height: 1;
        white-space: nowrap;
        cursor: pointer;
        transition: background-color 110ms ease, border-color 110ms ease, color 110ms ease;
      }
      .ag-fp-btn:hover {
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #60a5fa)) 14%, var(--ag-custom-panel-bg, var(--ag-host-card, rgba(148, 163, 184, 0.18))));
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #60a5fa)) 42%, var(--ag-host-border, rgba(148, 163, 184, 0.38)));
        color: var(--ag-host-accent-text, var(--ag-host-fg, inherit));
      }
      .ag-fp-btn:focus-visible {
        outline: 1.5px solid var(--ag-host-accent, var(--primary, #60a5fa));
        outline-offset: 1px;
      }
      .ag-fp-actions[data-theme="light"]:not([data-panel-tone="dark"]) .ag-fp-btn,
      .ag-fp-actions[data-panel-tone="light"] .ag-fp-btn,
      [data-panel-tone="light"] .ag-fp-actions:not([data-panel-tone="dark"]) .ag-fp-btn {
        border-color: var(--ag-host-border, rgba(15, 23, 42, 0.16));
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, rgba(15, 23, 42, 0.05))));
        color: var(--ag-host-fg, #18181b);
      }
      .ag-fp-actions[data-panel-tone="dark"] .ag-fp-btn {
        border-color: var(--ag-host-border, rgba(255, 255, 255, 0.16));
        background: var(--ag-custom-panel-bg, var(--ag-host-card, var(--ag-host-bg, rgba(255, 255, 255, 0.08))));
        color: var(--ag-host-fg, #f4f4f6);
      }
      .ag-fp-actions[data-theme="dark"][data-panel-tone="light"] .ag-fp-btn {
        border-color: rgba(15, 23, 42, 0.16);
        background: var(--ag-custom-panel-bg, #ffffff);
        color: #18181b;
      }
      .ag-fp-actions[data-theme="dark"][data-panel-tone="light"] .ag-fp-btn:hover {
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 12%, var(--ag-custom-panel-bg, #ffffff));
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #2563eb)) 42%, rgba(15, 23, 42, 0.2));
        color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #1d4ed8)) 35%, #0f172a);
      }
      .ag-fp-actions[data-theme="light"][data-panel-tone="dark"] .ag-fp-btn {
        border-color: rgba(255, 255, 255, 0.18);
        background: var(--ag-custom-panel-bg, #1d1e23);
        color: #f4f4f6;
      }
      .ag-fp-actions[data-theme="light"][data-panel-tone="dark"] .ag-fp-btn:hover {
        background: color-mix(in srgb, var(--ag-host-accent, var(--primary, #60a5fa)) 16%, var(--ag-custom-panel-bg, #1d1e23));
        border-color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #60a5fa)) 44%, rgba(255, 255, 255, 0.24));
        color: color-mix(in srgb, var(--ag-host-accent, var(--primary, #93c5fd)) 78%, #ffffff);
      }
    `;
  }

  function clampPosition(x, y, width, height, win) {
    const pos = computeMenuPlacement(x, y, width, height, win, 8);
    return { left: pos.left, top: pos.top };
  }

  function createContextMenuHub(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const platform = options.platform || detectClientPlatform(win);

    let fileLinkContextMenuEnabled = options.fileLinkContextMenuEnabled !== false;
    let localHtmlGuardEnabled = options.localHtmlGuardEnabled !== false;
    let workspaceFileTreeContextMenuEnabled = options.workspaceFileTreeContextMenuEnabled !== false;
    let workspaceFileTreeSingleClickNewTab = options.workspaceFileTreeSingleClickNewTab === true;
    let panelRescueButtonPosition = normalizePanelRescuePosition(options.panelRescueButtonPosition);
    let treeClipboard = null;
    let modalHost = null;
    let modalReturnFocusEl = null;
    let modalKeydownHandler = null;
    let modalFocusTimer = null;
    let rescueDockBtn = null;
    let rescueDockRow = null;
    let rescueDockInFlight = false;
    let sidebarContextMenuMode = normalizeSidebarContextMenuMode(
      options.sidebarContextMenuMode,
      options.sidebarContextMenuEnabled !== false
    );
    let currentLang = options.lang || 'zh-CN';
    let currentTheme = options.theme === 'light' ? 'light' : 'dark';
    let started = false;
    let menuHost = null;
    let cachedMenuCssText = '';
    let activeMenuEl = null;
    let activeSubmenuEl = null;
    let activeMenuIndex = -1;
    let activeSubmenuIndex = -1;
    let activeSubmenuOpenFn = null;
    let activeSubmenuCloseFn = null;
    let activeSubmenuTriggerEl = null;
    let activeMenuAnchorEl = null;
    let activeMenuRowEl = null;
    const submenuTriggersMap = new WeakMap();
    let previousFocusEl = null;
    let currentMenuKind = '';
    let htmlGuardHost = null;
    let htmlGuardReturnFocusEl = null;
    let htmlGuardKeyListenerBound = false;
    let htmlProbeSeq = 0;
    let workspaceTreeMenuSeq = 0;
    let previewObserver = null;
    const cachedConversationViewEls = new Set();
    let lastTreeAuxOpen = { key: '', ts: 0 };
    const TREE_AUX_OPEN_DEDUPE_MS = 450;
    const MINIMIZED_SCREEN_COORD_THRESHOLD = -30000;
    let previewSyncTimer = null;
    let previewDeferredWhileHidden = false;
    let closeListenersBound = false;
    let unsubNativeMenuAction = null;
    const bypassHtmlGuardMap = new WeakMap();
    const RESCUE_STYLE_CACHE_TTL_MS = 2000;
    let rescueStyleCacheRev = 1;
    let excludedNavRefCache = new WeakMap();
    let panelBarRowPadCache = { container: null, navContainer: null, refBtn: null, sig: '', ts: 0, value: '' };
    let rescueNavStyleCache = { refBtn: null, theme: '', sig: '', ts: 0, snap: null };
    let lastAppliedRescueSig = '';

    function isHostWindowHidden() {
      try {
        if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
        const w = win || doc?.defaultView || null;
        if (w) {
          const sx = Number(w.screenX);
          const sy = Number(w.screenY);
          if ((Number.isFinite(sx) && sx <= MINIMIZED_SCREEN_COORD_THRESHOLD)
            || (Number.isFinite(sy) && sy <= MINIMIZED_SCREEN_COORD_THRESHOLD)) {
            return true;
          }
          const sl = Number(w.screenLeft);
          const st = Number(w.screenTop);
          if ((Number.isFinite(sl) && sl <= MINIMIZED_SCREEN_COORD_THRESHOLD)
            || (Number.isFinite(st) && st <= MINIMIZED_SCREEN_COORD_THRESHOLD)) {
            return true;
          }
        }
      } catch { }
      return false;
    }

    function readZeroReflowMenuThemeSig() {
      const de = doc?.documentElement;
      const body = doc?.body;
      const meter = doc?.getElementById?.('ag-context-meter');
      return [
        getThemeNow(),
        meter?.getAttribute?.('data-panel-tone') || '',
        meter?.getAttribute?.('data-theme') || '',
        de?.getAttribute?.('data-theme') || '',
        de?.className || '',
        body?.getAttribute?.('data-theme') || '',
        body?.className || ''
      ].join('|');
    }

    function invalidateRescueStyleCaches() {
      rescueStyleCacheRev += 1;
      excludedNavRefCache = new WeakMap();
      panelBarRowPadCache = { container: null, navContainer: null, refBtn: null, sig: '', ts: 0, value: '' };
      rescueNavStyleCache = { refBtn: null, theme: '', sig: '', ts: 0, snap: null };
      lastAppliedRescueSig = '';
    }

    const getLangNow = () => (typeof options.getLang === 'function' ? (options.getLang() || currentLang) : currentLang);
    const getThemeNow = () => (typeof options.getTheme === 'function' ? (options.getTheme() === 'light' ? 'light' : 'dark') : currentTheme);

    function syncThemeToNode(targetNode) {
      if (!targetNode) return;
      const theme = getThemeNow();
      try { targetNode.setAttribute?.('data-theme', theme); } catch { }
      if (typeof options.syncThemeTarget === 'function') {
        try { options.syncThemeTarget(targetNode); } catch { }
      }
    }

    function syncActiveHostsTheme(opts = {}) {
      const theme = getThemeNow();
      const skipHostTargets = Boolean(opts && opts.skipHostTargets);
      if (menuHost && menuHost.isConnected !== false) {
        if (!skipHostTargets) syncThemeToNode(menuHost);
        const sr = menuHost.shadowRoot || menuHost;
        for (const panel of Array.from(sr.querySelectorAll?.('.ag-cm-menu, .ag-cm-submenu') || [])) {
          try { panel.setAttribute?.('data-theme', theme); } catch { }
        }
      }
      if (htmlGuardHost && htmlGuardHost.isConnected !== false) {
        if (!skipHostTargets) syncThemeToNode(htmlGuardHost);
        const sr = htmlGuardHost.shadowRoot || htmlGuardHost;
        const bar = sr.querySelector?.('.ag-html-guard-bar');
        try { bar?.setAttribute?.('data-theme', theme); } catch { }
      }
      if (doc && typeof doc.querySelectorAll === 'function') {
        for (const bar of Array.from(doc.querySelectorAll('[data-ag-file-preview-actions="true"]') || [])) {
          syncThemeToNode(bar);
        }
      }
      if (rescueDockBtn && rescueDockBtn.isConnected !== false) {
        try {
          rescueDockBtn.setAttribute('data-theme', theme);
          rescueDockBtn.style?.removeProperty?.('--ag-rescue-inactive-color');
        } catch { }
        if (panelRescueButtonPosition !== 'off') {
          try { syncPanelRescueDock(); } catch { }
        }
      }
    }

    function onHostThemePaletteChange() {
      if (!started) return;
      invalidateRescueStyleCaches();
      syncActiveHostsTheme();
    }

    function emitToast(message, tone = 'info') {
      if (typeof options.onToast === 'function') {
        try { options.onToast(String(message || ''), tone); } catch { }
      }
    }

    async function copyText(text) {
      try {
        if (win?.navigator?.clipboard?.writeText) {
          await win.navigator.clipboard.writeText(text);
          return true;
        }
      } catch { }
      try {
        const ta = doc.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        (doc.body || doc.documentElement).appendChild(ta);
        ta.select();
        const ok = doc.execCommand?.('copy');
        ta.remove();
        return Boolean(ok);
      } catch {
        return false;
      }
    }

    function getMenuItems(containerEl) {
      if (!containerEl || typeof containerEl.querySelectorAll !== 'function') return [];
      const raw = containerEl.querySelectorAll('.ag-cm-item');
      const items = [];
      for (let i = 0; i < raw.length; i += 1) {
        const it = raw[i];
        if (!it || it.disabled || it.getAttribute?.('aria-disabled') === 'true') continue;
        items.push(it);
      }
      return items;
    }

    function setFocusedMenuItem(containerEl, nextIndex, isSubmenu) {
      const items = getMenuItems(containerEl);
      if (!items.length) return -1;
      const wrapped = ((nextIndex % items.length) + items.length) % items.length;
      for (let i = 0; i < items.length; i += 1) {
        const active = i === wrapped;
        setElementClassFlag(items[i], 'is-active', active);
        items[i].setAttribute?.('tabindex', active ? '0' : '-1');
      }
      if (isSubmenu) activeSubmenuIndex = wrapped;
      else activeMenuIndex = wrapped;
      try { items[wrapped].focus?.(); } catch { }
      return wrapped;
    }

    function syncMenuHoverIndex(containerEl, itemEl, isSubmenu) {
      const items = getMenuItems(containerEl);
      const idx = items.indexOf(itemEl);
      if (idx >= 0) {
        for (let i = 0; i < items.length; i += 1) {
          setElementClassFlag(items[i], 'is-active', i === idx);
          items[i].setAttribute?.('tabindex', i === idx ? '0' : '-1');
        }
        if (isSubmenu) activeSubmenuIndex = idx;
        else activeMenuIndex = idx;
      }
    }

    function onGlobalPointerDown(ev) {
      if (!menuHost) return;
      const pathArr = typeof ev.composedPath === 'function' ? ev.composedPath() : [ev.target];
      if (pathArr.includes(menuHost)) return;
      if (activeMenuAnchorEl) {
        const tgt = ev?.target;
        if (
          pathArr.includes(activeMenuAnchorEl)
          || tgt === activeMenuAnchorEl
          || activeMenuAnchorEl.contains?.(tgt)
        ) {
          return;
        }
      }
      closeMenu();
    }

    function onGlobalKeyDown(ev) {
      if (!menuHost || !ev || isImeComposingKeyEvent(ev)) return;
      const key = ev.key;
      if (key === 'Escape' || key === 'Tab') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeMenu({ restoreFocus: true });
        return;
      }
      const inSubmenu = Boolean(activeSubmenuEl);
      const targetMenu = inSubmenu ? activeSubmenuEl : activeMenuEl;
      if (!targetMenu) return;
      const items = getMenuItems(targetMenu);
      if (!items.length) return;
      const curIdx = inSubmenu ? activeSubmenuIndex : activeMenuIndex;

      if (key === 'ArrowDown') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        setFocusedMenuItem(targetMenu, curIdx < 0 ? 0 : curIdx + 1, inSubmenu);
      } else if (key === 'ArrowUp') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        setFocusedMenuItem(targetMenu, curIdx < 0 ? items.length - 1 : curIdx - 1, inSubmenu);
      } else if (key === 'Home') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        setFocusedMenuItem(targetMenu, 0, inSubmenu);
      } else if (key === 'End') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        setFocusedMenuItem(targetMenu, items.length - 1, inSubmenu);
      } else if (key === 'ArrowRight' && !inSubmenu) {
        const curItem = curIdx >= 0 ? items[curIdx] : null;
        if (curItem && curItem.getAttribute?.('aria-haspopup') === 'menu') {
          const itemOpenFn = submenuTriggersMap.get(curItem) || activeSubmenuOpenFn;
          if (typeof itemOpenFn === 'function') {
            ev.preventDefault?.();
            ev.stopPropagation?.();
            itemOpenFn({ focusFirst: true });
          }
        }
      } else if (key === 'ArrowLeft' && inSubmenu && typeof activeSubmenuCloseFn === 'function') {
        const returnTrigger = activeSubmenuTriggerEl;
        ev.preventDefault?.();
        ev.stopPropagation?.();
        activeSubmenuCloseFn();
        if (activeMenuEl && returnTrigger) {
          const mainItems = getMenuItems(activeMenuEl);
          const triggerIdx = mainItems.indexOf(returnTrigger);
          if (triggerIdx >= 0) setFocusedMenuItem(activeMenuEl, triggerIdx, false);
        }
      } else if (key === 'Enter' || key === ' ') {
        const curItem = curIdx >= 0 ? items[curIdx] : null;
        if (curItem) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          if (curItem.getAttribute?.('aria-haspopup') === 'menu' && !inSubmenu) {
            const itemOpenFn = submenuTriggersMap.get(curItem) || activeSubmenuOpenFn;
            if (typeof itemOpenFn === 'function') {
              itemOpenFn({ focusFirst: true });
            }
          } else {
            curItem.click?.();
          }
        }
      }
    }

    function onGlobalWindowChange() {
      closeMenu();
    }

    function unbindCloseListeners() {
      if (!closeListenersBound) return;
      closeListenersBound = false;
      try { doc?.removeEventListener?.('pointerdown', onGlobalPointerDown, true); } catch { }
      try { doc?.removeEventListener?.('keydown', onGlobalKeyDown, true); } catch { }
      try { doc?.removeEventListener?.('scroll', onGlobalWindowChange, true); } catch { }
      try { win?.removeEventListener?.('resize', onGlobalWindowChange); } catch { }
      try { win?.removeEventListener?.('blur', onGlobalWindowChange); } catch { }
    }

    function bindCloseListeners() {
      if (closeListenersBound) return;
      closeListenersBound = true;
      try { doc?.addEventListener?.('pointerdown', onGlobalPointerDown, true); } catch { }
      try { doc?.addEventListener?.('keydown', onGlobalKeyDown, true); } catch { }
      try { doc?.addEventListener?.('scroll', onGlobalWindowChange, true); } catch { }
      try { win?.addEventListener?.('resize', onGlobalWindowChange); } catch { }
      try { win?.addEventListener?.('blur', onGlobalWindowChange); } catch { }
    }

    function closeMenu(opts = {}) {
      workspaceTreeMenuSeq += 1;
      const prevFocus = (activeMenuAnchorEl && activeMenuAnchorEl.isConnected !== false)
        ? activeMenuAnchorEl
        : previousFocusEl;
      unbindCloseListeners();
      if (typeof activeSubmenuCloseFn === 'function') {
        try { activeSubmenuCloseFn(); } catch { }
      }
      if (activeMenuAnchorEl) {
        try { activeMenuAnchorEl.setAttribute?.('aria-expanded', 'false'); } catch { }
      }
      if (activeMenuRowEl) {
        try { activeMenuRowEl.removeAttribute?.('data-menu-open'); } catch { }
      }
      activeMenuEl = null;
      activeSubmenuEl = null;
      activeMenuIndex = -1;
      activeSubmenuIndex = -1;
      activeSubmenuOpenFn = null;
      activeSubmenuCloseFn = null;
      activeSubmenuTriggerEl = null;
      activeMenuAnchorEl = null;
      activeMenuRowEl = null;
      previousFocusEl = null;
      currentMenuKind = '';
      if (menuHost) {
        try { menuHost.remove(); } catch { }
        menuHost = null;
      }
      if (opts && opts.restoreFocus && prevFocus && prevFocus.isConnected !== false) {
        try { prevFocus.focus?.(); } catch { }
      }
    }

    function createHostShadow(kind = '') {
      closeMenu();
      previousFocusEl = getDeepActiveElement(doc);
      currentMenuKind = kind;
      menuHost = doc.createElement('div');
      menuHost.id = 'ag-context-menu-hub-host';
      menuHost.setAttribute('data-ag-ws-owned', 'true');
      markMenuPluginNode(menuHost);
      const sr = menuHost.attachShadow ? menuHost.attachShadow({ mode: 'open' }) : menuHost;
      const st = doc.createElement('style');
      if (!cachedMenuCssText) cachedMenuCssText = buildMenuCss();
      st.textContent = cachedMenuCssText;
      sr.appendChild(st);
      (doc.body || doc.documentElement)?.appendChild?.(menuHost);
      syncThemeToNode(menuHost);
      bindCloseListeners();
      return sr;
    }

    function isImeComposingKeyEvent(ev) {
      return Boolean(ev && (ev.isComposing || ev.keyCode === 229));
    }

    function openAuxTabFromTreeInteraction(rawUri, extraOpts = {}) {
      if (typeof options.onOpenInAuxTab !== 'function' || !rawUri) return false;
      const decoded = decodeLocalPathForCopy(rawUri, platform) || String(rawUri);
      const key = platform === 'win32' ? decoded.toLowerCase() : decoded;
      const now = Date.now();
      if (lastTreeAuxOpen.key === key && now - lastTreeAuxOpen.ts < TREE_AUX_OPEN_DEDUPE_MS) {
        return false;
      }
      lastTreeAuxOpen = { key, ts: now };
      void options.onOpenInAuxTab(rawUri, extraOpts);
      return true;
    }

    function onHtmlGuardKeyDown(ev) {
      if (ev && ev.key === 'Escape' && !isImeComposingKeyEvent(ev) && htmlGuardHost) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        closeHtmlGuardBanner({ restoreFocus: true });
      }
    }

    function closeHtmlGuardBanner(opts = {}) {
      htmlProbeSeq += 1;
      const prevFocus = htmlGuardReturnFocusEl;
      htmlGuardReturnFocusEl = null;
      if (htmlGuardKeyListenerBound) {
        htmlGuardKeyListenerBound = false;
        try { doc?.removeEventListener?.('keydown', onHtmlGuardKeyDown, true); } catch { }
      }
      if (htmlGuardHost) {
        try { htmlGuardHost.remove(); } catch { }
        htmlGuardHost = null;
      }
      if (opts && opts.restoreFocus !== false && prevFocus && prevFocus.isConnected !== false) {
        try { prevFocus.focus?.(); } catch { }
      }
    }

    async function invokeOpenLocalFile(rawUri, mode = 'default') {
      if (!rawUri || !started) return { ok: false };
      const copy = getMenuCopy(getLangNow());
      if (typeof options.onOpenLocalFile !== 'function') {
        emitToast(copy.openFailedHint, 'err');
        return { ok: false, status: 'unavailable' };
      }
      try {
        const res = await options.onOpenLocalFile(rawUri, mode);
        if (res?.ok) {
          if (res.status === 'opened_as_text') {
            emitToast(copy.openedAsTextHint, 'info');
          } else if (res.status === 'browser_opened') {
            emitToast(copy.browserOpenedHint, 'ok');
          }
          return res;
        }
        if (res?.status === 'executable_blocked' || res?.reason === 'executable_blocked') {
          emitToast(copy.executableBlockedHint, 'err');
        } else if (res?.status === 'unc_blocked' || res?.reason === 'unc_path_blocked') {
          emitToast(copy.uncBlockedHint, 'err');
        } else if (res?.status === 'not_found') {
          emitToast(copy.pathNotFoundHint, 'err');
        } else {
          emitToast(copy.openFailedHint, 'err');
        }
        return res || { ok: false };
      } catch {
        emitToast(copy.openFailedHint, 'err');
        return { ok: false };
      }
    }

    async function invokeRevealLocalFile(rawUri) {
      if (!rawUri || !started) return { ok: false };
      const copy = getMenuCopy(getLangNow());
      if (typeof options.onRevealLocalFile !== 'function') {
        emitToast(copy.revealFailedHint, 'err');
        return { ok: false };
      }
      try {
        const res = await options.onRevealLocalFile(rawUri);
        if (res?.ok && res?.status === 'parent_opened') {
          emitToast(copy.parentOpenedHint, 'info');
        } else if (!res?.ok) {
          if (res?.status === 'unc_blocked' || res?.reason === 'unc_path_blocked') {
            emitToast(copy.uncBlockedHint, 'err');
          } else {
            emitToast(res?.status === 'not_found' ? copy.pathNotFoundHint : copy.revealFailedHint, 'err');
          }
        }
        return res || { ok: false };
      } catch {
        emitToast(copy.revealFailedHint, 'err');
        return { ok: false };
      }
    }

    function showHtmlGuardBanner({ rawUri, probe, anchorEl }) {
      const existingReturn = htmlGuardHost ? htmlGuardReturnFocusEl : null;
      const activeNow = getDeepActiveElement(doc);
      const activeOutside = (
        activeNow
        && activeNow !== doc?.body
        && activeNow !== doc?.documentElement
        && (!htmlGuardHost || !htmlGuardHost.contains?.(activeNow))
      ) ? activeNow : null;
      const anchorFocusable = (anchorEl && anchorEl.isConnected !== false && typeof anchorEl.focus === 'function')
        ? anchorEl
        : null;
      const nextReturnFocus = existingReturn || activeOutside || anchorFocusable;
      closeHtmlGuardBanner({ restoreFocus: false });
      htmlGuardReturnFocusEl = nextReturnFocus;
      const copy = getMenuCopy(getLangNow());
      const theme = getThemeNow();
      htmlGuardHost = doc.createElement('div');
      htmlGuardHost.id = 'ag-html-guard-banner-host';
      htmlGuardHost.setAttribute('data-ag-ws-owned', 'true');
      markMenuPluginNode(htmlGuardHost);
      const sr = htmlGuardHost.attachShadow ? htmlGuardHost.attachShadow({ mode: 'open' }) : htmlGuardHost;
      const st = doc.createElement('style');
      st.textContent = buildMenuCss();
      sr.appendChild(st);

      const bar = doc.createElement('div');
      bar.className = 'ag-html-guard-bar';
      bar.setAttribute('role', 'alertdialog');
      bar.setAttribute('data-theme', theme);
      bar.setAttribute('data-testid', 'ag-html-guard-banner');

      const msgWrap = doc.createElement('div');
      msgWrap.className = 'ag-html-guard-msg';
      const titleSpan = doc.createElement('span');
      titleSpan.textContent = copy.htmlGuardTitle;
      msgWrap.appendChild(titleSpan);
      if (probe && Number(probe.sizeBytes) > 0) {
        const metaSpan = doc.createElement('span');
        metaSpan.className = 'ag-html-guard-meta';
        metaSpan.textContent = `· ${formatByteSizeCompact(probe.sizeBytes)}`;
        msgWrap.appendChild(metaSpan);
      }

      const actions = doc.createElement('div');
      actions.className = 'ag-html-guard-actions';

      let primaryActionBtn = null;
      if (typeof options.onOpenInAuxTab === 'function') {
        const safeRenderBtn = doc.createElement('button');
        safeRenderBtn.type = 'button';
        safeRenderBtn.className = 'ag-html-guard-btn is-primary';
        safeRenderBtn.setAttribute('data-testid', 'ag-html-guard-safe-render');
        safeRenderBtn.textContent = copy.htmlGuardSafeRender || copy.openInAuxTab;
        safeRenderBtn.addEventListener('click', async (ev) => {
          ev.stopPropagation?.();
          closeHtmlGuardBanner({ restoreFocus: true });
          await options.onOpenInAuxTab(rawUri, {});
        });
        actions.appendChild(safeRenderBtn);
        primaryActionBtn = safeRenderBtn;
      }

      const browserBtn = doc.createElement('button');
      browserBtn.type = 'button';
      browserBtn.className = typeof options.onOpenInAuxTab === 'function' ? 'ag-html-guard-btn' : 'ag-html-guard-btn is-primary';
      browserBtn.setAttribute('data-testid', 'ag-html-guard-open-browser');
      browserBtn.textContent = copy.htmlGuardOpenBrowser;
      browserBtn.addEventListener('click', async (ev) => {
        ev.stopPropagation?.();
        closeHtmlGuardBanner({ restoreFocus: true });
        await invokeOpenLocalFile(rawUri, 'browser_html');
      });
      if (!primaryActionBtn) primaryActionBtn = browserBtn;

      const previewBtn = doc.createElement('button');
      previewBtn.type = 'button';
      previewBtn.className = 'ag-html-guard-btn';
      previewBtn.setAttribute('data-testid', 'ag-html-guard-still-preview');
      previewBtn.textContent = copy.htmlGuardStillPreview;
      previewBtn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        closeHtmlGuardBanner({ restoreFocus: true });
        if (anchorEl && typeof anchorEl === 'object') {
          bypassHtmlGuardMap.set(anchorEl, Date.now() + 5000);
          try { anchorEl.click?.(); } catch { }
        }
      });

      const dismissBtn = doc.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'ag-html-guard-btn';
      dismissBtn.setAttribute('data-testid', 'ag-html-guard-dismiss');
      dismissBtn.textContent = copy.htmlGuardDismiss;
      dismissBtn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        closeHtmlGuardBanner({ restoreFocus: true });
      });

      actions.appendChild(browserBtn);
      actions.appendChild(previewBtn);
      actions.appendChild(dismissBtn);
      bar.appendChild(msgWrap);
      bar.appendChild(actions);
      sr.appendChild(bar);
      (doc.body || doc.documentElement)?.appendChild?.(htmlGuardHost);
      syncThemeToNode(htmlGuardHost);
      if (primaryActionBtn) {
        try { primaryActionBtn.focus?.(); } catch { }
      }
      if (!htmlGuardKeyListenerBound) {
        htmlGuardKeyListenerBound = true;
        try { doc.addEventListener?.('keydown', onHtmlGuardKeyDown, true); } catch { }
      }
    }

    function ensurePreviewActionStyles() {
      if (!doc || !doc.head) return;
      if (doc.getElementById?.(PREVIEW_ACTION_STYLE_ID)) return;
      const st = doc.createElement('style');
      st.id = PREVIEW_ACTION_STYLE_ID;
      st.textContent = buildPreviewActionsCss();
      doc.head.appendChild(st);
    }

    function removePreviewHeaderActions() {
      if (!doc) return;
      for (const node of Array.from(doc.querySelectorAll?.('[data-ag-file-preview-actions="true"]') || [])) {
        try { node.remove(); } catch { }
      }
      try { doc.getElementById?.(PREVIEW_ACTION_STYLE_ID)?.remove?.(); } catch { }
    }

    function syncPreviewHeaderActions() {
      if (!started || !doc || typeof doc.querySelectorAll !== 'function') return;
      if (!fileLinkContextMenuEnabled) {
        removePreviewHeaderActions();
        return;
      }
      const headers = Array.from(doc.querySelectorAll(PREVIEW_HEADER_SELECTOR) || []);
      if (headers.length === 0) return;

      const lang = getLangNow();
      const theme = getThemeNow();
      const copy = getMenuCopy(lang);
      const revealLabel = platform === 'darwin'
        ? copy.revealMac
        : (platform === 'win32' ? copy.revealWindows : copy.revealLinux);

      for (const hdr of headers) {
        const hit = extractPreviewHeaderTarget(hdr);
        const existingBar = hdr.querySelector?.('[data-ag-file-preview-actions="true"]');
        if (!hit) {
          if (existingBar) { try { existingBar.remove(); } catch { } }
          continue;
        }
        const policy = classifyLocalFilePathClient(hit.rawUri);
        if (policy.uncBlocked) {
          if (existingBar) { try { existingBar.remove(); } catch { } }
          continue;
        }
        const sig = `${hit.rawUri}|${policy.tier}|${policy.isHtml ? '1' : '0'}|${lang}|${theme}`;
        if (existingBar && existingBar.getAttribute?.('data-ag-fp-sig') === sig) {
          continue;
        }
        if (existingBar) { try { existingBar.remove(); } catch { } }

        ensurePreviewActionStyles();
        const bar = doc.createElement('div');
        bar.className = 'ag-fp-actions';
        bar.setAttribute('data-ag-file-preview-actions', 'true');
        bar.setAttribute('data-ag-ws-owned', 'true');
        bar.setAttribute('data-ag-fp-sig', sig);
        bar.setAttribute('data-testid', 'ag-file-preview-actions');
        markMenuPluginNode(bar);

        const resolveLatestUri = () => {
          if (!started || !fileLinkContextMenuEnabled || hdr.isConnected === false || bar.isConnected === false) return '';
          const current = extractPreviewHeaderTarget(hdr)?.rawUri;
          return current && !isClientUncPath(current) ? current : '';
        };

        if (typeof options.onOpenLocalFile === 'function') {
          if (policy.isHtml) {
            const browserBtn = doc.createElement('button');
            browserBtn.type = 'button';
            browserBtn.className = 'ag-fp-btn';
            browserBtn.setAttribute('data-testid', 'ag-fp-open-browser');
            browserBtn.textContent = copy.openInExternalBrowser;
            browserBtn.addEventListener('click', (ev) => {
              ev.stopPropagation?.();
              void invokeOpenLocalFile(resolveLatestUri(), 'browser_html');
            });
            bar.appendChild(browserBtn);
          } else if (policy.tier === 'normal' || policy.tier === 'script_as_text') {
            const primaryBtn = doc.createElement('button');
            primaryBtn.type = 'button';
            primaryBtn.className = 'ag-fp-btn';
            primaryBtn.setAttribute('data-testid', 'ag-fp-open-default');
            primaryBtn.textContent = policy.tier === 'script_as_text' ? copy.openAsPlainText : copy.openDefault;
            primaryBtn.addEventListener('click', (ev) => {
              ev.stopPropagation?.();
              void invokeOpenLocalFile(resolveLatestUri(), 'default');
            });
            bar.appendChild(primaryBtn);
          }

          const openWithBtn = doc.createElement('button');
          openWithBtn.type = 'button';
          openWithBtn.className = 'ag-fp-btn';
          openWithBtn.setAttribute('data-testid', 'ag-fp-open-with');
          openWithBtn.textContent = copy.openWith;
          openWithBtn.addEventListener('click', (ev) => {
            ev.stopPropagation?.();
            void invokeOpenLocalFile(resolveLatestUri(), 'open_with');
          });
          bar.appendChild(openWithBtn);
        }

        if (typeof options.onRevealLocalFile === 'function') {
          const revealBtn = doc.createElement('button');
          revealBtn.type = 'button';
          revealBtn.className = 'ag-fp-btn';
          revealBtn.setAttribute('data-testid', 'ag-fp-reveal-file');
          revealBtn.textContent = revealLabel;
          revealBtn.addEventListener('click', (ev) => {
            ev.stopPropagation?.();
            void invokeRevealLocalFile(resolveLatestUri());
          });
          bar.appendChild(revealBtn);
        }

        if (bar.children && bar.children.length > 0) {
          hdr.appendChild(bar);
          syncThemeToNode(bar);
        }
      }
    }

    function schedulePreviewHeaderSync() {
      if (!started || previewSyncTimer) return;
      if (isHostWindowHidden()) {
        previewDeferredWhileHidden = true;
        return;
      }
      previewSyncTimer = setTimeout(() => {
        previewSyncTimer = null;
        if (!started) return;
        if (isHostWindowHidden()) {
          previewDeferredWhileHidden = true;
          return;
        }
        if (fileLinkContextMenuEnabled) syncPreviewHeaderActions();
        if (panelRescueButtonPosition !== 'off') syncPanelRescueDock();
      }, 140);
    }

    function onVisibilityChange() {
      if (!started) return;
      if (isHostWindowHidden()) {
        if (previewSyncTimer) {
          clearTimeout(previewSyncTimer);
          previewSyncTimer = null;
          previewDeferredWhileHidden = true;
        }
        return;
      }
      if (!previewDeferredWhileHidden) return;
      previewDeferredWhileHidden = false;
      schedulePreviewHeaderSync();
    }

    function showFileMenu({ x, y, rawUri }) {
      const copy = getMenuCopy(getLangNow());
      const theme = getThemeNow();
      const policy = classifyLocalFilePathClient(rawUri);
      const sr = createHostShadow('file');
      const menu = doc.createElement('div');
      menu.className = 'ag-cm-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('data-theme', theme);
      menu.setAttribute('data-testid', 'ag-file-link-context-menu');

      const revealLabel = platform === 'darwin'
        ? copy.revealMac
        : (platform === 'win32' ? copy.revealWindows : copy.revealLinux);

      const makeItem = ({ testId, label, iconSvg, disabled = false, onClick }) => {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ag-cm-item';
        btn.setAttribute('role', 'menuitem');
        btn.setAttribute('data-testid', testId);
        if (disabled) {
          btn.disabled = true;
          btn.setAttribute('aria-disabled', 'true');
        }
        btn.innerHTML = `<span class="ag-cm-item-icon">${iconSvg}</span><span class="ag-cm-item-label"></span>`;
        btn.querySelector('.ag-cm-item-label').textContent = label;
        if (!disabled) {
          btn.addEventListener('mouseenter', () => syncMenuHoverIndex(menu, btn, false));
          if (typeof onClick === 'function') {
            btn.addEventListener('click', onClick);
          }
        }
        return btn;
      };

      const iconOpen = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3h7v7"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg>';
      const iconText = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>';
      const iconOpenWith = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>';
      const iconShield = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/></svg>';
      const iconGlobe = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="3" y1="12" x2="21" y2="12"/><path d="M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>';
      const iconFolder = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';
      const iconCopy = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

      let itemCount = 0;

      if (policy.uncBlocked) {
        menu.appendChild(makeItem({
          testId: 'ag-cm-unc-blocked',
          label: copy.uncBlockedHint,
          iconSvg: iconShield,
          disabled: true
        }));
        itemCount += 1;
      } else {
        if (typeof options.onOpenInAuxTab === 'function' && !isNativePassthroughFile(rawUri)) {
          menu.appendChild(makeItem({
            testId: 'ag-cm-open-aux-tab',
            label: copy.openInAuxTab,
            iconSvg: iconText,
            onClick: async () => {
              closeMenu();
              await options.onOpenInAuxTab(rawUri, {});
            }
          }));
          itemCount += 1;
        }
        if (typeof options.onOpenLocalFile === 'function') {
          if (policy.tier === 'blocked_binary') {
            menu.appendChild(makeItem({
              testId: 'ag-cm-open-blocked',
              label: copy.executableBlockedLabel,
              iconSvg: iconShield,
              disabled: true
            }));
            itemCount += 1;
          } else if (policy.tier === 'script_as_text') {
            menu.appendChild(makeItem({
              testId: 'ag-cm-open-default',
              label: copy.openAsPlainText,
              iconSvg: iconText,
              onClick: async () => {
                closeMenu();
                await invokeOpenLocalFile(rawUri, 'default');
              }
            }));
            itemCount += 1;
          } else {
            if (policy.isHtml) {
              menu.appendChild(makeItem({
                testId: 'ag-cm-open-browser',
                label: copy.openInExternalBrowser,
                iconSvg: iconGlobe,
                onClick: async () => {
                  closeMenu();
                  await invokeOpenLocalFile(rawUri, 'browser_html');
                }
              }));
              itemCount += 1;
            }
            menu.appendChild(makeItem({
              testId: 'ag-cm-open-default',
              label: copy.openDefault,
              iconSvg: iconOpen,
              onClick: async () => {
                closeMenu();
                await invokeOpenLocalFile(rawUri, 'default');
              }
            }));
            itemCount += 1;
          }

          menu.appendChild(makeItem({
            testId: 'ag-cm-open-with',
            label: copy.openWith,
            iconSvg: iconOpenWith,
            onClick: async () => {
              closeMenu();
              await invokeOpenLocalFile(rawUri, 'open_with');
            }
          }));
          itemCount += 1;

          const sep = doc.createElement('div');
          sep.className = 'ag-cm-sep';
          menu.appendChild(sep);
        }

        menu.appendChild(makeItem({
          testId: 'ag-cm-reveal-file',
          label: revealLabel,
          iconSvg: iconFolder,
          onClick: async () => {
            closeMenu();
            await invokeRevealLocalFile(rawUri);
          }
        }));
        itemCount += 1;
      }

      menu.appendChild(makeItem({
        testId: 'ag-cm-copy-path',
        label: copy.copyFilePath,
        iconSvg: iconCopy,
        onClick: async () => {
          closeMenu();
          const cleanPath = decodeLocalPathForCopy(rawUri, platform) || rawUri;
          const ok = await copyText(cleanPath);
          if (ok) emitToast(`${copy.copiedPath}: ${cleanPath}`, 'ok');
        }
      }));
      itemCount += 1;

      const estHeight = Math.max(86, itemCount * 32 + 24);
      const initPos = computeMenuPlacement(x, y, 236, estHeight, win, 8);
      applyMenuPlacement(menu, initPos);
      sr.appendChild(menu);

      activeMenuEl = menu;
      activeMenuIndex = -1;
      const dims = measureMenuDimensions(menu, 236, estHeight);
      const pos = computeMenuPlacement(x, y, dims.width, dims.height, win, 8);
      if (pos.left !== initPos.left || pos.top !== initPos.top || pos.transformOrigin !== initPos.transformOrigin) {
        applyMenuPlacement(menu, pos);
      }
    }

    function closeModalHost(opts = {}) {
      const prevFocus = modalReturnFocusEl;
      modalReturnFocusEl = null;
      if (modalFocusTimer) {
        clearTimeout(modalFocusTimer);
        modalFocusTimer = null;
      }
      if (modalKeydownHandler) {
        try { doc?.removeEventListener?.('keydown', modalKeydownHandler, true); } catch { }
        modalKeydownHandler = null;
      }
      if (modalHost) {
        try { modalHost.remove(); } catch { }
        modalHost = null;
      }
      if (opts && opts.restoreFocus !== false && prevFocus && prevFocus.isConnected !== false) {
        try { prevFocus.focus?.(); } catch { }
      }
    }

    function mapWorkspaceFsErrorMessage(errorCode, copy, res = null) {
      const base = {
        outside_workspace: copy.treeErrOutside,
        no_workspace_root: copy.treeErrOutside,
        symlink_escape: copy.treeErrSymlink,
        unc_blocked: copy.treeErrSymlink,
        protected_path: copy.treeErrProtected,
        trash_unavailable: copy.treeErrTrashUnavailable,
        already_exists: copy.treeErrExists,
        invalid_name: copy.treeErrInvalidName,
        reserved_name: copy.treeErrReservedName || copy.treeErrInvalidName,
        path_too_long: copy.treeErrPathTooLong,
        self_nesting_blocked: copy.treeErrSelfNest,
        permission_denied: copy.treeErrPermission || copy.treeErrFailed,
        file_locked: copy.treeErrLocked || copy.treeErrFailed,
        disk_full: copy.treeErrDiskFull || copy.treeErrFailed,
        path_not_found: copy.treeErrNotFound || copy.treeErrFailed
      }[errorCode || ''] || copy.treeErrFailed;
      const osCode = typeof res?.osCode === 'string' && res.osCode.trim() ? res.osCode.trim() : '';
      return osCode && !base.includes(osCode) ? `${base} (${osCode})` : base;
    }

    function showShadowDialog({ title, body = '', defaultValue = null, okLabel, cancelLabel, danger = false, onSubmit, returnFocusEl = null }) {
      const existingReturn = modalHost ? modalReturnFocusEl : null;
      const activeNow = getDeepActiveElement(doc);
      const activeOutside = (
        activeNow
        && activeNow !== doc?.body
        && activeNow !== doc?.documentElement
        && (!modalHost || !modalHost.contains?.(activeNow))
      ) ? activeNow : null;
      const nextReturnFocus = returnFocusEl || existingReturn || activeOutside;
      closeModalHost({ restoreFocus: false });
      if (!doc || !doc.body) return;
      modalReturnFocusEl = nextReturnFocus;
      const host = doc.createElement('div');
      host.id = 'ag-cm-dialog-host';
      host.setAttribute('data-ag-ws-owned', 'true');
      host.setAttribute('data-ag-plugin-i18n', 'true');
      host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:auto;';
      const sr = host.attachShadow({ mode: 'open' });
      const style = doc.createElement('style');
      style.textContent = `
        * { box-sizing: border-box; font-family: var(--ag-host-font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif); -webkit-font-smoothing: antialiased; text-rendering: optimizeLegibility; }
        .backdrop { position: fixed; inset: 0; display: grid; place-items: center; background: rgba(0,0,0,0.46); backdrop-filter: blur(4px); }
        .card { width: min(390px, 92vw); padding: 16px; border-radius: 12px;
          background: var(--ag-panel-popover-bg, var(--ag-panel-elevated, #1d1e23));
          color: var(--ag-host-fg, #f4f4f6);
          border: 1px solid var(--ag-host-control-border, rgba(255,255,255,0.18));
          box-shadow: 0 20px 48px rgba(0,0,0,0.45); }
        :host([data-panel-tone="light"]) .card, :host([data-theme="light"]:not([data-panel-tone="dark"])) .card {
          background: var(--ag-panel-popover-bg, #ffffff); color: var(--ag-host-fg, #18181b);
          border-color: var(--ag-host-control-border, rgba(15,23,42,0.18)); }
        :host([data-theme="dark"][data-panel-tone="light"]) .card {
          background: var(--ag-panel-popover-bg, var(--ag-custom-panel-bg, #ffffff)); color: var(--ag-panel-popover-fg, #18181b);
          border-color: var(--ag-host-control-border, rgba(15,23,42,0.18)); }
        :host([data-theme="light"][data-panel-tone="dark"]) .card {
          background: var(--ag-panel-popover-bg, var(--ag-custom-panel-bg, #1d1e23)); color: var(--ag-panel-popover-fg, #f4f4f6);
          border-color: var(--ag-host-control-border, rgba(255,255,255,0.18)); }
        h3 { margin: 0 0 8px; font-size: 14px; font-weight: 500; }
        p { margin: 0 0 12px; font-size: 12.5px; line-height: 1.5; color: var(--ag-host-fg-secondary, inherit); overflow-wrap: anywhere; }
        :host([data-theme="dark"][data-panel-tone="light"]) p { color: var(--ag-panel-popover-fg-secondary, #3f3f46); }
        :host([data-theme="light"][data-panel-tone="dark"]) p { color: var(--ag-panel-popover-fg-secondary, #d4d4d8); }
        input { width: 100%; padding: 7px 10px; border-radius: 7px; font-size: 13px; margin-bottom: 6px;
          background: var(--ag-panel-row-bg, rgba(128,128,128,0.12)); color: inherit;
          border: 1px solid var(--ag-host-control-border, rgba(128,128,128,0.35)); }
        input[aria-invalid="true"] { border-color: #ef4444; }
        input:focus, input:focus-visible { outline: none; box-shadow: none; border-color: var(--ag-host-control-border, rgba(128,128,128,0.48)); }
        .err-msg { margin: 0 0 10px; font-size: 12px; line-height: 1.45; color: #f87171; overflow-wrap: anywhere; }
        :host([data-panel-tone="light"]) .err-msg, :host([data-theme="light"]:not([data-panel-tone="dark"])) .err-msg { color: #dc2626; }
        .err-msg[hidden] { display: none; }
        .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
        button { padding: 6px 12px; border-radius: 7px; font-size: 12.5px; cursor: pointer;
          background: var(--ag-panel-row-bg, rgba(128,128,128,0.14)); color: inherit;
          border: 1px solid var(--ag-host-control-border, rgba(128,128,128,0.3)); }
        button:focus-visible { outline: 2px solid var(--ag-host-accent, var(--primary, #60a5fa)); outline-offset: 2px; }
        button:disabled { opacity: 0.55; cursor: not-allowed; }
        button.primary { background: var(--ag-host-accent-soft-bg, rgba(59,130,246,0.2));
          color: var(--ag-host-accent-on-soft, inherit); border-color: var(--ag-host-accent-border, #60a5fa); font-weight: 500; }
        button.danger { background: rgba(239,68,68,0.16); color: #ef4444; border-color: rgba(239,68,68,0.45); font-weight: 500; }
        button.danger:focus-visible { outline: 2px solid #ef4444; outline-offset: 2px; }
      `;
      sr.appendChild(style);
      const backdrop = doc.createElement('div');
      backdrop.className = 'backdrop';
      backdrop.setAttribute('data-testid', 'ag-cm-dialog-backdrop');
      const card = doc.createElement('div');
      card.className = 'card';
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('data-testid', 'ag-cm-dialog-card');
      const h3 = doc.createElement('h3');
      h3.textContent = title;
      card.appendChild(h3);
      if (body) {
        const p = doc.createElement('p');
        p.textContent = body;
        card.appendChild(p);
      }
      let inp = null;
      let errEl = null;
      if (defaultValue !== null) {
        inp = doc.createElement('input');
        inp.type = 'text';
        inp.value = String(defaultValue);
        inp.setAttribute('data-testid', 'ag-cm-dialog-input');
        card.appendChild(inp);
      }
      errEl = doc.createElement('div');
      errEl.className = 'err-msg';
      errEl.setAttribute('role', 'alert');
      errEl.setAttribute('data-testid', 'ag-cm-dialog-error');
      errEl.hidden = true;
      card.appendChild(errEl);

      const actions = doc.createElement('div');
      actions.className = 'actions';
      const cancelBtn = doc.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.setAttribute('data-testid', 'ag-cm-dialog-cancel');
      cancelBtn.textContent = cancelLabel;
      const okBtn = doc.createElement('button');
      okBtn.type = 'button';
      okBtn.className = danger ? 'danger' : 'primary';
      okBtn.setAttribute('data-testid', 'ag-cm-dialog-ok');
      okBtn.textContent = okLabel;
      actions.appendChild(cancelBtn);
      actions.appendChild(okBtn);
      card.appendChild(actions);
      backdrop.appendChild(card);
      sr.appendChild(backdrop);
      doc.body.appendChild(host);
      syncThemeToNode(host);
      modalHost = host;

      let submitting = false;
      const showInlineError = (msg) => {
        if (!errEl) return;
        errEl.textContent = String(msg || '');
        errEl.hidden = !msg;
        if (inp) {
          if (msg) inp.setAttribute('aria-invalid', 'true');
          else inp.removeAttribute('aria-invalid');
        }
      };

      const submit = async () => {
        if (submitting) return;
        const val = inp ? inp.value.trim() : true;
        if (inp && !val) {
          showInlineError(getMenuCopy(getLangNow()).treeErrInvalidName);
          try { inp.focus(); } catch { }
          return;
        }
        if (typeof onSubmit !== 'function') {
          closeModalHost({ restoreFocus: true });
          return;
        }
        submitting = true;
        okBtn.disabled = true;
        showInlineError('');
        try {
          const res = await onSubmit(val);
          if (res && res.ok === false) {
            const c = getMenuCopy(getLangNow());
            const msg = res.inlineMessage || mapWorkspaceFsErrorMessage(res.errorCode, c, res);
            showInlineError(msg);
            if (inp) { try { inp.focus(); inp.select(); } catch { } }
            return;
          }
          closeModalHost({ restoreFocus: true });
        } catch (err) {
          const c = getMenuCopy(getLangNow());
          showInlineError(err?.message || c.treeErrFailed);
          if (inp) { try { inp.focus(); } catch { } }
        } finally {
          submitting = false;
          if (okBtn) okBtn.disabled = false;
        }
      };

      if (inp) {
        inp.addEventListener('input', () => showInlineError(''));
        inp.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !isImeComposingKeyEvent(e)) {
            e.preventDefault();
            e.stopPropagation();
            void submit();
          } else if (e.key === 'Escape' && !isImeComposingKeyEvent(e)) {
            e.preventDefault();
            e.stopPropagation();
            closeModalHost({ restoreFocus: true });
          }
        });
      }
      cancelBtn.addEventListener('click', () => closeModalHost({ restoreFocus: true }));
      okBtn.addEventListener('click', () => { void submit(); });
      backdrop.addEventListener('pointerdown', (e) => {
        const path = typeof e.composedPath === 'function' ? e.composedPath() : [e.target];
        if (e.target === backdrop && !path.includes(card)) {
          closeModalHost({ restoreFocus: true });
        }
      });
      let lastHandledDialogKeyEvent = null;
      const getDialogFocusables = () => {
        const queried = getFocusableElements(card);
        if (queried.length > 0) return queried;
        return [inp, cancelBtn, okBtn].filter((el) => el && !el.disabled && !el.hidden);
      };
      const handleDialogKeyDown = (e) => {
        if (!e || modalHost !== host || e === lastHandledDialogKeyEvent) return;
        lastHandledDialogKeyEvent = e;
        if (e.key === 'Tab') {
          e.preventDefault?.();
          e.stopPropagation?.();
          const focusables = getDialogFocusables();
          if (!focusables.length) return;
          let active = (sr.activeElement && focusables.includes(sr.activeElement))
            ? sr.activeElement
            : (focusables.includes(e.target) ? e.target : null);
          if (!active) {
            const deep = getDeepActiveElement(doc);
            if (deep && focusables.includes(deep)) active = deep;
          }
          const idx = active ? focusables.indexOf(active) : -1;
          const nextIdx = e.shiftKey
            ? (idx <= 0 ? focusables.length - 1 : idx - 1)
            : (idx < 0 || idx >= focusables.length - 1 ? 0 : idx + 1);
          try { focusables[nextIdx].focus?.(); } catch { }
          return;
        }
        if (e.key === 'Escape' && !isImeComposingKeyEvent(e)) {
          e.preventDefault?.();
          e.stopPropagation?.();
          closeModalHost({ restoreFocus: true });
        } else if (e.key === 'Enter' && !isImeComposingKeyEvent(e) && !inp) {
          const active = sr.activeElement || e.target;
          if (active === cancelBtn) {
            e.preventDefault?.();
            e.stopPropagation?.();
            closeModalHost({ restoreFocus: true });
            return;
          }
          e.preventDefault?.();
          e.stopPropagation?.();
          void submit();
        }
      };
      modalKeydownHandler = handleDialogKeyDown;
      try { doc.addEventListener?.('keydown', handleDialogKeyDown, true); } catch { }
      sr.addEventListener('keydown', handleDialogKeyDown);
      const initialFocusEl = inp || cancelBtn;
      try { initialFocusEl.focus?.(); if (inp) inp.select?.(); } catch { }
      modalFocusTimer = setTimeout(() => {
        modalFocusTimer = null;
        if (modalHost !== host) return;
        try { initialFocusEl.focus?.(); if (inp) inp.select?.(); } catch { }
      }, 0);
      modalFocusTimer?.unref?.();
    }

    async function runWorkspaceFsOp(payload, sidebarEl, copy, opts = {}) {
      if (typeof options.onWorkspaceFs !== 'function') {
        if (!opts.suppressErrorToast) emitToast(copy.treeErrFailed, 'err');
        return { ok: false, errorCode: 'unsupported', inlineMessage: copy.treeErrFailed };
      }
      const res = await options.onWorkspaceFs(payload);
      if (!res?.ok) {
        const msg = mapWorkspaceFsErrorMessage(res?.errorCode, copy, res);
        if (!opts.suppressErrorToast) emitToast(msg, 'err');
        return { ...(res || { ok: false }), ok: false, inlineMessage: msg };
      }
      triggerWorkspaceTreeRefresh(doc, sidebarEl);
      if (typeof options.onWorkspaceFileMutated === 'function') {
        try { options.onWorkspaceFileMutated(res); } catch { }
      }
      emitToast(copy.treeDoneHint, 'ok');
      return res;
    }

    async function showWorkspaceTreeMenu({ x, y, treeHit }) {
      const menuReqSeq = ++workspaceTreeMenuSeq;
      const lang = getLangNow();
      const copy = getMenuCopy(lang);
      const isBlank = Boolean(treeHit.isBlank || treeHit.kind === 'blank');
      let resolvedPath = decodeLocalPathForCopy(treeHit.rawUri, platform) || treeHit.rawUri || '';
      let isDirectory = isBlank ? true : Boolean(treeHit.isDirectory);
      let relativePath = treeHit.relativePath || '';
      let workspaceRoot = treeHit.workspaceRoots?.[0] || '';
      let isProtected = isBlank;

      if (typeof options.onWorkspaceFs === 'function') {
        const verified = await options.onWorkspaceFs({
          action: 'verifyPath',
          path: treeHit.rawUri || '',
          relativePath: treeHit.relativePath || '',
          workspaceRoots: treeHit.workspaceRoots || []
        });
        if (!started || menuReqSeq !== workspaceTreeMenuSeq) return;
        if (verified?.ok && verified.realPath) {
          resolvedPath = verified.realPath;
          isDirectory = isBlank ? true : Boolean(verified.isDirectory);
          relativePath = verified.relativePath || relativePath;
          workspaceRoot = verified.workspaceRoot || workspaceRoot;
          isProtected = isBlank ? true : Boolean(verified.protected);
        } else if (treeHit.needsBackendVerify) {
          return;
        }
      }
      if (!started || menuReqSeq !== workspaceTreeMenuSeq) return;
      if (!resolvedPath && !isBlank) return;

      const sr = createHostShadow('file');
      const menu = doc.createElement('div');
      menu.className = 'ag-cm-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('data-theme', getThemeNow());
      menu.setAttribute('data-testid', 'ag-workspace-tree-context-menu');
      menu.setAttribute('data-tree-menu-kind', isBlank ? 'blank' : (isDirectory ? 'directory' : 'file'));

      const rawParent = isDirectory ? resolvedPath : resolvedPath.replace(/[\\/][^\\/]+$/, '');
      const parentDir = /^[A-Za-z]:$/.test(rawParent) ? `${rawParent}\\` : (rawParent || (resolvedPath.startsWith('/') ? '/' : ''));
      const entryName = resolvedPath.split(/[\\/]/).pop() || '';
      const policy = resolvedPath ? classifyLocalFilePathClient(resolvedPath) : { uncBlocked: false, isHtml: false, tier: 'standard' };
      const revealLabel = platform === 'darwin' ? copy.revealMac : (platform === 'linux' ? copy.revealLinux : copy.revealWindows);
      const openFolderLabel = platform === 'darwin' ? copy.openFolderMac : (platform === 'linux' ? copy.openFolderLinux : copy.openFolderWindows);
      let itemCount = 0;

      const addItem = (testId, label, onClick, opts = {}) => {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ag-cm-item' + (opts.danger ? ' is-danger' : '');
        btn.setAttribute('role', 'menuitem');
        btn.setAttribute('data-testid', testId);
        if (opts.disabled) { btn.disabled = true; btn.setAttribute('aria-disabled', 'true'); }
        const lbl = doc.createElement('span');
        lbl.className = 'ag-cm-item-label';
        lbl.textContent = label;
        btn.appendChild(lbl);
        if (!opts.disabled) {
          btn.addEventListener('mouseenter', () => syncMenuHoverIndex(menu, btn, false));
          if (typeof onClick === 'function') btn.addEventListener('click', onClick);
        }
        menu.appendChild(btn);
        itemCount++;
      };
      const addSep = () => {
        const sep = doc.createElement('div');
        sep.className = 'ag-cm-sep';
        menu.appendChild(sep);
      };

      const resolveTreeDialogReturnFocus = () => {
        if (previousFocusEl && previousFocusEl.isConnected !== false) return previousFocusEl;
        if (treeHit?.rowEl && treeHit.rowEl.isConnected !== false) return treeHit.rowEl;
        return null;
      };

      const openNewFileDialog = () => {
        const returnFocusEl = resolveTreeDialogReturnFocus();
        closeMenu();
        showShadowDialog({
          title: copy.treeNewFile,
          body: copy.treePromptNewFile,
          defaultValue: '',
          okLabel: copy.treeOkBtn,
          cancelLabel: copy.treeCancelBtn,
          returnFocusEl,
          onSubmit: (name) => runWorkspaceFsOp({ action: 'createFile', parentDir, name, workspaceRoot }, treeHit.sidebarEl, copy, { suppressErrorToast: true })
        });
      };
      const openNewFolderDialog = () => {
        const returnFocusEl = resolveTreeDialogReturnFocus();
        closeMenu();
        showShadowDialog({
          title: copy.treeNewFolder,
          body: copy.treePromptNewFolder,
          defaultValue: '',
          okLabel: copy.treeOkBtn,
          cancelLabel: copy.treeCancelBtn,
          returnFocusEl,
          onSubmit: (name) => runWorkspaceFsOp({ action: 'createFolder', parentDir, name, workspaceRoot }, treeHit.sidebarEl, copy, { suppressErrorToast: true })
        });
      };
      const runPasteAction = async () => {
        closeMenu();
        if (!treeClipboard?.paths?.length) return;
        const op = treeClipboard.mode === 'cut' ? 'move' : 'copy';
        const res = await runWorkspaceFsOp({ action: op, paths: treeClipboard.paths, destDir: parentDir, workspaceRoot }, treeHit.sidebarEl, copy);
        if (res?.ok && op === 'move') treeClipboard = null;
      };

      if (isBlank) {
        if (typeof options.onWorkspaceFs === 'function' && parentDir) {
          addItem('ag-cm-tree-new-file', copy.treeNewFile, openNewFileDialog);
          addItem('ag-cm-tree-new-folder', copy.treeNewFolder, openNewFolderDialog);
          addItem('ag-cm-tree-paste', copy.treePaste, runPasteAction, { disabled: !treeClipboard?.paths?.length });
          addSep();
        }
        if (resolvedPath) {
          addItem('ag-cm-tree-reveal', openFolderLabel, async () => {
            closeMenu();
            await invokeRevealLocalFile(resolvedPath);
          });
        }
        addItem('ag-cm-tree-refresh', copy.treeRefresh, () => {
          closeMenu();
          triggerWorkspaceTreeRefresh(doc, treeHit.sidebarEl);
        });
      } else if (isDirectory) {
        addItem('ag-cm-tree-reveal', openFolderLabel, async () => {
          closeMenu();
          await invokeRevealLocalFile(resolvedPath);
        });
        if (typeof options.onWorkspaceFs === 'function') {
          addSep();
          addItem('ag-cm-tree-new-file', copy.treeNewFile, openNewFileDialog);
          addItem('ag-cm-tree-new-folder', copy.treeNewFolder, openNewFolderDialog);
          addItem('ag-cm-tree-paste', copy.treePaste, runPasteAction, { disabled: !treeClipboard?.paths?.length });
          addSep();
          addItem('ag-cm-tree-rename', copy.treeRename, () => {
            const returnFocusEl = resolveTreeDialogReturnFocus();
            closeMenu();
            showShadowDialog({
              title: copy.treeRename,
              body: copy.treePromptRename,
              defaultValue: entryName,
              okLabel: copy.treeOkBtn,
              cancelLabel: copy.treeCancelBtn,
              returnFocusEl,
              onSubmit: (newName) => runWorkspaceFsOp({ action: 'rename', path: resolvedPath, newName, workspaceRoot }, treeHit.sidebarEl, copy, { suppressErrorToast: true })
            });
          }, { disabled: isProtected });
          addItem('ag-cm-tree-copy', copy.treeCopy, () => {
            closeMenu();
            treeClipboard = { mode: 'copy', paths: [resolvedPath], workspaceRoot };
            emitToast(copy.treeCopiedClip, 'info');
          }, { disabled: isProtected });
          addItem('ag-cm-tree-cut', copy.treeCut, () => {
            closeMenu();
            treeClipboard = { mode: 'cut', paths: [resolvedPath], workspaceRoot };
            emitToast(copy.treeCutClip, 'info');
          }, { disabled: isProtected });
          addItem('ag-cm-tree-trash', copy.treeTrash, () => {
            const returnFocusEl = resolveTreeDialogReturnFocus();
            closeMenu();
            showShadowDialog({
              title: copy.treeConfirmTrashTitle,
              body: `${copy.treeConfirmNonEmptyDir}\n${entryName}`,
              defaultValue: null,
              okLabel: copy.treeConfirmBtn,
              cancelLabel: copy.treeCancelBtn,
              danger: true,
              returnFocusEl,
              onSubmit: () => runWorkspaceFsOp({ action: 'trash', path: resolvedPath, confirmed: true, workspaceRoot }, treeHit.sidebarEl, copy, { suppressErrorToast: true })
            });
          }, { danger: true, disabled: isProtected });
        }
        addSep();
        addItem('ag-cm-tree-copy-abs', copy.treeCopyAbsPath, async () => {
          closeMenu();
          if (await copyText(resolvedPath)) emitToast(`${copy.copiedPath}: ${resolvedPath}`, 'ok');
        });
        if (relativePath) {
          addItem('ag-cm-tree-copy-rel', copy.treeCopyRelPath, async () => {
            closeMenu();
            if (await copyText(relativePath)) emitToast(`${copy.copiedPath}: ${relativePath}`, 'ok');
          });
        }
        addItem('ag-cm-tree-copy-name', copy.treeCopyName, async () => {
          closeMenu();
          if (await copyText(entryName)) emitToast(`${copy.copiedPath}: ${entryName}`, 'ok');
        });
      } else {
        const treeLightboxOn = typeof options.isLightboxEnabled !== 'function' || options.isLightboxEnabled() !== false;
        if (treeLightboxOn && typeof options.onOpenLightbox === 'function'
          && /\.(?:png|jpe?g|webp|gif|svg|bmp|avif|mp4|webm|og[gv]|heic|heif|tiff?|psd|raw|dng|cr[23]|nef|arw|raf|orf|rw2|mkv|avi|mov|m4v|wmv|flv)$/i.test(resolvedPath)) {
          addItem('ag-cm-tree-open-lightbox', copy.openInLightbox, () => {
            closeMenu();
            void options.onOpenLightbox(resolvedPath, treeHit.rowEl);
          });
        }
        if (typeof options.onOpenInAuxTab === 'function'
          && !isNativePassthroughFile(resolvedPath)
          && !isNativePassthroughFile(relativePath)) {
          addItem('ag-cm-tree-open-aux-tab', copy.openInAuxTab, () => {
            closeMenu();
            void options.onOpenInAuxTab(resolvedPath, { workspaceRoot });
          });
        }
        if (typeof options.onOpenLocalFile === 'function' && !policy.uncBlocked) {
          if (policy.isHtml) {
            addItem('ag-cm-tree-open-browser', copy.openInExternalBrowser, async () => {
              closeMenu();
              await invokeOpenLocalFile(resolvedPath, 'browser_html');
            });
          }
          addItem('ag-cm-tree-open-default',
            policy.tier === 'blocked_binary' ? copy.executableBlockedLabel
              : (policy.tier === 'script_as_text' ? copy.openAsPlainText : copy.openDefault),
            async () => { closeMenu(); await invokeOpenLocalFile(resolvedPath, 'default'); },
            { disabled: policy.tier === 'blocked_binary' }
          );
          addItem('ag-cm-tree-open-with', copy.openWith, async () => {
            closeMenu();
            await invokeOpenLocalFile(resolvedPath, 'open_with');
          });
        }
        addItem('ag-cm-tree-reveal', revealLabel, async () => {
          closeMenu();
          await invokeRevealLocalFile(resolvedPath);
        });

        if (typeof options.onWorkspaceFs === 'function') {
          addSep();
          addItem('ag-cm-tree-rename', copy.treeRename, () => {
            const returnFocusEl = resolveTreeDialogReturnFocus();
            closeMenu();
            showShadowDialog({
              title: copy.treeRename,
              body: copy.treePromptRename,
              defaultValue: entryName,
              okLabel: copy.treeOkBtn,
              cancelLabel: copy.treeCancelBtn,
              returnFocusEl,
              onSubmit: (newName) => runWorkspaceFsOp({ action: 'rename', path: resolvedPath, newName, workspaceRoot }, treeHit.sidebarEl, copy, { suppressErrorToast: true })
            });
          }, { disabled: isProtected });
          addItem('ag-cm-tree-copy', copy.treeCopy, () => {
            closeMenu();
            treeClipboard = { mode: 'copy', paths: [resolvedPath], workspaceRoot };
            emitToast(copy.treeCopiedClip, 'info');
          }, { disabled: isProtected });
          addItem('ag-cm-tree-cut', copy.treeCut, () => {
            closeMenu();
            treeClipboard = { mode: 'cut', paths: [resolvedPath], workspaceRoot };
            emitToast(copy.treeCutClip, 'info');
          }, { disabled: isProtected });
          addItem('ag-cm-tree-trash', copy.treeTrash, () => {
            const returnFocusEl = resolveTreeDialogReturnFocus();
            closeMenu();
            showShadowDialog({
              title: copy.treeConfirmTrashTitle,
              body: `${copy.treeConfirmTrashBody}\n${entryName}`,
              defaultValue: null,
              okLabel: copy.treeConfirmBtn,
              cancelLabel: copy.treeCancelBtn,
              danger: true,
              returnFocusEl,
              onSubmit: () => runWorkspaceFsOp({ action: 'trash', path: resolvedPath, confirmed: true, workspaceRoot }, treeHit.sidebarEl, copy, { suppressErrorToast: true })
            });
          }, { danger: true, disabled: isProtected });
        }

        addSep();
        addItem('ag-cm-tree-copy-abs', copy.treeCopyAbsPath, async () => {
          closeMenu();
          if (await copyText(resolvedPath)) emitToast(`${copy.copiedPath}: ${resolvedPath}`, 'ok');
        });
        if (relativePath) {
          addItem('ag-cm-tree-copy-rel', copy.treeCopyRelPath, async () => {
            closeMenu();
            if (await copyText(relativePath)) emitToast(`${copy.copiedPath}: ${relativePath}`, 'ok');
          });
        }
        addItem('ag-cm-tree-copy-name', copy.treeCopyName, async () => {
          closeMenu();
          if (await copyText(entryName)) emitToast(`${copy.copiedPath}: ${entryName}`, 'ok');
        });
      }

      const estHeight = Math.max(100, itemCount * 30 + 36);
      const initPos = computeMenuPlacement(x, y, 240, estHeight, win, 8);
      applyMenuPlacement(menu, initPos);
      sr.appendChild(menu);
      activeMenuEl = menu;
      activeMenuIndex = -1;
      const dims = measureMenuDimensions(menu, 240, estHeight);
      const pos = computeMenuPlacement(x, y, dims.width, dims.height, win, 8);
      if (pos.left !== initPos.left || pos.top !== initPos.top || pos.transformOrigin !== initPos.transformOrigin) {
        applyMenuPlacement(menu, pos);
      }
    }

    function removePanelRescueDock() {
      if (rescueDockRow) {
        try { rescueDockRow.remove(); } catch { }
        rescueDockRow = null;
      }
      if (rescueDockBtn) {
        try { rescueDockBtn.remove(); } catch { }
        rescueDockBtn = null;
      }
      try { doc?.getElementById?.('ag-panel-rescue-dock-btn')?.remove?.(); } catch { }
      if (doc && typeof doc.querySelectorAll === 'function') {
        for (const row of Array.from(doc.querySelectorAll('[data-ag-rescue-row="true"]') || [])) {
          try { row.remove(); } catch { }
        }
      }
    }

    function isExcludedRescueNavReference(el) {
      if (!el || el.id === 'ag-panel-rescue-dock-btn' || el.getAttribute?.('data-ag-rescue-pos')) return true;
      const testId = String(el.getAttribute?.('data-testid') || '').trim();
      if (/(?:^|[-_])new[-_](?:conversation|chat|session)(?:$|[-_])/i.test(testId)) return true;
      const rawText = String(el.textContent || el.getAttribute?.('aria-label') || '').replace(/\s+/g, ' ').trim();
      if (/^(?:\+\s*\S.*|new\s+(?:conversation|chat|session)|\u65b0\u5efa\u4f1a\u8bdd|\u65b0\u5efa\u5bf9\u8bdd|\u65b0\u5c0d\u8a71|\u65b0\u4f1a\u8bdd)$/i.test(rawText)) return true;
      const cls = String(el.className || '');
      if (/\b(?:justify-center|justify-between|justify-around|justify-evenly|text-center)\b/.test(cls)) return true;
      if (win && typeof win.getComputedStyle === 'function') {
        try {
          const now = Date.now();
          const cached = excludedNavRefCache.get(el);
          let jc = '';
          if (cached && cached.cls === cls && (now - cached.ts) < RESCUE_STYLE_CACHE_TTL_MS) {
            jc = cached.jc;
          } else {
            const cs = win.getComputedStyle(el);
            jc = String(cs?.justifyContent || '').trim().toLowerCase();
            excludedNavRefCache.set(el, { cls, ts: now, jc });
          }
          if (jc === 'center' || jc === 'space-between' || jc === 'space-around' || jc === 'space-evenly') return true;
        } catch { }
      }
      return false;
    }

    function findSidebarNavReference(container) {
      if (!container || typeof container.querySelectorAll !== 'function') return null;
      const priority = [
        '[data-testid="plugins-button"]',
        '[data-testid="automations-button"]',
        '#ag-sidebar-insights-btn'
      ];
      const candidates = [];
      for (const sel of priority) {
        const el = container.querySelector?.(sel);
        if (el && !isExcludedRescueNavReference(el)) candidates.push(el);
      }
      for (const el of Array.from(container.querySelectorAll('button, a, [role="button"]') || [])) {
        if (isExcludedRescueNavReference(el)) continue;
        if (!String(el.textContent || '').trim()) continue;
        if (!candidates.includes(el)) candidates.push(el);
      }
      const isSelected = (el) => {
        if (!el) return false;
        if (el.getAttribute?.('aria-current') === 'page' || el.getAttribute?.('aria-selected') === 'true' || el.getAttribute?.('data-active') === 'true') return true;
        return /\b(bg-sidebar-secondary|bg-sidebar-accent|bg-accent|is-active|active|selected)\b/.test(String(el.className || ''));
      };
      return candidates.find((el) => !isSelected(el)) || candidates[0] || null;
    }

    function resolvePanelBarRowPadding(container, navContainer, refBtn) {
      const now = Date.now();
      const padSig = `${readZeroReflowMenuThemeSig()}|${win?.innerWidth || 0}|${container?.className || ''}|${refBtn?.className || ''}`;
      if (
        panelBarRowPadCache.container === container
        && panelBarRowPadCache.navContainer === (navContainer || null)
        && panelBarRowPadCache.refBtn === (refBtn || null)
        && panelBarRowPadCache.sig === padSig
        && (now - panelBarRowPadCache.ts) < RESCUE_STYLE_CACHE_TTL_MS
        && panelBarRowPadCache.value
      ) {
        return panelBarRowPadCache.value;
      }

      let padL = 8;
      let padR = 8;
      let result = '2px 8px 2px 8px';
      try {
        const cCs = (win && typeof win.getComputedStyle === 'function') ? win.getComputedStyle(container) : null;
        const cPadL = Number.parseFloat(cCs?.paddingLeft || '0') || 0;
        const cPadR = Number.parseFloat(cCs?.paddingRight || '0') || 0;
        if (refBtn && typeof refBtn.getBoundingClientRect === 'function' && typeof container.getBoundingClientRect === 'function') {
          const rRect = refBtn.getBoundingClientRect();
          const cRect = container.getBoundingClientRect();
          if (rRect && cRect && rRect.width >= 60 && cRect.width >= 60) {
            const rawL = Math.round(rRect.left - (cRect.left + cPadL));
            const rawR = Math.round((cRect.right - cPadR) - rRect.right);
            padL = (rawL >= 0 && rawL <= 24) ? rawL : (cPadL >= 6 ? 0 : 8);
            padR = (rawR >= 0 && rawR <= 24) ? rawR : padL;
            result = `2px ${padR}px 2px ${padL}px`;
            panelBarRowPadCache = { container, navContainer: navContainer || null, refBtn: refBtn || null, sig: padSig, ts: now, value: result };
            return result;
          }
        }
        if (navContainer && win && typeof win.getComputedStyle === 'function') {
          const nCs = win.getComputedStyle(navContainer);
          const nPadL = Number.parseFloat(nCs?.paddingLeft || '0') || 0;
          const nPadR = Number.parseFloat(nCs?.paddingRight || '0') || 0;
          padL = Math.max(0, Math.min(24, Math.round(nPadL - cPadL)));
          padR = Math.max(0, Math.min(24, Math.round(nPadR - cPadR)));
          result = `2px ${padR}px 2px ${padL}px`;
          panelBarRowPadCache = { container, navContainer: navContainer || null, refBtn: refBtn || null, sig: padSig, ts: now, value: result };
          return result;
        }
        padL = cPadL >= 6 ? 0 : 8;
        padR = cPadR >= 6 ? 0 : 8;
        result = `2px ${padR}px 2px ${padL}px`;
      } catch { }
      panelBarRowPadCache = { container, navContainer: navContainer || null, refBtn: refBtn || null, sig: padSig, ts: now, value: result };
      return result;
    }

    function applyRescueSidebarNavParity(btn, refBtn) {
      if (!btn || !btn.style) return;
      const baseCls = sanitizeRescueNavBtnClass(refBtn);
      const nextCls = baseCls ? `${baseCls} ag-panel-rescue-dock-btn` : 'ag-panel-rescue-dock-btn';
      if (btn.className !== nextCls) btn.className = nextCls;
      if (!refBtn || !win || typeof win.getComputedStyle !== 'function') return;
      try {
        const activeTheme = btn.getAttribute?.('data-theme') || getThemeNow();
        const activeLight = activeTheme === 'light';
        const now = Date.now();
        const styleSig = `${readZeroReflowMenuThemeSig()}|${refBtn.className || ''}|${refBtn.style?.color || ''}`;
        let snap = null;
        if (
          rescueNavStyleCache.refBtn === refBtn
          && rescueNavStyleCache.theme === activeTheme
          && rescueNavStyleCache.sig === styleSig
          && (now - rescueNavStyleCache.ts) < RESCUE_STYLE_CACHE_TTL_MS
          && rescueNavStyleCache.snap
        ) {
          snap = rescueNavStyleCache.snap;
        } else {
          const cs = win.getComputedStyle(refBtn);
          if (!cs) return;
          const refLabel = refBtn.querySelector?.('span.truncate, span:last-of-type') || null;
          const refLabelCs = refLabel ? win.getComputedStyle(refLabel) : null;
          const refSvg = refBtn.querySelector?.('svg') || null;
          const refSvgCs = refSvg ? win.getComputedStyle(refSvg) : null;
          const pick = (k) => (refLabelCs && refLabelCs[k]) || cs[k] || '';
          const clampPad = (rawVal, maxPx, fallbackPx) => {
            const n = Number.parseFloat(rawVal || '');
            if (Number.isFinite(n) && n >= 0 && n <= maxPx) return `${Math.round(n * 10) / 10}px`;
            return fallbackPx;
          };
          const rawWeight = Number.parseInt(pick('fontWeight') || '400', 10);
          const safeWeight = Number.isFinite(rawWeight) ? Math.min(500, Math.max(400, rawWeight)) : 400;
          const parsedGap = Number.parseFloat(cs.columnGap || cs.gap || '');
          const refH = Number.parseFloat(cs.height || '0');
          const minHeightVal = (Number.isFinite(refH) && refH >= 24 && refH <= 44)
            ? `${Math.round(refH)}px`
            : ((cs.minHeight && cs.minHeight !== '0px' && cs.minHeight !== 'auto') ? cs.minHeight : '');
          const sampledColor = pick('color');
          const validColor = (sampledColor && sampledColor !== 'rgba(0, 0, 0, 0)' && sampledColor !== 'transparent' && isSampledInkMatchingTheme(sampledColor, activeLight))
            ? sampledColor
            : '';
          const parsedSz = Number.parseFloat(refSvgCs?.width || refSvg?.getAttribute?.('width') || '16');
          const sz = Math.max(14, Math.min(18, Math.round(Number.isFinite(parsedSz) && parsedSz > 0 ? parsedSz : 16)));
          snap = {
            fontFamily: pick('fontFamily'),
            fontSize: pick('fontSize'),
            safeWeight: String(safeWeight),
            lineHeight: pick('lineHeight'),
            letterSpacing: pick('letterSpacing'),
            padT: clampPad(cs.paddingTop, 14, '6px'),
            padR: clampPad(cs.paddingRight, 24, '8px'),
            padB: clampPad(cs.paddingBottom, 14, '6px'),
            padL: clampPad(cs.paddingLeft, 24, '8px'),
            borderRadius: cs.borderRadius,
            gap: (Number.isFinite(parsedGap) && parsedGap >= 6 && parsedGap <= 12) ? `${Math.round(parsedGap * 10) / 10}px` : '',
            minHeight: minHeightVal,
            inactiveColor: validColor,
            iconSz: String(sz)
          };
          rescueNavStyleCache = { refBtn, theme: activeTheme, sig: styleSig, ts: now, snap };
        }

        const setOpt = (prop, val) => {
          if (val && val !== 'auto' && val !== 'normal') {
            try { btn.style.setProperty?.(prop, String(val)); } catch { }
          }
        };
        setOpt('font-family', snap.fontFamily);
        setOpt('font-size', snap.fontSize);
        btn.style.setProperty?.('font-weight', snap.safeWeight);
        setOpt('line-height', snap.lineHeight);
        setOpt('letter-spacing', snap.letterSpacing);
        setOpt('padding-top', snap.padT);
        setOpt('padding-right', snap.padR);
        setOpt('padding-bottom', snap.padB);
        setOpt('padding-left', snap.padL);
        setOpt('border-radius', snap.borderRadius);
        if (snap.gap) btn.style.setProperty?.('--ag-rescue-gap', snap.gap);
        else btn.style.removeProperty?.('--ag-rescue-gap');
        if (snap.minHeight) btn.style.setProperty?.('min-height', snap.minHeight);
        if (snap.inactiveColor) btn.style.setProperty?.('--ag-rescue-inactive-color', snap.inactiveColor);
        else btn.style.removeProperty?.('--ag-rescue-inactive-color');
        const svgEl = btn.querySelector?.('.ag-rescue-icon');
        if (svgEl) {
          svgEl.setAttribute('width', snap.iconSz);
          svgEl.setAttribute('height', snap.iconSz);
        }
      } catch { }
    }

    function syncPanelRescueDock() {
      if (!started || !doc || panelRescueButtonPosition === 'off') {
        removePanelRescueDock();
        return;
      }
      const pos = panelRescueButtonPosition;
      const navContainer = doc.querySelector?.('[data-testid="sidebar-navigation-items"]') || null;
      const sbList = pos === 'sidebar-panel-bar'
        ? doc.querySelector?.('[data-testid="conversation-list-sidebar"]')
        : null;
      let container = null;
      if (pos === 'sidebar-nav') {
        container = navContainer;
      } else if (pos === 'sidebar-panel-bar') {
        container = sbList?.parentElement || sbList || null;
      }
      if (!container) {
        removePanelRescueDock();
        return;
      }
      ensurePanelRescueDockHostStyle(doc);
      const copy = getMenuCopy(getLangNow());
      const theme = getThemeNow();
      let refBtn = null;
      if (pos === 'sidebar-nav') {
        refBtn = findSidebarNavReference(container);
      } else if (pos === 'sidebar-panel-bar') {
        refBtn = navContainer ? findSidebarNavReference(navContainer) : null;
        if (!refBtn) {
          const directRef = doc.querySelector?.('[data-testid="plugins-button"], [data-testid="automations-button"], #ag-sidebar-insights-btn');
          if (directRef && !isExcludedRescueNavReference(directRef)) refBtn = directRef;
        }
      }
      const barRowPad = pos === 'sidebar-panel-bar'
        ? resolvePanelBarRowPadding(container, navContainer, refBtn)
        : '';
      const useNavRowWrapper = Boolean(
        pos === 'sidebar-nav'
        && refBtn
        && refBtn.parentElement
        && refBtn.parentElement !== container
        && refBtn.parentElement.parentElement === container
      );
      const usePanelBarRowWrapper = pos === 'sidebar-panel-bar';
      const useRowWrapper = useNavRowWrapper || usePanelBarRowWrapper;

      if (!rescueDockBtn || rescueDockBtn.isConnected === false) {
        removePanelRescueDock();
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.id = 'ag-panel-rescue-dock-btn';
        btn.className = 'ag-panel-rescue-dock-btn';
        btn.setAttribute('data-ag-ws-owned', 'true');
        btn.setAttribute('data-ag-plugin-i18n', 'true');
        btn.setAttribute('data-ag-rescue-pos', pos);
        btn.setAttribute('data-theme', theme);
        btn.innerHTML = '<span class="ag-rescue-icon-wrap" aria-hidden="true"><svg class="ag-rescue-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg></span><span class="ag-rescue-lbl"></span>';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (rescueDockInFlight) return;
          const c = getMenuCopy(getLangNow());
          showShadowDialog({
            title: c.rescueConfirmTitle,
            body: c.rescueConfirmBody,
            defaultValue: null,
            okLabel: c.rescueConfirmApply,
            cancelLabel: c.treeCancelBtn,
            danger: true,
            returnFocusEl: btn,
            onSubmit: async () => {
              if (rescueDockInFlight) return;
              rescueDockInFlight = true;
              try {
                const res = typeof options.onRescueSidePanels === 'function'
                  ? await options.onRescueSidePanels()
                  : await resetHostSidePanels(win, null);
                const k = res?.kind || '';
                emitToast(k === 'done' ? c.rescueDoneToast : (k === 'restart' ? c.rescueRestartToast : c.rescueFailToast), k === 'done' ? 'ok' : (k === 'restart' ? 'info' : 'err'));
              } finally {
                rescueDockInFlight = false;
              }
            }
          });
        });
        rescueDockBtn = btn;
      }

      let mountNode = rescueDockBtn;
      if (useRowWrapper) {
        if (!rescueDockRow) {
          rescueDockRow = doc.createElement('div');
          rescueDockRow.setAttribute('data-ag-rescue-row', 'true');
          rescueDockRow.setAttribute('data-ag-ws-owned', 'true');
        }
        if (usePanelBarRowWrapper) {
          if (rescueDockRow.className) rescueDockRow.className = '';
          rescueDockRow.setAttribute('data-ag-rescue-row-pos', 'sidebar-panel-bar');
          try { rescueDockRow.style?.setProperty?.('--ag-rescue-bar-row-pad', barRowPad); } catch { }
        } else {
          rescueDockRow.removeAttribute?.('data-ag-rescue-row-pos');
          try { rescueDockRow.style?.removeProperty?.('--ag-rescue-bar-row-pad'); } catch { }
          const refRowCls = String(refBtn?.parentElement?.className || '').trim();
          if (rescueDockRow.className !== refRowCls) rescueDockRow.className = refRowCls;
        }
        if (rescueDockBtn.parentElement !== rescueDockRow) {
          rescueDockRow.appendChild(rescueDockBtn);
        }
        mountNode = rescueDockRow;
      } else {
        if (rescueDockRow) {
          try { rescueDockRow.remove(); } catch { }
          rescueDockRow = null;
        }
        mountNode = rescueDockBtn;
      }

      if (pos === 'sidebar-panel-bar') {
        const anchorBefore = (sbList && sbList.parentElement === container)
          ? (container.querySelector?.('[data-ag-sb-filter="bar"]') || sbList)
          : container.firstChild;
        if (mountNode.parentElement !== container || (anchorBefore && anchorBefore !== mountNode && mountNode.nextSibling !== anchorBefore)) {
          if (anchorBefore && anchorBefore !== mountNode) container.insertBefore(mountNode, anchorBefore);
          else container.appendChild(mountNode);
        }
      } else if (mountNode.parentElement !== container) {
        container.appendChild(mountNode);
      }

      const nextRescueSig = `${pos}|${theme}|${barRowPad}|${copy.rescueDockBtn}|${copy.rescueDockTitle}|${refBtn?.className || ''}|${rescueStyleCacheRev}`;
      if (rescueDockBtn.getAttribute('data-ag-rescue-pos') !== pos) {
        rescueDockBtn.setAttribute('data-ag-rescue-pos', pos);
      }
      if (rescueDockBtn.getAttribute('data-theme') !== theme) {
        rescueDockBtn.setAttribute('data-theme', theme);
      }
      if (lastAppliedRescueSig !== nextRescueSig) {
        rescueDockBtn.style.cssText = 'position:static;';
        applyRescueSidebarNavParity(rescueDockBtn, refBtn);
        rescueDockBtn.title = copy.rescueDockTitle;
        rescueDockBtn.setAttribute('aria-label', copy.rescueDockTitle);
        const lbl = rescueDockBtn.querySelector?.('.ag-rescue-lbl');
        if (lbl && lbl.textContent !== copy.rescueDockBtn) lbl.textContent = copy.rescueDockBtn;
        lastAppliedRescueSig = nextRescueSig;
      }
    }

    function buildNativeCompatMenuItems(sessionId) {
      const lang = getLangNow();
      const copy = getMenuCopy(lang);
      const statusOrder = (typeof AGStatusPill !== 'undefined' && Array.isArray(AGStatusPill.STATUS_ORDER))
        ? AGStatusPill.STATUS_ORDER
        : ['draft', 'todo', 'in_progress', 'in_review', 'completed', 'shipped', 'canceled', 'paused', 'blocked'];
      const currentStatus = typeof options.getSessionStatus === 'function' ? options.getSessionStatus(sessionId) : null;
      const statusSubmenu = statusOrder.map((stKey) => ({
        id: `__ag_cm_status__:${stKey}`,
        label: (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.getStatusLabel === 'function')
          ? AGStatusPill.getStatusLabel(stKey, lang)
          : stKey,
        type: 'radio',
        checked: currentStatus === stKey
      }));
      statusSubmenu.push({ type: 'separator' });
      statusSubmenu.push({ id: '__ag_cm_status_clear__', label: copy.clearStatus, type: 'normal' });
      return [
        { type: 'separator' },
        {
          id: '__ag_cm_status_menu__',
          label: copy.setStatus,
          type: 'submenu',
          submenu: statusSubmenu
        },
        { id: '__ag_cm_export__', label: copy.exportSession, type: 'normal' }
      ];
    }

    function handleNativeCompatMenuAction(payload) {
      if (!payload || typeof payload !== 'object') return;
      const actionId = String(payload.actionId || '');
      const sessionId = String(payload.sessionId || '');
      const sessionTitle = String(payload.sessionTitle || '');
      if (actionId === '__ag_cm_export__') {
        if (typeof options.onExportSession === 'function') {
          options.onExportSession({ sessionId, sessionTitle });
        }
      } else if (actionId === '__ag_cm_status_clear__') {
        if (typeof options.onClearSessionStatus === 'function') {
          options.onClearSessionStatus(sessionId);
        }
      } else if (actionId.startsWith('__ag_cm_status__:')) {
        const stKey = actionId.slice('__ag_cm_status__:'.length);
        if (stKey && typeof options.onSetSessionStatus === 'function') {
          options.onSetSessionStatus(sessionId, stKey);
        }
      }
    }

    function stageCompatNativeMenu(rowHit, x, y) {
      const stageFn = typeof options.onStageNativeContextMenu === 'function'
        ? options.onStageNativeContextMenu
        : win?.contextMeterAPI?.stageNativeContextMenu;
      if (typeof stageFn !== 'function') return;
      try {
        stageFn({
          sessionId: rowHit.sessionId,
          sessionTitle: rowHit.sessionTitle,
          x: x || 0,
          y: y || 0,
          items: buildNativeCompatMenuItems(rowHit.sessionId)
        });
      } catch { }
    }

    function buildStatusSubmenu({ sessionId, lang, theme, copy, anchorRect, onAfterAction }) {
      const statusOrder = (typeof AGStatusPill !== 'undefined' && Array.isArray(AGStatusPill.STATUS_ORDER))
        ? AGStatusPill.STATUS_ORDER
        : ['draft', 'todo', 'in_progress', 'in_review', 'completed', 'shipped', 'canceled', 'paused', 'blocked'];
      const currentStatus = typeof options.getSessionStatus === 'function' ? options.getSessionStatus(sessionId) : null;

      const submenu = doc.createElement('div');
      submenu.className = 'ag-cm-submenu';
      submenu.setAttribute('role', 'menu');
      submenu.setAttribute('data-theme', theme);
      submenu.setAttribute('data-testid', 'ag-sidebar-status-submenu');

      for (const stKey of statusOrder) {
        const stBtn = doc.createElement('button');
        stBtn.type = 'button';
        stBtn.className = 'ag-cm-item ag-status-pill-scope';
        stBtn.setAttribute('role', 'menuitemradio');
        stBtn.setAttribute('data-status', stKey);
        stBtn.setAttribute('data-theme', theme);
        stBtn.setAttribute('data-animated', 'true');
        stBtn.setAttribute('data-status-option', stKey);
        stBtn.setAttribute('aria-selected', currentStatus === stKey ? 'true' : 'false');

        const ico = doc.createElement('span');
        ico.className = 'ag-cm-item-icon';
        ico.innerHTML = (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.buildFaceSvgInner === 'function')
          ? AGStatusPill.buildFaceSvgInner(14)
          : '';

        const lbl = doc.createElement('span');
        lbl.className = 'ag-cm-item-label';
        lbl.textContent = (typeof AGStatusPill !== 'undefined' && typeof AGStatusPill.getStatusLabel === 'function')
          ? AGStatusPill.getStatusLabel(stKey, lang)
          : stKey;

        const chk = doc.createElement('span');
        chk.className = 'ag-cm-check';
        chk.innerHTML = '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 5"/></svg>';

        stBtn.appendChild(ico);
        stBtn.appendChild(lbl);
        stBtn.appendChild(chk);
        stBtn.addEventListener('mouseenter', () => syncMenuHoverIndex(submenu, stBtn, true));
        stBtn.addEventListener('click', () => {
          closeMenu();
          if (typeof onAfterAction === 'function') onAfterAction();
          if (typeof options.onSetSessionStatus === 'function') {
            options.onSetSessionStatus(sessionId, stKey);
          }
        });
        submenu.appendChild(stBtn);
      }

      const subSep = doc.createElement('div');
      subSep.className = 'ag-cm-sep';
      submenu.appendChild(subSep);

      const clearBtn = doc.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'ag-cm-item is-danger';
      clearBtn.setAttribute('role', 'menuitem');
      clearBtn.setAttribute('data-testid', 'ag-cm-clear-status');
      const clearIco = doc.createElement('span');
      clearIco.className = 'ag-cm-item-icon';
      clearIco.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
      const clearLbl = doc.createElement('span');
      clearLbl.className = 'ag-cm-item-label';
      clearLbl.textContent = copy.clearStatus;
      clearBtn.appendChild(clearIco);
      clearBtn.appendChild(clearLbl);
      clearBtn.addEventListener('mouseenter', () => syncMenuHoverIndex(submenu, clearBtn, true));
      clearBtn.addEventListener('click', () => {
        closeMenu();
        if (typeof onAfterAction === 'function') onAfterAction();
        if (typeof options.onClearSessionStatus === 'function') {
          options.onClearSessionStatus(sessionId);
        }
      });
      submenu.appendChild(clearBtn);

      const subPos = computeSubmenuPlacement(anchorRect, 196, 340, win, 8);
      applyMenuPlacement(submenu, subPos);
      return submenu;
    }

    function showSidebarSessionMenu({ x, y, row, sessionId, sessionTitle }) {
      const lang = getLangNow();
      const copy = getMenuCopy(lang);
      const theme = getThemeNow();
      const sr = createHostShadow('sidebar');
      const menu = doc.createElement('div');
      menu.className = 'ag-cm-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('data-theme', theme);
      menu.setAttribute('data-testid', 'ag-sidebar-session-context-menu');

      let submenu = null;
      let submenuCloseTimer = null;
      const cancelSubmenuClose = () => {
        if (submenuCloseTimer) {
          clearTimeout(submenuCloseTimer);
          submenuCloseTimer = null;
        }
      };
      const closeSubmenu = () => {
        cancelSubmenuClose();
        if (submenu) {
          try { submenu.remove(); } catch { }
          submenu = null;
        }
        activeSubmenuEl = null;
        activeSubmenuIndex = -1;
      };
      const scheduleSubmenuClose = () => {
        cancelSubmenuClose();
        submenuCloseTimer = setTimeout(() => {
          submenuCloseTimer = null;
          closeSubmenu();
        }, 140);
      };
      let menuPos = { left: 0, top: 0 };
      const resolveSubmenuAnchorRect = () => {
        const mRect = menu.getBoundingClientRect
          ? menu.getBoundingClientRect()
          : { right: menuPos.left + 200, left: menuPos.left, top: menuPos.top, bottom: menuPos.top + 36 };
        const tRect = statusTrigger && typeof statusTrigger.getBoundingClientRect === 'function'
          ? statusTrigger.getBoundingClientRect()
          : null;
        const hasValidTriggerRect = Boolean(
          tRect
          && Number.isFinite(Number(tRect.top))
          && (
            (Number.isFinite(Number(tRect.bottom)) && Number(tRect.bottom) > Number(tRect.top))
            || Number(tRect.height) > 0
          )
        );
        const anchorLeft = Number.isFinite(Number(mRect?.left)) ? Number(mRect.left) : menuPos.left;
        const anchorRight = Number.isFinite(Number(mRect?.right)) ? Number(mRect.right) : (menuPos.left + 200);
        const anchorTop = hasValidTriggerRect
          ? Number(tRect.top)
          : (Number.isFinite(Number(mRect?.top)) ? Number(mRect.top) : menuPos.top);
        const anchorBottom = hasValidTriggerRect
          ? (Number(tRect.bottom) > Number(tRect.top) ? Number(tRect.bottom) : Number(tRect.top) + Number(tRect.height || 36))
          : (Number.isFinite(Number(mRect?.bottom)) ? Number(mRect.bottom) : (anchorTop + 36));
        return {
          left: anchorLeft,
          right: anchorRight,
          top: anchorTop,
          bottom: anchorBottom
        };
      };
      const openSubmenu = (openOpts = {}) => {
        cancelSubmenuClose();
        if (!submenu) {
          const anchorRect = resolveSubmenuAnchorRect();
          submenu = buildStatusSubmenu({ sessionId, lang, theme, copy, anchorRect });
          submenu.addEventListener('mouseenter', cancelSubmenuClose);
          submenu.addEventListener('mouseleave', scheduleSubmenuClose);
          sr.appendChild(submenu);
          const subDims = measureMenuDimensions(submenu, 196, 340);
          applyMenuPlacement(submenu, computeSubmenuPlacement(anchorRect, subDims.width, subDims.height, win, 8));
        }
        activeSubmenuEl = submenu;
        if (openOpts && openOpts.focusFirst) {
          const subItems = getMenuItems(submenu);
          const selectedIdx = subItems.findIndex((it) => it.getAttribute?.('aria-selected') === 'true');
          setFocusedMenuItem(submenu, selectedIdx >= 0 ? selectedIdx : 0, true);
        }
      };

      const statusTrigger = doc.createElement('button');
      statusTrigger.type = 'button';
      statusTrigger.className = 'ag-cm-item';
      statusTrigger.setAttribute('role', 'menuitem');
      statusTrigger.setAttribute('aria-haspopup', 'menu');
      statusTrigger.setAttribute('data-testid', 'ag-cm-set-status-trigger');
      statusTrigger.innerHTML = `<span class="ag-cm-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M9 14c.8 1 2 1.5 3 1.5s2.2-.5 3-1.5" stroke-linecap="round"/><circle cx="9.2" cy="10" r="1" fill="currentColor"/><circle cx="14.8" cy="10" r="1" fill="currentColor"/></svg></span><span class="ag-cm-item-label"></span><span class="ag-cm-item-arrow">›</span>`;
      statusTrigger.querySelector('.ag-cm-item-label').textContent = copy.setStatus;
      statusTrigger.addEventListener('mouseenter', () => {
        syncMenuHoverIndex(menu, statusTrigger, false);
        openSubmenu();
      });
      statusTrigger.addEventListener('mouseleave', scheduleSubmenuClose);
      statusTrigger.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        openSubmenu({ focusFirst: false });
      });

      const exportBtn = doc.createElement('button');
      exportBtn.type = 'button';
      exportBtn.className = 'ag-cm-item';
      exportBtn.setAttribute('role', 'menuitem');
      exportBtn.setAttribute('data-testid', 'ag-cm-export-session');
      exportBtn.innerHTML = `<span class="ag-cm-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg></span><span class="ag-cm-item-label"></span>`;
      exportBtn.querySelector('.ag-cm-item-label').textContent = copy.exportSession;
      exportBtn.addEventListener('mouseenter', () => {
        syncMenuHoverIndex(menu, exportBtn, false);
        closeSubmenu();
      });
      exportBtn.addEventListener('click', () => {
        closeMenu();
        if (typeof options.onExportSession === 'function') {
          options.onExportSession({ sessionId, sessionTitle });
        }
      });

      menu.appendChild(statusTrigger);
      menu.appendChild(exportBtn);

      let kebabBtn = row?.querySelector?.('button[data-testid="conversation-kebab"]') || null;
      if (!kebabBtn && sessionId && doc && typeof doc.querySelectorAll === 'function') {
        const sidLower = String(sessionId).trim().toLowerCase();
        const nativeRows = Array.from(doc.querySelectorAll('[data-testid="conversation-row-sidebar"]') || []);
        const matchedNative = nativeRows.find((r) => String(r.getAttribute?.('data-cascade-id') || '').trim().toLowerCase() === sidLower);
        if (matchedNative) {
          kebabBtn = matchedNative.querySelector?.('button[data-testid="conversation-kebab"]') || null;
        }
      }
      if (kebabBtn) {
        const sep = doc.createElement('div');
        sep.className = 'ag-cm-sep';
        menu.appendChild(sep);

        const moreBtn = doc.createElement('button');
        moreBtn.type = 'button';
        moreBtn.className = 'ag-cm-item';
        moreBtn.setAttribute('role', 'menuitem');
        moreBtn.setAttribute('data-testid', 'ag-cm-native-more');
        moreBtn.innerHTML = `<span class="ag-cm-item-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg></span><span class="ag-cm-item-label"></span>`;
        moreBtn.querySelector('.ag-cm-item-label').textContent = copy.nativeMoreOptions;
        moreBtn.addEventListener('mouseenter', () => {
          syncMenuHoverIndex(menu, moreBtn, false);
          closeSubmenu();
        });
        moreBtn.addEventListener('click', () => {
          closeMenu();
          try { kebabBtn.click(); } catch { }
        });
        menu.appendChild(moreBtn);
      }

      const initPos = computeMenuPlacement(x, y, 210, 128, win, 8);
      menuPos = initPos;
      applyMenuPlacement(menu, initPos);
      sr.appendChild(menu);
      activeMenuEl = menu;
      activeMenuIndex = -1;
      activeSubmenuOpenFn = openSubmenu;
      activeSubmenuCloseFn = closeSubmenu;
      activeSubmenuTriggerEl = statusTrigger;
      const dims = measureMenuDimensions(menu, 210, 128);
      const pos = computeMenuPlacement(x, y, dims.width, dims.height, win, 8);
      menuPos = pos;
      if (pos.left !== initPos.left || pos.top !== initPos.top || pos.transformOrigin !== initPos.transformOrigin) {
        applyMenuPlacement(menu, pos);
      }
    }

    function createStandardMenuItemButton({ testId, label, iconSvg = '', hasSubmenu = false, danger = false, disabled = false }) {
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'ag-cm-item' + (danger ? ' is-danger' : '');
      btn.setAttribute('role', 'menuitem');
      if (testId) btn.setAttribute('data-testid', testId);
      if (hasSubmenu) btn.setAttribute('aria-haspopup', 'menu');
      if (disabled) {
        btn.disabled = true;
        btn.setAttribute('aria-disabled', 'true');
      }
      if (iconSvg) {
        const ico = doc.createElement('span');
        ico.className = 'ag-cm-item-icon';
        ico.innerHTML = iconSvg;
        btn.appendChild(ico);
      }
      const lbl = doc.createElement('span');
      lbl.className = 'ag-cm-item-label';
      lbl.textContent = String(label || '');
      btn.appendChild(lbl);
      if (hasSubmenu) {
        const arr = doc.createElement('span');
        arr.className = 'ag-cm-item-arrow';
        arr.textContent = '\u203a';
        btn.appendChild(arr);
      }
      return btn;
    }

    function resolveRecentIconForItem(itemId) {
      if (itemId === 'ag_recent_rename') return RECENT_MENU_ITEM_ICONS.rename;
      if (itemId === 'ag_recent_pin_conv') return RECENT_MENU_ITEM_ICONS.pin;
      if (itemId === 'ag_recent_pin_project') return RECENT_MENU_ITEM_ICONS.pinProject;
      if (itemId === 'ag_recent_toggle_unread') return RECENT_MENU_ITEM_ICONS.unread;
      if (itemId === 'ag_recent_copy_menu') return RECENT_MENU_ITEM_ICONS.copy;
      if (itemId === 'ag_recent_fork') return RECENT_MENU_ITEM_ICONS.fork;
      if (itemId === 'ag_recent_split_menu') return RECENT_MENU_ITEM_ICONS.split;
      if (itemId === 'ag_recent_archive') return RECENT_MENU_ITEM_ICONS.archive;
      if (itemId === 'ag_recent_delete') return RECENT_MENU_ITEM_ICONS.trash;
      return '';
    }

    function computeAnchorMenuPlacement(anchorRect, width, height) {
      const vw = Math.max(120, Number(win?.innerWidth) || 1280);
      const vh = Math.max(120, Number(win?.innerHeight) || 800);
      const margin = 8;
      const gap = 4;
      const safeW = Math.max(1, Math.min(Math.round(Number(width) || 216), vw - margin * 2));
      const safeH = Math.max(1, Math.min(Math.round(Number(height) || 320), vh - margin * 2));
      const aLeft = Number(anchorRect?.left) || 0;
      const aRight = Number(anchorRect?.right) || (aLeft + 24);
      const aTop = Number(anchorRect?.top) || 0;
      const aBottom = Number(anchorRect?.bottom) || (aTop + 24);

      const overflowRight = aLeft + safeW + margin > vw;
      const flippedX = overflowRight && (aRight - safeW >= margin || aLeft > vw - aRight);
      const rawLeft = flippedX ? (aRight - safeW) : aLeft;
      const left = Math.max(margin, Math.min(Math.round(rawLeft), Math.max(margin, vw - safeW - margin)));

      const belowTop = aBottom + gap;
      const aboveTop = aTop - safeH - gap;
      const overflowBottom = belowTop + safeH + margin > vh;
      const flippedY = overflowBottom && (aboveTop >= margin || aTop > vh - aBottom);
      const rawTop = flippedY ? aboveTop : belowTop;
      const top = Math.max(margin, Math.min(Math.round(rawTop), Math.max(margin, vh - safeH - margin)));

      return {
        left,
        top,
        flippedX,
        flippedY,
        transformOrigin: `${flippedX ? 'right' : 'left'} ${flippedY ? 'bottom' : 'top'}`
      };
    }

    function showRecentSessionFullMenu({
      x = 0,
      y = 0,
      anchorEl = null,
      row = null,
      sessionId = '',
      sessionTitle = '',
      includePluginItems = true,
      focusFirst = false
    }) {
      const recentMod = resolveSidebarRecentApi(win);
      if (!recentMod || typeof recentMod.buildRecentNativeMenuSpec !== 'function') {
        showSidebarSessionMenu({ x, y, row, sessionId, sessionTitle });
        return true;
      }

      const activeLocale = getLangNow();
      const copy = getMenuCopy(activeLocale);
      const theme = getThemeNow();
      const spec = recentMod.buildRecentNativeMenuSpec(sessionId, row, doc, win, activeLocale, options);
      const resolvedTitle = spec.meta?.title || sessionTitle;

      const sr = createHostShadow('sidebar-recent');
      if (anchorEl) {
        activeMenuAnchorEl = anchorEl;
        try { anchorEl.setAttribute?.('aria-expanded', 'true'); } catch { }
      }
      if (row) {
        activeMenuRowEl = row;
        try { row.setAttribute?.('data-menu-open', 'true'); } catch { }
      }

      const menu = doc.createElement('div');
      menu.className = 'ag-cm-menu';
      menu.setAttribute('role', 'menu');
      menu.setAttribute('data-theme', theme);
      menu.setAttribute('data-testid', 'ag-recent-session-context-menu');

      let currentSubmenu = null;
      let currentSubmenuOwner = null;
      let submenuCloseTimer = null;
      let menuPos = { left: 0, top: 0 };

      const cancelSubmenuClose = () => {
        if (submenuCloseTimer) {
          clearTimeout(submenuCloseTimer);
          submenuCloseTimer = null;
        }
      };

      const closeCurrentSubmenu = () => {
        cancelSubmenuClose();
        if (currentSubmenu) {
          try { currentSubmenu.remove(); } catch { }
          currentSubmenu = null;
        }
        currentSubmenuOwner = null;
        activeSubmenuEl = null;
        activeSubmenuIndex = -1;
      };

      const scheduleSubmenuClose = () => {
        cancelSubmenuClose();
        submenuCloseTimer = setTimeout(() => {
          submenuCloseTimer = null;
          closeCurrentSubmenu();
        }, 140);
      };

      const resolveTriggerAnchorRect = (triggerEl) => {
        const mRect = menu.getBoundingClientRect
          ? menu.getBoundingClientRect()
          : { right: menuPos.left + 216, left: menuPos.left, top: menuPos.top, bottom: menuPos.top + 36 };
        const tRect = triggerEl && typeof triggerEl.getBoundingClientRect === 'function'
          ? triggerEl.getBoundingClientRect()
          : null;
        const validTrigger = Boolean(
          tRect
          && Number.isFinite(Number(tRect.top))
          && ((Number.isFinite(Number(tRect.bottom)) && Number(tRect.bottom) > Number(tRect.top)) || Number(tRect.height) > 0)
        );
        const anchorLeft = Number.isFinite(Number(mRect?.left)) ? Number(mRect.left) : menuPos.left;
        const anchorRight = Number.isFinite(Number(mRect?.right)) ? Number(mRect.right) : (menuPos.left + 216);
        const anchorTop = validTrigger ? Number(tRect.top) : (Number.isFinite(Number(mRect?.top)) ? Number(mRect.top) : menuPos.top);
        const anchorBottom = validTrigger
          ? (Number(tRect.bottom) > Number(tRect.top) ? Number(tRect.bottom) : Number(tRect.top) + Number(tRect.height || 32))
          : (Number.isFinite(Number(mRect?.bottom)) ? Number(mRect.bottom) : (anchorTop + 32));
        return { left: anchorLeft, right: anchorRight, top: anchorTop, bottom: anchorBottom };
      };

      const bindSubmenuTrigger = (triggerBtn, buildSubmenuDomFn, estHeight = 160) => {
        const openForTrigger = (openOpts = {}) => {
          cancelSubmenuClose();
          if (currentSubmenu && currentSubmenuOwner !== triggerBtn) {
            closeCurrentSubmenu();
          }
          if (!currentSubmenu) {
            const anchorRect = resolveTriggerAnchorRect(triggerBtn);
            const subEl = buildSubmenuDomFn(anchorRect);
            subEl.addEventListener('mouseenter', cancelSubmenuClose);
            subEl.addEventListener('mouseleave', scheduleSubmenuClose);
            sr.appendChild(subEl);
            const subDims = measureMenuDimensions(subEl, 196, estHeight);
            applyMenuPlacement(subEl, computeSubmenuPlacement(anchorRect, subDims.width, subDims.height, win, 8));
            currentSubmenu = subEl;
            currentSubmenuOwner = triggerBtn;
          }
          activeSubmenuEl = currentSubmenu;
          activeSubmenuTriggerEl = triggerBtn;
          activeSubmenuOpenFn = openForTrigger;
          activeSubmenuCloseFn = closeCurrentSubmenu;
          if (openOpts && openOpts.focusFirst) {
            const subItems = getMenuItems(currentSubmenu);
            const selectedIdx = subItems.findIndex((it) => it.getAttribute?.('aria-selected') === 'true');
            setFocusedMenuItem(currentSubmenu, selectedIdx >= 0 ? selectedIdx : 0, true);
          }
        };
        submenuTriggersMap.set(triggerBtn, openForTrigger);
        triggerBtn.addEventListener('mouseenter', () => {
          syncMenuHoverIndex(menu, triggerBtn, false);
          openForTrigger();
        });
        triggerBtn.addEventListener('mouseleave', scheduleSubmenuClose);
        triggerBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          openForTrigger({ focusFirst: false });
        });
        return openForTrigger;
      };

      const invokeNativeAction = (actionKey) => {
        closeMenu({ restoreFocus: false });
        void recentMod.executeRecentHostNativeAction(
          actionKey,
          { sessionId, sessionTitle: resolvedTitle, row },
          { ...options, document: doc, window: win, services: spec.services }
        );
      };

      for (const item of spec.hostItems) {
        if (item.type === 'separator') {
          const sep = doc.createElement('div');
          sep.className = 'ag-cm-sep';
          menu.appendChild(sep);
          continue;
        }
        if (item.type === 'submenu' && Array.isArray(item.submenu)) {
          const subTrigger = createStandardMenuItemButton({
            testId: item.testId,
            label: item.label,
            iconSvg: resolveRecentIconForItem(item.id),
            hasSubmenu: true,
            disabled: item.disabled === true
          });
          bindSubmenuTrigger(subTrigger, (anchorRect) => {
            const subEl = doc.createElement('div');
            subEl.className = 'ag-cm-submenu';
            subEl.setAttribute('role', 'menu');
            subEl.setAttribute('data-theme', theme);
            if (item.submenuTestId) subEl.setAttribute('data-testid', item.submenuTestId);
            for (const subItem of item.submenu) {
              if (subItem.type === 'separator') {
                const sSep = doc.createElement('div');
                sSep.className = 'ag-cm-sep';
                subEl.appendChild(sSep);
                continue;
              }
              const subBtn = createStandardMenuItemButton({
                testId: subItem.testId,
                label: subItem.label,
                disabled: subItem.disabled === true,
                danger: subItem.danger === true
              });
              if (!subItem.disabled) {
                subBtn.addEventListener('mouseenter', () => syncMenuHoverIndex(subEl, subBtn, true));
                subBtn.addEventListener('click', (ev) => {
                  ev?.stopPropagation?.();
                  invokeNativeAction(subItem.actionKey || subItem.id);
                });
              }
              subEl.appendChild(subBtn);
            }
            applyMenuPlacement(subEl, computeSubmenuPlacement(anchorRect, 196, 156, win, 8));
            return subEl;
          }, 156);
          menu.appendChild(subTrigger);
          continue;
        }

        const btn = createStandardMenuItemButton({
          testId: item.testId,
          label: item.label,
          iconSvg: resolveRecentIconForItem(item.id),
          danger: item.danger === true,
          disabled: item.disabled === true
        });
        if (!item.disabled) {
          btn.addEventListener('mouseenter', () => {
            syncMenuHoverIndex(menu, btn, false);
            closeCurrentSubmenu();
          });
          btn.addEventListener('click', (ev) => {
            ev?.stopPropagation?.();
            invokeNativeAction(item.actionKey || item.id);
          });
        }
        menu.appendChild(btn);
      }

      if (includePluginItems) {
        const pluginSep = doc.createElement('div');
        pluginSep.className = 'ag-cm-sep';
        menu.appendChild(pluginSep);

        const statusTrigger = createStandardMenuItemButton({
          testId: 'ag-cm-set-status-trigger',
          label: copy.setStatus,
          iconSvg: RECENT_MENU_ITEM_ICONS.status,
          hasSubmenu: true
        });
        bindSubmenuTrigger(
          statusTrigger,
          (anchorRect) => buildStatusSubmenu({ sessionId, lang: activeLocale, theme, copy, anchorRect }),
          340
        );
        menu.appendChild(statusTrigger);

        const exportBtn = createStandardMenuItemButton({
          testId: 'ag-cm-export-session',
          label: copy.exportSession,
          iconSvg: RECENT_MENU_ITEM_ICONS.exportDoc
        });
        exportBtn.addEventListener('mouseenter', () => {
          syncMenuHoverIndex(menu, exportBtn, false);
          closeCurrentSubmenu();
        });
        exportBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          closeMenu({ restoreFocus: false });
          if (typeof options.onExportSession === 'function') {
            options.onExportSession({ sessionId, sessionTitle: resolvedTitle });
          }
        });
        menu.appendChild(exportBtn);

        const mountedNativeForMore = typeof recentMod.findMountedNativeSidebarRow === 'function'
          ? recentMod.findMountedNativeSidebarRow(doc, sessionId, row)
          : null;
        const nativeKebabBtn = mountedNativeForMore?.querySelector?.('button[data-testid="conversation-kebab"]') || null;
        if (nativeKebabBtn) {
          const moreSep = doc.createElement('div');
          moreSep.className = 'ag-cm-sep';
          menu.appendChild(moreSep);

          const nativeMoreBtn = createStandardMenuItemButton({
            testId: 'ag-cm-native-more',
            label: copy.nativeMoreOptions,
            iconSvg: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg>'
          });
          nativeMoreBtn.addEventListener('mouseenter', () => {
            syncMenuHoverIndex(menu, nativeMoreBtn, false);
            closeCurrentSubmenu();
          });
          nativeMoreBtn.addEventListener('click', (ev) => {
            ev?.stopPropagation?.();
            closeMenu({ restoreFocus: false });
            try { nativeKebabBtn.click(); } catch { }
          });
          menu.appendChild(nativeMoreBtn);
        }
      }

      activeSubmenuCloseFn = closeCurrentSubmenu;
      const estW = 224;
      const estH = includePluginItems ? 392 : 324;
      const anchorRect = (anchorEl && typeof anchorEl.getBoundingClientRect === 'function')
        ? anchorEl.getBoundingClientRect()
        : null;
      const hasValidAnchorRect = Boolean(
        anchorRect
        && (Number(anchorRect.width) > 0 || Number(anchorRect.height) > 0 || Number(anchorRect.left) > 0 || Number(anchorRect.top) > 0)
      );
      const initPos = hasValidAnchorRect
        ? computeAnchorMenuPlacement(anchorRect, estW, estH)
        : computeMenuPlacement(x, y, estW, estH, win, 8);
      menuPos = initPos;
      applyMenuPlacement(menu, initPos);
      sr.appendChild(menu);
      activeMenuEl = menu;
      activeMenuIndex = -1;

      const dims = measureMenuDimensions(menu, estW, estH);
      const finalPos = hasValidAnchorRect
        ? computeAnchorMenuPlacement(anchorRect, dims.width, dims.height)
        : computeMenuPlacement(x, y, dims.width, dims.height, win, 8);
      menuPos = finalPos;
      if (finalPos.left !== initPos.left || finalPos.top !== initPos.top || finalPos.transformOrigin !== initPos.transformOrigin) {
        applyMenuPlacement(menu, finalPos);
      }
      if (focusFirst) {
        setFocusedMenuItem(menu, 0, false);
      }
      return true;
    }

    function toggleRecentSessionMenu({ anchorEl, row, sessionId, sessionTitle = '', focusFirst = false }) {
      if (menuHost && menuHost.isConnected !== false && anchorEl && activeMenuAnchorEl === anchorEl) {
        closeMenu({ restoreFocus: true });
        return false;
      }
      return showRecentSessionFullMenu({
        anchorEl,
        row,
        sessionId,
        sessionTitle,
        includePluginItems: true,
        focusFirst
      });
    }

    function buildElectronNativeMenuFromSpec(hostItems, extraTailItems = null) {
      const convertList = (items) => {
        const out = [];
        for (const it of (items || [])) {
          if (!it || typeof it !== 'object') continue;
          if (it.type === 'separator') {
            out.push({ type: 'separator' });
            continue;
          }
          if (it.type === 'submenu' && Array.isArray(it.submenu)) {
            out.push({
              id: it.id,
              label: it.label,
              type: 'submenu',
              disabled: it.disabled === true,
              submenu: convertList(it.submenu)
            });
            continue;
          }
          out.push({
            id: it.id,
            label: it.label,
            type: (it.type === 'radio' || it.type === 'checkbox') ? it.type : 'normal',
            checked: it.checked === true,
            disabled: it.disabled === true
          });
        }
        return out;
      };
      const base = convertList(hostItems);
      if (Array.isArray(extraTailItems) && extraTailItems.length > 0) {
        base.push(...convertList(extraTailItems));
      }
      return base;
    }

    async function invokeNativeElectronMenuForVirtualRecentRow(rowHit, includeInlinePluginItems = false) {
      const recentMod = resolveSidebarRecentApi(win);
      const showNativeFn = win?.electronNative?.showContextMenu;
      if (!recentMod || typeof showNativeFn !== 'function') return false;
      const activeLocale = getLangNow();
      const spec = recentMod.buildRecentNativeMenuSpec(rowHit.sessionId, rowHit.row, doc, win, activeLocale, options);
      const resolvedTitle = spec.meta?.title || rowHit.sessionTitle;
      const pluginTail = includeInlinePluginItems ? buildNativeCompatMenuItems(rowHit.sessionId) : null;
      const items = buildElectronNativeMenuFromSpec(spec.hostItems, pluginTail);
      let selectedId = null;
      try {
        selectedId = await showNativeFn(items);
      } catch {
        return false;
      }
      if (!selectedId || typeof selectedId !== 'string') return true;
      if (selectedId.startsWith('__ag_cm_')) {
        handleNativeCompatMenuAction({
          actionId: selectedId,
          sessionId: rowHit.sessionId,
          sessionTitle: resolvedTitle
        });
        return true;
      }
      await recentMod.executeRecentHostNativeAction(
        selectedId,
        { sessionId: rowHit.sessionId, sessionTitle: resolvedTitle, row: rowHit.row },
        { ...options, document: doc, window: win, services: spec.services }
      );
      return true;
    }

    function handleRecentRowContextMenu(ev, rowHit) {
      const recentMod = resolveSidebarRecentApi(win);
      const compatSupported = sidebarContextMenuMode === 'compat' && isNativeContextMenuCompatSupported(win, options);
      if (compatSupported) {
        closeMenu();
        stageCompatNativeMenu(rowHit, ev.clientX || 0, ev.clientY || 0);
      }

      const nativeRow = recentMod && typeof recentMod.findMountedNativeSidebarRow === 'function'
        ? recentMod.findMountedNativeSidebarRow(doc, rowHit.sessionId, rowHit.row)
        : null;

      if (nativeRow && (sidebarContextMenuMode === 'compat' || sidebarContextMenuMode === 'native')) {
        if (!compatSupported) closeMenu();
        ev.preventDefault?.();
        ev.stopPropagation?.();
        if (recentMod && typeof recentMod.armNativeRenameBridge === 'function') {
          recentMod.armNativeRenameBridge(rowHit.row, nativeRow, rowHit.sessionId, {
            ...options,
            document: doc,
            window: win
          });
        }
        const delegatedEv = buildDelegatedContextMenuEvent(win, ev);
        if (delegatedEv && typeof delegatedEv === 'object') {
          delegatedNativeContextEvents.add(delegatedEv);
          try { delegatedEv.__agDelegatedRecentCtx = true; } catch { }
        }
        dispatchingDelegatedNativeCtxDepth += 1;
        try {
          nativeRow.dispatchEvent?.(delegatedEv);
        } finally {
          dispatchingDelegatedNativeCtxDepth = Math.max(0, dispatchingDelegatedNativeCtxDepth - 1);
        }
        if (recentMod && typeof recentMod.isNativeRowVisibleInViewport === 'function') {
          const bridge = !recentMod.isNativeRowVisibleInViewport(nativeRow, doc, win);
          if (bridge && nativeRow.querySelector?.('input') && typeof recentMod.startInlineRenameForRecentRow === 'function') {
            recentMod.disarmNativeRenameBridge?.(doc);
            recentMod.startInlineRenameForRecentRow(rowHit.row, rowHit.sessionId, {
              ...options,
              document: doc,
              window: win,
              nativeRow,
              nativeInput: nativeRow.querySelector('input')
            });
          }
        }
        return;
      }

      ev.preventDefault?.();
      ev.stopPropagation?.();
      if (sidebarContextMenuMode !== 'enhanced' && typeof win?.electronNative?.showContextMenu === 'function') {
        if (!compatSupported) closeMenu();
        const needInlinePluginTail = sidebarContextMenuMode === 'compat' && !compatSupported;
        void invokeNativeElectronMenuForVirtualRecentRow(rowHit, needInlinePluginTail);
        return;
      }

      showRecentSessionFullMenu({
        x: ev.clientX || 0,
        y: ev.clientY || 0,
        row: rowHit.row,
        sessionId: rowHit.sessionId,
        sessionTitle: rowHit.sessionTitle,
        includePluginItems: sidebarContextMenuMode !== 'native'
      });
    }

    function handleContextMenu(ev) {
      if (!started || !ev) return;
      if (
        dispatchingDelegatedNativeCtxDepth > 0
        || ev.__agDelegatedRecentCtx === true
        || (typeof ev === 'object' && delegatedNativeContextEvents.has(ev))
      ) {
        return;
      }
      const targetEl = resolveEventTarget(ev);

      const rowHit = extractSidebarRowFromEvent(targetEl) || extractSidebarRowFromEvent(ev.target);
      if (rowHit) {
        if (rowHit.row?.getAttribute?.('data-ag-recent-row') === 'true') {
          handleRecentRowContextMenu(ev, rowHit);
          return;
        }
        if (sidebarContextMenuMode === 'native') {
          return;
        }
        const isFilterResultRow = rowHit.row?.getAttribute?.('data-ag-sb-result-row') === 'true';
        if (sidebarContextMenuMode === 'compat' && !isFilterResultRow && isNativeContextMenuCompatSupported(win, options)) {
          closeMenu();
          stageCompatNativeMenu(rowHit, ev.clientX || 0, ev.clientY || 0);
          return;
        }
        ev.preventDefault?.();
        ev.stopPropagation?.();
        showSidebarSessionMenu({
          x: ev.clientX || 0,
          y: ev.clientY || 0,
          row: rowHit.row,
          sessionId: rowHit.sessionId,
          sessionTitle: rowHit.sessionTitle
        });
        return;
      }

      const composedPath = resolveEventComposedPath(ev);
      if (workspaceFileTreeContextMenuEnabled) {
        const treeHit = extractWorkspaceTreeNodeFromEvent(targetEl, composedPath)
          || (targetEl !== ev.target ? extractWorkspaceTreeNodeFromEvent(ev.target, composedPath) : null);
        if (treeHit) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          void showWorkspaceTreeMenu({
            x: ev.clientX || 0,
            y: ev.clientY || 0,
            treeHit
          });
          return;
        }
      }

      if (fileLinkContextMenuEnabled) {
        const fileHit = extractLocalFileTargetFromEvent(targetEl, composedPath)
          || (targetEl !== ev.target ? extractLocalFileTargetFromEvent(ev.target, composedPath) : null);
        if (fileHit) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          showFileMenu({
            x: ev.clientX || 0,
            y: ev.clientY || 0,
            rawUri: fileHit.rawUri
          });
          return;
        }
      }
    }

    function handleDocumentClick(ev) {
      if (!started || !ev || ev.button > 0) return;
      const targetEl = resolveEventTarget(ev);

      const owned = PLUGIN_VIEW_FILE_SCOPE_SELECTOR + ', [data-ag-ws-owned="true"], ' + OWN_MENU_OVERLAY_SELECTOR;
      if (resolveEventComposedPath(ev).some(node => matchesSelectorSafe(node, owned))
          || closestAcrossShadow(targetEl, owned)) return;
      if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;

      if (ev.isTrusted !== false && typeof options.onOpenLocalFile === 'function') {
        const extTarget = extractExternalBrowserActionTarget(targetEl) || (targetEl !== ev.target ? extractExternalBrowserActionTarget(ev.target) : null);
        if (extTarget && extTarget.targetUrl) {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          void invokeOpenLocalFile(extTarget.targetUrl, 'browser_html');
          return;
        }
      }

      const clickComposed = resolveEventComposedPath(ev);
      const treeClickHit = extractWorkspaceTreeNodeFromEvent(targetEl, clickComposed)
        || (targetEl !== ev.target ? extractWorkspaceTreeNodeFromEvent(ev.target, clickComposed) : null);
      if (treeClickHit && !treeClickHit.isBlank && !treeClickHit.isDirectory) {
        const rawClickTarget = treeClickHit.rawUri || treeClickHit.relativePath || '';
        if (isNativePassthroughFile(rawClickTarget)) {
          return;
        }
        if (treeClickHit.rawUri) {
          const cleanClickPath = decodeLocalPathForCopy(treeClickHit.rawUri, platform) || treeClickHit.rawUri;
          if (isNativePassthroughFile(cleanClickPath)) {
            return;
          }
          const treePolicy = classifyLocalFilePathClient(treeClickHit.rawUri);
          if (localHtmlGuardEnabled && treePolicy.isHtml && !treePolicy.uncBlocked && typeof options.onProbeLocalHtml === 'function') {
            const rowAnchor = treeClickHit.rowEl;
            const bypassUntil = rowAnchor ? (bypassHtmlGuardMap.get(rowAnchor) || 0) : 0;
            if (bypassUntil > Date.now()) {
              bypassHtmlGuardMap.delete(rowAnchor);
              return;
            }
            ev.preventDefault?.();
            ev.stopPropagation?.();
            const probeSeq = ++htmlProbeSeq;
            const finalizeSafeTreeHtmlClick = () => {
              if (!started || !localHtmlGuardEnabled || probeSeq !== htmlProbeSeq) return;
              closeHtmlGuardBanner({ restoreFocus: false });
              if (rowAnchor && rowAnchor.isConnected !== false) {
                try {
                  const prevSel = treeClickHit.sidebarEl?.querySelectorAll?.('[data-ag-tree-selected="true"]') || [];
                  for (const n of Array.from(prevSel)) n.removeAttribute?.('data-ag-tree-selected');
                  rowAnchor.setAttribute?.('data-ag-tree-selected', 'true');
                } catch { }
              }
              if (workspaceFileTreeSingleClickNewTab && typeof options.onOpenInAuxTab === 'function') {
                openAuxTabFromTreeInteraction(treeClickHit.rawUri, { workspaceRoot: treeClickHit.workspaceRoots?.[0] || '' });
                return;
              }
              if (rowAnchor && typeof rowAnchor === 'object' && rowAnchor.isConnected !== false) {
                bypassHtmlGuardMap.set(rowAnchor, Date.now() + 5000);
                try { rowAnchor.click?.(); } catch { }
              }
            };
            void Promise.resolve().then(() => options.onProbeLocalHtml(treeClickHit.rawUri)).then((probe) => {
              if (!started || !localHtmlGuardEnabled || probeSeq !== htmlProbeSeq) return;
              if (probe && probe.ok && probe.isHtml && probe.risky) {
                showHtmlGuardBanner({ rawUri: treeClickHit.rawUri, probe, anchorEl: rowAnchor });
                return;
              }
              finalizeSafeTreeHtmlClick();
            }).catch(() => {
              finalizeSafeTreeHtmlClick();
            });
            return;
          }
          if (treeClickHit.rowEl) {
            const isMediaFile = TREE_MEDIA_EXT_RE.test(cleanClickPath);
            const lightboxOn = typeof options.isLightboxEnabled !== 'function' || options.isLightboxEnabled() !== false;
            if (isMediaFile && lightboxOn) {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              try {
                const prevSel = treeClickHit.sidebarEl?.querySelectorAll?.('[data-ag-tree-selected="true"]') || [];
                for (const n of Array.from(prevSel)) n.removeAttribute?.('data-ag-tree-selected');
                treeClickHit.rowEl.setAttribute?.('data-ag-tree-selected', 'true');
              } catch { }
              return;
            }
            if (!isMediaFile && workspaceFileTreeSingleClickNewTab) {
              ev.preventDefault?.();
              ev.stopPropagation?.();
              try {
                const prevSel = treeClickHit.sidebarEl?.querySelectorAll?.('[data-ag-tree-selected="true"]') || [];
                for (const n of Array.from(prevSel)) n.removeAttribute?.('data-ag-tree-selected');
                treeClickHit.rowEl.setAttribute?.('data-ag-tree-selected', 'true');
              } catch { }
              openAuxTabFromTreeInteraction(treeClickHit.rawUri, { workspaceRoot: treeClickHit.workspaceRoots?.[0] || '' });
              return;
            }
          }
        }
      }

      if (!localHtmlGuardEnabled || typeof options.onProbeLocalHtml !== 'function') return;
      const hit = extractLocalFileClickTarget(targetEl) || (targetEl !== ev.target ? extractLocalFileClickTarget(ev.target) : null);
      if (!hit || !hit.rawUri) return;
      const policy = classifyLocalFilePathClient(hit.rawUri);
      if (!policy.isHtml || policy.uncBlocked) return;

      const anchorEl = hit.element;
      if (anchorEl && typeof anchorEl === 'object') {
        const bypassUntil = bypassHtmlGuardMap.get(anchorEl) || 0;
        if (bypassUntil > Date.now()) {
          bypassHtmlGuardMap.delete(anchorEl);
          return;
        }
      }

      ev.preventDefault?.();
      ev.stopPropagation?.();
      const probeSeq = ++htmlProbeSeq;
      void Promise.resolve(options.onProbeLocalHtml(hit.rawUri)).then((probe) => {
        if (!started || !localHtmlGuardEnabled || probeSeq !== htmlProbeSeq) return;
        if (probe && probe.ok && probe.isHtml && probe.risky) {
          showHtmlGuardBanner({ rawUri: hit.rawUri, probe, anchorEl });
          return;
        }
        closeHtmlGuardBanner({ restoreFocus: false });
        if (anchorEl && typeof anchorEl === 'object' && anchorEl.isConnected !== false) {
          bypassHtmlGuardMap.set(anchorEl, Date.now() + 5000);
          try { anchorEl.click?.(); } catch { }
        }
      }).catch(() => {
        if (!started || !localHtmlGuardEnabled || probeSeq !== htmlProbeSeq) return;
        if (anchorEl && typeof anchorEl === 'object' && anchorEl.isConnected !== false) {
          bypassHtmlGuardMap.set(anchorEl, Date.now() + 5000);
          try { anchorEl.click?.(); } catch { }
        }
      });
    }

    function handleDocumentDblClick(ev) {
      if (!started || !ev || ev.button > 0) return;
      if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
      const targetEl = resolveEventTarget(ev);
      const owned = PLUGIN_VIEW_FILE_SCOPE_SELECTOR + ', [data-ag-ws-owned="true"], ' + OWN_MENU_OVERLAY_SELECTOR;
      if (resolveEventComposedPath(ev).some(node => matchesSelectorSafe(node, owned))
          || closestAcrossShadow(targetEl, owned)) return;

      const dblComposed = resolveEventComposedPath(ev);
      const treeHit = extractWorkspaceTreeNodeFromEvent(targetEl, dblComposed)
        || (targetEl !== ev.target ? extractWorkspaceTreeNodeFromEvent(ev.target, dblComposed) : null);
      if (!treeHit || treeHit.isBlank || treeHit.isDirectory) return;

      if (isNativePassthroughFile(treeHit.rawUri || treeHit.relativePath || '')) return;
      if (!treeHit.rawUri) return;

      const cleanPath = decodeLocalPathForCopy(treeHit.rawUri, platform) || treeHit.rawUri;
      if (isNativePassthroughFile(cleanPath)) return;

      const lightboxOn = typeof options.isLightboxEnabled !== 'function' || options.isLightboxEnabled() !== false;
      if (TREE_MEDIA_EXT_RE.test(cleanPath)) {
        if (lightboxOn && typeof options.onOpenLightbox === 'function') {
          ev.preventDefault?.();
          ev.stopPropagation?.();
          void options.onOpenLightbox(cleanPath, treeHit.rowEl);
        }
        return;
      }

      const treePolicy = classifyLocalFilePathClient(treeHit.rawUri);
      if (treePolicy.isHtml && !treePolicy.uncBlocked) {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        htmlProbeSeq += 1;
        if (typeof options.onOpenInAuxTab === 'function') {
          closeHtmlGuardBanner({ restoreFocus: false });
          void options.onOpenInAuxTab(treeHit.rawUri, { workspaceRoot: treeHit.workspaceRoots?.[0] || '' });
          return;
        }
        if (localHtmlGuardEnabled && typeof options.onProbeLocalHtml === 'function') {
          void Promise.resolve(options.onProbeLocalHtml(treeHit.rawUri)).then((probe) => {
            if (probe && probe.ok && probe.isHtml && probe.risky) {
              showHtmlGuardBanner({ rawUri: treeHit.rawUri, probe, anchorEl: treeHit.rowEl });
            }
          }).catch(() => { });
        }
        return;
      }

      if (typeof options.onOpenInAuxTab === 'function') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        openAuxTabFromTreeInteraction(treeHit.rawUri, { workspaceRoot: treeHit.workspaceRoots?.[0] || '' });
      }
    }

    function start() {
      if (started || !doc) return;
      started = true;
      activeContextMenuHubsByDoc.set(doc, hubApi);
      try { doc.addEventListener('contextmenu', handleContextMenu, true); } catch { }
      try { doc.addEventListener('click', handleDocumentClick, true); } catch { }
      try { doc.addEventListener('dblclick', handleDocumentDblClick, true); } catch { }
      try { doc.addEventListener('visibilitychange', onVisibilityChange); } catch { }
      try { win?.addEventListener?.('focus', onVisibilityChange); } catch { }
      try { win?.addEventListener?.('resize', onVisibilityChange); } catch { }
      try { win?.addEventListener?.('ag-host-theme-palette-change', onHostThemePaletteChange); } catch { }
      try { win?.addEventListener?.('ag-host-theme-config-updated', onHostThemePaletteChange); } catch { }
      const subFn = typeof options.onSubscribeNativeContextMenuAction === 'function'
        ? options.onSubscribeNativeContextMenuAction
        : win?.contextMeterAPI?.onNativeContextMenuAction;
      if (typeof subFn === 'function') {
        try { unsubNativeMenuAction = subFn(handleNativeCompatMenuAction); } catch { }
      }
      if (isHostWindowHidden()) {
        previewDeferredWhileHidden = true;
      } else {
        syncPreviewHeaderActions();
        syncPanelRescueDock();
      }
      const CONVERSATION_STREAM_CONTAINER_SELECTOR = '[data-testid="conversation-view"], [data-testid="autoscroll-viewport"]';
      const collectConnectedConversationViews = () => {
        if (!doc) return;
        let nodes = null;
        if (typeof doc.querySelectorAll === 'function') {
          try { nodes = doc.querySelectorAll(CONVERSATION_STREAM_CONTAINER_SELECTOR); } catch { nodes = null; }
        }
        if (nodes && nodes.length > 0) {
          for (let i = 0; i < nodes.length; i += 1) {
            const node = nodes[i];
            if (node && node.isConnected !== false) cachedConversationViewEls.add(node);
          }
          return;
        }
        if (typeof doc.querySelector === 'function') {
          try {
            const single = doc.querySelector(CONVERSATION_STREAM_CONTAINER_SELECTOR);
            if (single && single.isConnected !== false) cachedConversationViewEls.add(single);
          } catch { }
        }
      };

      const isInsideConnectedConversationView = (el) => {
        if (!el) return false;
        for (const container of cachedConversationViewEls) {
          if (!container || container.isConnected === false) {
            cachedConversationViewEls.delete(container);
            continue;
          }
          if (container === el) return true;
          if (typeof container.contains === 'function' && container.contains(el)) {
            return true;
          }
        }
        if (typeof el.closest === 'function') {
          const hit = el.closest(CONVERSATION_STREAM_CONTAINER_SELECTOR) || null;
          if (hit && hit.isConnected !== false) {
            cachedConversationViewEls.add(hit);
            return true;
          }
          return false;
        }
        if (cachedConversationViewEls.size === 0) {
          collectConnectedConversationViews();
          for (const container of cachedConversationViewEls) {
            if (!container || container.isConnected === false) {
              cachedConversationViewEls.delete(container);
              continue;
            }
            if (container === el) return true;
            if (typeof container.contains === 'function' && container.contains(el)) {
              return true;
            }
          }
        }
        return false;
      };

      collectConnectedConversationViews();

      const isIgnoredPreviewMutationRecord = (record) => {
        const target = record?.target;
        const el = target && target.nodeType === 1 ? target : target?.parentElement;
        if (!el) return true;
        if (el.closest?.('[data-ag-ws-owned="true"]')) return true;
        if (!isInsideConnectedConversationView(el)) return false;
        if (el.closest?.(PREVIEW_HEADER_SELECTOR)) return false;
        const added = record?.addedNodes;
        if (added && added.length > 0) {
          for (let i = 0; i < added.length; i += 1) {
            const n = added[i];
            if (n && n.nodeType === 1) {
              if (matchesSelectorSafe(n, PREVIEW_HEADER_SELECTOR)) return false;
              if (n.childElementCount > 0 && n.querySelector?.(PREVIEW_HEADER_SELECTOR)) return false;
            }
          }
        }
        return true;
      };

      if (typeof win?.MutationObserver === 'function' && doc.body) {
        try {
          previewObserver = new win.MutationObserver((records) => {
            if (!started || previewSyncTimer) return;
            if (!(fileLinkContextMenuEnabled || panelRescueButtonPosition !== 'off')) return;
            if (isHostWindowHidden()) {
              previewDeferredWhileHidden = true;
              return;
            }
            if (Array.isArray(records) && records.length > 0) {
              const hasRelevantMutation = records.some((r) => !isIgnoredPreviewMutationRecord(r));
              if (!hasRelevantMutation) return;
            }
            schedulePreviewHeaderSync();
          });
          previewObserver.observe(doc.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-uri', 'data-file-path', 'data-local-path', 'title', 'href']
          });
        } catch {
          previewObserver = null;
        }
      }
    }

    function setConfig(patch = {}) {
      if (typeof patch.fileLinkContextMenuEnabled === 'boolean') {
        fileLinkContextMenuEnabled = patch.fileLinkContextMenuEnabled;
        if (!fileLinkContextMenuEnabled) {
          if (currentMenuKind === 'file') closeMenu();
          removePreviewHeaderActions();
        } else if (started) {
          syncPreviewHeaderActions();
        }
      }
      if (typeof patch.localHtmlGuardEnabled === 'boolean') {
        localHtmlGuardEnabled = patch.localHtmlGuardEnabled;
        if (!localHtmlGuardEnabled) closeHtmlGuardBanner({ restoreFocus: false });
      }
      if (typeof patch.workspaceFileTreeContextMenuEnabled === 'boolean') {
        workspaceFileTreeContextMenuEnabled = patch.workspaceFileTreeContextMenuEnabled;
      }
      if (typeof patch.workspaceFileTreeSingleClickNewTab === 'boolean') {
        workspaceFileTreeSingleClickNewTab = patch.workspaceFileTreeSingleClickNewTab;
      }
      if (typeof patch.panelRescueButtonPosition === 'string') {
        panelRescueButtonPosition = normalizePanelRescuePosition(patch.panelRescueButtonPosition);
        if (started) syncPanelRescueDock();
      }
      if (typeof patch.sidebarContextMenuMode === 'string') {
        sidebarContextMenuMode = normalizeSidebarContextMenuMode(patch.sidebarContextMenuMode);
      } else if (typeof patch.sidebarContextMenuEnabled === 'boolean') {
        sidebarContextMenuMode = patch.sidebarContextMenuEnabled ? 'enhanced' : 'native';
      }
    }

    function setLang(nextLang) {
      if (nextLang) {
        currentLang = String(nextLang);
        if (started) syncPreviewHeaderActions();
      }
    }

    function setTheme(nextTheme) {
      if (nextTheme === 'light' || nextTheme === 'dark') {
        currentTheme = nextTheme;
        invalidateRescueStyleCaches();
        if (started) {
          syncActiveHostsTheme();
          syncPreviewHeaderActions();
        }
      }
    }

    function dispose() {
      if (doc && started) {
        try { doc.removeEventListener('contextmenu', handleContextMenu, true); } catch { }
        try { doc.removeEventListener('click', handleDocumentClick, true); } catch { }
        try { doc.removeEventListener('dblclick', handleDocumentDblClick, true); } catch { }
        try { doc.removeEventListener('visibilitychange', onVisibilityChange); } catch { }
      }
      previewDeferredWhileHidden = false;
      try { win?.removeEventListener?.('focus', onVisibilityChange); } catch { }
      try { win?.removeEventListener?.('resize', onVisibilityChange); } catch { }
      try { win?.removeEventListener?.('ag-host-theme-palette-change', onHostThemePaletteChange); } catch { }
      try { win?.removeEventListener?.('ag-host-theme-config-updated', onHostThemePaletteChange); } catch { }
      if (previewSyncTimer) {
        clearTimeout(previewSyncTimer);
        previewSyncTimer = null;
      }
      if (previewObserver) {
        try { previewObserver.disconnect(); } catch { }
        previewObserver = null;
      }
      cachedConversationViewEls.clear();
      lastTreeAuxOpen = { key: '', ts: 0 };
      if (typeof unsubNativeMenuAction === 'function') {
        try { unsubNativeMenuAction(); } catch { }
        unsubNativeMenuAction = null;
      }
      if (doc && activeContextMenuHubsByDoc.get(doc) === hubApi) {
        activeContextMenuHubsByDoc.delete(doc);
      }
      started = false;
      closeMenu();
      closeModalHost({ restoreFocus: false });
      closeHtmlGuardBanner({ restoreFocus: false });
      removePreviewHeaderActions();
      removePanelRescueDock();
    }

    const hubApi = {
      start,
      setConfig,
      setLang,
      setTheme,
      syncTheme: syncActiveHostsTheme,
      closeMenu,
      closeHtmlGuardBanner,
      syncPreviewHeaderActions,
      syncPanelRescueDock,
      showRecentSessionFullMenu,
      toggleRecentSessionMenu,
      dispose,
      getSidebarContextMenuMode: () => sidebarContextMenuMode,
      getPanelRescueButtonPosition: () => panelRescueButtonPosition,
      getMenuAnchorEl: () => activeMenuAnchorEl,
      isMenuOpen: () => Boolean(menuHost && menuHost.isConnected),
      getMenuHost: () => menuHost,
      getModalHost: () => modalHost,
      getHtmlGuardHost: () => htmlGuardHost
    };

    return hubApi;
  }

  async function resetHostSidePanels(win, store) {
    const keys = ['aux-pane-session', 'aux-pane-v2-session'];
    let live = false;
    let persisted = false;
    let failed = false;
    try {
      const inspect = () => {
        const state = store.getState();
        const panes = [state?.sidePanelV2, state?.sidePanel].filter(Boolean);
        const ids = name => Array.from(new Set(panes.flatMap(pane => Object.keys(pane[name] || {}))));
        return {
          known: panes.some(p => p.conversationPanes && typeof p.conversationPanes === 'object'),
          conversations: ids('conversationPanes'), views: ids('customViewPanes'),
          overviews: Object.keys(state?.sidePanelV2?.overviewPanelOpen || {}).filter(id => state.sidePanelV2.overviewPanelOpen[id])
        };
      };
      if (store?.getState && store?.dispatch) {
        const before = inspect();
        if (before.known) {
          const clear = panelScope => store.dispatch({ type: 'sidePanelV2/clearTree', payload: { panelScope } });
          for (const id of before.conversations) clear({ kind: 'cascadeId', cascadeId: id });
          for (const id of before.views) clear({ kind: 'customView', viewId: id });
          try { clear({ kind: 'draft' }); } catch { }
          for (const id of before.overviews) store.dispatch({ type: 'sidePanelV2/setOverviewPanelOpen', payload: { cascadeId: id, open: false } });
          const after = inspect();
          live = after.known && !(after.conversations.length || after.views.length || after.overviews.length);
        }
      }
      try {
        const d = win?.document;
        if (d && typeof d.querySelectorAll === 'function') {
          for (const el of Array.from(d.querySelectorAll('[data-ag-aux-file-tab-wrap="true"], [data-ag-aux-file-host="true"]') || [])) {
            try { el.remove(); } catch { }
          }
          for (const el of Array.from(d.querySelectorAll('[data-ag-aux-native-occluded="true"]') || [])) {
            try { el.removeAttribute('data-ag-aux-native-occluded'); } catch { }
          }
        }
      } catch { }
    } catch {  }
    try {
      if (typeof win?.nativeStorage?.updateItems === 'function') {
        const result = await win.nativeStorage.updateItems(Object.fromEntries(keys.map(key => [key, null])));
        if (result === false || result?.ok === false) failed = true;
        else persisted = true;
      }
    } catch { failed = true; }
    try {
      const storage = win?.localStorage;
      for (const key of keys) {
        if (storage?.getItem(key) == null) continue;
        storage.removeItem(key);
        if (storage.getItem(key) !== null) failed = true;
        else persisted = true;
      }
    } catch { if (!persisted) failed = true; }
    if (failed) return { kind: 'failed' };
    if (!persisted) return { kind: live ? 'liveOnly' : 'unsupported' };
    return { kind: live ? 'done' : 'restart' };
  }

  const exported = {
    resetHostSidePanels,
    normalizePanelRescuePosition,
    NATIVE_PASSTHROUGH_EXT_RE,
    isNativePassthroughFile,
    extractWorkspaceTreeNodeFromEvent,
    triggerWorkspaceTreeRefresh,
    CONTEXT_MENU_I18N,
    SIDEBAR_CONTEXT_MENU_MODES,
    normalizeSidebarContextMenuMode,
    isNativeContextMenuCompatSupported,
    getMenuCopy,
    decodeLocalPathForCopy,
    looksLikeLocalPathString,
    isClientUncPath,
    classifyLocalFilePathClient,
    extractPreviewHeaderTarget,
    extractExternalBrowserActionTarget,
    extractLocalFileTargetFromEvent,
    extractLocalFileClickTarget,
    extractSidebarRowFromEvent,
    computeMenuPlacement,
    computeSubmenuPlacement,
    buildMenuCss,
    getContextMenuHubForDocument,
    createContextMenuHub
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (rootScope && typeof rootScope === 'object') {
    rootScope.AGContextMenuHub = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
