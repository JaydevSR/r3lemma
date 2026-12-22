# Desktop installers and signing

The [desktop workflow](../.github/workflows/desktop.yml) builds on Windows, macOS and Linux. Run it from **Actions → Build desktop installers → Run workflow** on the revision to release. It uploads build artifacts for review. Publishing a GitHub release is a separate step.

## Package a local build

Follow the [build instructions](../README.md#build-from-source) on the target operating system. To reproduce the workflow, use Node.js 22 (22.13 or newer), Rust 1.100.1, `npm ci` and `npm run desktop:build -- -- --locked`. On macOS, set `MACOSX_DEPLOYMENT_TARGET=12.3` before building. Run the command for that platform below. The [installer configuration](../src-tauri/installer.conf.json) supplies the display name, icons and notices. Bundling keeps the application identifier and project storage unchanged.

| Target | Command |
| --- | --- |
| Windows, PowerShell | `npm.cmd run desktop:bundle -- --bundles nsis --config src-tauri/installer.windows.json` |
| macOS, ad hoc signature | `APPLE_SIGNING_IDENTITY=- npm run desktop:bundle -- --bundles app,dmg` |
| Linux | `npm run desktop:bundle -- --bundles deb,rpm` |

The build produces a separate browser client in `dist/` and desktop assets in `src-tauri/target/webview/`. Package only the compiled native application and configured resources. The browser workspace, design preview, tests and local review data stay outside the archive.

Look in `src-tauri/target/release/bundle/`. Windows Setup installs for the current user, creates a Start menu entry and checks for WebView2. Keep the loader DLL with the portable Windows executable when the build produces one. The Mac disk image contains an application for the build machine's architecture. Linux packages use the system WebKitGTK 4.1 libraries.

The [Git attributes](../.gitattributes) keep the embedded conversation and project initialization instructions on LF line endings across platforms. The request size and recorded text include those bytes. The desktop checks compare the complete preview with the text received by a stand-in.

### Windows portable ZIP

For the Windows portable archive, run `./scripts/portable.ps1 -Destination artifacts` with an existing destination after the release build. The archive is created once and the script refuses to overwrite an existing ZIP. It includes the executable, notices and an explicit list of resources. MSVC links the WebView2 loader into the executable. GNU builds also need the adjacent loader DLL. The archive includes that DLL when Tauri produces one. Check the installed and portable copies of `docs/guide.md`, the example table in `experiments/finite-size` and both files in `skills/r3lemma-handoff`. Developer walkthroughs, local tickets, recordings, profiles and feedback must stay outside the package.

## Sign for Windows

1. Obtain a public-trust code-signing certificate or signing service and complete its publisher identity verification. [Microsoft's overview](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) describes the choices. Check [Artifact Signing eligibility](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) before enrolling.
2. Keep private keys with the signing service or hardware token. Configure [Tauri Windows signing](https://v2.tauri.app/distribute/sign/windows/) in a separate JSON file outside the repository. For a certificate accessible in the Windows certificate store, set `bundle.windows.certificateThumbprint`, `digestAlgorithm` (`sha256`) and the issuer's `timestampUrl`. For a managed signing client use `bundle.windows.signCommand` with `%1` for the file and enable SHA-256 timestamping in the client.
3. Use a release environment authenticated with that provider. Pass the signing configuration to the bundler so it signs the app after inserting the NSIS bundle type and signs the installer before Tauri signs the update. For the portable ZIP, separately sign and timestamp the original `r3lemma.exe` after bundling. With a configuration in the home folder, run the following in PowerShell.

```powershell
npm.cmd run desktop:bundle -- --bundles nsis --config src-tauri/installer.windows.json --config "$HOME/r3lemma-signing.json"
```

Verify the app and installer with the Windows SDK's [SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool). Run `signtool verify /pa /v /tw` on each file and inspect the publisher and timestamp. A valid signature identifies the publisher. A new download can still trigger [SmartScreen](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation).

## Sign for macOS

The workflow uses an ad hoc signature. For a verified release outside the App Store, use an Apple Developer Program account and **Developer ID Application** certificate. On a trusted Mac, use the certificate name for `APPLE_SIGNING_IDENTITY` and provide notarization credentials as described in [Tauri's macOS signing guide](https://v2.tauri.app/distribute/sign/macos/). Build the disk image, confirm notarization succeeded and verify the stapled ticket with `xcrun stapler validate` on the DMG. See [Apple's distribution guidance](https://developer.apple.com/developer-id/).

## Set up signed updates

The [Tauri updater](https://v2.tauri.app/plugin/updater/) uses its own signing key, independent of OS publisher certificates. Create it once on a trusted machine with `npx tauri signer generate -w "$HOME/.tauri/r3lemma.key"` and set a password. Keep a secure backup of both. Losing either prevents updates to installed copies that trust this key.

Under **Settings → Secrets and variables → Actions**, set the repository variable `TAURI_SIGNING_PUBLIC_KEY` to the contents of `r3lemma.key.pub`. Store the contents of `r3lemma.key` in the secret `TAURI_SIGNING_PRIVATE_KEY` and its password in the secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Keep both secrets out of the checkout, build configuration and artifacts. Run signed builds only on trusted revisions.

With **sign_updates** enabled, the workflow injects the public key at compile time, then supplies the secrets only during bundling. Tauri marks the installed binary with its package type. Leave binary patching enabled so an RPM installation gets an RPM, a DEB gets a DEB and Windows can distinguish Setup from the portable ZIP. The default local build and unsigned workflow runs have no update key. They can be used for testing without signing credentials.

For a local signed build, create the ignored `.scratch/` directory if necessary. Set the public key variable and run `node scripts/update-release.mjs config > .scratch/updater.json` in Bash or PowerShell 7. Build with `npm run desktop:build -- --config .scratch/updater.json -- --locked`. Supply the private key and password as environment variables for the platform bundle command above, adding `--config .scratch/updater.json` to it. The bundler creates a `.sig` beside each updater package. The app requires a signature that covers the release version, so signing packages after a version change requires a fresh build.

## Check the release

- Run `node tests/desktop.mjs --updates-only` on Windows with the unbundled or portable executable. This covers the update dialog and restart guards using simulated update responses. On a disposable hosted runner, the signed build also tests the quiet Windows update and automatic relaunch using the same candidate twice.
- On Windows, point `R3LEMMA_EXE` at the extracted executable and run `npm.cmd run test:desktop` and `npm.cmd run test:branding`. To repeat just the [desktop interaction checks](../tests/desktop-experience.mjs), run `node tests/desktop.mjs --experience-only`. The harness uses temporary projects and a separate WebView2 profile.
- Add `--file-manager` to the interaction checks to open the temporary destinations in Explorer and verify the selected JSON file. Add `--hold-save` on Node 22.13 or later to exercise window close while a second SQLite connection holds a write lock.
- Check a physical file drop, monitor changes, OS contrast settings and keyboard menus on the target platform. Synthetic drag events, emulated display metrics and webview screenshots only cover part of these workflows.
- Check the package versions in npm, Cargo and Tauri against the tag. When dependency versions or target platforms change, update the [JavaScript notices](../THIRD_PARTY_NOTICES.md) and [native notices](../src-tauri/notices/RUST-NOTICES.txt).
- Test installation and launch with an isolated registry. Verify the app can create, close and reopen a project. Check removal on a disposable account.
- To check the comparison separately, run `node tests/desktop.mjs --workspace-only --suite=paired,pairRecovery,pairChanges,pairInFlight,pairPassage`. These checks use stand-ins. They verify two distinct approvals, matching request text, stale inputs, partial results and recovery.
- To test the upgrade from v0.2.0, point `R3LEMMA_V020_EXE` at the older extracted executable as well and run `node tests/desktop.mjs --upgrade-only`. The test uses disposable data.

## Publish a release

1. Use a new stable version `X.Y.Z` in npm, Tauri and Cargo. Run **Build desktop installers** on the release revision with **sign_updates** enabled and **check_windows_tag** empty. Optionally enter a short plain-text summary in **update_notes**. Check the commit SHA.
2. Wait for all five platform jobs and the **release** job. The workflow checks both Mac images, starts each extracted Linux DEB, tests the Windows installer and portable ZIP, and runs native tests. The [release script](../scripts/update-release.mjs) verifies each package signature and signed version with [minisign](https://manpages.ubuntu.com/manpages/noble/man1/minisign.1.html), then generates `latest.json` and `SHA256SUMS.txt`.
3. Download **r3lemma-release** and extract it to a new directory. Check `sha256sum --check SHA256SUMS.txt` on Linux. Review the ten packages and test the extracted Windows build. The seven updater signatures are embedded in `latest.json`. Keep all filenames and bytes unchanged.
4. Tag the tested commit `vX.Y.Z`, prepare a draft GitHub release with [release notes](releases/v0.4.2.md), upload all twelve files and verify their names, sizes and digests. Publish as the latest stable release. Check [the update feed](https://github.com/JaydevSR/r3lemma/releases/latest/download/latest.json) against the original and verify the downloads against the checksums.
5. To repeat the Windows installer check, run the workflow on the tag and put the same tag in `check_windows_tag`. This job downloads the published Setup executable and portable ZIP and tests both on a fresh Windows runner.

Version 0.4.1 introduces the updater. Install it once on a disposable account and use **Help → Check for updates** to verify the published feed reports the installed version as current. For subsequent releases, start from an older update-enabled installation, apply the update and confirm the app restarts and can reopen a project. The portable ZIP requires manual replacement. A system permission prompt may appear on Linux or macOS.

| Workflow artifact | Release packages |
| --- | --- |
| `r3lemma-windows-x64` | `r3lemma-vX.Y.Z-windows-x64-setup.exe`, `r3lemma-vX.Y.Z-windows-x64.zip` |
| `r3lemma-macos-arm64` | `r3lemma-vX.Y.Z-macos-arm64.dmg`, `r3lemma-vX.Y.Z-macos-arm64.app.tar.gz` |
| `r3lemma-macos-x64` | `r3lemma-vX.Y.Z-macos-x64.dmg`, `r3lemma-vX.Y.Z-macos-x64.app.tar.gz` |
| `r3lemma-linux-arm64` | `r3lemma-vX.Y.Z-linux-arm64.deb`, `r3lemma-vX.Y.Z-linux-arm64.rpm` |
| `r3lemma-linux-x64` | `r3lemma-vX.Y.Z-linux-x64.deb`, `r3lemma-vX.Y.Z-linux-x64.rpm` |
