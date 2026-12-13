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
    <a href="../../README.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.pt-BR.md">Português (Brasil)</a> · <a href="README.it.md">Italiano</a><br />
    <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <b>हिन्दी</b> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Antigravity में हर कॉन्टेक्स्ट विंडो, टोकन और कोटा एक नज़र में।</h2>

<p align="center">
  Antigravity डेस्कटॉप और VS Code के लिए ड्यूल-मोड कॉन्टेक्स्ट पैनल, SQLite उपयोग हब, साझा कोटा बोर्ड, एटॉमिक मल्टी-अकाउंट स्विचिंग और नेटिव सेटिंग्स एक्सटेंशन।<br />
  शून्य बाहरी निर्भरता। बिना `app.asar` बदले आधिकारिक नेटिव प्लगइन, स्थायी ASAR इंस्टॉल और अपडेट के बाद स्वचालित रिकवरी का समर्थन।
</p>

<h3 align="center">
  <a href="#-त्वरित-शुरुआत-quick-start"><ins>त्वरित शुरुआत</ins></a>
  &nbsp;·&nbsp;
  <a href="#-ai-एजेंट्स-के-लिए-वन-क्लिक-इंस्टॉल-for-ai-agents"><ins>AI वन-क्लिक इंस्टॉल</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Release डाउनलोड करें →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/hi/hero.webp" alt="Antigravity Context Viewer विस्तृत कॉन्टेक्स्ट और उपयोग अवलोकन" width="960" />
</p>

## मुख्य विशेषताएँ (Features)

<table>
<tr>
<td width="46%" valign="middle">

### ड्यूल-मोड कॉन्टेक्स्ट पैनल और मॉडल-वार बजट

डिफ़ॉल्ट रूप से साफ़ **कॉम्पैक्ट ओवरव्यू पैनल** (5-मिनट Prompt Cache वार्म काउंटडाउन, टॉप 3 स्थायी बेसलाइन ब्रेकडाउन और साप्ताहिक पेस बैज) के साथ शुरू होता है और एक क्लिक में **12-कार्ड रिस्पॉन्सिव फुल सेशन पैनल** में बदल जाता है जो फुल-स्क्रीन टैब, साइड पेन और 3-कॉलम लेआउट में बिना खाली स्थान के स्केल होता है। सिंगल/ब्रश-सिलेक्ट क्रॉस-चार्ट लिंकिंग, टाइल रीऑर्डरिंग, बिना टोकन खर्च किए लोकल हैंडऑफ प्रॉम्प्ट और प्रति-मॉडल बजट व कॉम्पैक्शन ट्रैकिंग शामिल है।

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/hi/feature-context.webp" alt="सेशन पैनल, मॉडल कॉन्टेक्स्ट सेटिंग्स और संपीड़न प्रगति डेमो" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### उपयोग हब, SQLite लेज़र और साझा-पूल कोटा बोर्ड

`node:sqlite` लेज़र विशाल इतिहास को बिना OOM तुरंत लोड करता है (कुल, आज, इस महीने, इस वर्ष — डेस्कटॉप व CLI), 5-स्तरीय हीटमैप के प्रति-सेल रंग अनुकूलन और खाता फ़िल्टर के साथ। लाइव 5H/7D कोटा, वास्तविक खपत से टोकन अनुमान, साप्ताहिक ओवरस्पीड अलर्ट और `tok/s` व `TTFT` बेंचमार्क दिखाता है।

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/hi/feature-usage-quota.webp" alt="उपयोग आँकड़े, मॉडल कोटा डैशबोर्ड और स्पीड तुलना डेमो" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### मॉडल-वार विश्लेषण, API संदर्भ लागत और कैश बचत

प्रति मॉडल नया इनपुट, कैश रीड और हिट रेट अलग करता है। दर्ज उपयोग को बहु-मुद्रा सब्सक्रिप्शन के साथ अनुमानित API संदर्भ लागत में बदलता है (केवल संदर्भ के लिए), प्रति-अनुरोध लाइव जांच के साथ।

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/hi/feature-analytics-cost.webp?v=2" alt="मॉडल-वार विश्लेषण, संदर्भ API लागत, लाइव अनुरोध और कैश रिकॉर्ड डेमो" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### मासिक 3D ट्रेंड विज़ुअलाइज़ेशन

तीन अंतर्निहित दृश्य — दैनिक पल्स, साप्ताहिक रिजलाइन और मासिक रेडियल डायल — एक ही स्क्रीन पर दैनिक उतार-चढ़ाव, साप्ताहिक पैटर्न और मासिक पीक की तुलना करते हैं।

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/hi/feature-monthly-charts.webp?v=2" alt="मासिक पल्स ग्राफ़, साप्ताहिक रिजलाइन चार्ट और सर्कुलर मंथली डायल डेमो" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### उत्पादकता उपकरण और संयमित डिफ़ॉल्ट

लंबे कोड ब्लॉक (`>12` पंक्तियाँ) का ऑटो-कोलैप्स व प्लेन-टेक्स्ट कॉपी, साइडबार क्विक पिन, 9-स्टेट सेशन स्टेटस पिल व आर्काइव फ़िल्टर, चैट फ़ाइल लिंक पर राइट-क्लिक Explorer/Finder लोकेट व सुरक्षित प्रीव्यू, एक-क्लिक एक्सपोर्ट (`.md` / `.html` / `.pdf`) और "नई चैट में ब्रांच करें"। वैकल्पिक विज़ुअल इफ़ेक्ट्स (4-रंग ग्लो, डायनामिक ऑप्टिकल बैकग्राउंड, `Tab` प्रेडिक्शन, क्रॉस-प्रोजेक्ट नियम और दिनांक-संपादन योग्य प्रोजेक्ट मेमोरी) पहली बार इंस्टॉल पर बंद रहते हैं।

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/hi/feature-interactions.webp?v=2" alt="इनपुट एम्बिएंट ग्लो, रेडियल शॉर्टकट मेनू, नई चैट ब्रांच और Tab सुझाव डेमो" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### एटॉमिक मल्टी-अकाउंट स्विचिंग, आइसोलेटेड CLI और Webhooks

Antigravity की नेटिव सेटिंग्स में 9 श्रेणियाँ और **Antigravity `2.40.0` ड्यूल-स्लॉट क्रेडेंशियल (`slottedTokenStorage`)** एटॉमिक स्विचिंग व रोलबैक का पूर्ण समर्थन। पैनल से प्रति-खाता आइसोलेटेड `agy` CLI (`--app_data_dir`) लॉन्च करें, ऑटो-स्विच व लो-कोटा Webhook अलर्ट (WeCom, Feishu, DingTalk, Telegram, Bark, Discord, Generic JSON) और TUN-मुक्त लोकल प्रॉक्सी प्रबंधित करें।

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/hi/feature-settings.webp?v=2" alt="नेटिव सेटिंग्स मेनू, दिखावट व भाषा, टॉप बार कैप्सूल, मल्टी-अकाउंट, संपीड़न नियम और प्रॉक्सी डेमो" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>पूर्ण UI ओवरव्यू देखें</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/hi/overview-grid.webp?v=2" alt="Antigravity Context Viewer पूर्ण इंटरफ़ेस अवलोकन" width="100%" />
</p>
</details>

---

## दायरा, प्लेटफ़ॉर्म संगतता और UI भाषाएँ

- **कॉन्टेक्स्ट और प्रॉक्सी सीमाएँ**: वास्तविक क्षमता मॉडल, क्लाइंट और सर्वर की सीमाओं पर निर्भर करती है। मॉडल सेटिंग्स केवल बजट नियंत्रित करती हैं। TUN-मुक्त प्रॉक्सी आपके लोकल प्रॉक्सी का उपयोग करता है।
- **21 अंतर्निहित भाषाएँ**: डेस्कटॉप पैनल और VS Code एक्सटेंशन दोनों में **21 UI भाषाएँ** तुरंत स्विचिंग के साथ शामिल हैं (`src/renderer/i18n.js`)।
- **क्लाइंट लोकलाइज़ेशन और लाइसेंस**: डेस्कटॉप UI [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (`v2.34.0`–`v2.39.0+`) पर आधारित है। विवरण [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) में देखें।

<details>
<summary><b>2.34.0–2.40.0+ संगतता और macOS सिग्नेचर सुरक्षा</b></summary>

मानक, नेटिव प्लगइन और VS Code संस्करण Windows पर सत्यापित हैं, और macOS व Linux के लिए क्रॉस-प्लेटफ़ॉर्म डेमन व गैर-विनाशकारी रनटाइम समर्थित है:

- **Antigravity `2.34.0–2.40.0+` संगतता**: `2.34.0` `loadHubWindowUrl`, `2.39.0` एकीकृत अनुमतियाँ व 5H सीमा, `2.40.0` ड्यूल-स्लॉट स्विचिंग व 3-कॉलम लेआउट, सघन PDF स्मूद-फ्रेम छूट (Issue #265), Windows `BaseWindow + WebContentsView` DPI-सुरक्षित ड्रैग व डबल-क्लिक मैक्सिमाइज़ (Issue #266), और macOS `LaunchAgent` `Interactive` प्राथमिकता (Issue #246)।
- **macOS `ElectronAsarIntegrity` और कोड साइनिंग**: `node cli.js check` सिग्नेचर और ASAR अखंडता जांचता है। साइन्ड `.app` पर **आधिकारिक नेटिव प्लगइन मोड** या **`node cli.js watch`** का उपयोग करें।
- **CDP रनटाइम लोकलाइज़ेशन सीमाएँ**: केवल लोकल CDP रेंडरर में चलता है बिना `app.asar` बदले; OS के नेटिव मेनू मूल भाषा में रहते हैं।
- **macOS सिंगल Dock आइकन + LaunchAgent**: `node cli.js launcher:remove` के बाद `node cli.js autostart:enable --live-only --no-launch --relaunch --keep-alive --force` चलाएँ।

</details>

---

## 🤖 AI एजेंट्स के लिए वन-क्लिक इंस्टॉल (For AI Agents)

यदि आप यह रिपॉजिटरी किसी AI सहायक को देते हैं, तो बस कहें: **"इस रिपॉजिटरी में `AGENTS.md` या `README.md` पढ़ें और मेरे लिए यह कॉन्टेक्स्ट व्यूअर व टोकन डैशबोर्ड इंस्टॉल करें।"**

एजेंट आधिकारिक नेटिव प्लगइन (अनुशंसित, बिना डिस्क पैच) या स्थायी ASAR इंस्टॉल कर सकता है। **मुख्य मॉड्यूल अपग्रेड के बाद Antigravity को पूरी तरह पुनः आरंभ करें:**

```bash
# विकल्प A (अनुशंसित): आधिकारिक नेटिव प्लगइन (app.asar बिना बदले)
node cli.js install-plugin

# विकल्प B: स्थायी ASAR इंस्टॉल + अपडेट रिकवरी गार्ड
node cli.js install

# Antigravity (सिस्टम ट्रे सहित) पूरी तरह बंद करके पुनः खोलें, फिर जाँचें:
node cli.js status
```

> [!IMPORTANT] **AI एजेंट निष्पादन नियम ([`AGENTS.md`](../../AGENTS.md) देखें)**:
> - **शून्य बाहरी निर्भरता**: अंतर्निहित शुद्ध Node.js ASAR इंजन ([`lib/asar-engine.js`](../../lib/asar-engine.js)); `npm install` की आवश्यकता नहीं।
> - **`node cli.js live` का दायरा**: केवल फ्रंटएंड रेंडरर जांच के लिए है; `lib/meter-main.js` या बैकएंड मॉड्यूल रीलोड नहीं करता।
> - **चैट सत्र के भीतर होस्ट को बलपूर्वक बंद न करें**: `Antigravity.exe` को उपयोगकर्ता द्वारा मैन्युअल रूप से पुनः आरंभ होने दें।
> - **अखंडता और सीमाएँ**: अपरिवर्तित फ़ाइलों का SHA-256 सत्यापित करता है; बजट प्रदर्शन सर्वर स्वीकृति की गारंटी नहीं देता।

---

## 🚀 त्वरित शुरुआत (Quick Start)

### विकल्प 1: आधिकारिक नेटिव प्लगइन मोड (अनुशंसित, बिना डिस्क पैच)

- **मैन्युअल इंस्टॉल**: [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) से `antigravity-context-viewer_<version>_plugin.zip` डाउनलोड करें, `context-viewer` को `~/.gemini/config/plugins/` में निकालें और **Customizations / Plugins** में सक्षम करें।
- **CLI के माध्यम से**:

```bash
node cli.js install-plugin
node cli.js uninstall-plugin
```

### विकल्प 2: वन-क्लिक स्क्रिप्ट्स (स्थायी ASAR + स्वचालित रिकवरी)

- **Windows**: इंस्टॉल/अपडेट के लिए [`install.bat`](../../install.bat) या रीस्टोर के लिए [`uninstall.bat`](../../uninstall.bat) डबल-क्लिक करें।
- **macOS / Linux**: `./install.sh` ([`install.sh`](../../install.sh)) या `./uninstall.sh` ([`uninstall.sh`](../../uninstall.sh)) चलाएँ।

### विकल्प 3: CLI मैनेजर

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

यदि पुराना `cli.js` `update` या `install-plugin` नहीं पहचानता, तो [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) से नवीनतम पैकेज डाउनलोड करें।

### विकल्प 4: VS Code एक्सटेंशन (.vsix)

**Visual Studio Code** पर सत्यापित — 21 भाषाएँ और सख्त वर्कस्पेस आइसोलेशन।

- **Release से इंस्टॉल**: `antigravity-context-viewer_<version>.vsix` डाउनलोड करें और `code --install-extension antigravity-context-viewer_<version>.vsix` चलाएँ।
- **स्रोत से बिल्ड**: `npm run build:renderer && node scripts/build-vscode.js` (आउटपुट `dist/vscode/` में)।
- **सीमाएँ**: स्टेटस बार, साइडबार, एडिटर टैब, सेशन एक्सपोर्ट और लोकल मेमोरी/स्किल/MCP फ़ाइलों को सीधे खोलने की सुविधा। केवल डेस्कटॉप वाली सुविधाएँ छिपी रहती हैं।

---

## 🧪 स्वचालित परीक्षण (Testing)

```bash
npm test
```

पूर्ण रिग्रेशन सूट और स्वच्छता जांच के लिए `npm test` चलाएँ। Python अटैचमेंट स्कैनर परीक्षण: `python -m unittest tests/attachment_scan_test.py`।

---

## 📁 रिपॉजिटरी संरचना (Repository Structure)

```text
antigravity-context-viewer/
├── cli.js                                  # एकीकृत CLI प्रवेश (lib/ और फ्लैट ZIP दोनों के संगत)
├── package.json / plugin.json / mcp_config.json # पैकेज व आधिकारिक प्लगइन मैनिफेस्ट
├── AGENTS.md                               # AI एजेंट्स के लिए इंस्टॉल व सत्यापन गाइड
├── README.md / LICENSE / THIRD_PARTY_NOTICES.md # मुख्य README, MIT लाइसेंस व नोटिस
├── install.bat / install.sh / uninstall.*  # क्रॉस-प्लेटफ़ॉर्म वन-क्लिक स्क्रिप्ट्स
├── lib/                                    # 40 आंतरिक रनटाइम मॉड्यूल (रिलीज़ ZIP में स्वचालित रूप से फ्लैट)
│   ├── asar-engine.js                      # शुद्ध Node.js ASAR इंजन
│   ├── install.js / restore.js / host-guard.js # ASAR इंस्टॉलर, रीस्टोर व अपडेट गार्ड
│   ├── native-plugin-installer.js / live-host.js / live-i18n.js # नेटिव प्लगइन, ब्रिज व CDP i18n
│   ├── meter-main.js / meter-core.js / meter-collector.js / meter-storage.js # हुक्स, गणना व SQLite
│   ├── meter-accounts.js / meter-webhook.js / meter-cli-launcher.js # ड्यूल-स्लॉट, Webhooks व आइसोलेटेड CLI
│   ├── meter-session-export.js / meter-context-unlock.js / meter-enhance.js # एक्सपोर्ट, अनलॉक व एन्हांस
│   ├── meter-renderer.js                   # बिल्ड किया गया रेंडरर बंडल (src/renderer/ से)
│   └── attachment_scan.py                  # रीड-ओनली अटैचमेंट एनालाइज़र (Office / PDF / Code)
├── src/renderer/                           # मॉड्यूलर रेंडरर स्रोत (कॉम्पैक्ट, 12-कार्ड, 21 locales/)
├── sidecars/panel/                         # आधिकारिक Sidecar पैनल व हल्का MCP प्रवेश
├── ide/vscode/                             # VS Code एक्सटेंशन स्रोत व 21 package.nls.*.json
├── i18n/                                   # डेस्कटॉप शब्दकोश व रनटाइम इंजन
├── autoguard/ / rehydrate/ / unlock/       # PreToolUse गार्ड, रीहाइड्रेशन व अनलॉक टूलकिट
├── scripts/                                # बिल्ड, 6-प्लेटफ़ॉर्म/प्लगइन/VSIX पैकेजर व स्टैटिक गेट्स
├── tests/                                  # सभी 143 JS रिग्रेशन टेस्ट और Python टेस्ट
├── assets/                                 # डार्क/लाइट आइकन व ब्रांड संसाधन
└── docs/                                   # डिज़ाइन, रिलीज़ नोट्स, योगदानकर्ता व 20 भाषाएँ docs/readme/
```

---

## 🛡️ सुरक्षा और पारदर्शिता (Security & Transparency)

- **उद्देश्य**: वैकल्पिक `scripts/cli-window-helper.exe` (स्रोत [`scripts/cli-window-helper.cs`](../../scripts/cli-window-helper.cs)) केवल नई `agy` CLI कंसोल विंडो को सेंटर और फ़ोकस करता है।
- **सत्यापन योग्य बिल्ड**: Git में कोई प्री-बिल्ट बाइनरी नहीं; GitHub Actions (`windows-latest`, `.NET Framework 4.0`) पर `.sha256` सत्यापन के साथ स्रोत से बिल्ड होता है।
- **मैन्युअल रीबिल्ड**:
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **एंटीवायरस अलर्ट और सुरक्षित फ़ॉलबैक**: `scripts/cli-window-helper.exe` या `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe` हटा दें, `lib/meter-cli-launcher.js` स्वतः `cmd.exe /d /k` का उपयोग करेगा।

---

## 🤝 समुदाय और आभार (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**: यह प्रोजेक्ट LINUX DO समुदाय का समर्थन और सम्मान करता है — सभी सदस्यों का चर्चा और विचार-विमर्श के लिए स्वागत है।
- **मूल कॉन्टेक्स्ट अनलॉक दृष्टिकोण**: कॉन्टेक्स्ट लंबाई सीमा विश्लेषण और पैच विचार साझा करने के लिए **Linux.do @23375** का धन्यवाद (<https://linux.do/t/topic/3117832>)।
- **PR #3 (मल्टी-मोड कॉन्टेक्स्ट अनलॉक और agy CLI टूलचेन)**: `ORIG / CONST / DYN` मोड, प्रायोगिक ओवरराइड गेट विश्लेषण, `cli_serializer_max_ctx` संरेखण और क्रॉस-प्लेटफ़ॉर्म `unlock/` टूल व दस्तावेज़ के लिए **[@anyu0804](https://github.com/anyu0804)** का धन्यवाद।
- **PR #4 (सिस्टम एन्हांसमेंट सेंटर और एंटी-हैलुसिनेशन प्रॉम्प्ट्स)**: सिस्टम प्रॉम्प्ट `0~4` टियर संक्षिप्तीकरण, एंटी-हैलुसिनेशन नियम, चीनी सेशन शीर्षक, ब्रांड प्रदर्शन और अनुशंसित कॉन्फ़िगरेशन प्रणाली के लिए **[@Jia131313](https://github.com/Jia131313)** का धन्यवाद।
- **PR #7 / #12 (मॉडल शेष कोटा रिंग, डुअल विंडो और थीम/Opt-in सुरक्षा)**: **[@Azreal2021](https://github.com/Azreal2021)** और **[@Andrew-liu](https://github.com/Andrew-liu)** का धन्यवाद।
- **PR #9 (2.31+ मॉडल मूल्य निर्धारण, साझा पूल मिलान और त्रि-स्रोत लेज़र रियल-टाइम सिंक)**: **[@MoiraToki](https://github.com/MoiraToki)** का धन्यवाद।
- **PR #11 (सैंडबॉक्स Preload में स्थानीयकरण कॉन्फ़िगरेशन का सुरक्षित पठन)**: **[@yinshengphy](https://github.com/yinshengphy)** का धन्यवाद।
- **PR #13 (पॉपअप डायनामिक एंकर पोज़िशनिंग और विस्तार के दौरान झिलमिलाहट रोकथाम)**: **[@nocoo](https://github.com/nocoo)** का धन्यवाद।
- **PR #14 (macOS संगतता अनुकूलन मूल्यांकन संदर्भ)**: **[@nokiy](https://github.com/nokiy)** का धन्यवाद।
- **Issue #17 (`cli-window-helper` VirusTotal पहचान विश्लेषण, दस्तावेज़ पारदर्शिता और Windows CI स्रोत बिल्ड सुझाव)**: **[@riandycandra](https://github.com/riandycandra)** का धन्यवाद।
- **PR #21 (पारंपरिक चीनी पैनल अनुवाद का सूक्ष्म सुधार)**: **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)** का धन्यवाद।
- **Issue #22 (GitHub API रेट-लिमिट पर आधिकारिक Atom/Web अपडेट फ़ॉलबैक)**: **[@zhao33079-zhao](https://github.com/zhao33079-zhao)** का धन्यवाद।
- **v0.9.0 मर्ज किए गए कोड योगदानकर्ता**: **[@Tswatery](https://github.com/Tswatery)** ([PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)), **[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)** ([PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)) और **[@yuanyang749](https://github.com/yuanyang749)** ([PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)) का धन्यवाद।
- **v0.9.0 अपनाए गए समाधान व संगतता योगदानकर्ता**: **[@JYPYYy](https://github.com/JYPYYy)** ([PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)), **[@Nymph-Beta](https://github.com/Nymph-Beta)** ([Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)), **[@Staaaying](https://github.com/Staaaying)** ([PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)), **[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)** ([PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)), **[@Fengsuid](https://github.com/Fengsuid)** ([PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)), **[@1-pluto1](https://github.com/1-pluto1)** ([PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)), **[@lllhhhh](https://github.com/lllhhhh)** ([PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)), **[@unie774](https://github.com/unie774)** ([PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)), **[@XiangZheng2283](https://github.com/XiangZheng2283)** ([Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)), **[@BetterThanAny](https://github.com/BetterThanAny)** ([Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)), **[@jinyue806](https://github.com/jinyue806)** ([Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)), **[@Jeffgithub0029](https://github.com/Jeffgithub0029)** ([Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)), **[@x1051445024](https://github.com/x1051445024)** ([PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)), **[@Hirasawa8](https://github.com/Hirasawa8)** ([PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)), **[@shixin08052](https://github.com/shixin08052)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Xuhang0607](https://github.com/Xuhang0607)** ([PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)), **[@Jemiking](https://github.com/Jemiking)** ([PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)) और **[@awu5425](https://github.com/awu5425)** ([PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)), साथ ही **[@MoiraToki](https://github.com/MoiraToki)** ([PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)) का धन्यवाद।
- **प्रारंभिक PR योगदानकर्ताओं को अतिरिक्त श्रेय**: **[@Lopution](https://github.com/Lopution)** ([PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)), **[@huron09280](https://github.com/huron09280)** ([PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)), **[@kyrie21z](https://github.com/kyrie21z)** ([PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)), **[@startips](https://github.com/startips)** ([PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)), **[@LC9999216](https://github.com/LC9999216)** ([PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)), **[@zaneS085](https://github.com/zaneS085)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Minggle](https://github.com/Minggle)** ([PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)), **[@Evander-8](https://github.com/Evander-8)** ([PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)), **[@lilicocon](https://github.com/lilicocon)** ([PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)), **[@Radiummm](https://github.com/Radiummm)** ([PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)), **[@ltppp](https://github.com/ltppp)** ([PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)), **[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)** ([PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)), **[@specific-person](https://github.com/specific-person)** ([PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)), **[@Viel0320](https://github.com/Viel0320)** ([PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)) और **[@Uki1206](https://github.com/Uki1206)** ([PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)) का धन्यवाद।
- **v0.9.4 चक्र के PR योगदानकर्ता**: **[@YL1N](https://github.com/YL1N)** ([PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)), **[@c30w](https://github.com/c30w)** ([PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)), **[@molo-wzq](https://github.com/molo-wzq)** ([PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)), **[@xavix-bit](https://github.com/xavix-bit)** ([PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)), **[@shingoxy](https://github.com/shingoxy)** ([PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)), **[@nanyeglm](https://github.com/nanyeglm)** ([PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)), **[@NearCai](https://github.com/NearCai)** ([PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)), **[@Suzukitakeko](https://github.com/Suzukitakeko)** ([PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)), **[@fanglaosi](https://github.com/fanglaosi)** ([PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)), **[@deity6](https://github.com/deity6)** ([PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)), **[@lzk1999](https://github.com/lzk1999)** ([PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)) और **[@Boyi-Yu](https://github.com/Boyi-Yu)** ([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)) का धन्यवाद।
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **v1.0.2–v1.0.23 PR और Issue योगदानकर्ता**: **[@NUTTCHGROUP](https://github.com/NUTTCHGROUP)** ([PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199) · [PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200) · [PR #220](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/220) · [PR #221](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/221) · [PR #222](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/222) · [PR #223](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/223)), **[@XiangYu-BD](https://github.com/XiangYu-BD)** ([PR #205](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/205)), **[@china-ztl](https://github.com/china-ztl)** ([PR #209](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/209)), **[@ofri-peretz](https://github.com/ofri-peretz)** ([PR #226](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/226)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #227](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/227)), **[@c30w](https://github.com/c30w)** ([PR #236](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/236) · [PR #248](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/248)), **[@Blackwatch927](https://github.com/Blackwatch927)** ([PR #239](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/239) · [PR #241](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/241) · [PR #254](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/254) · [PR #255](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/255) · [PR #256](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/256)), **[@Jia131313](https://github.com/Jia131313)** ([PR #240](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/240)), **[@EucalyZ](https://github.com/EucalyZ)** ([PR #243](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/243)), **[@Norman-w](https://github.com/Norman-w)** ([PR #247](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/247) · [Issue #246](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/246)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #249](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/249)), **[@Cloudy0717](https://github.com/Cloudy0717)** ([PR #250](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/250) · [PR #257](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/257)), **[@2730184513](https://github.com/2730184513)** ([PR #260](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/260) · [PR #261](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/261)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #262](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/262) · [Issue #252](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/252)), **[@M-Yi-M](https://github.com/M-Yi-M)** ([Issue #266](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/266)), **[@RingoCrystal](https://github.com/RingoCrystal)** ([Issue #264](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/264) · [Issue #265](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/265)), **[@songerzj](https://github.com/songerzj)** ([Issue #263](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/263)), **[@Dabuguo9jiaru](https://github.com/Dabuguo9jiaru)** ([Issue #242](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/242)) और **[@xinluoxueyuan](https://github.com/xinluoxueyuan)** ([Issue #230](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/230)) का धन्यवाद।
- **क्लाइंट इंटरफ़ेस स्थानीयकरण अपस्ट्रीम**: Antigravity का चीनी स्थानीयकरण [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (Release `v2.34.0`) पर आधारित है; aabbWei और antigravity-cn-community योगदानकर्ताओं को धन्यवाद। लाइसेंस और कॉपीराइट सूचनाएँ [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) में देखें।

### 👥 योगदानकर्ता अवतार (Contributor Avatars)

प्रथम PR या Issue योगदान के क्रम में। GitHub प्रोफ़ाइल देखने के लिए किसी भी अवतार पर क्लिक करें।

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

## लेखक

[ELVISCHEN](https://github.com/elviscjn-cjn).
