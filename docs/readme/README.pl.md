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
    <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.nl.md">Nederlands</a> · <b>Polski</b> · <a href="README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Pełny wgląd w każdy kontekst i każdy Token w Antigravity.</h2>

<p align="center">
  Dodaje do desktopowej aplikacji Antigravity monitorowanie kontekstu, panel limitów modeli, porównanie szybkości odpowiedzi, historię zużycia oraz rozszerzenia natywnych ustawień.<br />
  Działa od razu po instalacji, bez zewnętrznych zależności, w trybie instalacji trwałej lub bez modyfikacji plików na dysku.
</p>

<h3 align="center">
  <a href="#-szybki-start-quick-start"><ins>Szybka instalacja</ins></a>
  &nbsp;·&nbsp;
  <a href="#-instrukcje-instalacji-dla-agentów-ai-for-ai-agents"><ins>Instalacja przez AI</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Pobierz Release →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/pl/hero.webp" alt="Szczegółowy przegląd kontekstu i zużycia w Antigravity Context Viewer" width="960" />
</p>

## Główne funkcje (Features)

<table>
<tr>
<td width="46%" valign="middle">

### Panel sesji i ustawienia kontekstu modeli

Zgromadź najważniejsze dane o strukturze Tokenów, czasie odpowiedzi, trendach i śladzie wykonania w gotowym lub własnym układzie. Zapisuj osobny budżet kontekstu dla każdego modelu, wyraźnie rozróżniaj ustawienie zapisane od rzeczywistego limitu serwera i śledź postęp kompresji kontekstu na dedykowanej karcie.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/pl/feature-context.webp" alt="Podgląd Panelu sesji, ustawień kontekstu modeli i postępu kompresji" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Podsumowanie zużycia, panel limitów i porównanie szybkości

Przeglądaj zużycie w aplikacji desktopowej i CLI łącznie, dziś, w tym miesiącu i w skali roku, wraz z 5-poziomową mapą aktywności, w której możesz dobrać kolor każdego kafelka osobno. Górny pasek i panel na żywo pokazują pozostały limit 5-godzinny oraz tygodniowy z odliczaniem do resetu, a na podstawie lokalnej historii porównują szybkość generowania (tok/s) i czas do pierwszego tokenu (TTFT).

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/pl/feature-usage-quota.webp" alt="Podgląd podsumowania zużycia, panelu limitów modeli i porównania szybkości" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Statystyki modeli, szacunkowy koszt i korzyści z cache

Rozbijaj nowe wejścia, odczyty z pamięci podręcznej i współczynnik trafień cache osobno dla każdego modelu. Przeliczaj zużycie na szacunkowy koszt API i porównuj go z ceną subskrypcji (wyłącznie poglądowo, bez wpływu na rzeczywiste rozliczenia). Sprawdzaj na żywo pojedyncze żądania oraz oszczędności wynikające z ponownego wykorzystania cache.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/pl/feature-analytics-cost.webp?v=2" alt="Podgląd statystyk modeli, szacunkowego kosztu API, żądań na żywo i zapisów cache" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Wykresy trendów miesięcznych

Trzy wbudowane wizualizacje: miesięczna fala aktywności, tygodniowy wykres rozkładu oraz tarcza cyklu miesięcznego. Porównuj dzienne wahania, tygodniowy rytm pracy i szczyty zużycia na jednym ekranie.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/pl/feature-monthly-charts.webp?v=2" alt="Podgląd miesięcznej fali aktywności, tygodniowego wykresu rozkładu i tarczy cyklu miesięcznego" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Czterokolorowa poświata, menu radialne i sprawniejsze rozmowy

Skonfiguruj czterokolorową ambientową poświatę wokół pola wpisywania i otwieraj szybkie menu radialne z pierścienia na górnym pasku. Przy dowolnej odpowiedzi kliknij «Rozgałęź do nowego czatu», aby zachować wcześniejszy kontekst i rozpocząć nowy wątek, a w polu tekstowym naciśnij `Tab`, aby zaakceptować podpowiedź kolejnego zdania.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/pl/feature-interactions.webp?v=2" alt="Podgląd czterokolorowej poświaty pola wpisywania, menu radialnego, rozgałęziania czatu i podpowiedzi kolejnego zdania" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Natywne centrum ustawień i obsługa wielu kont

9 kategorii ustawień integruje się bezpośrednio z natywnym menu ustawień Antigravity: wygląd i język, 5-gniazdowy górny pasek i pigułki statusu, dolny pasek ze statystykami odpowiedzi, zarządzanie limitami wielu kont, reguły kompresji i odpowiedzi, lokalne proxy bez TUN oraz przywracanie po aktualizacjach i diagnostyka.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/pl/feature-settings.webp?v=2" alt="Podgląd natywnego menu ustawień, wyglądu i języka, górnego paska, obsługi wielu kont, reguł kompresji i lokalnego proxy" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>Rozwiń, aby zobaczyć przegląd wszystkich ekranów funkcji</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/pl/overview-grid.webp?v=2" alt="Zbiorczy przegląd interfejsu Antigravity Context Viewer" width="100%" />
</p>
</details>

---

## Zakres działania, zgodność platform i języki interfejsu

- **Granice kontekstu i proxy**: Rzeczywisty efekt ustawień kontekstu zależy od ograniczeń modelu, klienta i serwera; nie oznacza to możliwości nieskończonego rozszerzania każdego modelu. Lista ustawień modeli służy wyłącznie do określenia budżetu kontekstu i nie zastępuje wyboru aktywnego modelu czatu. Tryb bez TUN wymaga działającego lokalnego proxy i nie jest darmową usługą sieciową.
- **21 języków panelu wtyczki**: Panel zawiera **21 wbudowanych języków interfejsu** (简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Italiano, Русский, Українська, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, Türkçe, Nederlands, Polski, Norsk bokmål) z natychmiastowym przełączaniem i trwałym zapisem dla wszystkich kart, wykresów, zestawień kosztów oraz stron ustawień (`src/renderer/i18n.js`).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Lokalizacja klienta i informacje licencyjne**: Interfejs desktopowy pozwala przełączać się między **chińskim uproszczonym** a **oryginalnym angielskim**. Chińskie tłumaczenie interfejsu Antigravity bazuje na projekcie [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (lokalny pakiet narzędzi Release `v2.34.0`) — podziękowania dla aabbWei oraz współtwórców antigravity-cn-community. Pełną treść licencji MIT i noty o prawach autorskich znajdziesz w [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md). Ponieważ zewnętrzne repozytorium słownika chińskiego tradycyjnego `qqxpee/antigravity2-cn` nie deklaruje licencji open source, to wydanie nie zawiera słownika tradycyjnego dla klienta — opcja ta działa wyłącznie w panelu samej wtyczki.

<details>
<summary><b>Ochrona podpisu macOS i granice lokalizacji na żywo bez modyfikacji dysku</b></summary>

Obecnie weryfikacja na sprzęcie dotyczy głównie desktopowego klienta Windows. Granice zgodności i weryfikacji integralności na macOS wyglądają następująco:

- **Kotwica ładowania okna 2.34.0 (`loadHubWindowUrl`)**: Zaktualizowana i zweryfikowana przez międzyplatformowe testy automatyczne instalacji, aktualizacji i przywracania.
- **macOS `ElectronAsarIntegrity` i podpis pakietu aplikacji**: `node cli.js check` wstępnie sprawdza podpis i integralność ASAR. Dla pakietów `.app` z `ElectronAsarIntegrity` lub podpisem wydawcy polecenia `install` i `recover` domyślnie blokują zapis na dysku i zalecają tryb bez modyfikacji dysku **`node cli.js watch`**. Modyfikacja `app.asar` narusza weryfikację podpisu i może uniemożliwić uruchomienie klienta lub procesu `language_server` w zadaniach cyklicznych.
- **Ograniczenia lokalizacji CDP bez modyfikacji dysku**: Tłumaczenie w locie wstrzykiwane przez `watch` / `live --chinese` / `chinese:enable --live` lub przełącznik w ustawieniach Context Viewer działa wyłącznie w lokalnej warstwie renderującej loopback CDP, nie ruszając `app.asar` ani `language_server`. Domyślnie obejmuje tylko główne okno renderowania i podramy `plugin://` z białej listy Antigravity (bez wpływu na zewnętrzne wtyczki UI z Marketplace czy własne aplikacje MCP); **natywne górne menu Electrona (File/Edit/View), menu zasobnika systemowego i okna dialogowe systemu OS** nie mogą być tłumaczone przez CDP; po wyłączeniu odśwież okno (`Cmd/Ctrl+R`) lub uruchom je ponownie, aby przywrócić oryginalny angielski DOM; aby całkowicie wyłączyć lub odinstalować, uruchom `node cli.js chinese:disable --live && node cli.js stop-watch && node cli.js autostart:disable` — oficjalny podpis pozostanie nienaruszony.
- **Uwaga o braku testów na fizycznym macOS**: Podczas budowania tej wersji nie było dostępu do fizycznego komputera macOS; rzeczywisty zimny start, zachowanie podpisów Keychain/TCC oraz działanie `watch` na sprzęcie macOS wymagają jeszcze potwierdzenia od społeczności. Dedykowane wsparcie dla IDE jest w planach.

</details>

---

## 🤖 Instrukcje instalacji dla agentów AI (For AI Agents)

Jeśli powierzasz instalację tego repozytorium asystentowi AI, wystarczy napisać: **„Przeczytaj `AGENTS.md` lub `README.md` w tym repozytorium i zainstaluj dla mnie tę przeglądarkę kontekstu oraz panel Tokenów”**.

Agent AI musi jedynie wykonać poniższe polecenia w katalogu głównym repozytorium, aby przeprowadzić trwałą instalację; **przy aktualizacjach procesu głównego, preload lub nowych modułów wymagany jest pełny restart klienta**:

```bash
# 1. Trwały zapis do ASAR i wszystkich modułów wtyczki
node cli.js install

# 2. Całkowicie zamknij wszystkie okna Antigravity (w tym opcję „Zakończ” w zasobniku systemowym) i otwórz aplikację ponownie

# 3. Po restarcie zweryfikuj stan instalacji i działania modułów
node cli.js status
```

> [!IMPORTANT] **Zasady wykonywania i weryfikacji dla agentów AI (zob. [`AGENTS.md`](../../AGENTS.md))**:
> - **Bez zewnętrznych zależności**: Zawiera wbudowany natywny silnik rozpakowywania i pakowania ASAR w czystym Node.js ([`asar-engine.js`](../../asar-engine.js)), więc nie trzeba uruchamiać `npm install`.
> - **Zakres weryfikacji `node cli.js live`**: Wstrzykiwanie na gorąco przez CDP bez zmian na dysku (oraz podpinanie na gorąco z instalatora) **ładuje wyłącznie frontendową warstwę renderującą, służącą do sprawdzenia układu UI i statycznych/renderowanych tekstów**; nie aktualizuje hooków procesu głównego (`meter-main.js`), mostka preload (`preload`) ani nowych modułów w tle (`meter-enhance.js`) w działającym procesie. Nie traktuj trybu `live` jako pełnej weryfikacji aktualizacji.
> - **Nie zabijaj procesu gospodarza z poziomu czatu**: Działając wewnątrz sesji Antigravity, nigdy nie zamykaj ani nie zabijaj `Antigravity.exe`; po trwałej instalacji użytkownik powinien samodzielnie zamknąć i ponownie uruchomić klienta, a dopiero potem należy sprawdzić `status`.
> - **Granice lokalizacji i kontekstu**: Instalator weryfikuje SHA-256 niezmodyfikowanych plików, aby wykrywać przypadkowe zmiany w innych łatkach. Zmiana wyświetlanego budżetu lub załadowanie łatki nie oznacza, że bardzo długie żądania zostaną faktycznie zaakceptowane przez serwer.

---

## 🚀 Szybki start (Quick Start)

### Metoda 1: Skrypty jednego kliknięcia (wygodne do codziennej instalacji ręcznej)

- **Windows**:
  - Instalacja / Aktualizacja: kliknij dwukrotnie [`install.bat`](../../install.bat)
  - Odinstalowanie / Przywrócenie: kliknij dwukrotnie [`uninstall.bat`](../../uninstall.bat)
- **macOS / Linux**:
  - Instalacja / Aktualizacja: `./install.sh`
  - Odinstalowanie / Przywrócenie: `./uninstall.sh`

### Metoda 2: Menedżer wiersza poleceń CLI

```bash
# 1. Wstępna kontrola środowiska (automatycznie wykrywa Node, ścieżkę Antigravity, port CDP i Pythona)
node cli.js check

# 2. Instalacja jednym poleceniem (trwałe wstrzyknięcie do ASAR + natychmiastowe podpięcie przez CDP do otwartego okna)
node cli.js install

# 3. Tylko podpięcie na gorąco przez CDP bez modyfikacji dysku dla bieżącego okna (automatycznie uruchamia klienta z portem debugowania, jeśli nie działa; w v2.33.0+ uruchomionym normalnie zewnętrzny terminal obsługuje --relaunch do płynnego restartu)
node cli.js live
node cli.js live --relaunch

# 3b. Tryb nadzoru w tle bez modyfikacji dysku (zalecany dla macOS, zachowuje oficjalny podpis; automatycznie podpina się po odświeżeniu okna i kończy pracę po zamknięciu)
#     Jeśli wcześniej włączono trwale chinese:enable --live (lub podano jednorazowo --chinese), automatycznie wstrzykuje chiński uproszczony interfejs klienta (wraz z wbudowanymi podramkami plugin://) przez lokalne CDP
node cli.js watch
node cli.js watch --chinese
node cli.js stop-watch

# 3d. Włącz/wyłącz chiński uproszczony interfejs klienta bez modyfikacji dysku (przy ochronie podpisu macOS automatycznie korzysta z trybu runtime CDP bez zmian w app.asar)
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. Sprawdź i pobierz aktualizacje bez modyfikacji dysku; watch przejmie zweryfikowaną nową wersję
node cli.js update --check-only
node cli.js update

# 4. Wyświetl bieżący stan instalacji i użycie kontekstu aktywnej sesji na żywo
node cli.js status

# 5. Bezstratnie przywróć oryginalny plik app.asar sprzed instalacji
node cli.js restore

# 6. Zainstaluj pod niestandardową ścieżką klienta
node cli.js install --path "<path-to-app.asar>"

# 7. Wyświetl / zastosuj / przywróć ulepszenia systemowe (poziom promptu, chińskie tytuły, język klienta i prezentację marki)
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

Jeśli `cli.js` w starszym katalogu wtyczki nie rozpoznaje polecenia `update`, pobierz pakiet zawierający to polecenie ze strony [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), rozpakuj go do nowego katalogu i uruchom tam `node cli.js watch`. Aktualizacje wtyczki są niezależne od aktualizacji klienta Antigravity. Jeśli podpis na macOS jest już uszkodzony, najpierw przywróć oficjalnego klienta i upewnij się, że zadania cykliczne działają, zanim użyjesz `watch`.

---

## 🧪 Testy automatyczne (Testing)

```bash
npm test
```

Testy obejmują deduplikację Tokenów, przekroczenia limitów serwera, przełączanie sesji, błędy zapisu, konfigurację proxy, ustawienia subskrypcji oraz stan warstwy renderującej. Testy skanowania załączników można uruchomić osobno poleceniem `python -m unittest attachment_scan_test.py`. Testy automatyczne nie zastępują weryfikacji instalacji i interfejsu w samym kliencie gospodarza.

---

## 📁 Struktura repozytorium (Repository Structure)

```text
antigravity-context-viewer/
├── assets/                                 # Ikony marki i animowane materiały promocyjne
│   ├── icon-dark.png / icon-light.png      # Ikony dostosowane do motywu ciemnego/jasnego
│   └── promo/                              # Grafika Hero dla README i 6 animacji Animated WebP prezentujących funkcje
├── asar-engine.js                          # Czysty natywny silnik pakowania/rozpakowywania ASAR w Node.js bez zewnętrznych zależności
├── cli.js                                  # Ujednolicony interfejs CLI (install / live / watch / status / check / restore / enhance*)
├── install.js                              # Koordynator wstrzykiwania ASAR i podpinania na gorąco w czasie rzeczywistym
├── restore.js                              # Koordynator weryfikacji kopii zapasowej i bezstratnego przywracania
├── meter-main.js                           # Hook okna procesu głównego Electrona i kanał IPC tylko do odczytu
├── meter-core.js                           # Silnik szacowania kontekstu, statystyk Tokenów i tokenizacji
├── meter-context-unlock.js                 # Silnik zmiany trybu długości kontekstu Desktop/CLI i bezpiecznego przywracania
├── meter-enhance.js                        # Silnik promptu systemowego poziomów 0~4, ochrony przed halucynacjami i równych długością chińskich tytułów
├── i18n/                                   # Słownik chińskiego uproszczonego dla klienta i runtime (zh-CN.json / i18n-runtime.js)
├── unlock/                                 # Wieloplatformowe narzędzia odblokowania i dokumentacja z PR #3 (language-server & agy-cli)
├── meter-renderer.js                       # Zbudowany plik wyjściowy warstwy renderującej
├── src/renderer/                           # Kod źródłowy warstwy renderującej
├── scripts/                                # Skrypty budowania, pakowania wydań i benchmarków
├── meter-collector.js                      # Czytnik lokalnych archiwów sesji i ekstraktor załączników
├── attachment_scan.py                      # Główny skrypt analizy tylko do odczytu wszystkich formatów załączników (Office / PDF / Code)
├── AGENTS.md                               # Dedykowany przewodnik instalacji jednym kliknięciem i weryfikacji dla agentów AI
├── install.bat / install.sh                # Skrypty instalacji jednym kliknięciem
└── uninstall.bat / .sh                     # Skrypty odinstalowania i przywracania jednym kliknięciem
```

---

## 🛡️ Bezpieczeństwo i natywny program pomocniczy okna (Security & Transparency)

- **Przeznaczenie**: Opcjonalny komponent `scripts/cli-window-helper.exe` w pakiecie dla Windows (jedyny kod źródłowy: [scripts/cli-window-helper.cs](../../scripts/cli-window-helper.cs)) służy wyłącznie do zlokalizowania nowego okna konsoli, wyśrodkowania go względem bieżącej przestrzeni roboczej i przeniesienia fokusu na pierwszy plan podczas uruchamiania `agy` CLI z okna wtyczki; nie zawiera żadnej logiki sieciowej, trwałości ani działania w tle.
- **Przejrzyste pochodzenie kompilacji (brak wstępnie skompilowanych binariów w Git)**: Wstępnie skompilowany plik `scripts/cli-window-helper.exe` został usunięty ze śledzenia Git. Plik binarny w paczkach wydań jest budowany na bieżąco z `scripts/cli-window-helper.cs` z weryfikacją SHA-256 wyłącznie na dwa sposoby:
  1. GitHub Actions (`.github/workflows/release.yml`) kompiluje go na bieżąco na runnerze `windows-latest` przy użyciu `.NET Framework 4.0`, generuje plik sum kontrolnych `.sha256` i po weryfikacji zgodności między zadaniami dołącza do paczki Windows ZIP;
  2. Podczas lokalnego uruchomienia `node scripts/package-release.js` lub `node cli.js install` z drzewa źródeł wywoływany jest bezpośrednio lokalny `csc.exe`, kompilujący plik do katalogu tymczasowego systemu (bez zapisywania w drzewie roboczym i bez używania pozostałych plików `.exe`).
- **Zestaw narzędzi i polecenie ręcznej rekompilacji**: Kompilowany za pomocą wbudowanego w Windows `.NET Framework 4.0`; w dowolnym momencie możesz samodzielnie przejrzeć kod źródłowy i skompilować go lokalnie:
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **Informacja o alertach oprogramowania antywirusowego**: Ponieważ jest to niepodpisany cyfrowo natywny plik pomocniczy o rozmiarze ok. 15 KB wywołujący funkcje `keybd_event`, `AttachThreadInput`, `AllowSetForegroundWindow`, `CreateToolhelp32Snapshot` oraz `Process.Start("cmd.exe")`, niektóre silniki antywirusowe mogą zgłaszać heurystyczne ostrzeżenie (uwaga: kompilacja na bieżąco w CI zapewnia pełną identyfikowalność źródła, lecz **nie gwarantuje, że wszystkie programy antywirusowe przestaną zgłaszać alerty**).
- **Opcjonalny tryb awaryjny bez wyłączania antywirusa**: Jeśli nie chcesz przechowywać żadnego pliku `.exe` lub jest on blokowany przez oprogramowanie zabezpieczające, nie musisz wyłączać antywirusa ani kupować certyfikatu podpisywania kodu — po prostu usuń `cli-window-helper.exe` (z `scripts/cli-window-helper.exe` w katalogu instalacji lub z `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`). Gdy `meter-cli-launcher.js` wykryje brak lub błąd programu pomocniczego, automatycznie przejdzie do bezpośredniego uruchamiania standardowej konsoli Windows `cmd.exe /d /k`; uruchamianie CLI i prowadzenie rozmów działają w pełni poprawnie (bez automatycznego wyśrodkowywania i wymuszania fokusu okna).

---

## 🤝 Społeczność, współtwórcy i wsparcie (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**: Projekt wspiera i ceni społeczność LINUX DO — zapraszamy wszystkich członków do rozmów i wymiany doświadczeń.
- **Pierwotna metoda odblokowania kontekstu**: Podziękowania dla **Linux.do @23375** za opublikowanie analizy limitu długości kontekstu i koncepcji łatki (<https://linux.do/t/topic/3117832>).
- **PR #3 (Wielotrybowe odblokowanie kontekstu i zestaw narzędzi agy CLI)**: Podziękowania dla **[@anyu0804](https://github.com/anyu0804)** za wkład w tryby `ORIG / CONST / DYN`, analizę bramek eksperymentalnych, dopasowanie `cli_serializer_max_ctx` oraz wieloplatformowe narzędzia i dokumentację `unlock/`.
- **PR #4 (Centrum ulepszeń systemowych i prompty ograniczające halucynacje)**: Podziękowania dla **[@Jia131313](https://github.com/Jia131313)** za poziomy skracania promptu systemowego `0~4`, ograniczenia antyhalucynacyjne, chińskie tytuły sesji, prezentację marki i zestaw zalecanych ustawień.
- **PR #7 / #12 (Pierścień pozostałego limitu modelu, podwójne okna i ochrona motywu/Opt-in)**: Podziękowania dla **[@Azreal2021](https://github.com/Azreal2021)** oraz **[@Andrew-liu](https://github.com/Andrew-liu)**.
- **PR #9 (Cenniki modeli 2.31+, dopasowanie wspólnej puli i synchronizacja trzyźródłowej księgi na żywo)**: Podziękowania dla **[@MoiraToki](https://github.com/MoiraToki)**.
- **PR #11 (Bezpieczny odczyt bramki konfiguracji lokalizacji w izolowanym Preload)**: Podziękowania dla **[@yinshengphy](https://github.com/yinshengphy)**.
- **PR #13 (Dynamiczne kotwiczenie okien wyskakujących i eliminacja drgań przy rozwijaniu)**: Podziękowania dla **[@nocoo](https://github.com/nocoo)**.
- **PR #14 (Materiał referencyjny oceny zgodności z macOS)**: Podziękowania dla **[@nokiy](https://github.com/nokiy)**.
- **Issue #17 (Analiza wykryć VirusTotal dla `cli-window-helper`, przejrzystość dokumentacji i propozycja kompilacji ze źródeł w Windows CI)**: Podziękowania dla **[@riandycandra](https://github.com/riandycandra)**.
- **PR #21 (Dopracowanie tłumaczenia panelu na chiński tradycyjny)**: Podziękowania dla **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**.
- **Issue #22 (Awaryjne sprawdzanie aktualizacji przez oficjalny kanał Atom/Web przy limitach GitHub API)**: Podziękowania dla **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**.
- **Współtwórcy kodu scalonego w v0.9.0**: Podziękowania dla **[@Tswatery](https://github.com/Tswatery)** ([PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)), **[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)** ([PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)) oraz **[@yuanyang749](https://github.com/yuanyang749)** ([PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)).
- **Współtwórcy przyjętych rozwiązań i zgodności w v0.9.0**: Podziękowania dla **[@JYPYYy](https://github.com/JYPYYy)** ([PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)), **[@Nymph-Beta](https://github.com/Nymph-Beta)** ([Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)), **[@Staaaying](https://github.com/Staaaying)** ([PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)), **[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)** ([PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)), **[@Fengsuid](https://github.com/Fengsuid)** ([PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)), **[@1-pluto1](https://github.com/1-pluto1)** ([PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)), **[@lllhhhh](https://github.com/lllhhhh)** ([PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)), **[@unie774](https://github.com/unie774)** ([PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)), **[@XiangZheng2283](https://github.com/XiangZheng2283)** ([Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)), **[@BetterThanAny](https://github.com/BetterThanAny)** ([Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)), **[@jinyue806](https://github.com/jinyue806)** ([Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)), **[@Jeffgithub0029](https://github.com/Jeffgithub0029)** ([Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)), **[@x1051445024](https://github.com/x1051445024)** ([PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)), **[@Hirasawa8](https://github.com/Hirasawa8)** ([PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)), **[@shixin08052](https://github.com/shixin08052)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Xuhang0607](https://github.com/Xuhang0607)** ([PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)), **[@Jemiking](https://github.com/Jemiking)** ([PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)) i **[@awu5425](https://github.com/awu5425)** ([PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)), a także **[@MoiraToki](https://github.com/MoiraToki)** ([PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)).
- **Dodatkowe wyróżnienia dla wczesnych współtwórców PR**: Podziękowania dla **[@Lopution](https://github.com/Lopution)** ([PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)), **[@huron09280](https://github.com/huron09280)** ([PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)), **[@kyrie21z](https://github.com/kyrie21z)** ([PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)), **[@startips](https://github.com/startips)** ([PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)), **[@LC9999216](https://github.com/LC9999216)** ([PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)), **[@zaneS085](https://github.com/zaneS085)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Minggle](https://github.com/Minggle)** ([PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)), **[@Evander-8](https://github.com/Evander-8)** ([PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)), **[@lilicocon](https://github.com/lilicocon)** ([PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)), **[@Radiummm](https://github.com/Radiummm)** ([PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)), **[@ltppp](https://github.com/ltppp)** ([PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)), **[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)** ([PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)), **[@specific-person](https://github.com/specific-person)** ([PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)), **[@Viel0320](https://github.com/Viel0320)** ([PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)) oraz **[@Uki1206](https://github.com/Uki1206)** ([PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)).
- **Współtwórcy PR z cyklu v0.9.4**: Podziękowania dla **[@YL1N](https://github.com/YL1N)** ([PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)), **[@c30w](https://github.com/c30w)** ([PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)), **[@molo-wzq](https://github.com/molo-wzq)** ([PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)), **[@xavix-bit](https://github.com/xavix-bit)** ([PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)), **[@shingoxy](https://github.com/shingoxy)** ([PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)), **[@nanyeglm](https://github.com/nanyeglm)** ([PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)), **[@NearCai](https://github.com/NearCai)** ([PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)), **[@Suzukitakeko](https://github.com/Suzukitakeko)** ([PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)), **[@fanglaosi](https://github.com/fanglaosi)** ([PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)), **[@deity6](https://github.com/deity6)** ([PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)), **[@lzk1999](https://github.com/lzk1999)** ([PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)) oraz **[@Boyi-Yu](https://github.com/Boyi-Yu)** ([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Źródło nadrzędne lokalizacji interfejsu klienta**: Chińskie tłumaczenie interfejsu Antigravity bazuje na [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (Release `v2.34.0`) — podziękowania dla aabbWei oraz współtwórców antigravity-cn-community. Informacje o licencji i prawach autorskich znajdują się w [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

### 👥 Ściana awatarów współtwórców (Contributor Avatars)

Uporządkowano według kolejności pierwszego zgłoszonego PR. Kliknij awatar, aby przejść do odpowiedniego profilu GitHub.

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

## Autor

[ELVISCHEN](https://github.com/elviscjn-cjn).
