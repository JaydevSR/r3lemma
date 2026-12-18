<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lapis/r3lemma-on-dark.svg">
  <img src="assets/brand/lapis/r3lemma.svg" width="316" height="64" alt="r3lemma">
</picture>

# r3lemma · A local research workspace

Plan a paper in a project tree, follow a claim back to the data and code behind it, and see every passage that cites a source. The tree, knowledge graph and reference library share one project, so you can reorganize the paper without losing the evidence behind it.

[Download v0.1.0 for Windows x64](https://github.com/JaydevSR/r3lemma/releases/download/v0.1.0/r3lemma-v0.1.0-windows-x64.zip) · [Release notes](https://github.com/JaydevSR/r3lemma/releases/tag/v0.1.0) · [User guide](docs/guide.md) · [Architecture](docs/architecture.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/project-tree-dark.png">
  <img src="docs/images/project-tree-light.png" alt="The finite-size example in the browser prototype, with branches for study design, results and the manuscript. Sources of variation is in review.">
</picture>

## Start on Windows

1. Download the Windows x64 ZIP and extract the entire folder. Keep `WebView2Loader.dll` next to `r3lemma.exe`. The app needs the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. This first release is unsigned. Compare the ZIP's SHA-256 hash with the checksum on the release page, then open `r3lemma.exe`.
3. Choose **New project → Manual**, enter a question and select a dedicated folder. r3lemma saves the project in `project.sqlite3` there. You can work offline without an account.

AI assistance is optional. The desktop app starts in simulation mode. To use Codex CLI, Claude Code or a local model, [choose a provider](docs/guide.md#choose-a-provider) and review the destination and project text before approving a run. External providers may charge for requests.

## Try the example in a browser

The browser prototype includes a [finite-size experiment](experiments/finite-size/brief.md). System size and time step changed together. Open **Results → Sources of variation** and follow the evidence in **Knowledge graph** to see how a controlled comparison separates the two effects.

With Node.js 22 or later, run these commands from the repository root. On Windows you can also double-click **Start Research.cmd**.

```sh
npm ci
npm run dev
```

Open [the local workspace](http://127.0.0.1:4317/). The prototype stores JSON in `.research-data/`, separately from the desktop app. Use **Export project** and then **Import project** on desktop to transfer a copy.

## User guide

- <a id="bring-a-project-into-the-desktop-app"></a>[Import a project](docs/guide.md#bring-a-project-into-the-desktop-app) or [start from a brief](docs/guide.md#create-a-project-from-a-brief).
- <a id="trace-the-inputs-to-a-finding"></a>[Trace a finding to a file version](docs/guide.md#trace-the-inputs-to-a-finding) and [check citations](docs/guide.md#review-the-project).
- <a id="run-a-local-simulation"></a>[Simulate a batch](docs/guide.md#run-a-local-simulation), <a id="choose-a-provider"></a>[configure a provider](docs/guide.md#choose-a-provider) or [ask a second model to review a result](docs/guide.md#ask-another-model-to-review-a-result).
- <a id="stop-and-recover-work"></a>[Recover an interrupted run](docs/guide.md#stop-and-recover-work) or [back up and restore a project](docs/guide.md#back-up-and-restore).

## Build and run the Windows desktop app

Install Node.js 22 or later, stable Rust and the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/). For the MSVC toolchain, include **Desktop development with C++** and a Windows SDK in Visual Studio Build Tools. Run from the repository root in PowerShell.

```powershell
npm ci
npm run desktop:build
.\src-tauri\target\release\r3lemma.exe
```

The executable embeds the React interface. It runs without a Node server. Keep any adjacent `WebView2Loader.dll` with it.

### Verification

After the desktop build, run the following from the repository root. The tests use isolated projects and simulated provider responses. The desktop tests require Git on PATH. The browser tests use Microsoft Edge by default. Set `PLAYWRIGHT_EXECUTABLE` to use another Chromium executable.

```sh
npm test
npm run test:ui
npm run test:desktop
npm run test:branding
```

For browser checks alone, run `npm run build`, `npm test` and `npm run test:ui`. Screenshots go to `.ui-test/`.

### Regenerate the app icons

After changing [the square SVG](assets/brand/lapis/app-icon.svg), run `npm run icons` to update the PNG and ICO in `src-tauri/icons/`, then `npm run desktop:build` to embed the new icon. Windows may cache the old taskbar icon until you sign out or restart Explorer.

## Licence and artwork

The original software and documentation are available under the [MIT licence](LICENSE). The r3lemma logo, wordmark and app icons have [separate terms](BRANDING.md). Keep the artwork in source forks, local builds and unchanged official releases. Use your own branding for modified apps you distribute.

r3lemma is independent of T3 Tools Inc. The model picker and provider integrations adapt parts of [T3 Code](https://github.com/pingdotgg/t3code/tree/v0.1.16). See the [third-party notices](THIRD_PARTY_NOTICES.md) and the [font licence](exploration/fonts/OFL.txt).
