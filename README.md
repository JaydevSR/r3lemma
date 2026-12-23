<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lapis/r3lemma-on-dark.svg">
  <img src="assets/brand/lapis/r3lemma.svg" width="316" height="64" alt="r3lemma">
</picture>

# r3lemma · A local research workspace

Start with a research question. Keep a useful sentence with the data behind it. When a measurement changes, find the sentence that needs another look. The conversation, project tree, knowledge graph and reference library share one local project.

**New in [v0.5.0](docs/releases/v0.5.0.md)** · Review each kept sentence against its last checked evidence, follow changes to attached files and compare your wording with a Markdown or LaTeX draft. Plain Markdown headings render again.

[Install r3lemma](#install-r3lemma) · [Release notes](https://github.com/JaydevSR/r3lemma/releases/tag/v0.5.0) · [User guide](docs/guide.md) · [Architecture](docs/architecture.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/conversation-dark.png">
  <img src="docs/images/conversation-light.png" alt="A desktop conversation about system size and time step. A follow-up question has six measurements attached, Simulation selected and the request ready for review.">
</picture>

## Install r3lemma

The desktop app runs without a Node server or an AI account. [Back up each project](docs/guide.md#back-up-and-restore) before upgrading. In an installed copy of v0.4.1 or later, choose **Help → Check for updates**. For older versions, close the old app and install v0.5.0 below. On Windows, leave **Delete the application data** unchecked in older uninstallers to keep locally created projects.

| System | Download | Install |
| --- | --- | --- |
| Windows x64 | [Setup.exe](https://github.com/JaydevSR/r3lemma/releases/download/v0.5.0/r3lemma-v0.5.0-windows-x64-setup.exe) · [Portable ZIP](https://github.com/JaydevSR/r3lemma/releases/download/v0.5.0/r3lemma-v0.5.0-windows-x64.zip) | Run Setup for in-app updates. For a portable copy, extract the entire ZIP and open **r3lemma.exe**. |
| macOS 12.3 or later | [Apple silicon](https://github.com/JaydevSR/r3lemma/releases/download/v0.5.0/r3lemma-v0.5.0-macos-arm64.dmg) · [Intel](https://github.com/JaydevSR/r3lemma/releases/download/v0.5.0/r3lemma-v0.5.0-macos-x64.dmg) | Open the DMG and drag **r3lemma** into Applications. |
| Ubuntu and Debian | [x64 DEB](https://github.com/JaydevSR/r3lemma/releases/download/v0.5.0/r3lemma-v0.5.0-linux-x64.deb) · [ARM64 DEB](https://github.com/JaydevSR/r3lemma/releases/download/v0.5.0/r3lemma-v0.5.0-linux-arm64.deb) | Open the DEB in your software installer. |
| Fedora and compatible distributions | [x64 RPM](https://github.com/JaydevSR/r3lemma/releases/download/v0.5.0/r3lemma-v0.5.0-linux-x64.rpm) · [ARM64 RPM](https://github.com/JaydevSR/r3lemma/releases/download/v0.5.0/r3lemma-v0.5.0-linux-arm64.rpm) | Open the RPM in your software installer. |

[Check your download](docs/guide.md#install-or-upgrade) against [SHA256SUMS.txt](https://github.com/JaydevSR/r3lemma/releases/download/v0.5.0/SHA256SUMS.txt) before opening it. The app verifies signed updates independently of your operating system. Windows and Linux packages lack OS publisher signatures. The Mac app has an ad hoc signature and lacks Apple notarization. Your system may warn or block installation. See [Apple’s guidance](https://support.apple.com/en-us/102445).

Windows Setup installs for your account and downloads [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) if needed. The portable ZIP requires the WebView2 runtime. If the ZIP includes `WebView2Loader.dll`, keep it beside `r3lemma.exe`. Linux packages are built on Ubuntu 24.04 and require WebKitGTK 4.1.

For [future updates](docs/guide.md#update-from-the-app), select **Update available** in the status bar. **Help → Check for updates** lets you check now or turn off automatic checks. Portable ZIPs still require manual replacement.

## Start a project

1. Open **New conversation** and type a question. To explore the app offline, choose **Ways to start → Try an example** and correct one measurement to see which sentence needs review.
2. Open **Add context** (+) to [bring in evidence](docs/guide.md#bring-work-from-elsewhere). **Save locally** creates a project on this computer. To choose the folder yourself, use **New project → Manual**.
3. **Question actions** (…) → **Paste answer** brings in a response from another tool. To use Codex CLI, Claude Code or a local model, [choose a provider](docs/guide.md#choose-a-provider), then check **Review request** before sending. You can also try **Simulation** offline.
4. Select a passage and choose **Why?** to inspect its inputs or **Use in draft** to [keep it with supporting evidence](docs/guide.md#keep-a-sentence-and-check-a-correction).

### Compare answers

**Compare saved answers** opens two existing records locally. Under **Question actions**, [**Compare new answers**](docs/guide.md#compare-new-answers) sends the same reviewed question, evidence and history to two destinations. You approve each potentially billable call separately and can stop after the first. The second request excludes the first reply. Use **Challenge** when you want a reviewer to see that reply and critique it.

### Make the workspace your own

Press **Ctrl+K** (Command+K on Mac) and type `>` to search actions. Try `> larger text` or `> question outline`. In [Settings](docs/guide.md#desktop-controls), remap shortcuts, adjust reading width and contrast, or save a display preset. [Prompts and drafts](docs/guide.md#prepare-a-question-and-keep-alternatives) let you reuse questions and set one aside while you work on another.

## Try the example in a browser

The browser prototype includes a [finite-size experiment](experiments/finite-size/brief.md). System size and time step changed together. Open **Results → Sources of variation** and follow the evidence in **Knowledge graph** to see how a controlled comparison separates the two effects.

<details>
  <summary>View the example project tree</summary>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/project-tree-dark.png">
    <img src="docs/images/project-tree-light.png" alt="The finite-size example in the browser prototype, with branches for study design, results and the manuscript. Sources of variation is in review.">
  </picture>
</details>

With Node.js 22.13 or later, run these commands from the repository root. On Windows you can also double-click **Start Research.cmd**.

```sh
npm ci
npm run dev
```

Open [the local workspace](http://127.0.0.1:4317/). The prototype stores JSON in `.research-data/`, separately from the desktop app. Use **Export project** and then **Import project** on desktop to transfer a copy.

## User guide

- [Start with a question](docs/guide.md#start-with-a-question), [check what leaves your computer](docs/guide.md#check-what-leaves-the-computer) or [branch a discussion](docs/guide.md#continue-branch-and-return).
- <a id="bring-a-project-into-the-desktop-app"></a>[Import a project](docs/guide.md#bring-a-project-into-the-desktop-app) or [start from a brief](docs/guide.md#create-a-project-from-a-brief).
- <a id="trace-the-inputs-to-a-finding"></a>[Trace a finding to a file version](docs/guide.md#trace-the-inputs-to-a-finding) and [check citations](docs/guide.md#review-the-project).
- <a id="run-a-local-simulation"></a>[Simulate a batch](docs/guide.md#run-a-local-simulation), <a id="choose-a-provider"></a>[configure a provider](docs/guide.md#choose-a-provider) or [ask a second model to review a result](docs/guide.md#ask-another-model-to-review-a-result).
- <a id="stop-and-recover-work"></a>[Recover an interrupted run](docs/guide.md#stop-and-recover-work) or [back up and restore a project](docs/guide.md#back-up-and-restore).

<a id="build-and-run-the-windows-desktop-app"></a>

## Build from source

Install Node.js 22.13 or later, stable Rust and the [Tauri prerequisites for your system](https://v2.tauri.app/start/prerequisites/). On Windows with MSVC, include **Desktop development with C++** and a Windows SDK in Visual Studio Build Tools. On Linux, install the OpenSSL development package (`libssl-dev` on Ubuntu). Run from the repository root. In Windows PowerShell, use `npm.cmd run desktop:build -- -- --locked` so both argument separators reach the build tool.

```sh
npm ci
npm run desktop:build -- -- --locked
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
