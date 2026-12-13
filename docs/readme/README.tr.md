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
    <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.hi.md">हिन्दी</a> · <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <b>Türkçe</b> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Antigravity’deki her bağlam penceresi, token ve kota tek bakışta.</h2>

<p align="center">
  Antigravity Masaüstü ve VS Code için çift modlu bağlam panelleri, SQLite kullanım merkezi, paylaşımlı kota panosu, atomik çoklu hesap geçişi ve yerleşik ayar uzantıları.<br />
  Harici bağımlılık yok. `app.asar` yamalamadan resmi yerel eklenti modunu, kalıcı ASAR kurulumunu ve güncelleme sonrası otomatik kurtarmayı destekler.
</p>

<h3 align="center">
  <a href="#-hızlı-başlangıç-quick-start"><ins>Hızlı Başlangıç</ins></a>
  &nbsp;·&nbsp;
  <a href="#-yapay-zeka-ajanları-için-tek-tıkla-kurulum-for-ai-agents"><ins>Yapay Zeka Kurulumu</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Release İndir →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/tr/hero.webp" alt="Antigravity Context Viewer ayrıntılı bağlam ve kullanım genel görünümü" width="960" />
</p>

## Temel Özellikler (Features)

<table>
<tr>
<td width="46%" valign="middle">

### Çift Modlu Bağlam Paneli ve Model Bazlı Bütçeler

Sade **Kompakt Özet Paneli** ile başlar (5 dk Prompt Cache geri sayımı, ilk 3 kalıcı temel yük dağılımı ve haftalık hız göstergesi) ve tek tıkla tam ekran sekme, yan panel ve 3 sütunlu düzene boşluksuz uyum sağlayan **12 kartlı Tam Oturum Paneline** genişler. Tek tık/alan seçimi grafik senkronizasyonu, kutucuk sıralama, token harcamadan yerel devir istemi üretimi ve sıkıştırma takibi içerir.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/tr/feature-context.webp" alt="Oturum Paneli, model bağlam ayarları ve sıkıştırma ilerlemesi görünümü" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Kullanım Merkezi, SQLite Defteri ve Kota Panosu

Büyük geçmişleri OOM olmadan anında açan `node:sqlite` defteri (Tüm Zamanlar, Bugün, Bu Ay, Bu Yıl — Masaüstü & CLI), hücre bazlı özelleştirilebilir 5 seviyeli ısı haritası ve hesap filtresi. Canlı 5H/7D bakiyeleri, gerçek tüketime göre token tahmini, haftalık hız aşım uyarısı ve `tok/s` ile `TTFT` karşılaştırması sunar.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/tr/feature-usage-quota.webp" alt="Kullanım özeti, model kota panosu ve hız karşılaştırması görünümü" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Model Analitiği, Referans Maliyet ve Önbellek Tasarrufu

Model başına yeni girdi, önbellek okuma ve isabet oranını ayırır. Kayıtlı kullanımı çoklu para birimli abonelikle kıyaslanan API referans maliyetine çevirir (yalnızca referans) ve istekleri tek tek denetler.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/tr/feature-analytics-cost.webp?v=2" alt="Model bazlı analiz, tahmini API maliyeti, canlı istekler ve önbellek kayıtları görünümü" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 3B Aylık Trend Görselleştirmeleri

Günlük Nabız, Haftalık Sırt Çizgisi ve Aylık Radyal Kadran görünümleriyle günlük dalgalanmaları, haftalık ritmi ve aylık zirveleri tek ekranda karşılaştırın.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/tr/feature-monthly-charts.webp?v=2" alt="Aylık aktivite dalgası, haftalık dağılım grafiği ve aylık döngü kadranı görünümü" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Üretkenlik Araçları ve Dengeli Varsayılanlar

Uzun kod bloklarını (`>12` satır) otomatik daraltma ve düz metin kopyalama, yan çubuk hızlı sabitleme, arşiv filtreli 9 durumlu oturum kapsülleri, sohbet dosya bağlantılarında sağ tıkla Explorer/Finder’da gösterme ve güvenli önizleme, tek tıkla dışa aktarma (`.md` / `.html` / `.pdf`) ve "Yeni Sohbete Dallandır". Görsel efektler ve gelişmiş özellikler (4 renkli parlama, dinamik optik arka plan, `Tab` tahmini, proje kuralları ve tarihli proje belleği) ilk kurulumda kapalıdır.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/tr/feature-interactions.webp?v=2" alt="Dört renkli giriş kutusu ışığı, radyal hızlı menü, yeni sohbete dallanma ve sonraki cümle önerisi görünümü" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Atomik Çoklu Hesap Geçişi, İzole CLI ve Webhook’lar

Antigravity’nin yerleşik ayarlarına entegre 9 kategori ve geri alma destekli **Antigravity `2.40.0` çift yuvalı kimlik bilgisi (`slottedTokenStorage`)** atomik geçişi. Panelden hesap bazlı izole `agy` CLI (`--app_data_dir`) başlatın, Webhook bildirimleri (WeCom, Feishu, DingTalk, Telegram, Bark, Discord, Generic JSON) ve TUN’suz yerel proxy yönetin.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/tr/feature-settings.webp?v=2" alt="Yerleşik ayarlar menüsü, görünüm ve dil, üst çubuk, çoklu hesap yönetimi, sıkıştırma kuralları ve yerel proxy görünümü" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>Tam arayüz genel görünümünü aç</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/tr/overview-grid.webp?v=2" alt="Antigravity Context Viewer tüm arayüz genel görünümü" width="100%" />
</p>
</details>

---

## Kapsam, Platform Uyumluluğu ve Arayüz Dilleri

- **Bağlam ve Proxy Sınırları**: Gerçek kapasite model, istemci ve sunucu sınırlarına bağlıdır. Model ayarları yalnızca bütçeyi yapılandırır, aktif sohbet modelini değiştirmez. TUN’suz proxy kendi yerel proxy’nizi kullanır.
- **21 Yerleşik Dil**: Hem masaüstü paneli hem VS Code uzantısı tüm sekmelerde, grafiklerde ve ayarlarda anında geçişli **21 dil** içerir (`src/renderer/i18n.js`).
- **İstemci Yerelleştirme ve Lisans**: Masaüstü arayüzü [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (`v2.34.0`–`v2.39.0+`) temelinde Basitleştirilmiş Çince ve İngilizce arasında geçiş yapar. Ayrıntılar [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

<details>
<summary><b>2.34.0–2.40.0+ Uyumluluk ve macOS İmza Koruması</b></summary>

Standart, Yerel Eklenti ve VS Code sürümleri Windows’ta doğrulandı; macOS ve Linux için çapraz platform koruyucu ve disk değiştirmeyen çalışma modu sunulur:

- **Antigravity `2.34.0–2.40.0+` Uyumluluğu**: `2.34.0` `loadHubWindowUrl`, `2.39.0` birleşik izin menüsü & 5H limiti, `2.40.0` çift yuvalı geçiş & 3 sütun, yoğun PDF akıcı kare muafiyeti (Issue #265), Windows `BaseWindow + WebContentsView` DPI güvenli sürükleme/çift tık büyütme (Issue #266) ve macOS `LaunchAgent` `Interactive` önceliği (Issue #246).
- **macOS `ElectronAsarIntegrity` ve İmza**: `node cli.js check` imza ve ASAR bütünlüğünü denetler. İmzalı `.app` paketlerinde `app.asar`’a dokunmadan **Resmi Yerel Eklenti Modu** veya **`node cli.js watch`** kullanın.
- **CDP Çalışma Zamanı Yerelleştirme Sınırları**: Yalnızca yerel CDP katmanında çalışır, `app.asar` değiştirilmez; yerel OS menüleri orijinal dilinde kalır.
- **macOS Tek Dock Simgesi + LaunchAgent**: `node cli.js launcher:remove` ardından `node cli.js autostart:enable --live-only --no-launch --relaunch --keep-alive --force` çalıştırın.

</details>

---

## 🤖 Yapay Zeka Ajanları İçin Tek Tıkla Kurulum (For AI Agents)

Bu depoyu bir yapay zeka asistanına verirken şunu söylemeniz yeterli: **"Bu depodaki `AGENTS.md` veya `README.md` dosyasını oku ve bağlam görüntüleyici ile token panosunu kur."**

Ajan resmi yerel eklentiyi (önerilen, disk yaması yok) veya kalıcı ASAR kurulumunu yapabilir. **Ana işlem modülleri güncellendiğinde Antigravity’yi tamamen yeniden başlatın:**

```bash
# Seçenek A (Önerilen): Resmi yerel eklenti (app.asar değişmez)
node cli.js install-plugin

# Seçenek B: Kalıcı ASAR kurulumu + kurtarma koruyucusu
node cli.js install

# Antigravity’yi (sistem tepsisi dahil) tamamen kapatıp açın ve doğrulayın:
node cli.js status
```

> [!IMPORTANT] **Yapay Zeka Ajanı Kuralları ([`AGENTS.md`](../../AGENTS.md))**:
> - **Harici bağımlılık yok**: Yerleşik saf Node.js ASAR motoru ([`lib/asar-engine.js`](../../lib/asar-engine.js)); `npm install` gerekmez.
> - **`node cli.js live` kapsamı**: Yalnızca ön uç arayüzü günceller; `lib/meter-main.js` veya arka plan modüllerini yeniden yüklemez.
> - **Sohbet içinden ana işlemi zorla kapatmayın**: `status` kontrolünden önce kullanıcının `Antigravity.exe`’yi elle yeniden başlatmasını bekleyin.
> - **Bütünlük ve sınırlar**: Değiştirilmemiş dosyaların SHA-256 doğrulamasını yapar; bütçe görünümü sunucu onayını garanti etmez.

---

## 🚀 Hızlı Başlangıç (Quick Start)

### Seçenek 1: Resmi Yerel Eklenti Modu (Önerilen, Disk Yamasız)

- **Elle Kurulum**: [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) üzerinden `antigravity-context-viewer_<version>_plugin.zip` indirin, `context-viewer` klasörünü `~/.gemini/config/plugins/` içine çıkarın ve **Customizations / Plugins** altından etkinleştirin.
- **CLI ile**:

```bash
node cli.js install-plugin
node cli.js uninstall-plugin
```

### Seçenek 2: Tek Tıkla Betikler (Kalıcı ASAR + Otomatik Kurtarma)

- **Windows**: [`install.bat`](../../install.bat) veya [`uninstall.bat`](../../uninstall.bat) dosyasına çift tıklayın.
- **macOS / Linux**: `./install.sh` ([`install.sh`](../../install.sh)) veya `./uninstall.sh` ([`uninstall.sh`](../../uninstall.sh)) çalıştırın.

### Seçenek 3: CLI Yöneticisi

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

Eski bir `cli.js` `update` veya `install-plugin` komutunu tanımıyorsa [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases) üzerinden en güncel paketi indirin.

### Seçenek 4: VS Code Uzantısı (.vsix)

**Visual Studio Code** üzerinde doğrulandı — 21 dil ve sıkı çalışma alanı izolasyonu.

- **Release’ten Kurulum**: `antigravity-context-viewer_<version>.vsix` indirin ve `code --install-extension antigravity-context-viewer_<version>.vsix` çalıştırın.
- **Kaynaktan Derleme**: `npm run build:renderer && node scripts/build-vscode.js` (çıktı `dist/vscode/`).
- **Sınırlar**: Durum çubuğu, yan panel, tam editör sekmesi, oturum dışa aktarma ve yerel bellek/beceri/MCP dosyalarını doğrudan açma. Yalnızca masaüstüne özel işlevler gizlenir.

---

## 🧪 Otomatik Testler (Testing)

```bash
npm test
```

Tüm regresyon paketini ve temizlik denetimini çalıştırmak için `npm test` komutunu kullanın. Python ek tarayıcı testleri: `python -m unittest tests/attachment_scan_test.py`.

---

## 📁 Depo Yapısı (Repository Structure)

```text
antigravity-context-viewer/
├── cli.js                                  # Birleşik CLI girişi (lib/ ve düz ZIP düzeniyle uyumlu)
├── package.json / plugin.json / mcp_config.json # Paket ve resmi eklenti bildirimleri
├── AGENTS.md                               # Yapay zeka ajanları için kurulum ve doğrulama kılavuzu
├── README.md / LICENSE / THIRD_PARTY_NOTICES.md # Ana README, MIT lisansı ve üçüncü taraf bildirimleri
├── install.bat / install.sh / uninstall.*  # Çapraz platform tek tıkla kurulum/geri yükleme betikleri
├── lib/                                    # 40 dahili çalışma modülü (sürüm ZIP’lerinde otomatik düzleşir)
│   ├── asar-engine.js                      # Bağımlılıksız saf Node.js ASAR motoru
│   ├── install.js / restore.js / host-guard.js # ASAR kurucu, geri yükleme ve güncelleme koruyucusu
│   ├── native-plugin-installer.js / live-host.js / live-i18n.js # Yerel eklenti, köprü ve CDP i18n
│   ├── meter-main.js / meter-core.js / meter-collector.js / meter-storage.js # Kancalar, sayaç ve SQLite
│   ├── meter-accounts.js / meter-webhook.js / meter-cli-launcher.js # Çift yuva, Webhook ve izole CLI
│   ├── meter-session-export.js / meter-context-unlock.js / meter-enhance.js # Dışa aktarma, kilit açma, geliştirme
│   ├── meter-renderer.js                   # Derlenmiş arayüz paketi (src/renderer/ kaynağından)
│   └── attachment_scan.py                  # Salt okunur ek çözümleyici (Office / PDF / Code)
├── src/renderer/                           # Modüler arayüz kaynakları (kompakt, 12 kart, 21 locales/)
├── sidecars/panel/                         # Resmi Sidecar paneli ve hafif MCP girişi
├── ide/vscode/                             # VS Code uzantı kaynağı ve 21 package.nls.*.json
├── i18n/                                   # İstemci sözlüğü ve çalışma motoru
├── autoguard/ / rehydrate/ / unlock/       # PreToolUse koruması, sıkıştırma sonrası geri yükleme ve kilit açma
├── scripts/                                # Derleme, 6 platform/eklenti/VSIX paketleyici ve statik kapılar
├── tests/                                  # Tüm 143 JS regresyon testi ve Python testleri
├── assets/                                 # Koyu/açık simgeler ve marka varlıkları
└── docs/                                   # Tasarım, sürüm notları, katkıda bulunanlar ve 20 dil docs/readme/
```

---

## 🛡️ Güvenlik ve Şeffaflık (Security & Transparency)

- **Amaç**: İsteğe bağlı `scripts/cli-window-helper.exe` (tek kaynak [`scripts/cli-window-helper.cs`](../../scripts/cli-window-helper.cs)) yalnızca yeni `agy` CLI penceresini ortalar ve odaklar; ağ veya arka plan işlemi içermez.
- **Doğrulanabilir Derleme**: Git’te hazır ikili yoktur; GitHub Actions (`windows-latest`, `.NET Framework 4.0`) üzerinde `.sha256` doğrulamasıyla kaynaktan derlenir.
- **Elle Yeniden Derleme**:
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **Antivirüs Uyarıları ve Güvenli Geri Dönüş**: `scripts/cli-window-helper.exe` veya `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe` dosyasını silin; `lib/meter-cli-launcher.js` otomatik olarak `cmd.exe /d /k` kullanır.

---

## 🤝 Topluluk ve Teşekkürler (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**: Bu proje LINUX DO topluluğunu destekler ve takdir eder; tüm topluluk üyelerini fikir alışverişine bekleriz.
- **Özgün bağlam kilit açma çözümü**: Bağlam uzunluğu sınırı analizi ve yama yaklaşımını paylaşan **Linux.do @23375** kullanıcısına teşekkürler (<https://linux.do/t/topic/3117832>).
- **PR #3 (Çok modlu bağlam kilit açma ve agy CLI araç zinciri)**: `ORIG / CONST / DYN` modları, deneysel geçersiz kılma kapısı analizi, `cli_serializer_max_ctx` hizalaması ile platformlar arası `unlock/` araçları ve belgeleri için **[@anyu0804](https://github.com/anyu0804)** kullanıcısına teşekkürler.
- **PR #4 (Sistem geliştirme merkezi ve halüsinasyon önleyici istemler)**: Sistem istemi `0~4` sadeleştirme kademeleri, halüsinasyon önleyici kısıtlar, Çince oturum başlıkları, marka görünümü ve önerilen yapılandırma sistemi için **[@Jia131313](https://github.com/Jia131313)** kullanıcısına teşekkürler.
- **PR #7 / #12 (Model kalan kota halkası, çift pencere ve tema/Opt-in koruması)**: **[@Azreal2021](https://github.com/Azreal2021)** ve **[@Andrew-liu](https://github.com/Andrew-liu)** kullanıcılarına teşekkürler.
- **PR #9 (2.31+ model fiyatlandırması, paylaşımlı havuz eşleştirmesi ve üç kaynaklı gerçek zamanlı defter senkronizasyonu)**: **[@MoiraToki](https://github.com/MoiraToki)** kullanıcısına teşekkürler.
- **PR #11 (Sandbox Preload yerelleştirme yapılandırma kapısının güvenli okunması)**: **[@yinshengphy](https://github.com/yinshengphy)** kullanıcısına teşekkürler.
- **PR #13 (Dinamik açılır pencere çapa konumlandırması ve genişleme titreşim önleme)**: **[@nocoo](https://github.com/nocoo)** kullanıcısına teşekkürler.
- **PR #14 (macOS uyumluluk değerlendirme referansı)**: **[@nokiy](https://github.com/nokiy)** kullanıcısına teşekkürler.
- **Issue #17 (`cli-window-helper` VirusTotal tespiti izleme, belge şeffaflığı ve Windows CI kaynak derleme önerisi)**: **[@riandycandra](https://github.com/riandycandra)** kullanıcısına teşekkürler.
- **PR #21 (Geleneksel Çince panel çevirilerinin iyileştirilmesi)**: **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)** kullanıcısına teşekkürler.
- **Issue #22 (GitHub API hız sınırı durumunda resmi Atom/Web güncelleme yedek çözümü)**: **[@zhao33079-zhao](https://github.com/zhao33079-zhao)** kullanıcısına teşekkürler.
- **v0.9.0 kod birleştirme katkı sahipleri**: **[@Tswatery](https://github.com/Tswatery)** ([PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)), **[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)** ([PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)) ve **[@yuanyang749](https://github.com/yuanyang749)** ([PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)) kullanıcılarına teşekkürler.
- **v0.9.0 benimsenen çözümler ve uyumluluk katkı sahipleri**: **[@JYPYYy](https://github.com/JYPYYy)** ([PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)), **[@Nymph-Beta](https://github.com/Nymph-Beta)** ([Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)), **[@Staaaying](https://github.com/Staaaying)** ([PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)), **[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)** ([PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)), **[@Fengsuid](https://github.com/Fengsuid)** ([PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)), **[@1-pluto1](https://github.com/1-pluto1)** ([PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)), **[@lllhhhh](https://github.com/lllhhhh)** ([PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)), **[@unie774](https://github.com/unie774)** ([PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)), **[@XiangZheng2283](https://github.com/XiangZheng2283)** ([Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)), **[@BetterThanAny](https://github.com/BetterThanAny)** ([Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)), **[@jinyue806](https://github.com/jinyue806)** ([Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)), **[@Jeffgithub0029](https://github.com/Jeffgithub0029)** ([Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)), **[@x1051445024](https://github.com/x1051445024)** ([PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)), **[@Hirasawa8](https://github.com/Hirasawa8)** ([PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)), **[@shixin08052](https://github.com/shixin08052)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Xuhang0607](https://github.com/Xuhang0607)** ([PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)), **[@Jemiking](https://github.com/Jemiking)** ([PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)) ve **[@awu5425](https://github.com/awu5425)** ([PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)) ile **[@MoiraToki](https://github.com/MoiraToki)** ([PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)) kullanıcılarına teşekkürler.
- **Erken dönem PR katkı sahipleri ek kredileri**: **[@Lopution](https://github.com/Lopution)** ([PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)), **[@huron09280](https://github.com/huron09280)** ([PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)), **[@kyrie21z](https://github.com/kyrie21z)** ([PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)), **[@startips](https://github.com/startips)** ([PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)), **[@LC9999216](https://github.com/LC9999216)** ([PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)), **[@zaneS085](https://github.com/zaneS085)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Minggle](https://github.com/Minggle)** ([PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)), **[@Evander-8](https://github.com/Evander-8)** ([PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)), **[@lilicocon](https://github.com/lilicocon)** ([PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)), **[@Radiummm](https://github.com/Radiummm)** ([PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)), **[@ltppp](https://github.com/ltppp)** ([PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)), **[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)** ([PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)), **[@specific-person](https://github.com/specific-person)** ([PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)), **[@Viel0320](https://github.com/Viel0320)** ([PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)) ve **[@Uki1206](https://github.com/Uki1206)** ([PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)) kullanıcılarına teşekkürler.
- **v0.9.4 dönemi PR katkı sahipleri**: **[@YL1N](https://github.com/YL1N)** ([PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)), **[@c30w](https://github.com/c30w)** ([PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)), **[@molo-wzq](https://github.com/molo-wzq)** ([PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)), **[@xavix-bit](https://github.com/xavix-bit)** ([PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)), **[@shingoxy](https://github.com/shingoxy)** ([PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)), **[@nanyeglm](https://github.com/nanyeglm)** ([PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)), **[@NearCai](https://github.com/NearCai)** ([PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)), **[@Suzukitakeko](https://github.com/Suzukitakeko)** ([PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)), **[@fanglaosi](https://github.com/fanglaosi)** ([PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)), **[@deity6](https://github.com/deity6)** ([PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)), **[@lzk1999](https://github.com/lzk1999)** ([PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)) ve **[@Boyi-Yu](https://github.com/Boyi-Yu)** ([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)) kullanıcılarına teşekkürler.
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **v1.0.2–v1.0.23 PR ve Issue Katkıda Bulunanlar**: **[@NUTTCHGROUP](https://github.com/NUTTCHGROUP)** ([PR #199](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/199) · [PR #200](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/200) · [PR #220](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/220) · [PR #221](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/221) · [PR #222](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/222) · [PR #223](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/223)), **[@XiangYu-BD](https://github.com/XiangYu-BD)** ([PR #205](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/205)), **[@china-ztl](https://github.com/china-ztl)** ([PR #209](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/209)), **[@ofri-peretz](https://github.com/ofri-peretz)** ([PR #226](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/226)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #227](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/227)), **[@c30w](https://github.com/c30w)** ([PR #236](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/236) · [PR #248](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/248)), **[@Blackwatch927](https://github.com/Blackwatch927)** ([PR #239](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/239) · [PR #241](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/241) · [PR #254](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/254) · [PR #255](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/255) · [PR #256](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/256)), **[@Jia131313](https://github.com/Jia131313)** ([PR #240](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/240)), **[@EucalyZ](https://github.com/EucalyZ)** ([PR #243](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/243)), **[@Norman-w](https://github.com/Norman-w)** ([PR #247](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/247) · [Issue #246](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/246)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #249](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/249)), **[@Cloudy0717](https://github.com/Cloudy0717)** ([PR #250](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/250) · [PR #257](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/257)), **[@2730184513](https://github.com/2730184513)** ([PR #260](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/260) · [PR #261](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/261)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #262](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/262) · [Issue #252](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/252)), **[@M-Yi-M](https://github.com/M-Yi-M)** ([Issue #266](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/266)), **[@RingoCrystal](https://github.com/RingoCrystal)** ([Issue #264](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/264) · [Issue #265](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/265)), **[@songerzj](https://github.com/songerzj)** ([Issue #263](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/263)), **[@Dabuguo9jiaru](https://github.com/Dabuguo9jiaru)** ([Issue #242](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/242)) ve **[@xinluoxueyuan](https://github.com/xinluoxueyuan)** ([Issue #230](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/230)) kullanıcılarına teşekkürler.
- **İstemci arayüz yerelleştirme üst kaynağı**: Antigravity arayüz yerelleştirmesi [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (Release `v2.34.0`) projesine dayanır; aabbWei ve antigravity-cn-community katkı sahiplerine teşekkürler. Lisans ve telif hakkı bildirimleri için [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md) dosyasına bakın.

### 👥 Katkıda Bulunanlar (Contributor Avatars)

İlk PR veya issue katkısına göre sıralıdır. GitHub profili için herhangi bir avatara tıklayın.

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

## Yazar

[ELVISCHEN](https://github.com/elviscjn-cjn).
