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
    <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <b>Norsk bokmål</b>
  </sub>
</p>

<h2 align="center">Full oversikt over hvert kontekstvindu, hver token og hver kvote i Antigravity.</h2>

<p align="center">
  Innebygd kontekstovervåking, kvoteoversikt for modeller, hastighetsmålinger, bruksstatistikk og innstillingsutvidelser for Antigravity-skrivebordsklienten.<br />
  Null eksterne avhengigheter. Støtter både varig installasjon og ikke-destruktiv kjøretidsinjeksjon uten endringer på disk.
</p>

<h3 align="center">
  <a href="#-hurtigstart-quick-start"><ins>Hurtigstart</ins></a>
  &nbsp;·&nbsp;
  <a href="#-ettklikksinstallasjon-for-ai-agenter-for-ai-agents"><ins>AI-ettklikksinstallasjon</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Last ned Release →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/hero.webp" alt="Detaljert oversikt over kontekst og tokenbruk i Antigravity Context Viewer" width="960" />
</p>

## Hovedfunksjoner (Features)

<table>
<tr>
<td width="46%" valign="middle">

### Øktpanel og kontekstbudsjett per modell

Inspiser tokensammensetning, ventetid, trender og kjøringsspor på ett sted med forhåndsdefinerte eller tilpassede oppsett. Konfigurer kontekstbudsjetter per modell, skill tydelig mellom lagrede målverdier og aktive servergrenser, og følg kontekstkomprimering i en egen visning.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-context.webp" alt="Øktpanel, kontekstbudsjett per modell og komprimeringsfremdrift" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Bruksoversikt, kvotepanel og hastighetsmålinger

Følg skrivebords- og CLI-bruk totalt, i dag, denne måneden og i år med et 5-trinns aktivitetskart og egendefinerte farger per nivå. Overvåk sanntidskvoter for 5-timers- og ukevinduer med nedtelling til tilbakestilling direkte i topplinjen og panelet, og sammenlign utdatahastighet (tok/s) og tid til første token (TTFT) mellom modeller fra lokal historikk.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-usage-quota.webp" alt="Bruksoversikt, modellkvotepanel og hastighetssammenligning" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Modellanalyse, referansekostnad og hurtigbufferbesparelser

Bryt ned nye inndata, lesinger fra hurtigbuffer og treffprosent per modell. Regn om registrert bruk til estimert API-referansekostnad ved siden av abonnementsprisen (kun som referanse, påvirker ikke faktisk fakturering), og gjennomgå sanntidsforespørsler samt besparelser fra gjenbruk av hurtigbuffer linje for linje.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-analytics-cost.webp?v=2" alt="Modellanalyse, API-referansekostnad, sanntidsforespørsler og hurtigbufferbesparelser" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Månedlige bruksvisualiseringer

Tre innebygde visninger – daglig puls, ukentlig kurvefordeling og månedlig syklusskive – lar deg sammenligne daglige svingninger, ukentlig arbeidsrytme og månedlige brukstopper på én skjerm.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-monthly-charts.webp?v=2" alt="Daglig puls, ukentlig kurvefordeling og månedlig syklusskive" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Omgivelsesglød, radialmeny og raskere samtaler

Tilpass skrivefeltet med en 4-fargers omgivelsesglød og åpne en radial hurtigmeny fra ringen i topplinjen. Bruk «Forgren til ny samtale» på ethvert svar for å utforske en ny retning uten å miste kontekst, og trykk `Tab` i skrivefeltet for å godta forslag til neste ledetekst.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-interactions.webp?v=2" alt="4-fargers glød rundt skrivefelt, radial hurtigmeny, samtaleavgrening og Tab-fullføring" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Innebygd innstillingssenter og flerkontokontroll

Innstillingspaneler integreres direkte i Antigravitys eget sidefelt: utseende og språk, topplinje og statuspiller, bunnlinje og svarstatistikk, kvoteadministrasjon for flere kontoer, komprimerings- og svarregler, lokal proxy uten TUN samt oppdateringsgjenoppretting og diagnostikk.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/feature-settings.webp?v=2" alt="Innebygd innstillingsmeny, språk, topplinje, flerkontoadministrasjon, komprimeringsregler og lokal proxy" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>Vis fullstendig grensesnittoversikt</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/en/overview-grid.webp?v=2" alt="Full grensesnittoversikt for Antigravity Context Viewer" width="100%" />
</p>
</details>

---

## Virkeområde, plattformstøtte og grensesnittspråk

- **Grenser for kontekst og proxy**: Faktisk kontekstkapasitet avhenger av modell-, klient- og servergrenser – ikke alle modeller kan utvides ubegrenset. Modellinnstillinger angir kun kontekstbudsjetter og bytter ikke aktiv samtalemodell. Proxy-modusen uten TUN ruter gjennom din egen lokale proxy og er ikke en gratis nettverkstjeneste.
- **21 innebygde panelspråk**: Inkluderer **21 grensesnittspråk** (简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Italiano, Русский, Українська, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, Türkçe, Nederlands, Polski, Norsk bokmål) med øyeblikkelig bytte og varig lagring på tvers av alle faner, diagrammer, kostnadsoversikter og innstillingsvisninger (`src/renderer/i18n.js`).
- **Klientlokalisering og lisensattribusjon**: Skrivebordsklientens eget grensesnitt kan veksle mellom **forenklet kinesisk** og **original engelsk**. Klientoversettelsen bygger på [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization), med takk til aabbWei og bidragsyterne i antigravity-cn-community. Se [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) for full MIT-lisens og opphavsrettsmerknader.

<details>
<summary><b>macOS-signaturbeskyttelse og ikke-destruktiv kjøretidsmodus</b></summary>

- **macOS `ElectronAsarIntegrity` og appsignering**: `node cli.js check` forhåndssjekker kodesignaturer og ASAR-integritet. For `.app`-pakker med `ElectronAsarIntegrity` eller utgiversignatur blokkerer `install` og `recover` diskendringer som standard og anbefaler ikke-destruktiv **`node cli.js watch`**, slik at den offisielle signaturen forblir urørt.
- **macOS enkel Dock-ikon + LaunchAgent-modus**: Kjør `node cli.js launcher:remove` og aktiver bakgrunnsagenten med `node cli.js autostart:enable --live-only --no-launch --relaunch --keep-alive --force` for å beholde kun det offisielle `Antigravity`-ikonet i Dock.

</details>

---

## 🤖 Ettklikksinstallasjon for AI-agenter (For AI Agents)

Hvis du lar en AI-assistent installere dette arkivet, kan du skrive: **«Les `AGENTS.md` eller `README.md` i dette arkivet og installer denne kontekstviseren og tokenoversikten for meg.»**

AI-agenten trenger kun å kjøre følgende kommandoer i rotmappen for en varig installasjon (**full omstart av klienten kreves ved oppdatering av hovedprosess, preload eller nye bakgrunnsmoduler**):

```bash
# 1. Oppdater ASAR varig og installer alle tilleggsmoduler
node cli.js install

# 2. Avslutt alle Antigravity-vinduer helt (inkludert «Avslutt» fra systemstatusfeltet) og åpne klienten på nytt

# 3. Kontroller installasjon og modulstatus etter omstart
node cli.js status
```

> [!IMPORTANT] **Kjørings- og verifiseringsgrenser for AI-agenter (se [`AGENTS.md`](../../AGENTS.md))**:
> - **Null eksterne avhengigheter**: Bruker den innebygde ASAR-motoren i ren Node.js ([`asar-engine.js`](../../asar-engine.js)); `npm install` er ikke nødvendig.
> - **Omfang av `node cli.js live`**: Ikke-destruktiv CDP-hurtiginjeksjon (og hurtigtilkoblingen under installasjon) **laster kun frontend-visningslaget for å inspisere grensesnittoppsett og rendrede tekster**. Den kan ikke oppdatere kjørende hovedprosesskroker (`meter-main.js`), preload-broer (`preload`) eller nye bakgrunnsmoduler (`meter-enhance.js`). Behandle aldri `live`-injeksjon som fullstendig oppgraderingsverifisering.
> - **Ikke tvangsavslutt vertsprosessen inne fra en samtaleøkt**: Avslutt aldri `Antigravity.exe` fra en aktiv Antigravity-økt; la brukeren lukke og starte klienten manuelt etter varig installasjon før `status` kontrolleres.
> - **Grenser for lokalisering og kontekst**: Installereren verifiserer SHA-256-kontrollsummer for uendrede filer for å oppdage utilsiktede endringer fra andre oppdateringer. Visning av et oppdatert budsjett eller lastet oppdatering beviser ikke at en reell ekstra lang forespørsel blir godtatt av serveren.

---

## 🚀 Hurtigstart (Quick Start)

### Metode 1: Ettklikksskript (for vanlig manuell bruk)

- **Windows**:
  - Installer / Oppdater: dobbeltklikk på [`install.bat`](../../install.bat)
  - Avinstaller / Gjenopprett: dobbeltklikk på [`uninstall.bat`](../../uninstall.bat)
- **macOS / Linux**:
  - Installer / Oppdater: `./install.sh`
  - Avinstaller / Gjenopprett: `./uninstall.sh`

### Metode 2: CLI-kommandolinje

```bash
# 1. Forhåndssjekk av miljø (oppdager Node, Antigravity-bane, CDP-port og Python automatisk)
node cli.js check

# 2. Installer med én kommando (varig ASAR-installasjon + umiddelbar CDP-tilkobling til kjørende vindu)
node cli.js install

# 3. Kun ikke-destruktiv CDP-injeksjon for kjørende vindu (starter automatisk med feilsøkingsport hvis lukket; ekstern terminal støtter --relaunch på v2.33.0+ hvis allerede åpen uten feilsøkingsport)
node cli.js live
node cli.js live --relaunch

# 3b. Ikke-destruktiv bakgrunnsovervåking (anbefalt på macOS; bevarer offisiell signatur; kobler automatisk til på nytt ved ny innlasting og avsluttes når klienten lukkes)
#     Hvis chinese:enable --live er aktivert (eller --chinese sendes én gang), injiseres forenklet kinesisk grensesnitt automatisk via lokal CDP (inkludert innebygde plugin://-underrammer)
node cli.js watch
node cli.js watch --chinese
node cli.js stop-watch

# 3d. Aktiver/deaktiver ikke-destruktiv klientoversettelse til forenklet kinesisk (bruker CDP-kjøretidsmodus under macOS-signaturbeskyttelse uten å endre app.asar)
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. Se etter og last ned ikke-destruktive oppdateringer; watch plukker opp den verifiserte nye versjonen
node cli.js update --check-only
node cli.js update

# 4. Vis installasjonsstatus og kontekstbruk i sanntid
node cli.js status

# 5. Gjenopprett original app.asar tapsfritt fra sikkerhetskopi
node cli.js restore

# 6. Installer til en egendefinert klientbane (legg til --pure-meter-only ved sameksistens med egendefinerte bygg/andre oppdateringer for å injisere ren telemetri uten proxy- og lokaliseringskroker)
node cli.js install --path "<path-to-app.asar>"
node cli.js install --path "<path-to-app.asar>" --pure-meter-only

# 7. Vis / bruk / gjenopprett systemutvidelser (prompt-nivå, kinesiske titler, klientspråk, merkevarevisning)
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

Hvis `cli.js` i en eldre tilleggsmappe ikke gjenkjenner `update`, last ned en utgivelsespakke som inneholder kommandoen fra [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), pakk den ut i en ny mappe og kjør `node cli.js watch` derfra. Tilleggsoppdateringer er uavhengige av Antigravity-klientoppdateringer. Hvis en macOS-signatur allerede er skadet, installer den offisielle klienten på nytt og bekreft at planlagte oppgaver kjører normalt før du bruker `watch`.

### Metode 3: VS Code-utvidelse (.vsix)

Foreløpig er bare **Visual Studio Code** testet og verifisert.

- **Installer fra utgivelse**: Last ned `antigravity-context-viewer_<version>.vsix` fra [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), og kjør deretter:
  ```bash
  code --install-extension antigravity-context-viewer_<version>.vsix
  ```
  Eller velg **Install from VSIX...** fra menyen i Extensions-visningen i VS Code.
- **Bygg fra kildekode**:
  ```bash
  node scripts/build-renderer.js
  node scripts/build-vscode.js
  ```
  Den pakkede `.vsix`-filen skrives til `dist/vscode/`.
- **Funksjonsgrenser**:
  - Gir en indikator i VS Code-statuslinjen, sidefeltvisning i aktivitetsfeltet og et komplett oversiktspanel i en redigeringsfane for kontekstbruk, tokenhistorikk og modellkvoter, med øktisolering per arbeidsområde på tvers av vinduer, 21 grensesnittspråk og direkte åpning av lokale minnefiler, ferdigheter og MCP-instruksjoner i VS Code etter element-ID.
  - Sanntidstelemetri for økt og kvote krever en kjørende lokal Antigravity-tjeneste; når tilkoblingen mangler eller ingen økt samsvarer med gjeldende arbeidsområde, forblir lokale kontekstfiler tilgjengelige.
  - Funksjoner som kun gjelder skrivebordsklienten (endring av `app.asar`, lokalisering av skrivebordsklienten, automatisk kontobytte i bakgrunnen, lokal proxy uten TUN, kjerneforbedringer for systemprompt og opplåsing av kontekstlengde) er skjult og deaktivert i VS Code.

---

## 🧪 Automatiske tester (Testing)

```bash
npm test
```

Testene dekker tokendeduplisering, håndtering av overskridelse på serversiden, øktbytte, lagringsfeil, proxykonfigurasjon, abonnementsinnstillinger, flerspråklig integritet og tilstanden i visningslaget. Tester for vedleggsskanning kan kjøres separat via `python -m unittest attachment_scan_test.py`. Automatiserte tester erstatter ikke reell installasjon og grensesnittverifisering inne i vertsklienten.

---

## 🛡️ Sikkerhet og åpenhet rundt `cli-window-helper` (Security & Transparency)

- **Formål**: Den valgfrie hjelpefilen `scripts/cli-window-helper.exe` på Windows (eneste kildekode: [scripts/cli-window-helper.cs](../../scripts/cli-window-helper.cs)) brukes kun til å sentrere og gi fokus til det nye konsollvinduet når `agy` CLI startes fra panelet. Den inneholder ingen nettverkslogikk, varig bakgrunnsprosess eller telemetri.
- **Sporbar kildebygging**: Forhåndskompilerte `.exe`-filer spores ikke i Git. Filen kompileres direkte fra `scripts/cli-window-helper.cs` via Windows' innebygde `csc.exe` med SHA-256-kontroll. Hvis filen fjernes eller blokkeres av sikkerhetsprogramvare, faller `meter-cli-launcher.js` automatisk tilbake til standard `cmd.exe /d /k` uten funksjonstap.

---

## Forfatter

[ELVISCHEN](https://github.com/elviscjn-cjn).
