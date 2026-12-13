<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../../assets/icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="../../assets/icon-light.png" />
    <img src="../../assets/icon-dark.png" alt="Antigravity Context Viewer" width="64" valign="middle" />
  </picture>
  &nbsp;Antigravity Context Viewer
</h1>

<p align="center">
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/stargazers"><img src="https://img.shields.io/github/stars/elviscjn-cjn/antigravity-context-viewer?style=flat&amp;label=%E2%98%85&amp;color=08C" alt="GitHub Stars" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/v/release/elviscjn-cjn/antigravity-context-viewer?style=flat&amp;color=2EA043" alt="Latest Release" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/downloads/elviscjn-cjn/antigravity-context-viewer/total?style=flat&amp;color=08C" alt="Total Downloads" /></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-4493F8?style=flat-square" alt="Supported Platforms: Windows, macOS, Linux" />
</p>

<p align="center">
  <sub>
    <a href="../../README.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="../../README.en.md">English</a> · <a href="../../README.ja.md">日本語</a> · <a href="../../README.ko.md">한국어</a> · <a href="../../README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.it.md">Italiano</a><br />
    <b>Русский</b> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Полный контроль над контекстом и токенами в Antigravity.</h2>

<p align="center">
  Расширяет десктоп-клиент Antigravity мониторингом контекста, дашбордом квот моделей, сравнением скорости генерации, историей расхода и нативными настройками.<br />
  Работает из коробки без внешних зависимостей — с постоянной установкой или запуском без изменения файлов на диске.
</p>

<h3 align="center">
  <a href="#-быстрый-старт-quick-start"><ins>Быстрый старт</ins></a>
  &nbsp;·&nbsp;
  <a href="#-установка-в-один-шаг-для-ии-агентов-for-ai-agents"><ins>Установка для ИИ-агентов</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Скачать Release →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ru/hero.webp" alt="Подробный обзор контекста и использования Antigravity Context Viewer" width="960" />
</p>

## Основные возможности (Features)

<table>
<tr>
<td width="46%" valign="middle">

### Панель сессии и настройка контекста моделей

Соберите ключевые метрики — структуру токенов, задержки, тренды и трассировку — в готовом или собственном макете. Настраивайте бюджет контекста отдельно для каждой модели с чётким разделением локальных настроек и фактического лимита сервера, а также отслеживайте сжатие контекста на отдельной вкладке.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ru/feature-context.webp" alt="Панель сессии, настройка контекста моделей и прогресс сжатия" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Личная статистика, квоты и сравнение скорости

Следите за расходом в десктоп-клиенте и CLI за всё время, сегодня, месяц и год с 5-уровневой тепловой картой активности и гибкой палитрой для каждого уровня. Верхняя панель и дашборд в реальном времени показывают остаток 5-часового и недельного пула квот с таймером сброса, а также сравнивают скорость генерации (tok/s) и время до первого токена (TTFT) по локальной истории.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ru/feature-usage-quota.webp" alt="Личная статистика расхода, дашборд квот моделей и сравнение скорости" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Аналитика по моделям, оценка стоимости и выгода кэша

Детальная разбивка новых входных токенов, чтений из кэша и доли попаданий (hit rate) по каждой модели. Пересчёт фактического расхода в ориентировочную стоимость API для сравнения с ценой подписки (только для справки, не является списанием). Построчный разбор живых запросов и экономии от повторного использования кэша.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ru/feature-analytics-cost.webp?v=2" alt="Аналитика по моделям, ориентировочная стоимость API, живые запросы и кэш" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Визуализация месячных трендов

Три встроенных графика активности: импульсный график по дням, недельный риджлайн-график (ridgeline) и круговая диаграмма месяца. Сравнивайте дневные колебания, недельное распределение нагрузки и пики расхода на одном экране.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ru/feature-monthly-charts.webp?v=2" alt="Импульсный график месяца, недельный риджлайн-график и круговая диаграмма активности" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Атмосферная подсветка, радиальное меню и быстрый диалог

Настраиваемая четырёхцветная атмосферная подсветка поля ввода и быстрое радиальное меню, раскрывающееся из кольца на верхней панели. Ответвляйте любой ответ в новый чат одним кликом с сохранением контекста и нажимайте `Tab`, чтобы принять подсказку следующей фразы.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ru/feature-interactions.webp?v=2" alt="Атмосферная подсветка поля ввода, радиальное меню, ветвление чата и подсказки по Tab" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Нативный центр настроек и мультиаккаунт

9 разделов настроек встроены прямо в нативное меню Antigravity: оформление и язык, 5-слотовая верхняя панель и капсулы, нижняя панель и статистика ответов, квоты нескольких аккаунтов, правила сжатия и ответов, локальный прокси без TUN, а также восстановление после обновлений и диагностика.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ru/feature-settings.webp?v=2" alt="Нативное меню настроек, оформление, верхняя панель, мультиаккаунт, правила сжатия и прокси" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>Показать полный обзор экранов интерфейса</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ru/overview-grid.webp?v=2" alt="Полный обзор интерфейса Antigravity Context Viewer" width="100%" />
</p>
</details>

---

## Ограничения, совместимость и языки интерфейса

- **Контекст и прокси**: фактический эффект настроек контекста зависит от лимитов модели, клиента и сервера и не означает бесконечного окна для всех моделей. Список моделей задаёт только бюджет контекста и не переключает активную модель чата. Режим без TUN требует рабочего локального прокси и не является бесплатным сетевым сервисом.
- **21 языков панели плагина**: интерфейс панели поддерживает **21 встроенных языков** (简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Italiano, Русский, Українська, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, Türkçe, Nederlands, Polski, Norsk bokmål) с мгновенным переключением и сохранением выбора для всех вкладок, графиков, расчётов стоимости и настроек (`src/renderer/i18n.js`).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Локализация клиента и лицензия**: интерфейс десктоп-клиента переключается между **упрощённым китайским (简体中文)** и **оригинальным английским**. Китайская локализация основана на [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (локальный пакет Release `v2.34.0`) — спасибо aabbWei и участникам antigravity-cn-community. Полный текст лицензии MIT и уведомления об авторских правах см. в [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md). Поскольку внешний репозиторий словаря традиционного китайского `qqxpee/antigravity2-cn` не указывает открытую лицензию, словарь клиента для традиционного китайского не включён; опция 繁體中文 применяется только к панели плагина.

<details>
<summary><b>Защита подписи macOS и ограничения runtime-локализации без записи на диск</b></summary>

Основная проверка на реальных устройствах сейчас выполняется на настольном клиенте Windows. Границы совместимости и проверки целостности на macOS:

- **Точка привязки загрузки окна 2.34.0 (`loadHubWindowUrl`)**: адаптирована и проверена кроссплатформенными автотестами установки, обновления и восстановления.
- **macOS `ElectronAsarIntegrity` и подпись пакета приложения**: `node cli.js check` заранее проверяет подпись и целостность ASAR. Для `.app` с включённым `ElectronAsarIntegrity` или подписью издателя команды `install` и `recover` по умолчанию блокируют запись на диск и рекомендуют режим без модификации диска **`node cli.js watch`**. Изменение `app.asar` нарушает проверку подписи и может привести к отказу запуска клиента или `language_server` в фоновых задачах.
- **Ограничения runtime-локализации через CDP без изменения диска**: локализация, внедряемая через `watch` / `live --chinese` / `chinese:enable --live` или переключатель в панели настроек Context Viewer, полностью работает в слое рендеринга локального loopback CDP и не затрагивает `app.asar` и `language_server`. По умолчанию инъекция выполняется только в главное окно рендера и встроенные подфреймы `plugin://` из белого списка Antigravity (без влияния на сторонние UI-плагины Marketplace и пользовательские MCP App); **нативное верхнее меню Electron (File/Edit/View), меню системного трея и нативные системные диалоги ОС** не могут быть переведены через CDP; после отключения runtime-локализации обновите (`Cmd/Ctrl+R`) или перезапустите окно для возврата исходного английского DOM; для полного отключения и удаления выполните `node cli.js chinese:disable --live && node cli.js stop-watch && node cli.js autostart:disable` — официальная подпись остаётся нетронутой.
- **Отсутствие тестов на реальном оборудовании macOS**: во время сборки этой версии не было физического Mac, поэтому реальный холодный запуск на macOS, поведение системных подписей Keychain/TCC и живая работа `watch` требуют подтверждения от сообщества. Выделенная поддержка IDE находится в планах.

</details>

---

## 🤖 Установка в один шаг для ИИ-агентов (For AI Agents)

Если вы передаёте этот репозиторий ИИ-ассистенту для установки, просто скажите ему: **«Прочитай `AGENTS.md` или `README.md` в репозитории и установи этот просмотрщик контекста и панель токенов»**.

ИИ-агенту достаточно выполнить следующие команды в корне репозитория для постоянной установки. **При обновлении главного процесса, preload или новых модулей требуется полный перезапуск клиента**:

```bash
# 1. Постоянная запись ASAR и всех модулей плагина
node cli.js install

# 2. Полностью закройте все окна Antigravity (включая «Выход» в системном трее) и откройте клиент заново

# 3. Проверьте установку и состояние модулей после перезапуска
node cli.js status
```

> [!IMPORTANT] **Правила выполнения и проверки для ИИ-агентов (см. [`AGENTS.md`](../../AGENTS.md))**:
> - **Без внешних зависимостей**: встроен нативный движок распаковки/упаковки ASAR на Node.js ([`asar-engine.js`](../../asar-engine.js)), выполнять `npm install` не требуется.
> - **Границы проверки `node cli.js live`**: горячее внедрение CDP без изменения диска (и горячее подключение установщика) **загружает только фронтенд-слой рендеринга для проверки вёрстки UI и статических текстов**; оно не обновляет хуки главного процесса (`meter-main.js`), мост `preload` или новые фоновые модули (`meter-enhance.js`) в уже запущенном процессе — не используйте `live` как полноценную проверку обновления.
> - **Не завершайте принудительно хост-процесс изнутри диалога**: при запуске внутри сессии Antigravity никогда не закрывайте и не убивайте `Antigravity.exe`; после постоянной установки пользователь должен сам полностью выйти и перезапустить клиент перед проверкой `status`.
> - **Границы локализации и контекста**: установщик проверяет SHA-256 неизменённых файлов, чтобы обнаружить непредвиденные правки других патчей. Отображаемое изменение бюджета и загрузка патча не означают, что сервер действительно примет сверхдлинный запрос.

---

## 🚀 Быстрый старт (Quick Start)

### Способ 1: Скрипты в один клик (для ручной установки)

- **Windows**:
  - Установка / Обновление: дважды кликните [`install.bat`](../../install.bat)
  - Удаление / Восстановление: дважды кликните [`uninstall.bat`](../../uninstall.bat)
- **macOS / Linux**:
  - Установка / Обновление: `./install.sh`
  - Удаление / Восстановление: `./uninstall.sh`

### Способ 2: CLI-менеджер

```bash
# 1. Проверка окружения (автоопределение Node, пути установки Antigravity, порта CDP и Python)
node cli.js check

# 2. Установка в один шаг (постоянная инъекция ASAR + мгновенное CDP-применение в текущем окне)
node cli.js install

# 3. Горячее подключение CDP без изменения диска только к текущему окну (если клиент не запущен, автоматически запустит его с портом отладки; для v2.33.0+ без порта используйте --relaunch из внешнего терминала)
node cli.js live
node cli.js live --relaunch

# 3b. Фоновый режим наблюдения без изменения диска (рекомендуется для macOS, сохраняет официальную подпись; автоматически переподключается при обновлении окна и завершается при закрытии)
#     Если включено chinese:enable --live (или передан флаг --chinese), автоматически внедряет упрощённый китайский интерфейс клиента через локальный CDP (включая встроенные подфреймы plugin://)
node cli.js watch
node cli.js watch --chinese
node cli.js stop-watch

# 3d. Включение/выключение упрощённого китайского интерфейса клиента без изменения диска (под защитой подписи macOS автоматически используется runtime-режим CDP без правки app.asar)
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. Проверка и загрузка обновлений без изменения диска — watch автоматически подхватит проверенную новую версию
node cli.js update --check-only
node cli.js update

# 4. Проверка состояния установки и текущего расхода контекста сессии
node cli.js status

# 5. Восстановление исходного app.asar без потерь
node cli.js restore

# 6. Установка по пользовательскому пути к клиенту
node cli.js install --path "<path-to-app.asar>"

# 7. Просмотр / применение / сброс системных улучшений (уровень промптов, китайские заголовки, язык клиента и отображение бренда)
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

Если `cli.js` в старой папке плагина не поддерживает команду `update`, скачайте архив с этой командой из [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), распакуйте в новую папку и запустите `node cli.js watch` оттуда. Обновления плагина не зависят от обновлений клиента Antigravity. Если подпись macOS уже повреждена, сначала переустановите официальный клиент и убедитесь, что фоновые задачи работают, а затем используйте `watch`.

---

## 🧪 Автоматические тесты (Testing)

```bash
npm test
```

Тесты охватывают дедупликацию токенов, превышение лимитов сервера, переключение сессий, ошибки хранилища, настройки прокси, параметры подписки и состояние слоя рендеринга. Тесты сканирования вложений можно запустить отдельно через `python -m unittest attachment_scan_test.py`. Автотесты не заменяют проверку установки и интерфейса в самом клиенте.

---

## 📁 Структура репозитория (Repository Structure)

```text
antigravity-context-viewer/
├── assets/                                 # Иконки бренда и промо-анимации
│   ├── icon-dark.png / icon-light.png      # Адаптивные иконки для тёмной и светлой тем
│   └── promo/                              # Главный баннер README и 6 демонстраций Animated WebP
├── asar-engine.js                          # Нативный движок упаковки/распаковки ASAR на Node.js без зависимостей
├── cli.js                                  # Единый CLI (install / live / watch / status / check / restore / enhance*)
├── install.js                              # Диспетчер инъекции ASAR и горячего runtime-подключения
├── restore.js                              # Диспетчер проверки резервной копии и восстановления без потерь
├── meter-main.js                           # Хук окна главного процесса Electron и IPC-канал только для чтения
├── meter-core.js                           # Оценка контекста, подсчёт токенов и движок токенизации
├── meter-context-unlock.js                 # Движок настройки режимов длины контекста Desktop/CLI и безопасного отката
├── meter-enhance.js                        # Движок уровней системного промпта 0~4, защиты от галлюцинаций и равнодлинного перевода заголовков
├── i18n/                                   # Словарь и runtime упрощённого китайского для клиента (zh-CN.json / i18n-runtime.js)
├── unlock/                                 # Кроссплатформенные инструменты разблокировки PR #3 и документация (language-server & agy-cli)
├── meter-renderer.js                       # Собранный бандл слоя рендеринга
├── src/renderer/                           # Исходный код слоя рендеринга
├── scripts/                                # Скрипты сборки, упаковки релизов и бенчмарков
├── meter-collector.js                      # Сборщик локальных архивов сессий и извлечения вложений
├── attachment_scan.py                      # Ядро анализа вложений всех форматов только для чтения (Office / PDF / Code)
├── AGENTS.md                               # Руководство по установке и проверке для ИИ-агентов
├── install.bat / install.sh                # Скрипты установки в один клик
└── uninstall.bat / .sh                     # Скрипты удаления и восстановления в один клик
```

---

## 🛡️ Безопасность и нативный помощник окна (Security & Transparency)

- **Назначение**: опциональный компонент релиза для Windows `scripts/cli-window-helper.exe` (единственный исходник [scripts/cli-window-helper.cs](../../scripts/cli-window-helper.cs)) используется только при запуске `agy` CLI из всплывающего окна плагина, чтобы найти новое окно консоли, отцентрировать его по текущей рабочей области и передать ему фокус. Он не содержит сетевой логики, механизмов закрепления в системе или фоновых процессов.
- **Прослеживаемость сборки (без предкомпилированных бинарников в Git)**: предкомпилированный файл `scripts/cli-window-helper.exe` удалён из Git. Бинарник в релизных пакетах собирается непосредственно из `scripts/cli-window-helper.cs` с проверкой SHA-256 только двумя способами:
  1. GitHub Actions (`.github/workflows/release.yml`) компилирует исходник на раннере `windows-latest` с помощью `.NET Framework 4.0`, генерирует файл контрольной суммы `.sha256` и после перекрёстной проверки упаковывает его в Windows ZIP;
  2. При локальном запуске `node scripts/package-release.js` или `node cli.js install` из дерева исходников вызывается локальный `csc.exe`, компилирующий файл во временную папку системы (без записи в рабочую директорию и без использования остаточных `.exe`).
- **Инструментарий и ручная пересборка**: собирается встроенным в Windows `.NET Framework 4.0` — вы можете в любой момент проверить исходник и пересобрать его вручную:
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **О срабатываниях антивирусов**: поскольку это неподписанный нативный вспомогательный файл размером около 15 КБ, вызывающий `keybd_event`, `AttachThreadInput`, `AllowSetForegroundWindow`, `CreateToolhelp32Snapshot` и `Process.Start("cmd.exe")`, некоторые антивирусы могут выдавать эвристические предупреждения (сборка в CI гарантирует прозрачность происхождения, но **не означает, что все антивирусы перестанут реагировать**).
- **Безопасный откат без отключения антивируса**: если вы не хотите хранить `.exe` или его блокирует защита, не нужно отключать антивирус или покупать сертификат подписи — просто удалите `cli-window-helper.exe` (из `scripts/cli-window-helper.exe` в папке установки или `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`). Когда `meter-cli-launcher.js` обнаружит отсутствие или сбой помощника, он автоматически переключится на прямой запуск стандартной консоли Windows `cmd.exe /d /k`: запуск CLI и диалог продолжат работать штатно (без автоцентрирования и принудительного вывода окна на передний план).

---

## 🤝 Сообщество, благодарности и поддержка (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**: проект поддерживает и ценит сообщество LINUX DO — добро пожаловать к обсуждению и обмену опытом.
- **Исходная концепция разблокировки контекста**: спасибо **Linux.do @23375** за анализ ограничений длины контекста и идею патча (<https://linux.do/t/topic/3117832>).
- **PR #3 (мультирежимная разблокировка контекста и утилиты agy CLI)**: спасибо **[@anyu0804](https://github.com/anyu0804)** за режимы `ORIG / CONST / DYN`, анализ экспериментального гейта переопределения, выравнивание `cli_serializer_max_ctx` и кроссплатформенные утилиты и документацию `unlock/`.
- **PR #4 (центр системных улучшений и антигаллюцинационные промпты)**: спасибо **[@Jia131313](https://github.com/Jia131313)** за уровни сжатия системных промптов `0~4`, защиту от галлюцинаций, китайские заголовки сессий, отображение бренда и систему рекомендуемых пресетов.
- **PR #7 / #12 (кольцо остатка квот моделей, двойные окна и защита тем/Opt-in)**: спасибо **[@Azreal2021](https://github.com/Azreal2021)** и **[@Andrew-liu](https://github.com/Andrew-liu)**.
- **PR #9 (тарифы моделей 2.31+, сопоставление общего пула и синхронизация трёх источников учёта)**: спасибо **[@MoiraToki](https://github.com/MoiraToki)**.
- **PR #11 (безопасное чтение конфигурации локализации в sandbox preload)**: спасибо **[@yinshengphy](https://github.com/yinshengphy)**.
- **PR #13 (динамическое позиционирование всплывающего окна и устранение дрожания при раскрытии)**: спасибо **[@nocoo](https://github.com/nocoo)**.
- **PR #14 (оценка совместимости с macOS)**: спасибо **[@nokiy](https://github.com/nokiy)**.
- **Issue #17 (анализ детектов VirusTotal для `cli-window-helper`, прозрачность документации и сборка из исходников в Windows CI)**: спасибо **[@riandycandra](https://github.com/riandycandra)**.
- **PR #21 (уточнение перевода панели на традиционный китайский)**: спасибо **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**.
- **Issue #22 (резервная проверка обновлений через официальный Atom/Web при лимитах GitHub API)**: спасибо **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**.
- **Участники, чей код вошёл в v0.9.0**: спасибо **[@Tswatery](https://github.com/Tswatery)** ([PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)), **[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)** ([PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)) и **[@yuanyang749](https://github.com/yuanyang749)** ([PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)).
- **Участники принятых решений и совместимости в v0.9.0**: спасибо **[@JYPYYy](https://github.com/JYPYYy)** ([PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)), **[@Nymph-Beta](https://github.com/Nymph-Beta)** ([Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)), **[@Staaaying](https://github.com/Staaaying)** ([PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)), **[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)** ([PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)), **[@Fengsuid](https://github.com/Fengsuid)** ([PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)), **[@1-pluto1](https://github.com/1-pluto1)** ([PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)), **[@lllhhhh](https://github.com/lllhhhh)** ([PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)), **[@unie774](https://github.com/unie774)** ([PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)), **[@XiangZheng2283](https://github.com/XiangZheng2283)** ([Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)), **[@BetterThanAny](https://github.com/BetterThanAny)** ([Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)), **[@jinyue806](https://github.com/jinyue806)** ([Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)), **[@Jeffgithub0029](https://github.com/Jeffgithub0029)** ([Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)), **[@x1051445024](https://github.com/x1051445024)** ([PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)), **[@Hirasawa8](https://github.com/Hirasawa8)** ([PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)), **[@shixin08052](https://github.com/shixin08052)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Xuhang0607](https://github.com/Xuhang0607)** ([PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)), **[@Jemiking](https://github.com/Jemiking)** ([PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)) и **[@awu5425](https://github.com/awu5425)** ([PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)), а также **[@MoiraToki](https://github.com/MoiraToki)** ([PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)).
- **Дополнительная благодарность ранним участникам PR**: спасибо **[@Lopution](https://github.com/Lopution)** ([PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)), **[@huron09280](https://github.com/huron09280)** ([PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)), **[@kyrie21z](https://github.com/kyrie21z)** ([PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)), **[@startips](https://github.com/startips)** ([PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)), **[@LC9999216](https://github.com/LC9999216)** ([PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)), **[@zaneS085](https://github.com/zaneS085)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Minggle](https://github.com/Minggle)** ([PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)), **[@Evander-8](https://github.com/Evander-8)** ([PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)), **[@lilicocon](https://github.com/lilicocon)** ([PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)), **[@Radiummm](https://github.com/Radiummm)** ([PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)), **[@ltppp](https://github.com/ltppp)** ([PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)), **[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)** ([PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)), **[@specific-person](https://github.com/specific-person)** ([PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)), **[@Viel0320](https://github.com/Viel0320)** ([PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)) и **[@Uki1206](https://github.com/Uki1206)** ([PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)).
- **Участники PR цикла v0.9.4**: спасибо **[@YL1N](https://github.com/YL1N)** ([PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)), **[@c30w](https://github.com/c30w)** ([PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)), **[@molo-wzq](https://github.com/molo-wzq)** ([PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)), **[@xavix-bit](https://github.com/xavix-bit)** ([PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)), **[@shingoxy](https://github.com/shingoxy)** ([PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)), **[@nanyeglm](https://github.com/nanyeglm)** ([PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)), **[@NearCai](https://github.com/NearCai)** ([PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)), **[@Suzukitakeko](https://github.com/Suzukitakeko)** ([PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)), **[@fanglaosi](https://github.com/fanglaosi)** ([PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)), **[@deity6](https://github.com/deity6)** ([PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)), **[@lzk1999](https://github.com/lzk1999)** ([PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)) и **[@Boyi-Yu](https://github.com/Boyi-Yu)** ([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Источник локализации интерфейса клиента**: китайская локализация Antigravity основана на [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (Release `v2.34.0`), спасибо aabbWei и участникам antigravity-cn-community. Лицензия и уведомления об авторских правах приведены в [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

### 👥 Стена аватаров участников (Contributor Avatars)

Отсортировано по порядку первого PR. Нажмите на аватар, чтобы открыть профиль GitHub.

<p align="center">
  <a href="https://github.com/anyu0804" title="anyu0804"><img src="https://github.com/anyu0804.png?size=80" width="40" height="40" alt="anyu0804"></a>
  <a href="https://github.com/Jia131313" title="Jia131313"><img src="https://github.com/Jia131313.png?size=80" width="40" height="40" alt="Jia131313"></a>
  <a href="https://github.com/x1051445024" title="x1051445024"><img src="https://github.com/x1051445024.png?size=80" width="40" height="40" alt="x1051445024"></a>
  <a href="https://github.com/Azreal2021" title="Azreal2021"><img src="https://github.com/Azreal2021.png?size=80" width="40" height="40" alt="Azreal2021"></a>
  <a href="https://github.com/MoiraToki" title="MoiraToki"><img src="https://github.com/MoiraToki.png?size=80" width="40" height="40" alt="MoiraToki"></a>
  <a href="https://github.com/yinshengphy" title="yinshengphy"><img src="https://github.com/yinshengphy.png?size=80" width="40" height="40" alt="yinshengphy"></a>
  <a href="https://github.com/Andrew-liu" title="Andrew-liu"><img src="https://github.com/Andrew-liu.png?size=80" width="40" height="40" alt="Andrew-liu"></a>
  <a href="https://github.com/nocoo" title="nocoo"><img src="https://github.com/nocoo.png?size=80" width="40" height="40" alt="nocoo"></a>
  <a href="https://github.com/nokiy" title="nokiy"><img src="https://github.com/nokiy.png?size=80" width="40" height="40" alt="nokiy"></a>
  <a href="https://github.com/U1tr0n-Lee" title="U1tr0n-Lee"><img src="https://github.com/U1tr0n-Lee.png?size=80" width="40" height="40" alt="U1tr0n-Lee"></a>
  <a href="https://github.com/JYPYYy" title="JYPYYy"><img src="https://github.com/JYPYYy.png?size=80" width="40" height="40" alt="JYPYYy"></a>
  <a href="https://github.com/Lopution" title="Lopution"><img src="https://github.com/Lopution.png?size=80" width="40" height="40" alt="Lopution"></a>
  <a href="https://github.com/paojiaoleshenghuo" title="paojiaoleshenghuo"><img src="https://github.com/paojiaoleshenghuo.png?size=80" width="40" height="40" alt="paojiaoleshenghuo"></a>
  <a href="https://github.com/huron09280" title="huron09280"><img src="https://github.com/huron09280.png?size=80" width="40" height="40" alt="huron09280"></a>
  <a href="https://github.com/kyrie21z" title="kyrie21z"><img src="https://github.com/kyrie21z.png?size=80" width="40" height="40" alt="kyrie21z"></a>
  <a href="https://github.com/startips" title="startips"><img src="https://github.com/startips.png?size=80" width="40" height="40" alt="startips"></a>
  <a href="https://github.com/Tswatery" title="Tswatery"><img src="https://github.com/Tswatery.png?size=80" width="40" height="40" alt="Tswatery"></a>
  <a href="https://github.com/Nymph-Beta" title="Nymph-Beta"><img src="https://github.com/Nymph-Beta.png?size=80" width="40" height="40" alt="Nymph-Beta"></a>
  <a href="https://github.com/Kisaragi-Mio-0127" title="Kisaragi-Mio-0127"><img src="https://github.com/Kisaragi-Mio-0127.png?size=80" width="40" height="40" alt="Kisaragi-Mio-0127"></a>
  <a href="https://github.com/feizaodemon" title="feizaodemon"><img src="https://github.com/feizaodemon.png?size=80" width="40" height="40" alt="feizaodemon"></a>
  <a href="https://github.com/Fengsuid" title="Fengsuid"><img src="https://github.com/Fengsuid.png?size=80" width="40" height="40" alt="Fengsuid"></a>
  <a href="https://github.com/yuanyang749" title="yuanyang749"><img src="https://github.com/yuanyang749.png?size=80" width="40" height="40" alt="yuanyang749"></a>
  <a href="https://github.com/1-pluto1" title="1-pluto1"><img src="https://github.com/1-pluto1.png?size=80" width="40" height="40" alt="1-pluto1"></a>
  <a href="https://github.com/lllhhhh" title="lllhhhh"><img src="https://github.com/lllhhhh.png?size=80" width="40" height="40" alt="lllhhhh"></a>
  <a href="https://github.com/unie774" title="unie774"><img src="https://github.com/unie774.png?size=80" width="40" height="40" alt="unie774"></a>
  <a href="https://github.com/LC9999216" title="LC9999216"><img src="https://github.com/LC9999216.png?size=80" width="40" height="40" alt="LC9999216"></a>
  <a href="https://github.com/Hirasawa8" title="Hirasawa8"><img src="https://github.com/Hirasawa8.png?size=80" width="40" height="40" alt="Hirasawa8"></a>
  <a href="https://github.com/zaneS085" title="zaneS085"><img src="https://github.com/zaneS085.png?size=80" width="40" height="40" alt="zaneS085"></a>
  <a href="https://github.com/Xuhang0607" title="Xuhang0607"><img src="https://github.com/Xuhang0607.png?size=80" width="40" height="40" alt="Xuhang0607"></a>
  <a href="https://github.com/Jemiking" title="Jemiking"><img src="https://github.com/Jemiking.png?size=80" width="40" height="40" alt="Jemiking"></a>
  <a href="https://github.com/Staaaying" title="Staaaying"><img src="https://github.com/Staaaying.png?size=80" width="40" height="40" alt="Staaaying"></a>
  <a href="https://github.com/awu5425" title="awu5425"><img src="https://github.com/awu5425.png?size=80" width="40" height="40" alt="awu5425"></a>
  <a href="https://github.com/XiangZheng2283" title="XiangZheng2283"><img src="https://github.com/XiangZheng2283.png?size=80" width="40" height="40" alt="XiangZheng2283"></a>
  <a href="https://github.com/Minggle" title="Minggle"><img src="https://github.com/Minggle.png?size=80" width="40" height="40" alt="Minggle"></a>
  <a href="https://github.com/Evander-8" title="Evander-8"><img src="https://github.com/Evander-8.png?size=80" width="40" height="40" alt="Evander-8"></a>
  <a href="https://github.com/lilicocon" title="lilicocon"><img src="https://github.com/lilicocon.png?size=80" width="40" height="40" alt="lilicocon"></a>
  <a href="https://github.com/Radiummm" title="Radiummm"><img src="https://github.com/Radiummm.png?size=80" width="40" height="40" alt="Radiummm"></a>
  <a href="https://github.com/ltppp" title="ltppp"><img src="https://github.com/ltppp.png?size=80" width="40" height="40" alt="ltppp"></a>
  <a href="https://github.com/tihonovaaybeniz-code" title="tihonovaaybeniz-code"><img src="https://github.com/tihonovaaybeniz-code.png?size=80" width="40" height="40" alt="tihonovaaybeniz-code"></a>
  <a href="https://github.com/specific-person" title="specific-person"><img src="https://github.com/specific-person.png?size=80" width="40" height="40" alt="specific-person"></a>
  <a href="https://github.com/Viel0320" title="Viel0320"><img src="https://github.com/Viel0320.png?size=80" width="40" height="40" alt="Viel0320"></a>
  <a href="https://github.com/Uki1206" title="Uki1206"><img src="https://github.com/Uki1206.png?size=80" width="40" height="40" alt="Uki1206"></a>
  <a href="https://github.com/lzk1999" title="lzk1999"><img src="https://github.com/lzk1999.png?size=80" width="40" height="40" alt="lzk1999"></a>
  <a href="https://github.com/deity6" title="deity6"><img src="https://github.com/deity6.png?size=80" width="40" height="40" alt="deity6"></a>
  <a href="https://github.com/NearCai" title="NearCai"><img src="https://github.com/NearCai.png?size=80" width="40" height="40" alt="NearCai"></a>
  <a href="https://github.com/pinelliazz" title="pinelliazz"><img src="https://github.com/pinelliazz.png?size=80" width="40" height="40" alt="pinelliazz"></a>
  <a href="https://github.com/Suzukitakeko" title="Suzukitakeko"><img src="https://github.com/Suzukitakeko.png?size=80" width="40" height="40" alt="Suzukitakeko"></a>
  <a href="https://github.com/fanglaosi" title="fanglaosi"><img src="https://github.com/fanglaosi.png?size=80" width="40" height="40" alt="fanglaosi"></a>
  <a href="https://github.com/nanyeglm" title="nanyeglm"><img src="https://github.com/nanyeglm.png?size=80" width="40" height="40" alt="nanyeglm"></a>
  <a href="https://github.com/YL1N" title="YL1N"><img src="https://github.com/YL1N.png?size=80" width="40" height="40" alt="YL1N"></a>
  <a href="https://github.com/shingoxy" title="shingoxy"><img src="https://github.com/shingoxy.png?size=80" width="40" height="40" alt="shingoxy"></a>
  <a href="https://github.com/davidfu-dev" title="davidfu-dev"><img src="https://github.com/davidfu-dev.png?size=80" width="40" height="40" alt="davidfu-dev"></a>
  <a href="https://github.com/xavix-bit" title="xavix-bit"><img src="https://github.com/xavix-bit.png?size=80" width="40" height="40" alt="xavix-bit"></a>
  <a href="https://github.com/molo-wzq" title="molo-wzq"><img src="https://github.com/molo-wzq.png?size=80" width="40" height="40" alt="molo-wzq"></a>
  <a href="https://github.com/c30w" title="c30w"><img src="https://github.com/c30w.png?size=80" width="40" height="40" alt="c30w"></a>
  <a href="https://github.com/Boyi-Yu" title="Boyi-Yu"><img src="https://github.com/Boyi-Yu.png?size=80" width="40" height="40" alt="Boyi-Yu"></a>
  <a href="https://github.com/lautumn1990" title="lautumn1990"><img src="https://github.com/lautumn1990.png?size=80" width="40" height="40" alt="lautumn1990"></a>
  <a href="https://github.com/JacyWang1128" title="JacyWang1128"><img src="https://github.com/JacyWang1128.png?size=80" width="40" height="40" alt="JacyWang1128"></a>
  <a href="https://github.com/mbzmr" title="mbzmr"><img src="https://github.com/mbzmr.png?size=80" width="40" height="40" alt="mbzmr"></a>
  <a href="https://github.com/Leo-John233" title="Leo-John233"><img src="https://github.com/Leo-John233.png?size=80" width="40" height="40" alt="Leo-John233"></a>
  <a href="https://github.com/wyl2607" title="wyl2607"><img src="https://github.com/wyl2607.png?size=80" width="40" height="40" alt="wyl2607"></a>
  <a href="https://github.com/rikfish163-rgb" title="rikfish163-rgb"><img src="https://github.com/rikfish163-rgb.png?size=80" width="40" height="40" alt="rikfish163-rgb"></a>
  <a href="https://github.com/Cshvee" title="Cshvee"><img src="https://github.com/Cshvee.png?size=80" width="40" height="40" alt="Cshvee"></a>
  <a href="https://github.com/keaihh0325" title="keaihh0325"><img src="https://github.com/keaihh0325.png?size=80" width="40" height="40" alt="keaihh0325"></a>
  <a href="https://github.com/wenbaolu6666-design" title="wenbaolu6666-design"><img src="https://github.com/wenbaolu6666-design.png?size=80" width="40" height="40" alt="wenbaolu6666-design"></a>
  <a href="https://github.com/awasllll0317" title="awasllll0317"><img src="https://github.com/awasllll0317.png?size=80" width="40" height="40" alt="awasllll0317"></a>
  <a href="https://github.com/EucalyZ" title="EucalyZ"><img src="https://github.com/EucalyZ.png?size=80" width="40" height="40" alt="EucalyZ"></a>
</p>

## Автор

[ELVISCHEN](https://github.com/elviscjn-cjn).
