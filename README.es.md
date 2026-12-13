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
    <a href="README.md">简体中文</a> · <a href="docs/readme/README.zh-TW.md">繁體中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <b>Español</b> · <a href="docs/readme/README.fr.md">Français</a> · <a href="docs/readme/README.de.md">Deutsch</a> · <a href="docs/readme/README.pt-BR.md">Português (Brasil)</a> · <a href="docs/readme/README.it.md">Italiano</a><br />
    <a href="docs/readme/README.ru.md">Русский</a> · <a href="docs/readme/README.uk.md">Українська</a> · <a href="docs/readme/README.ar.md">العربية</a> · <a href="docs/readme/README.hi.md">हिन्दी</a> · <a href="docs/readme/README.id.md">Bahasa Indonesia</a> · <a href="docs/readme/README.vi.md">Tiếng Việt</a> · <a href="docs/readme/README.th.md">ไทย</a> · <a href="docs/readme/README.tr.md">Türkçe</a> · <a href="docs/readme/README.nl.md">Nederlands</a> · <a href="docs/readme/README.pl.md">Polski</a> · <a href="docs/readme/README.nb-NO.md">Norsk bokmål</a>
  </sub>
</p>

<h2 align="center">Visibilidad total de cada contexto y token en Antigravity.</h2>

<p align="center">
  Añade monitorización de contexto, panel de cuotas, comparativa de velocidad, analítica de uso y ajustes nativos al cliente de escritorio de Antigravity.<br />
  Sin dependencias externas y listo para usar, compatible tanto con instalación persistente como con inyección en tiempo de ejecución sin modificar el disco.
</p>

<h3 align="center">
  <a href="#-inicio-rápido-quick-start"><ins>Inicio rápido</ins></a>
  &nbsp;·&nbsp;
  <a href="#-instalación-con-un-clic-para-agentes-de-ia-for-ai-agents"><ins>Instalación con IA</ins></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/elviscjn-cjn/antigravity-context-viewer/releases"><ins>Descargar Release →</ins></a>
</h3>

<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/es/hero.webp" alt="Vista general detallada de contexto y uso de Antigravity Context Viewer" width="960" />
</p>

## Funciones principales (Features)

<table>
<tr>
<td width="46%" valign="middle">

### Panel de sesión y límites de contexto por modelo

Reúne el desglose de tokens, la latencia, las tendencias y las trazas de ejecución con diseños preestablecidos o a medida. Configura presupuestos de contexto por modelo, distingue con claridad entre el valor guardado y el límite real del servidor, y sigue el progreso de compresión en una pestaña dedicada.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/es/feature-context.webp" alt="Demostración del Panel de sesión, límites de contexto por modelo y progreso de compresión" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Resumen de uso, panel de cuotas y comparativa de velocidad

Consulta el consumo de escritorio y CLI por total acumulado, hoy, este mes y este año, con un mapa de calor de 5 niveles personalizable nivel por nivel. Supervisa en tiempo real la cuota restante de 5 horas y semanal con cuenta atrás de reinicio en la barra superior y el panel, y compara la velocidad de salida (tok/s) y el tiempo hasta el primer token (TTFT) entre modelos a partir del historial local.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/es/feature-usage-quota.webp" alt="Demostración de resumen de uso, panel de cuotas y comparativa de velocidad" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Analítica por modelo, coste de referencia y ahorro en caché

Desglosa la entrada nueva, las lecturas de caché y la tasa de acierto por modelo. Estima el coste de referencia de API a partir del uso registrado para compararlo con tu suscripción (solo orientativo, no equivale a la facturación real) y revisa solicitudes en vivo y ahorros por reutilización de caché una por una.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/es/feature-analytics-cost.webp?v=2" alt="Demostración de analítica por modelo, coste de referencia de API, solicitudes en vivo y ahorro en caché" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Visualización de tendencias mensuales

Incluye tres vistas integradas: pulso diario, crestas semanales y dial radial mensual. Compara en una sola pantalla las variaciones diarias, los patrones de actividad semanal y los picos de consumo del mes.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/es/feature-monthly-charts.webp?v=2" alt="Demostración de pulso diario, crestas semanales y dial radial mensual" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Brillo ambiental, menú radial y conversación más ágil

Personaliza un efecto de brillo ambiental en cuatro colores para el editor y abre un menú radial rápido desde el anillo de la barra superior. Usa «Bifurcar a nuevo chat» en cualquier respuesta para explorar otro enfoque sin perder contexto, y pulsa `Tab` en el editor para aceptar sugerencias del siguiente prompt.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/es/feature-interactions.webp?v=2" alt="Demostración de brillo ambiental en el editor, menú radial rápido, bifurcación a nuevo chat y sugerencias con Tab" width="100%" />
</td>
</tr>
<tr>
<td width="46%" valign="middle">

### Centro de ajustes nativo y control multicuenta

Nueve categorías de ajustes se integran directamente en la barra lateral nativa de Antigravity: apariencia e idiomas, barra superior de 5 ranuras y cápsulas, barra inferior y estadísticas de respuesta, gestión de cuotas multicuenta, reglas de compresión y respuesta, proxy local sin TUN, además de recuperación de actualizaciones y diagnóstico.

</td>
<td width="54%">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/es/feature-settings.webp?v=2" alt="Demostración de la barra lateral nativa de ajustes, apariencia e idioma, cápsulas superiores, gestión multicuenta, reglas de compresión y proxy local" width="100%" />
</td>
</tr>
</table>

<details>
<summary><b>Ver la vista general completa de la interfaz</b></summary>
<br />
<p align="center">
  <img src="https://raw.githubusercontent.com/elviscjn-cjn/antigravity-context-viewer/promo-assets/v1.0.2/es/overview-grid.webp?v=2" alt="Vista general completa de la interfaz de Antigravity Context Viewer" width="100%" />
</p>
</details>

---

## Alcance, compatibilidad de plataformas e idiomas de interfaz

- **Límites de contexto y proxy**: La capacidad real de contexto depende de los límites del modelo, del cliente y del servidor; no todos los modelos pueden ampliarse indefinidamente. La lista de modelos solo configura presupuestos de contexto y no cambia el modelo activo del chat. El proxy sin TUN enruta el tráfico a través de tu propio proxy local y no es un servicio de red gratuito.
- **21 idiomas integrados en el panel**: Incluye **21 idiomas de interfaz** (简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Italiano, Русский, Українська, العربية, हिन्दी, Bahasa Indonesia, Tiếng Việt, ไทย, Türkçe, Nederlands, Polski, Norsk bokmål) con cambio instantáneo y guardado persistente en todas las pestañas, gráficos, desgloses de coste y ajustes (`src/renderer/i18n.js`).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Localización del cliente y atribución**: La interfaz del cliente de escritorio permite alternar entre **chino simplificado** e **inglés original**. La localización de Antigravity se basa en [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (kit local Release `v2.34.0`), con agradecimiento a aabbWei y a los colaboradores de antigravity-cn-community. Consulta [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) para ver la licencia MIT completa y los avisos de derechos de autor. Dado que el repositorio externo de diccionario chino tradicional `qqxpee/antigravity2-cn` no declara una licencia de código abierto, esta versión no incluye diccionario de chino tradicional para el cliente; la opción de chino tradicional solo se aplica al propio panel del complemento.

<details>
<summary><b>Protección de firma en macOS y localización en tiempo de ejecución sin modificar el disco</b></summary>

Verificado principalmente en el cliente de escritorio de Windows. Límites de compatibilidad e integridad en macOS:

- **Ancla de carga de ventana 2.34.0 (`loadHubWindowUrl`)**: Adaptada y verificada mediante pruebas automatizadas multiplataforma de instalación, actualización y restauración.
- **`ElectronAsarIntegrity` y firma del paquete `.app` en macOS**: `node cli.js check` verifica de antemano la firma de código y la integridad ASAR. En paquetes `.app` con `ElectronAsarIntegrity` activo o firma del editor, `install` y `recover` bloquean por defecto el parcheo en disco y recomiendan el modo sin modificar el disco **`node cli.js watch`**. Modificar `app.asar` rompe la verificación de firma y puede impedir que el cliente o el `language_server` de tareas programadas arranquen.
- **Límites de localización vía CDP sin modificar el disco**: La localización mediante `watch` / `live --chinese` / `chinese:enable --live` o el interruptor de ajustes de Context Viewer se ejecuta únicamente en la capa de renderizado CDP en loopback local, sin tocar `app.asar` ni `language_server`. Por defecto solo se inyecta en la ventana principal de renderizado y en los subframes `plugin://` permitidos de Antigravity (sin afectar a complementos UI de terceros del Marketplace ni a MCP Apps personalizadas). **Los menús nativos de Electron (File/Edit/View), los menús de la bandeja del sistema y los cuadros de diálogo nativos del SO** no pueden traducirse por CDP. Al desactivarla, recarga (`Cmd/Ctrl+R`) o reinicia la ventana para restaurar el DOM original en inglés. Para detenerla o desinstalarla por completo manteniendo intacta la firma oficial, ejecuta `node cli.js chinese:disable --live && node cli.js stop-watch && node cli.js autostart:disable`.
- **Cobertura en hardware real**: Compilado sin un Mac físico disponible; el arranque en frío real en macOS, el comportamiento con Keychain/TCC y el uso de `watch` en equipo real siguen pendientes de comentarios de la comunidad. El soporte dedicado para IDE está en planificación.

</details>

---

## 🤖 Instalación con un clic para agentes de IA (For AI Agents)

Si entregas este repositorio a un asistente de IA para que lo instale, solo dile: **«Lee `AGENTS.md` o `README.md` en este repositorio e instálame este visor de contexto y panel de tokens»**.

El agente de IA solo necesita ejecutar los siguientes comandos en la raíz del repositorio para completar la instalación persistente. **Cuando se actualizan el proceso principal, preload o nuevos módulos en segundo plano, es obligatorio reiniciar el cliente por completo**:

```bash
# 1. Parchear ASAR de forma persistente e instalar todos los módulos del complemento
node cli.js install

# 2. Cerrar por completo todas las ventanas de Antigravity (incluyendo «Salir» desde el icono de la bandeja del sistema) y volver a abrir

# 3. Verificar tras el reinicio el estado de instalación y ejecución de módulos
node cli.js status
```

> [!IMPORTANT] **Normas de ejecución y verificación para agentes de IA (consulta [`AGENTS.md`](AGENTS.md))**:
> - **Sin dependencias externas**: Incluye un motor ASAR nativo en Node.js puro ([`asar-engine.js`](asar-engine.js)); no hace falta ejecutar `npm install`.
> - **Alcance de verificación de `node cli.js live`**: La inyección en caliente por CDP sin modificar el disco (y el acoplamiento en caliente del instalador) **solo carga la capa de renderizado frontend para revisar diseño UI y textos estáticos/renderizados**; no puede actualizar hooks del proceso principal en ejecución (`meter-main.js`), puentes `preload` ni nuevos módulos en segundo plano (`meter-enhance.js`). Nunca uses `live` como verificación completa de una actualización.
> - **No fuerces el cierre del proceso anfitrión desde la conversación**: Si ejecutas comandos dentro de una sesión de Antigravity, nunca cierres ni mates `Antigravity.exe`; tras la instalación persistente, el usuario debe cerrar y reabrir el cliente manualmente antes de comprobar `status`.
> - **Límites de localización y contexto**: El instalador verifica los hashes SHA-256 de archivos sin modificar para detectar alteraciones accidentales en otros parches. Ver un presupuesto actualizado o un parche cargado no demuestra que el servidor haya aceptado una solicitud ultralarga real.

---

## 🚀 Inicio rápido (Quick Start)

### Opción 1: Scripts de un clic (ideal para instalación manual diaria)

- **Windows**:
  - Instalar / Actualizar: Doble clic en [`install.bat`](install.bat)
  - Desinstalar / Restaurar: Doble clic en [`uninstall.bat`](uninstall.bat)
- **macOS / Linux**:
  - Instalar / Actualizar: `./install.sh`
  - Desinstalar / Restaurar: `./uninstall.sh`

### Opción 2: Gestor CLI

```bash
# 1. Comprobación previa del entorno (detecta automáticamente Node, ruta de Antigravity, puerto CDP y Python)
node cli.js check

# 2. Instalación con un clic (parche ASAR persistente + acoplamiento en caliente CDP en la ventana activa)
node cli.js install

# 3. Acoplamiento en caliente CDP sin modificar el disco solo en la ventana activa (si está cerrado lo lanza con puerto de depuración; en v2.33.0+ ya abierto sin depuración admite --relaunch desde terminal externo)
node cli.js live
node cli.js live --relaunch

# 3b. Modo vigilancia en segundo plano sin modificar el disco (recomendado en macOS; conserva la firma oficial; se reacopla al recargar y sale al cerrar)
#     Si chinese:enable --live está activo (o pasas --chinese una vez), inyecta automáticamente la UI en chino simplificado vía CDP local (incluyendo subframes plugin:// internos)
node cli.js watch
node cli.js watch --chinese
node cli.js stop-watch

# 3d. Activar/desactivar chino simplificado del cliente sin modificar el disco (bajo protección de firma en macOS usa modo CDP sin tocar app.asar)
node cli.js chinese:enable --live
node cli.js chinese:disable --live

# 3c. Comprobar y descargar actualizaciones sin modificar el disco; watch retomará la nueva versión verificada
node cli.js update --check-only
node cli.js update

# 4. Consultar estado actual de instalación y uso de contexto de la sesión en curso
node cli.js status

# 5. Restaurar sin pérdida el app.asar original previo a la instalación
node cli.js restore

# 6. Instalar en una ruta personalizada del cliente
node cli.js install --path "<path-to-app.asar>"

# 7. Ver / aplicar / restaurar mejoras del sistema (nivel de prompt, títulos en chino, idioma del cliente y marca)
node cli.js enhance-status
node cli.js enhance --tier 3 --chinese-title on --brand-title english
node cli.js enhance-restore
```

Si el `cli.js` de un directorio antiguo del complemento no reconoce `update`, descarga un paquete que incluya ese comando desde [GitHub Releases](https://github.com/elviscjn-cjn/antigravity-context-viewer/releases), extráelo en un directorio nuevo y ejecuta ahí `node cli.js watch`. Las actualizaciones del complemento son independientes de las del cliente Antigravity. Si la firma de macOS ya está dañada, reinstala primero el cliente oficial y confirma que las tareas programadas funcionan antes de usar `watch`.

---

## 🧪 Pruebas automatizadas (Testing)

```bash
npm test
```

Las pruebas cubren deduplicación de tokens, exceso de límite en servidor, cambio de sesión, fallos de almacenamiento, configuración de proxy, ajustes de suscripción y estado del renderizador. Las pruebas de escaneo de adjuntos pueden ejecutarse aparte con `python -m unittest attachment_scan_test.py`. Las pruebas automatizadas no sustituyen la verificación real de instalación e interfaz dentro del cliente anfitrión.

---

## 📁 Estructura del repositorio (Repository Structure)

```text
antigravity-context-viewer/
├── assets/                                 # Iconos de marca y recursos animados promocionales
│   ├── icon-dark.png / icon-light.png      # Iconos adaptables a tema oscuro y claro
│   └── promo/                              # Imagen Hero del README y 6 demos Animated WebP
├── asar-engine.js                          # Motor ASAR nativo en Node.js puro sin dependencias externas
├── cli.js                                  # CLI unificada (install / live / watch / status / check / restore / enhance*)
├── install.js                              # Orquestador de inyección ASAR y acoplamiento en caliente
├── restore.js                              # Orquestador de verificación de respaldo y restauración sin pérdida
├── meter-main.js                           # Hook de ventana del proceso principal de Electron y canal IPC de solo lectura
├── meter-core.js                           # Motor de estimación de contexto, contabilidad de tokens y tokenización
├── meter-context-unlock.js                 # Motor de parcheo de modos de longitud de contexto escritorio/CLI y restauración segura
├── meter-enhance.js                        # Motor de prompts de sistema niveles 0~4, antialucinación y títulos en chino de igual longitud
├── i18n/                                   # Diccionario de chino simplificado del cliente y runtime (zh-CN.json / i18n-runtime.js)
├── unlock/                                 # Herramientas y documentación multiplataforma de desbloqueo PR #3 (language-server & agy-cli)
├── meter-renderer.js                       # Paquete compilado de la capa de renderizado
├── src/renderer/                           # Código fuente de la capa de renderizado
├── scripts/                                # Compilación, empaquetado de releases y benchmarks
├── meter-collector.js                      # Lector de archivos locales de sesión y extractor de adjuntos
├── attachment_scan.py                      # Script central de análisis de solo lectura de adjuntos (Office / PDF / Code)
├── AGENTS.md                               # Guía dedicada de instalación en un clic y verificación para agentes de IA
├── install.bat / install.sh                # Scripts de instalación en un clic
└── uninstall.bat / .sh                     # Scripts de desinstalación y restauración en un clic
```

---

## 🛡️ Seguridad y auxiliar nativo de ventana (Security & Transparency)

- **Propósito**: El componente opcional de Windows `scripts/cli-window-helper.exe` (único código fuente: [scripts/cli-window-helper.cs](scripts/cli-window-helper.cs)) se utiliza únicamente al iniciar `agy` CLI con un clic desde el popover del complemento para localizar la nueva ventana de consola, centrarla sobre el espacio de trabajo actual y llevarla al primer plano. No contiene lógica de red, persistencia ni residencia en segundo plano.
- **Procedencia de compilación trazable (cero binarios precompilados en Git)**: El binario precompilado `scripts/cli-window-helper.exe` se eliminó del seguimiento de Git. Los binarios de release se compilan sobre la marcha desde `scripts/cli-window-helper.cs` con verificación SHA-256 solo por dos vías:
  1. GitHub Actions (`.github/workflows/release.yml`) lo compila en el momento en `windows-latest` con `.NET Framework 4.0`, genera el archivo `.sha256` y verifica su coincidencia entre jobs antes de incluirlo en el ZIP de Windows;
  2. Al ejecutar localmente `node scripts/package-release.js` o `node cli.js install` desde el árbol de fuentes, invoca `csc.exe` local y compila en el directorio temporal del sistema (sin escribir en el árbol de trabajo ni reutilizar `.exe` residuales).
- **Cadena de herramientas y recompilación manual**: Compilado con el `.NET Framework 4.0` integrado en Windows; puedes auditar el código y recompilarlo localmente en cualquier momento:
  ```powershell
  C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:exe /platform:anycpu /optimize+ /out:scripts\cli-window-helper.exe scripts\cli-window-helper.cs
  ```
- **Aviso sobre alertas de antivirus**: Al tratarse de un binario nativo auxiliar sin firma digital de ~15 KB que invoca `keybd_event`, `AttachThreadInput`, `AllowSetForegroundWindow`, `CreateToolhelp32Snapshot` y `Process.Start("cmd.exe")`, algunos motores antivirus pueden mostrar alertas heurísticas (compilar sobre la marcha en CI garantiza la trazabilidad del origen, pero **no garantiza que todos los antivirus dejen de alertar**).
- **Alternativa automática sin desactivar el antivirus**: Si prefieres no conservar ningún `.exe` o tu software de seguridad lo bloquea, no necesitas desactivar el antivirus ni comprar un certificado de firma; basta con borrar `cli-window-helper.exe` (en `scripts/cli-window-helper.exe` o `%LOCALAPPDATA%\AntigravityContextMeter\cli-window-helper.exe`). Cuando `meter-cli-launcher.js` detecta que el auxiliar falta o falla, recurre automáticamente a la consola estándar de Windows `cmd.exe /d /k`, manteniendo intactos el inicio de la CLI y la conversación (solo se omiten el centrado automático y el enfoque forzado).

---

## 🤝 Comunidad y agradecimientos (Community & Acknowledgements)

- **[LINUX DO](https://linux.do/)**: Este proyecto apoya y valora a la comunidad LINUX DO. Todos son bienvenidos a debatir y compartir ideas.
- **Enfoque original de desbloqueo de contexto**: Gracias a **Linux.do @23375** por publicar el análisis del límite de longitud de contexto y la idea de parcheo (<https://linux.do/t/topic/3117832>).
- **PR #3 (Desbloqueo de contexto multimodo y cadena de herramientas agy CLI)**: Gracias a **[@anyu0804](https://github.com/anyu0804)** por contribuir los modos `ORIG / CONST / DYN`, el análisis de puertas de anulación experimental, la alineación de `cli_serializer_max_ctx` y las herramientas y documentación multiplataforma en `unlock/`.
- **PR #4 (Centro de mejoras del sistema y prompts antialucinación)**: Gracias a **[@Jia131313](https://github.com/Jia131313)** por contribuir los niveles `0~4` de prompt del sistema, restricciones antialucinación, títulos de sesión en chino, visualización de marca y configuraciones recomendadas.
- **PR #7 / #12 (Anillo de cuota restante por modelo, ventana dual y protección de tema/Opt-in)**: Gracias a **[@Azreal2021](https://github.com/Azreal2021)** y **[@Andrew-liu](https://github.com/Andrew-liu)**.
- **PR #9 (Precios de modelos 2.31+, emparejamiento de pool compartido y sincronización en tiempo real de libro mayor de tres fuentes)**: Gracias a **[@MoiraToki](https://github.com/MoiraToki)**.
- **PR #11 (Lectura segura de configuración de localización en Preload aislado)**: Gracias a **[@yinshengphy](https://github.com/yinshengphy)**.
- **PR #13 (Anclaje dinámico de popover y expansión sin parpadeo)**: Gracias a **[@nocoo](https://github.com/nocoo)**.
- **PR #14 (Referencia de evaluación de compatibilidad en macOS)**: Gracias a **[@nokiy](https://github.com/nokiy)**.
- **Issue #17 (Investigación en VirusTotal de `cli-window-helper`, documentación de transparencia y compilación desde fuente en CI de Windows)**: Gracias a **[@riandycandra](https://github.com/riandycandra)**.
- **PR #21 (Refinamiento de la traducción al chino tradicional del panel)**: Gracias a **[@U1tr0n-Lee](https://github.com/U1tr0n-Lee)**.
- **Issue #22 (Respaldo oficial Atom/Web para actualizaciones ante límites de tasa de la API de GitHub)**: Gracias a **[@zhao33079-zhao](https://github.com/zhao33079-zhao)**.
- **Colaboradores con código fusionado en v0.9.0**: Gracias a **[@Tswatery](https://github.com/Tswatery)** ([PR #38](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/38) · [PR #53](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/53) · [PR #32](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/32)), **[@Kisaragi-Mio-0127](https://github.com/Kisaragi-Mio-0127)** ([PR #47](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/47) · [Issue #46](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/46)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #52](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/52) · [PR #72](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/72)) y **[@yuanyang749](https://github.com/yuanyang749)** ([PR #57](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/57)).
- **Colaboradores de soluciones adoptadas y compatibilidad en v0.9.0**: Gracias a **[@JYPYYy](https://github.com/JYPYYy)** ([PR #35](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/35) · [PR #36](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/36) · [PR #37](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/37)), **[@Nymph-Beta](https://github.com/Nymph-Beta)** ([Issue #42](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/42) · [PR #43](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/43) · [PR #48](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/48) · [PR #71](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/71)), **[@Staaaying](https://github.com/Staaaying)** ([PR #70](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/70) · [PR #74](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/74) · [PR #79](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/79)), **[@paojiaoleshenghuo](https://github.com/paojiaoleshenghuo)** ([PR #27](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/27)), **[@Fengsuid](https://github.com/Fengsuid)** ([PR #55](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/55)), **[@1-pluto1](https://github.com/1-pluto1)** ([PR #60](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/60)), **[@lllhhhh](https://github.com/lllhhhh)** ([PR #63](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/63)), **[@unie774](https://github.com/unie774)** ([PR #64](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/64)), **[@XiangZheng2283](https://github.com/XiangZheng2283)** ([Issue #75](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/75) · [PR #76](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/76)), **[@BetterThanAny](https://github.com/BetterThanAny)** ([Issue #77](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/77)), **[@jinyue806](https://github.com/jinyue806)** ([Issue #78](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/78)), **[@Jeffgithub0029](https://github.com/Jeffgithub0029)** ([Issue #80](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/80)), **[@x1051445024](https://github.com/x1051445024)** ([PR #61](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/61) · [Issue #50](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/50)), **[@Hirasawa8](https://github.com/Hirasawa8)** ([PR #66](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/66)), **[@shixin08052](https://github.com/shixin08052)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Xuhang0607](https://github.com/Xuhang0607)** ([PR #68](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/68)), **[@Jemiking](https://github.com/Jemiking)** ([PR #69](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/69)), **[@awu5425](https://github.com/awu5425)** ([PR #73](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/73)) y **[@MoiraToki](https://github.com/MoiraToki)** ([PR #34](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/34)).
- **Colaboradores de PR iniciales**: Gracias a **[@Lopution](https://github.com/Lopution)** ([PR #26](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/26)), **[@huron09280](https://github.com/huron09280)** ([PR #28](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/28) · [PR #143](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/143)), **[@kyrie21z](https://github.com/kyrie21z)** ([PR #30](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/30)), **[@startips](https://github.com/startips)** ([PR #31](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/31)), **[@LC9999216](https://github.com/LC9999216)** ([PR #65](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/65)), **[@zaneS085](https://github.com/zaneS085)** ([PR #67](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/67)), **[@Minggle](https://github.com/Minggle)** ([PR #81](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/81)), **[@Evander-8](https://github.com/Evander-8)** ([PR #83](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/83) · [PR #96](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/96)), **[@lilicocon](https://github.com/lilicocon)** ([PR #87](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/87)), **[@Radiummm](https://github.com/Radiummm)** ([PR #88](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/88)), **[@ltppp](https://github.com/ltppp)** ([PR #90](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/90)), **[@tihonovaaybeniz-code](https://github.com/tihonovaaybeniz-code)** ([PR #92](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/92)), **[@specific-person](https://github.com/specific-person)** ([PR #94](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/94)), **[@Viel0320](https://github.com/Viel0320)** ([PR #103](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/103)) y **[@Uki1206](https://github.com/Uki1206)** ([PR #105](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/105)).
- **Colaboradores de PR del ciclo v0.9.4**: Gracias a **[@YL1N](https://github.com/YL1N)** ([PR #155](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/155) · [PR #168](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/168)), **[@c30w](https://github.com/c30w)** ([PR #167](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/167)), **[@molo-wzq](https://github.com/molo-wzq)** ([PR #165](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/165)), **[@xavix-bit](https://github.com/xavix-bit)** ([PR #163](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/163)), **[@davidfu-dev](https://github.com/davidfu-dev)** ([PR #159](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/159)), **[@shingoxy](https://github.com/shingoxy)** ([PR #157](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/157)), **[@nanyeglm](https://github.com/nanyeglm)** ([PR #148](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/148)), **[@NearCai](https://github.com/NearCai)** ([PR #130](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/130) · [PR #137](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/137) · [PR #138](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/138)), **[@Suzukitakeko](https://github.com/Suzukitakeko)** ([PR #132](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/132) · [PR #133](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/133)), **[@pinelliazz](https://github.com/pinelliazz)** ([PR #131](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/131)), **[@fanglaosi](https://github.com/fanglaosi)** ([PR #134](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/134)), **[@deity6](https://github.com/deity6)** ([PR #121](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/121)), **[@lzk1999](https://github.com/lzk1999)** ([PR #120](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/120)) y **[@Boyi-Yu](https://github.com/Boyi-Yu)** ([PR #169](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/169)).
- **v0.9.6–v1.0.0 PR & Issue Contributors**: Thanks to **[@lautumn1990](https://github.com/lautumn1990)** ([PR #174](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/174) · [PR #176](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/176)), **[@feizaodemon](https://github.com/feizaodemon)** ([PR #177](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/177) · [PR #178](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/178)), **[@JacyWang1128](https://github.com/JacyWang1128)** ([PR #180](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/180)), **[@mbzmr](https://github.com/mbzmr)** ([PR #182](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/182) · [PR #183](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/183) · [PR #190](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/190)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #184](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/184) · [PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@Cshvee](https://github.com/Cshvee)** ([PR #185](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/185) · [Issue #186](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/186)), **[@keaihh0325](https://github.com/keaihh0325)** ([PR #187](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/187)), **[@Leo-John233](https://github.com/Leo-John233)**, and **[@wyl2607](https://github.com/wyl2607)**.
- **v1.0.1 PR & Issue Contributors**: Thanks to **[@wenbaolu6666-design](https://github.com/wenbaolu6666-design)** ([PR #196](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/196) · [Issue #195](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/195)), **[@rikfish163-rgb](https://github.com/rikfish163-rgb)** ([PR #191](https://github.com/elviscjn-cjn/antigravity-context-viewer/pull/191)), **[@awasllll0317](https://github.com/awasllll0317)** ([Issue #192](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/192)), and **[@EucalyZ](https://github.com/EucalyZ)** ([Issue #193](https://github.com/elviscjn-cjn/antigravity-context-viewer/issues/193)).
- **Proyecto origen de localización del cliente**: La localización de la interfaz de Antigravity se basa en [Antigravity-Chinese-Localization](https://github.com/antigravity-cn-community/Antigravity-Chinese-Localization) (Release `v2.34.0`), con agradecimiento a aabbWei y a los colaboradores de antigravity-cn-community. Consulta [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) para ver la licencia y los avisos de derechos de autor.

### 👥 Avatares de colaboradores (Contributor Avatars)

Ordenados por la fecha de envío de su primer PR. Haz clic en un avatar para visitar su perfil de GitHub.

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
