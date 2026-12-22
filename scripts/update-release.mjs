import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const read = (file) => readFileSync(file, 'utf8').trim()
const { version } = JSON.parse(read(new URL('../src-tauri/tauri.conf.json', import.meta.url)))
const tag = `v${version}`
const base = `https://github.com/JaydevSR/r3lemma/releases/download/${tag}`

// Each folder is one job's artifact. The two Mac jobs produce identically named
// updater archives, so keep the folders separate until the final rename.
const files = [
  // Job, Tauri output name, release suffix, updater platform (if applicable).
  ['windows-x64', `r3lemma_${version}_x64-setup.exe`, '-setup.exe', 'windows-x86_64'],
  ['windows-x64', `r3lemma-${tag}-windows-x64.zip`, '.zip'],
  ['macos-x64', `r3lemma_${version}_x64.dmg`, '.dmg'],
  ['macos-x64', 'r3lemma.app.tar.gz', '.app.tar.gz', 'darwin-x86_64'],
  ['macos-arm64', `r3lemma_${version}_aarch64.dmg`, '.dmg'],
  ['macos-arm64', 'r3lemma.app.tar.gz', '.app.tar.gz', 'darwin-aarch64'],
  ['linux-x64', `r3lemma_${version}_amd64.deb`, '.deb', 'linux-x86_64-deb'],
  ['linux-x64', `r3lemma-${version}-1.x86_64.rpm`, '.rpm', 'linux-x86_64-rpm'],
  ['linux-arm64', `r3lemma_${version}_arm64.deb`, '.deb', 'linux-aarch64-deb'],
  ['linux-arm64', `r3lemma-${version}-1.aarch64.rpm`, '.rpm', 'linux-aarch64-rpm'],
]

function decode(value, label) {
  const bytes = Buffer.from(value, 'base64')
  if (!value || bytes.toString('base64') !== value) throw new Error(`Invalid or missing ${label}`)
  return bytes.toString('utf8')
}

export function config(pubkey) {
  const key = decode(pubkey, 'TAURI_SIGNING_PUBLIC_KEY')
  if (!/^untrusted comment: [^\n]+\nRW[A-Za-z0-9+/]{54}\n?$/.test(key)) {
    throw new Error('Expected the contents of the Tauri .pub file in TAURI_SIGNING_PUBLIC_KEY')
  }
  return { bundle: { createUpdaterArtifacts: true }, plugins: { updater: { pubkey } } }
}

// Tauri wraps minisign keys and signatures in an extra layer of Base64.
// -Q returns the authenticated trusted comment only after verification.
function verifySignature(file, signature, key) {
  const path = file + '.minisig'
  writeFileSync(path, signature, { flag: 'wx' })
  try {
    return execFileSync('minisign', ['-V', '-Q', '-P', key, '-m', file], { encoding: 'utf8' }).trim()
  } finally {
    unlinkSync(path)
  }
}

export function assemble(source, destination, pubkey, notes, verify = verifySignature) {
  const key = decode(pubkey, 'TAURI_SIGNING_PUBLIC_KEY').split('\n')[1]
  const platforms = {}
  const packages = new Map()
  for (const [job, file, suffix, target] of files) {
    const path = join(source, `r3lemma-${job}`, file)
    const name = `r3lemma-${tag}-${job}${suffix}`
    packages.set(name, path)
    if (!target) continue
    const signature = read(path + '.sig')
    const comment = verify(path, decode(signature, file + '.sig'), key)
    if (!comment.endsWith(`\tfile:${file}\tversion:${version}`)) {
      throw new Error(`Signature must bind ${file} to version ${version}`)
    }
    platforms[target] = { url: `${base}/${name}`, signature }
  }

  // Refuse to mix a new release with stale files or partial output.
  mkdirSync(destination)
  for (const [name, path] of packages) copyFileSync(path, join(destination, name))
  const manifest = { version, notes: notes || undefined, platforms }
  writeFileSync(join(destination, 'latest.json'), JSON.stringify(manifest, null, 2) + '\n')
  const hashes = [...packages.keys(), 'latest.json'].sort().map((name) => {
    const bytes = readFileSync(join(destination, name))
    if (!bytes.length) throw new Error(`Empty package ${name}`)
    return createHash('sha256').update(bytes).digest('hex') + '  ' + name
  })
  writeFileSync(join(destination, 'SHA256SUMS.txt'), hashes.join('\n') + '\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , command, source, destination] = process.argv
  const pubkey = process.env.TAURI_SIGNING_PUBLIC_KEY?.trim() || ''
  const settings = config(pubkey)
  const npm = JSON.parse(read(new URL('../package.json', import.meta.url)))
  if (!/^\d+\.\d+\.\d+$/.test(version) || version !== npm.version) {
    throw new Error('Expected matching stable Tauri and npm versions')
  }
  if (command === 'config') console.log(JSON.stringify(settings))
  else if (command === 'assemble' && source && destination) {
    assemble(source, destination, pubkey, process.env.UPDATE_NOTES?.trim())
  } else throw new Error('Expected config or assemble <packages> <release>')
}
