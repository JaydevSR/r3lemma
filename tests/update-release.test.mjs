import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test from 'node:test'
import { assemble, config } from '../scripts/update-release.mjs'

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const encode = (text) => Buffer.from(text).toString('base64')
const key = 'RW' + 'A'.repeat(54)
const pubkey = encode(`untrusted comment: Test public key\n${key}\n`)

test('only the updater public key goes into the release configuration', () => {
  assert.deepEqual(config(pubkey), { bundle: { createUpdaterArtifacts: true }, plugins: { updater: { pubkey } } })
  for (const invalid of ['', 'key.pub', encode('private key')]) assert.throws(() => config(invalid))
})

test('prepare all seven updates and checksums from the five workflow artifacts', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'r3lemma-release-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const out = join(dir, 'release')
  const expected = {}
  function artifact(job, files) {
    const folder = join(dir, 'r3lemma-' + job)
    mkdirSync(folder)
    for (const [file, target, suffix] of files) {
      const path = join(folder, file)
      const body = job + '/' + file
      writeFileSync(path, body)
      if (target) {
        const signature = encode(body)
        writeFileSync(path + '.sig', signature)
        const name = `r3lemma-v${version}-${job}${suffix}`
        const url = `https://github.com/JaydevSR/r3lemma/releases/download/v${version}/${name}`
        expected[target] = { url, signature }
      }
    }
  }
  artifact('windows-x64', [
    [`r3lemma_${version}_x64-setup.exe`, 'windows-x86_64', '-setup.exe'],
    [`r3lemma-v${version}-windows-x64.zip`],
    ['private-recording.webm'],
  ])
  for (const [machine, cpu, deb, mac] of [
    ['x64', 'x86_64', 'amd64', 'x64'],
    ['arm64', 'aarch64', 'arm64', 'aarch64'],
  ]) {
    artifact('macos-' + machine, [
      [`r3lemma_${version}_${mac}.dmg`],
      ['r3lemma.app.tar.gz', 'darwin-' + cpu, '.app.tar.gz'],
    ])
    artifact('linux-' + machine, [
      [`r3lemma_${version}_${deb}.deb`, `linux-${cpu}-deb`, '.deb'],
      [`r3lemma-${version}-1.${cpu}.rpm`, `linux-${cpu}-rpm`, '.rpm'],
    ])
  }
  // Stand in for minisign. The release job verifies the actual signed bytes.
  function verify(file, decoded, publicKey) {
    assert.equal(publicKey, key)
    assert.equal(decoded, readFileSync(file, 'utf8'))
    return `timestamp:123\tfile:${basename(file)}\tversion:${version}`
  }
  const invalid = () => { throw new Error('Bad signature') }
  const stale = (file) => `\tfile:${basename(file)}\tversion:0.0.0`
  assert.throws(() => assemble(dir, out, pubkey, '', invalid), /Bad signature/)
  assert.throws(() => assemble(dir, out, pubkey, '', stale), /must bind/)
  const notes = 'Update notes'
  assemble(dir, out, pubkey, notes, verify)
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'latest.json'))), { version, notes, platforms: expected })
  const names = readdirSync(out).filter((name) => name !== 'SHA256SUMS.txt').sort()
  assert.equal(names.length, 11)
  assert.ok(names.includes(`r3lemma-v${version}-windows-x64.zip`))
  assert.equal(names.filter((name) => name.endsWith('.dmg')).length, 2)
  for (const { url, signature } of Object.values(expected)) {
    assert.equal(readFileSync(join(out, basename(url))).toString('base64'), signature)
  }
  const hashes = names.map((name) => {
    const digest = createHash('sha256').update(readFileSync(join(out, name))).digest('hex')
    return digest + '  ' + name
  })
  assert.equal(readFileSync(join(out, 'SHA256SUMS.txt'), 'utf8'), hashes.join('\n') + '\n')
})
