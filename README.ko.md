<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/icon-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="assets/icon-light.png" />
    <img src="assets/icon-dark.png" alt="Antigravity Context Viewer" width="64" valign="middle" />
  </picture>
  &nbsp;Antigravity Context Viewer
</h1>

<p align="center">
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/stargazers"><img src="https://img.shields.io/github/stars/elviscjn-cjn/antigravity-context-viewer?style=flat&amp;label=%E2%98%85&amp;color=08C" alt="GitHub Stars" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/v/release/elviscjn-cjn/antigravity-context-viewer?style=flat&amp;color=2EA043" alt="Latest Release" /></a>
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><img src="https://img.shields.io/github/downloads/elviscjn-cjn/antigravity-context-viewer/total?style=flat&amp;color=08C" alt="Total Downloads" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-08C?style=flat" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-4493F8?style=flat-square" alt="Supported Platforms: Windows, macOS, Linux" />
</p>

<p align="center">
  <sub>
    <a href="README.md">简体中文</a> · <a href="docs/readme/README.zh-TW.md">繁體中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <b>한국어</b> · <a href="README.es.md">Español</a> · <a href="docs/readme/README.fr.md">Français</a> · <a href="docs/readme/README.de.md">Deutsch</a> · <a href="docs/readme/README.pt-BR.md">Português (Brasil)</a> · <a href="docs/readme/README.it.md">Italiano</a><br />
    <a href="docs/readme/README.ru.md">Русский</a> · <a href="docs/readme/README.uk.md">Українська</a> · <a href="docs/readme/README.ar.md">العربية</a> · <a href="docs/readme/README.hi.md">हिन्दी</a> · <a href="docs/readme/README.id.md">Bahasa Indonesia</a> · <a href="docs/readme/README.vi.md">Tiếng Việt</a> · <a href="docs/readme/README.th.md">ไทย</a> · <a href="docs/readme/README.tr.md">Türkçe</a> · <a href="docs/readme/README.nl.md">Nederlands</a> · <a href="docs/readme/README.pl.md">Polski</a> · <a href="docs/readme/README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Antigravity의 모든 컨텍스트와 토큰을 한눈에.</h2>

<p align="center">
  Antigravity 데스크톱 클라이언트에 컨텍스트 모니터링, 모델 할당량 보드, 속도 벤치마크, 사용량 분석, 네이티브 설정 확장을 더합니다.<br />
  외부 의존성 없이 바로 사용할 수 있으며, 영구 설치와 디스크 무변경 런타임 주입을 모두 지원합니다.
</p>

<h3 align="center">
  <a href="#-빠른-시작-quick-start"><ins>빠른 시작</ins></a>
  &nbsp;·&nbsp;
  <a href="#-ai-에이전트용-원클릭-설치-명령-for-ai-agents"><ins>AI 원클릭 설치</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Release 다운로드 →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ko/hero.webp" alt="Antigravity Context Viewer 상세 컨텍스트 및 사용량 개요" width="960" />
</p>

## 핵심 기능 (Features)

<table>
<tr>
<td width="46%" valign="middle">

### 세션 패널 및 모델별 컨텍스트 설정

프리셋 또는 커스텀 레이아웃으로 토큰 구성, 지연 시간, 추세, 실행 트레이스를 한곳에서 확인하세요. 모델별 컨텍스트 예산을 저장하고 설정값과 서버 실제 한도를 명확히 구분하며, 전용 탭에서 컨텍스트 압축 진행률도 실시간으로 추적할 수 있습니다.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ko/feature-context.webp" alt="세션 패널, 모델별 컨텍스트 설정 및 압축 진행률 데모" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 사용량 홈, 할당량 보드 및 속도 비교

누적·오늘·이번 달·올해 단위로 데스크톱과 CLI 사용량을 한눈에 보고, 5단계 활동 히트맵의 각 단계 색상을 자유롭게 커스터마이징하세요. 상단 바와 대시보드에서 공유 풀의 5시간/주간 잔여 할당량과 리셋 카운트다운을 실시간으로 확인하고, 로컬 기록을 바탕으로 모델별 출력 속도(tok/s)와 첫 토큰 지연(TTFT)을 비교할 수 있습니다.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ko/feature-usage-quota.webp" alt="사용량 홈, 모델 할당량 보드 및 속도 비교 데모" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 모델별 분석, 참고 비용 및 캐시 절감

모델별로 신규 입력, 캐시 읽기, 히트율을 세분화해 보여줍니다. 기록된 사용량을 참고용 API 비용으로 환산해 구독 요금과 비교할 수 있으며(참고치일 뿐 실제 청구액이 아닙니다), 실시간 요청 내역과 캐시 재사용 절감 효과도 건별로 점검할 수 있습니다.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ko/feature-analytics-cost.webp?v=2" alt="모델별 분석, API 참고 비용, 실시간 요청 및 캐시 절감 데모" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 월간 트렌드 시각화

일간 펄스, 주간 리지라인, 월간 래디얼 다이얼 등 3가지 내장 차트 뷰를 제공합니다. 일별 변동, 주간 활동 분포, 월간 사용량 피크를 한 화면에서 직관적으로 비교해 보세요.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ko/feature-monthly-charts.webp?v=2" alt="일간 펄스, 주간 리지라인 및 월간 래디얼 다이얼 시각화 데모" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 앰비언트 글로우, 래디얼 메뉴 및 빠른 대화 흐름

커스터마이징 가능한 4색 입력창 앰비언트 글로우와 상단 바 링에서 열리는 래디얼 퀵 메뉴를 지원합니다. 어떤 답변에서든 원클릭으로 「새 채팅으로 분기」해 기존 맥락을 유지한 채 다른 방향을 탐색하고, 입력창에서 `Tab`을 눌러 다음 프롬프트 제안을 바로 수락하세요.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ko/feature-interactions.webp?v=2" alt="입력창 앰비언트 글로우, 래디얼 퀵 메뉴, 새 채팅 분기 및 Tab 프롬프트 자동완성 데모" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### 네이티브 설정 허브 및 멀티 계정 관리

9개 설정 카테고리가 Antigravity 네이티브 설정 사이드바에 자연스럽게 통합됩니다. 외관과 언어, 5슬롯 상단 바와 캡슐, 하단 바와 답변 통계, 멀티 계정 할당량 관리, 압축·응답 규칙, TUN 없는 로컬 프록시, 업데이트 복구 및 진단까지 한곳에서 제어하세요.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ko/feature-settings.webp?v=2" alt="네이티브 설정 사이드바, 외관과 언어, 상단 바 캡슐, 멀티 계정 관리, 압축 규칙 및 로컬 프록시 데모" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>전체 UI 개요 보기</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/ko/overview-grid.webp?v=2" alt="Antigravity Context Viewer 전체 기능 UI 개요" width="100%" />
</p>
</details>

---

## 사용 경계, 플랫폼 호환성 및 인터페이스 언어

- **컨텍스트 및 프록시 경계**: 실제 적용되는 컨텍스트 한도는 모델·클라이언트·서버 제한에 따라 달라지며, 모든 모델이 무한 확장되는 것은 아닙니다. 모델 설정 목록은 컨텍스트 예산만 구성하며 클라이언트의 활성 채팅 모델을 전환하지 않습니다. TUN 없는 프록시는 기존 로컬 프록시를 경유하는 기능이며 무료 네트워크 서비스가 아닙니다.
- **21개 언어 내장 패널**: 패널에 **21개 UI 언어**(简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Italiano, Русский, Українська, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, Türkçe, Nederlands, Polski, Norsk bokmål)가 내장되어 있으며, 모든 탭·차트·비용 내역·설정 화면에서 즉시 전환하고 저장할 수 있습니다(`src/renderer/i18n.js`).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **클라이언트 중국어화 및 라이선스 안내**: 데스크톱 클라이언트 UI 언어는 **중국어 간체** 또는 **영어 원본** 전환을 지원합니다. Antigravity UI 중국어화는 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)(동봉 툴킷 Release `v2.34.0`)을 기반으로 하며, aabbWei 및 antigravity-cn-community 기여자 여러분께 감사드립니다. 전체 MIT 라이선스 및 저작권 고지는 동봉된 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)를 참고하세요. 외부 번체 사전 저장소 `qqxpee/antigravity2-cn`에 오픈소스 라이선스 표기가 없어 이번 버전에는 클라이언트 번체 사전을 포함하지 않았으며, 번체 중국어 옵션은 플러그인 자체 패널에만 적용됩니다.

<details>
<summary><b>macOS 서명 보호 및 디스크 무변경 런타임 중국어화 경계</b></summary>

현재 주로 Windows 데스크톱 클라이언트 실기기에서 검증되었습니다. macOS 호환성 및 무결성 경계는 다음과 같습니다:

- **2.34.0 창 로딩 앵커 (`loadHubWindowUrl`)**: 대응 완료 및 크로스 플랫폼 설치·업그레이드·복원 자동화 테스트를 통과했습니다.
- **macOS `ElectronAsarIntegrity` 및 앱 번들 서명**: `node cli.js check`로 코드 서명과 ASAR 무결성을 사전 점검합니다. `ElectronAsarIntegrity`가 켜져 있거나 배포자 서명이 있는 `.app`에서는 `install`과 `recover`가 기본적으로 디스크 패치를 차단하고 무변경 모드 **`node cli.js watch`**를 권장합니다. `app.asar`를 수정하면 서명 검증에 실패해 클라이언트나 예약 작업의 `language_server`가 실행되지 않을 수 있습니다.
- **CDP 무변경 런타임 중국어화 제한**: `watch` / `live --chinese` / `chinese:enable --live` 또는 무변경 모드의 Context Viewer 설정 토글을 통한 중국어화는 로컬 루프백 CDP 렌더러 계층에서만 동작하며 `app.asar`와 `language_server`를 수정하지 않습니다. 기본적으로 메인 렌더러 창과 Antigravity 내장 허용 목록 `plugin://` 서브프레임에만 주입됩니다(서드파티 Marketplace UI 플러그인 및 커스텀 MCP App에는 영향을 주지 않음). **Electron 네이티브 상단 메뉴바(File/Edit/View), 시스템 트레이 메뉴, OS 네이티브 대화 상자**는 CDP로 번역할 수 없습니다. 비활성화 후에는 새로고침(`Cmd/Ctrl+R`) 또는 창 재시작으로 원본 영어 DOM을 복원하세요. 공식 서명을 건드리지 않고 완전히 중지·제거하려면 `node cli.js chinese:disable --live && node cli.js stop-watch && node cli.js autostart:disable`을 실행합니다.
- **실기기 미검증 범위**: 이번 빌드 시점에 macOS 물리 실기기가 없어 macOS의 실제 콜드 스타트, Keychain/TCC 서명 동작 및 실기기 `watch` 상호작용은 커뮤니티 피드백을 통해 확인이 필요합니다. IDE 전용 지원도 계획 중입니다.

</details>

---

## 🤖 AI 에이전트용 원클릭 설치 명령 (For AI Agents)

이 저장소를 AI 어시스턴트에게 맡겨 설치하려면 AI에게 이렇게 말하면 됩니다: **"저장소의 `AGENTS.md` 또는 `README.md`를 읽고 이 컨텍스트 뷰어와 토큰 대시보드를 설치해 줘."**

AI 에이전트는 저장소 루트에서 아래 명령만 실행하면 영구 설치를 완료할 수 있습니다. **메인 프로세스/프리로드/신규 모듈 업그레이드가 포함된 경우 클라이언트를 완전히 재시작해야 합니다**:

```bash
# 1. ASAR 및 모든 플러그인 모듈을 영구 기록
node cli.js install

# 2. 모든 Antigravity 창을 완전히 종료(시스템 트레이 아이콘의 "종료" 포함)한 뒤 다시 실행

# 3. 재시작 후 설치 상태와 모듈 실행 상태 검증
node cli.js status
```

> [!IMPORTANT] **AI 에이전트 실행 및 검증 경계 규칙([`AGENTS.md`](AGENTS.md) 참고)**:
> - **외부 의존성 불필요**: 순수 네이티브 Node.js ASAR 언팩/패킹 엔진([`asar-engine.js`](asar-engine.js))이 내장되어 있어 `npm install`을 실행할 필요가 없습니다.
> - **`node cli.js live` 검증 범위**: CDP 무변경 핫 인젝션(및 설치기에 포함된 핫 어태치)은 **프런트엔드 렌더러 계층만 로드해 UI 레이아웃과 정적/렌더링 문구를 확인하는 용도**입니다. 실행 중인 프로세스의 메인 프로세스 훅(`meter-main.js`), 프리로드 브리지(`preload`), 신규 백그라운드 모듈(`meter-enhance.js`)은 갱신할 수 없으므로 `live` 핫 인젝션을 전체 업그레이드 검증으로 간주하지 마세요.
> - **대화 세션 내부에서 호스트 프로세스를 강제 종료하지 마세요**: Antigravity 세션 안에서 실행할 때는 `Antigravity.exe`를 닫거나 강제 종료하지 마세요. 영구 설치 후 사용자가 직접 완전히 종료하고 재실행한 뒤 `status`를 확인해야 합니다.
> - **중국어화 및 컨텍스트 경계**: 설치기는 수정되지 않은 파일의 SHA-256을 검증해 다른 패치 내용의 의도치 않은 변경을 감지합니다. 화면에 표시되는 예산 변경이나 패치 로드가 실제 초장문 요청의 서버 통과를 의미하지는 않습니다.

---

## 🚀 빠른 시작 (Quick Start)

### 방법 1: 원클릭 스크립트 (일상적인 수동 설치에 적합)

- **Windows**:
  - 설치 / 업데이트: [`install.bat`](install.bat) 더블클릭
  - 제거 / 복원: [`uninstall.bat`](uninstall.bat) 더블클릭
- **macOS / Linux**:
  - 설치 / 업데이트: `./install.sh`
  - 제거 / 복원: `./uninstall.sh`

### 방법 2: CLI 명령줄 관리자

```bash
# 1. 환경 상태 사전 점검 (Node, Antigravity 설치 경로, CDP 포트, Python 자동 탐지)
node cli.js check

# 2. 원클릭 설치 (ASAR 영구 패치 + 실행 중인 창에 CDP 즉시 핫 적용)
node cli.js install

# 3. 실행 중인 창에만 CDP 무변경 핫 어태치 (미실행 시 디버그 포트로 자동 실행; v2.33.0+에서 일반 실행 중이면 외부 터미널에서 --relaunch로 안전 재실행 지원)
node cli.js live
node cli.js live --relaunch

# 3b. 디스크 무변경 백그라운드 감시 모드 (macOS 권장, 공식 원본 서명 유지; 창 새로고침 시 자동 재연결, 종료 시 자동 퇴장)
#     chinese:enable --live로 영구 활성화했거나 --chinese 옵션을 주면 로컬 CDP 런타임으로 클라이언트 중국어 간체 UI(내장 plugin:// 서브프레임 포함) 자동 주입
node cli.js watch
node cli.js watch --chinese
node cli.js stop-watch

# 3d. 클라이언트 중국어 간체 무변경 켜기/끄기 (macOS 서명 보호 환경에서는 app.asar를 수정하지 않고 CDP 런타임 모드로 동작)
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. 무변경 업데이트 확인 및 다운로드 (검증된 새 버전을 watch가 이어받음)
node cli.js update --check-only
node cli.js update

# 4. 현재 설치 상태와 실시간 세션 컨텍스트 사용량 확인
node cli.js status

# 5. 설치 전 원본 app.asar를 무손실 복원
node cli.js restore

# 6. 사용자 지정 클라이언트 경로에 설치
node cli.js install --path "<path-to-app.asar>"

# 7. 시스템 강화 확인 / 적용 / 복원 (프롬프트 단계, 중국어 제목, 클라이언트 언어, 브랜드 표시)
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

구버전 플러그인 디렉터리의 `cli.js`가 `update`를 인식하지 못한다면 [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases)에서 해당 명령이 포함된 패키지를 다운로드해 새 디렉터리에 압축을 푼 뒤 그 디렉터리에서 `node cli.js watch`를 실행하세요. 플러그인 업데이트는 Antigravity 클라이언트 업데이트와 독립적입니다. macOS 서명이 이미 손상된 경우에는 먼저 공식 클라이언트로 되돌려 예약 작업이 정상 동작하는지 확인한 뒤 `watch`를 사용하세요.

---

## 🧪 자동화 테스트 (Testing)

```bash
npm test
```

테스트는 토큰 중복 제거, 서버 한도 초과, 세션 전환, 저장 실패, 프록시 설정, 구독 설정, 렌더러 상태를 포괄합니다. 첨부 파일 스캔 테스트는 `python -m unittest attachment_scan_test.py`로 단독 실행할 수 있습니다. 자동화 테스트는 호스트 클라이언트에서의 실제 설치 및 UI 검증을 대체하지 않습니다.

---

## 📁 저장소 구조 (Repository Structure)

```text
antigravity-context-viewer/
├── assets/                                 # 브랜드 아이콘 및 홍보용 애니메이션 에셋
│   ├── icon-dark.png / icon-light.png      # 다크/라이트 테마 적응형 아이콘
│   └── promo/                              # README Hero 이미지 및 6종 Animated WebP 기능 데모
├── asar-engine.js                          # 외부 의존성 없는 순수 네이티브 Node.js ASAR 패킹/언팩 엔진
├── cli.js                                  # 통합 CLI (install / live / watch / status / check / restore / enhance*)
├── install.js                              # ASAR 주입 및 런타임 핫 어태치 오케스트레이터
├── restore.js                              # 원본 백업 검증 및 무손실 복원 오케스트레이터
├── meter-main.js                           # Electron 메인 프로세스 창 훅 및 읽기 전용 IPC 채널
├── meter-core.js                           # 컨텍스트 추정, 토큰 집계 및 토크나이저 엔진
├── meter-context-unlock.js                 # 데스크톱/CLI 컨텍스트 길이 모드 패치 및 안전 복원 엔진
├── meter-enhance.js                        # 시스템 프롬프트 0~4단계, 환각 방지 및 중국어 제목 동일 길이 치환 엔진
├── i18n/                                   # 클라이언트 중국어 간체 사전 및 런타임 (zh-CN.json / i18n-runtime.js)
├── unlock/                                 # PR #3 크로스 플랫폼 언락 도구 및 문서 (language-server & agy-cli)
├── meter-renderer.js                       # 렌더러 계층 빌드 산출물
├── src/renderer/                           # 렌더러 계층 소스 코드
├── scripts/                                # 빌드, 릴리스 패키징 및 벤치마크
├── meter-collector.js                      # 로컬 세션 아카이브 로더 및 첨부 파일 추출 수집기
├── attachment_scan.py                      # 전 포맷 첨부 파일 읽기 전용 분석 스크립트 (Office / PDF / Code)
├── AGENTS.md                               # AI 에이전트 전용 원클릭 설치 및 검증 가이드
├── install.bat / install.sh                # 원클릭 설치 스크립트
└── uninstall.bat / .sh                     # 원클릭 제거 및 복원 스크립트
```

---

## 🛡️ 보안 안내 및 네이티브 창 보조 프로그램 (Security & Transparency)

- **용도**: Windows 릴리스 패키지의 선택 구성 요소 `scripts/cli-window-helper.exe`(유일한 소스: [scripts/cli-window-helper.cs](scripts/cli-window-helper.cs))는 플러그인 팝오버에서 `agy` CLI를 원클릭 실행할 때 새 콘솔 창을 찾아 현재 워크스페이스 중앙에 배치하고 전면 포커스를 활성화하는 용도로만 사용됩니다. 네트워크 통신, 영구 저장, 백그라운드 상주 로직은 전혀 포함되어 있지 않습니다.
- **추적 가능한 빌드 출처 (Git 내 사전 컴파일 바이너리 제로)**: 사전 컴파일된 `scripts/cli-window-helper.exe`는 Git 추적에서 제거되었습니다. 릴리스 산출물 바이너리는 다음 두 가지 경로로만 `scripts/cli-window-helper.cs`에서 즉석 빌드되고 SHA-256 검증을 거칩니다:
  1. GitHub Actions(`.github/workflows/release.yml`)가 `windows-latest` 러너에서 `.NET Framework 4.0`으로 현장 컴파일해 `.sha256` 체크섬을 생성하고, 잡 간 일치 검증을 마친 뒤 Windows ZIP 패키지에 포함;
  2. 로컬에서 `node scripts/package-release.js` 또는 소스 작업 트리에서 `node cli.js install`을 실행할 때 로컬 `csc.exe`로 시스템 임시 디렉터리에 직접 컴파일(작업 트리에 쓰지 않으며 잔존 `.exe`도 재사용하지 않음).
- **툴체인 및 수동 재컴파일 명령**: Windows 기본 내장 `.NET Framework 4.0`으로 컴파일되며 언제든 소스를 감사하고 로컬에서 다시 빌드할 수 있습니다:
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **보안 프로그램 오탐 안내**: 약 15 KB 크기의 미서명 네이티브 보조 바이너리이며 `keybd_event`, `AttachThreadInput`, `AllowSetForegroundWindow`, `CreateToolhelp32Snapshot`, `Process.Start("cmd.exe")`를 호출하기 때문에 일부 백신 엔진에서 휴리스틱 경고가 발생할 수 있습니다(CI 현장 빌드는 빌드 출처의 투명성을 보장하기 위한 것이며 **모든 백신 엔진의 경고가 사라진다는 의미는 아닙니다**).
- **백신을 끄지 않는 선택적 폴백**: `.exe`를 두고 싶지 않거나 보안 프로그램이 차단하더라도 백신을 끄거나 코드 서명 인증서를 구매할 필요가 없습니다. `cli-window-helper.exe`(설치 경로의 `scripts/cli-window-helper.exe` 또는 `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`)를 바로 삭제하세요. `meter-cli-launcher.js`가 helper 누락 또는 실패를 감지하면 표준 Windows 콘솔 `cmd.exe /d /k`를 직접 실행하도록 자동 폴백하며, CLI 실행과 대화 기능은 정상 동작합니다(창 자동 중앙 배치 및 강제 전면 표시만 생략됨).

---

## 🤝 커뮤니티, 기여자 및 감사의 글 (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**: 본 프로젝트는 LINUX DO 커뮤니티를 지지하고 존중합니다. 커뮤니티 여러분의 자유로운 토론과 교류를 환영합니다.
- **컨텍스트 언락 원안**: 컨텍스트 길이 제한 분석과 패치 아이디어를 공개해 주신 **Linux.do @23375** 님께 감사드립니다(<https://linux.do/t/topic/3117832>).
- **PR #3 (다중 모드 컨텍스트 언락 & agy CLI 툴체인)**: `ORIG / CONST / DYN` 모드, 실험 덮어쓰기 게이트 분석, `cli_serializer_max_ctx` 정렬 및 크로스 플랫폼 `unlock/` 도구·문서를 기여해 주신 **[@anyu0804](https://github.com/anyu0804)** 님께 감사드립니다.
- **PR #4 (시스템 강화 허브 및 환각 방지 프롬프트)**: 시스템 프롬프트 `0~4` 단계 간소화, 환각 방지 제약, 중국어 세션 제목, 브랜드 표시 및 권장 설정 체계를 기여해 주신 **[@Jia131313](https://github.com/Jia131313)** 님께 감사드립니다.
- **PR #7 / #12 (모델 잔여 할당량 링, 듀얼 창 및 테마/Opt-in 보호)**: **[@Azreal2021](https://github.com/Azreal2021)** 님과 **[@Andrew-liu](https://github.com/Andrew-liu)** 님께 감사드립니다.
- **PR #9 (2.31+ 모델 가격 계산, 공유 풀 매칭 및 3소스 원장 실시간 동기화)**: **[@MoiraToki](https://github.com/MoiraToki)** 님께 감사드립니다.
- **PR #11 (샌드박스 Preload 중국어화 설정 게이트 안전 읽기)**: **[@yinshengphy](https://github.com/yinshengphy)** 님께 감사드립니다.
- **PR #13 (팝오버 동적 앵커 배치 및 확장 떨림 방지)**: **[@nocoo](https://github.com/nocoo)** 님께 감사드립니다.
- **PR #14 (macOS 호환성 평가 참고 자료)**: **[@nokiy](https://github.com/nokiy)** 님께 감사드립니다.
- **Issue #17 (`cli-window-helper` VirusTotal 추적, 투명성 문서 및 Windows CI 소스 빌드 제안)**: **[@riandycandra](https://github.com/riandycandra)** 님께 감사드립니다.
- **PR #21 (중국어 번체 패널 번역 정밀 개선)**: **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)** 님께 감사드립니다.
- **Issue #22 (GitHub API 요청 제한 시 공식 Atom/Web 업데이트 폴백 방안)**: **[@zhao33079-zhao](https://github.com/zhao33079-zhao)** 님께 감사드립니다.
- **v0.9.0 코드 병합 기여자**: **[@Tswatery](https://github.com/Tswatery)**([PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)), **[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)**([PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)), **[@feizaodemon](https://github.com/feizaodemon)**([PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)), **[@yuanyang749](https://github.com/yuanyang749)**([PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)) 님께 감사드립니다.
- **v0.9.0 채택 방안 및 호환성 기여자**: **[@JYPYYy](https://github.com/JYPYYy)**([PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)), **[@Nymph-Beta](https://github.com/Nymph-Beta)**([Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)), **[@Staaaying](https://github.com/Staaaying)**([PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)), **[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)**([PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)), **[@Fengsuid](https://github.com/Fengsuid)**([PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)), **[@1-pluto1](https://github.com/1-pluto1)**([PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)), **[@lllhhhh](https://github.com/lllhhhh)**([PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)), **[@unie774](https://github.com/unie774)**([PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)), **[@XiangZheng2283](https://github.com/XiangZheng2283)**([Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)), **[@BetterThanAny](https://github.com/BetterThanAny)**([Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)), **[@jinyue806](https://github.com/jinyue806)**([Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)), **[@Jeffgithub0029](https://github.com/Jeffgithub0029)**([Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)), **[@x1051445024](https://github.com/x1051445024)**([PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)), **[@Hirasawa8](https://github.com/Hirasawa8)**([PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)), **[@shixin08052](https://github.com/shixin08052)**([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Xuhang0607](https://github.com/Xuhang0607)**([PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)), **[@Jemiking](https://github.com/Jemiking)**([PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)), **[@awu5425](https://github.com/awu5425)**([PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)), **[@MoiraToki](https://github.com/MoiraToki)**([PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)) 님께 감사드립니다.
- **초기 PR 기여자**: **[@Lopution](https://github.com/Lopution)**([PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)), **[@huron09280](https://github.com/huron09280)**([PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)), **[@kyrie21z](https://github.com/kyrie21z)**([PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)), **[@startips](https://github.com/startips)**([PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)), **[@LC9999216](https://github.com/LC9999216)**([PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)), **[@zaneS085](https://github.com/zaneS085)**([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Minggle](https://github.com/Minggle)**([PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)), **[@Evander-8](https://github.com/Evander-8)**([PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)), **[@lilicocon](https://github.com/lilicocon)**([PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)), **[@Radiummm](https://github.com/Radiummm)**([PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)), **[@ltppp](https://github.com/ltppp)**([PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)), **[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)**([PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)), **[@specific-person](https://github.com/specific-person)**([PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)), **[@Viel0320](https://github.com/Viel0320)**([PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)), **[@Uki1206](https://github.com/Uki1206)**([PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)) 님께 감사드립니다.
- **v0.9.4 주기 PR 기여자**: **[@YL1N](https://github.com/YL1N)**([PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)), **[@c30w](https://github.com/c30w)**([PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)), **[@molo-wzq](https://github.com/molo-wzq)**([PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)), **[@xavix-bit](https://github.com/xavix-bit)**([PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)), **[@davidfu-dev](https://github.com/davidfu-dev)**([PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)), **[@shingoxy](https://github.com/shingoxy)**([PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)), **[@nanyeglm](https://github.com/nanyeglm)**([PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)), **[@NearCai](https://github.com/NearCai)**([PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)), **[@Suzukitakeko](https://github.com/Suzukitakeko)**([PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)), **[@pinelliazz](https://github.com/pinelliazz)**([PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)), **[@fanglaosi](https://github.com/fanglaosi)**([PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)), **[@deity6](https://github.com/deity6)**([PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)), **[@lzk1999](https://github.com/lzk1999)**([PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)), **[@Boyi-Yu](https://github.com/Boyi-Yu)**([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)) 님께 감사드립니다.
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **클라이언트 UI 중국어화 업스트림**: Antigravity UI 중국어화는 [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization)(Release `v2.34.0`)을 기반으로 하며, aabbWei 및 antigravity-cn-community 기여자 여러분께 감사드립니다. 라이선스 및 저작권 고지는 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)를 참고하세요.

### 👥 기여자 아바타 (Contributor Avatars)

첫 PR 제출 순으로 정렬되어 있습니다. 아바타를 클릭하면 해당 GitHub 프로필로 이동합니다.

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

## 작성자

[ELVISCHEN](https://github.com/elviscjn-cjn).
