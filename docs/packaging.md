# Desktop installers and signing

The [desktop workflow](../.github/workflows/desktop.yml) builds on Windows, macOS and Linux. Run it from **Actions → Build desktop installers → Run workflow** on the revision to release. It uploads build artifacts for review. Publishing a GitHub release is a separate step.

## Package a local build

Follow the [build instructions](../README.md#build-from-source) on the target operating system. Run the command for that platform after `npm run desktop:build`. The [installer configuration](../src-tauri/installer.conf.json) supplies the display name, icons and notices. Bundling keeps the application identifier and project storage unchanged.

| Target | Command |
| --- | --- |
| Windows, PowerShell | `npm.cmd run desktop:bundle -- --bundles nsis --config src-tauri/installer.windows.json` |
| macOS, ad hoc signature | `APPLE_SIGNING_IDENTITY=- npm run desktop:bundle -- --bundles dmg` |
| Linux | `npm run desktop:bundle -- --bundles deb,rpm` |

Look in `src-tauri/target/release/bundle/`. Windows Setup installs for the current user, creates a Start menu entry and checks for WebView2. Keep the loader DLL with the portable Windows executable when the build produces one. The Mac disk image contains an application for the build machine's architecture. Linux packages use the system WebKitGTK 4.1 libraries.

## Sign for Windows

1. Obtain a public-trust code-signing certificate or signing service and complete its publisher identity verification. [Microsoft's overview](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options) describes the choices. Check [Artifact Signing eligibility](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) before enrolling.
2. Keep private keys with the signing service or hardware token. Configure [Tauri Windows signing](https://v2.tauri.app/distribute/sign/windows/) in a separate JSON file outside the repository. For a certificate accessible in the Windows certificate store, set `bundle.windows.certificateThumbprint`, `digestAlgorithm` (`sha256`) and the issuer's `timestampUrl`. For a managed signing client use `bundle.windows.signCommand` with `%1` for the file and enable SHA-256 timestamping in the client.
3. Use a release environment authenticated with that provider. Sign and timestamp `r3lemma.exe` before making the portable ZIP. To sign the installer as well, pass the signing configuration to the bundler. For example, with a configuration in the home folder, run the following in PowerShell.

```powershell
npm.cmd run desktop:bundle -- --bundles nsis --config src-tauri/installer.windows.json --config "$HOME/r3lemma-signing.json"
```

Verify the app and installer with the Windows SDK's [SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool). Run `signtool verify /pa /v /tw` on each file and inspect the publisher and timestamp. A valid signature identifies the publisher. A new download can still trigger [SmartScreen](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation).

## Sign for macOS

The workflow uses an ad hoc signature. For a verified release outside the App Store, use an Apple Developer Program account and **Developer ID Application** certificate. On a trusted Mac, use the certificate name for `APPLE_SIGNING_IDENTITY` and provide notarization credentials as described in [Tauri's macOS signing guide](https://v2.tauri.app/distribute/sign/macos/). Build the disk image, confirm notarization succeeded and verify the stapled ticket with `xcrun stapler validate` on the DMG. See [Apple's distribution guidance](https://developer.apple.com/developer-id/).

## Check the release

- Check the package versions in npm, Cargo and Tauri against the tag. When dependency versions or target platforms change, update the [JavaScript notices](../THIRD_PARTY_NOTICES.md) and [native notices](../src-tauri/notices/RUST-NOTICES.txt).
- Test installation and launch with an isolated registry. Verify the app can create, close and reopen a project. Check removal on a disposable account.
- Generate SHA-256 checksums **after** signing and packaging. Upload the installers and checksum file to the release, then check the downloaded files against the hashes.
