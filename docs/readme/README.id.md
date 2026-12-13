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
    <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.hi.md">हिन्दी</a> · <b>Bahasa Indonesia</b> · <a href="README.vi.md">Tiếng Việt</a> · <a href="README.th.md">ไทย</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Pantau setiap konteks dan token di Antigravity secara menyeluruh.</h2>

<p align="center">
  Menghadirkan pemantauan konteks, dasbor kuota model, perbandingan kecepatan generasi, riwayat penggunaan, dan pengaturan bawaan terintegrasi untuk klien desktop Antigravity.<br />
  Siap pakai tanpa dependensi eksternal — mendukung instalasi permanen maupun mode langsung tanpa mengubah file di disk.
</p>

<h3 align="center">
  <a href="#-mulai-cepat-quick-start"><ins>Instalasi Cepat</ins></a>
  &nbsp;·&nbsp;
  <a href="#-instruksi-instalasi-sekali-klik-untuk-agen-ai-for-ai-agents"><ins>Instalasi Agen AI</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Unduh Release →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/id/hero.webp" alt="Ringkasan detail konteks dan penggunaan Antigravity Context Viewer" width="960" />
</p>

## Fitur Utama (Features)

<table>
<tr>
<td width="46%" valign="middle">

### Panel Sesi & Pengaturan Konteks Model

Gabungkan rincian token, latensi, tren, dan jejak eksekusi dalam tata letak preset atau kustom. Atur anggaran konteks per model secara terpisah dengan perbedaan jelas antara pengaturan lokal dan batas aktual server, serta pantau progres kompresi konteks di tab tersendiri.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/id/feature-context.webp" alt="Demo Panel Sesi, pengaturan konteks model, dan progres kompresi" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Statistik Penggunaan, Dasbor Kuota & Perbandingan Kecepatan

Pantau penggunaan desktop dan CLI secara total, harian, bulanan, dan tahunan dengan heatmap aktivitas 5 tingkat yang warnanya dapat disesuaikan per level. Bilah atas dan dasbor menampilkan sisa kuota bersama 5 jam dan mingguan beserta hitung mundur reset secara real-time, sekaligus membandingkan kecepatan output (tok/s) dan latensi token pertama (TTFT) dari riwayat lokal.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/id/feature-usage-quota.webp" alt="Demo statistik penggunaan pribadi, dasbor kuota model, dan perbandingan kecepatan" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Analitik per Model, Estimasi Biaya & Penghematan Cache

Rinci input baru, pembacaan cache, dan rasio hit (hit rate) per model. Konversi pemakaian tercatat menjadi estimasi biaya API untuk dibandingkan dengan harga langganan (hanya sebagai referensi, bukan tagihan aktual). Periksa permintaan langsung dan penghematan dari penggunaan ulang cache secara detail.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/id/feature-analytics-cost.webp?v=2" alt="Demo analitik per model, estimasi biaya API, permintaan langsung, dan catatan cache" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Visualisasi Tren Bulanan

Tiga tampilan grafik bawaan: grafik pulsa bulanan, grafik distribusi mingguan (ridgeline), dan diagram lingkaran bulanan. Bandingkan fluktuasi harian, sebaran aktivitas mingguan, dan puncak konsumsi dalam satu layar.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/id/feature-monthly-charts.webp?v=2" alt="Demo grafik pulsa bulanan, grafik distribusi mingguan, dan diagram lingkaran bulanan" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Cahaya Ambien, Menu Radial & Obrolan Lebih Efisien

Kustomisasi efek cahaya ambien empat warna pada kotak input dan menu pintasan radial yang terbuka dari cincin bilah atas. Buat cabang ke obrolan baru dari balasan mana pun dalam satu klik sambil menjaga konteks sebelumnya, dan tekan `Tab` untuk menerima saran kalimat berikutnya.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/id/feature-interactions.webp?v=2" alt="Demo cahaya ambien kotak input, menu pintasan radial, cabang obrolan baru, dan saran kalimat via Tab" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Pusat Pengaturan Bawaan & Multi-Akun

9 kategori pengaturan terintegrasi langsung ke menu pengaturan bawaan Antigravity: tampilan & bahasa, bilah atas 5 slot & kapsul, bilah bawah & statistik balasan, manajemen kuota multi-akun, aturan kompresi & jawaban, proksi lokal tanpa TUN, serta pemulihan pembaruan dan diagnostik.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/id/feature-settings.webp?v=2" alt="Demo menu pengaturan bawaan, tampilan bahasa, kapsul bilah atas, multi-akun, aturan kompresi, dan proksi" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>Lihat ringkasan lengkap seluruh layar antarmuka</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/id/overview-grid.webp?v=2" alt="Ringkasan lengkap antarmuka Antigravity Context Viewer" width="100%" />
</p>
</details>

---

## Batasan Penggunaan, Kompatibilitas Platform & Bahasa Antarmuka

- **Batasan Konteks & Proksi**: Efek aktual pengaturan konteks bergantung pada batas model, klien, dan server — tidak berarti semua model dapat diperluas tanpa batas. Daftar model hanya mengatur anggaran konteks dan tidak menggantikan pemilihan model obrolan aktif di klien. Mode tanpa TUN membutuhkan proksi lokal yang aktif dan bukan layanan jaringan gratis.
- **21 Bahasa Panel Plugin**: Panel dilengkapi **21 bahasa antarmuka bawaan** (简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Italiano, Русский, Українська, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, Türkçe, Nederlands, Polski, Norsk bokmål) dengan peralihan instan dan penyimpanan permanen untuk seluruh tab, grafik, estimasi biaya, dan halaman pengaturan (`src/renderer/i18n.js`).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Lokalisasi Klien & Lisensi**: Antarmuka klien desktop mendukung peralihan antara **Tionghoa Sederhana (简体中文)** dan **Inggris Asli**. Lokalisasi Tionghoa Antigravity berbasis [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (paket lokal Release `v2.34.0`) — terima kasih kepada aabbWei dan kontributor antigravity-cn-community. Teks lisensi MIT lengkap dan pemberitahuan hak cipta tersedia di [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md). Karena repositori kamus Tionghoa Tradisional eksternal `qqxpee/antigravity2-cn` tidak mencantumkan lisensi sumber terbuka, versi ini tidak menyertakan kamus klien Tionghoa Tradisional; opsi 繁體中文 hanya berlaku untuk panel plugin.

<details>
<summary><b>Perlindungan Tanda Tangan macOS & Batasan Lokalisasi Runtime Tanpa Modifikasi Disk</b></summary>

Saat ini verifikasi pada perangkat nyata terutama dilakukan di klien desktop Windows. Batasan kompatibilitas dan pemeriksaan integritas macOS adalah sebagai berikut:

- **Jangkar Pemuatan Jendela 2.34.0 (`loadHubWindowUrl`)**: Telah diadaptasi dan diverifikasi melalui pengujian otomatis lintas platform untuk instalasi, pembaruan, dan pemulihan.
- **macOS `ElectronAsarIntegrity` & Penandatanganan Bundel Aplikasi**: `node cli.js check` memeriksa tanda tangan dan integritas ASAR terlebih dahulu. Untuk `.app` dengan `ElectronAsarIntegrity` aktif atau bertanda tangan penerbit, `install` dan `recover` secara default memblokir modifikasi disk dan merekomendasikan mode tanpa modifikasi disk **`node cli.js watch`**. Mengubah `app.asar` memengaruhi verifikasi tanda tangan dan dapat menyebabkan klien atau `language_server` untuk tugas terjadwal gagal dijalankan.
- **Batasan Lokalisasi Runtime CDP Tanpa Modifikasi Disk**: Lokalisasi runtime yang disuntikkan melalui `watch` / `live --chinese` / `chinese:enable --live` atau sakelar panel pengaturan Context Viewer sepenuhnya berjalan di lapisan render loopback CDP lokal tanpa mengubah `app.asar` maupun `language_server`. Secara default hanya disuntikkan ke jendela render utama dan sub-frame bawaan `plugin://` dalam daftar putih Antigravity (tidak memengaruhi plugin UI Marketplace pihak ketiga maupun MCP App kustom); **menu bilah atas bawaan Electron (File/Edit/View), menu baki sistem, dan dialog bawaan OS** tidak dapat diterjemahkan melalui CDP; setelah menonaktifkan lokalisasi runtime, muat ulang (`Cmd/Ctrl+R`) atau mulai ulang jendela untuk mengembalikan DOM bahasa Inggris asli; untuk menonaktifkan/menghapus sepenuhnya jalankan `node cli.js chinese:disable --live && node cli.js stop-watch && node cli.js autostart:disable` sementara tanda tangan resmi tetap tidak berubah.
- **Catatan Cakupan Perangkat Nyata**: Tidak tersedia Mac fisik selama pembangunan rilis ini, sehingga cold start nyata di macOS, perilaku tanda tangan sistem Keychain/TCC, dan interaksi `watch` di perangkat nyata masih menunggu konfirmasi komunitas. Dukungan khusus IDE sedang direncanakan dan dikembangkan.

</details>

---

## 🤖 Instruksi Instalasi Sekali Klik untuk Agen AI (For AI Agents)

Jika Anda menyerahkan repositori ini kepada asisten AI untuk diinstal, cukup katakan: **“Baca `AGENTS.md` atau `README.md` di repositori ini, lalu bantu saya menginstal penampil konteks dan dasbor token ini”**.

Agen AI cukup menjalankan perintah berikut di direktori root repositori untuk menyelesaikan instalasi permanen. **Restart penuh klien wajib dilakukan saat memutakhirkan proses utama, preload, atau modul baru**:

```bash
# 1. Tulis ASAR dan semua modul plugin secara permanen
node cli.js install

# 2. Tutup sepenuhnya semua jendela Antigravity (termasuk “Quit” di ikon baki sistem) lalu buka kembali

# 3. Verifikasi status instalasi dan modul setelah restart
node cli.js status
```

> [!IMPORTANT] **Aturan Eksekusi & Verifikasi Agen AI (lihat [`AGENTS.md`](../../AGENTS.md))**:
> - **Tanpa Dependensi Eksternal**: Menggunakan mesin bongkar/kemas ASAR asli Node.js bawaan ([`asar-engine.js`](../../asar-engine.js)), tidak perlu menjalankan `npm install`.
> - **Cakupan Verifikasi `node cli.js live`**: Injeksi panas CDP tanpa modifikasi disk (serta hot-mount bawaan penginstal) **hanya memuat lapisan render frontend untuk memeriksa tata letak UI dan teks statis**; tidak dapat memperbarui hook proses utama (`meter-main.js`), jembatan `preload`, atau modul latar belakang baru (`meter-enhance.js`) pada proses yang sedang berjalan. Jangan jadikan `live` sebagai verifikasi pembaruan penuh.
> - **Jangan Paksa Hentikan Proses Host dari Dalam Obrolan**: Saat dijalankan dari dalam sesi Antigravity, jangan pernah menutup atau menghentikan paksa `Antigravity.exe`; setelah instalasi permanen, pengguna harus keluar sepenuhnya dan memulai ulang klien secara manual sebelum memeriksa `status`.
> - **Batasan Lokalisasi & Konteks**: Penginstal memeriksa SHA-256 file yang tidak dimodifikasi untuk mendeteksi perubahan tidak disengaja pada patch lain. Perubahan anggaran yang ditampilkan maupun pemuatan patch tidak berarti permintaan super panjang benar-benar disetujui oleh server.

---

## 🚀 Mulai Cepat (Quick Start)

### Metode 1: Skrip Sekali Klik (Cocok untuk Instalasi Manual Harian)

- **Windows**:
  - Instal / Perbarui: Klik ganda [`install.bat`](../../install.bat)
  - Copot / Pulihkan: Klik ganda [`uninstall.bat`](../../uninstall.bat)
- **macOS / Linux**:
  - Instal / Perbarui: `./install.sh`
  - Copot / Pulihkan: `./uninstall.sh`

### Metode 2: Manajer Baris Perintah CLI

```bash
# 1. Pemeriksaan kesehatan lingkungan (mendeteksi otomatis Node, jalur instalasi Antigravity, port CDP, dan Python)
node cli.js check

# 2. Instalasi sekali klik (injeksi ASAR permanen + hot-apply CDP instan pada jendela aktif)
node cli.js install

# 3. Hot-attach CDP tanpa modifikasi disk hanya pada jendela yang sedang berjalan (otomatis meluncurkan klien dengan port debug jika belum berjalan; untuk v2.33.0+ yang sudah dibuka tanpa port, terminal eksternal mendukung --relaunch untuk membuka ulang dengan mulus)
node cli.js live
node cli.js live --relaunch

# 3b. Mode daemon latar belakang tanpa modifikasi disk (direkomendasikan untuk macOS, menjaga tanda tangan resmi; otomatis menempel ulang saat jendela dimuat ulang dan keluar otomatis saat ditutup)
#     Jika chinese:enable --live telah diaktifkan secara permanen (atau argumen --chinese diberikan), otomatis menyuntikkan antarmuka Tionghoa Sederhana melalui CDP lokal (termasuk sub-frame bawaan plugin://)
node cli.js watch
node cli.js watch --chinese
node cli.js stop-watch

# 3d. Aktifkan/nonaktifkan Tionghoa Sederhana klien tanpa modifikasi disk (otomatis memakai mode runtime CDP di bawah perlindungan tanda tangan macOS tanpa mengubah app.asar)
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. Periksa dan unduh pembaruan tanpa modifikasi disk; watch akan mengambil alih versi baru yang telah diverifikasi
node cli.js update --check-only
node cli.js update

# 4. Lihat status instalasi saat ini dan penggunaan konteks sesi secara real-time
node cli.js status

# 5. Pulihkan app.asar asli sebelum instalasi tanpa kehilangan data
node cli.js restore

# 6. Instal dengan menentukan jalur klien kustom
node cli.js install --path "<path-to-app.asar>"

# 7. Lihat / terapkan / pulihkan peningkatan sistem (level prompt, judul Tionghoa, bahasa klien, dan tampilan merek)
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

Jika `cli.js` di folder plugin lama tidak mengenali perintah `update`, unduh paket plugin yang menyertakan perintah tersebut dari [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), ekstrak ke folder baru, lalu jalankan `node cli.js watch` dari sana. Pembaruan plugin terpisah dari pembaruan klien Antigravity. Jika tanda tangan macOS sudah rusak, pasang kembali klien resmi terlebih dahulu dan pastikan tugas terjadwal berjalan, baru gunakan `watch`.

---

## 🧪 Pengujian Otomatis (Testing)

```bash
npm test
```

Pengujian mencakup deduplikasi token, pelampauan batas server, perpindahan sesi, kegagalan penyimpanan, konfigurasi proksi, pengaturan langganan, dan status lapisan render. Pengujian pemindaian lampiran dapat dijalankan terpisah melalui `python -m unittest attachment_scan_test.py`. Pengujian otomatis tidak menggantikan verifikasi instalasi dan antarmuka di dalam klien host.

---

## 📁 Struktur Repositori (Repository Structure)

```text
antigravity-context-viewer/
├── assets/                                 # Ikon merek dan aset animasi promosi
│   ├── icon-dark.png / icon-light.png      # Ikon adaptif tema gelap dan terang
│   └── promo/                              # Gambar Hero README dan 6 demo fitur Animated WebP
├── asar-engine.js                          # Mesin kemas/bongkar ASAR asli Node.js tanpa dependensi eksternal
├── cli.js                                  # Antarmuka CLI terpadu (install / live / watch / status / check / restore / enhance*)
├── install.js                              # Orkestrator injeksi ASAR dan hot-mount runtime
├── restore.js                              # Orkestrator verifikasi cadangan asli dan pemulihan tanpa kehilangan
├── meter-main.js                           # Hook jendela proses utama Electron dan saluran IPC baca-saja
├── meter-core.js                           # Mesin estimasi konteks, statistik token, dan tokenisasi
├── meter-context-unlock.js                 # Mesin penulisan ulang mode panjang konteks Desktop/CLI dan pemulihan aman
├── meter-enhance.js                        # Mesin level prompt sistem 0~4, anti-halusinasi, dan penggantian judul Tionghoa sama panjang
├── i18n/                                   # Kamus dan runtime Tionghoa Sederhana klien (zh-CN.json / i18n-runtime.js)
├── unlock/                                 # Alat & dokumentasi unlock lintas platform PR #3 (language-server & agy-cli)
├── meter-renderer.js                       # Bundel hasil build lapisan render
├── src/renderer/                           # Kode sumber lapisan render
├── scripts/                                # Skrip build, pengemasan rilis, dan benchmark
├── meter-collector.js                      # Pembaca arsip sesi lokal dan pengumpul ekstraksi lampiran
├── attachment_scan.py                      # Skrip inti analisis lampiran baca-saja segala format (Office / PDF / Code)
├── AGENTS.md                               # Panduan instalasi & verifikasi sekali klik khusus Agen AI
├── install.bat / install.sh                # Skrip masuk instalasi sekali klik
└── uninstall.bat / .sh                     # Skrip masuk pencopotan & pemulihan sekali klik
```

---

## 🛡️ Keamanan & Pembantu Jendela Asli (Security & Transparency)

- **Tujuan**: Komponen opsional dalam paket rilis Windows `scripts/cli-window-helper.exe` (satu-satunya sumber [scripts/cli-window-helper.cs](../../scripts/cli-window-helper.cs)) hanya digunakan saat meluncurkan `agy` CLI dengan satu klik dari pop-up plugin untuk menemukan jendela konsol baru, memusatkannya sesuai ruang kerja saat ini, dan mengaktifkan fokus latar depan; tidak mengandung logika jaringan, persistensi, maupun proses residen latar belakang.
- **Sumber Build Terlacak (Nol Biner Prakompilasi di Git)**: `scripts/cli-window-helper.exe` prakompilasi telah dihapus dari pelacakan Git. Biner dalam artefak rilis hanya dibangun langsung dari `scripts/cli-window-helper.cs` dan diverifikasi SHA-256 melalui dua jalur:
  1. GitHub Actions (`.github/workflows/release.yml`) mengompilasi langsung di runner `windows-latest` menggunakan `.NET Framework 4.0`, menghasilkan file checksum `.sha256`, lalu mengemasnya ke dalam ZIP Windows setelah verifikasi silang antar-job cocok;
  2. Saat menjalankan `node scripts/package-release.js` atau `node cli.js install` secara lokal dari pohon sumber, `csc.exe` lokal dipanggil untuk mengompilasi ke direktori sementara sistem (tidak menulis ke pohon kerja dan tidak memakai sisa `.exe`).
- **Toolchain & Perintah Kompilasi Ulang Manual**: Dikompilasi menggunakan `.NET Framework 4.0` bawaan Windows; Anda dapat mengaudit kode sumber dan mengompilasi ulang secara lokal kapan saja:
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **Penjelasan Deteksi Antivirus**: Karena program ini adalah biner pembantu asli tanpa tanda tangan digital berukuran sekitar 15 KB yang memanggil `keybd_event`, `AttachThreadInput`, `AllowSetForegroundWindow`, `CreateToolhelp32Snapshot`, dan `Process.Start("cmd.exe")`, sebagian mesin antivirus mungkin memicu peringatan heuristik (catatan: kompilasi langsung di CI menjamin keterlacakan sumber, tetapi **tidak menjamin semua mesin antivirus berhenti memicu peringatan**).
- **Fallback Opsional Tanpa Mematikan Antivirus**: Jika Anda tidak ingin menyimpan file `.exe` apa pun atau diblokir oleh perangkat lunak keamanan, tidak perlu mematikan antivirus atau membeli sertifikat tanda tangan; cukup hapus `cli-window-helper.exe` (di direktori instalasi `scripts/cli-window-helper.exe` atau `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`). Saat `meter-cli-launcher.js` mendeteksi helper tidak ada atau gagal, ia otomatis beralih meluncurkan konsol standar Windows `cmd.exe /d /k` secara langsung; peluncuran CLI dan fungsi obrolan berjalan sepenuhnya normal (hanya tanpa pemusatan otomatis atau fokus paksa ke depan).

---

## 🤝 Komunitas, Penghargaan & Dukungan (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**: Proyek ini mendukung dan menghargai komunitas LINUX DO — selamat datang untuk berdiskusi dan berbagi pengalaman.
- **Pendekatan Awal Pembukaan Batas Konteks**: Terima kasih kepada **Linux.do @23375** atas analisis batas panjang konteks dan gagasan patch (<https://linux.do/t/topic/3117832>).
- **PR #3 (Pembukaan Konteks Multi-Mode & Toolchain agy CLI)**: Terima kasih kepada **[@anyu0804](https://github.com/anyu0804)** atas kontribusi mode `ORIG / CONST / DYN`, analisis gerbang override eksperimental, penyelarasan `cli_serializer_max_ctx`, serta alat dan dokumentasi `unlock/` lintas platform.
- **PR #4 (Pusat Peningkatan Sistem & Prompt Anti-Halusinasi)**: Terima kasih kepada **[@Jia131313](https://github.com/Jia131313)** atas kontribusi penyederhanaan prompt sistem level `0~4`, batasan anti-halusinasi, judul sesi Tionghoa, tampilan merek, dan sistem konfigurasi rekomendasi.
- **PR #7 / #12 (Cincin Sisa Kuota Model, Jendela Ganda & Perlindungan Tema/Opt-in)**: Terima kasih kepada **[@Azreal2021](https://github.com/Azreal2021)** dan **[@Andrew-liu](https://github.com/Andrew-liu)**.
- **PR #9 (Penetapan Harga Model 2.31+, Pencocokan Kolam Bersama & Sinkronisasi Real-Time Buku Besar Tiga Sumber)**: Terima kasih kepada **[@MoiraToki](https://github.com/MoiraToki)**.
- **PR #11 (Pembacaan Aman Gerbang Konfigurasi Lokalisasi pada Preload Sandbox)**: Terima kasih kepada **[@yinshengphy](https://github.com/yinshengphy)**.
- **PR #13 (Pemosisian Jangkar Dinamis Pop-up & Anti-Getar Saat Diperluas)**: Terima kasih kepada **[@nocoo](https://github.com/nocoo)**.
- **PR #14 (Referensi Evaluasi Adaptasi Kompatibilitas macOS)**: Terima kasih kepada **[@nokiy](https://github.com/nokiy)**.
- **Issue #17 (Pelacakan Deteksi VirusTotal `cli-window-helper`, Transparansi Dokumentasi & Saran Build Sumber Windows CI)**: Terima kasih kepada **[@riandycandra](https://github.com/riandycandra)**.
- **PR #21 (Penyempurnaan Terjemahan Panel Tionghoa Tradisional)**: Terima kasih kepada **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**.
- **Issue #22 (Mekanisme Fallback Pembaruan Atom/Web Resmi Saat Pembatasan GitHub API)**: Terima kasih kepada **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**.
- **Kontributor Kode Tergabung v0.9.0**: Terima kasih kepada **[@Tswatery](https://github.com/Tswatery)** ([PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)), **[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)** ([PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)), dan **[@yuanyang749](https://github.com/yuanyang749)** ([PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)).
- **Kontributor Solusi Diadopsi & Kompatibilitas v0.9.0**: Terima kasih kepada **[@JYPYYy](https://github.com/JYPYYy)** ([PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)), **[@Nymph-Beta](https://github.com/Nymph-Beta)** ([Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)), **[@Staaaying](https://github.com/Staaaying)** ([PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)), **[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)** ([PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)), **[@Fengsuid](https://github.com/Fengsuid)** ([PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)), **[@1-pluto1](https://github.com/1-pluto1)** ([PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)), **[@lllhhhh](https://github.com/lllhhhh)** ([PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)), **[@unie774](https://github.com/unie774)** ([PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)), **[@XiangZheng2283](https://github.com/XiangZheng2283)** ([Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)), **[@BetterThanAny](https://github.com/BetterThanAny)** ([Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)), **[@jinyue806](https://github.com/jinyue806)** ([Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)), **[@Jeffgithub0029](https://github.com/Jeffgithub0029)** ([Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)), **[@x1051445024](https://github.com/x1051445024)** ([PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)), **[@Hirasawa8](https://github.com/Hirasawa8)** ([PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)), **[@shixin08052](https://github.com/shixin08052)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Xuhang0607](https://github.com/Xuhang0607)** ([PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)), **[@Jemiking](https://github.com/Jemiking)** ([PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)), dan **[@awu5425](https://github.com/awu5425)** ([PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)), serta **[@MoiraToki](https://github.com/MoiraToki)** ([PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)).
- **Penghargaan Tambahan Kontributor PR Awal**: Terima kasih kepada **[@Lopution](https://github.com/Lopution)** ([PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)), **[@huron09280](https://github.com/huron09280)** ([PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)), **[@kyrie21z](https://github.com/kyrie21z)** ([PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)), **[@startips](https://github.com/startips)** ([PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)), **[@LC9999216](https://github.com/LC9999216)** ([PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)), **[@zaneS085](https://github.com/zaneS085)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Minggle](https://github.com/Minggle)** ([PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)), **[@Evander-8](https://github.com/Evander-8)** ([PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)), **[@lilicocon](https://github.com/lilicocon)** ([PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)), **[@Radiummm](https://github.com/Radiummm)** ([PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)), **[@ltppp](https://github.com/ltppp)** ([PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)), **[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)** ([PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)), **[@specific-person](https://github.com/specific-person)** ([PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)), **[@Viel0320](https://github.com/Viel0320)** ([PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)), dan **[@Uki1206](https://github.com/Uki1206)** ([PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)).
- **Kontributor PR Siklus v0.9.4**: Terima kasih kepada **[@YL1N](https://github.com/YL1N)** ([PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)), **[@c30w](https://github.com/c30w)** ([PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)), **[@molo-wzq](https://github.com/molo-wzq)** ([PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)), **[@xavix-bit](https://github.com/xavix-bit)** ([PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)), **[@shingoxy](https://github.com/shingoxy)** ([PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)), **[@nanyeglm](https://github.com/nanyeglm)** ([PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)), **[@NearCai](https://github.com/NearCai)** ([PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)), **[@Suzukitakeko](https://github.com/Suzukitakeko)** ([PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)), **[@fanglaosi](https://github.com/fanglaosi)** ([PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)), **[@deity6](https://github.com/deity6)** ([PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)), **[@lzk1999](https://github.com/lzk1999)** ([PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)), dan **[@Boyi-Yu](https://github.com/Boyi-Yu)** ([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Hulu Lokalisasi Antarmuka Klien**: Lokalisasi Tionghoa Antigravity didasarkan pada [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (Release `v2.34.0`), terima kasih kepada aabbWei dan para kontributor antigravity-cn-community. Lisensi dan pemberitahuan hak cipta tersedia di [`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md).

### 👥 Dinding Avatar Kontributor (Contributor Avatars)

Diurutkan berdasarkan urutan PR pertama. Klik avatar untuk membuka profil GitHub terkait.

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

## Penulis

[ELVISCHEN](https://github.com/elviscjn-cjn).
