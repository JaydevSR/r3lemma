// Regenerates the Tauri icons from the approved square app icon.
// `tauri icon` writes every platform's set; the Windows app only uses icon.ico and icon.png.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const out = mkdtempSync(path.join(tmpdir(), 'r3lemma-icons-'))
try {
  execFileSync('npx', ['tauri', 'icon', 'assets/brand/lapis/app-icon.svg', '-o', out], {
    stdio: 'inherit',
    shell: true,
  })
  for (const name of ['icon.ico', 'icon.png']) copyFileSync(path.join(out, name), path.join('src-tauri', 'icons', name))
  // Cargo does not rerun tauri-build for icon changes; touching build.rs re-embeds the executable's icon.
  const now = new Date()
  utimesSync(path.join('src-tauri', 'build.rs'), now, now)
} finally {
  rmSync(out, { recursive: true, force: true })
}
