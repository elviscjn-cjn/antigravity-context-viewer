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
    <a href="README.ru.md">Русский</a> · <b>Українська</b> · <a href="README.ar.md">العربية</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Повний контроль над контекстом і токенами в Antigravity.</h2>

<p align="center">
  Додає до десктоп-клієнта Antigravity моніторинг контексту, дашборд квот моделей, порівняння швидкості генерації, історію витрат і нативні налаштування.<br />
  Працює одразу без зовнішніх залежностей — з постійним встановленням або запуском без зміни файлів на диску.
</p>

<h3 align="center">
  <a href="#-швидкий-старт-quick-start"><ins>Швидкий старт</ins></a>
  &nbsp;·&nbsp;
  <a href="#-встановлення-в-один-крок-для-ші-агентів-for-ai-agents"><ins>Встановлення для ШІ-агентів</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Завантажити Release →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/uk/hero.webp" alt="Детальний огляд контексту та використання Antigravity Context Viewer" width="960" />
</p>

## Основні можливості (Features)

<table>
<tr>
<td width="46%" valign="middle">

### Панель сесії та налаштування контексту моделей

Зберіть ключові метрики — склад токенів, затримки, тренди й трасування — у готовому або власному макеті. Налаштовуйте бюджет контексту окремо для кожної моделі з чітким розрізненням локальних налаштувань і фактичного ліміту сервера та відстежуйте стиснення контексту на окремій вкладці.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/uk/feature-context.webp" alt="Панель сесії, налаштування контексту моделей і прогрес стиснення" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Особиста статистика, квоти й порівняння швидкості

Відстежуйте витрати в десктоп-клієнті та CLI за весь час, сьогодні, за місяць і рік із 5-рівневою тепловою картою активності та гнучкою палітрою для кожного рівня. Верхня панель і дашборд у реальному часі показують залишок 5-годинного й тижневого пулу квот із таймером скидання, а також порівнюють швидкість генерації (tok/s) і час до першого токена (TTFT) за локальною історією.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/uk/feature-usage-quota.webp" alt="Особиста статистика витрат, дашборд квот моделей і порівняння швидкості" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Аналітика за моделями, оцінка вартості й вигода кешу

Деталізація нових вхідних токенів, читань із кешу та частки влучань (hit rate) для кожної моделі. Перерахунок фактичних витрат в орієнтовну вартість API для порівняння з ціною підписки (лише для довідки, не є списанням). Покроковий розбір живих запитів та економії від повторного використання кешу.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/uk/feature-analytics-cost.webp?v=2" alt="Аналітика за моделями, орієнтовна вартість API, живі запити й кеш" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Візуалізація місячних трендів

Три вбудовані графіки активності: імпульсний графік за днями, тижневий риджлайн-графік (ridgeline) і кругова діаграма місяця. Порівнюйте щоденні коливання, тижневий розподіл навантаження та піки споживання на одному екрані.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/uk/feature-monthly-charts.webp?v=2" alt="Імпульсний графік місяця, тижневий риджлайн-графік і кругова діаграма активності" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Атмосферне підсвічування, радіальне меню та зручний діалог

Налаштовуване чотириколірне атмосферне підсвічування поля введення та швидке радіальне меню, що розкривається з кільця на верхній панелі. Відгалужуйте будь-яку відповідь у новий чат одним кліком зі збереженням контексту та натискайте `Tab`, щоб прийняти підказку наступної фрази.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/uk/feature-interactions.webp?v=2" alt="Атмосферне підсвічування поля введення, радіальне меню, розгалуження чату та підказки за Tab" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Нативний центр налаштувань і мультиакаунт

9 розділів налаштувань вбудовані прямо в нативне меню Antigravity: оформлення й мова, 5-слотова верхня панель і капсули, нижня панель і статистика відповідей, квоти кількох акаунтів, правила стиснення й відповідей, локальний проксі без TUN, а також відновлення після оновлень і діагностика.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/uk/feature-settings.webp?v=2" alt="Нативне меню налаштувань, оформлення, верхня панель, мультиакаунт, правила стиснення та проксі" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>Показати повний огляд екранів інтерфейсу</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/uk/overview-grid.webp?v=2" alt="Повний огляд інтерфейсу Antigravity Context Viewer" width="100%" />
</p>
</details>

---

## Обмеження, сумісність і мови інтерфейсу

- **Контекст і проксі**: фактичний ефект налаштувань контексту залежить від лімітів моделі, клієнта й сервера та не означає нескінченного вікна для всіх моделей. Список моделей задає лише бюджет контексту й не перемикає активну модель чату. Режим без TUN потребує робочого локального проксі та не є безкоштовним мережевим сервісом.
- **21 мов панелі плагіна**: інтерфейс панелі підтримує **21 вбудованих мов** (简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Italiano, Русский, Українська, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, Türkçe, Nederlands, Polski, Norsk bokmål) із миттєвим перемиканням і збереженням вибору для всіх вкладок, графіків, розрахунків вартості й налаштувань (`src/renderer/i18n.js`).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Локалізація клієнта та ліцензія**: інтерфейс десктоп-клієнта перемикається між **спрощеною китайською (简体中文)** та **оригінальною англійською**. Китайська локалізація базується на [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (локальний пакет Release `v2.34.0`) — дякуємо aabbWei та учасникам antigravity-cn-community. Повний текст ліцензії MIT і повідомлення про авторські права див. у [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md). Оскільки зовнішній репозиторій словника традиційної китайської `qqxpee/antigravity2-cn` не вказує відкритої ліцензії, словник клієнта для традиційної китайської не входить до збірки; опція 繁體中文 діє лише для панелі плагіна.

<details>
<summary><b>Захист підпису macOS і обмеження runtime-локалізації без запису на диск</b></summary>

Наразі основне тестування на реальних пристроях виконується на настільному клієнті Windows. Межі сумісності та перевірки цілісності на macOS:

- **Точка прив’язки завантаження вікна 2.34.0 (`loadHubWindowUrl`)**: адаптована й підтверджена кросплатформними автотестами встановлення, оновлення та відновлення.
- **macOS `ElectronAsarIntegrity` і підпис пакета застосунку**: `node cli.js check` заздалегідь перевіряє підпис і цілісність ASAR. Для `.app` із увімкненим `ElectronAsarIntegrity` або підписом видавця команди `install` і `recover` за замовчуванням блокують запис на диск і рекомендують режим без модифікації диска **`node cli.js watch`**. Зміна `app.asar` порушує перевірку підпису й може перешкодити запуску клієнта або `language_server` у фонових завданнях.
- **Обмеження runtime-локалізації через CDP без зміни диска**: локалізація, що впроваджується через `watch` / `live --chinese` / `chinese:enable --live` або перемикач у панелі налаштувань Context Viewer, повністю працює в шарі рендерингу локального loopback CDP і не змінює `app.asar` та `language_server`. За замовчуванням ін’єкція виконується лише в головне вікно рендера та вбудовані підфрейми `plugin://` із білого списку Antigravity (не зачіпаючи сторонні UI-плагіни Marketplace і користувацькі MCP App); **нативне верхнє меню Electron (File/Edit/View), меню системного трея та нативні діалоги ОС** не можуть бути перекладені через CDP; після вимкнення runtime-локалізації оновіть (`Cmd/Ctrl+R`) або перезапустіть вікно для повернення оригінального англійського DOM; для повного вимкнення та видалення виконайте `node cli.js chinese:disable --live && node cli.js stop-watch && node cli.js autostart:disable` — офіційний підпис залишається незмінним.
- **Відсутність тестів на фізичному Mac**: під час збірки цієї версії не було фізичного пристрою macOS, тому реальний холодний запуск на macOS, поведінка системних підписів Keychain/TCC і жива робота `watch` ще потребують підтвердження від спільноти. Окрема підтримка IDE планується в подальшій розробці.

</details>

---

## 🤖 Встановлення в один крок для ШІ-агентів (For AI Agents)

Якщо ви передаєте цей репозиторій ШІ-асистенту для встановлення, просто скажіть йому: **«Прочитай `AGENTS.md` або `README.md` у репозиторії та встанови цей переглядач контексту й панель токенів»**.

ШІ-агенту достатньо виконати наведені нижче команди в корені репозиторію для постійного встановлення. **У разі оновлення головного процесу, preload або нових модулів потрібен повний перезапуск клієнта**:

```bash
# 1. Постійний запис ASAR і всіх модулів плагіна
node cli.js install

# 2. Повністю закрийте всі вікна Antigravity (включно з «Вихід» у системному треї) та відкрийте клієнт знову

# 3. Перевірте встановлення та стан модулів після перезапуску
node cli.js status
```

> [!IMPORTANT] **Правила виконання та перевірки для ШІ-агентів (див. [`AGENTS.md`](../../AGENTS.md))**:
> - **Без зовнішніх залежностей**: вбудовано нативний рушій розпакування/пакування ASAR на Node.js ([`asar-engine.js`](../../asar-engine.js)), виконувати `npm install` не потрібно.
> - **Межі перевірки `node cli.js live`**: гаряче впровадження CDP без зміни диска (і гаряче підключення інсталятора) **завантажує лише фронтенд-шар рендерингу для перевірки верстки UI та статичних текстів**; воно не оновлює хуки головного процесу (`meter-main.js`), міст `preload` чи нові фонові модулі (`meter-enhance.js`) у запущеному процесі — не вважайте `live` повноцінною перевіркою оновлення.
> - **Не завершуйте примусово хост-процес із діалогу**: під час виконання всередині сесії Antigravity ніколи не закривайте й не вбивайте `Antigravity.exe`; після постійного встановлення користувач має вручну повністю вийти й перезапустити клієнт перед перевіркою `status`.
> - **Межі локалізації та контексту**: інсталятор перевіряє SHA-256 незмінених файлів, щоб виявити непередбачені правки інших патчів. Відображувана зміна бюджету та завантаження патча не означають, що сервер справді пропустив наддовгий запит.

---

## 🚀 Швидкий старт (Quick Start)

### Спосіб 1: Скрипти в один клік (для щоденного ручного встановлення)

- **Windows**:
  - Встановлення / Оновлення: двічі клікніть [`install.bat`](../../install.bat)
  - Видалення / Відновлення: двічі клікніть [`uninstall.bat`](../../uninstall.bat)
- **macOS / Linux**:
  - Встановлення / Оновлення: `./install.sh`
  - Видалення / Відновлення: `./uninstall.sh`

### Спосіб 2: CLI-менеджер

```bash
# 1. Перевірка стану середовища (автовизначення Node, шляху Antigravity, порту CDP і Python)
node cli.js check

# 2. Встановлення в один крок (постійна ін’єкція ASAR + миттєве застосування через CDP у поточному вікні)
node cli.js install

# 3. Гаряче підключення CDP без зміни диска лише до поточного вікна (якщо клієнт не запущено, автоматично запустить його з портом налагодження; для v2.33.0+ без порту використовуйте --relaunch із зовнішнього термінала)
node cli.js live
node cli.js live --relaunch

# 3b. Фоновий режим спостереження без зміни диска (рекомендовано для macOS, зберігає офіційний підпис; автоматично перепідключається при оновленні вікна й завершується після закриття)
#     Якщо ввімкнено chinese:enable --live (або передано прапорець --chinese), автоматично впроваджує спрощений китайський інтерфейс клієнта через локальний CDP (включно з вбудованими підфреймами plugin://)
node cli.js watch
node cli.js watch --chinese
node cli.js stop-watch

# 3d. Увімкнення/вимкнення спрощеної китайської мови клієнта без зміни диска (під захистом підпису macOS автоматично використовується runtime-режим CDP без редагування app.asar)
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. Перевірка та завантаження оновлень без зміни диска — watch автоматично підхопить перевірену нову версію
node cli.js update --check-only
node cli.js update

# 4. Перегляд стану встановлення та поточного споживання контексту сесії
node cli.js status

# 5. Відновлення оригінального app.asar без втрат
node cli.js restore

# 6. Встановлення за власним шляхом до клієнта
node cli.js install --path "<path-to-app.asar>"

# 7. Перегляд / застосування / скидання системних покращень (рівень промптів, китайські заголовки, мова клієнта та відображення бренду)
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

Якщо `cli.js` у старій папці плагіна не підтримує `update`, завантажте архів із цією командою з [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), розпакуйте в нову папку та запустіть `node cli.js watch` звідти. Оновлення плагіна не залежать від оновлень клієнта Antigravity. Якщо підпис macOS уже пошкоджено, спершу перевстановіть офіційний клієнт і переконайтеся, що фонові завдання працюють, а потім використовуйте `watch`.

---

## 🧪 Автоматичні тести (Testing)

```bash
npm test
```

Тести охоплюють дедуплікацію токенів, перевищення серверних лімітів, перемикання сесій, помилки сховища, конфігурацію проксі, налаштування підписки та стан шару рендерингу. Тести сканування вкладень можна запустити окремо через `python -m unittest attachment_scan_test.py`. Автотести не замінюють перевірку встановлення та інтерфейсу в самому клієнті.

---

## 📁 Структура репозиторію (Repository Structure)

```text
antigravity-context-viewer/
├── assets/                                 # Іконки бренду та промо-анімації
│   ├── icon-dark.png / icon-light.png      # Адаптивні іконки для темної та світлої тем
│   └── promo/                              # Головний банер README та 6 демонстрацій Animated WebP
├── asar-engine.js                          # Нативний рушій пакування/розпакування ASAR на Node.js без залежностей
├── cli.js                                  # Єдиний CLI (install / live / watch / status / check / restore / enhance*)
├── install.js                              # Диспетчер ін’єкції ASAR і гарячого runtime-підключення
├── restore.js                              # Диспетчер перевірки резервної копії та відновлення без втрат
├── meter-main.js                           # Хук вікна головного процесу Electron і IPC-канал лише для читання
├── meter-core.js                           # Оцінка контексту, підрахунок токенів і рушій токенізації
├── meter-context-unlock.js                 # Рушій режимів довжини контексту Desktop/CLI та безпечного відкату
├── meter-enhance.js                        # Рушій рівнів системного промпту 0~4, захисту від галюцинацій і рівнодовжинного перекладу заголовків
├── i18n/                                   # Словник і runtime спрощеної китайської для клієнта (zh-CN.json / i18n-runtime.js)
├── unlock/                                 # Кросплатформні інструменти розблокування PR #3 та документація (language-server & agy-cli)
├── meter-renderer.js                       # Зібраний бандл шару рендерингу
├── src/renderer/                           # Вихідний код шару рендерингу
├── scripts/                                # Скрипти збірки, пакування релізів і бенчмарків
├── meter-collector.js                      # Збирач локальних архівів сесій і витягування вкладень
├── attachment_scan.py                      # Ядро аналізу вкладень усіх форматів лише для читання (Office / PDF / Code)
├── AGENTS.md                               # Посібник зі встановлення та перевірки для ШІ-агентів
├── install.bat / install.sh                # Скрипти встановлення в один клік
└── uninstall.bat / .sh                     # Скрипти видалення та відновлення в один клік
```

---

## 🛡️ Безпека та нативний помічник вікна (Security & Transparency)

- **Призначення**: опціональний компонент Windows-релізу `scripts/cli-window-helper.exe` (єдиний вихідний файл [scripts/cli-window-helper.cs](../../scripts/cli-window-helper.cs)) використовується лише під час запуску `agy` CLI зі спливного вікна плагіна, щоб знайти нове вікно консолі, відцентрувати його по поточній робочій області та перевести на нього фокус. Він не містить мережевої логіки, закріплення в системі чи фонового виконання.
- **Прозоре походження збірки (без попередньо скомпільованих бінарників у Git)**: попередньо скомпільований `scripts/cli-window-helper.exe` видалено з Git. Бінарник у релізах збирається на місці з `scripts/cli-window-helper.cs` із перевіркою SHA-256 лише двома способами:
  1. GitHub Actions (`.github/workflows/release.yml`) компілює його на ранері `windows-latest` за допомогою `.NET Framework 4.0`, створює файл контрольної суми `.sha256` і після перехресної перевірки додає до Windows ZIP;
  2. Під час локального запуску `node scripts/package-release.js` або `node cli.js install` із дерева вихідного коду викликається локальний `csc.exe`, який компілює код у тимчасову системну папку (без запису в робочу директорію та без використання залишкових `.exe`).
- **Інструментарій і ручна перезбірка**: компілюється вбудованим у Windows `.NET Framework 4.0` — ви можете будь-коли перевірити вихідний код і перезібрати файл локально:
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **Пояснення щодо антивірусних спрацьовувань**: оскільки це непідписаний нативний допоміжний файл розміром близько 15 КБ, який викликає `keybd_event`, `AttachThreadInput`, `AllowSetForegroundWindow`, `CreateToolhelp32Snapshot` і `Process.Start("cmd.exe")`, окремі антивіруси можуть видавати евристичні попередження (збірка в CI гарантує прозорість походження, але **не означає, що всі антивірусні рушії припинять реагувати**).
- **Безпечний відкат без вимкнення антивірусу**: якщо ви не хочете залишати жодного `.exe` або його блокує захист, не потрібно вимикати антивірус чи купувати сертифікат підпису — просто видаліть `cli-window-helper.exe` (із `scripts/cli-window-helper.exe` у папці встановлення або `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`). Якщо `meter-cli-launcher.js` виявить відсутність або збій помічника, він автоматично перейде на прямий запуск стандартної консолі Windows `cmd.exe /d /k`: запуск CLI і діалог працюватимуть повноцінно (лише без автоцентрування та примусового виведення вікна на передній план).

---

## 🤝 Спільнота, подяки та підтримка (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**: проєкт підтримує та цінує спільноту LINUX DO — запрошуємо учасників до обговорення й обміну ідеями.
- **Первинне рішення розблокування контексту**: дякуємо **Linux.do @23375** за аналіз обмежень довжини контексту та ідею патча (<https://linux.do/t/topic/3117832>).
- **PR #3 (мультирежимне розблокування контексту та інструменти agy CLI)**: дякуємо **[@anyu0804](https://github.com/anyu0804)** за режими `ORIG / CONST / DYN`, аналіз експериментального гейта перевизначення, узгодження `cli_serializer_max_ctx` та кросплатформні інструменти й документацію `unlock/`.
- **PR #4 (центр системних покращень і антигалюцинаційні промпти)**: дякуємо **[@Jia131313](https://github.com/Jia131313)** за рівні оптимізації системного промпту `0~4`, обмеження проти галюцинацій, китайські заголовки сесій, відображення бренду та систему рекомендованих налаштувань.
- **PR #7 / #12 (кільце залишку квот моделей, подвійні вікна та захист тем/Opt-in)**: дякуємо **[@Azreal2021](https://github.com/Azreal2021)** та **[@Andrew-liu](https://github.com/Andrew-liu)**.
- **PR #9 (тарифікація моделей 2.31+, зіставлення спільного пулу та синхронізація трьох джерел обліку)**: дякуємо **[@MoiraToki](https://github.com/MoiraToki)**.
- **PR #11 (безпечне читання конфігурації локалізації в sandbox preload)**: дякуємо **[@yinshengphy](https://github.com/yinshengphy)**.
- **PR #13 (динамічне позиціювання спливного вікна й усунення тремтіння при розкритті)**: дякуємо **[@nocoo](https://github.com/nocoo)**.
- **PR #14 (оцінка сумісності з macOS)**: дякуємо **[@nokiy](https://github.com/nokiy)**.
- **Issue #17 (аналіз спрацьовувань VirusTotal для `cli-window-helper`, прозорість документації та збірка з вихідного коду в Windows CI)**: дякуємо **[@riandycandra](https://github.com/riandycandra)**.
- **PR #21 (вдосконалення перекладу панелі традиційною китайською)**: дякуємо **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**.
- **Issue #22 (резервна перевірка оновлень через офіційний Atom/Web при лімітах GitHub API)**: дякуємо **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**.
- **Учасники, чий код увійшов у v0.9.0**: дякуємо **[@Tswatery](https://github.com/Tswatery)** ([PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)), **[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)** ([PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)) та **[@yuanyang749](https://github.com/yuanyang749)** ([PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)).
- **Учасники прийнятих рішень і сумісності у v0.9.0**: дякуємо **[@JYPYYy](https://github.com/JYPYYy)** ([PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)), **[@Nymph-Beta](https://github.com/Nymph-Beta)** ([Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)), **[@Staaaying](https://github.com/Staaaying)** ([PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)), **[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)** ([PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)), **[@Fengsuid](https://github.com/Fengsuid)** ([PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)), **[@1-pluto1](https://github.com/1-pluto1)** ([PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)), **[@lllhhhh](https://github.com/lllhhhh)** ([PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)), **[@unie774](https://github.com/unie774)** ([PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)), **[@XiangZheng2283](https://github.com/XiangZheng2283)** ([Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)), **[@BetterThanAny](https://github.com/BetterThanAny)** ([Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)), **[@jinyue806](https://github.com/jinyue806)** ([Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)), **[@Jeffgithub0029](https://github.com/Jeffgithub0029)** ([Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)), **[@x1051445024](https://github.com/x1051445024)** ([PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)), **[@Hirasawa8](https://github.com/Hirasawa8)** ([PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)), **[@shixin08052](https://github.com/shixin08052)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Xuhang0607](https://github.com/Xuhang0607)** ([PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)), **[@Jemiking](https://github.com/Jemiking)** ([PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)) та **[@awu5425](https://github.com/awu5425)** ([PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)), а також **[@MoiraToki](https://github.com/MoiraToki)** ([PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)).
- **Додаткова подяка раннім учасникам PR**: дякуємо **[@Lopution](https://github.com/Lopution)** ([PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)), **[@huron09280](https://github.com/huron09280)** ([PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)), **[@kyrie21z](https://github.com/kyrie21z)** ([PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)), **[@startips](https://github.com/startips)** ([PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)), **[@LC9999216](https://github.com/LC9999216)** ([PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)), **[@zaneS085](https://github.com/zaneS085)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Minggle](https://github.com/Minggle)** ([PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)), **[@Evander-8](https://github.com/Evander-8)** ([PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)), **[@lilicocon](https://github.com/lilicocon)** ([PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)), **[@Radiummm](https://github.com/Radiummm)** ([PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)), **[@ltppp](https://github.com/ltppp)** ([PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)), **[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)** ([PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)), **[@specific-person](https://github.com/specific-person)** ([PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)), **[@Viel0320](https://github.com/Viel0320)** ([PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)) та **[@Uki1206](https://github.com/Uki1206)** ([PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)).
- **Учасники PR циклу v0.9.4**: дякуємо **[@YL1N](https://github.com/YL1N)** ([PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)), **[@c30w](https://github.com/c30w)** ([PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)), **[@molo-wzq](https://github.com/molo-wzq)** ([PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)), **[@xavix-bit](https://github.com/xavix-bit)** ([PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)), **[@shingoxy](https://github.com/shingoxy)** ([PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)), **[@nanyeglm](https://github.com/nanyeglm)** ([PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)), **[@NearCai](https://github.com/NearCai)** ([PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)), **[@Suzukitakeko](https://github.com/Suzukitakeko)** ([PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)), **[@fanglaosi](https://github.com/fanglaosi)** ([PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)), **[@deity6](https://github.com/deity6)** ([PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)), **[@lzk1999](https://github.com/lzk1999)** ([PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)) та **[@Boyi-Yu](https://github.com/Boyi-Yu)** ([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Джерело локалізації інтерфейсу клієнта**: китайська локалізація Antigravity базується на [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (Release `v2.34.0`), дякуємо aabbWei та учасникам antigravity-cn-community. Ліцензію та повідомлення про авторські права наведено у [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

### 👥 Стіна аватарів учасників (Contributor Avatars)

Відсортовано за порядком першого PR. Натисніть на аватар, щоб перейти на профіль GitHub.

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
