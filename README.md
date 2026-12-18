<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lapis/r3lemma-on-dark.svg">
  <img src="assets/brand/lapis/r3lemma.svg" width="316" height="64" alt="r3lemma">
</picture>

# r3lemma · A local research workspace

Plan a paper in a project tree, follow a claim back to the data and code behind it, and see every passage that cites a source. The tree, knowledge graph and reference library share one project, so you can reorganize the paper without losing the evidence behind it.

[Install r3lemma](#install-r3lemma) · [Release notes](https://github.com/JaydevSR/r3lemma/releases/tag/v0.1.0) · [User guide](docs/guide.md) · [Architecture](docs/architecture.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/project-tree-dark.png">
  <img src="docs/images/project-tree-light.png" alt="The finite-size example in the browser prototype, with branches for study design, results and the manuscript. Sources of variation is in review.">
</picture>

## Install r3lemma

Choose a v0.1.0 download for your computer. The desktop app runs without a Node server or an AI account.

| System | Download | Install |
| --- | --- | --- |
| Windows x64 | [Setup.exe](https://github.com/JaydevSR/r3lemma/releases/download/v0.1.0/r3lemma-v0.1.0-windows-x64-setup.exe) | Run Setup, then open **r3lemma** from the Start menu. |
| macOS | [Apple silicon](https://github.com/JaydevSR/r3lemma/releases/download/v0.1.0/r3lemma-v0.1.0-macos-arm64.dmg) · [Intel](https://github.com/JaydevSR/r3lemma/releases/download/v0.1.0/r3lemma-v0.1.0-macos-x64.dmg) | Open the DMG and drag **r3lemma** into Applications. |
| Ubuntu and Debian | [x64 DEB](https://github.com/JaydevSR/r3lemma/releases/download/v0.1.0/r3lemma-v0.1.0-linux-x64.deb) · [ARM64 DEB](https://github.com/JaydevSR/r3lemma/releases/download/v0.1.0/r3lemma-v0.1.0-linux-arm64.deb) | Open the DEB in your software installer. |
| Fedora and compatible distributions | [x64 RPM](https://github.com/JaydevSR/r3lemma/releases/download/v0.1.0/r3lemma-v0.1.0-linux-x64.rpm) · [ARM64 RPM](https://github.com/JaydevSR/r3lemma/releases/download/v0.1.0/r3lemma-v0.1.0-linux-arm64.rpm) | Open the RPM in your software installer. |

Windows and Linux packages are unsigned. The Mac app has an ad hoc signature and has not been notarized by Apple. Your system may warn or block installation. See [Apple’s guidance](https://support.apple.com/en-us/102445) and [verify your download](https://github.com/JaydevSR/r3lemma/releases/download/v0.1.0/SHA256SUMS.txt) before opening it.

Windows Setup installs for your account and downloads [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) if needed. The [portable Windows ZIP](https://github.com/JaydevSR/r3lemma/releases/download/v0.1.0/r3lemma-v0.1.0-windows-x64.zip) requires WebView2 and needs to be fully extracted. Keep `WebView2Loader.dll` beside `r3lemma.exe`. Linux packages are built on Ubuntu 24.04 and require WebKitGTK 4.1.

## Start a project

Choose **New project → Manual**, enter a question and select a dedicated folder. r3lemma saves the project in `project.sqlite3` there. You can work offline.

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

<a id="build-and-run-the-windows-desktop-app"></a>

## Build from source

Install Node.js 22 or later, stable Rust and the [Tauri prerequisites for your system](https://v2.tauri.app/start/prerequisites/). On Windows with MSVC, include **Desktop development with C++** and a Windows SDK in Visual Studio Build Tools. Run from the repository root.

```sh
npm ci
npm run desktop:build
```

Run `src-tauri/target/release/r3lemma` on macOS and Linux or `.\src-tauri\target\release\r3lemma.exe` on Windows. The executable embeds the React interface. Keep any adjacent `WebView2Loader.dll` with it. See [packaging and signing](docs/packaging.md) to create installers.

### Verification

After the desktop build, run the following from the repository root on Windows. The tests use isolated projects and simulated provider responses. The desktop tests require Git on PATH. The browser tests use Microsoft Edge by default. Set `PLAYWRIGHT_EXECUTABLE` to use another Chromium executable.

```sh
npm test
npm run test:ui
npm run test:desktop
npm run test:branding
```

On macOS and Linux, run `cargo test --locked --manifest-path src-tauri/Cargo.toml --features custom-protocol` after building. For browser checks alone, run `npm run build`, `npm test` and `npm run test:ui`. Screenshots go to `.ui-test/`.

### Regenerate the app icons

After changing [the square SVG](assets/brand/lapis/app-icon.svg), run `npm run icons` to update the PNG, ICO and ICNS files in `src-tauri/icons/`, then `npm run desktop:build` to embed the new icon. Windows may cache the old taskbar icon until you sign out or restart Explorer.

## Licence and artwork

The original software and documentation are available under the [MIT licence](LICENSE). The r3lemma logo, wordmark and app icons have [separate terms](BRANDING.md). Keep the artwork in source forks, local builds and unchanged official releases. Use your own branding for modified apps you distribute.

r3lemma is independent of T3 Tools Inc. The model picker and provider integrations adapt parts of [T3 Code](https://github.com/pingdotgg/t3code/tree/v0.1.16). See the [third-party notices](THIRD_PARTY_NOTICES.md) and the [font licence](exploration/fonts/OFL.txt).
