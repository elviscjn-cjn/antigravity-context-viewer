(function (root) {
  'use strict';

  const FRONTEND_CACHE_LIMIT = 1000;
  const MICRO_BATCH_DELAY_MS = 80;
  const STREAM_DEBOUNCE_MS = 240;
  const DEFAULT_THOUGHT_STREAM_QUIET_MS = 550;
  const MAX_THOUGHT_STREAM_WAIT_MS = 2200;
  const DEFAULT_UNRESOLVED_RETRY_DELAYS_MS = Object.freeze([1800, 4000]);
  const MAX_INLINE_CODE_ANCHOR_CHARS = 120;
  const TYPING_BURST_YIELD_MS = 220;
  const MAX_BATCH_SIZE = 24;
  const SLICE_BUDGET_MS = 6;
  const MAX_TRACKED_NODES = 2000;
  const MAX_MARKED_ELEMENTS = 1500;
  const MAX_PENDING_SCAN_ROOTS = 1000;
  const NODE_FILTER_SHOW_ELEMENT = 1;
  const NODE_FILTER_SHOW_TEXT = 4;
  const TREE_WALKER_SHOW_MASK = NODE_FILTER_SHOW_ELEMENT | NODE_FILTER_SHOW_TEXT;
  const NODE_FILTER_ACCEPT = 1;
  const NODE_FILTER_REJECT = 2;
  const NODE_FILTER_SKIP = 3;
  const WINDOWS_MINIMIZED_COORD_THRESHOLD = -30000;

  const THOUGHT_INLINE_TAGS = new Set([
    'SPAN', 'EM', 'STRONG', 'B', 'I', 'U', 'SMALL', 'MARK', 'SUB', 'SUP', 'FONT', 'A'
  ]);
  const THOUGHT_COMPLEX_CONTAINER_TAGS = new Set([
    'PRE', 'CODE', 'KBD', 'SAMP', 'BUTTON', 'SUMMARY', 'DETAILS', 'TABLE',
    'UL', 'OL', 'DL', 'NAV', 'HEADER', 'FOOTER', 'FORM', 'SVG'
  ]);
  const SUPPORTED_WORK_STEPS_LANGS = Object.freeze([
    'zh-CN', 'zh-TW', 'ja', 'ko', 'es', 'es-419', 'fr', 'de', 'pt-BR', 'it',
    'ru', 'uk', 'ar', 'hi', 'id', 'vi', 'th', 'tr', 'nl', 'pl',
    'nb-NO', 'bn', 'cs', 'fi', 'fil', 'kk', 'ms', 'ro', 'si', 'sv',
    'uz'
  ]);
  const SUPPORTED_WORK_STEPS_LANG_SET = new Set(SUPPORTED_WORK_STEPS_LANGS);

  const ACTION_PREFIX_MAP = {
    'zh-CN': {
      running: '正在运行',
      ran: '已运行',
      analyzing: '正在分析',
      analyzed: '已分析',
      editing: '正在编辑',
      edited: '已编辑',
      exploring: '正在探索',
      explored: '已探索',
      searching: '正在搜索',
      searched: '已搜索',
      reading: '正在读取',
      read: '已读取',
      writing: '正在写入',
      wrote: '已写入',
      fetching: '正在获取',
      fetched: '已获取',
      viewing: '正在查看',
      viewed: '已查看',
      checking: '正在检查',
      checked: '已检查',
      creating: '正在创建',
      created: '已创建',
      updating: '正在更新',
      updated: '已更新',
      deleting: '正在删除',
      deleted: '已删除',
      opening: '正在打开',
      opened: '已打开',
      listing: '正在列出',
      listed: '已列出',
      finding: '正在查找',
      found: '已查找',
      calling: '正在调用',
      called: '已调用',
      invoking: '正在调用',
      invoked: '已调用',
      executing: '正在执行',
      executed: '已执行',
      starting: '正在启动',
      started: '已启动'
    },
    'zh-TW': {
      running: '正在執行',
      ran: '已執行',
      analyzing: '正在分析',
      analyzed: '已分析',
      editing: '正在編輯',
      edited: '已編輯',
      exploring: '正在探索',
      explored: '已探索',
      searching: '正在搜尋',
      searched: '已搜尋',
      reading: '正在讀取',
      read: '已讀取',
      writing: '正在寫入',
      wrote: '已寫入',
      fetching: '正在擷取',
      fetched: '已擷取',
      viewing: '正在檢視',
      viewed: '已檢視',
      checking: '正在檢查',
      checked: '已檢查',
      creating: '正在建立',
      created: '已建立',
      updating: '正在更新',
      updated: '已更新',
      deleting: '正在刪除',
      deleted: '已刪除',
      opening: '正在開啟',
      opened: '已開啟',
      listing: '正在列出',
      listed: '已列出',
      finding: '正在尋找',
      found: '已尋找',
      calling: '正在呼叫',
      called: '已呼叫',
      invoking: '正在呼叫',
      invoked: '已呼叫',
      executing: '正在執行',
      executed: '已執行',
      starting: '正在啟動',
      started: '已啟動'
    },
    ja: {
      running: '実行中:',
      ran: '実行済み:',
      analyzing: '分析中:',
      analyzed: '分析済み:',
      editing: '編集中:',
      edited: '編集済み:',
      exploring: '探索中:',
      explored: '探索済み:',
      searching: '検索中:',
      searched: '検索済み:',
      reading: '読み込み中:',
      read: '読み込み済み:',
      writing: '書き込み中:',
      wrote: '書き込み済み:',
      fetching: '取得中:',
      fetched: '取得済み:',
      viewing: '表示中:',
      viewed: '確認済み:',
      checking: '確認中:',
      checked: '確認済み:',
      creating: '作成中:',
      created: '作成済み:',
      updating: '更新中:',
      updated: '更新済み:',
      deleting: '削除中:',
      deleted: '削除済み:',
      opening: '開いています:',
      opened: '開きました:',
      listing: '一覧取得中:',
      listed: '一覧取得済み:',
      finding: '検索中:',
      found: '見つかりました:',
      calling: '呼び出し中:',
      called: '呼び出し済み:',
      invoking: '呼び出し中:',
      invoked: '呼び出し済み:',
      executing: '実行中:',
      executed: '実行済み:',
      starting: '開始中:',
      started: '開始済み:'
    },
    ko: {
      running: '실행 중:',
      ran: '실행 완료:',
      analyzing: '분석 중:',
      analyzed: '분석 완료:',
      editing: '편집 중:',
      edited: '편집 완료:',
      exploring: '탐색 중:',
      explored: '탐색 완료:',
      searching: '검색 중:',
      searched: '검색 완료:',
      reading: '읽는 중:',
      read: '읽기 완료:',
      writing: '쓰는 중:',
      wrote: '쓰기 완료:',
      fetching: '가져오는 중:',
      fetched: '가져오기 완료:',
      viewing: '보는 중:',
      viewed: '보기 완료:',
      checking: '확인 중:',
      checked: '확인 완료:',
      creating: '생성 중:',
      created: '생성 완료:',
      updating: '업데이트 중:',
      updated: '업데이트 완료:',
      deleting: '삭제 중:',
      deleted: '삭제 완료:',
      opening: '여는 중:',
      opened: '열기 완료:',
      listing: '목록 조회 중:',
      listed: '목록 조회 완료:',
      finding: '찾는 중:',
      found: '찾기 완료:',
      calling: '호출 중:',
      called: '호출 완료:',
      invoking: '호출 중:',
      invoked: '호출 완료:',
      executing: '실행 중:',
      executed: '실행 완료:',
      starting: '시작 중:',
      started: '시작 완료:'
    },
    es: {
      running: 'Ejecutando',
      ran: 'Ejecutó',
      analyzing: 'Analizando',
      analyzed: 'Analizó',
      editing: 'Editando',
      edited: 'Editó',
      exploring: 'Explorando',
      explored: 'Exploró',
      searching: 'Buscando',
      searched: 'Buscó',
      reading: 'Leyendo',
      read: 'Leyó',
      writing: 'Escribiendo',
      wrote: 'Escribió',
      fetching: 'Obteniendo',
      fetched: 'Obtuvo',
      viewing: 'Viendo',
      viewed: 'Vio',
      checking: 'Comprobando',
      checked: 'Comprobó',
      creating: 'Creando',
      created: 'Creó',
      updating: 'Actualizando',
      updated: 'Actualizó',
      deleting: 'Eliminando',
      deleted: 'Eliminó',
      opening: 'Abriendo',
      opened: 'Abrió',
      listing: 'Listando',
      listed: 'Listó',
      finding: 'Buscando',
      found: 'Encontró',
      calling: 'Llamando a',
      called: 'Llamó a',
      invoking: 'Invocando',
      invoked: 'Invocó',
      executing: 'Ejecutando',
      executed: 'Ejecutó',
      starting: 'Iniciando',
      started: 'Inició'
    },
    'es-419': {
      running: 'Ejecutando',
      ran: 'Ejecutó',
      analyzing: 'Analizando',
      analyzed: 'Analizó',
      editing: 'Editando',
      edited: 'Editó',
      exploring: 'Explorando',
      explored: 'Exploró',
      searching: 'Buscando',
      searched: 'Buscó',
      reading: 'Leyendo',
      read: 'Leyó',
      writing: 'Escribiendo',
      wrote: 'Escribió',
      fetching: 'Obteniendo',
      fetched: 'Obtuvo',
      viewing: 'Viendo',
      viewed: 'Vio',
      checking: 'Verificando',
      checked: 'Verificó',
      creating: 'Creando',
      created: 'Creó',
      updating: 'Actualizando',
      updated: 'Actualizó',
      deleting: 'Eliminando',
      deleted: 'Eliminó',
      opening: 'Abriendo',
      opened: 'Abrió',
      listing: 'Listando',
      listed: 'Listó',
      finding: 'Buscando',
      found: 'Encontró',
      calling: 'Llamando a',
      called: 'Llamó a',
      invoking: 'Invocando',
      invoked: 'Invocó',
      executing: 'Ejecutando',
      executed: 'Ejecutó',
      starting: 'Iniciando',
      started: 'Inició'
    },
    fr: {
      running: 'Exécution de',
      ran: 'A exécuté',
      analyzing: 'Analyse de',
      analyzed: 'A analysé',
      editing: 'Modification de',
      edited: 'A modifié',
      exploring: 'Exploration de',
      explored: 'A exploré',
      searching: 'Recherche de',
      searched: 'A recherché',
      reading: 'Lecture de',
      read: 'A lu',
      writing: 'Écriture de',
      wrote: 'A écrit',
      fetching: 'Récupération de',
      fetched: 'A récupéré',
      viewing: 'Affichage de',
      viewed: 'A consulté',
      checking: 'Vérification de',
      checked: 'A vérifié',
      creating: 'Création de',
      created: 'A créé',
      updating: 'Mise à jour de',
      updated: 'A mis à jour',
      deleting: 'Suppression de',
      deleted: 'A supprimé',
      opening: 'Ouverture de',
      opened: 'A ouvert',
      listing: 'Listage de',
      listed: 'A listé',
      finding: 'Recherche de',
      found: 'A trouvé',
      calling: 'Appel de',
      called: 'A appelé',
      invoking: 'Invocation de',
      invoked: 'A invoqué',
      executing: 'Exécution de',
      executed: 'A exécuté',
      starting: 'Démarrage de',
      started: 'A démarré'
    },
    de: {
      running: 'Führt aus:',
      ran: 'Ausgeführt:',
      analyzing: 'Analysiert:',
      analyzed: 'Analysiert:',
      editing: 'Bearbeitet:',
      edited: 'Bearbeitet:',
      exploring: 'Erkundet:',
      explored: 'Erkundet:',
      searching: 'Durchsucht:',
      searched: 'Durchsucht:',
      reading: 'Liest:',
      read: 'Gelesen:',
      writing: 'Schreibt:',
      wrote: 'Geschrieben:',
      fetching: 'Ruft ab:',
      fetched: 'Abgerufen:',
      viewing: 'Sieht an:',
      viewed: 'Angesehen:',
      checking: 'Prüft:',
      checked: 'Geprüft:',
      creating: 'Erstellt:',
      created: 'Erstellt:',
      updating: 'Aktualisiert:',
      updated: 'Aktualisiert:',
      deleting: 'Löscht:',
      deleted: 'Gelöscht:',
      opening: 'Öffnet:',
      opened: 'Geöffnet:',
      listing: 'Listet auf:',
      listed: 'Aufgelistet:',
      finding: 'Sucht:',
      found: 'Gefunden:',
      calling: 'Ruft auf:',
      called: 'Aufgerufen:',
      invoking: 'Ruft auf:',
      invoked: 'Aufgerufen:',
      executing: 'Führt aus:',
      executed: 'Ausgeführt:',
      starting: 'Startet:',
      started: 'Gestartet:'
    },
    'pt-BR': {
      running: 'Executando',
      ran: 'Executou',
      analyzing: 'Analisando',
      analyzed: 'Analisou',
      editing: 'Editando',
      edited: 'Editou',
      exploring: 'Explorando',
      explored: 'Explorou',
      searching: 'Pesquisando',
      searched: 'Pesquisou',
      reading: 'Lendo',
      read: 'Leu',
      writing: 'Escrevendo',
      wrote: 'Escreveu',
      fetching: 'Buscando',
      fetched: 'Buscou',
      viewing: 'Visualizando',
      viewed: 'Visualizou',
      checking: 'Verificando',
      checked: 'Verificou',
      creating: 'Criando',
      created: 'Criou',
      updating: 'Atualizando',
      updated: 'Atualizou',
      deleting: 'Excluindo',
      deleted: 'Excluiu',
      opening: 'Abrindo',
      opened: 'Abriu',
      listing: 'Listando',
      listed: 'Listou',
      finding: 'Procurando',
      found: 'Encontrou',
      calling: 'Chamando',
      called: 'Chamou',
      invoking: 'Invocando',
      invoked: 'Invocou',
      executing: 'Executando',
      executed: 'Executou',
      starting: 'Iniciando',
      started: 'Iniciou'
    },
    it: {
      running: 'Esecuzione di',
      ran: 'Ha eseguito',
      analyzing: 'Analisi di',
      analyzed: 'Ha analizzato',
      editing: 'Modifica di',
      edited: 'Ha modificato',
      exploring: 'Esplorazione di',
      explored: 'Ha esplorato',
      searching: 'Ricerca di',
      searched: 'Ha cercato',
      reading: 'Lettura di',
      read: 'Ha letto',
      writing: 'Scrittura di',
      wrote: 'Ha scritto',
      fetching: 'Recupero di',
      fetched: 'Ha recuperato',
      viewing: 'Visualizzazione di',
      viewed: 'Ha visualizzato',
      checking: 'Verifica di',
      checked: 'Ha verificato',
      creating: 'Creazione di',
      created: 'Ha creato',
      updating: 'Aggiornamento di',
      updated: 'Ha aggiornato',
      deleting: 'Eliminazione di',
      deleted: 'Ha eliminato',
      opening: 'Apertura di',
      opened: 'Ha aperto',
      listing: 'Elenco di',
      listed: 'Ha elencato',
      finding: 'Ricerca di',
      found: 'Ha trovato',
      calling: 'Chiamata a',
      called: 'Ha chiamato',
      invoking: 'Invocazione di',
      invoked: 'Ha invocato',
      executing: 'Esecuzione di',
      executed: 'Ha eseguito',
      starting: 'Avvio di',
      started: 'Ha avviato'
    },
    ru: {
      running: 'Выполняет',
      ran: 'Выполнено:',
      analyzing: 'Анализирует',
      analyzed: 'Проанализировано:',
      editing: 'Редактирует',
      edited: 'Отредактировано:',
      exploring: 'Изучает',
      explored: 'Изучено:',
      searching: 'Ищет',
      searched: 'Найдено по запросу:',
      reading: 'Читает',
      read: 'Прочитано:',
      writing: 'Записывает',
      wrote: 'Записано:',
      fetching: 'Получает',
      fetched: 'Получено:',
      viewing: 'Просматривает',
      viewed: 'Просмотрено:',
      checking: 'Проверяет',
      checked: 'Проверено:',
      creating: 'Создаёт',
      created: 'Создано:',
      updating: 'Обновляет',
      updated: 'Обновлено:',
      deleting: 'Удаляет',
      deleted: 'Удалено:',
      opening: 'Открывает',
      opened: 'Открыто:',
      listing: 'Получает список:',
      listed: 'Получен список:',
      finding: 'Ищет',
      found: 'Найдено:',
      calling: 'Вызывает',
      called: 'Вызвано:',
      invoking: 'Вызывает',
      invoked: 'Вызвано:',
      executing: 'Выполняет',
      executed: 'Выполнено:',
      starting: 'Запускает',
      started: 'Запущено:'
    },
    uk: {
      running: 'Виконує',
      ran: 'Виконано:',
      analyzing: 'Аналізує',
      analyzed: 'Проаналізовано:',
      editing: 'Редагує',
      edited: 'Відредаговано:',
      exploring: 'Досліджує',
      explored: 'Досліджено:',
      searching: 'Шукає',
      searched: 'Виконано пошук:',
      reading: 'Читає',
      read: 'Прочитано:',
      writing: 'Записує',
      wrote: 'Записано:',
      fetching: 'Отримує',
      fetched: 'Отримано:',
      viewing: 'Переглядає',
      viewed: 'Переглянуто:',
      checking: 'Перевіряє',
      checked: 'Перевірено:',
      creating: 'Створює',
      created: 'Створено:',
      updating: 'Оновлює',
      updated: 'Оновлено:',
      deleting: 'Видаляє',
      deleted: 'Видалено:',
      opening: 'Відкриває',
      opened: 'Відкрито:',
      listing: 'Отримує список:',
      listed: 'Отримано список:',
      finding: 'Шукає',
      found: 'Знайдено:',
      calling: 'Викликає',
      called: 'Викликано:',
      invoking: 'Викликає',
      invoked: 'Викликано:',
      executing: 'Виконує',
      executed: 'Виконано:',
      starting: 'Запускає',
      started: 'Запущено:'
    },
    ar: {
      running: 'جارٍ تشغيل',
      ran: 'تم تشغيل',
      analyzing: 'جارٍ تحليل',
      analyzed: 'تم تحليل',
      editing: 'جارٍ تعديل',
      edited: 'تم تعديل',
      exploring: 'جارٍ استكشاف',
      explored: 'تم استكشاف',
      searching: 'جارٍ البحث في',
      searched: 'تم البحث في',
      reading: 'جارٍ قراءة',
      read: 'تمت قراءة',
      writing: 'جارٍ كتابة',
      wrote: 'تمت كتابة',
      fetching: 'جارٍ جلب',
      fetched: 'تم جلب',
      viewing: 'جارٍ عرض',
      viewed: 'تم عرض',
      checking: 'جارٍ فحص',
      checked: 'تم فحص',
      creating: 'جارٍ إنشاء',
      created: 'تم إنشاء',
      updating: 'جارٍ تحديث',
      updated: 'تم تحديث',
      deleting: 'جارٍ حذف',
      deleted: 'تم حذف',
      opening: 'جارٍ فتح',
      opened: 'تم فتح',
      listing: 'جارٍ سرد',
      listed: 'تم سرد',
      finding: 'جارٍ البحث عن',
      found: 'تم العثور على',
      calling: 'جارٍ استدعاء',
      called: 'تم استدعاء',
      invoking: 'جارٍ استدعاء',
      invoked: 'تم استدعاء',
      executing: 'جارٍ تنفيذ',
      executed: 'تم تنفيذ',
      starting: 'جارٍ بدء',
      started: 'تم بدء'
    },
    hi: {
      running: 'चला रहा है:',
      ran: 'चलाया गया:',
      analyzing: 'विश्लेषण कर रहा है:',
      analyzed: 'विश्लेषित:',
      editing: 'संपादित कर रहा है:',
      edited: 'संपादित:',
      exploring: 'खोजबीन कर रहा है:',
      explored: 'खोजा गया:',
      searching: 'खोज रहा है:',
      searched: 'खोजा गया:',
      reading: 'पढ़ रहा है:',
      read: 'पढ़ा गया:',
      writing: 'लिख रहा है:',
      wrote: 'लिखा गया:',
      fetching: 'प्राप्त कर रहा है:',
      fetched: 'प्राप्त:',
      viewing: 'देख रहा है:',
      viewed: 'देखा गया:',
      checking: 'जांच रहा है:',
      checked: 'जांचा गया:',
      creating: 'बना रहा है:',
      created: 'बनाया गया:',
      updating: 'अपडेट कर रहा है:',
      updated: 'अपडेट किया गया:',
      deleting: 'हटा रहा है:',
      deleted: 'हटाया गया:',
      opening: 'खोल रहा है:',
      opened: 'खोला गया:',
      listing: 'सूची बना रहा है:',
      listed: 'सूचीबद्ध:',
      finding: 'ढूंढ रहा है:',
      found: 'मिला:',
      calling: 'कॉल कर रहा है:',
      called: 'कॉल किया गया:',
      invoking: 'लागू कर रहा है:',
      invoked: 'लागू किया गया:',
      executing: 'निष्पादित कर रहा है:',
      executed: 'निष्पादित:',
      starting: 'शुरू कर रहा है:',
      started: 'शुरू किया गया:'
    },
    id: {
      running: 'Menjalankan',
      ran: 'Menjalankan',
      analyzing: 'Menganalisis',
      analyzed: 'Menganalisis',
      editing: 'Mengedit',
      edited: 'Mengedit',
      exploring: 'Menjelajahi',
      explored: 'Menjelajahi',
      searching: 'Mencari',
      searched: 'Mencari',
      reading: 'Membaca',
      read: 'Membaca',
      writing: 'Menulis',
      wrote: 'Menulis',
      fetching: 'Mengambil',
      fetched: 'Mengambil',
      viewing: 'Melihat',
      viewed: 'Melihat',
      checking: 'Memeriksa',
      checked: 'Memeriksa',
      creating: 'Membuat',
      created: 'Membuat',
      updating: 'Memperbarui',
      updated: 'Memperbarui',
      deleting: 'Menghapus',
      deleted: 'Menghapus',
      opening: 'Membuka',
      opened: 'Membuka',
      listing: 'Mendaftar',
      listed: 'Mendaftar',
      finding: 'Mencari',
      found: 'Menemukan',
      calling: 'Memanggil',
      called: 'Memanggil',
      invoking: 'Memanggil',
      invoked: 'Memanggil',
      executing: 'Mengeksekusi',
      executed: 'Mengeksekusi',
      starting: 'Memulai',
      started: 'Memulai'
    },
    vi: {
      running: 'Đang chạy',
      ran: 'Đã chạy',
      analyzing: 'Đang phân tích',
      analyzed: 'Đã phân tích',
      editing: 'Đang chỉnh sửa',
      edited: 'Đã chỉnh sửa',
      exploring: 'Đang khám phá',
      explored: 'Đã khám phá',
      searching: 'Đang tìm kiếm',
      searched: 'Đã tìm kiếm',
      reading: 'Đang đọc',
      read: 'Đã đọc',
      writing: 'Đang ghi',
      wrote: 'Đã ghi',
      fetching: 'Đang tải',
      fetched: 'Đã tải',
      viewing: 'Đang xem',
      viewed: 'Đã xem',
      checking: 'Đang kiểm tra',
      checked: 'Đã kiểm tra',
      creating: 'Đang tạo',
      created: 'Đã tạo',
      updating: 'Đang cập nhật',
      updated: 'Đã cập nhật',
      deleting: 'Đang xóa',
      deleted: 'Đã xóa',
      opening: 'Đang mở',
      opened: 'Đã mở',
      listing: 'Đang liệt kê',
      listed: 'Đã liệt kê',
      finding: 'Đang tìm',
      found: 'Đã tìm thấy',
      calling: 'Đang gọi',
      called: 'Đã gọi',
      invoking: 'Đang gọi',
      invoked: 'Đã gọi',
      executing: 'Đang thực thi',
      executed: 'Đã thực thi',
      starting: 'Đang khởi chạy',
      started: 'Đã khởi chạy'
    },
    th: {
      running: 'กำลังรัน',
      ran: 'รันแล้ว',
      analyzing: 'กำลังวิเคราะห์',
      analyzed: 'วิเคราะห์แล้ว',
      editing: 'กำลังแก้ไข',
      edited: 'แก้ไขแล้ว',
      exploring: 'กำลังสำรวจ',
      explored: 'สำรวจแล้ว',
      searching: 'กำลังค้นหา',
      searched: 'ค้นหาแล้ว',
      reading: 'กำลังอ่าน',
      read: 'อ่านแล้ว',
      writing: 'กำลังเขียน',
      wrote: 'เขียนแล้ว',
      fetching: 'กำลังดึงข้อมูล',
      fetched: 'ดึงข้อมูลแล้ว',
      viewing: 'กำลังดู',
      viewed: 'ดูแล้ว',
      checking: 'กำลังตรวจสอบ',
      checked: 'ตรวจสอบแล้ว',
      creating: 'กำลังสร้าง',
      created: 'สร้างแล้ว',
      updating: 'กำลังอัปเดต',
      updated: 'อัปเดตแล้ว',
      deleting: 'กำลังลบ',
      deleted: 'ลบแล้ว',
      opening: 'กำลังเปิด',
      opened: 'เปิดแล้ว',
      listing: 'กำลังแสดงรายการ',
      listed: 'แสดงรายการแล้ว',
      finding: 'กำลังค้นหา',
      found: 'พบแล้ว',
      calling: 'กำลังเรียกใช้',
      called: 'เรียกใช้แล้ว',
      invoking: 'กำลังเรียกใช้',
      invoked: 'เรียกใช้แล้ว',
      executing: 'กำลังดำเนินการ',
      executed: 'ดำเนินการแล้ว',
      starting: 'กำลังเริ่ม',
      started: 'เริ่มแล้ว'
    },
    tr: {
      running: 'Çalıştırılıyor:',
      ran: 'Çalıştırıldı:',
      analyzing: 'Analiz ediliyor:',
      analyzed: 'Analiz edildi:',
      editing: 'Düzenleniyor:',
      edited: 'Düzenlendi:',
      exploring: 'İnceleniyor:',
      explored: 'İncelendi:',
      searching: 'Aranıyor:',
      searched: 'Arandı:',
      reading: 'Okunuyor:',
      read: 'Okundu:',
      writing: 'Yazılıyor:',
      wrote: 'Yazıldı:',
      fetching: 'Alınıyor:',
      fetched: 'Alındı:',
      viewing: 'Görüntüleniyor:',
      viewed: 'Görüntülendi:',
      checking: 'Kontrol ediliyor:',
      checked: 'Kontrol edildi:',
      creating: 'Oluşturuluyor:',
      created: 'Oluşturuldu:',
      updating: 'Güncelleniyor:',
      updated: 'Güncellendi:',
      deleting: 'Siliniyor:',
      deleted: 'Silindi:',
      opening: 'Açılıyor:',
      opened: 'Açıldı:',
      listing: 'Listeleniyor:',
      listed: 'Listelendi:',
      finding: 'Bulunuyor:',
      found: 'Bulundu:',
      calling: 'Çağrılıyor:',
      called: 'Çağrıldı:',
      invoking: 'Çağrılıyor:',
      invoked: 'Çağrıldı:',
      executing: 'Yürütülüyor:',
      executed: 'Yürütüldü:',
      starting: 'Başlatılıyor:',
      started: 'Başlatıldı:'
    },
    nl: {
      running: 'Uitvoeren:',
      ran: 'Uitgevoerd:',
      analyzing: 'Analyseren:',
      analyzed: 'Geanalyseerd:',
      editing: 'Bewerken:',
      edited: 'Bewerkt:',
      exploring: 'Verkennen:',
      explored: 'Verkend:',
      searching: 'Zoeken:',
      searched: 'Doorzocht:',
      reading: 'Lezen:',
      read: 'Gelezen:',
      writing: 'Schrijven:',
      wrote: 'Geschreven:',
      fetching: 'Ophalen:',
      fetched: 'Opgehaald:',
      viewing: 'Bekijken:',
      viewed: 'Bekeken:',
      checking: 'Controleren:',
      checked: 'Gecontroleerd:',
      creating: 'Aanmaken:',
      created: 'Aangemaakt:',
      updating: 'Bijwerken:',
      updated: 'Bijgewerkt:',
      deleting: 'Verwijderen:',
      deleted: 'Verwijderd:',
      opening: 'Openen:',
      opened: 'Geopend:',
      listing: 'Oplijsten:',
      listed: 'Opgelijst:',
      finding: 'Zoeken:',
      found: 'Gevonden:',
      calling: 'Aanroepen:',
      called: 'Aangeroepen:',
      invoking: 'Aanroepen:',
      invoked: 'Aangeroepen:',
      executing: 'Uitvoeren:',
      executed: 'Uitgevoerd:',
      starting: 'Starten:',
      started: 'Gestart:'
    },
    pl: {
      running: 'Uruchamianie:',
      ran: 'Uruchomiono:',
      analyzing: 'Analizowanie:',
      analyzed: 'Przeanalizowano:',
      editing: 'Edytowanie:',
      edited: 'Edytowano:',
      exploring: 'Przeglądanie:',
      explored: 'Przejrzano:',
      searching: 'Wyszukiwanie:',
      searched: 'Wyszukano:',
      reading: 'Odczytywanie:',
      read: 'Odczytano:',
      writing: 'Zapisywanie:',
      wrote: 'Zapisano:',
      fetching: 'Pobieranie:',
      fetched: 'Pobrano:',
      viewing: 'Wyświetlanie:',
      viewed: 'Wyświetlono:',
      checking: 'Sprawdzanie:',
      checked: 'Sprawdzono:',
      creating: 'Tworzenie:',
      created: 'Utworzono:',
      updating: 'Aktualizowanie:',
      updated: 'Zaktualizowano:',
      deleting: 'Usuwanie:',
      deleted: 'Usunięto:',
      opening: 'Otwieranie:',
      opened: 'Otwarto:',
      listing: 'Listowanie:',
      listed: 'Wylistowano:',
      finding: 'Szukanie:',
      found: 'Znaleziono:',
      calling: 'Wywoływanie:',
      called: 'Wywołano:',
      invoking: 'Wywoływanie:',
      invoked: 'Wywołano:',
      executing: 'Wykonywanie:',
      executed: 'Wykonano:',
      starting: 'Uruchamianie:',
      started: 'Uruchomiono:'
    },
    'nb-NO': {
      running: 'Kjører',
      ran: 'Kjørte',
      analyzing: 'Analyserer',
      analyzed: 'Analyserte',
      editing: 'Redigerer',
      edited: 'Redigerte',
      exploring: 'Utforsker',
      explored: 'Utforsket',
      searching: 'Søker i',
      searched: 'Søkte i',
      reading: 'Leser',
      read: 'Leste',
      writing: 'Skriver',
      wrote: 'Skrev',
      fetching: 'Henter',
      fetched: 'Hentet',
      viewing: 'Viser',
      viewed: 'Viste',
      checking: 'Sjekker',
      checked: 'Sjekket',
      creating: 'Oppretter',
      created: 'Opprettet',
      updating: 'Oppdaterer',
      updated: 'Oppdaterte',
      deleting: 'Sletter',
      deleted: 'Slettet',
      opening: 'Åpner',
      opened: 'Åpnet',
      listing: 'Lister opp',
      listed: 'Listet opp',
      finding: 'Finner',
      found: 'Fant',
      calling: 'Kaller',
      called: 'Kalte',
      invoking: 'Kaller',
      invoked: 'Kalte',
      executing: 'Kjører',
      executed: 'Kjørte',
      starting: 'Starter',
      started: 'Startet'
    },
    bn: {
      running: 'চালানো হচ্ছে:',
      ran: 'চালানো হয়েছে:',
      analyzing: 'বিশ্লেষণ করা হচ্ছে:',
      analyzed: 'বিশ্লেষণ করা হয়েছে:',
      editing: 'সম্পাদনা করা হচ্ছে:',
      edited: 'সম্পাদিত:',
      exploring: 'অনুসন্ধান করা হচ্ছে:',
      explored: 'অনুসন্ধান সম্পন্ন:',
      searching: 'খোঁজা হচ্ছে:',
      searched: 'খোঁজা হয়েছে:',
      reading: 'পড়া হচ্ছে:',
      read: 'পড়া হয়েছে:',
      writing: 'লেখা হচ্ছে:',
      wrote: 'লেখা হয়েছে:',
      fetching: 'আনা হচ্ছে:',
      fetched: 'আনা হয়েছে:',
      viewing: 'দেখা হচ্ছে:',
      viewed: 'দেখা হয়েছে:',
      checking: 'যাচাই করা হচ্ছে:',
      checked: 'যাচাই করা হয়েছে:',
      creating: 'তৈরি করা হচ্ছে:',
      created: 'তৈরি করা হয়েছে:',
      updating: 'আপডেট করা হচ্ছে:',
      updated: 'আপডেট করা হয়েছে:',
      deleting: 'মুছে ফেলা হচ্ছে:',
      deleted: 'মুছে ফেলা হয়েছে:',
      opening: 'খোলা হচ্ছে:',
      opened: 'খোলা হয়েছে:',
      listing: 'তালিকা দেখা হচ্ছে:',
      listed: 'তালিকাভুক্ত:',
      finding: 'খুঁজে দেখা হচ্ছে:',
      found: 'পাওয়া গেছে:',
      calling: 'কল করা হচ্ছে:',
      called: 'কল করা হয়েছে:',
      invoking: 'আহ্বান করা হচ্ছে:',
      invoked: 'আহ্বান করা হয়েছে:',
      executing: 'নির্বাহ করা হচ্ছে:',
      executed: 'নির্বাহ করা হয়েছে:',
      starting: 'শুরু করা হচ্ছে:',
      started: 'শুরু হয়েছে:'
    },
    cs: {
      running: 'Spouští:',
      ran: 'Spuštěno:',
      analyzing: 'Analyzuje:',
      analyzed: 'Analyzováno:',
      editing: 'Upravuje:',
      edited: 'Upraveno:',
      exploring: 'Prozkoumává:',
      explored: 'Prozkoumáno:',
      searching: 'Prohledává:',
      searched: 'Prohledáno:',
      reading: 'Čte:',
      read: 'Přečteno:',
      writing: 'Zapisuje:',
      wrote: 'Zapsáno:',
      fetching: 'Načítá:',
      fetched: 'Načteno:',
      viewing: 'Zobrazuje:',
      viewed: 'Zobrazeno:',
      checking: 'Kontroluje:',
      checked: 'Zkontrolováno:',
      creating: 'Vytváří:',
      created: 'Vytvořeno:',
      updating: 'Aktualizuje:',
      updated: 'Aktualizováno:',
      deleting: 'Maže:',
      deleted: 'Smazáno:',
      opening: 'Otevírá:',
      opened: 'Otevřeno:',
      listing: 'Vypisuje:',
      listed: 'Vypsáno:',
      finding: 'Hledá:',
      found: 'Nalezeno:',
      calling: 'Volá:',
      called: 'Zavoláno:',
      invoking: 'Volá:',
      invoked: 'Zavoláno:',
      executing: 'Provádí:',
      executed: 'Provedeno:',
      starting: 'Spouští:',
      started: 'Spuštěno:'
    },
    fi: {
      running: 'Suoritetaan:',
      ran: 'Suoritettu:',
      analyzing: 'Analysoidaan:',
      analyzed: 'Analysoitu:',
      editing: 'Muokataan:',
      edited: 'Muokattu:',
      exploring: 'Tutkitaan:',
      explored: 'Tutkittu:',
      searching: 'Haetaan:',
      searched: 'Haettu:',
      reading: 'Luetaan:',
      read: 'Luettu:',
      writing: 'Kirjoitetaan:',
      wrote: 'Kirjoitettu:',
      fetching: 'Noudetaan:',
      fetched: 'Noudettu:',
      viewing: 'Tarkastellaan:',
      viewed: 'Tarkasteltu:',
      checking: 'Tarkistetaan:',
      checked: 'Tarkistettu:',
      creating: 'Luodaan:',
      created: 'Luotu:',
      updating: 'Päivitetään:',
      updated: 'Päivitetty:',
      deleting: 'Poistetaan:',
      deleted: 'Poistettu:',
      opening: 'Avataan:',
      opened: 'Avattu:',
      listing: 'Listataan:',
      listed: 'Listattu:',
      finding: 'Etsitään:',
      found: 'Löydetty:',
      calling: 'Kutsutaan:',
      called: 'Kutsuttu:',
      invoking: 'Kutsutaan:',
      invoked: 'Kutsuttu:',
      executing: 'Suoritetaan:',
      executed: 'Suoritettu:',
      starting: 'Käynnistetään:',
      started: 'Käynnistetty:'
    },
    fil: {
      running: 'Pinatatakbo:',
      ran: 'Pinatakbo:',
      analyzing: 'Sinusuri:',
      analyzed: 'Nasuri:',
      editing: 'Ine-edit:',
      edited: 'Na-edit:',
      exploring: 'Sinasaliksik:',
      explored: 'Nasaliksik:',
      searching: 'Hinahanap:',
      searched: 'Hinanap:',
      reading: 'Binabasa:',
      read: 'Nabasa:',
      writing: 'Isinusulat:',
      wrote: 'Naisulat:',
      fetching: 'Kinukuha:',
      fetched: 'Nakuha:',
      viewing: 'Tinitingnan:',
      viewed: 'Natingnan:',
      checking: 'Sinusuri:',
      checked: 'Nasuri:',
      creating: 'Ginagawa:',
      created: 'Nagawa:',
      updating: 'Ina-update:',
      updated: 'Na-update:',
      deleting: 'Binubura:',
      deleted: 'Nabura:',
      opening: 'Binubuksan:',
      opened: 'Nabuksan:',
      listing: 'Inililista:',
      listed: 'Nailista:',
      finding: 'Hinahanap:',
      found: 'Nahanap:',
      calling: 'Tinatawag:',
      called: 'Natawag:',
      invoking: 'Tinatawag:',
      invoked: 'Natawag:',
      executing: 'Isinasagawa:',
      executed: 'Naisagawa:',
      starting: 'Sinisimulan:',
      started: 'Sinimulan:'
    },
    kk: {
      running: 'Орындалуда:',
      ran: 'Орындалды:',
      analyzing: 'Талдануда:',
      analyzed: 'Талданды:',
      editing: 'Өңделуде:',
      edited: 'Өңделді:',
      exploring: 'Зерттелуде:',
      explored: 'Зерттелді:',
      searching: 'Ізделуде:',
      searched: 'Ізделді:',
      reading: 'Оқылуда:',
      read: 'Оқылды:',
      writing: 'Жазылуда:',
      wrote: 'Жазылды:',
      fetching: 'Алынуда:',
      fetched: 'Алынды:',
      viewing: 'Қаралуда:',
      viewed: 'Қаралды:',
      checking: 'Тексерілуде:',
      checked: 'Тексерілді:',
      creating: 'Жасалуда:',
      created: 'Жасалды:',
      updating: 'Жаңартылуда:',
      updated: 'Жаңартылды:',
      deleting: 'Жойылуда:',
      deleted: 'Жойылды:',
      opening: 'Ашылуда:',
      opened: 'Ашылды:',
      listing: 'Тізімделуде:',
      listed: 'Тізімделді:',
      finding: 'Ізделуде:',
      found: 'Табылды:',
      calling: 'Шақырылуда:',
      called: 'Шақырылды:',
      invoking: 'Шақырылуда:',
      invoked: 'Шақырылды:',
      executing: 'Орындалуда:',
      executed: 'Орындалды:',
      starting: 'Іске қосылуда:',
      started: 'Іске қосылды:'
    },
    ms: {
      running: 'Menjalankan',
      ran: 'Telah menjalankan',
      analyzing: 'Menganalisis',
      analyzed: 'Telah menganalisis',
      editing: 'Menyunting',
      edited: 'Telah menyunting',
      exploring: 'Meneroka',
      explored: 'Telah meneroka',
      searching: 'Mencari',
      searched: 'Telah mencari',
      reading: 'Membaca',
      read: 'Telah membaca',
      writing: 'Menulis',
      wrote: 'Telah menulis',
      fetching: 'Mendapatkan',
      fetched: 'Telah mendapatkan',
      viewing: 'Melihat',
      viewed: 'Telah melihat',
      checking: 'Menyemak',
      checked: 'Telah menyemak',
      creating: 'Mencipta',
      created: 'Telah mencipta',
      updating: 'Mengemas kini',
      updated: 'Telah mengemas kini',
      deleting: 'Memadam',
      deleted: 'Telah memadam',
      opening: 'Membuka',
      opened: 'Telah membuka',
      listing: 'Menyenaraikan',
      listed: 'Telah menyenaraikan',
      finding: 'Mencari',
      found: 'Menemui',
      calling: 'Memanggil',
      called: 'Telah memanggil',
      invoking: 'Memanggil',
      invoked: 'Telah memanggil',
      executing: 'Melaksanakan',
      executed: 'Telah melaksanakan',
      starting: 'Memulakan',
      started: 'Telah memulakan'
    },
    ro: {
      running: 'Se rulează:',
      ran: 'Rulat:',
      analyzing: 'Se analizează:',
      analyzed: 'Analizat:',
      editing: 'Se editează:',
      edited: 'Editat:',
      exploring: 'Se explorează:',
      explored: 'Explorat:',
      searching: 'Se caută:',
      searched: 'Căutat:',
      reading: 'Se citește:',
      read: 'Citit:',
      writing: 'Se scrie:',
      wrote: 'Scris:',
      fetching: 'Se preia:',
      fetched: 'Preluat:',
      viewing: 'Se vizualizează:',
      viewed: 'Vizualizat:',
      checking: 'Se verifică:',
      checked: 'Verificat:',
      creating: 'Se creează:',
      created: 'Creat:',
      updating: 'Se actualizează:',
      updated: 'Actualizat:',
      deleting: 'Se șterge:',
      deleted: 'Șters:',
      opening: 'Se deschide:',
      opened: 'Deschis:',
      listing: 'Se listează:',
      listed: 'Listat:',
      finding: 'Se caută:',
      found: 'Găsit:',
      calling: 'Se apelează:',
      called: 'Apelat:',
      invoking: 'Se invocă:',
      invoked: 'Invocat:',
      executing: 'Se execută:',
      executed: 'Executat:',
      starting: 'Se pornește:',
      started: 'Pornit:'
    },
    si: {
      running: 'ධාවනය වෙමින්:',
      ran: 'ධාවනය කළේය:',
      analyzing: 'විශ්ලේෂණය වෙමින්:',
      analyzed: 'විශ්ලේෂණය කළේය:',
      editing: 'සංස්කරණය වෙමින්:',
      edited: 'සංස්කරණය කළේය:',
      exploring: 'ගවේෂණය වෙමින්:',
      explored: 'ගවේෂණය කළේය:',
      searching: 'සොයමින්:',
      searched: 'සෙවුවේය:',
      reading: 'කියවමින්:',
      read: 'කියෙවුවේය:',
      writing: 'ලියමින්:',
      wrote: 'ලිවුවේය:',
      fetching: 'ලබා ගනිමින්:',
      fetched: 'ලබා ගත්තේය:',
      viewing: 'බලමින්:',
      viewed: 'බැලුවේය:',
      checking: 'පරීක්ෂා කරමින්:',
      checked: 'පරීක්ෂා කළේය:',
      creating: 'සාදමින්:',
      created: 'සෑදුවේය:',
      updating: 'යාවත්කාලීන කරමින්:',
      updated: 'යාවත්කාලීන කළේය:',
      deleting: 'මකමින්:',
      deleted: 'මැකුවේය:',
      opening: 'විවෘත කරමින්:',
      opened: 'විවෘත කළේය:',
      listing: 'ලැයිස්තුගත කරමින්:',
      listed: 'ලැයිස්තුගත කළේය:',
      finding: 'සොයමින්:',
      found: 'හමු විය:',
      calling: 'අමතමින්:',
      called: 'ඇමතුවේය:',
      invoking: 'ක්‍රියාත්මක කරමින්:',
      invoked: 'ක්‍රියාත්මක කළේය:',
      executing: 'ක්‍රියාත්මක කරමින්:',
      executed: 'ක්‍රියාත්මක කළේය:',
      starting: 'ආරම්භ කරමින්:',
      started: 'ආරම්භ කළේය:'
    },
    sv: {
      running: 'Kör',
      ran: 'Körde',
      analyzing: 'Analyserar',
      analyzed: 'Analyserade',
      editing: 'Redigerar',
      edited: 'Redigerade',
      exploring: 'Utforskar',
      explored: 'Utforskade',
      searching: 'Söker i',
      searched: 'Sökte i',
      reading: 'Läser',
      read: 'Läste',
      writing: 'Skriver',
      wrote: 'Skrev',
      fetching: 'Hämtar',
      fetched: 'Hämtade',
      viewing: 'Visar',
      viewed: 'Visade',
      checking: 'Kontrollerar',
      checked: 'Kontrollerade',
      creating: 'Skapar',
      created: 'Skapade',
      updating: 'Uppdaterar',
      updated: 'Uppdaterade',
      deleting: 'Tar bort',
      deleted: 'Tog bort',
      opening: 'Öppnar',
      opened: 'Öppnade',
      listing: 'Listar',
      listed: 'Listade',
      finding: 'Hittar',
      found: 'Hittade',
      calling: 'Anropar',
      called: 'Anropade',
      invoking: 'Anropar',
      invoked: 'Anropade',
      executing: 'Kör',
      executed: 'Körde',
      starting: 'Startar',
      started: 'Startade'
    },
    uz: {
      running: 'Ishga tushirilmoqda:',
      ran: 'Bajarildi:',
      analyzing: 'Tahlil qilinmoqda:',
      analyzed: 'Tahlil qilindi:',
      editing: 'Tahrirlanmoqda:',
      edited: 'Tahrirlandi:',
      exploring: 'O‘rganilmoqda:',
      explored: 'O‘rganildi:',
      searching: 'Qidirilmoqda:',
      searched: 'Qidirildi:',
      reading: 'O‘qilmoqda:',
      read: 'O‘qildi:',
      writing: 'Yozilmoqda:',
      wrote: 'Yozildi:',
      fetching: 'Olinmoqda:',
      fetched: 'Olindi:',
      viewing: 'Ko‘rilmoqda:',
      viewed: 'Ko‘rildi:',
      checking: 'Tekshirilmoqda:',
      checked: 'Tekshirildi:',
      creating: 'Yaratilmoqda:',
      created: 'Yaratildi:',
      updating: 'Yangilanmoqda:',
      updated: 'Yangilandi:',
      deleting: 'O‘chirilmoqda:',
      deleted: 'O‘chirildi:',
      opening: 'Ochilmoqda:',
      opened: 'Ochildi:',
      listing: 'Ro‘yxatlanmoqda:',
      listed: 'Ro‘yxatlandi:',
      finding: 'Izlanmoqda:',
      found: 'Topildi:',
      calling: 'Chaqirilmoqda:',
      called: 'Chaqirildi:',
      invoking: 'Chaqirilmoqda:',
      invoked: 'Chaqirildi:',
      executing: 'Bajarilmoqda:',
      executed: 'Bajarildi:',
      starting: 'Boshlanmoqda:',
      started: 'Boshlandi:'
    }
  };

  const ACTION_VERBS_PATTERN = Object.keys(ACTION_PREFIX_MAP['zh-CN'])
    .sort((a, b) => b.length - a.length)
    .join('|');

  const SINGLE_ACTION_LINE_RE = new RegExp(
    `^(${ACTION_VERBS_PATTERN})\\s+(.+?)(\\s*[›>⌄v])?$`,
    'i'
  );
  const BARE_ACTION_LABEL_RE = new RegExp(`^(${ACTION_VERBS_PATTERN})(\\s*[›>⌄v])?$`, 'i');

  const FIXED_SUMMARY_CLAUSE_MAP = {
    'zh-CN': {
      'explored files': '已探索文件',
      'explored codebase': '已探索代码库',
      'ran command': '运行命令',
      'ran commands': '运行命令',
      'ran background command': '运行后台命令',
      'running command': '正在运行命令',
      'edited file': '编辑文件',
      'edited files': '编辑文件',
      'searched files': '搜索文件',
      'searched codebase': '搜索代码库',
      'read file': '读取文件',
      'read files': '读取文件',
      'viewed file': '查看文件',
      'viewed files': '查看文件',
      'analyzed file': '分析文件',
      'analyzed files': '分析文件',
      'wrote file': '写入文件',
      'wrote files': '写入文件',
      'created file': '创建文件',
      'created files': '创建文件',
      'updated file': '更新文件',
      'updated files': '更新文件',
      'deleted file': '删除文件',
      'deleted files': '删除文件',
      'listed files': '列出文件',
      'checked status': '检查状态'
    },
    'zh-TW': {
      'explored files': '已探索檔案',
      'explored codebase': '已探索程式碼庫',
      'ran command': '執行命令',
      'ran commands': '執行命令',
      'ran background command': '執行背景命令',
      'running command': '正在執行命令',
      'edited file': '編輯檔案',
      'edited files': '編輯檔案',
      'searched files': '搜尋檔案',
      'searched codebase': '搜尋程式碼庫',
      'read file': '讀取檔案',
      'read files': '讀取檔案',
      'viewed file': '檢視檔案',
      'viewed files': '檢視檔案',
      'analyzed file': '分析檔案',
      'analyzed files': '分析檔案',
      'wrote file': '寫入檔案',
      'wrote files': '寫入檔案',
      'created file': '建立檔案',
      'created files': '建立檔案',
      'updated file': '更新檔案',
      'updated files': '更新檔案',
      'deleted file': '刪除檔案',
      'deleted files': '刪除檔案',
      'listed files': '列出檔案',
      'checked status': '檢查狀態'
    },
    ja: {
      'explored files': 'ファイルを探索',
      'explored codebase': 'コードベースを探索',
      'ran command': 'コマンドを実行',
      'ran commands': 'コマンドを実行',
      'ran background command': 'バックグラウンドコマンドを実行',
      'running command': 'コマンドを実行中',
      'edited file': 'ファイルを編集',
      'edited files': 'ファイルを編集',
      'searched files': 'ファイルを検索',
      'searched codebase': 'コードベースを検索',
      'read file': 'ファイルを読み込み',
      'read files': 'ファイルを読み込み',
      'viewed file': 'ファイルを確認',
      'viewed files': 'ファイルを確認',
      'analyzed file': 'ファイルを分析',
      'analyzed files': 'ファイルを分析',
      'wrote file': 'ファイルに書き込み',
      'wrote files': 'ファイルに書き込み',
      'created file': 'ファイルを作成',
      'created files': 'ファイルを作成',
      'updated file': 'ファイルを更新',
      'updated files': 'ファイルを更新',
      'deleted file': 'ファイルを削除',
      'deleted files': 'ファイルを削除',
      'listed files': 'ファイル一覧を取得',
      'checked status': '状態を確認'
    },
    ko: {
      'explored files': '파일 탐색됨',
      'explored codebase': '코드베이스 탐색됨',
      'ran command': '명령 실행됨',
      'ran commands': '명령 실행됨',
      'ran background command': '백그라운드 명령 실행됨',
      'running command': '명령 실행 중',
      'edited file': '파일 편집됨',
      'edited files': '파일 편집됨',
      'searched files': '파일 검색됨',
      'searched codebase': '코드베이스 검색됨',
      'read file': '파일 읽음',
      'read files': '파일 읽음',
      'viewed file': '파일 확인됨',
      'viewed files': '파일 확인됨',
      'analyzed file': '파일 분석됨',
      'analyzed files': '파일 분석됨',
      'wrote file': '파일 작성됨',
      'wrote files': '파일 작성됨',
      'created file': '파일 생성됨',
      'created files': '파일 생성됨',
      'updated file': '파일 업데이트됨',
      'updated files': '파일 업데이트됨',
      'deleted file': '파일 삭제됨',
      'deleted files': '파일 삭제됨',
      'listed files': '파일 목록 조회됨',
      'checked status': '상태 확인됨'
    },
    es: {
      'explored files': 'archivos explorados',
      'explored codebase': 'código base explorado',
      'ran command': 'comando ejecutado',
      'ran commands': 'comandos ejecutados',
      'ran background command': 'comando en segundo plano ejecutado',
      'running command': 'ejecutando comando',
      'edited file': 'archivo editado',
      'edited files': 'archivos editados',
      'searched files': 'archivos buscados',
      'searched codebase': 'código base buscado',
      'read file': 'archivo leído',
      'read files': 'archivos leídos',
      'viewed file': 'archivo consultado',
      'viewed files': 'archivos consultados',
      'analyzed file': 'archivo analizado',
      'analyzed files': 'archivos analizados',
      'wrote file': 'archivo escrito',
      'wrote files': 'archivos escritos',
      'created file': 'archivo creado',
      'created files': 'archivos creados',
      'updated file': 'archivo actualizado',
      'updated files': 'archivos actualizados',
      'deleted file': 'archivo eliminado',
      'deleted files': 'archivos eliminados',
      'listed files': 'archivos listados',
      'checked status': 'estado comprobado'
    },
    'es-419': {
      'explored files': 'archivos explorados',
      'explored codebase': 'base de código explorada',
      'ran command': 'comando ejecutado',
      'ran commands': 'comandos ejecutados',
      'ran background command': 'comando en segundo plano ejecutado',
      'running command': 'ejecutando comando',
      'edited file': 'archivo editado',
      'edited files': 'archivos editados',
      'searched files': 'archivos buscados',
      'searched codebase': 'base de código buscada',
      'read file': 'archivo leído',
      'read files': 'archivos leídos',
      'viewed file': 'archivo visto',
      'viewed files': 'archivos vistos',
      'analyzed file': 'archivo analizado',
      'analyzed files': 'archivos analizados',
      'wrote file': 'archivo escrito',
      'wrote files': 'archivos escritos',
      'created file': 'archivo creado',
      'created files': 'archivos creados',
      'updated file': 'archivo actualizado',
      'updated files': 'archivos actualizados',
      'deleted file': 'archivo eliminado',
      'deleted files': 'archivos eliminados',
      'listed files': 'archivos listados',
      'checked status': 'estado verificado'
    },
    fr: {
      'explored files': 'fichiers explorés',
      'explored codebase': 'base de code explorée',
      'ran command': 'commande exécutée',
      'ran commands': 'commandes exécutées',
      'ran background command': 'commande en arrière-plan exécutée',
      'running command': 'exécution de la commande',
      'edited file': 'fichier modifié',
      'edited files': 'fichiers modifiés',
      'searched files': 'fichiers recherchés',
      'searched codebase': 'base de code parcourue',
      'read file': 'fichier lu',
      'read files': 'fichiers lus',
      'viewed file': 'fichier consulté',
      'viewed files': 'fichiers consultés',
      'analyzed file': 'fichier analysé',
      'analyzed files': 'fichiers analysés',
      'wrote file': 'fichier écrit',
      'wrote files': 'fichiers écrits',
      'created file': 'fichier créé',
      'created files': 'fichiers créés',
      'updated file': 'fichier mis à jour',
      'updated files': 'fichiers mis à jour',
      'deleted file': 'fichier supprimé',
      'deleted files': 'fichiers supprimés',
      'listed files': 'fichiers listés',
      'checked status': 'statut vérifié'
    },
    de: {
      'explored files': 'Dateien erkundet',
      'explored codebase': 'Codebasis erkundet',
      'ran command': 'Befehl ausgeführt',
      'ran commands': 'Befehle ausgeführt',
      'ran background command': 'Hintergrundbefehl ausgeführt',
      'running command': 'Befehl wird ausgeführt',
      'edited file': 'Datei bearbeitet',
      'edited files': 'Dateien bearbeitet',
      'searched files': 'Dateien durchsucht',
      'searched codebase': 'Codebasis durchsucht',
      'read file': 'Datei gelesen',
      'read files': 'Dateien gelesen',
      'viewed file': 'Datei angesehen',
      'viewed files': 'Dateien angesehen',
      'analyzed file': 'Datei analysiert',
      'analyzed files': 'Dateien analysiert',
      'wrote file': 'Datei geschrieben',
      'wrote files': 'Dateien geschrieben',
      'created file': 'Datei erstellt',
      'created files': 'Dateien erstellt',
      'updated file': 'Datei aktualisiert',
      'updated files': 'Dateien aktualisiert',
      'deleted file': 'Datei gelöscht',
      'deleted files': 'Dateien gelöscht',
      'listed files': 'Dateien aufgelistet',
      'checked status': 'Status geprüft'
    },
    'pt-BR': {
      'explored files': 'arquivos explorados',
      'explored codebase': 'base de código explorada',
      'ran command': 'comando executado',
      'ran commands': 'comandos executados',
      'ran background command': 'comando em segundo plano executado',
      'running command': 'executando comando',
      'edited file': 'arquivo editado',
      'edited files': 'arquivos editados',
      'searched files': 'arquivos pesquisados',
      'searched codebase': 'base de código pesquisada',
      'read file': 'arquivo lido',
      'read files': 'arquivos lidos',
      'viewed file': 'arquivo visualizado',
      'viewed files': 'arquivos visualizados',
      'analyzed file': 'arquivo analisado',
      'analyzed files': 'arquivos analisados',
      'wrote file': 'arquivo gravado',
      'wrote files': 'arquivos gravados',
      'created file': 'arquivo criado',
      'created files': 'arquivos criados',
      'updated file': 'arquivo atualizado',
      'updated files': 'arquivos atualizados',
      'deleted file': 'arquivo excluído',
      'deleted files': 'arquivos excluídos',
      'listed files': 'arquivos listados',
      'checked status': 'status verificado'
    },
    it: {
      'explored files': 'file esplorati',
      'explored codebase': 'codebase esplorata',
      'ran command': 'comando eseguito',
      'ran commands': 'comandi eseguiti',
      'ran background command': 'comando in background eseguito',
      'running command': 'esecuzione comando',
      'edited file': 'file modificato',
      'edited files': 'file modificati',
      'searched files': 'file cercati',
      'searched codebase': 'codebase cercata',
      'read file': 'file letto',
      'read files': 'file letti',
      'viewed file': 'file visualizzato',
      'viewed files': 'file visualizzati',
      'analyzed file': 'file analizzato',
      'analyzed files': 'file analizzati',
      'wrote file': 'file scritto',
      'wrote files': 'file scritti',
      'created file': 'file creato',
      'created files': 'file creati',
      'updated file': 'file aggiornato',
      'updated files': 'file aggiornati',
      'deleted file': 'file eliminato',
      'deleted files': 'file eliminati',
      'listed files': 'file elencati',
      'checked status': 'stato verificato'
    },
    ru: {
      'explored files': 'изучены файлы',
      'explored codebase': 'изучена кодовая база',
      'ran command': 'выполнена команда',
      'ran commands': 'выполнены команды',
      'ran background command': 'выполнена фоновая команда',
      'running command': 'выполняется команда',
      'edited file': 'файл изменён',
      'edited files': 'файлы изменены',
      'searched files': 'поиск по файлам',
      'searched codebase': 'поиск по кодовой базе',
      'read file': 'файл прочитан',
      'read files': 'файлы прочитаны',
      'viewed file': 'файл просмотрен',
      'viewed files': 'файлы просмотрены',
      'analyzed file': 'файл проанализирован',
      'analyzed files': 'файлы проанализированы',
      'wrote file': 'файл записан',
      'wrote files': 'файлы записаны',
      'created file': 'файл создан',
      'created files': 'файлы созданы',
      'updated file': 'файл обновлён',
      'updated files': 'файлы обновлены',
      'deleted file': 'файл удалён',
      'deleted files': 'файлы удалены',
      'listed files': 'получен список файлов',
      'checked status': 'статус проверен'
    },
    uk: {
      'explored files': 'досліджено файли',
      'explored codebase': 'досліджено кодову базу',
      'ran command': 'виконано команду',
      'ran commands': 'виконано команди',
      'ran background command': 'виконано фонову команду',
      'running command': 'виконується команда',
      'edited file': 'файл змінено',
      'edited files': 'файли змінено',
      'searched files': 'пошук у файлах',
      'searched codebase': 'пошук у кодовій базі',
      'read file': 'файл прочитано',
      'read files': 'файли прочитано',
      'viewed file': 'файл переглянуто',
      'viewed files': 'файли переглянуто',
      'analyzed file': 'файл проаналізовано',
      'analyzed files': 'файли проаналізовано',
      'wrote file': 'файл записано',
      'wrote files': 'файли записано',
      'created file': 'файл створено',
      'created files': 'файли створено',
      'updated file': 'файл оновлено',
      'updated files': 'файли оновлено',
      'deleted file': 'файл видалено',
      'deleted files': 'файли видалено',
      'listed files': 'отримано список файлів',
      'checked status': 'статус перевірено'
    },
    ar: {
      'explored files': 'استكشف الملفات',
      'explored codebase': 'استكشف قاعدة الشيفرة',
      'ran command': 'نفّذ أمرًا',
      'ran commands': 'نفّذ أوامر',
      'ran background command': 'نفّذ أمرًا في الخلفية',
      'running command': 'جارٍ تنفيذ الأمر',
      'edited file': 'عدّل ملفًا',
      'edited files': 'عدّل ملفات',
      'searched files': 'بحث في الملفات',
      'searched codebase': 'بحث في قاعدة الشيفرة',
      'read file': 'قرأ ملفًا',
      'read files': 'قرأ ملفات',
      'viewed file': 'عرض ملفًا',
      'viewed files': 'عرض ملفات',
      'analyzed file': 'حلّل ملفًا',
      'analyzed files': 'حلّل ملفات',
      'wrote file': 'كتب ملفًا',
      'wrote files': 'كتب ملفات',
      'created file': 'أنشأ ملفًا',
      'created files': 'أنشأ ملفات',
      'updated file': 'حدّث ملفًا',
      'updated files': 'حدّث ملفات',
      'deleted file': 'حذف ملفًا',
      'deleted files': 'حذف ملفات',
      'listed files': 'سرد الملفات',
      'checked status': 'فحص الحالة'
    },
    hi: {
      'explored files': 'फ़ाइलें खोजीं',
      'explored codebase': 'कोडबेस खोजा',
      'ran command': 'कमांड चलाया',
      'ran commands': 'कमांड चलाए',
      'ran background command': 'बैकग्राउंड कमांड चलाया',
      'running command': 'कमांड चल रहा है',
      'edited file': 'फ़ाइल संपादित की',
      'edited files': 'फ़ाइलें संपादित कीं',
      'searched files': 'फ़ाइलों में खोजा',
      'searched codebase': 'कोडबेस में खोजा',
      'read file': 'फ़ाइल पढ़ी',
      'read files': 'फ़ाइलें पढ़ीं',
      'viewed file': 'फ़ाइल देखी',
      'viewed files': 'फ़ाइलें देखीं',
      'analyzed file': 'फ़ाइल का विश्लेषण किया',
      'analyzed files': 'फ़ाइलों का विश्लेषण किया',
      'wrote file': 'फ़ाइल लिखी',
      'wrote files': 'फ़ाइलें लिखीं',
      'created file': 'फ़ाइल बनाई',
      'created files': 'फ़ाइलें बनाईं',
      'updated file': 'फ़ाइल अपडेट की',
      'updated files': 'फ़ाइलें अपडेट कीं',
      'deleted file': 'फ़ाइल हटाई',
      'deleted files': 'फ़ाइलें हटाईं',
      'listed files': 'फ़ाइलें सूचीबद्ध कीं',
      'checked status': 'स्थिति जांची'
    },
    id: {
      'explored files': 'menjelajahi file',
      'explored codebase': 'menjelajahi basis kode',
      'ran command': 'menjalankan perintah',
      'ran commands': 'menjalankan perintah',
      'ran background command': 'menjalankan perintah latar belakang',
      'running command': 'sedang menjalankan perintah',
      'edited file': 'mengedit file',
      'edited files': 'mengedit file',
      'searched files': 'mencari file',
      'searched codebase': 'mencari di basis kode',
      'read file': 'membaca file',
      'read files': 'membaca file',
      'viewed file': 'melihat file',
      'viewed files': 'melihat file',
      'analyzed file': 'menganalisis file',
      'analyzed files': 'menganalisis file',
      'wrote file': 'menulis file',
      'wrote files': 'menulis file',
      'created file': 'membuat file',
      'created files': 'membuat file',
      'updated file': 'memperbarui file',
      'updated files': 'memperbarui file',
      'deleted file': 'menghapus file',
      'deleted files': 'menghapus file',
      'listed files': 'mendaftar file',
      'checked status': 'memeriksa status'
    },
    vi: {
      'explored files': 'đã khám phá tệp',
      'explored codebase': 'đã khám phá mã nguồn',
      'ran command': 'đã chạy lệnh',
      'ran commands': 'đã chạy các lệnh',
      'ran background command': 'đã chạy lệnh nền',
      'running command': 'đang chạy lệnh',
      'edited file': 'đã chỉnh sửa tệp',
      'edited files': 'đã chỉnh sửa tệp',
      'searched files': 'đã tìm kiếm tệp',
      'searched codebase': 'đã tìm kiếm mã nguồn',
      'read file': 'đã đọc tệp',
      'read files': 'đã đọc tệp',
      'viewed file': 'đã xem tệp',
      'viewed files': 'đã xem tệp',
      'analyzed file': 'đã phân tích tệp',
      'analyzed files': 'đã phân tích tệp',
      'wrote file': 'đã ghi tệp',
      'wrote files': 'đã ghi tệp',
      'created file': 'đã tạo tệp',
      'created files': 'đã tạo tệp',
      'updated file': 'đã cập nhật tệp',
      'updated files': 'đã cập nhật tệp',
      'deleted file': 'đã xóa tệp',
      'deleted files': 'đã xóa tệp',
      'listed files': 'đã liệt kê tệp',
      'checked status': 'đã kiểm tra trạng thái'
    },
    th: {
      'explored files': 'สำรวจไฟล์แล้ว',
      'explored codebase': 'สำรวจโค้ดเบสแล้ว',
      'ran command': 'รันคำสั่งแล้ว',
      'ran commands': 'รันคำสั่งแล้ว',
      'ran background command': 'รันคำสั่งเบื้องหลังแล้ว',
      'running command': 'กำลังรันคำสั่ง',
      'edited file': 'แก้ไขไฟล์แล้ว',
      'edited files': 'แก้ไขไฟล์แล้ว',
      'searched files': 'ค้นหาไฟล์แล้ว',
      'searched codebase': 'ค้นหาโค้ดเบสแล้ว',
      'read file': 'อ่านไฟล์แล้ว',
      'read files': 'อ่านไฟล์แล้ว',
      'viewed file': 'ดูไฟล์แล้ว',
      'viewed files': 'ดูไฟล์แล้ว',
      'analyzed file': 'วิเคราะห์ไฟล์แล้ว',
      'analyzed files': 'วิเคราะห์ไฟล์แล้ว',
      'wrote file': 'เขียนไฟล์แล้ว',
      'wrote files': 'เขียนไฟล์แล้ว',
      'created file': 'สร้างไฟล์แล้ว',
      'created files': 'สร้างไฟล์แล้ว',
      'updated file': 'อัปเดตไฟล์แล้ว',
      'updated files': 'อัปเดตไฟล์แล้ว',
      'deleted file': 'ลบไฟล์แล้ว',
      'deleted files': 'ลบไฟล์แล้ว',
      'listed files': 'แสดงรายการไฟล์แล้ว',
      'checked status': 'ตรวจสอบสถานะแล้ว'
    },
    tr: {
      'explored files': 'dosyalar incelendi',
      'explored codebase': 'kod tabanı incelendi',
      'ran command': 'komut çalıştırıldı',
      'ran commands': 'komutlar çalıştırıldı',
      'ran background command': 'arka plan komutu çalıştırıldı',
      'running command': 'komut çalıştırılıyor',
      'edited file': 'dosya düzenlendi',
      'edited files': 'dosyalar düzenlendi',
      'searched files': 'dosyalarda arandı',
      'searched codebase': 'kod tabanında arandı',
      'read file': 'dosya okundu',
      'read files': 'dosyalar okundu',
      'viewed file': 'dosya görüntülendi',
      'viewed files': 'dosyalar görüntülendi',
      'analyzed file': 'dosya analiz edildi',
      'analyzed files': 'dosyalar analiz edildi',
      'wrote file': 'dosya yazıldı',
      'wrote files': 'dosyalar yazıldı',
      'created file': 'dosya oluşturuldu',
      'created files': 'dosyalar oluşturuldu',
      'updated file': 'dosya güncellendi',
      'updated files': 'dosyalar güncellendi',
      'deleted file': 'dosya silindi',
      'deleted files': 'dosyalar silindi',
      'listed files': 'dosyalar listelendi',
      'checked status': 'durum kontrol edildi'
    },
    nl: {
      'explored files': 'bestanden verkend',
      'explored codebase': 'codebase verkend',
      'ran command': 'opdracht uitgevoerd',
      'ran commands': 'opdrachten uitgevoerd',
      'ran background command': 'achtergrondopdracht uitgevoerd',
      'running command': 'opdracht wordt uitgevoerd',
      'edited file': 'bestand bewerkt',
      'edited files': 'bestanden bewerkt',
      'searched files': 'bestanden doorzocht',
      'searched codebase': 'codebase doorzocht',
      'read file': 'bestand gelezen',
      'read files': 'bestanden gelezen',
      'viewed file': 'bestand bekeken',
      'viewed files': 'bestanden bekeken',
      'analyzed file': 'bestand geanalyseerd',
      'analyzed files': 'bestanden geanalyseerd',
      'wrote file': 'bestand geschreven',
      'wrote files': 'bestanden geschreven',
      'created file': 'bestand aangemaakt',
      'created files': 'bestanden aangemaakt',
      'updated file': 'bestand bijgewerkt',
      'updated files': 'bestanden bijgewerkt',
      'deleted file': 'bestand verwijderd',
      'deleted files': 'bestanden verwijderd',
      'listed files': 'bestanden opgelijst',
      'checked status': 'status gecontroleerd'
    },
    pl: {
      'explored files': 'przejrzano pliki',
      'explored codebase': 'przejrzano bazę kodu',
      'ran command': 'uruchomiono polecenie',
      'ran commands': 'uruchomiono polecenia',
      'ran background command': 'uruchomiono polecenie w tle',
      'running command': 'uruchamianie polecenia',
      'edited file': 'edytowano plik',
      'edited files': 'edytowano pliki',
      'searched files': 'przeszukano pliki',
      'searched codebase': 'przeszukano bazę kodu',
      'read file': 'odczytano plik',
      'read files': 'odczytano pliki',
      'viewed file': 'wyświetlono plik',
      'viewed files': 'wyświetlono pliki',
      'analyzed file': 'przeanalizowano plik',
      'analyzed files': 'przeanalizowano pliki',
      'wrote file': 'zapisano plik',
      'wrote files': 'zapisano pliki',
      'created file': 'utworzono plik',
      'created files': 'utworzono pliki',
      'updated file': 'zaktualizowano plik',
      'updated files': 'zaktualizowano pliki',
      'deleted file': 'usunięto plik',
      'deleted files': 'usunięto pliki',
      'listed files': 'wylistowano pliki',
      'checked status': 'sprawdzono status'
    },
    'nb-NO': {
      'explored files': 'utforsket filer',
      'explored codebase': 'utforsket kodebasen',
      'ran command': 'kjørte kommando',
      'ran commands': 'kjørte kommandoer',
      'ran background command': 'kjørte bakgrunnskommando',
      'running command': 'kjører kommando',
      'edited file': 'redigerte fil',
      'edited files': 'redigerte filer',
      'searched files': 'søkte i filer',
      'searched codebase': 'søkte i kodebasen',
      'read file': 'leste fil',
      'read files': 'leste filer',
      'viewed file': 'viste fil',
      'viewed files': 'viste filer',
      'analyzed file': 'analyserte fil',
      'analyzed files': 'analyserte filer',
      'wrote file': 'skrev fil',
      'wrote files': 'skrev filer',
      'created file': 'opprettet fil',
      'created files': 'opprettet filer',
      'updated file': 'oppdaterte fil',
      'updated files': 'oppdaterte filer',
      'deleted file': 'slettet fil',
      'deleted files': 'slettet filer',
      'listed files': 'listet opp filer',
      'checked status': 'sjekket status'
    },
    bn: {
      'explored files': 'ফাইল অন্বেষণ করেছে',
      'explored codebase': 'কোডবেস অন্বেষণ করেছে',
      'ran command': 'কমান্ড চালিয়েছে',
      'ran commands': 'কমান্ড চালিয়েছে',
      'ran background command': 'ব্যাকগ্রাউন্ড কমান্ড চালিয়েছে',
      'running command': 'কমান্ড চলছে',
      'edited file': 'ফাইল সম্পাদনা করেছে',
      'edited files': 'ফাইল সম্পাদনা করেছে',
      'searched files': 'ফাইল খুঁজেছে',
      'searched codebase': 'কোডবেস খুঁজেছে',
      'read file': 'ফাইল পড়েছে',
      'read files': 'ফাইল পড়েছে',
      'viewed file': 'ফাইল দেখেছে',
      'viewed files': 'ফাইল দেখেছে',
      'analyzed file': 'ফাইল বিশ্লেষণ করেছে',
      'analyzed files': 'ফাইল বিশ্লেষণ করেছে',
      'wrote file': 'ফাইল লিখেছে',
      'wrote files': 'ফাইল লিখেছে',
      'created file': 'ফাইল তৈরি করেছে',
      'created files': 'ফাইল তৈরি করেছে',
      'updated file': 'ফাইল আপডেট করেছে',
      'updated files': 'ফাইল আপডেট করেছে',
      'deleted file': 'ফাইল মুছে ফেলেছে',
      'deleted files': 'ফাইল মুছে ফেলেছে',
      'listed files': 'ফাইল তালিকাভুক্ত করেছে',
      'checked status': 'অবস্থা যাচাই করেছে'
    },
    cs: {
      'explored files': 'prozkoumány soubory',
      'explored codebase': 'prozkoumána kódová základna',
      'ran command': 'spuštěn příkaz',
      'ran commands': 'spuštěny příkazy',
      'ran background command': 'spuštěn příkaz na pozadí',
      'running command': 'spouští se příkaz',
      'edited file': 'upraven soubor',
      'edited files': 'upraveny soubory',
      'searched files': 'prohledány soubory',
      'searched codebase': 'prohledána kódová základna',
      'read file': 'přečten soubor',
      'read files': 'přečteny soubory',
      'viewed file': 'zobrazen soubor',
      'viewed files': 'zobrazeny soubory',
      'analyzed file': 'analyzován soubor',
      'analyzed files': 'analyzovány soubory',
      'wrote file': 'zapsán soubor',
      'wrote files': 'zapsány soubory',
      'created file': 'vytvořen soubor',
      'created files': 'vytvořeny soubory',
      'updated file': 'aktualizován soubor',
      'updated files': 'aktualizovány soubory',
      'deleted file': 'smazán soubor',
      'deleted files': 'smazány soubory',
      'listed files': 'vypsány soubory',
      'checked status': 'zkontrolován stav'
    },
    fi: {
      'explored files': 'tiedostoja tutkittu',
      'explored codebase': 'koodipohjaa tutkittu',
      'ran command': 'komento suoritettu',
      'ran commands': 'komentoja suoritettu',
      'ran background command': 'taustakomento suoritettu',
      'running command': 'suoritetaan komentoa',
      'edited file': 'tiedostoa muokattu',
      'edited files': 'tiedostoja muokattu',
      'searched files': 'tiedostoista haettu',
      'searched codebase': 'koodipohjasta haettu',
      'read file': 'tiedosto luettu',
      'read files': 'tiedostoja luettu',
      'viewed file': 'tiedosto tarkasteltu',
      'viewed files': 'tiedostoja tarkasteltu',
      'analyzed file': 'tiedosto analysoitu',
      'analyzed files': 'tiedostoja analysoitu',
      'wrote file': 'tiedosto kirjoitettu',
      'wrote files': 'tiedostoja kirjoitettu',
      'created file': 'tiedosto luotu',
      'created files': 'tiedostoja luotu',
      'updated file': 'tiedosto päivitetty',
      'updated files': 'tiedostoja päivitetty',
      'deleted file': 'tiedosto poistettu',
      'deleted files': 'tiedostoja poistettu',
      'listed files': 'tiedostot listattu',
      'checked status': 'tila tarkistettu'
    },
    fil: {
      'explored files': 'sinuri ang mga file',
      'explored codebase': 'sinuri ang codebase',
      'ran command': 'pinatakbo ang command',
      'ran commands': 'pinatakbo ang mga command',
      'ran background command': 'pinatakbo ang background command',
      'running command': 'pinatatakbo ang command',
      'edited file': 'na-edit ang file',
      'edited files': 'na-edit ang mga file',
      'searched files': 'hinanap ang mga file',
      'searched codebase': 'hinanap sa codebase',
      'read file': 'binasa ang file',
      'read files': 'binasa ang mga file',
      'viewed file': 'tiningnan ang file',
      'viewed files': 'tiningnan ang mga file',
      'analyzed file': 'sinuri ang file',
      'analyzed files': 'sinuri ang mga file',
      'wrote file': 'isinulat ang file',
      'wrote files': 'isinulat ang mga file',
      'created file': 'ginawa ang file',
      'created files': 'ginawa ang mga file',
      'updated file': 'na-update ang file',
      'updated files': 'na-update ang mga file',
      'deleted file': 'binura ang file',
      'deleted files': 'binura ang mga file',
      'listed files': 'inilista ang mga file',
      'checked status': 'sinuri ang status'
    },
    kk: {
      'explored files': 'файлдар зерттелді',
      'explored codebase': 'код базасы зерттелді',
      'ran command': 'пәрмен орындалды',
      'ran commands': 'пәрмендер орындалды',
      'ran background command': 'фондық пәрмен орындалды',
      'running command': 'пәрмен орындалуда',
      'edited file': 'файл өңделді',
      'edited files': 'файлдар өңделді',
      'searched files': 'файлдар ізделді',
      'searched codebase': 'код базасынан ізделді',
      'read file': 'файл оқылды',
      'read files': 'файлдар оқылды',
      'viewed file': 'файл қаралды',
      'viewed files': 'файлдар қаралды',
      'analyzed file': 'файл талданды',
      'analyzed files': 'файлдар талданды',
      'wrote file': 'файл жазылды',
      'wrote files': 'файлдар жазылды',
      'created file': 'файл жасалды',
      'created files': 'файлдар жасалды',
      'updated file': 'файл жаңартылды',
      'updated files': 'файлдар жаңартылды',
      'deleted file': 'файл жойылды',
      'deleted files': 'файлдар жойылды',
      'listed files': 'файлдар тізімделді',
      'checked status': 'күйі тексерілді'
    },
    ms: {
      'explored files': 'meneroka fail',
      'explored codebase': 'meneroka pangkalan kod',
      'ran command': 'menjalankan arahan',
      'ran commands': 'menjalankan arahan',
      'ran background command': 'menjalankan arahan latar belakang',
      'running command': 'sedang menjalankan arahan',
      'edited file': 'menyunting fail',
      'edited files': 'menyunting fail',
      'searched files': 'mencari fail',
      'searched codebase': 'mencari pangkalan kod',
      'read file': 'membaca fail',
      'read files': 'membaca fail',
      'viewed file': 'melihat fail',
      'viewed files': 'melihat fail',
      'analyzed file': 'menganalisis fail',
      'analyzed files': 'menganalisis fail',
      'wrote file': 'menulis fail',
      'wrote files': 'menulis fail',
      'created file': 'mencipta fail',
      'created files': 'mencipta fail',
      'updated file': 'mengemas kini fail',
      'updated files': 'mengemas kini fail',
      'deleted file': 'memadam fail',
      'deleted files': 'memadam fail',
      'listed files': 'menyenaraikan fail',
      'checked status': 'menyemak status'
    },
    ro: {
      'explored files': 'fișiere explorate',
      'explored codebase': 'bază de cod explorată',
      'ran command': 'comandă rulată',
      'ran commands': 'comenzi rulate',
      'ran background command': 'comandă în fundal rulată',
      'running command': 'se rulează comanda',
      'edited file': 'fișier editat',
      'edited files': 'fișiere editate',
      'searched files': 'fișiere căutate',
      'searched codebase': 'bază de cod căutată',
      'read file': 'fișier citit',
      'read files': 'fișiere citite',
      'viewed file': 'fișier vizualizat',
      'viewed files': 'fișiere vizualizate',
      'analyzed file': 'fișier analizat',
      'analyzed files': 'fișiere analizate',
      'wrote file': 'fișier scris',
      'wrote files': 'fișiere scrise',
      'created file': 'fișier creat',
      'created files': 'fișiere create',
      'updated file': 'fișier actualizat',
      'updated files': 'fișiere actualizate',
      'deleted file': 'fișier șters',
      'deleted files': 'fișiere șterse',
      'listed files': 'fișiere listate',
      'checked status': 'stare verificată'
    },
    si: {
      'explored files': 'ගොනු ගවේෂණය කළේය',
      'explored codebase': 'කේත පදනම ගවේෂණය කළේය',
      'ran command': 'විධානය ධාවනය කළේය',
      'ran commands': 'විධාන ධාවනය කළේය',
      'ran background command': 'පසුබිම් විධානය ධාවනය කළේය',
      'running command': 'විධානය ධාවනය වෙමින්',
      'edited file': 'ගොනුව සංස්කරණය කළේය',
      'edited files': 'ගොනු සංස්කරණය කළේය',
      'searched files': 'ගොනු සෙවුවේය',
      'searched codebase': 'කේත පදනම සෙවුවේය',
      'read file': 'ගොනුව කියෙවුවේය',
      'read files': 'ගොනු කියෙවුවේය',
      'viewed file': 'ගොනුව බැලුවේය',
      'viewed files': 'ගොනු බැලුවේය',
      'analyzed file': 'ගොනුව විශ්ලේෂණය කළේය',
      'analyzed files': 'ගොනු විශ්ලේෂණය කළේය',
      'wrote file': 'ගොනුව ලිවුවේය',
      'wrote files': 'ගොනු ලිවුවේය',
      'created file': 'ගොනුව සෑදුවේය',
      'created files': 'ගොනු සෑදුවේය',
      'updated file': 'ගොනුව යාවත්කාලීන කළේය',
      'updated files': 'ගොනු යාවත්කාලීන කළේය',
      'deleted file': 'ගොනුව මැකුවේය',
      'deleted files': 'ගොනු මැකුවේය',
      'listed files': 'ගොනු ලැයිස්තුගත කළේය',
      'checked status': 'තත්ත්වය පරීක්ෂා කළේය'
    },
    sv: {
      'explored files': 'utforskade filer',
      'explored codebase': 'utforskade kodbasen',
      'ran command': 'körde kommando',
      'ran commands': 'körde kommandon',
      'ran background command': 'körde bakgrundskommando',
      'running command': 'kör kommando',
      'edited file': 'redigerade fil',
      'edited files': 'redigerade filer',
      'searched files': 'sökte i filer',
      'searched codebase': 'sökte i kodbasen',
      'read file': 'läste fil',
      'read files': 'läste filer',
      'viewed file': 'visade fil',
      'viewed files': 'visade filer',
      'analyzed file': 'analyserade fil',
      'analyzed files': 'analyserade filer',
      'wrote file': 'skrev fil',
      'wrote files': 'skrev filer',
      'created file': 'skapade fil',
      'created files': 'skapade filer',
      'updated file': 'uppdaterade fil',
      'updated files': 'uppdaterade filer',
      'deleted file': 'tog bort fil',
      'deleted files': 'tog bort filer',
      'listed files': 'listade filer',
      'checked status': 'kontrollerade status'
    },
    uz: {
      'explored files': 'fayllar o‘rganildi',
      'explored codebase': 'kod bazasi o‘rganildi',
      'ran command': 'buyruq bajarildi',
      'ran commands': 'buyruqlar bajarildi',
      'ran background command': 'fon buyrug‘i bajarildi',
      'running command': 'buyruq bajarilmoqda',
      'edited file': 'fayl tahrirlandi',
      'edited files': 'fayllar tahrirlandi',
      'searched files': 'fayllar qidirildi',
      'searched codebase': 'kod bazasi qidirildi',
      'read file': 'fayl o‘qildi',
      'read files': 'fayllar o‘qildi',
      'viewed file': 'fayl ko‘rildi',
      'viewed files': 'fayllar ko‘rildi',
      'analyzed file': 'fayl tahlil qilindi',
      'analyzed files': 'fayllar tahlil qilindi',
      'wrote file': 'fayl yozildi',
      'wrote files': 'fayllar yozildi',
      'created file': 'fayl yaratildi',
      'created files': 'fayllar yaratildi',
      'updated file': 'fayl yangilandi',
      'updated files': 'fayllar yangilandi',
      'deleted file': 'fayl o‘chirildi',
      'deleted files': 'fayllar o‘chirildi',
      'listed files': 'fayllar ro‘yxatlandi',
      'checked status': 'holat tekshirildi'
    }
  };

  const SUBAGENT_TYPE_MAP = {
    'zh-CN': {
      subagent: '子代理',
      research: '研究代理',
      self: '同构代理',
      'image-generator': '图像代理',
      planner: '规划代理',
      reviewer: '审查代理',
      coder: '编码代理',
      explorer: '探索代理'
    },
    'zh-TW': {
      subagent: '子代理',
      research: '研究代理',
      self: '同構代理',
      'image-generator': '圖像代理',
      planner: '規劃代理',
      reviewer: '審查代理',
      coder: '編碼代理',
      explorer: '探索代理'
    },
    ja: {
      subagent: 'サブエージェント',
      research: 'リサーチエージェント',
      self: 'セルフエージェント',
      'image-generator': '画像生成エージェント',
      planner: 'プランナーエージェント',
      reviewer: 'レビューエージェント',
      coder: 'コーディングエージェント',
      explorer: '探索エージェント'
    },
    ko: {
      subagent: '서브에이전트',
      research: '리서치 에이전트',
      self: '셀프 에이전트',
      'image-generator': '이미지 생성 에이전트',
      planner: '플래너 에이전트',
      reviewer: '리뷰 에이전트',
      coder: '코딩 에이전트',
      explorer: '탐색 에이전트'
    },
    es: {
      subagent: 'subagente',
      research: 'agente de investigación',
      self: 'agente propio',
      'image-generator': 'generador de imágenes',
      planner: 'agente planificador',
      reviewer: 'agente revisor',
      coder: 'agente de código',
      explorer: 'agente explorador'
    },
    'es-419': {
      subagent: 'subagente',
      research: 'agente de investigación',
      self: 'agente propio',
      'image-generator': 'generador de imágenes',
      planner: 'agente planificador',
      reviewer: 'agente revisor',
      coder: 'agente de código',
      explorer: 'agente explorador'
    },
    fr: {
      subagent: 'sous-agent',
      research: 'agent de recherche',
      self: 'agent interne',
      'image-generator': "générateur d'images",
      planner: 'agent planificateur',
      reviewer: 'agent réviseur',
      coder: 'agent de code',
      explorer: 'agent explorateur'
    },
    de: {
      subagent: 'Subagent',
      research: 'Recherche-Agent',
      self: 'Eigen-Agent',
      'image-generator': 'Bildgenerator',
      planner: 'Planungs-Agent',
      reviewer: 'Prüf-Agent',
      coder: 'Code-Agent',
      explorer: 'Erkundungs-Agent'
    },
    'pt-BR': {
      subagent: 'subagente',
      research: 'agente de pesquisa',
      self: 'agente interno',
      'image-generator': 'gerador de imagens',
      planner: 'agente planejador',
      reviewer: 'agente revisor',
      coder: 'agente de código',
      explorer: 'agente explorador'
    },
    it: {
      subagent: 'sotto-agente',
      research: 'agente di ricerca',
      self: 'agente interno',
      'image-generator': 'generatore di immagini',
      planner: 'agente pianificatore',
      reviewer: 'agente revisore',
      coder: 'agente di codice',
      explorer: 'agente esploratore'
    },
    ru: {
      subagent: 'субагент',
      research: 'агент исследования',
      self: 'внутренний агент',
      'image-generator': 'генератор изображений',
      planner: 'агент планирования',
      reviewer: 'агент проверки',
      coder: 'агент разработки',
      explorer: 'агент обзора'
    },
    uk: {
      subagent: 'субагент',
      research: 'агент дослідження',
      self: 'внутрішній агент',
      'image-generator': 'генератор зображень',
      planner: 'агент планування',
      reviewer: 'агент перевірки',
      coder: 'агент розробки',
      explorer: 'агент огляду'
    },
    ar: {
      subagent: 'وكيل فرعي',
      research: 'وكيل البحث',
      self: 'وكيل ذاتي',
      'image-generator': 'مولّد الصور',
      planner: 'وكيل التخطيط',
      reviewer: 'وكيل المراجعة',
      coder: 'وكيل البرمجة',
      explorer: 'وكيل الاستكشاف'
    },
    hi: {
      subagent: 'उप-एजेंट',
      research: 'शोध एजेंट',
      self: 'स्व-एजेंट',
      'image-generator': 'चित्र निर्माता एजेंट',
      planner: 'योजना एजेंट',
      reviewer: 'समीक्षा एजेंट',
      coder: 'कोडिंग एजेंट',
      explorer: 'अन्वेषण एजेंट'
    },
    id: {
      subagent: 'subagen',
      research: 'agen riset',
      self: 'agen internal',
      'image-generator': 'pembuat gambar',
      planner: 'agen perencana',
      reviewer: 'agen peninjau',
      coder: 'agen kode',
      explorer: 'agen penjelajah'
    },
    vi: {
      subagent: 'tác nhân phụ',
      research: 'tác nhân nghiên cứu',
      self: 'tác nhân nội bộ',
      'image-generator': 'trình tạo ảnh',
      planner: 'tác nhân lập kế hoạch',
      reviewer: 'tác nhân rà soát',
      coder: 'tác nhân lập trình',
      explorer: 'tác nhân khám phá'
    },
    th: {
      subagent: 'ซับเอเจนต์',
      research: 'เอเจนต์วิจัย',
      self: 'เอเจนต์ภายใน',
      'image-generator': 'ตัวสร้างภาพ',
      planner: 'เอเจนต์วางแผน',
      reviewer: 'เอเจนต์ตรวจสอบ',
      coder: 'เอเจนต์เขียนโค้ด',
      explorer: 'เอเจนต์สำรวจ'
    },
    tr: {
      subagent: 'alt ajan',
      research: 'araştırma ajanı',
      self: 'dahili ajan',
      'image-generator': 'görsel üretici',
      planner: 'planlama ajanı',
      reviewer: 'inceleme ajanı',
      coder: 'kodlama ajanı',
      explorer: 'keşif ajanı'
    },
    nl: {
      subagent: 'subagent',
      research: 'onderzoeksagent',
      self: 'interne agent',
      'image-generator': 'afbeeldingsgenerator',
      planner: 'planningsagent',
      reviewer: 'reviewagent',
      coder: 'codeeragent',
      explorer: 'verkenningsagent'
    },
    pl: {
      subagent: 'podagent',
      research: 'agent badawczy',
      self: 'agent własny',
      'image-generator': 'generator obrazów',
      planner: 'agent planowania',
      reviewer: 'agent przeglądu',
      coder: 'agent kodowania',
      explorer: 'agent eksploracji'
    },
    'nb-NO': {
      subagent: 'underagent',
      research: 'forskningsagent',
      self: 'egen agent',
      'image-generator': 'bildegenerator',
      planner: 'planleggingsagent',
      reviewer: 'gjennomgangsagent',
      coder: 'kodeagent',
      explorer: 'utforskeragent'
    },
    bn: {
      subagent: 'সাব-এজেন্ট',
      research: 'গবেষণা এজেন্ট',
      self: 'স্ব-এজেন্ট',
      'image-generator': 'ছবি নির্মাতা এজেন্ট',
      planner: 'পরিকল্পনা এজেন্ট',
      reviewer: 'পর্যালোচনা এজেন্ট',
      coder: 'কোডিং এজেন্ট',
      explorer: 'অনুসন্ধান এজেন্ট'
    },
    cs: {
      subagent: 'podagent',
      research: 'výzkumný agent',
      self: 'vlastní agent',
      'image-generator': 'generátor obrázků',
      planner: 'plánovací agent',
      reviewer: 'revizní agent',
      coder: 'programovací agent',
      explorer: 'průzkumný agent'
    },
    fi: {
      subagent: 'aliagentti',
      research: 'tutkimusagentti',
      self: 'sisäinen agentti',
      'image-generator': 'kuvageneraattori',
      planner: 'suunnitteluagentti',
      reviewer: 'tarkistusagentti',
      coder: 'koodausagentti',
      explorer: 'tutkija-agentti'
    },
    fil: {
      subagent: 'sub-ahente',
      research: 'ahente ng pananaliksik',
      self: 'panloob na ahente',
      'image-generator': 'tagagawa ng larawan',
      planner: 'ahente ng pagpaplano',
      reviewer: 'ahente ng pagsusuri',
      coder: 'ahente ng coding',
      explorer: 'ahente ng paggalugad'
    },
    kk: {
      subagent: 'қосалқы агент',
      research: 'зерттеу агенті',
      self: 'ішкі агент',
      'image-generator': 'сурет генераторы',
      planner: 'жоспарлау агенті',
      reviewer: 'тексеру агенті',
      coder: 'кодтау агенті',
      explorer: 'шолу агенті'
    },
    ms: {
      subagent: 'subejen',
      research: 'ejen penyelidikan',
      self: 'ejen dalaman',
      'image-generator': 'penjana imej',
      planner: 'ejen perancang',
      reviewer: 'ejen penyemak',
      coder: 'ejen pengkodan',
      explorer: 'ejen peneroka'
    },
    ro: {
      subagent: 'subagent',
      research: 'agent de cercetare',
      self: 'agent intern',
      'image-generator': 'generator de imagini',
      planner: 'agent de planificare',
      reviewer: 'agent de revizuire',
      coder: 'agent de codare',
      explorer: 'agent explorator'
    },
    si: {
      subagent: 'උප නියෝජිත',
      research: 'පර්යේෂණ නියෝජිත',
      self: 'අභ්‍යන්තර නියෝජිත',
      'image-generator': 'රූප ජනක නියෝජිත',
      planner: 'සැලසුම් නියෝජිත',
      reviewer: 'සමාලෝචන නියෝජිත',
      coder: 'කේතන නියෝජිත',
      explorer: 'ගවේෂණ නියෝජිත'
    },
    sv: {
      subagent: 'underagent',
      research: 'forskningsagent',
      self: 'egen agent',
      'image-generator': 'bildgenerator',
      planner: 'planeringsagent',
      reviewer: 'granskningsagent',
      coder: 'kodagent',
      explorer: 'utforskaragent'
    },
    uz: {
      subagent: 'yordamchi agent',
      research: 'tadqiqot agenti',
      self: 'ichki agent',
      'image-generator': 'tasvir yaratuvchi',
      planner: 'rejalashtirish agenti',
      reviewer: 'tekshiruv agenti',
      coder: 'dasturlash agenti',
      explorer: 'kuzatuv agenti'
    }
  };

  const WORK_STEPS_ZH_DICT = {
    'zh-CN': {
      lessThanOneMin: '不到 1 分钟',
      hourUnit: '小时',
      minuteFullUnit: '分钟',
      minuteShortUnit: '分',
      secondUnit: '秒',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: '思考中',
      thought: '已思考',
      working: '工作中',
      workedFor: '已工作',
      thinkingForTpl: '思考中 {dur}',
      thoughtForTpl: '已思考 {dur}',
      workedForTpl: '已工作 {dur}',
      fromDir: '来自',
      toDir: '发往',
      messageSuffix: '的消息',
      messageWord: '消息',
      messageFromTpl: '来自 {target} 的消息',
      messageToTpl: '发往 {target} 的消息',
      messageFromPrefix: '来自消息',
      messageToPrefix: '发往消息',
      startedPrefix: '已启动',
      startedTpl: '已启动 {target}',
      clauseJoiner: '、'
    },
    'zh-TW': {
      lessThanOneMin: '不到 1 分鐘',
      hourUnit: '小時',
      minuteFullUnit: '分鐘',
      minuteShortUnit: '分',
      secondUnit: '秒',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: '思考中',
      thought: '已思考',
      working: '工作中',
      workedFor: '已工作',
      thinkingForTpl: '思考中 {dur}',
      thoughtForTpl: '已思考 {dur}',
      workedForTpl: '已工作 {dur}',
      fromDir: '來自',
      toDir: '發往',
      messageSuffix: '的訊息',
      messageWord: '訊息',
      messageFromTpl: '來自 {target} 的訊息',
      messageToTpl: '發往 {target} 的訊息',
      messageFromPrefix: '來自訊息',
      messageToPrefix: '發往訊息',
      startedPrefix: '已啟動',
      startedTpl: '已啟動 {target}',
      clauseJoiner: '、'
    },
    ja: {
      lessThanOneMin: '1分未満',
      hourUnit: '時間',
      minuteFullUnit: '分',
      minuteShortUnit: '分',
      secondUnit: '秒',
      durationUnitSpace: '',
      durationPartSep: '',
      thinking: '思考中',
      thought: '思考済み',
      working: '作業中',
      workedFor: '作業済み',
      thinkingForTpl: '{dur}思考中',
      thoughtForTpl: '{dur}思考しました',
      workedForTpl: '{dur}作業しました',
      fromDir: '送信元',
      toDir: '送信先',
      messageSuffix: 'からのメッセージ',
      messageWord: 'メッセージ',
      messageFromTpl: '{target} からのメッセージ',
      messageToTpl: '{target} へのメッセージ',
      messageFromPrefix: '受信メッセージ:',
      messageToPrefix: '送信メッセージ:',
      startedPrefix: '開始済み',
      startedTpl: '{target} を開始',
      clauseJoiner: '、'
    },
    ko: {
      lessThanOneMin: '1분 미만',
      hourUnit: '시간',
      minuteFullUnit: '분',
      minuteShortUnit: '분',
      secondUnit: '초',
      durationUnitSpace: '',
      durationPartSep: ' ',
      thinking: '생각 중',
      thought: '생각 완료',
      working: '작업 중',
      workedFor: '작업 완료',
      thinkingForTpl: '{dur} 동안 생각 중',
      thoughtForTpl: '{dur} 동안 생각함',
      workedForTpl: '{dur} 동안 작업함',
      fromDir: '수신',
      toDir: '발신',
      messageSuffix: '메시지',
      messageWord: '메시지',
      messageFromTpl: '{target}에서 온 메시지',
      messageToTpl: '{target}에게 보낸 메시지',
      messageFromPrefix: '수신 메시지:',
      messageToPrefix: '발신 메시지:',
      startedPrefix: '시작됨',
      startedTpl: '{target} 시작됨',
      clauseJoiner: ', '
    },
    es: {
      lessThanOneMin: '< 1 min',
      hourUnit: 'h',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 's',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Pensando',
      thought: 'Ha pensado',
      working: 'Trabajando',
      workedFor: 'Ha trabajado',
      thinkingForTpl: 'Pensando durante {dur}',
      thoughtForTpl: 'Ha pensado durante {dur}',
      workedForTpl: 'Ha trabajado durante {dur}',
      fromDir: 'de',
      toDir: 'para',
      messageSuffix: 'Mensaje',
      messageWord: 'Mensaje',
      messageFromTpl: 'Mensaje de {target}',
      messageToTpl: 'Mensaje para {target}',
      messageFromPrefix: 'Mensaje de',
      messageToPrefix: 'Mensaje para',
      startedPrefix: 'Iniciado',
      startedTpl: 'Iniciado: {target}',
      clauseJoiner: ', '
    },
    'es-419': {
      lessThanOneMin: '< 1 min',
      hourUnit: 'h',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 's',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Pensando',
      thought: 'Pensó',
      working: 'Trabajando',
      workedFor: 'Trabajó',
      thinkingForTpl: 'Pensando por {dur}',
      thoughtForTpl: 'Pensó por {dur}',
      workedForTpl: 'Trabajó por {dur}',
      fromDir: 'de',
      toDir: 'para',
      messageSuffix: 'Mensaje',
      messageWord: 'Mensaje',
      messageFromTpl: 'Mensaje de {target}',
      messageToTpl: 'Mensaje para {target}',
      messageFromPrefix: 'Mensaje de',
      messageToPrefix: 'Mensaje para',
      startedPrefix: 'Se inició',
      startedTpl: 'Se inició {target}',
      clauseJoiner: ', '
    },
    fr: {
      lessThanOneMin: '< 1 min',
      hourUnit: 'h',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 's',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Réflexion en cours',
      thought: 'A réfléchi',
      working: 'Travail en cours',
      workedFor: 'A travaillé',
      thinkingForTpl: 'Réfléchit depuis {dur}',
      thoughtForTpl: 'A réfléchi pendant {dur}',
      workedForTpl: 'A travaillé pendant {dur}',
      fromDir: 'de',
      toDir: 'à',
      messageSuffix: 'Message',
      messageWord: 'Message',
      messageFromTpl: 'Message de {target}',
      messageToTpl: 'Message à {target}',
      messageFromPrefix: 'Message de',
      messageToPrefix: 'Message à',
      startedPrefix: 'Démarré',
      startedTpl: 'Démarré : {target}',
      clauseJoiner: ', '
    },
    de: {
      lessThanOneMin: '< 1 Min.',
      hourUnit: 'Std.',
      minuteFullUnit: 'Min.',
      minuteShortUnit: 'Min.',
      secondUnit: 'Sek.',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Denkt nach',
      thought: 'Nachgedacht',
      working: 'Arbeitet',
      workedFor: 'Gearbeitet',
      thinkingForTpl: 'Denkt seit {dur} nach',
      thoughtForTpl: '{dur} nachgedacht',
      workedForTpl: '{dur} gearbeitet',
      fromDir: 'von',
      toDir: 'an',
      messageSuffix: 'Nachricht',
      messageWord: 'Nachricht',
      messageFromTpl: 'Nachricht von {target}',
      messageToTpl: 'Nachricht an {target}',
      messageFromPrefix: 'Nachricht von',
      messageToPrefix: 'Nachricht an',
      startedPrefix: 'Gestartet',
      startedTpl: 'Gestartet: {target}',
      clauseJoiner: ', '
    },
    'pt-BR': {
      lessThanOneMin: '< 1 min',
      hourUnit: 'h',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 's',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Pensando',
      thought: 'Pensou',
      working: 'Trabalhando',
      workedFor: 'Trabalhou',
      thinkingForTpl: 'Pensando há {dur}',
      thoughtForTpl: 'Pensou por {dur}',
      workedForTpl: 'Trabalhou por {dur}',
      fromDir: 'de',
      toDir: 'para',
      messageSuffix: 'Mensagem',
      messageWord: 'Mensagem',
      messageFromTpl: 'Mensagem de {target}',
      messageToTpl: 'Mensagem para {target}',
      messageFromPrefix: 'Mensagem de',
      messageToPrefix: 'Mensagem para',
      startedPrefix: 'Iniciado',
      startedTpl: 'Iniciado: {target}',
      clauseJoiner: ', '
    },
    it: {
      lessThanOneMin: '< 1 min',
      hourUnit: 'h',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 's',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Sta pensando',
      thought: 'Ha pensato',
      working: 'Sta lavorando',
      workedFor: 'Ha lavorato',
      thinkingForTpl: 'Sta pensando da {dur}',
      thoughtForTpl: 'Ha pensato per {dur}',
      workedForTpl: 'Ha lavorato per {dur}',
      fromDir: 'da',
      toDir: 'a',
      messageSuffix: 'Messaggio',
      messageWord: 'Messaggio',
      messageFromTpl: 'Messaggio da {target}',
      messageToTpl: 'Messaggio a {target}',
      messageFromPrefix: 'Messaggio da',
      messageToPrefix: 'Messaggio a',
      startedPrefix: 'Avviato',
      startedTpl: 'Avviato: {target}',
      clauseJoiner: ', '
    },
    ru: {
      lessThanOneMin: '< 1 мин',
      hourUnit: 'ч',
      minuteFullUnit: 'мин',
      minuteShortUnit: 'мин',
      secondUnit: 'сек',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Размышляет',
      thought: 'Обдумано',
      working: 'Работает',
      workedFor: 'Работал',
      thinkingForTpl: 'Размышляет {dur}',
      thoughtForTpl: 'Размышлял {dur}',
      workedForTpl: 'Работал {dur}',
      fromDir: 'от',
      toDir: 'для',
      messageSuffix: 'Сообщение',
      messageWord: 'Сообщение',
      messageFromTpl: 'Сообщение от {target}',
      messageToTpl: 'Сообщение для {target}',
      messageFromPrefix: 'Сообщение от',
      messageToPrefix: 'Сообщение для',
      startedPrefix: 'Запущено',
      startedTpl: 'Запущено: {target}',
      clauseJoiner: ', '
    },
    uk: {
      lessThanOneMin: '< 1 хв',
      hourUnit: 'год',
      minuteFullUnit: 'хв',
      minuteShortUnit: 'хв',
      secondUnit: 'сек',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Міркує',
      thought: 'Обмірковано',
      working: 'Працює',
      workedFor: 'Працював',
      thinkingForTpl: 'Міркує {dur}',
      thoughtForTpl: 'Міркував {dur}',
      workedForTpl: 'Працював {dur}',
      fromDir: 'від',
      toDir: 'для',
      messageSuffix: 'Повідомлення',
      messageWord: 'Повідомлення',
      messageFromTpl: 'Повідомлення від {target}',
      messageToTpl: 'Повідомлення для {target}',
      messageFromPrefix: 'Повідомлення від',
      messageToPrefix: 'Повідомлення для',
      startedPrefix: 'Запущено',
      startedTpl: 'Запущено: {target}',
      clauseJoiner: ', '
    },
    ar: {
      lessThanOneMin: 'أقل من دقيقة',
      hourUnit: 'س',
      minuteFullUnit: 'د',
      minuteShortUnit: 'د',
      secondUnit: 'ث',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'جارٍ التفكير',
      thought: 'تم التفكير',
      working: 'جارٍ العمل',
      workedFor: 'عَمِل لمدة',
      thinkingForTpl: 'يفكّر منذ {dur}',
      thoughtForTpl: 'فكّر لمدة {dur}',
      workedForTpl: 'عَمِل لمدة {dur}',
      fromDir: 'من',
      toDir: 'إلى',
      messageSuffix: 'رسالة',
      messageWord: 'رسالة',
      messageFromTpl: 'رسالة من {target}',
      messageToTpl: 'رسالة إلى {target}',
      messageFromPrefix: 'رسالة من',
      messageToPrefix: 'رسالة إلى',
      startedPrefix: 'تم بدء',
      startedTpl: 'تم بدء {target}',
      clauseJoiner: '، '
    },
    hi: {
      lessThanOneMin: '< 1 मि.',
      hourUnit: 'घं.',
      minuteFullUnit: 'मि.',
      minuteShortUnit: 'मि.',
      secondUnit: 'से.',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'सोच रहा है',
      thought: 'सोचा',
      working: 'काम कर रहा है',
      workedFor: 'काम किया',
      thinkingForTpl: '{dur} से सोच रहा है',
      thoughtForTpl: '{dur} तक सोचा',
      workedForTpl: '{dur} तक काम किया',
      fromDir: 'से',
      toDir: 'को',
      messageSuffix: 'संदेश',
      messageWord: 'संदेश',
      messageFromTpl: '{target} से संदेश',
      messageToTpl: '{target} को संदेश',
      messageFromPrefix: 'प्राप्त संदेश:',
      messageToPrefix: 'प्रेषित संदेश:',
      startedPrefix: 'शुरू किया',
      startedTpl: '{target} शुरू किया',
      clauseJoiner: ', '
    },
    id: {
      lessThanOneMin: '< 1 mnt',
      hourUnit: 'jam',
      minuteFullUnit: 'mnt',
      minuteShortUnit: 'mnt',
      secondUnit: 'dtk',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Sedang berpikir',
      thought: 'Selesai berpikir',
      working: 'Sedang bekerja',
      workedFor: 'Telah bekerja',
      thinkingForTpl: 'Sedang berpikir selama {dur}',
      thoughtForTpl: 'Telah berpikir selama {dur}',
      workedForTpl: 'Telah bekerja selama {dur}',
      fromDir: 'dari',
      toDir: 'ke',
      messageSuffix: 'Pesan',
      messageWord: 'Pesan',
      messageFromTpl: 'Pesan dari {target}',
      messageToTpl: 'Pesan ke {target}',
      messageFromPrefix: 'Pesan dari',
      messageToPrefix: 'Pesan ke',
      startedPrefix: 'Memulai',
      startedTpl: 'Memulai {target}',
      clauseJoiner: ', '
    },
    vi: {
      lessThanOneMin: '< 1 phút',
      hourUnit: 'giờ',
      minuteFullUnit: 'phút',
      minuteShortUnit: 'phút',
      secondUnit: 'giây',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Đang suy nghĩ',
      thought: 'Đã suy nghĩ',
      working: 'Đang làm việc',
      workedFor: 'Đã làm việc',
      thinkingForTpl: 'Đang suy nghĩ {dur}',
      thoughtForTpl: 'Đã suy nghĩ trong {dur}',
      workedForTpl: 'Đã làm việc trong {dur}',
      fromDir: 'từ',
      toDir: 'tới',
      messageSuffix: 'Tin nhắn',
      messageWord: 'Tin nhắn',
      messageFromTpl: 'Tin nhắn từ {target}',
      messageToTpl: 'Tin nhắn tới {target}',
      messageFromPrefix: 'Tin nhắn từ',
      messageToPrefix: 'Tin nhắn tới',
      startedPrefix: 'Đã khởi chạy',
      startedTpl: 'Đã khởi chạy {target}',
      clauseJoiner: ', '
    },
    th: {
      lessThanOneMin: '< 1 นาที',
      hourUnit: 'ชม.',
      minuteFullUnit: 'นาที',
      minuteShortUnit: 'นาที',
      secondUnit: 'วินาที',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'กำลังคิด',
      thought: 'คิดเสร็จแล้ว',
      working: 'กำลังทำงาน',
      workedFor: 'ทำงานเป็นเวลา',
      thinkingForTpl: 'กำลังคิด {dur}',
      thoughtForTpl: 'คิดเป็นเวลา {dur}',
      workedForTpl: 'ทำงานเป็นเวลา {dur}',
      fromDir: 'จาก',
      toDir: 'ถึง',
      messageSuffix: 'ข้อความ',
      messageWord: 'ข้อความ',
      messageFromTpl: 'ข้อความจาก {target}',
      messageToTpl: 'ข้อความถึง {target}',
      messageFromPrefix: 'ข้อความจาก',
      messageToPrefix: 'ข้อความถึง',
      startedPrefix: 'เริ่มทำงาน',
      startedTpl: 'เริ่มทำงาน {target}',
      clauseJoiner: ', '
    },
    tr: {
      lessThanOneMin: '< 1 dk',
      hourUnit: 'sa',
      minuteFullUnit: 'dk',
      minuteShortUnit: 'dk',
      secondUnit: 'sn',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Düşünüyor',
      thought: 'Düşündü',
      working: 'Çalışıyor',
      workedFor: 'Çalıştı',
      thinkingForTpl: '{dur} boyunca düşünüyor',
      thoughtForTpl: '{dur} boyunca düşündü',
      workedForTpl: '{dur} boyunca çalıştı',
      fromDir: 'kaynağından',
      toDir: 'hedefine',
      messageSuffix: 'mesaj',
      messageWord: 'Mesaj',
      messageFromTpl: '{target} kaynağından mesaj',
      messageToTpl: '{target} hedefine mesaj',
      messageFromPrefix: 'Gelen mesaj:',
      messageToPrefix: 'Giden mesaj:',
      startedPrefix: 'Başlatıldı',
      startedTpl: '{target} başlatıldı',
      clauseJoiner: ', '
    },
    nl: {
      lessThanOneMin: '< 1 min.',
      hourUnit: 'u',
      minuteFullUnit: 'min.',
      minuteShortUnit: 'min.',
      secondUnit: 'sec.',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Denkt na',
      thought: 'Nagedacht',
      working: 'Bezig',
      workedFor: 'Gewerkt',
      thinkingForTpl: 'Denkt al {dur} na',
      thoughtForTpl: '{dur} nagedacht',
      workedForTpl: '{dur} gewerkt',
      fromDir: 'van',
      toDir: 'aan',
      messageSuffix: 'Bericht',
      messageWord: 'Bericht',
      messageFromTpl: 'Bericht van {target}',
      messageToTpl: 'Bericht aan {target}',
      messageFromPrefix: 'Bericht van',
      messageToPrefix: 'Bericht aan',
      startedPrefix: 'Gestart',
      startedTpl: 'Gestart: {target}',
      clauseJoiner: ', '
    },
    pl: {
      lessThanOneMin: '< 1 min',
      hourUnit: 'godz.',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 's',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Myśli',
      thought: 'Przemyślano',
      working: 'Pracuje',
      workedFor: 'Pracował',
      thinkingForTpl: 'Myśli od {dur}',
      thoughtForTpl: 'Myślał przez {dur}',
      workedForTpl: 'Pracował przez {dur}',
      fromDir: 'od',
      toDir: 'do',
      messageSuffix: 'Wiadomość',
      messageWord: 'Wiadomość',
      messageFromTpl: 'Wiadomość od {target}',
      messageToTpl: 'Wiadomość do {target}',
      messageFromPrefix: 'Wiadomość od',
      messageToPrefix: 'Wiadomość do',
      startedPrefix: 'Uruchomiono',
      startedTpl: 'Uruchomiono: {target}',
      clauseJoiner: ', '
    },
    'nb-NO': {
      lessThanOneMin: '< 1 min',
      hourUnit: 't',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 'sek',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Tenker',
      thought: 'Tenkte',
      working: 'Arbeider',
      workedFor: 'Arbeidet',
      thinkingForTpl: 'Tenker i {dur}',
      thoughtForTpl: 'Tenkte i {dur}',
      workedForTpl: 'Arbeidet i {dur}',
      fromDir: 'fra',
      toDir: 'til',
      messageSuffix: 'Melding',
      messageWord: 'Melding',
      messageFromTpl: 'Melding fra {target}',
      messageToTpl: 'Melding til {target}',
      messageFromPrefix: 'Melding fra',
      messageToPrefix: 'Melding til',
      startedPrefix: 'Startet',
      startedTpl: 'Startet {target}',
      clauseJoiner: ', '
    },
    bn: {
      lessThanOneMin: '1 মিনিটের কম সময়',
      hourUnit: 'ঘণ্টা',
      minuteFullUnit: 'মিনিট',
      minuteShortUnit: 'মি.',
      secondUnit: 'সে.',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'চিন্তা করছে',
      thought: 'চিন্তা করেছে',
      working: 'কাজ করছে',
      workedFor: 'কাজ করেছে',
      thinkingForTpl: '{dur} ধরে চিন্তা করছে',
      thoughtForTpl: '{dur} ধরে চিন্তা করেছে',
      workedForTpl: '{dur} ধরে কাজ করেছে',
      fromDir: 'থেকে',
      toDir: 'কাছে',
      messageSuffix: 'বার্তা',
      messageWord: 'বার্তা',
      messageFromTpl: '{target} থেকে বার্তা',
      messageToTpl: '{target}-এর কাছে বার্তা',
      messageFromPrefix: 'প্রাপ্ত বার্তা:',
      messageToPrefix: 'প্রেরিত বার্তা:',
      startedPrefix: 'শুরু হয়েছে',
      startedTpl: '{target} শুরু হয়েছে',
      clauseJoiner: ', '
    },
    cs: {
      lessThanOneMin: '< 1 min',
      hourUnit: 'h',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 's',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Přemýšlí',
      thought: 'Promyšleno',
      working: 'Pracuje',
      workedFor: 'Pracoval',
      thinkingForTpl: 'Přemýšlí {dur}',
      thoughtForTpl: 'Přemýšlel {dur}',
      workedForTpl: 'Pracoval {dur}',
      fromDir: 'od',
      toDir: 'pro',
      messageSuffix: 'Zpráva',
      messageWord: 'Zpráva',
      messageFromTpl: 'Zpráva od {target}',
      messageToTpl: 'Zpráva pro {target}',
      messageFromPrefix: 'Zpráva od',
      messageToPrefix: 'Zpráva pro',
      startedPrefix: 'Spuštěno',
      startedTpl: 'Spuštěno: {target}',
      clauseJoiner: ', '
    },
    fi: {
      lessThanOneMin: '< 1 min',
      hourUnit: 't',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 's',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Ajattelee',
      thought: 'Ajatteli',
      working: 'Työskentelee',
      workedFor: 'Työskenteli',
      thinkingForTpl: 'Ajattelee ({dur})',
      thoughtForTpl: 'Ajatteli {dur}',
      workedForTpl: 'Työskenteli {dur}',
      fromDir: 'lähettäjältä',
      toDir: 'vastaanottajalle',
      messageSuffix: 'Viesti',
      messageWord: 'Viesti',
      messageFromTpl: 'Viesti lähettäjältä {target}',
      messageToTpl: 'Viesti vastaanottajalle {target}',
      messageFromPrefix: 'Viesti lähettäjältä',
      messageToPrefix: 'Viesti vastaanottajalle',
      startedPrefix: 'Käynnistetty',
      startedTpl: 'Käynnistetty: {target}',
      clauseJoiner: ', '
    },
    fil: {
      lessThanOneMin: '< 1 min',
      hourUnit: 'oras',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 'seg',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Nag-iisip',
      thought: 'Nag-isip',
      working: 'Gumagawa',
      workedFor: 'Gumawa',
      thinkingForTpl: 'Nag-iisip nang {dur}',
      thoughtForTpl: 'Nag-isip nang {dur}',
      workedForTpl: 'Gumawa nang {dur}',
      fromDir: 'mula sa',
      toDir: 'para sa',
      messageSuffix: 'Mensahe',
      messageWord: 'Mensahe',
      messageFromTpl: 'Mensahe mula sa {target}',
      messageToTpl: 'Mensahe para sa {target}',
      messageFromPrefix: 'Mensahe mula sa',
      messageToPrefix: 'Mensahe para sa',
      startedPrefix: 'Sinimulan',
      startedTpl: 'Sinimulan ang {target}',
      clauseJoiner: ', '
    },
    kk: {
      lessThanOneMin: '< 1 мин',
      hourUnit: 'сағ',
      minuteFullUnit: 'мин',
      minuteShortUnit: 'мин',
      secondUnit: 'сек',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Ойлануда',
      thought: 'Ойланды',
      working: 'Жұмыс істеуде',
      workedFor: 'Жұмыс істеді',
      thinkingForTpl: '{dur} бойы ойлануда',
      thoughtForTpl: '{dur} бойы ойланды',
      workedForTpl: '{dur} бойы жұмыс істеді',
      fromDir: 'тарапынан',
      toDir: 'бағытына',
      messageSuffix: 'хабарлама',
      messageWord: 'Хабарлама',
      messageFromTpl: '{target} тарапынан хабарлама',
      messageToTpl: '{target} бағытына хабарлама',
      messageFromPrefix: 'Келген хабарлама:',
      messageToPrefix: 'Жіберілген хабарлама:',
      startedPrefix: 'Іске қосылды',
      startedTpl: '{target} іске қосылды',
      clauseJoiner: ', '
    },
    ms: {
      lessThanOneMin: '< 1 min',
      hourUnit: 'jam',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 'saat',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Sedang berfikir',
      thought: 'Selesai berfikir',
      working: 'Sedang bekerja',
      workedFor: 'Telah bekerja',
      thinkingForTpl: 'Sedang berfikir selama {dur}',
      thoughtForTpl: 'Telah berfikir selama {dur}',
      workedForTpl: 'Telah bekerja selama {dur}',
      fromDir: 'daripada',
      toDir: 'kepada',
      messageSuffix: 'Mesej',
      messageWord: 'Mesej',
      messageFromTpl: 'Mesej daripada {target}',
      messageToTpl: 'Mesej kepada {target}',
      messageFromPrefix: 'Mesej daripada',
      messageToPrefix: 'Mesej kepada',
      startedPrefix: 'Memulakan',
      startedTpl: 'Memulakan {target}',
      clauseJoiner: ', '
    },
    ro: {
      lessThanOneMin: '< 1 min',
      hourUnit: 'h',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 's',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Gândește',
      thought: 'A gândit',
      working: 'Lucrează',
      workedFor: 'A lucrat',
      thinkingForTpl: 'Gândește de {dur}',
      thoughtForTpl: 'A gândit timp de {dur}',
      workedForTpl: 'A lucrat timp de {dur}',
      fromDir: 'de la',
      toDir: 'către',
      messageSuffix: 'Mesaj',
      messageWord: 'Mesaj',
      messageFromTpl: 'Mesaj de la {target}',
      messageToTpl: 'Mesaj către {target}',
      messageFromPrefix: 'Mesaj de la',
      messageToPrefix: 'Mesaj către',
      startedPrefix: 'Pornit',
      startedTpl: 'Pornit: {target}',
      clauseJoiner: ', '
    },
    si: {
      lessThanOneMin: 'මිනි 1 ට අඩු කාලයක්',
      hourUnit: 'පැය',
      minuteFullUnit: 'මිනි',
      minuteShortUnit: 'මිනි',
      secondUnit: 'තත්',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'සිතමින් සිටී',
      thought: 'සිතුවේය',
      working: 'වැඩ කරමින් සිටී',
      workedFor: 'වැඩ කළේය',
      thinkingForTpl: '{dur} සිතමින් සිටී',
      thoughtForTpl: '{dur} සිතුවේය',
      workedForTpl: '{dur} වැඩ කළේය',
      fromDir: 'වෙතින්',
      toDir: 'වෙත',
      messageSuffix: 'පණිවිඩය',
      messageWord: 'පණිවිඩය',
      messageFromTpl: '{target} වෙතින් පණිවිඩය',
      messageToTpl: '{target} වෙත පණිවිඩය',
      messageFromPrefix: 'ලැබුණු පණිවිඩය:',
      messageToPrefix: 'යැවූ පණිවිඩය:',
      startedPrefix: 'ආරම්භ කළේය',
      startedTpl: '{target} ආරම්භ කළේය',
      clauseJoiner: ', '
    },
    sv: {
      lessThanOneMin: '< 1 min',
      hourUnit: 'tim',
      minuteFullUnit: 'min',
      minuteShortUnit: 'min',
      secondUnit: 's',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'Tänker',
      thought: 'Tänkte',
      working: 'Arbetar',
      workedFor: 'Arbetade',
      thinkingForTpl: 'Tänker i {dur}',
      thoughtForTpl: 'Tänkte i {dur}',
      workedForTpl: 'Arbetade i {dur}',
      fromDir: 'från',
      toDir: 'till',
      messageSuffix: 'Meddelande',
      messageWord: 'Meddelande',
      messageFromTpl: 'Meddelande från {target}',
      messageToTpl: 'Meddelande till {target}',
      messageFromPrefix: 'Meddelande från',
      messageToPrefix: 'Meddelande till',
      startedPrefix: 'Startade',
      startedTpl: 'Startade {target}',
      clauseJoiner: ', '
    },
    uz: {
      lessThanOneMin: '< 1 daq',
      hourUnit: 'soat',
      minuteFullUnit: 'daq',
      minuteShortUnit: 'daq',
      secondUnit: 'son',
      durationUnitSpace: ' ',
      durationPartSep: ' ',
      thinking: 'O‘ylamoqda',
      thought: 'O‘yladi',
      working: 'Ishlamoqda',
      workedFor: 'Ishladi',
      thinkingForTpl: '{dur} davomida o‘ylamoqda',
      thoughtForTpl: '{dur} davomida o‘yladi',
      workedForTpl: '{dur} davomida ishladi',
      fromDir: 'dan',
      toDir: 'ga',
      messageSuffix: 'xabar',
      messageWord: 'Xabar',
      messageFromTpl: '{target} dan xabar',
      messageToTpl: '{target} ga xabar',
      messageFromPrefix: 'Kelgan xabar:',
      messageToPrefix: 'Yuborilgan xabar:',
      startedPrefix: 'Ishga tushirildi',
      startedTpl: '{target} ishga tushirildi',
      clauseJoiner: ', '
    }
  };

  function escapeRegExpLiteral(str) {
    return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function templateToHeaderRegexPattern(tpl) {
    const raw = String(tpl || '').trim();
    if (!raw || !raw.includes('{dur}')) return '';
    const pieces = raw.split('{dur}').map((part) => escapeRegExpLiteral(part).replace(/\s+/g, '\\s+'));
    const body = pieces.join('[^\\r\\n]{1,64}');
    const leadBoundary = /^[A-Za-z0-9]/.test(raw) ? '\\b' : '';
    const trailBoundary = /[A-Za-z0-9]$/.test(raw) ? '\\b' : '';
    return `${leadBoundary}${body}${trailBoundary}`;
  }

  function phraseToHeaderRegexPattern(phrase) {
    const raw = String(phrase || '').trim();
    if (!raw) return '';
    const escaped = escapeRegExpLiteral(raw).replace(/\s+/g, '\\s+');
    const leadBoundary = /^[A-Za-z0-9]/.test(raw) ? '\\b' : '';
    const trailBoundary = /[A-Za-z0-9]$/.test(raw) ? '\\b' : '';
    return `${leadBoundary}${escaped}${trailBoundary}`;
  }

  function buildThoughtHeaderRegexes(dictMap) {
    const completedParts = [
      '\\b(?:Thought\\s+for|Thought\\s+\\d|Reasoned\\s+for|Planned\\s+for|Worked\\s+for)\\b',
      '\\u5df2\\u601d\\u8003\\s*(?:<|\\d|\\u4e0d\\u5230)',
      '\\u601d\\u8003\\u4e86',
      '\\u5df2\\u63a8\\u7406',
      '\\u5df2\\u89c4\\u5212',
      '\\u5df2\\u898f\\u5283',
      '\\u5df2\\u5de5\\u4f5c'
    ];
    const activeParts = [
      '\\b(?:Thinking|Reasoning|Planning|Thought)\\b',
      '\\u601d\\u8003\\u4e2d',
      '\\u63a8\\u7406\\u4e2d',
      '\\u89c4\\u5212\\u4e2d',
      '\\u898f\\u5283\\u4e2d'
    ];
    const completedSeen = new Set(completedParts);
    const activeSeen = new Set(activeParts);
    const entries = Object.values(dictMap || {});
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry || typeof entry !== 'object') continue;
      const c1 = templateToHeaderRegexPattern(entry.thoughtForTpl);
      if (c1 && !completedSeen.has(c1)) {
        completedSeen.add(c1);
        completedParts.push(c1);
      }
      const c2 = templateToHeaderRegexPattern(entry.workedForTpl);
      if (c2 && !completedSeen.has(c2)) {
        completedSeen.add(c2);
        completedParts.push(c2);
      }
      const a1 = templateToHeaderRegexPattern(entry.thinkingForTpl);
      if (a1 && !activeSeen.has(a1)) {
        activeSeen.add(a1);
        activeParts.push(a1);
      }
      const a2 = phraseToHeaderRegexPattern(entry.thinking);
      if (a2 && !activeSeen.has(a2)) {
        activeSeen.add(a2);
        activeParts.push(a2);
      }
    }
    return {
      completedRe: new RegExp(completedParts.join('|'), 'i'),
      activeRe: new RegExp(activeParts.join('|'), 'i')
    };
  }

  const THOUGHT_HEADER_REGEXES = buildThoughtHeaderRegexes(WORK_STEPS_ZH_DICT);
  const COMPLETED_THOUGHT_HEADER_RE = THOUGHT_HEADER_REGEXES.completedRe;
  const ACTIVE_THOUGHT_HEADER_RE = THOUGHT_HEADER_REGEXES.activeRe;

  function applyLocaleTemplate(tpl, placeholder, value) {
    return String(tpl || '').replace(placeholder, () => String(value ?? ''));
  }

  function pickLocaleTable(table, rawLang) {
    const localeKey = resolveWorkStepsTargetLang(rawLang);
    return table[localeKey] || table['zh-CN'];
  }

  const THOUGHT_FOR_RE = /^(Thought|Thinking)\s+for\s+(<\s*1\s*m(?:in(?:ute)?s?)?|\d+\s*h(?:(?:ou)?rs?)?(?:\s*\d+\s*m(?:in(?:ute)?s?)?)?(?:\s*\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)?|\d+\s*m(?:in(?:ute)?s?)?(?:\s*\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)?|\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)(\s*[›>⌄v])?$/i;
  const THOUGHT_BARE_RE = /^(Thought|Thinking)(\.{3}|…)?(\s*[›>⌄v])?$/i;
  const WORKING_RE = /^(Working)(\.{3}|…)?(\s*[›>⌄v])?$/i;
  const WORKED_FOR_RE = /^Worked\s+for\s+(<\s*1\s*m(?:in(?:ute)?s?)?|\d+\s*h(?:(?:ou)?rs?)?(?:\s*\d+\s*m(?:in(?:ute)?s?)?)?(?:\s*\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)?|\d+\s*m(?:in(?:ute)?s?)?(?:\s*\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)?|\d+(?:\.\d+)?\s*s(?:ec(?:ond)?s?)?)(\s*[›>⌄v])?$/i;
  const STANDALONE_DURATION_RE = /^(?:<\s*1\s*m|\d+\s*h(?:\s*\d+\s*m)?(?:\s*\d+\s*s)?|\d+\s*m\s*\d+(?:\.\d+)?\s*s|\d+\s*m|\d+(?:\.\d+)?\s*s)$/i;
  const MESSAGE_LINE_RE = /^Message\s+(from|to)\s+(.+?)(?:\s*\(([^)]+)\))?(\s*[›>⌄v])?$/i;
  const MESSAGE_PREFIX_ONLY_RE = /^Message\s+(from|to)$/i;
  const STARTED_LINE_RE = /^Started(?:\s+(☉))?\s+(.+?)(\s*[›>⌄v])?$/i;
  const PAREN_SUBAGENT_TYPE_RE = /^\(\s*([a-zA-Z][a-zA-Z0-9_-]{1,32})\s*\)$/;

  const FORBIDDEN_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION',
    'PRE', 'CODE', 'KBD', 'SAMP', 'SVG', 'PATH', 'CANVAS', 'VIDEO', 'AUDIO', 'IMG', 'IFRAME'
  ]);

  const FORBIDDEN_SELECTORS = [
    '.surface-composer',
    '[contenteditable="true"]',
    '[data-testid="user-message"]',
    '[data-testid="user-input-step"]',
    '[data-testid="user-message-content"]',
    '[data-role="user"]',
    '[data-bubble-side="right"]',
    '#ag-context-meter',
    '#context-meter-root',
    '#ag-meter-root',
    '#ag-context-meter-panel',
    '#ag-community-lounge-page',
    '#ag-context-insights-page',
    '#ag-profile-home-page',
    '#ag-compact-right-pane-root',
    '#ag-sidebar-account-host',
    '#ag-sidebar-account-popover-host',
    '#ag-sidebar-quota-portal-host',
    '#ag-context-meter-radial-host',
    '#ag-context-meter-csb-float-host',
    '#ag-context-meter-modal-host',
    '[data-ag-radial-top-layer]',
    '[data-ag-csb-float-top-layer]',
    '[data-ag-modal-top-layer]',
    '[data-ag-plugin-i18n="true"]',
    '[data-ag-plugin-i18n]',
    '[data-ag-meter-ui="true"]',
    '[data-ag-ws-owned="true"]',
    '[data-ag-code-collapse-bar="true"]',
    '[data-ag-composer-glow]',
    '[data-ag-media-gallery]',
    '[data-ag-media-lightbox]',
    '#ag-cm-host-settings-nav',
    '#ag-cm-host-settings-page',
    '#ag-cm-host-settings-accounts-nav',
    '#ag-cm-host-settings-compact-nav',
    '#ag-cm-host-accounts-page',
    '[id^="ag-cm-host-"]',
    '#ag-ns-root',
    '.monaco-editor',
    '.xterm',
    '.hljs',
    '[data-language]',
    '[data-code]',
    '[class*="terminal-output"]',
    '[class*="command-output"]',
    '[class*="tool-output"]',
    '[data-testid*="terminal" i]',
    '[data-testid*="code-block" i]',
    '[data-ag-work-steps-ignore="true"]'
  ].join(', ');

  const PLUGIN_OWNED_ROOT_IDS = new Set([
    'ag-context-meter',
    'context-meter-root',
    'ag-meter-root',
    'ag-context-meter-panel',
    'ag-community-lounge-page',
    'ag-context-insights-page',
    'ag-profile-home-page',
    'ag-compact-right-pane-root',
    'ag-sidebar-account-host',
    'ag-sidebar-account-popover-host',
    'ag-sidebar-quota-portal-host',
    'ag-context-meter-radial-host',
    'ag-context-meter-csb-float-host',
    'ag-context-meter-modal-host',
    'ag-ns-root'
  ]);

  function isPluginOwnedSubtree(node) {
    if (!node) return false;
    let cur = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
    let depth = 0;
    while (cur && depth < 24) {
      if (cur.nodeType === 1) {
        const id = cur.id;
        if (id && (PLUGIN_OWNED_ROOT_IDS.has(id) || id.startsWith('ag-cm-host-') || id.startsWith('ag-sidebar-account-') || id.startsWith('ag-sidebar-quota-'))) {
          return true;
        }
        if (typeof cur.getAttribute === 'function') {
          if (cur.getAttribute('data-ag-plugin-i18n') !== null) return true;
          if (cur.getAttribute('data-ag-ws-owned') === 'true') return true;
          if (cur.getAttribute('data-ag-meter-ui') === 'true') return true;
          if (cur.getAttribute('data-ag-work-steps-ignore') === 'true') return true;
          if (cur.getAttribute('data-ag-code-collapse-bar') === 'true') return true;
          if (cur.getAttribute('data-ag-composer-glow') !== null) return true;
          if (cur.getAttribute('data-ag-media-gallery') !== null) return true;
          if (cur.getAttribute('data-ag-media-lightbox') !== null) return true;
          if (cur.getAttribute('data-ag-radial-top-layer') !== null) return true;
          if (cur.getAttribute('data-ag-csb-float-top-layer') !== null) return true;
          if (cur.getAttribute('data-ag-modal-top-layer') !== null) return true;
        }
      }
      cur = cur.parentElement || cur.parentNode;
      depth += 1;
    }
    return false;
  }

  const MARKDOWN_BODY_SELECTORS = [
    '.markdown-body',
    '[data-markdown-root]',
    '[data-testid="assistant-markdown"]',
    '[data-testid="response-markdown"]',
    '[data-testid="final-response"]',
    '[data-testid="planner-response-text"]',
    '[data-testid="assistant-response-text"]',
    '[data-testid="model-response-text"]',
    '[class*="markdown-body" i]',
    '[class*="markdown-content" i]'
  ].join(', ');

  const THOUGHT_BODY_SELECTORS = [
    '[data-testid="thinking-collapsible-content"]',
    '[data-testid="thought-collapsible-content"]',
    '[data-testid*="thinking-collapsible-content" i]',
    '[data-testid*="thought-collapsible-content" i]',
    '[data-testid*="thought-content" i]',
    '[data-testid*="thought-body" i]',
    '[data-testid*="thinking-content" i]',
    '[data-testid*="thinking-body" i]',
    '[class*="thought-content" i]',
    '[class*="thought-body" i]',
    '[class*="thinking-content" i]',
    '[class*="thinking-body" i]',
    '[data-ag-thought-body="true"]'
  ].join(', ');

  const THOUGHT_CONTAINER_SELECTORS = [
    '[data-testid*="thought" i]',
    '[data-testid*="thinking" i]',
    '[class*="thought" i]',
    '[class*="thinking" i]',
    '[data-testid="worked-for-collapsible"]'
  ].join(', ');

  const STEP_SCOPE_SELECTORS = [
    '[data-testid="agent-response"]',
    '[data-testid="assistant-message"]',
    '[data-testid="worked-for-collapsible"]',
    '[data-testid="mcp-tool-step"]',
    '[data-role="assistant"]',
    '[data-bubble-side="left"]',
    '[data-testid*="work-step" i]',
    '[data-testid*="tool-step" i]',
    '[data-testid*="thought" i]',
    '[data-testid*="thinking" i]',
    '[class*="work-step" i]',
    '[class*="tool-step" i]',
    '[class*="agent-step" i]',
    '[data-ag-work-steps-scope="true"]'
  ].join(', ');

  function formatDurationZh(raw, targetLang) {
    const s = String(raw || '').trim();
    if (!s) return '';
    const dict = pickLocaleTable(WORK_STEPS_ZH_DICT, targetLang);
    if (/^<\s*1\s*m(?:in(?:ute)?s?)?$/i.test(s)) return dict.lessThanOneMin;
    const hMatch = s.match(/(\d+)\s*h(?:(?:ou)?rs?)?\b/i);
    const mMatch = s.match(/(\d+)\s*m(?:in(?:ute)?s?)?\b/i);
    const sMatch = s.match(/(\d+(?:\.\d+)?)\s*s(?:ec(?:ond)?s?)?\b/i);
    if (!hMatch && !mMatch && !sMatch) return s;
    const unitSep = dict.durationUnitSpace !== undefined ? dict.durationUnitSpace : ' ';
    const partSep = dict.durationPartSep !== undefined ? dict.durationPartSep : ' ';
    const minUnit = (sMatch || hMatch) ? dict.minuteShortUnit : dict.minuteFullUnit;
    const parts = [];
    if (hMatch) parts.push(`${hMatch[1]}${unitSep}${dict.hourUnit}`);
    if (mMatch) parts.push(`${mMatch[1]}${unitSep}${minUnit}`);
    if (sMatch) parts.push(`${sMatch[1]}${unitSep}${dict.secondUnit}`);
    return parts.join(partSep);
  }

  function translateFixedSummaryPhrases(text, targetLang) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return null;
    const clauseMap = pickLocaleTable(FIXED_SUMMARY_CLAUSE_MAP, targetLang);
    const dict = pickLocaleTable(WORK_STEPS_ZH_DICT, targetLang);
    const arrowMatch = trimmed.match(/^(.*?)(\s*[›>⌄v])?$/);
    const body = (arrowMatch ? arrowMatch[1] : trimmed).trim();
    const arrow = arrowMatch && arrowMatch[2] ? arrowMatch[2] : '';
    const clauses = body.split(/\s*,\s*/).filter(Boolean);
    if (clauses.length === 0) return null;
    const translatedClauses = [];
    for (let i = 0; i < clauses.length; i++) {
      const key = clauses[i].toLowerCase().replace(/\s+/g, ' ').trim();
      if (!Object.prototype.hasOwnProperty.call(clauseMap, key)) {
        return null;
      }
      translatedClauses.push(clauseMap[key]);
    }
    return translatedClauses.join(dict.clauseJoiner) + arrow;
  }

  function countEnglishWords(text) {
    const m = String(text || '').match(/\b[A-Za-z]{2,}\b/g);
    return m ? m.length : 0;
  }

  function isAlreadyMostlyChinese(text) {
    const s = String(text || '').trim();
    if (!s) return true;
    const cjk = (s.match(/[\u4e00-\u9fff]/g) || []).length;
    const enWords = countEnglishWords(s);
    if (enWords < 2) return cjk > 0 || enWords === 0;
    return cjk >= enWords * 1.5;
  }

  function safeClosest(el, selector) {
    if (!el || el.nodeType !== 1 || typeof el.closest !== 'function') return null;
    try {
      return el.closest(selector);
    } catch {
      return null;
    }
  }

  function isInsideThoughtBody(el) {
    if (!el || el.nodeType !== 1) return false;
    if (isThinkingCollapsibleTriggerElement(el) || isInsideButtonOrOfficialResponse(el)) {
      return false;
    }
    if (safeClosest(el, THOUGHT_BODY_SELECTORS)) return true;
    const thoughtHost = safeClosest(el, THOUGHT_CONTAINER_SELECTORS);
    if (thoughtHost) {
      const tag = el.tagName ? el.tagName.toUpperCase() : '';
      if (tag === 'P' || tag === 'LI' || safeClosest(el, 'p, li')) return true;
    }
    return Boolean(findTriggerBasedThoughtInfo(el));
  }

  const HARD_FORBIDDEN_CLASS_TOKENS = new Set([
    'surface-composer',
    'monaco-editor',
    'xterm',
    'hljs'
  ]);

  const USER_TESTIDS = new Set([
    'user-message',
    'user-input-step',
    'user-message-content'
  ]);

  const MARKDOWN_TESTIDS = new Set([
    'assistant-markdown',
    'response-markdown',
    'final-response',
    'planner-response-text',
    'assistant-response-text',
    'model-response-text'
  ]);

  const OFFICIAL_RESPONSE_TESTIDS = new Set([
    'planner-response-text',
    'assistant-response-text',
    'model-response-text',
    'final-response',
    'assistant-markdown',
    'response-markdown'
  ]);

  const TRIGGER_SEARCH_STOP_TAGS = new Set([
    'MAIN',
    'BODY',
    'HTML'
  ]);

  const TRIGGER_SEARCH_STOP_TESTIDS = new Set([
    'agent-response',
    'assistant-message',
    'worked-for-collapsible',
    'conversation-view',
    'message-list'
  ]);

  const TRIGGER_PARENT_HARD_STOP_TESTIDS = new Set([
    'conversation-view',
    'message-list'
  ]);

  const SESSION_CONTAINER_ATTRS = [
    'data-cascade-id',
    'data-conversation-id',
    'data-session-id',
    'data-pane-id',
    'data-chat-id',
    'data-thread-id'
  ];

  const ANCESTRY_FLAG_HARD_FORBIDDEN = 1;
  const ANCESTRY_FLAG_MARKDOWN_BODY = 2;
  const ANCESTRY_FLAG_THOUGHT_BODY = 4;
  const ANCESTRY_FLAG_THOUGHT_CONTAINER = 8;
  const ANCESTRY_FLAG_PARA_OR_LI = 16;

  const HARD_FORBIDDEN_EXIST_ATTRS = new Set([
    'data-language',
    'data-code',
    'data-ag-plugin-i18n',
    'data-ag-composer-glow',
    'data-ag-media-gallery',
    'data-ag-media-lightbox',
    'data-ag-radial-top-layer',
    'data-ag-csb-float-top-layer',
    'data-ag-modal-top-layer'
  ]);

  const HARD_FORBIDDEN_TRUE_ATTRS = new Set([
    'contenteditable',
    'data-ag-meter-ui',
    'data-ag-ws-owned',
    'data-ag-code-collapse-bar',
    'data-ag-work-steps-ignore'
  ]);

  function readElementClassName(el) {
    if (typeof el.className === 'string') return el.className;
    if (typeof el.getAttribute === 'function') {
      const attrCls = el.getAttribute('class');
      if (typeof attrCls === 'string') return attrCls;
    }
    return '';
  }

  function readElementId(el) {
    if (typeof el.id === 'string') return el.id;
    if (typeof el.getAttribute === 'function') {
      const attrId = el.getAttribute('id');
      if (typeof attrId === 'string') return attrId;
    }
    return '';
  }

  function isThoughtBodyTestIdLower(testIdLower) {
    if (!testIdLower || testIdLower.includes('trigger')) return false;
    return (
      testIdLower.includes('thinking-collapsible-content')
      || testIdLower.includes('thought-collapsible-content')
      || testIdLower.includes('thought-content')
      || testIdLower.includes('thought-body')
      || testIdLower.includes('thinking-content')
      || testIdLower.includes('thinking-body')
    );
  }

  function applyTestIdAncestryFlags(testId, flags) {
    if (!testId) return flags;
    if (USER_TESTIDS.has(testId)) return ANCESTRY_FLAG_HARD_FORBIDDEN;
    const testIdLower = testId.toLowerCase();
    if (testIdLower.includes('terminal') || testIdLower.includes('code-block')) {
      return ANCESTRY_FLAG_HARD_FORBIDDEN;
    }
    if (OFFICIAL_RESPONSE_TESTIDS.has(testId) || OFFICIAL_RESPONSE_TESTIDS.has(testIdLower)) {
      return ANCESTRY_FLAG_HARD_FORBIDDEN;
    }
    if (MARKDOWN_TESTIDS.has(testId) || MARKDOWN_TESTIDS.has(testIdLower)) {
      flags |= ANCESTRY_FLAG_MARKDOWN_BODY;
    }
    if (isThoughtBodyTestIdLower(testIdLower)) {
      flags |= ANCESTRY_FLAG_THOUGHT_BODY | ANCESTRY_FLAG_THOUGHT_CONTAINER;
    } else if (
      testId === 'worked-for-collapsible'
      || testIdLower.includes('thought')
      || testIdLower.includes('thinking')
    ) {
      flags |= ANCESTRY_FLAG_THOUGHT_CONTAINER;
    }
    return flags;
  }

  function computeSelfAncestryFlags(el) {
    let flags = 0;
    const tag = el.tagName ? String(el.tagName).toUpperCase() : '';
    if (FORBIDDEN_TAGS.has(tag) || el.isContentEditable === true) {
      return ANCESTRY_FLAG_HARD_FORBIDDEN;
    }
    if (tag === 'P' || tag === 'LI') {
      flags |= ANCESTRY_FLAG_PARA_OR_LI;
    }

    const id = readElementId(el);
    if (
      id
      && (
        PLUGIN_OWNED_ROOT_IDS.has(id)
        || id.startsWith('ag-cm-host-')
        || id.startsWith('ag-sidebar-account-')
        || id.startsWith('ag-sidebar-quota-')
      )
    ) {
      return ANCESTRY_FLAG_HARD_FORBIDDEN;
    }

    const cls = readElementClassName(el);
    if (cls) {
      const clsLower = cls.toLowerCase();
      if (
        cls.includes('terminal-output')
        || cls.includes('command-output')
        || cls.includes('tool-output')
      ) {
        return ANCESTRY_FLAG_HARD_FORBIDDEN;
      }
      const tokens = cls.split(/\s+/);
      for (let i = 0; i < tokens.length; i++) {
        if (HARD_FORBIDDEN_CLASS_TOKENS.has(tokens[i])) {
          return ANCESTRY_FLAG_HARD_FORBIDDEN;
        }
        if (tokens[i] === 'markdown-body') {
          flags |= ANCESTRY_FLAG_MARKDOWN_BODY;
        }
      }
      if (clsLower.includes('markdown-body') || clsLower.includes('markdown-content')) {
        flags |= ANCESTRY_FLAG_MARKDOWN_BODY;
      }
      if (
        clsLower.includes('thought-content')
        || clsLower.includes('thought-body')
        || clsLower.includes('thinking-content')
        || clsLower.includes('thinking-body')
      ) {
        flags |= ANCESTRY_FLAG_THOUGHT_BODY | ANCESTRY_FLAG_THOUGHT_CONTAINER;
      } else if (clsLower.includes('thought') || clsLower.includes('thinking')) {
        flags |= ANCESTRY_FLAG_THOUGHT_CONTAINER;
      }
    }

    const nativeAttrs = el.attributes;
    if (nativeAttrs && typeof nativeAttrs.length === 'number') {
      for (let i = 0; i < nativeAttrs.length; i++) {
        const attr = nativeAttrs[i];
        if (!attr || !attr.name) continue;
        const name = attr.name;
        const val = attr.value;
        if (HARD_FORBIDDEN_EXIST_ATTRS.has(name)) {
          return ANCESTRY_FLAG_HARD_FORBIDDEN;
        }
        if (HARD_FORBIDDEN_TRUE_ATTRS.has(name)) {
          if (val === 'true') return ANCESTRY_FLAG_HARD_FORBIDDEN;
          continue;
        }
        if (name === 'data-role') {
          if (val === 'user') return ANCESTRY_FLAG_HARD_FORBIDDEN;
        } else if (name === 'data-bubble-side') {
          if (val === 'right') return ANCESTRY_FLAG_HARD_FORBIDDEN;
        } else if (name === 'data-markdown-root') {
          flags |= ANCESTRY_FLAG_MARKDOWN_BODY;
        } else if (name === 'data-ag-thought-body') {
          if (val === 'true') flags |= ANCESTRY_FLAG_THOUGHT_BODY;
        } else if (name === 'data-testid') {
          flags = applyTestIdAncestryFlags(val, flags);
          if (flags === ANCESTRY_FLAG_HARD_FORBIDDEN) return ANCESTRY_FLAG_HARD_FORBIDDEN;
        }
      }
      return flags;
    }

    if (typeof el.getAttribute === 'function') {
      const testId = el.getAttribute('data-testid');
      if (testId) {
        flags = applyTestIdAncestryFlags(testId, flags);
        if (flags === ANCESTRY_FLAG_HARD_FORBIDDEN) return ANCESTRY_FLAG_HARD_FORBIDDEN;
      }
      if (el.getAttribute('contenteditable') === 'true') {
        return ANCESTRY_FLAG_HARD_FORBIDDEN;
      }
      if (el.getAttribute('data-role') === 'user' || el.getAttribute('data-bubble-side') === 'right') {
        return ANCESTRY_FLAG_HARD_FORBIDDEN;
      }
      if (
        el.getAttribute('data-language') !== null
        || el.getAttribute('data-code') !== null
        || el.getAttribute('data-ag-plugin-i18n') !== null
        || el.getAttribute('data-ag-meter-ui') === 'true'
        || el.getAttribute('data-ag-ws-owned') === 'true'
        || el.getAttribute('data-ag-code-collapse-bar') === 'true'
        || el.getAttribute('data-ag-composer-glow') !== null
        || el.getAttribute('data-ag-media-gallery') !== null
        || el.getAttribute('data-ag-media-lightbox') !== null
        || el.getAttribute('data-ag-radial-top-layer') !== null
        || el.getAttribute('data-ag-csb-float-top-layer') !== null
        || el.getAttribute('data-ag-modal-top-layer') !== null
        || el.getAttribute('data-ag-work-steps-ignore') === 'true'
      ) {
        return ANCESTRY_FLAG_HARD_FORBIDDEN;
      }
      if (el.getAttribute('data-markdown-root') !== null) {
        flags |= ANCESTRY_FLAG_MARKDOWN_BODY;
      }
      if (el.getAttribute('data-ag-thought-body') === 'true') {
        flags |= ANCESTRY_FLAG_THOUGHT_BODY;
      }
    }

    return flags;
  }

  function isForbiddenFromAncestryFlags(flags) {
    if ((flags & ANCESTRY_FLAG_HARD_FORBIDDEN) !== 0) return true;
    if ((flags & ANCESTRY_FLAG_MARKDOWN_BODY) !== 0) {
      const insideThoughtBody = (flags & ANCESTRY_FLAG_THOUGHT_BODY) !== 0
        || (((flags & ANCESTRY_FLAG_THOUGHT_CONTAINER) !== 0) && ((flags & ANCESTRY_FLAG_PARA_OR_LI) !== 0));
      if (!insideThoughtBody) return true;
    }
    return false;
  }

  function isInsideThoughtBodyFromFlags(flags) {
    return (flags & ANCESTRY_FLAG_THOUGHT_BODY) !== 0
      || (((flags & ANCESTRY_FLAG_THOUGHT_CONTAINER) !== 0) && ((flags & ANCESTRY_FLAG_PARA_OR_LI) !== 0));
  }

  function getPrevElementSiblingSafe(el) {
    if (!el) return null;
    if (el.previousElementSibling !== undefined) return el.previousElementSibling;
    const parent = el.parentElement || el.parentNode;
    if (!parent) return null;
    const kids = parent.children || parent.childNodes;
    if (!kids || typeof kids.length !== 'number') return null;
    let prev = null;
    for (let i = 0; i < kids.length; i++) {
      const ch = kids[i];
      if (ch === el) return prev;
      if (ch && ch.nodeType === 1) prev = ch;
    }
    return null;
  }

  function getFirstElementChildSafe(el) {
    if (!el) return null;
    if (el.firstElementChild !== undefined) return el.firstElementChild;
    const kids = el.children || el.childNodes;
    if (!kids || typeof kids.length !== 'number') return null;
    for (let i = 0; i < kids.length; i++) {
      if (kids[i] && kids[i].nodeType === 1) return kids[i];
    }
    return null;
  }

  function containsNodeSafe(rootEl, targetNode) {
    if (!rootEl || !targetNode) return false;
    if (typeof rootEl.contains === 'function') {
      try { return rootEl.contains(targetNode); } catch { }
    }
    let cur = targetNode;
    let depth = 0;
    while (cur && depth < 48) {
      if (cur === rootEl) return true;
      cur = cur.parentElement || cur.parentNode;
      depth++;
    }
    return false;
  }

  function readBoundedHeaderText(el) {
    if (!el) return '';
    if (el.nodeType === 3) return String(el.nodeValue || '');
    const stack = [el];
    let out = '';
    let visited = 0;
    while (stack.length > 0 && visited < 24 && out.length < 160) {
      const cur = stack.pop();
      if (!cur) continue;
      visited++;
      if (cur.nodeType === 3) {
        out += String(cur.nodeValue || '');
      } else if (cur.nodeType === 1) {
        const tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
        if (FORBIDDEN_TAGS.has(tag)) continue;
        const kids = cur.childNodes;
        if (kids && kids.length > 0) {
          for (let i = kids.length - 1; i >= 0; i--) {
            stack.push(kids[i]);
          }
        } else if (cur === el && typeof cur.textContent === 'string') {
          out += cur.textContent;
        }
      }
    }
    return out;
  }

  function getElementChildCountSafe(el) {
    if (!el || el.nodeType !== 1) return 0;
    if (typeof el.childElementCount === 'number') return el.childElementCount;
    if (el.children && typeof el.children.length === 'number') return el.children.length;
    const kids = el.childNodes;
    if (!kids || typeof kids.length !== 'number') return 0;
    let count = 0;
    for (let i = 0; i < kids.length; i++) {
      if (kids[i] && kids[i].nodeType === 1) count++;
    }
    return count;
  }

  function isExplicitThinkingTriggerTestId(rawTestId) {
    if (!rawTestId) return false;
    const tid = String(rawTestId).trim().toLowerCase();
    return tid === 'thinking-collapsible-trigger' || tid === 'thought-collapsible-trigger';
  }

  function isThinkingCollapsibleTriggerElement(el) {
    if (!el || el.nodeType !== 1) return false;
    const tid = typeof el.getAttribute === 'function' ? el.getAttribute('data-testid') : '';
    if (isExplicitThinkingTriggerTestId(tid)) return true;
    const tag = el.tagName ? String(el.tagName).toUpperCase() : '';
    if (tag === 'BUTTON') {
      const txt = readBoundedHeaderText(el).trim();
      if (txt && (COMPLETED_THOUGHT_HEADER_RE.test(txt) || ACTIVE_THOUGHT_HEADER_RE.test(txt))) {
        return true;
      }
    }
    return false;
  }

  function isInsideButtonOrOfficialResponse(el) {
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 16) {
      const tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
      if (tag === 'BUTTON' || tag === 'SUMMARY') return true;
      if (typeof cur.getAttribute === 'function') {
        if (cur.getAttribute('role') === 'button') return true;
        const tid = cur.getAttribute('data-testid');
        if (tid) {
          const tidLower = String(tid).trim().toLowerCase();
          if (isExplicitThinkingTriggerTestId(tidLower)) return true;
          if (OFFICIAL_RESPONSE_TESTIDS.has(tid) || OFFICIAL_RESPONSE_TESTIDS.has(tidLower)) {
            return true;
          }
        }
      }
      if (TRIGGER_SEARCH_STOP_TAGS.has(tag)) break;
      cur = cur.parentElement;
      depth++;
    }
    return false;
  }

  function isSingleElementBodyBlockFeature(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName ? String(el.tagName).toUpperCase() : '';
    if (tag === 'P' || tag === 'LI' || tag === 'PRE') return true;
    const clsLower = readElementClassName(el).toLowerCase();
    if (clsLower.includes('markdown-body') || clsLower.includes('markdown-content')) return true;
    if (typeof el.getAttribute === 'function') {
      if (el.getAttribute('data-markdown-root') !== null) return true;
      if (el.getAttribute('data-ag-thought-body') === 'true') return true;
      const tid = el.getAttribute('data-testid');
      if (tid) {
        const tidLower = String(tid).trim().toLowerCase();
        if (
          OFFICIAL_RESPONSE_TESTIDS.has(tidLower)
          || (!tidLower.includes('trigger') && tidLower.includes('collapsible-content'))
          || isThoughtBodyTestIdLower(tidLower)
        ) {
          return true;
        }
      }
    }
    return false;
  }

  function isOrContainsBodyContentBlock(rootEl) {
    if (!rootEl || rootEl.nodeType !== 1) return false;
    if (isSingleElementBodyBlockFeature(rootEl)) return true;
    if (typeof rootEl.querySelector === 'function') {
      try {
        if (rootEl.querySelector('p, li, pre, .markdown-body, [data-markdown-root], [data-testid*="collapsible-content" i], [data-ag-thought-body="true"]')) {
          return true;
        }
      } catch { }
    }
    const stack = [rootEl];
    let visited = 0;
    while (stack.length > 0 && visited < 96) {
      const cur = stack.pop();
      if (!cur || cur.nodeType !== 1) continue;
      visited++;
      if (cur !== rootEl && isSingleElementBodyBlockFeature(cur)) return true;
      const kids = cur.children || cur.childNodes;
      if (kids && kids.length > 0) {
        for (let i = kids.length - 1; i >= 0; i--) {
          if (kids[i] && kids[i].nodeType === 1) stack.push(kids[i]);
        }
      }
    }
    return false;
  }

  function hasNonEmptyDirectTextNode(el) {
    const kids = el && el.childNodes;
    if (!kids || typeof kids.length !== 'number') return false;
    for (let i = 0; i < kids.length; i++) {
      const ch = kids[i];
      if (ch && ch.nodeType === 3 && String(ch.nodeValue || '').trim()) return true;
    }
    return false;
  }

  function hasPrecedingBodyBlockInParent(parentEl, targetChild, triggerSib) {
    const kids = parentEl.children || parentEl.childNodes;
    if (!kids || typeof kids.length !== 'number') return false;
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (k === targetChild) break;
      if (!k || k.nodeType !== 1 || k === triggerSib) continue;
      if (isOrContainsBodyContentBlock(k)) return true;
    }
    return false;
  }

  function isTriggerSearchStopNode(el) {
    if (!el || el.nodeType !== 1) return true;
    const tag = el.tagName ? String(el.tagName).toUpperCase() : '';
    if (TRIGGER_SEARCH_STOP_TAGS.has(tag)) return true;
    if (typeof el.getAttribute === 'function') {
      const tid = el.getAttribute('data-testid');
      if (tid && TRIGGER_SEARCH_STOP_TESTIDS.has(String(tid).trim().toLowerCase())) {
        return true;
      }
    }
    return false;
  }

  function canParentHostTriggerPairFast(parentEl) {
    if (!parentEl || parentEl.nodeType !== 1) return false;
    const pTag = parentEl.tagName ? String(parentEl.tagName).toUpperCase() : '';
    if (pTag === 'HTML') return false;
    const count = getElementChildCountSafe(parentEl);
    if (count < 2 || count > 24) return false;
    const pTid = typeof parentEl.getAttribute === 'function'
      ? String(parentEl.getAttribute('data-testid') || '').trim().toLowerCase()
      : '';
    if (pTid && TRIGGER_PARENT_HARD_STOP_TESTIDS.has(pTid)) return false;
    return true;
  }

  function isTriggerElementExpandedOpen(el) {
    if (!el || el.nodeType !== 1 || typeof el.getAttribute !== 'function') return true;
    const ariaExpanded = el.getAttribute('aria-expanded');
    const dataState = el.getAttribute('data-state');
    return ariaExpanded !== 'false' && dataState !== 'closed';
  }

  function findWrappedThinkingTriggerButton(wrapperEl) {
    if (!wrapperEl || wrapperEl.nodeType !== 1) return null;
    if (!isTriggerElementExpandedOpen(wrapperEl)) return null;
    const wrapperTid = typeof wrapperEl.getAttribute === 'function'
      ? String(wrapperEl.getAttribute('data-testid') || '').trim().toLowerCase()
      : '';
    if (TRIGGER_SEARCH_STOP_TESTIDS.has(wrapperTid) || OFFICIAL_RESPONSE_TESTIDS.has(wrapperTid)) {
      return null;
    }
    if (hasNonEmptyDirectTextNode(wrapperEl)) return null;
    const childCount = getElementChildCountSafe(wrapperEl);
    if (childCount < 1 || childCount > 4) return null;
    const kids = wrapperEl.children || wrapperEl.childNodes;
    if (!kids || typeof kids.length !== 'number') return null;
    for (let i = 0; i < kids.length; i++) {
      const ch = kids[i];
      if (!ch || ch.nodeType !== 1) continue;
      if (isThinkingCollapsibleTriggerElement(ch)) {
        return isTriggerElementExpandedOpen(ch) ? ch : null;
      }
      if (!hasNonEmptyDirectTextNode(ch) && getElementChildCountSafe(ch) >= 1 && getElementChildCountSafe(ch) <= 3) {
        const subKids = ch.children || ch.childNodes;
        if (subKids && typeof subKids.length === 'number') {
          for (let j = 0; j < subKids.length; j++) {
            const sub = subKids[j];
            if (sub && sub.nodeType === 1 && isThinkingCollapsibleTriggerElement(sub)) {
              return (isTriggerElementExpandedOpen(ch) && isTriggerElementExpandedOpen(sub)) ? sub : null;
            }
          }
        }
      }
    }
    return null;
  }

  function findTriggerBasedThoughtInfo(el) {
    if (!el || el.nodeType !== 1) return null;
    if (isTriggerSearchStopNode(el)) return null;
    if (isThinkingCollapsibleTriggerElement(el) || isInsideButtonOrOfficialResponse(el)) {
      return null;
    }
    let child = el;
    let depth = 0;
    while (child && child.nodeType === 1 && depth < 10) {
      if (depth > 0 && isTriggerSearchStopNode(child)) break;
      const cur = child.parentElement;
      if (!cur || cur.nodeType !== 1) break;
      const curTag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
      if (curTag === 'HTML') break;
      const curTid = typeof cur.getAttribute === 'function'
        ? String(cur.getAttribute('data-testid') || '').trim().toLowerCase()
        : '';
      if (curTid && TRIGGER_PARENT_HARD_STOP_TESTIDS.has(curTid)) break;

      const curChildCount = getElementChildCountSafe(cur);
      if (curChildCount >= 2 && curChildCount <= 24) {
        let sib = getPrevElementSiblingSafe(child);
        let hop = 0;
        while (sib && hop < 4) {
          if (isOrContainsBodyContentBlock(sib)) {
            break;
          }
          if (isThinkingCollapsibleTriggerElement(sib)) {
            if (isTriggerElementExpandedOpen(sib) && !hasPrecedingBodyBlockInParent(cur, child, sib)) {
              return { headerEl: sib, bodyEl: child, cardEl: cur };
            }
            break;
          }
          const wrappedTrigger = findWrappedThinkingTriggerButton(sib);
          if (wrappedTrigger && !hasPrecedingBodyBlockInParent(cur, child, sib)) {
            return { headerEl: wrappedTrigger, bodyEl: child, cardEl: cur };
          }
          sib = getPrevElementSiblingSafe(sib);
          hop++;
        }
      }

      child = cur;
      depth++;
    }
    return null;
  }

  function hasElementActiveThoughtAnimClass(el) {
    if (!el || el.nodeType !== 1) return false;
    const cls = readElementClassName(el);
    if (!cls) return false;
    const tokens = cls.split(/\s+/);
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i] === 'animate-shimmer-text' || tokens[i] === 'animate-pulse') {
        return true;
      }
    }
    return false;
  }

  function hasHeaderActiveAnimation(headerEl) {
    if (!headerEl || headerEl.nodeType !== 1) return false;
    if (hasElementActiveThoughtAnimClass(headerEl)) return true;
    if (typeof headerEl.querySelector === 'function') {
      try {
        return Boolean(headerEl.querySelector('.animate-shimmer-text, .animate-pulse'));
      } catch { }
    }
    const stack = [headerEl];
    let visited = 0;
    while (stack.length > 0 && visited < 32) {
      const cur = stack.pop();
      if (!cur || cur.nodeType !== 1) continue;
      visited++;
      if (cur !== headerEl && hasElementActiveThoughtAnimClass(cur)) return true;
      const kids = cur.children || cur.childNodes;
      if (kids && kids.length > 0) {
        for (let i = kids.length - 1; i >= 0; i--) {
          if (kids[i] && kids[i].nodeType === 1) stack.push(kids[i]);
        }
      }
    }
    return false;
  }

  function readHeaderDataActiveValue(headerEl) {
    if (!headerEl || headerEl.nodeType !== 1) return null;
    if (typeof headerEl.getAttribute === 'function') {
      const direct = headerEl.getAttribute('data-active');
      if (direct === 'true' || direct === 'false') return direct;
    }
    if (getElementChildCountSafe(headerEl) === 1) {
      const onlyChild = getFirstElementChildSafe(headerEl);
      if (onlyChild && typeof onlyChild.getAttribute === 'function') {
        const inner = onlyChild.getAttribute('data-active');
        if (inner === 'true' || inner === 'false') return inner;
      }
    }
    return null;
  }

  function isSelfThoughtBodyContainer(el) {
    if (!el || el.nodeType !== 1) return false;
    if (typeof el.getAttribute === 'function') {
      if (el.getAttribute('data-ag-thought-body') === 'true') return true;
      const tid = String(el.getAttribute('data-testid') || '').toLowerCase();
      if (isThoughtBodyTestIdLower(tid)) {
        return true;
      }
    }
    const cls = readElementClassName(el).toLowerCase();
    if (cls.includes('trigger')) return false;
    return (
      cls.includes('thinking-collapsible-content')
      || cls.includes('thought-collapsible-content')
      || cls.includes('thought-content')
      || cls.includes('thought-body')
      || cls.includes('thinking-content')
      || cls.includes('thinking-body')
    );
  }

  function isSingleThoughtCardElement(el) {
    if (!el || el.nodeType !== 1 || isSelfThoughtBodyContainer(el)) return false;
    const tag = el.tagName ? String(el.tagName).toUpperCase() : '';
    if (tag === 'BUTTON' || tag === 'SUMMARY') return false;
    if (tag === 'DETAILS') return true;
    const tid = typeof el.getAttribute === 'function'
      ? String(el.getAttribute('data-testid') || '')
      : '';
    const tidLower = tid.toLowerCase();
    if (
      tidLower.includes('trigger')
      || tid === 'worked-for-collapsible'
      || tid === 'agent-response'
      || tid === 'assistant-message'
      || tid === 'conversation-view'
      || tid === 'message-list'
    ) {
      return false;
    }
    if (tidLower.includes('thought') || tidLower.includes('thinking')) return true;
    const clsLower = readElementClassName(el).toLowerCase();
    if (clsLower.includes('steps-timeline')) return false;
    return clsLower.includes('thought') || clsLower.includes('thinking');
  }

  function isForbiddenElement(el) {
    if (!el || el.nodeType !== 1) return true;
    let cur = el;
    let depth = 0;
    while (cur && depth < 40) {
      if (cur.nodeType === 1) {
        const tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
        if (FORBIDDEN_TAGS.has(tag)) return true;
        if (cur.isContentEditable === true) return true;
      }
      cur = cur.parentElement;
      depth++;
    }
    if (safeClosest(el, FORBIDDEN_SELECTORS)) return true;
    if (safeClosest(el, MARKDOWN_BODY_SELECTORS) && !isInsideThoughtBody(el)) {
      return true;
    }
    return false;
  }

  function isInStepScope(el) {
    if (!el || el.nodeType !== 1) return false;
    return Boolean(safeClosest(el, STEP_SCOPE_SELECTORS));
  }

  function preserveOuterWhitespace(rawText, innerTranslated) {
    const lead = rawText.match(/^\s*/)?.[0] || '';
    const trail = rawText.match(/\s*$/)?.[0] || '';
    return `${lead}${innerTranslated}${trail}`;
  }

  function getDirectTextNodes(el) {
    const out = [];
    if (!el || !el.childNodes) return out;
    for (let i = 0; i < el.childNodes.length; i++) {
      const ch = el.childNodes[i];
      if (ch && ch.nodeType === 3 && String(ch.nodeValue || '').trim()) {
        out.push(ch);
      }
    }
    return out;
  }

  function findRowContainer(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.children && el.children.length > 0) return el;
    const parent = el.parentElement;
    if (!parent) return el;
    const pTag = parent.tagName ? parent.tagName.toUpperCase() : '';
    if (pTag === 'BODY' || pTag === 'HTML' || pTag === 'MAIN' || pTag === 'SECTION' || pTag === 'UL' || pTag === 'OL') {
      return el;
    }
    return parent;
  }

  function hasWalkableDescendant(rootNode) {
    if (!rootNode) return false;
    const kids = rootNode.childNodes || rootNode.children;
    if (!kids || kids.length === 0) return false;
    for (let i = 0; i < kids.length; i++) {
      const ch = kids[i];
      if (ch && (ch.nodeType === 1 || ch.nodeType === 3 || ch.nodeType === 11)) return true;
    }
    return false;
  }

  function createDualNodeFilter(acceptFn) {
    const filterFn = (node) => acceptFn(node);
    filterFn.acceptNode = filterFn;
    return filterFn;
  }

  function findFollowingTextNodesInRow(rowEl, afterNode) {
    if (!rowEl || typeof rowEl.ownerDocument?.createTreeWalker !== 'function') return [];
    const doc = rowEl.ownerDocument;
    let filterInvoked = false;
    const filter = createDualNodeFilter((node) => {
      filterInvoked = true;
      if (!node) return NODE_FILTER_SKIP;
      if (node.nodeType === 1) {
        const tag = node.tagName ? String(node.tagName).toUpperCase() : '';
        if (FORBIDDEN_TAGS.has(tag) || isForbiddenElement(node)) return NODE_FILTER_REJECT;
        return NODE_FILTER_SKIP;
      }
      if (node.nodeType === 3) {
        if (!String(node.nodeValue || '').trim()) return NODE_FILTER_SKIP;
        return NODE_FILTER_ACCEPT;
      }
      return NODE_FILTER_SKIP;
    });
    const walker = doc.createTreeWalker(rowEl, TREE_WALKER_SHOW_MASK, filter);
    const out = [];
    let seenAnchor = false;
    let yieldedAny = false;
    let cur = walker.nextNode();
    while (cur) {
      yieldedAny = true;
      if (cur.nodeType === 3) {
        if (cur === afterNode) {
          seenAnchor = true;
        } else if (seenAnchor) {
          const parentEl = cur.parentElement;
          if (parentEl && !isForbiddenElement(parentEl) && String(cur.nodeValue || '').trim()) {
            out.push(cur);
          }
        }
      }
      cur = walker.nextNode();
    }
    if (!yieldedAny && !filterInvoked && hasWalkableDescendant(rowEl)) {
      const stack = [rowEl];
      while (stack.length > 0) {
        const n = stack.pop();
        if (!n) continue;
        if (n.nodeType === 3) {
          if (n === afterNode) {
            seenAnchor = true;
          } else if (seenAnchor) {
            const parentEl = n.parentElement;
            if (parentEl && !isForbiddenElement(parentEl) && String(n.nodeValue || '').trim()) {
              out.push(n);
            }
          }
        } else if (n.nodeType === 1) {
          const tag = n.tagName ? String(n.tagName).toUpperCase() : '';
          if (n !== rowEl && (FORBIDDEN_TAGS.has(tag) || isForbiddenElement(n))) continue;
          const kids = n.childNodes || n.children || [];
          for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
        }
      }
    }
    return out;
  }

  const agyI18nStorageCache = new WeakMap();

  function resolveStorageObject(win) {
    try {
      return win?.localStorage || (typeof localStorage !== 'undefined' ? localStorage : null);
    } catch {
      return null;
    }
  }

  function invalidateAgyI18nEnabledCache(win) {
    const ls = resolveStorageObject(win);
    if (ls && typeof ls === 'object') {
      agyI18nStorageCache.delete(ls);
    }
  }

  function readAgyI18nEnabledCached(win, bypassCache = false) {
    const ls = resolveStorageObject(win);
    if (!ls || typeof ls.getItem !== 'function') return false;
    if (!bypassCache && typeof ls === 'object' && agyI18nStorageCache.has(ls)) {
      return agyI18nStorageCache.get(ls) === true;
    }
    let val = false;
    try {
      val = ls.getItem('agy_i18n_enabled') === 'true';
    } catch {
      val = false;
    }
    if (typeof ls === 'object') {
      agyI18nStorageCache.set(ls, val);
    }
    return val;
  }

  function isChineseClientOrPanelActive(opts = {}) {
    if (opts.forceActiveForTest === true) return true;
    const win = opts.window || (typeof window !== 'undefined' ? window : null);
    try {
      if (win && win.__AGY_I18N_STATE__ && win.__AGY_I18N_STATE__.enabled === true) return true;
    } catch { }
    try {
      const clientLang = typeof opts.getClientLanguage === 'function' ? String(opts.getClientLanguage() || '') : '';
      if (normalizeExactNonEnglishWorkStepsLang(clientLang)) return true;
    } catch { }
    try {
      const panelLang = typeof opts.getPanelLanguage === 'function' ? String(opts.getPanelLanguage() || '') : '';
      if (normalizeExactNonEnglishWorkStepsLang(panelLang)) return true;
    } catch { }
    if (readAgyI18nEnabledCached(win, opts.bypassStorageCache === true)) return true;
    return false;
  }

  function normalizeRoutePathname(loc) {
    if (!loc) return '';
    let rawHref = '';
    let rawPath = '';
    try { rawHref = String(loc.href || '').trim(); } catch { rawHref = ''; }
    try { rawPath = String(loc.pathname || '').trim(); } catch { rawPath = ''; }
    let pathname = '';
    let hashRoute = '';
    if (rawHref) {
      try {
        const u = new URL(rawHref, 'http://localhost');
        pathname = u.pathname || '/';
        if (u.hash && u.hash.startsWith('#/')) {
          const hq = u.hash.indexOf('?');
          hashRoute = (hq >= 0 ? u.hash.slice(0, hq) : u.hash).replace(/\/+$/, '');
        }
      } catch {
        const noHash = rawHref.split('#')[0];
        const noQuery = noHash.split('?')[0];
        pathname = noQuery.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/]*/, '') || '/';
      }
    } else if (rawPath) {
      pathname = rawPath.split('#')[0].split('?')[0] || '/';
    }
    if (!pathname) return '';
    try { pathname = decodeURIComponent(pathname); } catch { }
    pathname = pathname.replace(/\/+$/, '') || '/';
    if (hashRoute) {
      try { hashRoute = decodeURIComponent(hashRoute); } catch { }
      return `${pathname}${hashRoute}`;
    }
    return pathname;
  }

  function normalizeSessionToken(raw) {
    let s = String(raw ?? '').trim();
    if (!s) return '';
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
      s = s.slice(1, -1).trim();
    }
    if (!s) return '';
    const lower = s.toLowerCase();
    if (lower === 'default') return '';
    return lower;
  }

  function extractRouteSessionIds(routePath) {
    const raw = String(routePath || '').trim();
    if (!raw) return [];
    const match = raw.match(/\/c\/([^/?#]+)/i);
    if (!match || !match[1]) return [];
    let seg = match[1];
    try { seg = decodeURIComponent(seg); } catch { }
    const parts = seg.split('+');
    const seen = new Set();
    const out = [];
    for (let i = 0; i < parts.length; i++) {
      const tok = normalizeSessionToken(parts[i]);
      if (tok && !seen.has(tok)) {
        seen.add(tok);
        out.push(tok);
      }
    }
    return out;
  }

  function readFocusedSessionFromLocation(loc) {
    if (!loc) return '';
    let searchStr = '';
    try {
      if (typeof loc.search === 'string' && loc.search) {
        searchStr = loc.search;
      } else if (typeof loc.href === 'string' && loc.href) {
        const u = new URL(loc.href, 'http://localhost');
        searchStr = u.search || '';
        if (!searchStr && u.hash && u.hash.includes('?')) {
          searchStr = u.hash.slice(u.hash.indexOf('?'));
        }
      }
    } catch {
      searchStr = '';
    }
    if (!searchStr) return '';
    try {
      const params = new URLSearchParams(searchStr.startsWith('?') ? searchStr.slice(1) : searchStr);
      return normalizeSessionToken(params.get('focused'));
    } catch {
      return '';
    }
  }

  function readDomNodeSessionId(node) {
    if (!node) return '';
    let cur = node.nodeType === 1 ? node : (node.parentElement || node.parentNode);
    let depth = 0;
    while (cur && depth < 40) {
      if (cur.nodeType === 1 && typeof cur.getAttribute === 'function') {
        for (let i = 0; i < SESSION_CONTAINER_ATTRS.length; i++) {
          const val = cur.getAttribute(SESSION_CONTAINER_ATTRS[i]);
          if (val) {
            const tok = normalizeSessionToken(val);
            if (tok) return tok;
          }
        }
      }
      cur = cur.parentElement || cur.parentNode;
      depth += 1;
    }
    return '';
  }

  function createWorkStepsTranslatorController(options = {}) {
    const doc = options.document || (typeof document !== 'undefined' ? document : null);
    const win = options.window || (typeof window !== 'undefined' ? window : null);
    const translateBatchFn = typeof options.translateBatch === 'function' ? options.translateBatch : null;
    const getTargetLang = typeof options.getTargetLang === 'function'
      ? options.getTargetLang
      : () => 'zh-CN';
    const microBatchDelayMs = Number.isFinite(Number(options.microBatchDelayMs))
      ? Math.max(0, Number(options.microBatchDelayMs))
      : MICRO_BATCH_DELAY_MS;
    const streamDebounceMs = Number.isFinite(Number(options.streamDebounceMs))
      ? Math.max(0, Number(options.streamDebounceMs))
      : STREAM_DEBOUNCE_MS;
    const thoughtStreamQuietMs = Number.isFinite(Number(options.thoughtStreamQuietMs))
      ? Math.max(0, Number(options.thoughtStreamQuietMs))
      : DEFAULT_THOUGHT_STREAM_QUIET_MS;
    const maxThoughtStreamWaitMs = Number.isFinite(Number(options.maxThoughtStreamWaitMs)) && Number(options.maxThoughtStreamWaitMs) > 0
      ? Math.max(50, Number(options.maxThoughtStreamWaitMs))
      : MAX_THOUGHT_STREAM_WAIT_MS;
    const unresolvedRetryDelaysMs = Array.isArray(options.unresolvedRetryDelaysMs) && options.unresolvedRetryDelaysMs.length > 0
      ? options.unresolvedRetryDelaysMs.map((v) => Math.max(10, Number(v) || 1800)).slice(0, 2)
      : DEFAULT_UNRESOLVED_RETRY_DELAYS_MS;
    const sliceBudgetMs = Number.isFinite(Number(options.sliceBudgetMs)) && Number(options.sliceBudgetMs) > 0
      ? Number(options.sliceBudgetMs)
      : SLICE_BUDGET_MS;

    let enabled = Boolean(options.enabled);
    let started = false;
    let disposed = false;
    let isApplyingTranslation = false;
    let sessionEpoch = 0;
    let translationEpoch = 0;
    let observer = null;
    let visibilityListenerAttached = false;
    let windowVisibilityListenersAttached = false;
    let storageListenerAttached = false;
    let pendingRescanOnVisible = false;
    let scanScheduled = false;
    let scanTimerIsTypingYield = false;
    let scanTimer = null;
    let typingApplyTimer = null;
    let sliceRafHandle = null;
    let batchTimer = null;
    let retryRescanTimer = null;
    let lastKnownRoutePath = '';
    let lastKnownSessionSet = new Set();
    let activeWalker = null;
    let activeWalkStack = null;

    function readOptionTargetLang() {
      try {
        return resolveWorkStepsTargetLang(getTargetLang());
      } catch {
        return 'zh-CN';
      }
    }

    let lastOptionTargetLang = readOptionTargetLang();
    let explicitTargetLang = null;
    let currentTargetLang = lastOptionTargetLang;

    function getEffectiveTargetLang() {
      const optLang = readOptionTargetLang();
      if (optLang !== lastOptionTargetLang) {
        lastOptionTargetLang = optLang;
        explicitTargetLang = null;
        currentTargetLang = optLang;
      }
      return explicitTargetLang || currentTargetLang || optLang;
    }

    function makeTranslationCacheKey(text, targetLang) {
      const langKey = resolveWorkStepsTargetLang(targetLang || getEffectiveTargetLang());
      const normalized = String(text || '').replace(/\s+/g, ' ').trim();
      return `${langKey}\u0000${normalized}`;
    }

    const origTextByNode = new WeakMap();
    const lastAppliedByNode = new WeakMap();
    const queuedSnapshotByNode = new WeakMap();
    const processedStateByNode = new WeakMap();
    const streamBaseByNode = new WeakMap();
    const collapsedFollowerByNode = new WeakMap();
    const origChildOrderByBlock = new WeakMap();
    const latestBlockRawSigByElement = new WeakMap();
    let forbiddenByElement = new WeakMap();
    let ancestryFlagsByElement = new WeakMap();
    let triggerThoughtInfoByElement = new WeakMap();
    let forbiddenCachesPopulated = false;
    const trackedNodes = new Set();
    const syntheticThoughtNodes = new Set();
    const reorderedThoughtBlocks = new Set();
    const markedElements = new Set();
    let nextTrackedPruneThreshold = MAX_TRACKED_NODES + 200;
    let nextMarkedPruneThreshold = MAX_MARKED_ELEMENTS + 150;
    const streamDebounceTimers = new Map();
    const thoughtQuietStates = new Map();
    const pendingScanRoots = new Set();
    const pendingRetryRoots = new Set();
    const retryCountByTextKey = new Map();
    const typingDeferredApplies = [];
    let fastSkipHits = 0;
    let regexEvalCount = 0;
    let forbiddenEvalCount = 0;

    function nowClockMs() {
      if (typeof options.now === 'function') {
        const customNow = Number(options.now());
        if (Number.isFinite(customNow)) return customNow;
      }
      return Date.now();
    }

    function clearUnresolvedRetryTimer(clearRoots = true) {
      if (retryRescanTimer) {
        clearTimeout(retryRescanTimer);
        retryRescanTimer = null;
      }
      if (clearRoots) {
        pendingRetryRoots.clear();
      }
    }

    function nowPerfMs() {
      if (typeof options.now === 'function') return options.now();
      return (typeof performance !== 'undefined' && typeof performance.now === 'function')
        ? performance.now()
        : Date.now();
    }

    function readLastTypingTimestamp() {
      const globalRaw = typeof globalThis !== 'undefined' ? globalThis.__AG_METER_LAST_TYPING_AT__ : undefined;
      if (globalRaw !== undefined) {
        const n = Number(globalRaw) || 0;
        return n > 0 ? n : 0;
      }
      const winRaw = win ? win.__AG_METER_LAST_TYPING_AT__ : undefined;
      const wn = Number(winRaw) || 0;
      return wn > 0 ? wn : 0;
    }

    function resolveClockForTypingTimestamp(lastTypingAt) {
      if (typeof options.now === 'function') {
        const customNow = Number(options.now());
        if (Number.isFinite(customNow)) {
          if (lastTypingAt >= 1e12 && customNow < 1e11) return Date.now();
          if (lastTypingAt < 1e11 && customNow >= 1e12) return nowPerfMs();
          return customNow;
        }
      }
      if (lastTypingAt >= 1e12) {
        return Date.now();
      }
      return nowPerfMs();
    }

    function isTypingBurstActive() {
      if (doc && doc.documentElement && typeof doc.documentElement.getAttribute === 'function') {
        if (doc.documentElement.getAttribute('data-ag-typing-burst') === 'true') {
          return true;
        }
      }
      const lastTypingAt = readLastTypingTimestamp();
      if (lastTypingAt <= 0) return false;
      const nowMs = resolveClockForTypingTimestamp(lastTypingAt);
      const elapsed = nowMs - lastTypingAt;
      return elapsed >= 0 && elapsed < TYPING_BURST_YIELD_MS;
    }

    function clearTypingDeferredApplies(releaseRetry = false) {
      if (typingApplyTimer) {
        clearTimeout(typingApplyTimer);
        typingApplyTimer = null;
      }
      if (typingDeferredApplies.length > 0) {
        if (releaseRetry) {
          const jobs = [];
          for (let i = 0; i < typingDeferredApplies.length; i++) {
            const item = typingDeferredApplies[i];
            if (item && item.job && !item.job.cancelled) {
              item.job.cancelled = true;
              jobs.push(item.job);
            }
          }
          if (jobs.length > 0) releaseUnfinishedJobsForRetry(jobs);
        }
        typingDeferredApplies.length = 0;
      }
    }

    function armTypingApplyTimer() {
      if (typingApplyTimer) return;
      typingApplyTimer = setTimeout(() => {
        typingApplyTimer = null;
        if (!isActivelyEnabled()) {
          clearTypingDeferredApplies(true);
          return;
        }
        if (isDocumentHidden()) {
          clearTypingDeferredApplies(true);
          suspendScanningWhileHidden(true);
          return;
        }
        if (isTypingBurstActive()) {
          armTypingApplyTimer();
          return;
        }
        const batch = typingDeferredApplies.splice(0, typingDeferredApplies.length);
        for (let i = 0; i < batch.length; i++) {
          const item = batch[i];
          if (item && item.job && !item.job.cancelled) {
            applyJobWithTranslation(item.job, item.zhText);
          }
        }
        if (activeWalker || (activeWalkStack && activeWalkStack.length > 0) || pendingScanRoots.size > 0) {
          if (!scanScheduled && !sliceRafHandle) {
            drainScanSlice();
          }
        }
      }, TYPING_BURST_YIELD_MS);
      typingApplyTimer?.unref?.();
    }

    function isWindowMinimizedOrZeroSized() {
      if (!win) return false;
      try {
        const sx = win.screenX;
        const sy = win.screenY;
        if (
          (typeof sx === 'number' && Number.isFinite(sx) && sx <= WINDOWS_MINIMIZED_COORD_THRESHOLD)
          || (typeof sy === 'number' && Number.isFinite(sy) && sy <= WINDOWS_MINIMIZED_COORD_THRESHOLD)
        ) {
          return true;
        }
        const ow = win.outerWidth;
        const oh = win.outerHeight;
        if (typeof ow === 'number' && typeof oh === 'number' && ow === 0 && oh === 0) {
          return true;
        }
      } catch { }
      return false;
    }

    function isDocumentHidden() {
      if (doc && (doc.hidden === true || doc.visibilityState === 'hidden')) return true;
      return isWindowMinimizedOrZeroSized();
    }

    function suspendScanningWhileHidden(markPendingRescan = false) {
      if (markPendingRescan) {
        pendingRescanOnVisible = true;
      }
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      scanScheduled = false;
      scanTimerIsTypingYield = false;
      cancelSliceCallback();
      if (typingDeferredApplies.length > 0 || typingApplyTimer) {
        clearTypingDeferredApplies(true);
        pendingRescanOnVisible = true;
      }
      if (batchTimer) {
        clearTimeout(batchTimer);
        batchTimer = null;
      }
      if (retryRescanTimer || pendingRetryRoots.size > 0) {
        clearUnresolvedRetryTimer(true);
        pendingRescanOnVisible = true;
      }
      if (streamDebounceTimers.size > 0) {
        for (const tmr of streamDebounceTimers.values()) {
          clearTimeout(tmr);
        }
        streamDebounceTimers.clear();
        pendingRescanOnVisible = true;
      }
      if (thoughtQuietStates.size > 0) {
        for (const entry of thoughtQuietStates.values()) {
          if (entry && entry.timer) clearTimeout(entry.timer);
        }
        thoughtQuietStates.clear();
        pendingRescanOnVisible = true;
      }
    }

    function resetForbiddenCaches() {
      if (!forbiddenCachesPopulated) return;
      forbiddenByElement = new WeakMap();
      ancestryFlagsByElement = new WeakMap();
      triggerThoughtInfoByElement = new WeakMap();
      forbiddenCachesPopulated = false;
    }

    function invalidateElementForbiddenCache(el) {
      if (!forbiddenCachesPopulated || !el || el.nodeType !== 1) return;
      forbiddenByElement.delete(el);
      ancestryFlagsByElement.delete(el);
      triggerThoughtInfoByElement.delete(el);
    }

    function findTriggerBasedThoughtInfoCached(el) {
      if (!el || el.nodeType !== 1) return null;
      if (triggerThoughtInfoByElement.has(el)) {
        return triggerThoughtInfoByElement.get(el);
      }
      const info = findTriggerBasedThoughtInfo(el);
      forbiddenCachesPopulated = true;
      triggerThoughtInfoByElement.set(el, info);
      return info;
    }

    function isElementForbiddenCached(el) {
      if (!el || el.nodeType !== 1) return true;
      const cached = forbiddenByElement.get(el);
      if (cached !== undefined) return cached;
      forbiddenEvalCount++;

      if (typeof el.getAttribute !== 'function') {
        const forbidden = isForbiddenElement(el);
        forbiddenCachesPopulated = true;
        forbiddenByElement.set(el, forbidden);
        return forbidden;
      }

      const chain = [];
      let cur = el;
      let baseFlags = 0;
      let depth = 0;
      while (cur && cur.nodeType === 1 && depth < 64) {
        const cachedFlags = ancestryFlagsByElement.get(cur);
        if (cachedFlags !== undefined) {
          baseFlags = cachedFlags;
          break;
        }
        chain.push(cur);
        cur = cur.parentElement;
        depth += 1;
      }

      let accFlags = baseFlags;
      forbiddenCachesPopulated = true;
      for (let i = chain.length - 1; i >= 0; i--) {
        const nodeEl = chain[i];
        accFlags |= computeSelfAncestryFlags(nodeEl);
        if (
          (accFlags & ANCESTRY_FLAG_HARD_FORBIDDEN) === 0
          && (accFlags & ANCESTRY_FLAG_THOUGHT_BODY) === 0
          && (
            (accFlags & (ANCESTRY_FLAG_MARKDOWN_BODY | ANCESTRY_FLAG_PARA_OR_LI)) !== 0
            || (canParentHostTriggerPairFast(nodeEl.parentElement) && getPrevElementSiblingSafe(nodeEl) !== null)
          )
          && !isTriggerSearchStopNode(nodeEl)
        ) {
          const triggerInfo = findTriggerBasedThoughtInfoCached(nodeEl);
          if (triggerInfo && triggerInfo.bodyEl && containsNodeSafe(triggerInfo.bodyEl, nodeEl)) {
            accFlags |= ANCESTRY_FLAG_THOUGHT_BODY | ANCESTRY_FLAG_THOUGHT_CONTAINER;
          }
        }
        ancestryFlagsByElement.set(nodeEl, accFlags);
        forbiddenByElement.set(nodeEl, isForbiddenFromAncestryFlags(accFlags));
      }
      return forbiddenByElement.get(el) === true;
    }

    function mergeOriginalWithAppendedSuffix(origBase, appendedSuffix) {
      const base = String(origBase || '');
      const suffix = String(appendedSuffix || '');
      if (!suffix) return base;
      if (!base) return suffix;
      if (/[A-Za-z0-9]$/.test(base) && /^[A-Za-z0-9]/.test(suffix)) {
        return `${base} ${suffix}`;
      }
      return `${base}${suffix}`;
    }

    function tryReconstructStreamAppendedOriginal(node, curNodeVal) {
      const existingBase = streamBaseByNode.get(node);
      const prevProcessed = processedStateByNode.get(node);
      const appliedPrefix = existingBase?.appliedPrefix
        || lastAppliedByNode.get(node)
        || prevProcessed?.translatedText
        || '';
      const origBase = existingBase?.origBase
        || origTextByNode.get(node)
        || prevProcessed?.rawText
        || '';
      if (
        !appliedPrefix
        || !origBase
        || appliedPrefix === origBase
        || curNodeVal.length <= appliedPrefix.length
        || !curNodeVal.startsWith(appliedPrefix)
      ) {
        return null;
      }
      const appendedSuffix = curNodeVal.slice(appliedPrefix.length);
      if (!appendedSuffix) return null;
      const hasEnglishSuffix = /[A-Za-z]/.test(appendedSuffix);
      if (!hasEnglishSuffix && appendedSuffix.trim() !== '') {
        return null;
      }
      streamBaseByNode.set(node, { appliedPrefix, origBase });
      return {
        reconstructed: mergeOriginalWithAppendedSuffix(origBase, appendedSuffix),
        hasEnglishSuffix
      };
    }

    function readCurrentRoutePath() {
      try {
        return normalizeRoutePathname(win?.location);
      } catch {
        return '';
      }
    }

    function syncInitialRouteBaseline() {
      const curPath = readCurrentRoutePath();
      lastKnownRoutePath = curPath;
      lastKnownSessionSet = new Set(extractRouteSessionIds(curPath));
    }

    syncInitialRouteBaseline();

    function scheduleSliceCallback(fn) {
      if (win && typeof win.requestAnimationFrame === 'function') {
        return { kind: 'raf', id: win.requestAnimationFrame(fn) };
      }
      if (typeof requestAnimationFrame === 'function') {
        return { kind: 'raf', id: requestAnimationFrame(fn) };
      }
      const tid = setTimeout(fn, 0);
      tid?.unref?.();
      return { kind: 'timer', id: tid };
    }

    function cancelSliceCallback() {
      if (!sliceRafHandle) return;
      const h = sliceRafHandle;
      sliceRafHandle = null;
      try {
        if (h.kind === 'raf') {
          if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(h.id);
          else if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(h.id);
        } else {
          clearTimeout(h.id);
        }
      } catch { }
    }

    function isNodeAttachedToActiveDoc(node) {
      if (!node) return false;
      if (node.isConnected === false) return false;
      if (doc && node.ownerDocument && node.ownerDocument !== doc) return false;
      if (node.isConnected === true) return true;
      if (doc && (doc.documentElement || doc.body)) {
        let cur = node;
        let depth = 0;
        while (cur && depth < 64) {
          if (cur === doc || cur === doc.documentElement || cur === doc.body) {
            return true;
          }
          cur = cur.parentNode || cur.parentElement;
          depth++;
        }
        return false;
      }
      return true;
    }

    function pruneDisconnectedTrackedRefs() {
      for (const node of trackedNodes) {
        if (!isNodeAttachedToActiveDoc(node)) {
          trackedNodes.delete(node);
        }
      }
      for (const synth of syntheticThoughtNodes) {
        if (!isNodeAttachedToActiveDoc(synth)) {
          syntheticThoughtNodes.delete(synth);
        }
      }
      for (const blk of reorderedThoughtBlocks) {
        if (!isNodeAttachedToActiveDoc(blk)) {
          reorderedThoughtBlocks.delete(blk);
        }
      }
      for (const el of markedElements) {
        if (!isNodeAttachedToActiveDoc(el)) {
          markedElements.delete(el);
        }
      }
      for (const [node, tmr] of streamDebounceTimers.entries()) {
        if (!isNodeAttachedToActiveDoc(node)) {
          clearTimeout(tmr);
          streamDebounceTimers.delete(node);
        }
      }
      for (const [blockEl, entry] of thoughtQuietStates.entries()) {
        if (!isNodeAttachedToActiveDoc(blockEl)) {
          if (entry && entry.timer) clearTimeout(entry.timer);
          thoughtQuietStates.delete(blockEl);
        }
      }
      nextTrackedPruneThreshold = Math.max(MAX_TRACKED_NODES + 200, trackedNodes.size + 200);
      nextMarkedPruneThreshold = Math.max(MAX_MARKED_ELEMENTS + 150, markedElements.size + 150);
    }

    function resolveNodeSessionId(node) {
      const domSid = readDomNodeSessionId(node);
      if (domSid) return domSid;
      const curPath = readCurrentRoutePath();
      const activeIds = curPath
        ? extractRouteSessionIds(curPath)
        : Array.from(lastKnownSessionSet);
      if (activeIds.length === 1) return activeIds[0];
      if (activeIds.length >= 2) {
        const focusedSid = readFocusedSessionFromLocation(win?.location);
        if (focusedSid && activeIds.includes(focusedSid)) return focusedSid;
      }
      return '';
    }

    function releaseUnfinishedJobsForRetry(jobs) {
      if (!Array.isArray(jobs)) return;
      for (let i = 0; i < jobs.length; i++) {
        const job = jobs[i];
        if (!job) continue;
        const nodes = Array.isArray(job.nodes) && job.nodes.length > 0
          ? job.nodes
          : (job.node ? [job.node] : []);
        for (let k = 0; k < nodes.length; k++) {
          const node = nodes[k];
          if (!node) continue;
          queuedSnapshotByNode.delete(node);
          processedStateByNode.delete(node);
          if (!collapsedFollowerByNode.has(node)) {
            lastAppliedByNode.delete(node);
          }
        }
      }
    }

    function clearInFlightAndPendingTranslations(forceIncrementEpoch = false) {
      const hadActive = pendingJobsByText.size > 0 || inFlightTexts.size > 0 || typingDeferredApplies.length > 0;
      if (forceIncrementEpoch || hadActive) {
        translationEpoch++;
      }
      clearTypingDeferredApplies(true);
      for (const entry of pendingJobsByText.values()) {
        if (entry && Array.isArray(entry.jobs)) {
          for (let i = 0; i < entry.jobs.length; i++) {
            if (entry.jobs[i]) entry.jobs[i].cancelled = true;
          }
          releaseUnfinishedJobsForRetry(entry.jobs);
        }
      }
      for (const flight of inFlightTexts.values()) {
        if (flight) {
          flight.cancelled = true;
          if (Array.isArray(flight.jobs)) {
            for (let i = 0; i < flight.jobs.length; i++) {
              if (flight.jobs[i]) flight.jobs[i].cancelled = true;
            }
            releaseUnfinishedJobsForRetry(flight.jobs);
          }
        }
      }
      pendingJobsByText.clear();
      inFlightTexts.clear();
    }

    function shouldCancelJobForVisibleSessions(job, visibleSessions) {
      if (!job || !job.node || job.node.isConnected === false) return true;
      const domSid = readDomNodeSessionId(job.node);
      const effectiveSid = domSid || job.sessionId || '';
      if (effectiveSid) {
        return !visibleSessions.has(effectiveSid);
      }
      return true;
    }

    function isNodeOwnedByDepartedSession(node, visibleSessions) {
      if (!node || node.isConnected === false) return true;
      const domSid = readDomNodeSessionId(node);
      if (domSid) return !visibleSessions.has(domSid);
      return false;
    }

    function isNodeOutsideActiveRouteSessions(node) {
      if (!node || lastKnownSessionSet.size === 0) return false;
      const domSid = readDomNodeSessionId(node);
      if (!domSid) return false;
      return !lastKnownSessionSet.has(domSid);
    }

    function pruneDepartedSessionState(nextRoutePath, nextSessions) {
      invalidateAgyI18nEnabledCache(win);
      lastKnownRoutePath = nextRoutePath;
      lastKnownSessionSet = new Set(nextSessions);

      let cancelledCount = 0;
      for (const [cacheKey, entry] of pendingJobsByText.entries()) {
        if (!entry || !Array.isArray(entry.jobs)) {
          pendingJobsByText.delete(cacheKey);
          continue;
        }
        const surviving = [];
        const removed = [];
        for (let i = 0; i < entry.jobs.length; i++) {
          const job = entry.jobs[i];
          if (shouldCancelJobForVisibleSessions(job, nextSessions)) {
            if (job) job.cancelled = true;
            removed.push(job);
          } else {
            surviving.push(job);
          }
        }
        if (removed.length > 0) {
          cancelledCount += removed.length;
          releaseUnfinishedJobsForRetry(removed);
        }
        if (surviving.length === 0) {
          pendingJobsByText.delete(cacheKey);
        } else {
          entry.jobs = surviving;
        }
      }

      for (const [cacheKey, flight] of inFlightTexts.entries()) {
        if (!flight || !Array.isArray(flight.jobs)) {
          inFlightTexts.delete(cacheKey);
          continue;
        }
        const surviving = [];
        const removed = [];
        for (let i = 0; i < flight.jobs.length; i++) {
          const job = flight.jobs[i];
          if (shouldCancelJobForVisibleSessions(job, nextSessions)) {
            if (job) job.cancelled = true;
            removed.push(job);
          } else {
            surviving.push(job);
          }
        }
        if (removed.length > 0) {
          cancelledCount += removed.length;
          releaseUnfinishedJobsForRetry(removed);
        }
        if (surviving.length === 0) {
          flight.cancelled = true;
          flight.jobs = [];
          inFlightTexts.delete(cacheKey);
        } else {
          flight.jobs = surviving;
        }
      }

      if (typingDeferredApplies.length > 0) {
        const survivingDeferred = [];
        const removedDeferred = [];
        for (let i = 0; i < typingDeferredApplies.length; i++) {
          const item = typingDeferredApplies[i];
          const job = item && item.job;
          if (shouldCancelJobForVisibleSessions(job, nextSessions)) {
            if (job) job.cancelled = true;
            removedDeferred.push(job);
          } else if (item) {
            survivingDeferred.push(item);
          }
        }
        if (removedDeferred.length > 0) {
          cancelledCount += removedDeferred.length;
          releaseUnfinishedJobsForRetry(removedDeferred);
        }
        typingDeferredApplies.length = 0;
        for (let i = 0; i < survivingDeferred.length; i++) {
          typingDeferredApplies.push(survivingDeferred[i]);
        }
        if (typingDeferredApplies.length === 0 && typingApplyTimer) {
          clearTimeout(typingApplyTimer);
          typingApplyTimer = null;
        }
      }

      if (pendingJobsByText.size === 0 && batchTimer) {
        clearTimeout(batchTimer);
        batchTimer = null;
      }

      if (cancelledCount > 0 && inFlightTexts.size === 0 && pendingJobsByText.size === 0) {
        translationEpoch++;
      }

      for (const [node, tmr] of streamDebounceTimers.entries()) {
        if (isNodeOwnedByDepartedSession(node, nextSessions)) {
          clearTimeout(tmr);
          streamDebounceTimers.delete(node);
        }
      }

      for (const [blockEl, entry] of thoughtQuietStates.entries()) {
        if (isNodeOwnedByDepartedSession(blockEl, nextSessions)) {
          if (entry && entry.timer) clearTimeout(entry.timer);
          thoughtQuietStates.delete(blockEl);
        }
      }

      for (const rootNode of pendingScanRoots) {
        if (isNodeOwnedByDepartedSession(rootNode, nextSessions)) {
          pendingScanRoots.delete(rootNode);
        }
      }

      activeWalker = null;
      activeWalkStack = null;
      pruneDisconnectedTrackedRefs(false);
      return cancelledCount;
    }

    function resetStateForRouteChange(nextRoutePath) {
      sessionEpoch++;
      invalidateAgyI18nEnabledCache(win);
      if (typeof nextRoutePath === 'string') {
        lastKnownRoutePath = nextRoutePath;
        lastKnownSessionSet = new Set(extractRouteSessionIds(nextRoutePath));
      }
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      scanScheduled = false;
      scanTimerIsTypingYield = false;
      clearTypingDeferredApplies(true);
      cancelSliceCallback();
      activeWalker = null;
      activeWalkStack = null;
      pendingScanRoots.clear();
      for (const tmr of streamDebounceTimers.values()) {
        clearTimeout(tmr);
      }
      streamDebounceTimers.clear();
      for (const entry of thoughtQuietStates.values()) {
        if (entry && entry.timer) clearTimeout(entry.timer);
      }
      thoughtQuietStates.clear();
      clearInFlightAndPendingTranslations(true);
      resetForbiddenCaches();
      if (batchTimer) {
        clearTimeout(batchTimer);
        batchTimer = null;
      }
      clearUnresolvedRetryTimer(true);
      retryCountByTextKey.clear();
      pruneDisconnectedTrackedRefs(true);
    }

    function syncRouteStateOnChange() {
      const curRoutePath = readCurrentRoutePath();
      if (!curRoutePath) {
        return { changed: false, mode: 'none', departedCount: 0, keptCount: 0, cancelledCount: 0 };
      }
      if (!lastKnownRoutePath) {
        lastKnownRoutePath = curRoutePath;
        lastKnownSessionSet = new Set(extractRouteSessionIds(curRoutePath));
        return { changed: false, mode: 'none', departedCount: 0, keptCount: lastKnownSessionSet.size, cancelledCount: 0 };
      }
      if (curRoutePath === lastKnownRoutePath) {
        return { changed: false, mode: 'none', departedCount: 0, keptCount: lastKnownSessionSet.size, cancelledCount: 0 };
      }

      const prevSessions = lastKnownSessionSet.size > 0
        ? lastKnownSessionSet
        : new Set(extractRouteSessionIds(lastKnownRoutePath));
      const nextSessions = new Set(extractRouteSessionIds(curRoutePath));

      if (prevSessions.size > 0 && nextSessions.size > 0) {
        let keptCount = 0;
        let departedCount = 0;
        for (const sid of prevSessions) {
          if (nextSessions.has(sid)) keptCount += 1;
          else departedCount += 1;
        }
        if (keptCount > 0 && departedCount === 0) {
          invalidateAgyI18nEnabledCache(win);
          lastKnownRoutePath = curRoutePath;
          lastKnownSessionSet = nextSessions;
          pruneDisconnectedTrackedRefs(false);
          return { changed: true, mode: 'expand', departedCount: 0, keptCount, cancelledCount: 0 };
        }
        if (keptCount > 0 && departedCount > 0) {
          const cancelledCount = pruneDepartedSessionState(curRoutePath, nextSessions);
          return { changed: true, mode: 'partial', departedCount, keptCount, cancelledCount };
        }
      }

      resetStateForRouteChange(curRoutePath);
      return { changed: true, mode: 'full', departedCount: prevSessions.size, keptCount: 0, cancelledCount: 0 };
    }

    function notifyRouteChange() {
      const res = syncRouteStateOnChange();
      if (!res.changed) {
        invalidateAgyI18nEnabledCache(win);
        pruneDisconnectedTrackedRefs(false);
        return false;
      }
      return true;
    }

    function checkRouteChangedAndDiscard() {
      return syncRouteStateOnChange().mode === 'full';
    }

    const translationCache = new Map();
    const pendingJobsByText = new Map();
    const inFlightTexts = new Map();

    function cacheGet(text, targetLang) {
      const cacheKey = makeTranslationCacheKey(text, targetLang);
      if (!translationCache.has(cacheKey)) return undefined;
      const v = translationCache.get(cacheKey);
      translationCache.delete(cacheKey);
      translationCache.set(cacheKey, v);
      return v;
    }

    function cacheSet(text, val, targetLang) {
      if (!text || !val) return;
      const cacheKey = makeTranslationCacheKey(text, targetLang);
      if (translationCache.has(cacheKey)) translationCache.delete(cacheKey);
      translationCache.set(cacheKey, val);
      while (translationCache.size > FRONTEND_CACHE_LIMIT) {
        const oldest = translationCache.keys().next().value;
        if (oldest === undefined) break;
        translationCache.delete(oldest);
      }
    }

    function captureOriginalIfNeeded(node) {
      if (!origTextByNode.has(node)) {
        const raw = typeof node._agyOriginal === 'string' && lastAppliedByNode.has(node)
          ? node._agyOriginal
          : String(node.nodeValue || '');
        origTextByNode.set(node, raw);
      }
      return origTextByNode.get(node);
    }

    function recordProcessedNode(node, rawText, translatedText, targetLang) {
      if (!node) return;
      processedStateByNode.set(node, {
        rawText: String(rawText ?? ''),
        translatedText: String(translatedText ?? ''),
        epoch: sessionEpoch,
        translationEpoch,
        targetLang: resolveWorkStepsTargetLang(targetLang || getEffectiveTargetLang())
      });
    }

    function applyTranslatedValue(node, newValue) {
      if (!node || disposed || !enabled) return false;
      const orig = captureOriginalIfNeeded(node);
      collapsedFollowerByNode.delete(node);
      if (node.nodeValue === newValue) {
        streamBaseByNode.delete(node);
        lastAppliedByNode.set(node, newValue);
        recordProcessedNode(node, orig, newValue);
        trackedNodes.add(node);
        isApplyingTranslation = true;
        try {
          markParentOwned(node.parentElement);
        } finally {
          isApplyingTranslation = false;
        }
        return false;
      }
      streamBaseByNode.delete(node);
      lastAppliedByNode.set(node, newValue);
      recordProcessedNode(node, orig, newValue);
      trackedNodes.add(node);
      if (trackedNodes.size >= nextTrackedPruneThreshold) {
        pruneDisconnectedTrackedRefs(true);
      }
      isApplyingTranslation = true;
      try {
        markParentOwned(node.parentElement);
        node._agyOriginal = newValue;
        node.nodeValue = newValue;
      } finally {
        isApplyingTranslation = false;
      }
      if (!origTextByNode.has(node)) origTextByNode.set(node, orig);
      return true;
    }

    function insertNodeBeforeSafe(parent, newNode, refNode) {
      if (!parent || !newNode) return false;
      if (!refNode || refNode.parentNode !== parent) {
        if (typeof parent.appendChild === 'function') {
          parent.appendChild(newNode);
          return true;
        }
        return false;
      }
      if (typeof parent.insertBefore === 'function') {
        parent.insertBefore(newNode, refNode);
        return true;
      }
      if (Array.isArray(parent.childNodes) && typeof parent.appendChild === 'function' && typeof parent.removeChild === 'function') {
        const snapshot = parent.childNodes.slice();
        const refIdx = snapshot.indexOf(refNode);
        if (refIdx < 0) {
          parent.appendChild(newNode);
          return true;
        }
        for (let i = refIdx; i < snapshot.length; i++) {
          parent.removeChild(snapshot[i]);
        }
        parent.appendChild(newNode);
        for (let i = refIdx; i < snapshot.length; i++) {
          parent.appendChild(snapshot[i]);
        }
        return true;
      }
      return false;
    }

    function insertNodeAfterSafe(parent, newNode, refNode) {
      if (!parent || !newNode) return false;
      if (!refNode || refNode.parentNode !== parent) {
        if (typeof parent.appendChild === 'function') {
          parent.appendChild(newNode);
          return true;
        }
        return false;
      }
      let nextSib = refNode.nextSibling;
      if (nextSib === undefined && Array.isArray(parent.childNodes)) {
        const idx = parent.childNodes.indexOf(refNode);
        nextSib = idx >= 0 && idx + 1 < parent.childNodes.length ? parent.childNodes[idx + 1] : null;
      }
      if (nextSib) {
        return insertNodeBeforeSafe(parent, newNode, nextSib);
      }
      if (typeof parent.appendChild === 'function') {
        parent.appendChild(newNode);
        return true;
      }
      return false;
    }

    function parseInlineCodeAnchoredTranslation(zhText, codeCount) {
      const raw = String(zhText || '');
      if (!raw.trim() || !Number.isInteger(codeCount) || codeCount <= 0) return null;
      const anchorRe = /ACV_CODE_\s*(\d+)/gi;
      const matches = [];
      let m;
      while ((m = anchorRe.exec(raw)) !== null) {
        matches.push({
          codeIdx: Number(m[1]),
          start: m.index,
          end: m.index + m[0].length
        });
      }
      if (matches.length !== codeCount) return null;
      const seen = new Set();
      for (let i = 0; i < matches.length; i++) {
        const cIdx = matches[i].codeIdx;
        if (!Number.isInteger(cIdx) || cIdx < 0 || cIdx >= codeCount || seen.has(cIdx)) {
          return null;
        }
        seen.add(cIdx);
      }
      const segments = [];
      const order = [];
      let cursor = 0;
      for (let i = 0; i < matches.length; i++) {
        const seg = raw.slice(cursor, matches[i].start);
        if (/ACV_CODE|ACVTK/i.test(seg)) return null;
        segments.push(seg);
        order.push(matches[i].codeIdx);
        cursor = matches[i].end;
      }
      const tailSeg = raw.slice(cursor);
      if (/ACV_CODE|ACVTK/i.test(tailSeg)) return null;
      segments.push(tailSeg);
      return { segments, order };
    }

    function applyThoughtInlineCodeCompositeValue(job, parsed, targetLang) {
      if (!job || !parsed || disposed || !enabled) return false;
      const { slots, slotSnapshots, codeEls, combinedRaw, blockEl } = job;
      if (!Array.isArray(slots) || !Array.isArray(codeEls) || slots.length !== codeEls.length + 1) {
        return false;
      }
      const K = codeEls.length;
      const leadWs = combinedRaw.match(/^\s*/)?.[0] || '';
      const trailWs = combinedRaw.match(/\s*$/)?.[0] || '';
      const segments = parsed.segments.slice();
      if (leadWs && !/^\s/.test(segments[0])) {
        segments[0] = `${leadWs}${segments[0]}`;
      }
      if (trailWs && !/\s$/.test(segments[K])) {
        segments[K] = `${segments[K]}${trailWs}`;
      }
      let isIdentityOrder = true;
      for (let i = 0; i < K; i++) {
        if (parsed.order[i] !== i) {
          isIdentityOrder = false;
          break;
        }
      }

      if (!isIdentityOrder) {
        if (!blockEl || typeof blockEl.appendChild !== 'function') return false;
        for (let i = 0; i < K; i++) {
          if (!codeEls[i] || codeEls[i].parentNode !== blockEl) return false;
        }
        for (let s = 0; s <= K; s++) {
          for (let nIdx = 0; nIdx < slots[s].length; nIdx++) {
            const tn = slots[s][nIdx];
            if (!tn || tn.parentNode !== blockEl) return false;
          }
        }
      }

      isApplyingTranslation = true;
      try {
        for (let s = 0; s <= K; s++) {
          const sNodes = slots[s];
          const sSnaps = slotSnapshots[s] || [];
          for (let j = 0; j < sNodes.length; j++) {
            const n = sNodes[j];
            if (!n) continue;
            const snap = typeof sSnaps[j] === 'string' ? sSnaps[j] : captureOriginalIfNeeded(n);
            if (!origTextByNode.has(n)) {
              origTextByNode.set(n, snap);
            }
          }
        }

        if (isIdentityOrder) {
          for (let s = 0; s <= K; s++) {
            const segText = segments[s];
            const sNodes = slots[s];
            if (sNodes.length > 0) {
              const leadNode = sNodes[0];
              for (let j = 0; j < sNodes.length; j++) {
                const n = sNodes[j];
                const val = j === 0 ? segText : '';
                if (j === 0) collapsedFollowerByNode.delete(n);
                else collapsedFollowerByNode.set(n, { leadNode });
                streamBaseByNode.delete(n);
                lastAppliedByNode.set(n, val);
                recordProcessedNode(n, origTextByNode.get(n), val, targetLang);
                trackedNodes.add(n);
                markParentOwned(n.parentElement);
                if (n.nodeValue !== val) {
                  n._agyOriginal = val;
                  n.nodeValue = val;
                }
              }
            } else if (segText && doc && typeof doc.createTextNode === 'function') {
              const synth = doc.createTextNode(segText);
              const anchorCode = s < K ? codeEls[s] : codeEls[K - 1];
              const hostParent = anchorCode && anchorCode.parentNode;
              const inserted = s < K
                ? insertNodeBeforeSafe(hostParent, synth, anchorCode)
                : insertNodeAfterSafe(hostParent, synth, anchorCode);
              if (inserted) {
                syntheticThoughtNodes.add(synth);
                origTextByNode.set(synth, '');
                lastAppliedByNode.set(synth, segText);
                recordProcessedNode(synth, '', segText, targetLang);
                trackedNodes.add(synth);
                markParentOwned(synth.parentElement || hostParent);
              }
            }
          }
        } else {
          if (!origChildOrderByBlock.has(blockEl)) {
            const origKids = [];
            const curKids = blockEl.childNodes || [];
            for (let i = 0; i < curKids.length; i++) {
              if (!syntheticThoughtNodes.has(curKids[i])) {
                origKids.push(curKids[i]);
              }
            }
            origChildOrderByBlock.set(blockEl, origKids);
            reorderedThoughtBlocks.add(blockEl);
          }
          const reusableTextNodes = [];
          for (let s = 0; s <= K; s++) {
            for (let j = 0; j < slots[s].length; j++) {
              reusableTextNodes.push(slots[s][j]);
            }
          }
          let reuseCursor = 0;
          for (let s = 0; s <= K; s++) {
            const segText = segments[s];
            let carrier = null;
            if (reuseCursor < reusableTextNodes.length) {
              carrier = reusableTextNodes[reuseCursor++];
              collapsedFollowerByNode.delete(carrier);
              streamBaseByNode.delete(carrier);
              lastAppliedByNode.set(carrier, segText);
              recordProcessedNode(carrier, origTextByNode.get(carrier), segText, targetLang);
              trackedNodes.add(carrier);
              if (carrier.nodeValue !== segText) {
                carrier._agyOriginal = segText;
                carrier.nodeValue = segText;
              }
              blockEl.appendChild(carrier);
            } else if (segText && doc && typeof doc.createTextNode === 'function') {
              carrier = doc.createTextNode(segText);
              syntheticThoughtNodes.add(carrier);
              origTextByNode.set(carrier, '');
              lastAppliedByNode.set(carrier, segText);
              recordProcessedNode(carrier, '', segText, targetLang);
              trackedNodes.add(carrier);
              blockEl.appendChild(carrier);
            }
            if (s < K) {
              blockEl.appendChild(codeEls[parsed.order[s]]);
            }
          }
          const leadRef = reusableTextNodes[0] || null;
          while (reuseCursor < reusableTextNodes.length) {
            const extraNode = reusableTextNodes[reuseCursor++];
            if (leadRef) collapsedFollowerByNode.set(extraNode, { leadNode: leadRef });
            streamBaseByNode.delete(extraNode);
            lastAppliedByNode.set(extraNode, '');
            recordProcessedNode(extraNode, origTextByNode.get(extraNode), '', targetLang);
            trackedNodes.add(extraNode);
            if (extraNode.nodeValue !== '') {
              extraNode._agyOriginal = '';
              extraNode.nodeValue = '';
            }
            blockEl.appendChild(extraNode);
          }
          markParentOwned(blockEl);
        }
      } finally {
        isApplyingTranslation = false;
      }
      if (trackedNodes.size >= nextTrackedPruneThreshold) {
        pruneDisconnectedTrackedRefs(true);
      }
      return true;
    }

    function applyThoughtRunTranslatedValue(nodes, origSnapshots, combinedRaw, zhText, targetLang) {
      if (!Array.isArray(nodes) || nodes.length === 0 || disposed || !enabled) return false;
      if (nodes.length === 1) {
        return applyTranslatedValue(nodes[0], preserveOuterWhitespace(combinedRaw, zhText));
      }
      const leadNode = nodes[0];
      const finalLeadValue = preserveOuterWhitespace(combinedRaw, zhText);
      isApplyingTranslation = true;
      try {
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          if (!n) continue;
          const snap = typeof origSnapshots[i] === 'string'
            ? origSnapshots[i]
            : captureOriginalIfNeeded(n);
          if (!origTextByNode.has(n)) {
            origTextByNode.set(n, snap);
          }
          const appliedVal = i === 0 ? finalLeadValue : '';
          if (i === 0) {
            collapsedFollowerByNode.delete(n);
          } else {
            collapsedFollowerByNode.set(n, { leadNode });
          }
          streamBaseByNode.delete(n);
          lastAppliedByNode.set(n, appliedVal);
          recordProcessedNode(n, origTextByNode.get(n), appliedVal, targetLang);
          trackedNodes.add(n);
          markParentOwned(n.parentElement);
          if (n.nodeValue !== appliedVal) {
            n._agyOriginal = appliedVal;
            n.nodeValue = appliedVal;
          }
        }
      } finally {
        isApplyingTranslation = false;
      }
      if (trackedNodes.size >= nextTrackedPruneThreshold) {
        pruneDisconnectedTrackedRefs(true);
      }
      return true;
    }

    function markParentOwned(el) {
      if (!el || el.nodeType !== 1) return;
      if (!el.hasAttribute('data-ag-ws-i18n')) {
        el.setAttribute('data-ag-ws-i18n', '1');
      }
      markedElements.add(el);
      if (markedElements.size >= nextMarkedPruneThreshold) {
        pruneDisconnectedTrackedRefs(true);
      }
    }

    function isActivelyEnabled() {
      return Boolean(!disposed && enabled && isChineseClientOrPanelActive(options));
    }

    function enqueueTranslation(sourceText, job) {
      const cleanKey = String(sourceText || '').trim();
      if (!cleanKey) return;
      const targetLang = resolveWorkStepsTargetLang(job?.targetLang || getEffectiveTargetLang());
      const cacheKey = makeTranslationCacheKey(cleanKey, targetLang);
      const jobWithMeta = {
        ...job,
        epoch: Number.isFinite(job?.epoch) ? job.epoch : sessionEpoch,
        translationEpoch: Number.isFinite(job?.translationEpoch) ? job.translationEpoch : translationEpoch,
        targetLang,
        sessionId: job?.sessionId || resolveNodeSessionId(job?.node),
        cancelled: false
      };
      if (Array.isArray(jobWithMeta.nodes) && jobWithMeta.nodes.length > 0 && Array.isArray(jobWithMeta.origSnapshots)) {
        const groupSnapTag = `${sessionEpoch}|${translationEpoch}|${targetLang}|GROUP:${jobWithMeta.combinedRaw || cleanKey}`;
        for (let i = 0; i < jobWithMeta.nodes.length; i++) {
          const n = jobWithMeta.nodes[i];
          if (!n) continue;
          queuedSnapshotByNode.set(n, groupSnapTag);
          recordProcessedNode(n, jobWithMeta.origSnapshots[i] ?? '', n.nodeValue, targetLang);
        }
      } else if (jobWithMeta.node && typeof jobWithMeta.origSnapshot === 'string') {
        queuedSnapshotByNode.set(
          jobWithMeta.node,
          `${sessionEpoch}|${translationEpoch}|${targetLang}|${jobWithMeta.origSnapshot}`
        );
        recordProcessedNode(jobWithMeta.node, jobWithMeta.origSnapshot, jobWithMeta.node.nodeValue, targetLang);
      }
      const cached = cacheGet(cleanKey, targetLang);
      if (cached) {
        applyJobWithTranslation(jobWithMeta, cached);
        return;
      }
      if (!translateBatchFn) return;

      const existingFlight = inFlightTexts.get(cacheKey);
      if (existingFlight && !existingFlight.cancelled && existingFlight.translationEpoch === translationEpoch && existingFlight.epoch === sessionEpoch) {
        existingFlight.jobs.push(jobWithMeta);
        return;
      }
      if (!pendingJobsByText.has(cacheKey)) {
        pendingJobsByText.set(cacheKey, { text: cleanKey, targetLang, jobs: [] });
      }
      pendingJobsByText.get(cacheKey).jobs.push(jobWithMeta);

      if (!batchTimer) {
        if (isDocumentHidden()) {
          pendingRescanOnVisible = true;
        } else {
          const delayMs = isTypingBurstActive()
            ? Math.max(microBatchDelayMs, TYPING_BURST_YIELD_MS)
            : microBatchDelayMs;
          batchTimer = setTimeout(() => {
            batchTimer = null;
            void flushMicroBatch();
          }, delayMs);
        }
      }
    }

    function applyJobWithTranslation(job, zhText) {
      if (!job || job.cancelled || !zhText || !isActivelyEnabled()) return;
      if (job.epoch !== sessionEpoch || job.translationEpoch !== translationEpoch) return;
      if (job.targetLang && job.targetLang !== getEffectiveTargetLang()) return;
      if (job.blockEl && job.blockRawSig && latestBlockRawSigByElement.has(job.blockEl)) {
        if (latestBlockRawSigByElement.get(job.blockEl) !== job.blockRawSig) {
          return false;
        }
      }
      if (isTypingBurstActive()) {
        typingDeferredApplies.push({ job, zhText });
        armTypingApplyTimer();
        return true;
      }
      if (job.kind === 'inline_code_composite' && Array.isArray(job.codeEls) && job.codeEls.length > 0) {
        for (let i = 0; i < job.codeEls.length; i++) {
          if (!job.codeEls[i] || job.codeEls[i].isConnected === false) return false;
        }
        for (let i = 0; i < job.nodes.length; i++) {
          const n = job.nodes[i];
          if (!n || n.isConnected === false) return false;
          if (peekThoughtNodeOriginal(n) !== job.origSnapshots[i]) return false;
        }
        const parsed = parseInlineCodeAnchoredTranslation(zhText, job.codeEls.length);
        if (!parsed) return false;
        return applyThoughtInlineCodeCompositeValue(job, parsed, job.targetLang);
      }
      if (Array.isArray(job.nodes) && job.nodes.length > 0 && Array.isArray(job.origSnapshots)) {
        for (let i = 0; i < job.nodes.length; i++) {
          const n = job.nodes[i];
          if (!n || n.isConnected === false) return false;
          if (peekThoughtNodeOriginal(n) !== job.origSnapshots[i]) return false;
        }
        const formattedGroup = typeof job.format === 'function' ? job.format(zhText) : zhText;
        if (formattedGroup) {
          applyThoughtRunTranslatedValue(
            job.nodes,
            job.origSnapshots,
            job.combinedRaw || job.origSnapshots.join(''),
            formattedGroup,
            job.targetLang
          );
          return true;
        }
        return false;
      }
      const node = job.node;
      if (!node || (node.isConnected === false)) return false;
      if (origTextByNode.get(node) !== job.origSnapshot) return false;

      const formatted = job.format(zhText);
      if (formatted) {
        applyTranslatedValue(node, preserveOuterWhitespace(job.origSnapshot, formatted));
        return true;
      }
      return false;
    }

    function clearQueuedSnapshotsForJobs(jobs, expectedTargetLang) {
      if (!Array.isArray(jobs)) return;
      for (let i = 0; i < jobs.length; i++) {
        const job = jobs[i];
        if (!job) continue;
        const nodes = Array.isArray(job.nodes) && job.nodes.length > 0
          ? job.nodes
          : (job.node ? [job.node] : []);
        for (let k = 0; k < nodes.length; k++) {
          const node = nodes[k];
          if (!node) continue;
          if (expectedTargetLang) {
            const curSnap = queuedSnapshotByNode.get(node);
            const expectedPrefix = `${job.epoch}|${job.translationEpoch}|${expectedTargetLang}|`;
            if (curSnap && curSnap.startsWith(expectedPrefix)) {
              queuedSnapshotByNode.delete(node);
            }
            const curProc = processedStateByNode.get(node);
            if (
              curProc
              && curProc.targetLang === expectedTargetLang
              && curProc.epoch === job.epoch
              && curProc.translationEpoch === job.translationEpoch
            ) {
              processedStateByNode.delete(node);
            }
          } else {
            queuedSnapshotByNode.delete(node);
            processedStateByNode.delete(node);
          }
        }
      }
    }

    function collectRetryRootForJob(job) {
      if (!job) return null;
      if (job.blockEl && job.blockEl.isConnected !== false) return job.blockEl;
      const targetNode = job.node || (Array.isArray(job.nodes) ? job.nodes[0] : null);
      if (!targetNode || targetNode.isConnected === false) return null;
      return targetNode.parentElement || targetNode;
    }

    function scheduleUnresolvedEntriesRetry(unresolvedEntries) {
      if (!Array.isArray(unresolvedEntries) || unresolvedEntries.length === 0) return;
      if (!isActivelyEnabled() || isDocumentHidden()) return;
      let chosenStepIdx = -1;
      for (let i = 0; i < unresolvedEntries.length; i++) {
        const entry = unresolvedEntries[i];
        if (!entry || !entry.cacheKey || !Array.isArray(entry.jobs) || entry.jobs.length === 0) continue;
        const attempts = retryCountByTextKey.get(entry.cacheKey) || 0;
        if (attempts >= unresolvedRetryDelaysMs.length) continue;
        let addedAnyRoot = false;
        for (let j = 0; j < entry.jobs.length; j++) {
          const rootCandidate = collectRetryRootForJob(entry.jobs[j]);
          if (rootCandidate) {
            pendingRetryRoots.add(rootCandidate);
            addedAnyRoot = true;
          }
        }
        if (addedAnyRoot) {
          if (retryCountByTextKey.size >= FRONTEND_CACHE_LIMIT && !retryCountByTextKey.has(entry.cacheKey)) {
            const oldestKey = retryCountByTextKey.keys().next().value;
            if (oldestKey !== undefined) retryCountByTextKey.delete(oldestKey);
          }
          retryCountByTextKey.set(entry.cacheKey, attempts + 1);
          if (chosenStepIdx < 0 || attempts < chosenStepIdx) {
            chosenStepIdx = attempts;
          }
        }
      }
      if (chosenStepIdx < 0 || pendingRetryRoots.size === 0 || retryRescanTimer) return;
      const delayMs = unresolvedRetryDelaysMs[Math.min(chosenStepIdx, unresolvedRetryDelaysMs.length - 1)];
      retryRescanTimer = setTimeout(() => {
        retryRescanTimer = null;
        if (!isActivelyEnabled()) {
          pendingRetryRoots.clear();
          return;
        }
        if (isDocumentHidden()) {
          pendingRetryRoots.clear();
          suspendScanningWhileHidden(true);
          return;
        }
        const roots = Array.from(pendingRetryRoots);
        pendingRetryRoots.clear();
        let queuedAny = false;
        for (let i = 0; i < roots.length; i++) {
          const r = roots[i];
          if (r && r.isConnected !== false) {
            if (enqueueRootForScan(r)) queuedAny = true;
          }
        }
        if (queuedAny) {
          armScanTimer();
        }
      }, delayMs);
      retryRescanTimer?.unref?.();
    }

    async function flushMicroBatch() {
      if (!isActivelyEnabled() || !translateBatchFn) {
        clearInFlightAndPendingTranslations(false);
        return;
      }
      if (isDocumentHidden()) {
        suspendScanningWhileHidden(true);
        return;
      }
      if (isTypingBurstActive()) {
        if (!batchTimer && pendingJobsByText.size > 0) {
          batchTimer = setTimeout(() => {
            batchTimer = null;
            void flushMicroBatch();
          }, TYPING_BURST_YIELD_MS);
        }
        return;
      }
      const batchTargetLang = getEffectiveTargetLang();
      const sliceEntries = [];
      for (const [cacheKey, entry] of pendingJobsByText.entries()) {
        if (!entry || entry.targetLang !== batchTargetLang) {
          if (entry && entry.jobs) {
            clearQueuedSnapshotsForJobs(entry.jobs, entry.targetLang || null);
          }
          pendingJobsByText.delete(cacheKey);
          continue;
        }
        if (sliceEntries.length < MAX_BATCH_SIZE) {
          sliceEntries.push({ cacheKey, text: entry.text, jobs: entry.jobs });
          pendingJobsByText.delete(cacheKey);
        }
      }
      if (sliceEntries.length === 0) return;

      const epochAtSend = sessionEpoch;
      const translationEpochAtSend = translationEpoch;
      const batchFlights = new Map();
      const sliceTexts = [];
      for (const item of sliceEntries) {
        sliceTexts.push(item.text);
        const existingFlight = inFlightTexts.get(item.cacheKey);
        let flightRecord;
        if (
          existingFlight
          && !existingFlight.cancelled
          && existingFlight.epoch === epochAtSend
          && existingFlight.translationEpoch === translationEpochAtSend
        ) {
          existingFlight.jobs.push(...item.jobs);
          flightRecord = existingFlight;
        } else {
          flightRecord = {
            epoch: epochAtSend,
            translationEpoch: translationEpochAtSend,
            targetLang: batchTargetLang,
            cancelled: false,
            jobs: item.jobs.slice()
          };
          inFlightTexts.set(item.cacheKey, flightRecord);
        }
        batchFlights.set(item.cacheKey, flightRecord);
      }

      if (pendingJobsByText.size > 0 && !batchTimer) {
        batchTimer = setTimeout(() => {
          batchTimer = null;
          void flushMicroBatch();
        }, microBatchDelayMs);
      }

      const unresolvedEntries = [];
      try {
        const res = await translateBatchFn({
          texts: sliceTexts,
          targetLang: batchTargetLang
        });
        const map = (res && res.translations && typeof res.translations === 'object') ? res.translations : {};
        const upstreamUnavailable = Boolean(res && (res.ok === false || res.source === 'unavailable'));
        const isStale = (
          translationEpochAtSend !== translationEpoch
          || epochAtSend !== sessionEpoch
          || batchTargetLang !== getEffectiveTargetLang()
          || !isActivelyEnabled()
        );
        for (const item of sliceEntries) {
          const flightRef = batchFlights.get(item.cacheKey);
          const curFlight = inFlightTexts.get(item.cacheKey);
          if (curFlight && curFlight === flightRef) {
            inFlightTexts.delete(item.cacheKey);
          }
          if (isStale || !flightRef || flightRef.cancelled) continue;
          const allWaiting = flightRef.jobs.filter((job) => job && !job.cancelled);
          if (allWaiting.length === 0) continue;
          const zh = typeof map[item.text] === 'string' ? map[item.text].trim() : '';
          if (!zh) {
            releaseUnfinishedJobsForRetry(allWaiting);
            const nonFallbackJobs = [];
            for (let w = 0; w < allWaiting.length; w++) {
              const wJob = allWaiting[w];
              if (
                !upstreamUnavailable
                && wJob.kind === 'inline_code_composite'
                && Array.isArray(wJob.inlineCodeFallbackRuns)
                && !wJob._inlineCodeFallbackTried
              ) {
                wJob._inlineCodeFallbackTried = true;
                for (let r = 0; r < wJob.inlineCodeFallbackRuns.length; r++) {
                  processThoughtTextRun(wJob.inlineCodeFallbackRuns[r], true, batchTargetLang, wJob.blockEl, wJob.blockRawSig);
                }
              } else {
                nonFallbackJobs.push(wJob);
              }
            }
            if (nonFallbackJobs.length > 0) {
              unresolvedEntries.push({ cacheKey: item.cacheKey, text: item.text, jobs: nonFallbackJobs });
            }
            continue;
          }
          const compositeFallbackJobs = [];
          let anyApplied = false;
          for (const job of allWaiting) {
            if (job.kind === 'inline_code_composite') {
              const ok = applyJobWithTranslation(job, zh);
              if (ok) {
                anyApplied = true;
              } else {
                compositeFallbackJobs.push(job);
              }
            } else {
              anyApplied = true;
              applyJobWithTranslation(job, zh);
            }
          }
          if (anyApplied) {
            retryCountByTextKey.delete(item.cacheKey);
            cacheSet(item.text, zh, batchTargetLang);
          }
          if (compositeFallbackJobs.length > 0) {
            releaseUnfinishedJobsForRetry(compositeFallbackJobs);
            for (let c = 0; c < compositeFallbackJobs.length; c++) {
              const cJob = compositeFallbackJobs[c];
              if (Array.isArray(cJob.inlineCodeFallbackRuns) && !cJob._inlineCodeFallbackTried) {
                cJob._inlineCodeFallbackTried = true;
                for (let r = 0; r < cJob.inlineCodeFallbackRuns.length; r++) {
                  processThoughtTextRun(cJob.inlineCodeFallbackRuns[r], true, batchTargetLang, cJob.blockEl, cJob.blockRawSig);
                }
              }
            }
          }
        }
      } catch {
        const isStale = (
          translationEpochAtSend !== translationEpoch
          || epochAtSend !== sessionEpoch
          || batchTargetLang !== getEffectiveTargetLang()
        );
        for (const item of sliceEntries) {
          const flightRef = batchFlights.get(item.cacheKey);
          const curFlight = inFlightTexts.get(item.cacheKey);
          if (curFlight && curFlight === flightRef) {
            inFlightTexts.delete(item.cacheKey);
          }
          if (isStale || !flightRef || flightRef.cancelled) continue;
          const failedJobs = flightRef.jobs.filter((job) => job && !job.cancelled);
          if (failedJobs.length > 0) {
            releaseUnfinishedJobsForRetry(failedJobs);
            unresolvedEntries.push({ cacheKey: item.cacheKey, text: item.text, jobs: failedJobs });
          }
        }
      }
      if (unresolvedEntries.length > 0) {
        scheduleUnresolvedEntriesRetry(unresolvedEntries);
      }
    }

    function isInsideInteractiveHeaderElement(el) {
      let cur = el;
      let depth = 0;
      while (cur && cur.nodeType === 1 && depth < 6) {
        const tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
        if (tag === 'BUTTON' || tag === 'SUMMARY') return true;
        if (typeof cur.getAttribute === 'function' && cur.getAttribute('role') === 'button') {
          return true;
        }
        cur = cur.parentElement;
        depth++;
      }
      return false;
    }

    function readOriginalBoundedHeaderText(el) {
      if (!el) return '';
      if (el.nodeType === 3) {
        const curVal = String(el.nodeValue || '');
        if (lastAppliedByNode.has(el) && curVal === lastAppliedByNode.get(el)) {
          return String(origTextByNode.get(el) ?? curVal);
        }
        return curVal;
      }
      const stack = [el];
      let out = '';
      let visited = 0;
      while (stack.length > 0 && visited < 24 && out.length < 160) {
        const cur = stack.pop();
        if (!cur) continue;
        visited++;
        if (cur.nodeType === 3) {
          const curVal = String(cur.nodeValue || '');
          if (lastAppliedByNode.has(cur) && curVal === lastAppliedByNode.get(cur)) {
            out += String(origTextByNode.get(cur) ?? curVal);
          } else {
            out += curVal;
          }
        } else if (cur.nodeType === 1) {
          const tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
          if (FORBIDDEN_TAGS.has(tag)) continue;
          const kids = cur.childNodes;
          if (kids && kids.length > 0) {
            for (let i = kids.length - 1; i >= 0; i--) {
              stack.push(kids[i]);
            }
          } else if (cur === el && typeof cur.textContent === 'string') {
            out += cur.textContent;
          }
        }
      }
      return out;
    }

    function resolveThoughtStreamContextFast(startEl) {
      if (!startEl || startEl.nodeType !== 1) {
        return { active: false, completed: false, scopeEl: null, bodyEl: null, headerEl: null };
      }
      let bodyEl = null;
      let cardEl = null;
      let timelineChildEl = null;
      let cur = startEl;
      let depth = 0;
      while (cur && cur.nodeType === 1 && depth < 12) {
        if (!bodyEl && isSelfThoughtBodyContainer(cur)) {
          bodyEl = cur;
        }
        if (!cardEl && isSingleThoughtCardElement(cur)) {
          cardEl = cur;
        }
        const parent = cur.parentElement;
        if (
          parent
          && parent.nodeType === 1
          && typeof parent.getAttribute === 'function'
          && parent.getAttribute('data-testid') === 'worked-for-collapsible'
        ) {
          timelineChildEl = cur;
        }
        cur = parent;
        depth++;
      }

      let headerEl = null;
      if (bodyEl) {
        const prev = getPrevElementSiblingSafe(bodyEl);
        if (prev && !isSelfThoughtBodyContainer(prev) && !containsNodeSafe(prev, startEl)) {
          headerEl = prev;
        }
      }
      if (!headerEl && cardEl) {
        const first = getFirstElementChildSafe(cardEl);
        if (first && first !== bodyEl && !isSelfThoughtBodyContainer(first) && !containsNodeSafe(first, startEl)) {
          headerEl = first;
        }
      }
      if (!headerEl && timelineChildEl) {
        const prev = getPrevElementSiblingSafe(timelineChildEl);
        if (prev && !isSelfThoughtBodyContainer(prev) && !containsNodeSafe(prev, startEl)) {
          headerEl = prev;
        }
      }
      if (!headerEl) {
        const triggerInfo = findTriggerBasedThoughtInfoCached(bodyEl || startEl)
          || (bodyEl && bodyEl !== startEl ? findTriggerBasedThoughtInfoCached(startEl) : null);
        if (triggerInfo) {
          headerEl = triggerInfo.headerEl;
          if (!bodyEl && triggerInfo.bodyEl) bodyEl = triggerInfo.bodyEl;
          if (!cardEl && triggerInfo.cardEl) cardEl = triggerInfo.cardEl;
        }
      }

      if (!headerEl) {
        return {
          active: false,
          completed: false,
          scopeEl: cardEl || bodyEl || null,
          bodyEl: bodyEl || cardEl || null,
          headerEl: null
        };
      }

      const headerText = readOriginalBoundedHeaderText(headerEl).trim();
      const dataActiveVal = readHeaderDataActiveValue(headerEl);
      const completed = Boolean(
        (headerText && COMPLETED_THOUGHT_HEADER_RE.test(headerText))
        || dataActiveVal === 'false'
      );
      const active = Boolean(
        !completed
        && (
          (headerText && ACTIVE_THOUGHT_HEADER_RE.test(headerText))
          || dataActiveVal === 'true'
          || hasHeaderActiveAnimation(headerEl)
        )
      );
      return {
        active,
        completed,
        scopeEl: cardEl || bodyEl || headerEl,
        bodyEl: bodyEl || cardEl || startEl,
        headerEl
      };
    }

    function findThoughtParagraphBlock(nodeOrEl) {
      let cur = nodeOrEl && nodeOrEl.nodeType === 3 ? nodeOrEl.parentElement : nodeOrEl;
      if (!cur || cur.nodeType !== 1 || isInsideInteractiveHeaderElement(cur)) return null;
      let depth = 0;
      while (cur && cur.nodeType === 1 && depth < 10) {
        if (isElementForbiddenCached(cur)) return null;
        const tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
        if (THOUGHT_COMPLEX_CONTAINER_TAGS.has(tag)) return null;
        if (THOUGHT_INLINE_TAGS.has(tag)) {
          const parent = cur.parentElement;
          if (!parent || parent.nodeType !== 1 || isElementForbiddenCached(parent)) {
            return cur;
          }
          const parentFlags = ancestryFlagsByElement.get(parent) || 0;
          if (!isInsideThoughtBodyFromFlags(parentFlags) && !isInsideThoughtBody(parent)) {
            return cur;
          }
          cur = parent;
          depth++;
          continue;
        }
        return cur;
      }
      return null;
    }

    function peekThoughtNodeOriginal(node) {
      if (!node || node.nodeType !== 3) return '';
      const curVal = String(node.nodeValue ?? '');
      if (collapsedFollowerByNode.has(node)) {
        if (curVal === '') return origTextByNode.get(node) ?? '';
        const prevOrig = origTextByNode.get(node) || '';
        const meta = collapsedFollowerByNode.get(node);
        const leadNode = meta && meta.leadNode;
        const leadStillTranslated = Boolean(
          leadNode
          && lastAppliedByNode.has(leadNode)
          && leadNode.nodeValue === lastAppliedByNode.get(leadNode)
        );
        if (leadStillTranslated && prevOrig && !curVal.startsWith(prevOrig)) {
          return (/[A-Za-z0-9]$/.test(prevOrig) && /^[A-Za-z0-9]/.test(curVal))
            ? `${prevOrig} ${curVal}`
            : `${prevOrig}${curVal}`;
        }
        return curVal;
      }
      if (lastAppliedByNode.has(node) && curVal === lastAppliedByNode.get(node)) {
        return origTextByNode.get(node) ?? curVal;
      }
      const prevProcessed = processedStateByNode.get(node);
      const existingBase = streamBaseByNode.get(node);
      const appliedPrefix = existingBase?.appliedPrefix
        || lastAppliedByNode.get(node)
        || prevProcessed?.translatedText
        || '';
      const origBase = existingBase?.origBase
        || origTextByNode.get(node)
        || prevProcessed?.rawText
        || '';
      if (
        appliedPrefix
        && origBase
        && appliedPrefix !== origBase
        && curVal.length > appliedPrefix.length
        && curVal.startsWith(appliedPrefix)
      ) {
        const suffix = curVal.slice(appliedPrefix.length);
        if (/[A-Za-z]/.test(suffix) || suffix.trim() === '') {
          return mergeOriginalWithAppendedSuffix(origBase, suffix);
        }
      }
      if (
        (prevProcessed && curVal !== prevProcessed.translatedText && curVal !== prevProcessed.rawText)
        || (lastAppliedByNode.has(node) && curVal !== lastAppliedByNode.get(node))
      ) {
        return curVal;
      }
      return origTextByNode.has(node) ? origTextByNode.get(node) : curVal;
    }

    function resolveAndSyncThoughtNodeOriginal(node) {
      if (!node || node.nodeType !== 3) return '';
      const curVal = String(node.nodeValue ?? '');
      if (collapsedFollowerByNode.has(node)) {
        if (curVal === '') {
          return captureOriginalIfNeeded(node);
        }
        const nextOrig = peekThoughtNodeOriginal(node);
        collapsedFollowerByNode.delete(node);
        origTextByNode.set(node, nextOrig);
        lastAppliedByNode.delete(node);
        queuedSnapshotByNode.delete(node);
        processedStateByNode.delete(node);
        return nextOrig;
      }
      if (lastAppliedByNode.has(node) && curVal === lastAppliedByNode.get(node)) {
        return captureOriginalIfNeeded(node);
      }
      const streamRec = tryReconstructStreamAppendedOriginal(node, curVal);
      if (streamRec && streamRec.hasEnglishSuffix) {
        origTextByNode.set(node, streamRec.reconstructed);
        lastAppliedByNode.delete(node);
        queuedSnapshotByNode.delete(node);
        processedStateByNode.delete(node);
        return streamRec.reconstructed;
      }
      const prevProcessed = processedStateByNode.get(node);
      if (
        (prevProcessed && curVal !== prevProcessed.translatedText && curVal !== prevProcessed.rawText)
        || (lastAppliedByNode.has(node) && curVal !== lastAppliedByNode.get(node))
      ) {
        streamBaseByNode.delete(node);
        origTextByNode.set(node, curVal);
        lastAppliedByNode.delete(node);
        queuedSnapshotByNode.delete(node);
        processedStateByNode.delete(node);
        return curVal;
      }
      return captureOriginalIfNeeded(node);
    }

    function isEligibleInlineCodeAnchor(el) {
      if (!el || el.nodeType !== 1) return false;
      const tag = el.tagName ? String(el.tagName).toUpperCase() : '';
      if (tag !== 'CODE') return false;
      if (isPluginOwnedSubtree(el)) return false;
      if (typeof el.getAttribute === 'function') {
        if (el.getAttribute('data-ag-work-steps-ignore') === 'true') return false;
        if (el.getAttribute('role') === 'button') return false;
      }
      const kids = el.children || el.childNodes;
      if (kids && typeof kids.length === 'number') {
        for (let i = 0; i < kids.length; i++) {
          const ch = kids[i];
          if (ch && ch.nodeType === 1) {
            const cTag = ch.tagName ? String(ch.tagName).toUpperCase() : '';
            if (!THOUGHT_INLINE_TAGS.has(cTag)) return false;
          }
        }
      }
      const txt = String(el.textContent || '');
      if (!txt || txt.length > MAX_INLINE_CODE_ANCHOR_CHARS || /[\r\n]/.test(txt)) return false;
      return true;
    }

    function isCodeRunItem(item) {
      return Boolean(item && item.kind === 'code' && item.codeEl);
    }

    function collectThoughtParagraphRuns(blockEl) {
      if (!blockEl || blockEl.nodeType !== 1) return { runs: [], hasInlineCode: false, rawSig: '' };
      const rawRuns = [];
      let curRun = [];
      let hasInlineCode = false;
      let hasInlineElementInBlock = false;
      const sigParts = [];

      const flushCurRun = () => {
        if (curRun.length > 0) {
          rawRuns.push(curRun);
          curRun = [];
        }
      };

      const resolveChildIterationList = (parent) => {
        const kids = parent.childNodes;
        if (!kids || typeof kids.length !== 'number') return [];
        if (parent === blockEl && origChildOrderByBlock.has(blockEl)) {
          const savedOrder = origChildOrderByBlock.get(blockEl) || [];
          const liveSet = new Set();
          for (let i = 0; i < kids.length; i++) {
            if (!syntheticThoughtNodes.has(kids[i])) {
              liveSet.add(kids[i]);
            }
          }
          const ordered = [];
          const seenSaved = new Set();
          for (let i = 0; i < savedOrder.length; i++) {
            if (liveSet.has(savedOrder[i])) {
              ordered.push(savedOrder[i]);
              seenSaved.add(savedOrder[i]);
            }
          }
          for (let i = 0; i < kids.length; i++) {
            const ch = kids[i];
            if (!syntheticThoughtNodes.has(ch) && !seenSaved.has(ch)) {
              ordered.push(ch);
            }
          }
          return ordered;
        }
        const list = [];
        for (let i = 0; i < kids.length; i++) {
          if (!syntheticThoughtNodes.has(kids[i])) {
            list.push(kids[i]);
          }
        }
        return list;
      };

      const visitChildren = (parent) => {
        const kids = resolveChildIterationList(parent);
        for (let i = 0; i < kids.length; i++) {
          const ch = kids[i];
          if (!ch) continue;
          if (ch.nodeType === 3) {
            const peeked = peekThoughtNodeOriginal(ch);
            sigParts.push(peeked);
            if (
              parent === blockEl
              && !hasInlineElementInBlock
              && curRun.length > 0
            ) {
              const prevNode = curRun[curRun.length - 1];
              if (!isCodeRunItem(prevNode) && prevNode.parentElement === blockEl) {
                const prevOrig = peekThoughtNodeOriginal(prevNode);
                const nextOrig = peeked;
                if (
                  /[A-Za-z0-9]$/.test(prevOrig)
                  && /^[A-Z][a-z]/.test(nextOrig)
                  && countEnglishWords(prevOrig) >= 3
                  && countEnglishWords(nextOrig) >= 3
                ) {
                  flushCurRun();
                }
              }
            }
            curRun.push(ch);
          } else if (ch.nodeType === 1) {
            const tag = ch.tagName ? String(ch.tagName).toUpperCase() : '';
            if (tag === 'CODE') {
              hasInlineCode = true;
              if (isEligibleInlineCodeAnchor(ch)) {
                hasInlineElementInBlock = true;
                const codeTxt = String(ch.textContent || '');
                sigParts.push(`[[C:${codeTxt}]]`);
                curRun.push({ kind: 'code', codeEl: ch, codeText: codeTxt });
                continue;
              }
            }
            if (
              THOUGHT_INLINE_TAGS.has(tag)
              && !isElementForbiddenCached(ch)
              && !(typeof ch.getAttribute === 'function' && ch.getAttribute('role') === 'button')
            ) {
              hasInlineElementInBlock = true;
              visitChildren(ch);
            } else {
              flushCurRun();
            }
          }
        }
      };

      visitChildren(blockEl);
      flushCurRun();

      const runs = [];
      for (let r = 0; r < rawRuns.length; r++) {
        const list = rawRuns[r];
        let startIdx = 0;
        let endIdx = list.length - 1;
        while (startIdx <= endIdx && !isCodeRunItem(list[startIdx]) && !peekThoughtNodeOriginal(list[startIdx]).trim()) {
          startIdx++;
        }
        while (endIdx >= startIdx && !isCodeRunItem(list[endIdx]) && !peekThoughtNodeOriginal(list[endIdx]).trim()) {
          endIdx--;
        }
        if (startIdx <= endIdx) {
          runs.push(list.slice(startIdx, endIdx + 1));
        }
      }
      return { runs, hasInlineCode, rawSig: sigParts.join('\u0001') };
    }

    function processThoughtInlineCodeCompositeRun(runItems, curTargetLang, blockEl, blockRawSig) {
      const slots = [[]];
      const codeEls = [];
      const allTextNodes = [];
      for (let i = 0; i < runItems.length; i++) {
        const item = runItems[i];
        if (isCodeRunItem(item)) {
          codeEls.push(item.codeEl);
          slots.push([]);
        } else if (item && item.nodeType === 3) {
          slots[slots.length - 1].push(item);
          allTextNodes.push(item);
        }
      }
      if (codeEls.length === 0 || allTextNodes.length === 0) return false;

      const slotSnapshots = new Array(slots.length);
      const slotRawStrings = new Array(slots.length);
      const origSnapshots = [];
      for (let s = 0; s < slots.length; s++) {
        const sNodes = slots[s];
        const snaps = new Array(sNodes.length);
        for (let j = 0; j < sNodes.length; j++) {
          const orig = resolveAndSyncThoughtNodeOriginal(sNodes[j]);
          snaps[j] = orig;
          origSnapshots.push(orig);
        }
        slotSnapshots[s] = snaps;
        slotRawStrings[s] = snaps.join('');
      }

      const naturalJoined = slotRawStrings.join(' ');
      if (/ACV_CODE_\s*\d+/i.test(naturalJoined)) {
        let fallbackDidWork = false;
        for (let s = 0; s < slots.length; s++) {
          if (slots[s].length > 0 && processThoughtTextRun(slots[s], true, curTargetLang, blockEl, blockRawSig)) {
            fallbackDidWork = true;
          }
        }
        return fallbackDidWork;
      }

      let combinedMaskedRaw = '';
      for (let s = 0; s < slots.length; s++) {
        combinedMaskedRaw += slotRawStrings[s];
        if (s < codeEls.length) {
          combinedMaskedRaw += `ACV_CODE_${s}`;
        }
      }
      const combinedTrimmed = combinedMaskedRaw.trim();
      const groupSnapKey = `${sessionEpoch}|${translationEpoch}|${curTargetLang}|GROUP:${combinedMaskedRaw}`;

      let allAlreadyApplied = true;
      for (let i = 0; i < allTextNodes.length; i++) {
        const n = allTextNodes[i];
        const prev = processedStateByNode.get(n);
        if (
          !prev
          || prev.epoch !== sessionEpoch
          || prev.translationEpoch !== translationEpoch
          || prev.targetLang !== curTargetLang
          || prev.rawText !== origSnapshots[i]
          || String(n.nodeValue ?? '') !== prev.translatedText
          || !lastAppliedByNode.has(n)
        ) {
          allAlreadyApplied = false;
          break;
        }
      }
      if (allAlreadyApplied) {
        fastSkipHits++;
        return false;
      }

      const leadNode = allTextNodes[0];
      if (queuedSnapshotByNode.get(leadNode) === groupSnapKey) {
        let allQueuedSame = true;
        for (let i = 1; i < allTextNodes.length; i++) {
          if (queuedSnapshotByNode.get(allTextNodes[i]) !== groupSnapKey) {
            allQueuedSame = false;
            break;
          }
        }
        if (allQueuedSame) {
          fastSkipHits++;
          return false;
        }
      }

      if (!naturalJoined.trim() || isAlreadyMostlyChinese(naturalJoined) || countEnglishWords(naturalJoined) < 1) {
        for (let i = 0; i < allTextNodes.length; i++) {
          recordProcessedNode(allTextNodes[i], origSnapshots[i], allTextNodes[i].nodeValue, curTargetLang);
        }
        return false;
      }

      const fallbackRuns = slots.filter((sNodes) => sNodes.length > 0);
      const compositeJob = {
        kind: 'inline_code_composite',
        node: leadNode,
        nodes: allTextNodes,
        origSnapshots,
        slots,
        slotSnapshots,
        codeEls,
        inlineCodeFallbackRuns: fallbackRuns,
        combinedRaw: combinedMaskedRaw,
        blockEl: blockEl || null,
        blockRawSig: blockRawSig || '',
        epoch: sessionEpoch,
        targetLang: curTargetLang,
        format: (zh) => zh
      };

      const cachedComposite = cacheGet(combinedTrimmed, curTargetLang);
      if (cachedComposite) {
        const parsedCached = parseInlineCodeAnchoredTranslation(cachedComposite, codeEls.length);
        if (parsedCached && applyThoughtInlineCodeCompositeValue(compositeJob, parsedCached, curTargetLang)) {
          return true;
        }
      }

      enqueueTranslation(combinedTrimmed, compositeJob);
      return true;
    }

    function processThoughtTextRun(runNodes, hasInlineCode, curTargetLang, blockEl = null, blockRawSig = '') {
      if (!Array.isArray(runNodes) || runNodes.length === 0) return false;
      let containsCodeAnchor = false;
      for (let i = 0; i < runNodes.length; i++) {
        if (isCodeRunItem(runNodes[i])) {
          containsCodeAnchor = true;
          break;
        }
      }
      if (containsCodeAnchor) {
        return processThoughtInlineCodeCompositeRun(runNodes, curTargetLang, blockEl, blockRawSig);
      }
      if (runNodes.length === 1) {
        const singleNode = runNodes[0];
        const curVal = String(singleNode.nodeValue ?? '');
        const rawOrig = resolveAndSyncThoughtNodeOriginal(singleNode);
        const singleSnapKey = `${sessionEpoch}|${translationEpoch}|${curTargetLang}|${rawOrig}`;
        if (queuedSnapshotByNode.get(singleNode) === singleSnapKey) {
          recordProcessedNode(singleNode, rawOrig, curVal, curTargetLang);
          fastSkipHits++;
          return false;
        }
        const trimmed = rawOrig.trim();
        const minWords = hasInlineCode ? 2 : 3;
        if (!trimmed || isAlreadyMostlyChinese(trimmed) || countEnglishWords(trimmed) < minWords) {
          recordProcessedNode(singleNode, rawOrig, curVal, curTargetLang);
          return false;
        }
        const cached = cacheGet(trimmed, curTargetLang);
        if (cached) {
          applyTranslatedValue(singleNode, preserveOuterWhitespace(rawOrig, cached));
          return true;
        }
        enqueueTranslation(trimmed, {
          node: singleNode,
          blockEl: blockEl || null,
          blockRawSig: blockRawSig || '',
          epoch: sessionEpoch,
          targetLang: curTargetLang,
          origSnapshot: rawOrig,
          format: (zh) => zh
        });
        return true;
      }

      const origSnapshots = new Array(runNodes.length);
      for (let i = 0; i < runNodes.length; i++) {
        origSnapshots[i] = resolveAndSyncThoughtNodeOriginal(runNodes[i]);
      }
      const combinedRaw = origSnapshots.join('');
      const combinedTrimmed = combinedRaw.trim();
      const groupSnapKey = `${sessionEpoch}|${translationEpoch}|${curTargetLang}|GROUP:${combinedRaw}`;

      const leadNode = runNodes[0];
      let allAlreadyApplied = true;
      for (let i = 0; i < runNodes.length; i++) {
        const n = runNodes[i];
        const prev = processedStateByNode.get(n);
        if (
          !prev
          || prev.epoch !== sessionEpoch
          || prev.translationEpoch !== translationEpoch
          || prev.targetLang !== curTargetLang
          || prev.rawText !== origSnapshots[i]
          || String(n.nodeValue ?? '') !== prev.translatedText
          || !lastAppliedByNode.has(n)
        ) {
          allAlreadyApplied = false;
          break;
        }
      }
      if (allAlreadyApplied) {
        fastSkipHits++;
        return false;
      }

      if (queuedSnapshotByNode.get(leadNode) === groupSnapKey) {
        let allQueuedSame = true;
        for (let i = 1; i < runNodes.length; i++) {
          if (queuedSnapshotByNode.get(runNodes[i]) !== groupSnapKey) {
            allQueuedSame = false;
            break;
          }
        }
        if (allQueuedSame) {
          fastSkipHits++;
          return false;
        }
      }

      const minWords = hasInlineCode ? 2 : 3;
      if (!combinedTrimmed || isAlreadyMostlyChinese(combinedTrimmed) || countEnglishWords(combinedTrimmed) < minWords) {
        for (let i = 0; i < runNodes.length; i++) {
          recordProcessedNode(runNodes[i], origSnapshots[i], runNodes[i].nodeValue, curTargetLang);
        }
        return false;
      }

      const cachedGroup = cacheGet(combinedTrimmed, curTargetLang);
      if (cachedGroup) {
        applyThoughtRunTranslatedValue(runNodes, origSnapshots, combinedRaw, cachedGroup, curTargetLang);
        return true;
      }

      enqueueTranslation(combinedTrimmed, {
        node: leadNode,
        nodes: runNodes,
        origSnapshots,
        combinedRaw,
        blockEl: blockEl || null,
        blockRawSig: blockRawSig || '',
        epoch: sessionEpoch,
        targetLang: curTargetLang,
        format: (zh) => zh
      });
      return true;
    }

    function processThoughtParagraphBlock(blockEl, targetLang) {
      if (!blockEl || blockEl.nodeType !== 1 || blockEl.isConnected === false || !isActivelyEnabled()) {
        return false;
      }
      if (isElementForbiddenCached(blockEl) || isNodeOutsideActiveRouteSessions(blockEl)) {
        return false;
      }
      const effLang = targetLang || getEffectiveTargetLang();
      const { runs, hasInlineCode, rawSig } = collectThoughtParagraphRuns(blockEl);
      latestBlockRawSigByElement.set(blockEl, rawSig);
      let didWork = false;
      for (let i = 0; i < runs.length; i++) {
        if (processThoughtTextRun(runs[i], hasInlineCode, effLang, blockEl, rawSig)) {
          didWork = true;
        }
      }
      return didWork;
    }

    function cancelStreamTimersInsideBlock(blockEl) {
      if (!blockEl || streamDebounceTimers.size === 0) return;
      for (const [node, tmr] of streamDebounceTimers.entries()) {
        if (containsNodeSafe(blockEl, node)) {
          clearTimeout(tmr);
          streamDebounceTimers.delete(node);
        }
      }
    }

    function isThoughtQuietEntryStillActive(entry) {
      if (!entry || !entry.blockEl || entry.blockEl.isConnected === false) return false;
      const liveCtx = resolveThoughtStreamContextFast(entry.blockEl);
      if (liveCtx.headerEl) entry.headerEl = liveCtx.headerEl;
      if (liveCtx.bodyEl) entry.bodyEl = liveCtx.bodyEl;
      if (liveCtx.scopeEl) entry.scopeEl = liveCtx.scopeEl;
      return liveCtx.active === true;
    }

    function flushDirectThoughtContainerTextNodes(containerEl) {
      if (!containerEl || containerEl.isConnected === false || !isActivelyEnabled()) return;
      const kids = containerEl.childNodes;
      if (!kids || typeof kids.length !== 'number') return;
      for (let i = 0; i < kids.length; i++) {
        const ch = kids[i];
        if (ch && ch.nodeType === 3 && String(ch.nodeValue || '').trim()) {
          processTextNode(ch, { bypassThoughtQuiet: true, inThoughtBody: true });
        }
      }
    }

    function flushThoughtBlockImmediately(blockEl, flushBatchNow = false, isFallbackContainer = false) {
      if (!blockEl || blockEl.isConnected === false || !isActivelyEnabled()) return;
      cancelStreamTimersInsideBlock(blockEl);
      if (isFallbackContainer) {
        flushDirectThoughtContainerTextNodes(blockEl);
      } else {
        processThoughtParagraphBlock(blockEl, getEffectiveTargetLang());
      }
      if (flushBatchNow && pendingJobsByText.size > 0 && !isDocumentHidden()) {
        if (batchTimer) {
          clearTimeout(batchTimer);
          batchTimer = null;
        }
        void flushMicroBatch();
      }
    }

    function scheduleActiveThoughtBlockQuietFlush(blockEl, thoughtCtx, extraOpts = null) {
      if (!blockEl || blockEl.nodeType !== 1) return;
      const isFallbackContainer = Boolean(extraOpts && extraOpts.isFallbackContainer === true);
      cancelStreamTimersInsideBlock(blockEl);
      const now = nowClockMs();
      let entry = thoughtQuietStates.get(blockEl);
      if (entry) {
        entry.lastMutatedAt = now;
        if (isFallbackContainer) entry.isFallbackContainer = true;
        if (thoughtCtx) {
          if (thoughtCtx.scopeEl) entry.scopeEl = thoughtCtx.scopeEl;
          if (thoughtCtx.bodyEl) entry.bodyEl = thoughtCtx.bodyEl;
          if (thoughtCtx.headerEl) entry.headerEl = thoughtCtx.headerEl;
        }
        if ((now - entry.firstBufferedAt) >= maxThoughtStreamWaitMs && !isTypingBurstActive()) {
          if (entry.timer) {
            clearTimeout(entry.timer);
            entry.timer = null;
          }
          thoughtQuietStates.delete(blockEl);
          flushThoughtBlockImmediately(blockEl, false, entry.isFallbackContainer);
        }
        return;
      }
      entry = {
        blockEl,
        isFallbackContainer,
        scopeEl: thoughtCtx?.scopeEl || null,
        bodyEl: thoughtCtx?.bodyEl || null,
        headerEl: thoughtCtx?.headerEl || null,
        firstBufferedAt: now,
        lastMutatedAt: now,
        timer: null
      };
      const onWake = () => {
        entry.timer = null;
        if (!isActivelyEnabled() || blockEl.isConnected === false) {
          thoughtQuietStates.delete(blockEl);
          return;
        }
        if (isDocumentHidden()) {
          thoughtQuietStates.delete(blockEl);
          suspendScanningWhileHidden(true);
          return;
        }
        if (isTypingBurstActive()) {
          entry.timer = setTimeout(onWake, TYPING_BURST_YIELD_MS);
          entry.timer?.unref?.();
          return;
        }
        if (!isThoughtQuietEntryStillActive(entry)) {
          thoughtQuietStates.delete(blockEl);
          flushThoughtBlockImmediately(blockEl, true, entry.isFallbackContainer);
          return;
        }
        const curNow = nowClockMs();
        const totalWaited = curNow - entry.firstBufferedAt;
        if (totalWaited >= maxThoughtStreamWaitMs) {
          thoughtQuietStates.delete(blockEl);
          flushThoughtBlockImmediately(blockEl, false, entry.isFallbackContainer);
          return;
        }
        const elapsed = curNow - entry.lastMutatedAt;
        const remainingQuiet = thoughtStreamQuietMs - elapsed;
        const remainingCap = maxThoughtStreamWaitMs - totalWaited;
        const nextWait = Math.min(remainingQuiet, remainingCap);
        if (nextWait > 4) {
          entry.timer = setTimeout(onWake, nextWait);
          entry.timer?.unref?.();
          return;
        }
        thoughtQuietStates.delete(blockEl);
        flushThoughtBlockImmediately(blockEl, false, entry.isFallbackContainer);
      };
      const initialDelay = Math.min(thoughtStreamQuietMs, maxThoughtStreamWaitMs);
      entry.timer = setTimeout(onWake, initialDelay);
      entry.timer?.unref?.();
      thoughtQuietStates.set(blockEl, entry);
    }

    function scanSubtreeSyncForThoughtCompletion(rootEl) {
      if (!rootEl || rootEl.isConnected === false) return;
      const stack = [rootEl];
      let guard = 0;
      while (stack.length > 0 && guard < 256) {
        const cur = stack.pop();
        if (!cur) continue;
        guard++;
        if (cur.nodeType === 3) {
          if (String(cur.nodeValue || '').trim()) {
            processTextNode(cur, { bypassThoughtQuiet: true });
          }
        } else if (cur.nodeType === 1) {
          const tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
          if (FORBIDDEN_TAGS.has(tag) || isElementForbiddenCached(cur)) continue;
          const kids = cur.childNodes;
          if (kids && kids.length > 0) {
            for (let i = kids.length - 1; i >= 0; i--) {
              stack.push(kids[i]);
            }
          }
        }
      }
    }

    function checkAndFlushCompletedThoughtStreams() {
      if (thoughtQuietStates.size === 0 || !isActivelyEnabled()) return;
      const completedEntries = [];
      for (const [blockEl, entry] of thoughtQuietStates.entries()) {
        if (!blockEl || blockEl.isConnected === false) {
          if (entry && entry.timer) clearTimeout(entry.timer);
          thoughtQuietStates.delete(blockEl);
          continue;
        }
        if (!isThoughtQuietEntryStillActive(entry)) {
          if (entry && entry.timer) {
            clearTimeout(entry.timer);
            entry.timer = null;
          }
          thoughtQuietStates.delete(blockEl);
          completedEntries.push(entry);
        }
      }
      if (completedEntries.length === 0) return;

      if (isTypingBurstActive()) {
        for (let i = 0; i < completedEntries.length; i++) {
          const entry = completedEntries[i];
          if (entry.headerEl && entry.headerEl.isConnected !== false) {
            cancelStreamTimersInsideBlock(entry.headerEl);
            enqueueRootForScanDirect(entry.headerEl);
          }
          if (entry.blockEl && entry.blockEl.isConnected !== false) {
            cancelStreamTimersInsideBlock(entry.blockEl);
            enqueueRootForScanDirect(entry.blockEl);
          }
          if (entry.bodyEl && entry.bodyEl !== entry.blockEl && entry.bodyEl.isConnected !== false) {
            enqueueRootForScanDirect(entry.bodyEl);
          }
        }
        armScanTimer();
        return;
      }

      const scannedBodies = new Set();
      for (let i = 0; i < completedEntries.length; i++) {
        const entry = completedEntries[i];
        if (entry.headerEl && entry.headerEl.isConnected !== false) {
          cancelStreamTimersInsideBlock(entry.headerEl);
          scanSubtreeSyncForThoughtCompletion(entry.headerEl);
        }
        flushThoughtBlockImmediately(entry.blockEl, false, Boolean(entry.isFallbackContainer));
        if (entry.bodyEl && entry.bodyEl !== entry.blockEl && !scannedBodies.has(entry.bodyEl)) {
          scannedBodies.add(entry.bodyEl);
          scanSubtreeSyncForThoughtCompletion(entry.bodyEl);
        }
      }

      if (pendingJobsByText.size > 0 && !isDocumentHidden()) {
        if (batchTimer) {
          clearTimeout(batchTimer);
          batchTimer = null;
        }
        void flushMicroBatch();
      }
    }

    function processTextNode(node, ctx = {}) {
      if (!node || node.nodeType !== 3 || !isActivelyEnabled()) return;

      const curTargetLang = getEffectiveTargetLang();
      const curNodeVal = String(node.nodeValue ?? '');
      const prevProcessed = processedStateByNode.get(node);
      if (
        prevProcessed &&
        prevProcessed.epoch === sessionEpoch &&
        prevProcessed.translationEpoch === translationEpoch &&
        prevProcessed.targetLang === curTargetLang &&
        curNodeVal === prevProcessed.translatedText
      ) {
        fastSkipHits++;
        return;
      }

      if (lastAppliedByNode.has(node) && curNodeVal === lastAppliedByNode.get(node)) {
        recordProcessedNode(node, origTextByNode.get(node) ?? curNodeVal, curNodeVal, curTargetLang);
        fastSkipHits++;
        return;
      }

      const parentEl = node.parentElement;
      if (!parentEl || isElementForbiddenCached(parentEl)) return;
      if (isNodeOutsideActiveRouteSessions(parentEl)) return;

      const parentFlags = ancestryFlagsByElement.get(parentEl) || 0;
      const inThoughtBody = ctx.inThoughtBody === true
        || isInsideThoughtBodyFromFlags(parentFlags)
        || isInsideThoughtBody(parentEl);

      if (inThoughtBody && !isInsideInteractiveHeaderElement(parentEl)) {
        const thoughtBlock = findThoughtParagraphBlock(node);
        if (thoughtBlock) {
          if (ctx.bypassThoughtQuiet !== true) {
            if (thoughtQuietStates.has(thoughtBlock)) {
              return;
            }
            const thoughtCtx = resolveThoughtStreamContextFast(thoughtBlock);
            if (thoughtCtx.active) {
              scheduleActiveThoughtBlockQuietFlush(thoughtBlock, thoughtCtx);
              return;
            }
          }
          regexEvalCount++;
          processThoughtParagraphBlock(thoughtBlock, curTargetLang);
          return;
        }
        if (ctx.bypassThoughtQuiet !== true) {
          const existingFallbackEntry = thoughtQuietStates.get(parentEl);
          if (existingFallbackEntry) {
            scheduleActiveThoughtBlockQuietFlush(parentEl, null, { isFallbackContainer: true });
            return;
          }
          const fallbackThoughtCtx = resolveThoughtStreamContextFast(parentEl);
          if (fallbackThoughtCtx.active) {
            scheduleActiveThoughtBlockQuietFlush(parentEl, fallbackThoughtCtx, { isFallbackContainer: true });
            return;
          }
        }
      }

      const streamReconstructed = tryReconstructStreamAppendedOriginal(node, curNodeVal);
      if (streamReconstructed) {
        if (!streamReconstructed.hasEnglishSuffix) return;
        origTextByNode.set(node, streamReconstructed.reconstructed);
        lastAppliedByNode.delete(node);
        queuedSnapshotByNode.delete(node);
        processedStateByNode.delete(node);
      } else if (
        (prevProcessed && curNodeVal !== prevProcessed.translatedText && curNodeVal !== prevProcessed.rawText)
        || (lastAppliedByNode.has(node) && curNodeVal !== lastAppliedByNode.get(node))
      ) {
        streamBaseByNode.delete(node);
        origTextByNode.set(node, curNodeVal);
        lastAppliedByNode.delete(node);
        queuedSnapshotByNode.delete(node);
      }

      const rawOriginal = captureOriginalIfNeeded(node);
      if (queuedSnapshotByNode.get(node) === `${sessionEpoch}|${translationEpoch}|${curTargetLang}|${rawOriginal}`) {
        recordProcessedNode(node, rawOriginal, curNodeVal, curTargetLang);
        fastSkipHits++;
        return;
      }
      const trimmed = rawOriginal.trim();
      if (!trimmed) {
        recordProcessedNode(node, rawOriginal, curNodeVal, curTargetLang);
        return;
      }

      if (isAlreadyMostlyChinese(trimmed) && !STANDALONE_DURATION_RE.test(trimmed)) {
        recordProcessedNode(node, rawOriginal, curNodeVal, curTargetLang);
        return;
      }

      regexEvalCount++;

      const inStepScope = ctx.inStepScope === true || isInStepScope(parentEl);
      const zhDict = pickLocaleTable(WORK_STEPS_ZH_DICT, curTargetLang);
      const actionMap = pickLocaleTable(ACTION_PREFIX_MAP, curTargetLang);
      const subagentMap = pickLocaleTable(SUBAGENT_TYPE_MAP, curTargetLang);

      let m = trimmed.match(THOUGHT_FOR_RE);
      if (m) {
        const isThinking = m[1].toLowerCase() === 'thinking';
        const dur = formatDurationZh(m[2], curTargetLang);
        const arrow = m[3] || '';
        const tpl = isThinking ? zhDict.thinkingForTpl : zhDict.thoughtForTpl;
        const formattedThought = applyLocaleTemplate(tpl, '{dur}', dur);
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, `${formattedThought}${arrow}`));
        return;
      }
      m = trimmed.match(THOUGHT_BARE_RE);
      if (m && ((!inThoughtBody && inStepScope) || safeClosest(parentEl, 'button, summary, [role="button"], [data-testid*="thought" i], [class*="thought" i]'))) {
        if (!inThoughtBody || isInsideInteractiveHeaderElement(parentEl)) {
          const verb = m[1].toLowerCase() === 'thinking' ? zhDict.thinking : zhDict.thought;
          const dots = m[2] || '';
          const arrow = m[3] || '';
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, `${verb}${dots}${arrow}`));
          return;
        }
      }

      m = trimmed.match(WORKING_RE);
      if (m && inStepScope && !inThoughtBody) {
        const dots = m[2] || '';
        const arrow = m[3] || '';
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, `${zhDict.working}${dots}${arrow}`));
        return;
      }
      m = trimmed.match(WORKED_FOR_RE);
      if (m) {
        const dur = formatDurationZh(m[1], curTargetLang);
        const arrow = m[2] || '';
        const formattedWorked = applyLocaleTemplate(zhDict.workedForTpl, '{dur}', dur);
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, `${formattedWorked}${arrow}`));
        return;
      }
      if (STANDALONE_DURATION_RE.test(trimmed) && ((inStepScope && !inThoughtBody) || ctx.allowDuration === true)) {
        const dur = formatDurationZh(trimmed, curTargetLang);
        if (dur && dur !== trimmed) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, dur));
        }
        return;
      }

      m = trimmed.match(MESSAGE_LINE_RE);
      if (m && !inThoughtBody && (inStepScope || m[3])) {
        const isToDir = m[1].toLowerCase() === 'to';
        const roleRaw = m[2].trim();
        const rawType = m[3] ? m[3].trim() : '';
        const typeZh = rawType ? (subagentMap[rawType.toLowerCase()] || rawType) : '';
        const typeSuffix = typeZh ? ` (${typeZh})` : '';
        const arrow = m[4] || '';
        const msgTpl = isToDir ? zhDict.messageToTpl : zhDict.messageFromTpl;

        const formatMsg = (roleText) => `${applyLocaleTemplate(msgTpl, '{target}', `${roleText}${typeSuffix}`)}${arrow}`;
        const cachedRole = cacheGet(roleRaw, curTargetLang);
        if (cachedRole) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatMsg(cachedRole)));
          return;
        }
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatMsg(roleRaw)));
        if (countEnglishWords(roleRaw) >= 1 && !isAlreadyMostlyChinese(roleRaw)) {
          enqueueTranslation(roleRaw, {
            node,
            epoch: sessionEpoch,
            targetLang: curTargetLang,
            origSnapshot: rawOriginal,
            format: formatMsg
          });
        }
        return;
      }

      m = trimmed.match(MESSAGE_PREFIX_ONLY_RE);
      if (m && inStepScope && !inThoughtBody) {
        const isToDir = m[1].toLowerCase() === 'to';
        const prefixText = isToDir ? zhDict.messageToPrefix : zhDict.messageFromPrefix;
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, prefixText));
        const row = findRowContainer(parentEl);
        const siblings = findFollowingTextNodesInRow(row, node);
        for (const sib of siblings) {
          const sibRaw = captureOriginalIfNeeded(sib);
          const sibTrim = sibRaw.trim();
          const typeMatch = sibTrim.match(PAREN_SUBAGENT_TYPE_RE);
          if (typeMatch) {
            const mapped = subagentMap[typeMatch[1].toLowerCase()];
            if (mapped) applyTranslatedValue(sib, preserveOuterWhitespace(sibRaw, `(${mapped})`));
            continue;
          }
          if (STANDALONE_DURATION_RE.test(sibTrim)) {
            applyTranslatedValue(sib, preserveOuterWhitespace(sibRaw, formatDurationZh(sibTrim, curTargetLang)));
            continue;
          }
          if (countEnglishWords(sibTrim) >= 1 && !isAlreadyMostlyChinese(sibTrim)) {
            enqueueTranslation(sibTrim, {
              node: sib,
              epoch: sessionEpoch,
              targetLang: curTargetLang,
              origSnapshot: sibRaw,
              format: (zh) => zh
            });
          }
        }
        return;
      }

      m = trimmed.match(STARTED_LINE_RE);
      if (m && inStepScope && !inThoughtBody) {
        const icon = m[1] ? `${m[1]} ` : '';
        const roleRaw = m[2].trim();
        const arrow = m[3] || '';
        const formatStarted = (roleText) => `${applyLocaleTemplate(zhDict.startedTpl, '{target}', `${icon}${roleText}`)}${arrow}`;
        const cachedRole = cacheGet(roleRaw, curTargetLang);
        if (cachedRole) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatStarted(cachedRole)));
          return;
        }
        applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatStarted(roleRaw)));
        if (countEnglishWords(roleRaw) >= 1 && !isAlreadyMostlyChinese(roleRaw)) {
          enqueueTranslation(roleRaw, {
            node,
            epoch: sessionEpoch,
            targetLang: curTargetLang,
            origSnapshot: rawOriginal,
            format: formatStarted
          });
        }
        return;
      }

      if (inStepScope && !inThoughtBody) {
        const fixedSummary = translateFixedSummaryPhrases(trimmed, curTargetLang);
        if (fixedSummary) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, fixedSummary));
          return;
        }
      }

      m = trimmed.match(BARE_ACTION_LABEL_RE);
      if (m && inStepScope && !inThoughtBody) {
        const verbKey = m[1].toLowerCase();
        const zhVerb = actionMap[verbKey];
        const arrow = m[2] || '';
        if (zhVerb) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, `${zhVerb}${arrow}`));
          const row = findRowContainer(parentEl);
          const siblings = findFollowingTextNodesInRow(row, node);
          for (const sib of siblings) {
            const sibRaw = captureOriginalIfNeeded(sib);
            const sibTrim = sibRaw.trim();
            if (!sibTrim || /^[›>⌄v☉•·|-]+$/.test(sibTrim)) continue;
            if (STANDALONE_DURATION_RE.test(sibTrim)) {
              applyTranslatedValue(sib, preserveOuterWhitespace(sibRaw, formatDurationZh(sibTrim, curTargetLang)));
              continue;
            }
            const fixedSib = translateFixedSummaryPhrases(sibTrim, curTargetLang);
            if (fixedSib) {
              applyTranslatedValue(sib, preserveOuterWhitespace(sibRaw, fixedSib));
              continue;
            }
            if (countEnglishWords(sibTrim) >= 1 && !isAlreadyMostlyChinese(sibTrim)) {
              const sibArrowM = sibTrim.match(/^(.*?)(\s*[›>⌄v])?$/);
              const sibBody = (sibArrowM ? sibArrowM[1] : sibTrim).trim();
              const sibArrow = sibArrowM && sibArrowM[2] ? sibArrowM[2] : '';
              enqueueTranslation(sibBody, {
                node: sib,
                epoch: sessionEpoch,
                targetLang: curTargetLang,
                origSnapshot: sibRaw,
                format: (zh) => `${zh}${sibArrow}`
              });
            }
          }
          return;
        }
      }

      m = trimmed.match(SINGLE_ACTION_LINE_RE);
      if (m && inStepScope && !inThoughtBody) {
        const verbKey = m[1].toLowerCase();
        const zhPrefix = actionMap[verbKey];
        const descRaw = m[2].trim();
        const arrow = m[3] || '';
        if (zhPrefix && descRaw) {
          const formatStep = (zhDesc) => `${zhPrefix} ${zhDesc}${arrow}`;
          const cachedDesc = cacheGet(descRaw, curTargetLang);
          if (cachedDesc) {
            applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatStep(cachedDesc)));
            return;
          }
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, formatStep(descRaw)));
          if (countEnglishWords(descRaw) >= 2 && !isAlreadyMostlyChinese(descRaw)) {
            enqueueTranslation(descRaw, {
              node,
              epoch: sessionEpoch,
              targetLang: curTargetLang,
              origSnapshot: rawOriginal,
              format: formatStep
            });
          }
          return;
        }
      }

      if (inThoughtBody && countEnglishWords(trimmed) >= 3 && !isAlreadyMostlyChinese(trimmed)) {
        const cachedThought = cacheGet(trimmed, curTargetLang);
        if (cachedThought) {
          applyTranslatedValue(node, preserveOuterWhitespace(rawOriginal, cachedThought));
          return;
        }
        enqueueTranslation(trimmed, {
          node,
          epoch: sessionEpoch,
          targetLang: curTargetLang,
          origSnapshot: rawOriginal,
          format: (zh) => zh
        });
        return;
      }

      recordProcessedNode(node, rawOriginal, curNodeVal, curTargetLang);
    }

    function enqueueRootForScanDirect(rootNode) {
      if (pendingScanRoots.size >= MAX_PENDING_SCAN_ROOTS) {
        const oldest = pendingScanRoots.values().next().value;
        if (oldest !== undefined) pendingScanRoots.delete(oldest);
      }
      pendingScanRoots.add(rootNode);
      return true;
    }

    function enqueueRootForScan(rootNode) {
      if (!rootNode) return false;
      if (rootNode.nodeType === 1) {
        const tag = rootNode.tagName ? String(rootNode.tagName).toUpperCase() : '';
        if (FORBIDDEN_TAGS.has(tag)) return false;
        if (isElementForbiddenCached(rootNode)) return false;
      } else if (rootNode.nodeType === 3) {
        const parentEl = rootNode.parentElement
          || (rootNode.parentNode && rootNode.parentNode.nodeType === 1 ? rootNode.parentNode : null);
        if (!parentEl || isElementForbiddenCached(parentEl)) return false;
      }
      return enqueueRootForScanDirect(rootNode);
    }

    function evaluateTreeWalkerNode(node) {
      if (!node) return NODE_FILTER_SKIP;
      if (node.nodeType === 1) {
        const tag = node.tagName ? String(node.tagName).toUpperCase() : '';
        if (FORBIDDEN_TAGS.has(tag)) return NODE_FILTER_REJECT;
        if (isElementForbiddenCached(node)) return NODE_FILTER_REJECT;
        if (isNodeOutsideActiveRouteSessions(node)) return NODE_FILTER_REJECT;
        return NODE_FILTER_SKIP;
      }
      if (node.nodeType === 3) {
        const raw = node.nodeValue;
        if (!raw || !String(raw).trim()) return NODE_FILTER_SKIP;
        const parentEl = node.parentElement
          || (node.parentNode && node.parentNode.nodeType === 1 ? node.parentNode : null);
        if (!parentEl || isElementForbiddenCached(parentEl) || isNodeOutsideActiveRouteSessions(parentEl)) {
          return NODE_FILTER_REJECT;
        }
        return NODE_FILTER_ACCEPT;
      }
      return NODE_FILTER_SKIP;
    }

    function createPrunedTreeWalkerState(rootNode) {
      const state = {
        walker: null,
        root: rootNode,
        filterInvoked: false,
        yieldedAny: false
      };
      const filter = createDualNodeFilter((node) => {
        state.filterInvoked = true;
        return evaluateTreeWalkerNode(node);
      });
      state.walker = doc.createTreeWalker(rootNode, TREE_WALKER_SHOW_MASK, filter);
      return state;
    }

    function drainScanSlice() {
      sliceRafHandle = null;
      if (!isActivelyEnabled() || !doc) {
        pendingScanRoots.clear();
        activeWalker = null;
        activeWalkStack = null;
        return;
      }
      if (isDocumentHidden()) {
        suspendScanningWhileHidden(true);
        return;
      }
      if (checkRouteChangedAndDiscard()) return;
      if (isTypingBurstActive()) {
        scheduleScanTimerWithDelay(TYPING_BURST_YIELD_MS, true);
        return;
      }

      const sliceStart = nowPerfMs();
      const epochAtStart = sessionEpoch;

      while ((nowPerfMs() - sliceStart) < sliceBudgetMs) {
        if (isDocumentHidden()) {
          suspendScanningWhileHidden(true);
          return;
        }
        if (isTypingBurstActive()) {
          scheduleScanTimerWithDelay(TYPING_BURST_YIELD_MS, true);
          return;
        }
        if (activeWalker) {
          let steps = 0;
          let cur = activeWalker.walker.nextNode();
          while (cur) {
            activeWalker.yieldedAny = true;
            if (cur.nodeType === 3) {
              processTextNode(cur);
            }
            steps++;
            if (isDocumentHidden()) {
              suspendScanningWhileHidden(true);
              return;
            }
            if ((steps & 7) === 0 && (nowPerfMs() - sliceStart) >= sliceBudgetMs) {
              break;
            }
            cur = activeWalker.walker.nextNode();
          }
          if (!cur) {
            const finished = activeWalker;
            activeWalker = null;
            if (!finished.yieldedAny && !finished.filterInvoked && hasWalkableDescendant(finished.root)) {
              activeWalkStack = [finished.root];
            }
          } else {
            break;
          }
          continue;
        }

        if (activeWalkStack && activeWalkStack.length > 0) {
          let steps = 0;
          while (activeWalkStack.length > 0) {
            const n = activeWalkStack.pop();
            if (!n || n.isConnected === false) continue;
            if (n.nodeType === 3) {
              processTextNode(n);
            } else if (n.nodeType === 1 || n.nodeType === 11) {
              if (n.nodeType === 1 && (isElementForbiddenCached(n) || isNodeOutsideActiveRouteSessions(n))) continue;
              const children = n.childNodes || n.children || [];
              for (let i = children.length - 1; i >= 0; i--) {
                activeWalkStack.push(children[i]);
              }
            }
            steps++;
            if (isDocumentHidden()) {
              suspendScanningWhileHidden(true);
              return;
            }
            if ((steps & 7) === 0 && (nowPerfMs() - sliceStart) >= sliceBudgetMs) {
              break;
            }
          }
          if (activeWalkStack.length === 0) {
            activeWalkStack = null;
          } else {
            break;
          }
          continue;
        }

        const nextRoot = pendingScanRoots.values().next().value;
        if (!nextRoot) break;
        pendingScanRoots.delete(nextRoot);
        if (nextRoot.isConnected === false) continue;
        if (nextRoot.nodeType === 3) {
          processTextNode(nextRoot);
          continue;
        }
        if (nextRoot.nodeType !== 1 && nextRoot.nodeType !== 11) continue;
        if (nextRoot.nodeType === 1 && (isElementForbiddenCached(nextRoot) || isNodeOutsideActiveRouteSessions(nextRoot))) continue;

        if (typeof doc.createTreeWalker === 'function') {
          activeWalker = createPrunedTreeWalkerState(nextRoot);
        } else {
          activeWalkStack = [nextRoot];
        }
      }

      if (routeEpochChangedOrInactive(epochAtStart)) return;
      if (isDocumentHidden()) {
        suspendScanningWhileHidden(true);
        return;
      }
      if (activeWalker || (activeWalkStack && activeWalkStack.length > 0) || pendingScanRoots.size > 0) {
        if (!sliceRafHandle) {
          sliceRafHandle = scheduleSliceCallback(drainScanSlice);
        }
      } else if (trackedNodes.size >= nextTrackedPruneThreshold || markedElements.size >= nextMarkedPruneThreshold) {
        pruneDisconnectedTrackedRefs(true);
      }
    }

    function routeEpochChangedOrInactive(epochAtStart) {
      if (!isActivelyEnabled() || sessionEpoch !== epochAtStart) return true;
      return checkRouteChangedAndDiscard();
    }

    function scheduleScanTimerWithDelay(delayMs, isYield) {
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      scanScheduled = true;
      scanTimerIsTypingYield = Boolean(isYield);
      scanTimer = setTimeout(() => {
        scanScheduled = false;
        scanTimerIsTypingYield = false;
        scanTimer = null;
        if (!isActivelyEnabled()) {
          pendingScanRoots.clear();
          activeWalker = null;
          activeWalkStack = null;
          return;
        }
        if (isDocumentHidden()) {
          suspendScanningWhileHidden(true);
          return;
        }
        if (isTypingBurstActive()) {
          scheduleScanTimerWithDelay(TYPING_BURST_YIELD_MS, true);
          return;
        }
        drainScanSlice();
      }, delayMs);
      scanTimer?.unref?.();
    }

    function armScanTimer() {
      if (isDocumentHidden()) {
        suspendScanningWhileHidden(true);
        return;
      }
      const typingActive = isTypingBurstActive();
      if (scanScheduled) {
        if (typingActive && !scanTimerIsTypingYield) {
          cancelSliceCallback();
          scheduleScanTimerWithDelay(TYPING_BURST_YIELD_MS, true);
        }
        return;
      }
      if (sliceRafHandle) {
        if (typingActive) {
          cancelSliceCallback();
          scheduleScanTimerWithDelay(TYPING_BURST_YIELD_MS, true);
        }
        return;
      }
      scheduleScanTimerWithDelay(typingActive ? TYPING_BURST_YIELD_MS : 40, typingActive);
    }

    function scheduleScan(dirtyRoot = null) {
      if (!isActivelyEnabled()) return;
      if (isDocumentHidden()) {
        suspendScanningWhileHidden(true);
        return;
      }
      if (dirtyRoot) {
        if (!enqueueRootForScan(dirtyRoot)) return;
      } else {
        const bodyRoot = doc?.body || doc?.documentElement;
        if (bodyRoot) enqueueRootForScan(bodyRoot);
      }
      armScanTimer();
    }

    const INSTANT_LOCAL_TEXT_MAX_LEN = 80;
    const INSTANT_LOCAL_SUBTREE_TEXT_CAP = 64;

    function isInstantLocalText(raw) {
      const trimmed = String(raw ?? '').trim();
      if (!trimmed || trimmed.length > INSTANT_LOCAL_TEXT_MAX_LEN) return false;
      return THOUGHT_FOR_RE.test(trimmed)
        || THOUGHT_BARE_RE.test(trimmed)
        || WORKING_RE.test(trimmed)
        || WORKED_FOR_RE.test(trimmed)
        || STANDALONE_DURATION_RE.test(trimmed);
    }

    function processInstantLocalSubtree(rootNode, budget = INSTANT_LOCAL_SUBTREE_TEXT_CAP) {
      if (!rootNode || budget <= 0 || !isActivelyEnabled() || isDocumentHidden() || isTypingBurstActive()) return 0;
      if (rootNode.nodeType === 3) {
        if (isInstantLocalText(rootNode.nodeValue)) {
          const p = rootNode.parentElement
            || (rootNode.parentNode && rootNode.parentNode.nodeType === 1 ? rootNode.parentNode : null);
          if (p && !isElementForbiddenCached(p)) processTextNode(rootNode);
        }
        return 1;
      }
      if (rootNode.nodeType !== 1 && rootNode.nodeType !== 11) return 0;
      if (rootNode.nodeType === 1 && (isPluginOwnedSubtree(rootNode) || isElementForbiddenCached(rootNode))) return 0;
      let count = 0;
      const stack = [rootNode];
      while (stack.length > 0 && count < budget) {
        const cur = stack.pop();
        if (!cur) continue;
        if (cur.nodeType === 3) {
          count++;
          if (isInstantLocalText(cur.nodeValue)) {
            const p = cur.parentElement
              || (cur.parentNode && cur.parentNode.nodeType === 1 ? cur.parentNode : null);
            if (p && !isElementForbiddenCached(p)) processTextNode(cur);
          }
          continue;
        }
        if (cur.nodeType === 1) {
          const tag = cur.tagName ? String(cur.tagName).toUpperCase() : '';
          if (FORBIDDEN_TAGS.has(tag)) continue;
          if (cur !== rootNode && (isPluginOwnedSubtree(cur) || isElementForbiddenCached(cur))) continue;
        }
        const kids = cur.childNodes;
        if (kids && kids.length > 0) {
          for (let i = kids.length - 1; i >= 0; i--) {
            stack.push(kids[i]);
          }
        }
      }
      return count;
    }

    function handleCharacterDataMutation(textNode) {
      if (!isActivelyEnabled() || !textNode || textNode.nodeType !== 3) return;
      if (isDocumentHidden()) {
        suspendScanningWhileHidden(true);
        return;
      }
      const curVal = String(textNode.nodeValue ?? '');
      const prevProcessed = processedStateByNode.get(textNode);
      if (
        (prevProcessed && prevProcessed.epoch === sessionEpoch && prevProcessed.translationEpoch === translationEpoch && curVal === prevProcessed.translatedText) ||
        (lastAppliedByNode.has(textNode) && curVal === lastAppliedByNode.get(textNode))
      ) {
        fastSkipHits++;
        return;
      }
      const parentEl = textNode.parentElement
        || (textNode.parentNode && textNode.parentNode.nodeType === 1 ? textNode.parentNode : null);
      if (!parentEl || isElementForbiddenCached(parentEl)) return;

      const parentFlags = ancestryFlagsByElement.get(parentEl) || 0;
      if (isInsideThoughtBodyFromFlags(parentFlags) && !isInsideInteractiveHeaderElement(parentEl)) {
        const thoughtBlock = findThoughtParagraphBlock(textNode);
        if (thoughtBlock) {
          const thoughtCtx = resolveThoughtStreamContextFast(thoughtBlock);
          if (thoughtCtx.active) {
            scheduleActiveThoughtBlockQuietFlush(thoughtBlock, thoughtCtx);
            return;
          }
        } else {
          const fallbackCtx = resolveThoughtStreamContextFast(parentEl);
          if (fallbackCtx.active) {
            scheduleActiveThoughtBlockQuietFlush(parentEl, fallbackCtx, { isFallbackContainer: true });
            return;
          }
        }
      }

      if (
        thoughtQuietStates.size > 0
        && (
          (parentFlags & ANCESTRY_FLAG_THOUGHT_CONTAINER) !== 0
          || isInsideInteractiveHeaderElement(parentEl)
        )
      ) {
        if (COMPLETED_THOUGHT_HEADER_RE.test(curVal.trim())) {
          const existingHeaderTimer = streamDebounceTimers.get(textNode);
          if (existingHeaderTimer) {
            clearTimeout(existingHeaderTimer);
            streamDebounceTimers.delete(textNode);
          }
          if (isTypingBurstActive()) {
            enqueueRootForScanDirect(textNode);
            checkAndFlushCompletedThoughtStreams();
            armScanTimer();
            return;
          }
          processTextNode(textNode);
          checkAndFlushCompletedThoughtStreams();
          return;
        }
      }

      const oldTimer = streamDebounceTimers.get(textNode);
      if (oldTimer) {
        clearTimeout(oldTimer);
        streamDebounceTimers.delete(textNode);
      }
      if (isInstantLocalText(curVal)) {
        if (isTypingBurstActive()) {
          enqueueRootForScanDirect(textNode);
          armScanTimer();
          return;
        }
        processTextNode(textNode);
        if (thoughtQuietStates.size > 0 && COMPLETED_THOUGHT_HEADER_RE.test(curVal.trim())) {
          checkAndFlushCompletedThoughtStreams();
        }
        return;
      }
      const tmr = setTimeout(() => {
        streamDebounceTimers.delete(textNode);
        if (!isActivelyEnabled() || textNode.isConnected === false) return;
        if (isDocumentHidden()) {
          suspendScanningWhileHidden(true);
          return;
        }
        if (isTypingBurstActive()) {
          enqueueRootForScanDirect(textNode);
          armScanTimer();
          return;
        }
        const liveParent = textNode.parentElement
          || (textNode.parentNode && textNode.parentNode.nodeType === 1 ? textNode.parentNode : null);
        if (!liveParent || isElementForbiddenCached(liveParent)) return;
        processTextNode(textNode);
      }, streamDebounceMs);
      tmr?.unref?.();
      streamDebounceTimers.set(textNode, tmr);
    }

    function restoreAllOriginalText() {
      sessionEpoch++;
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      scanScheduled = false;
      scanTimerIsTypingYield = false;
      pendingRescanOnVisible = false;
      clearTypingDeferredApplies(true);
      cancelSliceCallback();
      activeWalker = null;
      activeWalkStack = null;
      pendingScanRoots.clear();
      resetForbiddenCaches();
      if (batchTimer) {
        clearTimeout(batchTimer);
        batchTimer = null;
      }
      clearUnresolvedRetryTimer(true);
      retryCountByTextKey.clear();
      for (const tmr of streamDebounceTimers.values()) {
        clearTimeout(tmr);
      }
      streamDebounceTimers.clear();
      for (const entry of thoughtQuietStates.values()) {
        if (entry && entry.timer) clearTimeout(entry.timer);
      }
      thoughtQuietStates.clear();
      clearInFlightAndPendingTranslations(true);

      isApplyingTranslation = true;
      try {
        for (const synth of syntheticThoughtNodes) {
          try {
            if (synth && synth.parentNode && typeof synth.parentNode.removeChild === 'function') {
              synth.parentNode.removeChild(synth);
            }
          } catch { }
          trackedNodes.delete(synth);
        }
        syntheticThoughtNodes.clear();

        for (const blk of reorderedThoughtBlocks) {
          try {
            const origOrder = origChildOrderByBlock.get(blk);
            if (blk && Array.isArray(origOrder) && typeof blk.appendChild === 'function') {
              for (let i = 0; i < origOrder.length; i++) {
                const childNode = origOrder[i];
                if (childNode && childNode.parentNode === blk) {
                  blk.appendChild(childNode);
                }
              }
            }
            origChildOrderByBlock.delete(blk);
          } catch { }
        }
        reorderedThoughtBlocks.clear();

        for (const node of trackedNodes) {
          try {
            if (origTextByNode.has(node)) {
              const orig = origTextByNode.get(node);
              if (node.nodeValue !== orig) {
                node.nodeValue = orig;
              }
              node._agyOriginal = orig;
            }
            collapsedFollowerByNode.delete(node);
            streamBaseByNode.delete(node);
            lastAppliedByNode.delete(node);
            queuedSnapshotByNode.delete(node);
            processedStateByNode.delete(node);
          } catch { }
        }
        trackedNodes.clear();
        nextTrackedPruneThreshold = MAX_TRACKED_NODES + 200;

        for (const el of markedElements) {
          try {
            el.removeAttribute('data-ag-ws-i18n');
          } catch { }
        }
        markedElements.clear();
        nextMarkedPruneThreshold = MAX_MARKED_ELEMENTS + 150;
      } finally {
        isApplyingTranslation = false;
      }
    }

    function onVisibilityChange() {
      if (disposed || !started) return;
      if (isDocumentHidden()) {
        const hadPendingWork = Boolean(
          scanScheduled
          || sliceRafHandle
          || activeWalker
          || (activeWalkStack && activeWalkStack.length > 0)
          || pendingScanRoots.size > 0
          || streamDebounceTimers.size > 0
          || thoughtQuietStates.size > 0
          || pendingJobsByText.size > 0
        );
        suspendScanningWhileHidden(hadPendingWork);
        return;
      }
      if (!isActivelyEnabled()) return;
      if (pendingJobsByText.size > 0 && !batchTimer) {
        batchTimer = setTimeout(() => {
          batchTimer = null;
          void flushMicroBatch();
        }, microBatchDelayMs);
      }
      if (pendingRescanOnVisible) {
        pendingRescanOnVisible = false;
        if (scanTimer) {
          clearTimeout(scanTimer);
          scanTimer = null;
        }
        scanScheduled = false;
        cancelSliceCallback();
        activeWalker = null;
        activeWalkStack = null;
        pendingScanRoots.clear();
        const rootEl = doc?.body || doc?.documentElement;
        if (rootEl) {
          enqueueRootForScan(rootEl);
          drainScanSlice();
        }
        return;
      }
      if (activeWalker || (activeWalkStack && activeWalkStack.length > 0) || pendingScanRoots.size > 0) {
        if (!sliceRafHandle) {
          drainScanSlice();
        }
      }
    }

    function onStorageChange(ev) {
      if (disposed) return;
      if (!ev || !ev.key || ev.key === 'agy_i18n_enabled') {
        invalidateAgyI18nEnabledCache(win);
      }
    }

    function attachStorageListener() {
      if (storageListenerAttached || !win || typeof win.addEventListener !== 'function') return;
      win.addEventListener('storage', onStorageChange);
      storageListenerAttached = true;
    }

    function detachStorageListener() {
      if (!storageListenerAttached || !win || typeof win.removeEventListener !== 'function') return;
      win.removeEventListener('storage', onStorageChange);
      storageListenerAttached = false;
    }

    function attachVisibilityListener() {
      if (!visibilityListenerAttached && doc && typeof doc.addEventListener === 'function') {
        doc.addEventListener('visibilitychange', onVisibilityChange);
        visibilityListenerAttached = true;
      }
      if (!windowVisibilityListenersAttached && win && typeof win.addEventListener === 'function') {
        win.addEventListener('focus', onVisibilityChange);
        win.addEventListener('blur', onVisibilityChange);
        win.addEventListener('resize', onVisibilityChange);
        windowVisibilityListenersAttached = true;
      }
    }

    function detachVisibilityListener() {
      if (visibilityListenerAttached && doc && typeof doc.removeEventListener === 'function') {
        doc.removeEventListener('visibilitychange', onVisibilityChange);
        visibilityListenerAttached = false;
      }
      if (windowVisibilityListenersAttached && win && typeof win.removeEventListener === 'function') {
        win.removeEventListener('focus', onVisibilityChange);
        win.removeEventListener('blur', onVisibilityChange);
        win.removeEventListener('resize', onVisibilityChange);
        windowVisibilityListenersAttached = false;
      }
    }

    function ensureObserver() {
      attachVisibilityListener();
      attachStorageListener();
      if (observer || !doc || typeof MutationObserver === 'undefined') return;
      const observeTarget = doc.body || doc.documentElement;
      if (!observeTarget) return;
      syncInitialRouteBaseline();
      observer = new MutationObserver((mutations) => {
        if (isApplyingTranslation || !isActivelyEnabled()) return;
        if (isDocumentHidden()) {
          syncRouteStateOnChange();
          suspendScanningWhileHidden(true);
          return;
        }
        const routeSync = syncRouteStateOnChange();
        let hasChildAdditions = false;
        let instantBatchVisited = 0;
        for (let i = 0; i < mutations.length; i++) {
          const mut = mutations[i];
          const mutTarget = mut && mut.target;
          if (!mutTarget || isPluginOwnedSubtree(mutTarget)) continue;
          if (mut.type === 'characterData') {
            handleCharacterDataMutation(mutTarget);
          } else if (mut.type === 'attributes') {
            if ((mut.attributeName === 'aria-expanded' || mut.attributeName === 'data-state') && mutTarget.nodeType === 1) {
              resetForbiddenCaches();
              const ariaVal = typeof mutTarget.getAttribute === 'function' ? mutTarget.getAttribute('aria-expanded') : null;
              const stateVal = typeof mutTarget.getAttribute === 'function' ? mutTarget.getAttribute('data-state') : null;
              const becameExpanded = (
                (mut.attributeName === 'aria-expanded' && ariaVal === 'true' && stateVal !== 'closed')
                || (mut.attributeName === 'data-state' && (stateVal === 'open' || stateVal === 'expanded') && ariaVal !== 'false')
              );
              if (becameExpanded) {
                let scanRoot = mutTarget.parentElement || mutTarget;
                if (
                  scanRoot
                  && scanRoot !== mutTarget
                  && getElementChildCountSafe(scanRoot) === 1
                  && scanRoot.parentElement
                  && canParentHostTriggerPairFast(scanRoot.parentElement)
                ) {
                  scanRoot = scanRoot.parentElement;
                }
                scheduleScan(scanRoot);
              }
            }
          } else if (mut.type === 'childList' && mut.addedNodes && mut.addedNodes.length > 0) {
            const mutTargetEl = mutTarget.nodeType === 1 ? mutTarget : null;
            if (mutTargetEl && isElementForbiddenCached(mutTargetEl)) {
              const targetFlags = ancestryFlagsByElement.get(mutTargetEl) || 0;
              if ((targetFlags & ANCESTRY_FLAG_HARD_FORBIDDEN) !== 0) continue;
            }
            const parentCanHostTrigger = canParentHostTriggerPairFast(mutTargetEl);
            for (let j = 0; j < mut.addedNodes.length; j++) {
              const added = mut.addedNodes[j];
              if (!added) continue;
              let addedCheckEl = null;
              let addedTag = '';
              if (added.nodeType === 1) {
                addedTag = added.tagName ? String(added.tagName).toUpperCase() : '';
                if (FORBIDDEN_TAGS.has(addedTag)) continue;
                if (parentCanHostTrigger && isThinkingCollapsibleTriggerElement(added)) {
                  resetForbiddenCaches();
                } else if (forbiddenCachesPopulated) {
                  invalidateElementForbiddenCache(added);
                }
                if (isElementForbiddenCached(added)) continue;
                addedCheckEl = added;
              } else if (added.nodeType === 3) {
                const textParent = added.parentElement || mutTargetEl;
                if (!textParent || isElementForbiddenCached(textParent)) continue;
                addedCheckEl = textParent;
              } else if (isPluginOwnedSubtree(added)) {
                continue;
              }
              if (addedCheckEl) {
                const checkFlags = ancestryFlagsByElement.get(addedCheckEl) || 0;
                if (isInsideThoughtBodyFromFlags(checkFlags) && !isInsideInteractiveHeaderElement(addedCheckEl)) {
                  const isLeafOrInlineAddition = (
                    added.nodeType === 3
                    || addedTag === 'P'
                    || addedTag === 'LI'
                    || THOUGHT_INLINE_TAGS.has(addedTag)
                  );
                  if (isLeafOrInlineAddition) {
                    const thoughtBlock = (addedTag === 'P' || addedTag === 'LI')
                      ? added
                      : findThoughtParagraphBlock(added.nodeType === 3 ? added : addedCheckEl);
                    if (thoughtBlock) {
                      const thoughtCtx = resolveThoughtStreamContextFast(thoughtBlock);
                      if (thoughtCtx.active) {
                        scheduleActiveThoughtBlockQuietFlush(thoughtBlock, thoughtCtx);
                        continue;
                      }
                    } else if (added.nodeType === 3) {
                      const fallbackCtx = resolveThoughtStreamContextFast(addedCheckEl);
                      if (fallbackCtx.active) {
                        scheduleActiveThoughtBlockQuietFlush(addedCheckEl, fallbackCtx, { isFallbackContainer: true });
                        continue;
                      }
                    }
                  }
                }
              }
              if (added.nodeType === 3) {
                if (!isTypingBurstActive() && isInstantLocalText(added.nodeValue)) {
                  processTextNode(added);
                  continue;
                }
              } else if (added.nodeType === 1 && !isTypingBurstActive() && instantBatchVisited < INSTANT_LOCAL_SUBTREE_TEXT_CAP) {
                instantBatchVisited += processInstantLocalSubtree(added, INSTANT_LOCAL_SUBTREE_TEXT_CAP - instantBatchVisited);
              }
              if (enqueueRootForScanDirect(added)) {
                hasChildAdditions = true;
              }
            }
          }
        }
        if (thoughtQuietStates.size > 0) {
          checkAndFlushCompletedThoughtStreams();
        }
        if (routeSync.changed) {
          scheduleScan();
        } else if (hasChildAdditions) {
          armScanTimer();
        }
      });
      observer.observe(observeTarget, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['data-active', 'class', 'aria-expanded', 'data-state']
      });
    }

    function disconnectObserver() {
      detachVisibilityListener();
      detachStorageListener();
      if (!observer) return;
      try { observer.disconnect(); } catch { }
      observer = null;
    }

    function start() {
      if (disposed) return;
      invalidateAgyI18nEnabledCache(win);
      if (started) {
        if (isActivelyEnabled()) ensureObserver();
        return;
      }
      started = true;
      syncInitialRouteBaseline();
      if (isActivelyEnabled()) {
        ensureObserver();
        const rootEl = doc?.body || doc?.documentElement;
        if (rootEl) {
          if (isDocumentHidden()) {
            pendingRescanOnVisible = true;
          } else {
            enqueueRootForScan(rootEl);
            drainScanSlice();
          }
        }
      }
    }

    function setEnabled(nextEnabled) {
      const next = Boolean(nextEnabled);
      invalidateAgyI18nEnabledCache(win);
      if (next === enabled) {
        if (next && started && isActivelyEnabled()) {
          ensureObserver();
          const rootEl = doc?.body || doc?.documentElement;
          if (rootEl) {
            if (isDocumentHidden()) {
              pendingRescanOnVisible = true;
            } else {
              enqueueRootForScan(rootEl);
              drainScanSlice();
            }
          }
        }
        return enabled;
      }
      enabled = next;
      if (!enabled) {
        disconnectObserver();
        restoreAllOriginalText();
      } else if (started && isActivelyEnabled()) {
        sessionEpoch++;
        translationEpoch++;
        resetForbiddenCaches();
        ensureObserver();
        const rootEl = doc?.body || doc?.documentElement;
        if (rootEl) {
          if (isDocumentHidden()) {
            pendingRescanOnVisible = true;
          } else {
            enqueueRootForScan(rootEl);
            drainScanSlice();
          }
        }
      }
      return enabled;
    }

    function notifyLanguageChange(nextLang) {
      if (disposed) return currentTargetLang;
      invalidateAgyI18nEnabledCache(win);
      const optLang = readOptionTargetLang();
      lastOptionTargetLang = optLang;
      if (nextLang !== undefined && nextLang !== null && String(nextLang).trim() !== '') {
        explicitTargetLang = resolveWorkStepsTargetLang(nextLang);
        currentTargetLang = explicitTargetLang;
      } else {
        explicitTargetLang = null;
        currentTargetLang = optLang;
      }
      restoreAllOriginalText();
      if (started && isActivelyEnabled()) {
        ensureObserver();
        const rootEl = doc?.body || doc?.documentElement;
        if (rootEl) {
          if (isDocumentHidden()) {
            pendingRescanOnVisible = true;
          } else {
            enqueueRootForScan(rootEl);
            drainScanSlice();
          }
        }
      } else if (!isActivelyEnabled()) {
        disconnectObserver();
      }
      return currentTargetLang;
    }

    function scanNow(rootNode) {
      if (!isActivelyEnabled() || !doc) return;
      const target = rootNode || doc.body || doc.documentElement;
      if (!target) return;
      if (isDocumentHidden()) {
        suspendScanningWhileHidden(true);
        return;
      }
      enqueueRootForScan(target);
      if (scanTimer) {
        clearTimeout(scanTimer);
        scanTimer = null;
      }
      scanScheduled = false;
      scanTimerIsTypingYield = false;
      cancelSliceCallback();
      drainScanSlice();
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      enabled = false;
      started = false;
      clearUnresolvedRetryTimer(true);
      retryCountByTextKey.clear();
      disconnectObserver();
      restoreAllOriginalText();
    }

    function getStats() {
      return {
        enabled,
        active: isActivelyEnabled(),
        observerActive: Boolean(observer),
        visibilityListenerAttached,
        windowVisibilityListenersAttached,
        pausedByVisibility: isDocumentHidden(),
        pendingRescanOnVisible,
        unresolvedRetryScheduled: Boolean(retryRescanTimer),
        trackedNodeCount: trackedNodes.size,
        markedElementCount: markedElements.size,
        pendingScanRootCount: pendingScanRoots.size,
        thoughtQuietTimerCount: thoughtQuietStates.size,
        hasActiveSliceWork: Boolean(activeWalker || (activeWalkStack && activeWalkStack.length > 0) || pendingScanRoots.size > 0),
        cacheSize: translationCache.size,
        pendingCount: pendingJobsByText.size,
        inFlightCount: inFlightTexts.size,
        sessionEpoch,
        translationEpoch,
        targetLang: getEffectiveTargetLang(),
        fastSkipHits,
        regexEvalCount,
        forbiddenEvalCount
      };
    }

    return {
      start,
      mount: start,
      setEnabled,
      notifyLanguageChange,
      scanNow,
      notifyRouteChange,
      dispose,
      restoreAllOriginalText,
      getStats
    };
  }

  function normalizeExactNonEnglishWorkStepsLang(rawLang) {
    if (typeof rawLang !== 'string') return null;
    const trimmed = rawLang.trim();
    if (!trimmed) return null;
    if (SUPPORTED_WORK_STEPS_LANG_SET.has(trimmed)) return trimmed;
    const lower = trimmed.toLowerCase().replace(/_/g, '-');
    if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'zh-hant' || lower.startsWith('zh-hant-') || lower === 'tw') return 'zh-TW';
    if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-sg' || lower === 'zh-hans' || lower.startsWith('zh-hans-') || lower.startsWith('zh-')) return 'zh-CN';
    if (lower === 'ja' || lower.startsWith('ja-')) return 'ja';
    if (lower === 'ko' || lower.startsWith('ko-')) return 'ko';
    if (lower === 'es-419' || /^es-(?:419|ar|bo|br|bz|cl|co|cr|cu|do|ec|gt|hn|jp|mx|ni|pa|pe|pr|py|sv|us|uy|ve)(?:-|$)/.test(lower)) return 'es-419';
    if (lower === 'es' || lower.startsWith('es-')) return 'es';
    if (lower === 'fr' || lower.startsWith('fr-')) return 'fr';
    if (lower === 'de' || lower.startsWith('de-')) return 'de';
    if (lower === 'pt' || lower === 'pt-br' || lower.startsWith('pt-')) return 'pt-BR';
    if (lower === 'it' || lower.startsWith('it-')) return 'it';
    if (lower === 'ru' || lower.startsWith('ru-')) return 'ru';
    if (lower === 'uk' || lower.startsWith('uk-')) return 'uk';
    if (lower === 'ar' || lower.startsWith('ar-')) return 'ar';
    if (lower === 'hi' || lower.startsWith('hi-')) return 'hi';
    if (lower === 'id' || lower === 'in' || lower.startsWith('id-') || lower.startsWith('in-')) return 'id';
    if (lower === 'vi' || lower.startsWith('vi-')) return 'vi';
    if (lower === 'th' || lower.startsWith('th-')) return 'th';
    if (lower === 'tr' || lower.startsWith('tr-')) return 'tr';
    if (lower === 'nl' || lower.startsWith('nl-')) return 'nl';
    if (lower === 'pl' || lower.startsWith('pl-')) return 'pl';
    if (lower === 'nb' || lower === 'nb-no' || lower.startsWith('nb-') || lower === 'no' || lower.startsWith('no-')) return 'nb-NO';
    if (lower === 'bn' || lower.startsWith('bn-')) return 'bn';
    if (lower === 'cs' || lower.startsWith('cs-') || lower === 'cz' || lower.startsWith('cz-')) return 'cs';
    if (lower === 'fi' || lower.startsWith('fi-')) return 'fi';
    if (lower === 'fil' || lower.startsWith('fil-') || lower === 'tl' || lower.startsWith('tl-')) return 'fil';
    if (lower === 'kk' || lower.startsWith('kk-')) return 'kk';
    if (lower === 'ms' || lower.startsWith('ms-')) return 'ms';
    if (lower === 'ro' || lower.startsWith('ro-')) return 'ro';
    if (lower === 'si' || lower.startsWith('si-')) return 'si';
    if (lower === 'sv' || lower.startsWith('sv-')) return 'sv';
    if (lower === 'uz' || lower.startsWith('uz-')) return 'uz';
    return null;
  }

  function resolveWorkStepsTargetLang(rawLang) {
    return normalizeExactNonEnglishWorkStepsLang(rawLang) || 'zh-CN';
  }

  const exported = {
    MAX_THOUGHT_STREAM_WAIT_MS,
    DEFAULT_UNRESOLVED_RETRY_DELAYS_MS,
    SUPPORTED_WORK_STEPS_LANGS,
    COMPLETED_THOUGHT_HEADER_RE,
    ACTIVE_THOUGHT_HEADER_RE,
    ACTION_PREFIX_MAP,
    FIXED_SUMMARY_CLAUSE_MAP,
    SUBAGENT_TYPE_MAP,
    WORK_STEPS_ZH_DICT,
    formatDurationZh,
    translateFixedSummaryPhrases,
    isChineseClientOrPanelActive,
    invalidateAgyI18nEnabledCache,
    resolveWorkStepsTargetLang,
    normalizeRoutePathname,
    extractRouteSessionIds,
    createWorkStepsTranslatorController
  };

  if (root) {
    root.AGWorkStepsTranslator = exported;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
