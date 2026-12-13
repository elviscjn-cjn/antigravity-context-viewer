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
    <a href="../../README.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="../../README.en.md">English</a> · <a href="../../README.ja.md">日本語</a> · <a href="../../README.ko.md">한국어</a> · <a href="../../README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <b>Italiano</b><br />
    <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Tieni sotto controllo ogni contesto e ogni token in Antigravity.</h2>

<p align="center">
  Arricchisce il client desktop Antigravity con monitoraggio del contesto, dashboard delle quote, confronto della velocità dei modelli, statistiche d'uso storiche e impostazioni integrate nativamente.<br />
  Pronto all'uso, zero dipendenze esterne, supporto completo per l'installazione persistente e l'esecuzione senza modifiche su disco.
</p>

<h3 align="center">
  <a href="#-avvio-rapido-quick-start"><ins>Installazione rapida</ins></a>
  &nbsp;·&nbsp;
  <a href="#-installazione-in-un-comando-per-agenti-ia-for-ai-agents"><ins>Installazione IA in 1 clic</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Scarica la Release →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/it/hero.webp" alt="Panoramica dettagliata di contesto e utilizzo di Antigravity Context Viewer" width="960" />
</p>

## Funzionalità principali (Features)

<table>
<tr>
<td width="46%" valign="middle">

### Pannello sessione e contesto per modello

Organizza in layout predefiniti o personalizzati la composizione dei token, la latenza, i trend e la traccia di esecuzione. Salva un budget di contesto per singolo modello, distingui chiaramente la preferenza salvata dal limite effettivo lato server e segui la compressione del contesto in una scheda dedicata.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/it/feature-context.webp" alt="Anteprima del Pannello sessione, delle impostazioni di contesto per modello e della compressione" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Utilizzo personale, quote e confronto velocità

Consulta l'utilizzo Desktop e CLI per totale, oggi, mese e anno, con una mappa di calore a 5 livelli personalizzabile cella per cella. Barra superiore e dashboard mostrano in tempo reale la quota residua su 5 ore e settimanale dei pool condivisi con conto alla rovescia del reset, confrontando velocità di generazione (`tok/s`) e tempo al primo token (`TTFT`) sulla base della cronologia locale.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/it/feature-usage-quota.webp" alt="Anteprima dell'utilizzo personale, della dashboard quote e del confronto velocità" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Analisi per modello, costo stimato e risparmio cache

Analizza per modello i nuovi input, le letture da cache e il tasso di hit. Stima il costo API equivalente per confrontarlo con il tuo abbonamento (puramente indicativo, non rappresenta un addebito reale) e ispeziona richiesta per richiesta il risparmio garantito dalla cache.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/it/feature-analytics-cost.webp?v=2" alt="Anteprima dell'analisi per modello, del costo API stimato, delle richieste in tempo reale e della cache" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Visualizzazione dei trend mensili

Tre grafici mensili integrati: profilo di attività giornaliera, grafico di distribuzione settimanale (ridgeline) e quadrante ciclico mensile. Confronta in un colpo d'occhio le variazioni quotidiane, il ritmo settimanale e i picchi di consumo del mese.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/it/feature-monthly-charts.webp?v=2" alt="Anteprima dei grafici mensili: profilo giornaliero, distribuzione settimanale e quadrante ciclico" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Alone luminoso, menu radiale e chat più fluide

Personalizza l'alone luminoso ambiente a quattro colori attorno al campo di input e apri un menu rapido radiale dall'anello nella barra superiore. Crea un nuovo ramo di conversazione da qualsiasi risposta mantenendo il contesto, e premi `Tab` per accettare il suggerimento della frase successiva.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/it/feature-interactions.webp?v=2" alt="Anteprima dell'alone luminoso a quattro colori, del menu rapido radiale, della ramificazione chat e del suggerimento di input" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Impostazioni native e gestione multi-account

9 categorie di impostazioni integrate direttamente nel menu nativo di Antigravity: aspetto e lingue, barra superiore a 5 slot e capsule, barra inferiore e statistiche di risposta, gestione quote multi-account, regole di compressione e risposta, proxy locale senza TUN, oltre a ripristino post-aggiornamento e diagnostica.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/it/feature-settings.webp?v=2" alt="Anteprima delle impostazioni native, aspetto, capsule, gestione multi-account, compressione e proxy" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>Espandi per visualizzare la panoramica completa dell'interfaccia</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/it/overview-grid.webp?v=2" alt="Panoramica completa delle interfacce di Antigravity Context Viewer" width="100%" />
</p>
</details>

---

## Limiti d'uso, compatibilità e lingue dell'interfaccia

- **Limiti di contesto e proxy**: L'effetto reale delle impostazioni di contesto dipende dai vincoli di modello, client e server — non tutti i modelli possono essere estesi all'infinito. L'elenco modelli definisce il budget di contesto e non sostituisce la selezione del modello attivo nella chat. La modalità senza TUN richiede un proxy locale funzionante e non è un servizio di rete gratuito.
- **21 lingue integrate**: Il pannello integra **21 lingue di interfaccia** (简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Italiano, Русский, Українська, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, Türkçe, Nederlands, Polski, Norsk bokmål) con cambio istantaneo e salvataggio persistente su tutte le schede, i grafici, le stime dei costi e le impostazioni (`src/renderer/i18n.js`).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Localizzazione cinese del client e licenza**: L'interfaccia del client desktop consente di passare tra **cinese semplificato** e **inglese originale**. La traduzione cinese di Antigravity si basa su [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (pacchetto locale Release `v2.34.0`) — grazie a aabbWei e ai contributori di antigravity-cn-community. La licenza MIT completa e le note di copyright sono in [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md). Poiché il repository esterno `qqxpee/antigravity2-cn` non dichiara una licenza open source, questa versione non include un dizionario cinese tradizionale per il client; tale opzione si applica solo al pannello del plugin.

<details>
<summary><b>Protezione della firma macOS e limiti della traduzione runtime senza modifiche su disco</b></summary>

La verifica su hardware reale è stata eseguita principalmente sul client desktop Windows. Ecco i limiti di compatibilità e integrità su macOS:

- **Ancora di caricamento finestra 2.34.0 (`loadHubWindowUrl`)**: Adattata e verificata tramite suite di test automatizzati multipiattaforma (installazione, aggiornamento, ripristino).
- **macOS `ElectronAsarIntegrity` e firma del bundle `.app`**: `node cli.js check` controlla preventivamente firma e integrità ASAR. Sui pacchetti `.app` con `ElectronAsarIntegrity` attivo o firmati dall'editore, `install` e `recover` bloccano per impostazione predefinita la scrittura su disco e raccomandano **`node cli.js watch`**. Modificare `app.asar` compromette la verifica della firma e può impedire l'avvio del client o del `language_server` delle attività pianificate.
- **Limiti della traduzione runtime CDP senza modifiche su disco**: La localizzazione attivata tramite `watch` / `live --chinese` / `chinese:enable --live` o l'interruttore Context Viewer opera interamente nel livello di rendering CDP in loopback locale, senza toccare `app.asar` né `language_server`. Per impostazione predefinita agisce solo sulla finestra principale e sui subframe `plugin://` integrati in whitelist (senza influire su plugin UI di terze parti del Marketplace o MCP App personalizzate). **I menu nativi Electron (File/Edit/View), il menu nella barra di sistema e le finestre di dialogo native del sistema operativo** non possono essere tradotti via CDP. Dopo la disattivazione, ricarica (`Cmd/Ctrl+R`) o riavvia la finestra per ripristinare il DOM inglese originale. Per rimuovere tutto in modo pulito: `node cli.js chinese:disable --live && node cli.js stop-watch && node cli.js autostart:disable` — la firma ufficiale resta intatta.
- **Hardware non coperto**: Non essendo disponibile un Mac fisico durante questa build, l'avvio a freddo su macOS, il comportamento Keychain/TCC e la modalità `watch` su hardware reale attendono ancora conferma dalla community. Il supporto dedicato all'IDE è in fase di pianificazione.

</details>

---

## 🤖 Installazione in un comando per agenti IA (For AI Agents)

Se affidi l'installazione di questo repository a un assistente IA, digli semplicemente: **"Leggi `AGENTS.md` o `README.md` in questo repository e installami questo visualizzatore di contesto e dashboard dei token"**.

L'agente IA deve solo eseguire i comandi seguenti nella root del repository per l'installazione persistente. **In caso di aggiornamento del processo principale, del preload o di nuovi moduli è obbligatorio riavviare completamente il client**:

```bash
# 1. Scrivere in modo persistente ASAR e tutti i moduli del plugin
node cli.js install

# 2. Chiudere completamente tutte le finestre di Antigravity (incluso "Esci" dall'icona nella barra di sistema) e riaprire

# 3. Verificare l'installazione e lo stato dei moduli dopo il riavvio
node cli.js status
```

> [!IMPORTANT] **Regole di esecuzione e verifica per agenti IA (vedi [`AGENTS.md`](../../AGENTS.md))**:
> - **Zero dipendenze esterne**: Include un motore nativo Node.js di estrazione/impacchettamento ASAR ([`asar-engine.js`](../../asar-engine.js)); non serve eseguire `npm install`.
> - **Ambito di verifica di `node cli.js live`**: L'iniezione a caldo CDP senza modifica del disco (così come l'aggancio a caldo dell'installer) **carica solo il livello di rendering front-end per controllare layout UI e testi statici/renderizzati**. Non aggiorna gli hook del processo principale (`meter-main.js`), i bridge `preload` né i nuovi moduli in background (`meter-enhance.js`) di un processo già avviato; non considerare mai `live` come verifica completa di un aggiornamento.
> - **Non terminare forzatamente il processo host dalla sessione**: Quando operi all'interno di una sessione Antigravity, non chiudere né terminare `Antigravity.exe`. Dopo l'installazione persistente, l'utente deve uscire completamente e riavviare il client manualmente prima di controllare `status`.
> - **Limiti di localizzazione e contesto**: L'installer verifica lo SHA-256 dei file non modificati per rilevare alterazioni accidentali di altre patch. La variazione del budget visualizzato o il caricamento di una patch non garantisce che richieste molto lunghe siano effettivamente accettate dal server.

---

## 🚀 Avvio rapido (Quick Start)

### Metodo 1: Script in un clic (ideale per l'installazione manuale quotidiana)

- **Windows**:
  - Installa / Aggiorna: fai doppio clic su [`install.bat`](../../install.bat)
  - Disinstalla / Ripristina: fai doppio clic su [`uninstall.bat`](../../uninstall.bat)
- **macOS / Linux**:
  - Installa / Aggiorna: `./install.sh`
  - Disinstalla / Ripristina: `./uninstall.sh`

### Metodo 2: Gestore CLI

```bash
# 1. Pre-controllo dell'ambiente (rileva automaticamente Node, percorso di Antigravity, porta CDP e Python)
node cli.js check

# 2. Installazione in un clic (iniezione ASAR persistente + attivazione a caldo CDP immediata sulla finestra aperta)
node cli.js install

# 3. Aggancio a caldo CDP senza modifica del disco solo sulla finestra attiva (avvia con porta di debug se chiuso; su v2.33.0+ un terminale esterno supporta --relaunch)
node cli.js live
node cli.js live --relaunch

# 3b. Modalità daemon in background senza modifica del disco (consigliata su macOS, preserva la firma ufficiale; si riaggancia al ricaricamento e si chiude all'uscita)
#     Se chinese:enable --live è attivo (o con --chinese), inietta automaticamente l'interfaccia in cinese semplificato via CDP locale (inclusi subframe plugin://)
node cli.js watch
node cli.js watch --chinese
node cli.js stop-watch

# 3d. Attiva/disattiva il cinese semplificato senza modificare app.asar (usa automaticamente la modalità runtime CDP con protezione firma macOS)
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. Controlla e scarica aggiornamenti senza modifica del disco; watch prende in carico la nuova versione validata
node cli.js update --check-only
node cli.js update

# 4. Visualizza lo stato attuale dell'installazione e l'utilizzo del contesto in tempo reale
node cli.js status

# 5. Ripristina senza perdite il file app.asar originale precedente all'installazione
node cli.js restore

# 6. Installa specificando un percorso personalizzato del client
node cli.js install --path "<path-to-app.asar>"

# 7. Visualizza / applica / ripristina i miglioramenti di sistema (livello prompt, titolo cinese, lingua client e visualizzazione brand)
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

Se un vecchio `cli.js` non riconosce `update`, scarica il pacchetto contenente questo comando da [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), estrailo in una nuova cartella ed esegui `node cli.js watch` da lì. Gli aggiornamenti del plugin sono indipendenti dagli aggiornamenti del client Antigravity. Se la firma macOS è già danneggiata, reinstalla prima il client ufficiale e verifica che le attività pianificate funzionino prima di usare `watch`.

---

## 🧪 Test automatizzati (Testing)

```bash
npm test
```

I test coprono deduplicazione dei token, superamento dei limiti lato server, cambio di sessione, errori di archiviazione, configurazione proxy, impostazioni di abbonamento e stato del livello di rendering. I test dello scanner allegati possono essere eseguiti separatamente con `python -m unittest attachment_scan_test.py`. I test automatizzati non sostituiscono la verifica dell'installazione e dell'interfaccia nel client host.

---

## 📁 Struttura del repository (Repository Structure)

```text
antigravity-context-viewer/
├── assets/                                 # Icone del brand e media promozionali animati
│   ├── icon-dark.png / icon-light.png      # Icone adattive per tema scuro/chiaro
│   └── promo/                              # Immagine Hero del README e 6 demo Animated WebP
├── asar-engine.js                          # Motore ASAR puro Node.js senza dipendenze esterne
├── cli.js                                  # Interfaccia CLI unificata (install / live / watch / status / check / restore / enhance*)
├── install.js                              # Orchestratore di iniezione ASAR e aggancio a caldo runtime
├── restore.js                              # Orchestratore di verifica backup e ripristino senza perdite
├── meter-main.js                           # Hook finestra del processo principale Electron e canali IPC in sola lettura
├── meter-core.js                           # Motore di stima contesto, conteggio token e tokenizzazione
├── meter-context-unlock.js                 # Motore di riscrittura modalità lunghezza contesto Desktop/CLI e ripristino sicuro
├── meter-enhance.js                        # Motore livelli prompt di sistema 0~4, anti-allucinazione e sostituzione isometrica dei titoli
├── i18n/                                   # Dizionario cinese semplificato del client e runtime (zh-CN.json / i18n-runtime.js)
├── unlock/                                 # Strumenti e documentazione multipiattaforma PR #3 (language-server & agy-cli)
├── meter-renderer.js                       # Artefatto compilato del livello di rendering
├── src/renderer/                           # Codice sorgente del livello di rendering
├── scripts/                                # Script di build, pacchettizzazione release e benchmark
├── meter-collector.js                      # Collettore di lettura archivi sessioni locali ed estrazione allegati
├── attachment_scan.py                      # Script core di analisi in sola lettura degli allegati (Office / PDF / Code)
├── AGENTS.md                               # Guida all'installazione e verifica in un clic per agenti IA
├── install.bat / install.sh                # Script di ingresso per l'installazione in un clic
└── uninstall.bat / .sh                     # Script di ingresso per disinstallazione e ripristino
```

---

## 🛡️ Sicurezza e utilità nativa di finestra (Security & Transparency)

- **Scopo**: Il componente opzionale `scripts/cli-window-helper.exe` nel pacchetto Windows (unica sorgente: [scripts/cli-window-helper.cs](../../scripts/cli-window-helper.cs)) serve esclusivamente a individuare la nuova finestra console all'avvio in un clic di `agy` CLI dal popup del plugin, centrarla sull'area di lavoro corrente e portarla in primo piano. Non contiene alcuna logica di rete, persistenza o permanenza in background.
- **Origine di build tracciabile (zero binari precompilati in Git)**: Il binario precompilato `scripts/cli-window-helper.exe` è stato rimosso dal tracciamento Git. Il binario distribuito viene compilato al volo da `scripts/cli-window-helper.cs` con verifica SHA-256 solo tramite uno di questi due percorsi:
  1. GitHub Actions (`.github/workflows/release.yml`) compila al volo sul runner `windows-latest` con `.NET Framework 4.0`, genera il file `.sha256` e verifica la corrispondenza tra job prima di includerlo nello ZIP Windows;
  2. Eseguendo localmente `node scripts/package-release.js` o `node cli.js install` dall'albero sorgente, viene invocato direttamente il `csc.exe` locale per compilare nella directory temporanea di sistema (senza scrivere nell'albero di lavoro né riutilizzare `.exe` residui).
- **Toolchain e ricompilazione manuale**: Compilato con `.NET Framework 4.0` integrato in Windows; puoi verificare il sorgente e ricompilare localmente in qualsiasi momento:
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **Nota sui rilevamenti antivirus**: Trattandosi di un binario ausiliario nativo non firmato digitalmente di circa 15 KB che richiama `keybd_event`, `AttachThreadInput`, `AllowSetForegroundWindow`, `CreateToolhelp32Snapshot` e `Process.Start("cmd.exe")`, alcuni motori antivirus possono segnalare un avviso euristico (nota: la compilazione in CI garantisce la tracciabilità della build, ma **non garantisce che tutti i motori antivirus smettano di generare avvisi**).
- **Fallback opzionale senza disattivare l'antivirus**: Se non desideri mantenere alcun `.exe` o se viene bloccato dal software di sicurezza, non serve disattivare l'antivirus né acquistare un certificato: elimina semplicemente `cli-window-helper.exe` (`scripts/cli-window-helper.exe` oppure `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`). Quando `meter-cli-launcher.js` rileva l'assenza o l'errore dell'helper, passa automaticamente all'avvio diretto della console standard di Windows `cmd.exe /d /k`; avvio e utilizzo della CLI restano pienamente operativi (viene solo disattivato il centraggio automatico o il focus forzato della finestra).

---

## 🤝 Community, riconoscimenti e supporto (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**: Questo progetto sostiene e riconosce la community LINUX DO; discussioni e contributi sono sempre benvenuti.
- **Approccio originale di sblocco del contesto**: Grazie a **Linux.do @23375** per l'analisi del limite di lunghezza del contesto e l'approccio di patch (<https://linux.do/t/topic/3117832>).
- **PR #3 (Sblocco contesto multimodale & toolchain agy CLI)**: Grazie a **[@anyu0804](https://github.com/anyu0804)** per le modalità `ORIG / CONST / DYN`, l'analisi del gate di override sperimentale, l'allineamento di `cli_serializer_max_ctx` e gli strumenti/documentazione multipiattaforma `unlock/`.
- **PR #4 (Centro miglioramenti di sistema & prompt anti-allucinazione)**: Grazie a **[@Jia131313](https://github.com/Jia131313)** per i livelli `0~4` di riduzione del prompt di sistema, i vincoli anti-allucinazione, i titoli di sessione in cinese, la visualizzazione brand e i profili consigliati.
- **PR #7 / #12 (Anello quota residua per modello, doppia finestra & protezione tema/Opt-in)**: Grazie a **[@Azreal2021](https://github.com/Azreal2021)** e **[@Andrew-liu](https://github.com/Andrew-liu)**.
- **PR #9 (Prezzi modelli 2.31+, abbinamento pool condivisi & sincronizzazione in tempo reale del registro a tre fonti)**: Grazie a **[@MoiraToki](https://github.com/MoiraToki)**.
- **PR #11 (Lettura sicura del gate di configurazione i18n nel Preload in sandbox)**: Grazie a **[@yinshengphy](https://github.com/yinshengphy)**.
- **PR #13 (Ancoraggio dinamico del popover & apertura senza sfarfallio)**: Grazie a **[@nocoo](https://github.com/nocoo)**.
- **PR #14 (Riferimento di valutazione per l'adattamento a macOS)**: Grazie a **[@nokiy](https://github.com/nokiy)**.
- **Issue #17 (Tracciabilità VirusTotal di `cli-window-helper`, trasparenza documentale & build da sorgente su CI Windows)**: Grazie a **[@riandycandra](https://github.com/riandycandra)**.
- **PR #21 (Rifinitura della traduzione in cinese tradizionale del pannello)**: Grazie a **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**.
- **Issue #22 (Fallback ufficiale Atom/Web per aggiornamenti in caso di rate limit della GitHub API)**: Grazie a **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**.
- **Contributori di codice integrato nella v0.9.0**: Grazie a **[@Tswatery](https://github.com/Tswatery)** ([PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)), **[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)** ([PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)) e **[@yuanyang749](https://github.com/yuanyang749)** ([PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)).
- **Contributori di soluzioni adottate e compatibilità nella v0.9.0**: Grazie a **[@JYPYYy](https://github.com/JYPYYy)** ([PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)), **[@Nymph-Beta](https://github.com/Nymph-Beta)** ([Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)), **[@Staaaying](https://github.com/Staaaying)** ([PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)), **[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)** ([PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)), **[@Fengsuid](https://github.com/Fengsuid)** ([PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)), **[@1-pluto1](https://github.com/1-pluto1)** ([PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)), **[@lllhhhh](https://github.com/lllhhhh)** ([PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)), **[@unie774](https://github.com/unie774)** ([PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)), **[@XiangZheng2283](https://github.com/XiangZheng2283)** ([Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)), **[@BetterThanAny](https://github.com/BetterThanAny)** ([Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)), **[@jinyue806](https://github.com/jinyue806)** ([Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)), **[@Jeffgithub0029](https://github.com/Jeffgithub0029)** ([Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)), **[@x1051445024](https://github.com/x1051445024)** ([PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)), **[@Hirasawa8](https://github.com/Hirasawa8)** ([PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)), **[@shixin08052](https://github.com/shixin08052)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Xuhang0607](https://github.com/Xuhang0607)** ([PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)), **[@Jemiking](https://github.com/Jemiking)** ([PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)), **[@awu5425](https://github.com/awu5425)** ([PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)) e **[@MoiraToki](https://github.com/MoiraToki)** ([PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)).
- **Crediti integrativi dei primi contributori PR**: Grazie a **[@Lopution](https://github.com/Lopution)** ([PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)), **[@huron09280](https://github.com/huron09280)** ([PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)), **[@kyrie21z](https://github.com/kyrie21z)** ([PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)), **[@startips](https://github.com/startips)** ([PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)), **[@LC9999216](https://github.com/LC9999216)** ([PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)), **[@zaneS085](https://github.com/zaneS085)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Minggle](https://github.com/Minggle)** ([PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)), **[@Evander-8](https://github.com/Evander-8)** ([PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)), **[@lilicocon](https://github.com/lilicocon)** ([PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)), **[@Radiummm](https://github.com/Radiummm)** ([PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)), **[@ltppp](https://github.com/ltppp)** ([PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)), **[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)** ([PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)), **[@specific-person](https://github.com/specific-person)** ([PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)), **[@Viel0320](https://github.com/Viel0320)** ([PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)) e **[@Uki1206](https://github.com/Uki1206)** ([PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)).
- **Contributori PR del ciclo v0.9.4**: Grazie a **[@YL1N](https://github.com/YL1N)** ([PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)), **[@c30w](https://github.com/c30w)** ([PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)), **[@molo-wzq](https://github.com/molo-wzq)** ([PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)), **[@xavix-bit](https://github.com/xavix-bit)** ([PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)), **[@shingoxy](https://github.com/shingoxy)** ([PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)), **[@nanyeglm](https://github.com/nanyeglm)** ([PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)), **[@NearCai](https://github.com/NearCai)** ([PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)), **[@Suzukitakeko](https://github.com/Suzukitakeko)** ([PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)), **[@fanglaosi](https://github.com/fanglaosi)** ([PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)), **[@deity6](https://github.com/deity6)** ([PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)), **[@lzk1999](https://github.com/lzk1999)** ([PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)) e **[@Boyi-Yu](https://github.com/Boyi-Yu)** ([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Progetto upstream per la localizzazione cinese del client**: La localizzazione cinese dell'interfaccia di Antigravity si basa su [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (Release `v2.34.0`); grazie a aabbWei e ai contributori di antigravity-cn-community. Consulta [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) per licenza e note di copyright.

### 👥 Muro degli avatar dei contributori (Contributor Avatars)

Ordinato per primo PR inviato. Fai clic su un avatar per aprire il corrispondente profilo GitHub.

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

## Autore

[ELVISCHEN](https://github.com/elviscjn-cjn).
