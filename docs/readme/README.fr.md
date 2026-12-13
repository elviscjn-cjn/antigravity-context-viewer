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
    <a href="../../README.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <b>Français</b> · <a href="README.de.md">Deutsch</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.it.md">Italiano</a><br />
    <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Chaque fenêtre de contexte, token et quota dans Antigravity, en un coup d’œil.</h2>

<p align="center">
  Panneaux de contexte double mode, hub d’utilisation SQLite, tableau de quotas partagés, bascule multi-comptes atomique et réglages natifs pour Antigravity Desktop et VS Code.<br />
  Sans dépendance externe. Prend en charge le plugin natif officiel sans modifier `app.asar`, l’installation ASAR persistante et la récupération automatique après mise à jour.
</p>

<h3 align="center">
  <a href="#-démarrage-rapide-quick-start"><ins>Démarrage rapide</ins></a>
  &nbsp;·&nbsp;
  <a href="#-installation-en-un-clic-pour-agents-ia-for-ai-agents"><ins>Installation IA</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Télécharger Release →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/fr/hero.webp" alt="Aperçu détaillé du contexte et de l'utilisation dans Antigravity Context Viewer" width="960" />
</p>

## Fonctionnalités clés (Features)

<table>
<tr>
<td width="46%" valign="middle">

### Panneau de contexte double mode et budgets par modèle

Démarre avec un **Panneau de Synthèse Compact** épuré (compte à rebours de 5 min du Prompt Cache, décomposition Top 3 de la charge de base permanente et indicateur de rythme hebdomadaire) et s’étend en un clic en un **Panneau de Session Complet à 12 cartes** qui s’adapte sans espace vide aux onglets plein écran, panneaux latéraux et vues 3 colonnes. Inclut la sélection simple/par zone synchronisée entre graphiques, le réagencement des tuiles, la génération locale sans coût en tokens de prompts de passation et le suivi des budgets et compressions par modèle.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/fr/feature-context.webp" alt="Aperçu du Panneau de session, du budget de contexte par modèle et du suivi de compression" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Hub d’utilisation, registre SQLite et tableau de quotas

Basé sur `node:sqlite` pour ouvrir instantanément sans OOM de volumineux historiques (Total, Aujourd’hui, Ce mois, Cette année sur bureau et CLI), avec carte thermique à 5 niveaux personnalisable par case et filtrage par compte. Affiche en direct les soldes 5H/7D, l’estimation des tokens par consommation réelle, les alertes de dépassement de rythme hebdomadaire ainsi que les benchmarks `tok/s` et `TTFT`.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/fr/feature-usage-quota.webp" alt="Aperçu de la vue d'utilisation, du tableau de bord des quotas et de la comparaison de vitesse" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Analyse par modèle, coût de référence et gains de cache

Ventile entrées nouvelles, lectures de cache et taux de succès par modèle. Convertit l’usage enregistré en coût API de référence comparé à l’abonnement multi-devises (à titre indicatif uniquement), avec inspection requête par requête.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/fr/feature-analytics-cost.webp?v=2" alt="Aperçu de l'analyse par modèle, du coût API estimatif, des requêtes en direct et du cache" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Visualisations mensuelles 3D

Trois vues intégrées — Impulsion quotidienne, Crêtes hebdomadaires et Cadran radial mensuel — pour comparer les variations journalières, le rythme hebdomadaire et les pics mensuels sur un seul écran.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/fr/feature-monthly-charts.webp?v=2" alt="Aperçu des graphiques mensuels : courbe quotidienne, graphique en crêtes hebdomadaire et cadran cyclique" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Productivité et réglages par défaut sobres

Repli automatique et copie en texte brut des longs blocs de code (`>12` lignes), épinglage rapide dans la barre latérale, capsules d’état de session à 9 états avec filtre d’archive, clic droit sur les liens de fichiers pour révéler dans l’Explorateur/Finder et aperçu contrôlé, export en un clic (`.md` / `.html` / `.pdf`) et « Brancher vers un nouveau chat ». Les effets visuels et options avancées (halo 4 couleurs adapté au partage d’écran, fonds optiques dynamiques, prédiction `Tab` avec poussière d’étoiles, règles inter-projets et mémoire de projet éditable par date) restent désactivés par défaut.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/fr/feature-interactions.webp?v=2" alt="Aperçu du halo ambiant quadrichrome, du menu rapide radial, du branchement de chat et de la suggestion de saisie" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Bascule atomique multi-comptes, CLI isolé et Webhooks

Neuf catégories intégrées aux réglages natifs d’Antigravity avec support complet des **identifiants double emplacement `2.40.0` (`slottedTokenStorage`)** avec bascule atomique et rollback. Lancez des sessions `agy` CLI isolées par compte (`--app_data_dir`), configurez des alertes Webhook (WeCom, Feishu, DingTalk, Telegram, Bark, Discord, Generic JSON) et un proxy local sans TUN.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/fr/feature-settings.webp?v=2" alt="Aperçu des paramètres natifs, de l'apparence, des capsules, du multi-comptes, de la compression et du proxy" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>Afficher la vue d’ensemble complète de l’interface</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/fr/overview-grid.webp?v=2" alt="Vue d'ensemble complète des interfaces d'Antigravity Context Viewer" width="100%" />
</p>
</details>

---

## Périmètre, compatibilité et langues

- **Limites contexte et proxy** : La capacité réelle dépend du modèle, du client et du serveur. Les réglages par modèle ne gèrent que les budgets et ne changent pas le modèle de chat actif. Le proxy sans TUN passe par votre proxy local.
- **21 langues intégrées** : Le panneau bureau et l’extension VS Code incluent **21 langues** avec bascule instantanée sur tous les onglets, graphiques et réglages (`src/renderer/i18n.js`).
- **Localisation et licences** : Le client bascule entre chinois simplifié et anglais d’origine via [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (`v2.34.0`–`v2.39.0+`). Voir [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

<details>
<summary><b>Compatibilité 2.34.0–2.40.0+ et protection de signature macOS</b></summary>

Éditions standard, plugin natif et VS Code vérifiées sur Windows, avec démon multiplateforme et exécution non destructive sur macOS et Linux :

- **Compatibilité `2.34.0–2.40.0+`** : Prend en charge `2.34.0` `loadHubWindowUrl`, `2.39.0` permissions fusionnées et limite 5H glissante, `2.40.0` bascule double emplacement et vue 3 colonnes, exemption de fluidité PDF dense (Issue #265), glisser DPI sécurisé et double-clic maximisation Windows `BaseWindow + WebContentsView` (Issue #266) et priorité `Interactive` macOS `LaunchAgent` (Issue #246).
- **`ElectronAsarIntegrity` et signature macOS** : `node cli.js check` vérifie la signature et l’intégrité ASAR. Sur les `.app` signées, privilégiez le **Mode Plugin Natif Officiel** ou **`node cli.js watch`** sans modifier `app.asar`.
- **Limites de localisation CDP à chaud** : Fonctionne uniquement dans la couche de rendu CDP locale sans modifier `app.asar`. Les menus natifs du système restent dans la langue d’origine.
- **Icône Dock unique macOS + LaunchAgent** : Exécutez `node cli.js launcher:remove` puis `node cli.js autostart:enable --live-only --no-launch --relaunch --keep-alive --force` pour l’attachement automatique et une sortie propre via `Cmd+Q`.

</details>

---

## 🤖 Installation en un clic pour agents IA (For AI Agents)

Si vous confiez ce dépôt à un assistant IA, dites simplement : **« Lis `AGENTS.md` ou `README.md` dans ce dépôt et installe ce visualiseur de contexte et tableau de tokens. »**

L’agent peut installer le plugin natif officiel (recommandé, sans modification disque) ou l’installation ASAR persistante. **Redémarrez complètement Antigravity après mise à jour des modules principaux :**

```bash
# Option A (Recommandée) : Plugin natif officiel (sans modifier app.asar)
node cli.js install-plugin

# Option B : Installation ASAR persistante + garde de récupération
node cli.js install

# Quittez complètement Antigravity (y compris la barre système), rouvrez puis vérifiez :
node cli.js status
```

> [!IMPORTANT] **Règles d’exécution pour agents IA (voir [`AGENTS.md`](../../AGENTS.md))** :
> - **Aucune dépendance externe** : Moteur ASAR pur Node.js intégré ([`lib/asar-engine.js`](../../lib/asar-engine.js)) ; `npm install` inutile.
> - **Portée de `node cli.js live`** : L’injection CDP ne met à jour que le rendu front-end ; elle ne recharge pas `lib/meter-main.js` ni les modules d’arrière-plan.
> - **Ne jamais tuer le processus hôte depuis une session** : Laissez l’utilisateur redémarrer `Antigravity.exe` manuellement avant de vérifier `status`.
> - **Intégrité et limites** : Vérification SHA-256 des fichiers non modifiés ; l’affichage d’un budget ne garantit pas son acceptation par le serveur.

---

## 🚀 Démarrage rapide (Quick Start)

### Option 1 : Mode Plugin Natif Officiel (Recommandé, sans patch disque)

- **Installation manuelle** : Téléchargez `antigravity-context-viewer_<version>_plugin.zip` sur [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), extrayez `context-viewer` dans `~/.gemini/config/plugins/` puis activez-le dans **Customizations / Plugins**.
- **Installation / désinstallation CLI** :

```bash
node cli.js install-plugin
node cli.js uninstall-plugin
```

### Option 2 : Scripts en un clic (ASAR persistant + récupération automatique)

- **Windows** : Double-cliquez [`install.bat`](../../install.bat) pour installer/mettre à jour ou [`uninstall.bat`](../../uninstall.bat) pour restaurer.
- **macOS / Linux** : Exécutez `./install.sh` ([`install.sh`](../../install.sh)) ou `./uninstall.sh` ([`uninstall.sh`](../../uninstall.sh)).

### Option 3 : Gestionnaire CLI

```bash
node cli.js check
node cli.js install-plugin
node cli.js uninstall-plugin
node cli.js install
node cli.js restore
node cli.js live
node cli.js live --relaunch
node cli.js watch --live-only
node cli.js watch --chinese
node cli.js stop-watch
node cli.js status
node cli.js usage
node cli.js launch-cli --account <email>
node cli.js update --check-only
node cli.js update
node cli.js chinese:enable --live
node cli.js chinese:disable --live
node cli.js install --path "<path-to-app.asar>" --pure-meter-only
node cli.js enhance-status
node cli.js enhance --tier 3 --title on --brand english
node cli.js enhance-restore
```

Si un ancien `cli.js` ne reconnaît pas `update` ou `install-plugin`, téléchargez la dernière archive sur [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases).

### Option 4 : Extension VS Code (.vsix)

Vérifiée sur **Visual Studio Code** avec 21 langues et isolation stricte par espace de travail.

- **Depuis Release** : Téléchargez `antigravity-context-viewer_<version>.vsix` et exécutez `code --install-extension antigravity-context-viewer_<version>.vsix`.
- **Depuis les sources** : `npm run build:renderer && node scripts/build-vscode.js` (sortie dans `dist/vscode/`).
- **Limites** : Barre d’état, vue latérale, onglet éditeur complet, export de session et ouverture directe des fichiers locaux mémoire/compétences/MCP. Les fonctions exclusives au bureau sont masquées.

---

## 🧪 Tests automatisés (Testing)

```bash
npm test
```

Exécutez `npm test` pour lancer toute la suite de régression et l’audit de propreté. Tests Python du scanner de pièces jointes : `python -m unittest tests/attachment_scan_test.py`.

---

## 📁 Structure du dépôt (Repository Structure)

```text
antigravity-context-viewer/
├── cli.js                                  # Point d'entrée CLI unifié (compatible dépôt lib/ et ZIP plats)
├── package.json / plugin.json / mcp_config.json # Manifestes du paquet et plugin officiel
├── AGENTS.md                               # Guide d'installation et vérification pour agents IA
├── README.md / LICENSE / THIRD_PARTY_NOTICES.md # README principal, licence MIT et avis tiers
├── install.bat / install.sh / uninstall.*  # Scripts d'installation et restauration en un clic
├── lib/                                    # 40 modules internes (aplatis automatiquement dans les ZIP)
│   ├── asar-engine.js                      # Moteur ASAR pur Node.js sans dépendances
│   ├── install.js / restore.js / host-guard.js # Installateur ASAR, restauration et garde de mise à jour
│   ├── native-plugin-installer.js / live-host.js / live-i18n.js # Plugin natif, pont local et i18n CDP
│   ├── meter-main.js / meter-core.js / meter-collector.js / meter-storage.js # Hooks, calcul et registre SQLite
│   ├── meter-accounts.js / meter-webhook.js / meter-cli-launcher.js # Double emplacement, Webhooks et CLI isolé
│   ├── meter-session-export.js / meter-context-unlock.js / meter-enhance.js # Export, déblocage et améliorations
│   ├── meter-renderer.js                   # Bundle compilé du rendu (depuis src/renderer/)
│   └── attachment_scan.py                  # Analyseur de pièces jointes en lecture seule (Office / PDF / Code)
├── src/renderer/                           # Sources du rendu (compact, 12 cartes, 21 locales/)
├── sidecars/panel/                         # Panneau Sidecar officiel et entrée MCP légère
├── ide/vscode/                             # Extension VS Code et 21 fichiers package.nls.*.json
├── i18n/                                   # Dictionnaire et moteur de localisation client
├── autoguard/ / rehydrate/ / unlock/       # Hooks PreToolUse, réhydratation et outils de déblocage
├── scripts/                                # Build, empaquetage multi-plateformes/VSIX et audits statiques
├── tests/                                  # 143 tests de régression JS et tests Python
├── assets/                                 # Icônes clair/sombre et ressources de marque
└── docs/                                   # Conception, notes de version, contributeurs et 20 langues docs/readme/
```

---

## 🛡️ Sécurité et transparence (Security & Transparency)

- **Usage** : Le composant optionnel `scripts/cli-window-helper.exe` (source unique [`scripts/cli-window-helper.cs`](../../scripts/cli-window-helper.cs)) centre et active uniquement la fenêtre console `agy` CLI, sans réseau ni persistance.
- **Provenance vérifiable** : Aucun binaire précompilé dans Git ; compilé depuis les sources via GitHub Actions (`windows-latest`, `.NET Framework 4.0`) avec vérification `.sha256`.
- **Recompilation manuelle** :
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **Alertes antivirus et repli sûr** : Supprimez simplement `scripts/cli-window-helper.exe` ou `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe` pour basculer automatiquement sur `cmd.exe /d /k` sans désactiver votre antivirus.

---

## 🤝 Communauté et remerciements (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)** : Ce projet soutient et reconnaît la communauté LINUX DO ; les échanges y sont les bienvenus.
- **Approche initiale de déblocage du contexte** : Merci à **Linux.do @23375** pour l'analyse de la limite de longueur de contexte et l'approche de correctif (<https://linux.do/t/topic/3117832>).
- **PR #3 (Déblocage multi-mode du contexte & chaîne d'outils agy CLI)** : Merci à **[@anyu0804](https://github.com/anyu0804)** pour les modes `ORIG / CONST / DYN`, l'analyse du verrou de surcharge expérimentale, l'alignement `cli_serializer_max_ctx` ainsi que les outils et la documentation multiplateformes `unlock/`.
- **PR #4 (Centre d'améliorations système & prompts anti-hallucination)** : Merci à **[@Jia131313](https://github.com/Jia131313)** pour les niveaux `0~4` de simplification du prompt système, les garde-fous anti-hallucination, les titres de session en chinois, l'affichage de marque et les profils recommandés.
- **PR #7 / #12 (Anneau de quota restant par modèle, double fenêtre & protection thème/Opt-in)** : Merci à **[@Azreal2021](https://github.com/Azreal2021)** et **[@Andrew-liu](https://github.com/Andrew-liu)**.
- **PR #9 (Tarification modèles 2.31+, correspondance des pools partagés & synchronisation temps réel du grand livre à trois sources)** : Merci à **[@MoiraToki](https://github.com/MoiraToki)**.
- **PR #11 (Lecture sécurisée de la porte de configuration i18n dans le Preload en bac à sable)** : Merci à **[@yinshengphy](https://github.com/yinshengphy)**.
- **PR #13 (Ancrage dynamique du popover & anti-scintillement à l'ouverture)** : Merci à **[@nocoo](https://github.com/nocoo)**.
- **PR #14 (Référence d'évaluation pour l'adaptation macOS)** : Merci à **[@nokiy](https://github.com/nokiy)**.
- **Issue #17 (Traçabilité VirusTotal de `cli-window-helper`, transparence documentaire & compilation CI Windows depuis les sources)** : Merci à **[@riandycandra](https://github.com/riandycandra)**.
- **PR #21 (Affinage de la traduction en chinois traditionnel du panneau)** : Merci à **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**.
- **Issue #22 (Solution de repli officielle Atom/Web pour les mises à jour en cas de limite de débit GitHub API)** : Merci à **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**.
- **Contributeurs de code fusionné v0.9.0** : Merci à **[@Tswatery](https://github.com/Tswatery)** ([PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)), **[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)** ([PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)) et **[@yuanyang749](https://github.com/yuanyang749)** ([PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)).
- **Contributeurs solutions adoptées & compatibilité v0.9.0** : Merci à **[@JYPYYy](https://github.com/JYPYYy)** ([PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)), **[@Nymph-Beta](https://github.com/Nymph-Beta)** ([Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)), **[@Staaaying](https://github.com/Staaaying)** ([PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)), **[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)** ([PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)), **[@Fengsuid](https://github.com/Fengsuid)** ([PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)), **[@1-pluto1](https://github.com/1-pluto1)** ([PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)), **[@lllhhhh](https://github.com/lllhhhh)** ([PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)), **[@unie774](https://github.com/unie774)** ([PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)), **[@XiangZheng2283](https://github.com/XiangZheng2283)** ([Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)), **[@BetterThanAny](https://github.com/BetterThanAny)** ([Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)), **[@jinyue806](https://github.com/jinyue806)** ([Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)), **[@Jeffgithub0029](https://github.com/Jeffgithub0029)** ([Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)), **[@x1051445024](https://github.com/x1051445024)** ([PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)), **[@Hirasawa8](https://github.com/Hirasawa8)** ([PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)), **[@shixin08052](https://github.com/shixin08052)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Xuhang0607](https://github.com/Xuhang0607)** ([PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)), **[@Jemiking](https://github.com/Jemiking)** ([PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)), **[@awu5425](https://github.com/awu5425)** ([PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)) et **[@MoiraToki](https://github.com/MoiraToki)** ([PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)).
- **Crédits complémentaires des premiers contributeurs PR** : Merci à **[@Lopution](https://github.com/Lopution)** ([PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)), **[@huron09280](https://github.com/huron09280)** ([PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)), **[@kyrie21z](https://github.com/kyrie21z)** ([PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)), **[@startips](https://github.com/startips)** ([PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)), **[@LC9999216](https://github.com/LC9999216)** ([PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)), **[@zaneS085](https://github.com/zaneS085)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Minggle](https://github.com/Minggle)** ([PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)), **[@Evander-8](https://github.com/Evander-8)** ([PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)), **[@lilicocon](https://github.com/lilicocon)** ([PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)), **[@Radiummm](https://github.com/Radiummm)** ([PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)), **[@ltppp](https://github.com/ltppp)** ([PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)), **[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)** ([PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)), **[@specific-person](https://github.com/specific-person)** ([PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)), **[@Viel0320](https://github.com/Viel0320)** ([PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)) et **[@Uki1206](https://github.com/Uki1206)** ([PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)).
- **Contributeurs PR du cycle v0.9.4** : Merci à **[@YL1N](https://github.com/YL1N)** ([PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)), **[@c30w](https://github.com/c30w)** ([PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)), **[@molo-wzq](https://github.com/molo-wzq)** ([PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)), **[@xavix-bit](https://github.com/xavix-bit)** ([PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)), **[@shingoxy](https://github.com/shingoxy)** ([PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)), **[@nanyeglm](https://github.com/nanyeglm)** ([PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)), **[@NearCai](https://github.com/NearCai)** ([PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)), **[@Suzukitakeko](https://github.com/Suzukitakeko)** ([PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)), **[@fanglaosi](https://github.com/fanglaosi)** ([PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)), **[@deity6](https://github.com/deity6)** ([PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)), **[@lzk1999](https://github.com/lzk1999)** ([PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)) et **[@Boyi-Yu](https://github.com/Boyi-Yu)** ([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Contributeurs PR et Issues v1.0.2–v1.0.23** : Merci à **[@NUTTCHGROUP](https://github.com/NUTTCHGROUP)** ([PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199) · [PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200) · [PR #220](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/220) · [PR #221](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/221) · [PR #222](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/222) · [PR #223](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/223)), **[@XiangYu-BD](https://github.com/XiangYu-BD)** ([PR #205](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/205)), **[@china-ztl](https://github.com/china-ztl)** ([PR #209](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/209)), **[@ofri-peretz](https://github.com/ofri-peretz)** ([PR #226](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/226)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #227](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/227)), **[@c30w](https://github.com/c30w)** ([PR #236](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/236) · [PR #248](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/248)), **[@Blackwatch927](https://github.com/Blackwatch927)** ([PR #239](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/239) · [PR #241](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/241) · [PR #254](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/254) · [PR #255](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/255) · [PR #256](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/256)), **[@Jia131313](https://github.com/Jia131313)** ([PR #240](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/240)), **[@EucalyZ](https://github.com/EucalyZ)** ([PR #243](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/243)), **[@Norman-w](https://github.com/Norman-w)** ([PR #247](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/247) · [Issue #246](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/246)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #249](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/249)), **[@Cloudy0717](https://github.com/Cloudy0717)** ([PR #250](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/250) · [PR #257](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/257)), **[@2730184513](https://github.com/2730184513)** ([PR #260](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/260) · [PR #261](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/261)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #262](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/262) · [Issue #252](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/252)), **[@M-Yi-M](https://github.com/M-Yi-M)** ([Issue #266](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/266)), **[@RingoCrystal](https://github.com/RingoCrystal)** ([Issue #264](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/264) · [Issue #265](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/265)), **[@songerzj](https://github.com/songerzj)** ([Issue #263](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/263)), **[@Dabuguo9jiaru](https://github.com/Dabuguo9jiaru)** ([Issue #242](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/242)) et **[@xinluoxueyuan](https://github.com/xinluoxueyuan)** ([Issue #230](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/230)).
- **Projet amont de localisation chinoise du client** : La localisation chinoise de l'interface d'Antigravity est basée sur [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (Release `v2.34.0`) ; merci à aabbWei et aux contributeurs d'antigravity-cn-community. Voir [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) pour la licence et les mentions de droits d'auteur.

### 👥 Avatars des contributeurs (Contributor Avatars)

Classés par premier PR ou signalement d’issue. Cliquez sur un avatar pour voir son profil GitHub.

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
  <a href="https://github.com/NUTTCHGROUP" title="NUTTCHGROUP"><img src="https://github.com/NUTTCHGROUP.png?size=80" width="40" height="40" alt="NUTTCHGROUP"></a>
  <a href="https://github.com/XiangYu-BD" title="XiangYu-BD"><img src="https://github.com/XiangYu-BD.png?size=80" width="40" height="40" alt="XiangYu-BD"></a>
  <a href="https://github.com/china-ztl" title="china-ztl"><img src="https://github.com/china-ztl.png?size=80" width="40" height="40" alt="china-ztl"></a>
  <a href="https://github.com/ofri-peretz" title="ofri-peretz"><img src="https://github.com/ofri-peretz.png?size=80" width="40" height="40" alt="ofri-peretz"></a>
  <a href="https://github.com/Blackwatch927" title="Blackwatch927"><img src="https://github.com/Blackwatch927.png?size=80" width="40" height="40" alt="Blackwatch927"></a>
  <a href="https://github.com/Norman-w" title="Norman-w"><img src="https://github.com/Norman-w.png?size=80" width="40" height="40" alt="Norman-w"></a>
  <a href="https://github.com/Cloudy0717" title="Cloudy0717"><img src="https://github.com/Cloudy0717.png?size=80" width="40" height="40" alt="Cloudy0717"></a>
  <a href="https://github.com/2730184513" title="2730184513"><img src="https://github.com/2730184513.png?size=80" width="40" height="40" alt="2730184513"></a>
  <a href="https://github.com/M-Yi-M" title="M-Yi-M"><img src="https://github.com/M-Yi-M.png?size=80" width="40" height="40" alt="M-Yi-M"></a>
  <a href="https://github.com/RingoCrystal" title="RingoCrystal"><img src="https://github.com/RingoCrystal.png?size=80" width="40" height="40" alt="RingoCrystal"></a>
  <a href="https://github.com/songerzj" title="songerzj"><img src="https://github.com/songerzj.png?size=80" width="40" height="40" alt="songerzj"></a>
  <a href="https://github.com/Dabuguo9jiaru" title="Dabuguo9jiaru"><img src="https://github.com/Dabuguo9jiaru.png?size=80" width="40" height="40" alt="Dabuguo9jiaru"></a>
  <a href="https://github.com/xinluoxueyuan" title="xinluoxueyuan"><img src="https://github.com/xinluoxueyuan.png?size=80" width="40" height="40" alt="xinluoxueyuan"></a>
</p>

## Auteur

[ELVISCHEN](https://github.com/elviscjn-cjn).
