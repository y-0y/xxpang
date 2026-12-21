// Reconcile the modules missing from the TypeScript checkout with the 0.5.3 release.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, readdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../', import.meta.url))
const out = join(root, 'out')
const assets = join(out, 'renderer/assets')
const release = join(root, 'recovery/0.5.3')
const read = file => readFileSync(file, 'utf8')
const assetNames = JSON.parse(read(join(release, 'assets.json')))
const asset = key => join(assets, assetNames[key])
const files = () => readdirSync(out, {recursive:true}).filter(f => statSync(join(out, f)).isFile())

function restore() {
  // A changed entry hash also changes names of chunks importing it. Keep all references in sync.
  const renamed = new Map()
  for (const file of readdirSync(assets)) {
    const key = file.startsWith('dist-')
      ? read(join(assets, file)).match(/^\/\/ node_modules\/(.+)$/m)?.[1]
      : file.replace(/-[\w-]{8}(?=\.\w+$)/, '')
    const target = assetNames[key]
    if (target && file !== target) {
      const dest = join(assets, target)
      assert(!renamed.has(target) && ![...renamed.values()].includes(target), 'Duplicate asset: ' + target)
      renameSync(join(assets, file), dest)
      renamed.set(file, target)
    }
  }
  for (const file of files()) {
    if (!/\.(js|css|html)$/.test(file)) continue
    const path = join(out, file)
    let text = read(path).replace(/\r+\n/g, '\n')
    for (const [from, to] of renamed) text = text.replaceAll(from, to)
    writeFileSync(path, text)
  }
  execFileSync('git', ['apply', '--no-index', '--whitespace=nowarn', join(release, 'release.patch')],
    {cwd:root, stdio:'inherit'})
  const entry = asset('index.js')
  const marker = '__XXPANG_KATEX_CSS__'
  assert(read(entry).includes(marker), 'Missing 0.5.3 export patch')
  const css = JSON.stringify(read(join(release, 'katex-export.css')))
  writeFileSync(entry, read(entry).replace(marker, () => css))
  for (const path of [entry, asset('index.css'), join(out,'main/index.js'), join(out,'preload/index.js')]) {
    writeFileSync(path, read(path).replaceAll('\r\n','\n').replaceAll('\n','\r\n'))
  }
}

function verify() {
  const hashes = JSON.parse(read(join(release, 'sha256.json')))
  const actual = Object.fromEntries(files().map(file => [
    file.replaceAll('\\','/'), createHash('sha256').update(readFileSync(join(out, file))).digest('hex')
  ]))
  const changed = [...new Set([...Object.keys(actual), ...Object.keys(hashes)])].filter(k => hashes[k] !== actual[k])
  assert.equal(changed.length, 0, 'Differences from 0.5.3: ' + changed.join(', '))
  console.log('0.5.3 verified: ' + Object.keys(actual).length + ' files, SHA-256 matches')
}

if (process.argv.includes('--verify')) verify()
else restore()
