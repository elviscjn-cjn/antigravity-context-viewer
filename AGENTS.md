# Development and installation

## Source changes

- Edit renderer code in `src/renderer/`, then run `npm run build:renderer`.
  `lib/meter-renderer.js` is the generated bundle; include it with renderer changes.
- **UI component library & theme-engine precondition**: Any new or modified UI control, menu, popover, dialog, or panel in `src/renderer/` must follow `docs/UI_COMPONENT_SPEC.md` (reusing existing primitives) and wire surfaces/text/borders/accents to `src/renderer/colors.js` theme-engine tokens (`--ag-panel-popover-bg`, `--ag-panel-popover-fg`, `--ag-host-fg`, `--ag-host-border`, `--ag-host-control-border`, `--ag-host-accent*`, `--ag-panel-row-bg`, etc.) with `ag-host-theme-palette-change` sync — never bare `var(--popover, #...)` or hardcoded overlay backgrounds. Run `npm run check:ui-theme` before committing UI changes.
- Run `npm test` after source changes. Tests use temporary directories for settings and usage data.
- Keep local transcripts, installation manifests, backups and capture output outside the repository.
- The runtime uses Node.js built-ins and the bundled ASAR engine. No `npm install` is needed.

## Installation

Use Node.js 22.4 or later. Python is optional for attachment analysis.
Run installation commands only when installation or updating the local client is requested.

```sh
node cli.js check
node cli.js install
node cli.js status
```

Pass `--path "<path-to-app.asar>"` for a custom installation.
The installer records backup paths and checksums in the local state directory.
Check `asarPatched` and `liveWindow.active` in the status output separately:
a disk patch does not by itself confirm that the running window loaded it.

Keep Antigravity running when using CDP hot injection. Do not terminate the host
from an agent session inside Antigravity. If the archive is locked, report the
write failure and let the user close the client before retrying.

Other commands:

- `node cli.js live`: inject into the running window without patching the archive.
- `node cli.js restore`: restore the recorded backup.

## Release versioning

- Official releases starting from `1.0.0` (tag `v1.0.0`) increment the third segment as an integer and carry into the second segment after `99`:
  `1.0.0` -> `1.0.1` -> ... -> `1.0.9` -> `1.0.10` -> ... -> `1.0.99` -> `1.1.0`.
- This 99-carry rule applies to release version bumps (`getNextReleaseVersion` in `lib/meter-core.js`). Client version parsing (`parseSemver` / `compareVersions`) accepts any valid standard SemVer including historical `0.x` releases and prerelease tags.

## UI translation

Translate visible text in `src/renderer/template.html` and the renderer JavaScript
modules. Keep DOM IDs, selectors, event handlers and data structures intact.
Build the renderer and run tests before installing the translated version.

## Agent interaction guidelines

- **Proactive GitHub issue & PR resolution on every turn**: Every time the user initiates a request or conversation turn, proactively check `elvisc06/antigravity-context-viewer` on GitHub for any new open Issues or Pull Requests without waiting to be reminded. Delegate code fixes and PR validations to a dedicated colored `gemini-4-neon-high` CLI tab and resolve/merge them promptly.
- **Auto-release immediately after verified fixes merge**: Whenever open GitHub Issues/PRs or requested code fixes pass tests and merge into `origin/main`, immediately cut and publish the next official GitHub Release (following the 99-carry version rule, updating bilingual `docs/RELEASE_NOTES.md`, and uploading all 10 verified release assets + `checksums.txt`) and non-disruptively install the new build into `D:\AntigravityContextViewer\antigravity-test\resources\app.asar` without waiting to be asked whether a new release is out.
- **Post-release repo summary & X tweet email broadcast**: Immediately after publishing each GitHub Release, invoke `D:\Tools\acv-release-broadcaster\broadcast-release.cjs` to sync the centered latest-release highlights in bilingual `README` files and the GitHub repository About description (`--update-readme`, `--update-repo-about`), and generate/send the release X tweet copy email (`--send-mail`).
- **PR task checklist badge (`- [x]`)**: Every Pull Request created or merged must include a Markdown task checklist (`- [ ]` / `- [x]`) in its description body (following `.github/pull_request_template.md`) so GitHub displays the circular task progress indicator in the PR list. If an incoming community PR lacks a checklist, append one before merging.
- **Default local test client**: Always install verified Windows builds into `D:\AntigravityContextViewer\antigravity-test` (`D:\AntigravityContextViewer\antigravity-test\resources\app.asar`) without forcefully killing the running client, then remind the user to restart the test client to load disk changes.
- **Do not modify code unprompted**: Outside authorized issue/PR resolution and requested tasks, do not edit files, refactor, or run build/install commands unprompted.
- **Context-aware fast answers**: When a question involves project features or code logic, quickly read the relevant source code in the context to verify facts, then answer concisely in plain, direct language (白话). Avoid unnecessary deep searches or lengthy test runs.
- **Pure conversational questions**: If a question does not involve code or project internals, answer immediately without inspecting files or running shell commands.