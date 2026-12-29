import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { NAME } from '../src/name.ts'
import { canonicalBytes, digestHex } from '../src/index.ts'
import { report } from './support/fixtures.ts'

const SRC = join(import.meta.dirname, '../src')
const OTHER = 'Another & Näme 2'

test('only name.ts writes the product name', () => {
  for (const file of readdirSync(SRC)) {
    if (file !== 'name.ts') assert.ok(!readFileSync(join(SRC, file), 'utf8').includes(NAME), file)
  }
})

test('another name appears in every export and in the verifier, and nowhere the old one', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'core-name-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  cpSync(SRC, join(folder, 'src'), { recursive: true })
  writeFileSync(join(folder, 'package.json'), '{"type":"module"}')
  const file = join(folder, 'src/name.ts')
  writeFileSync(file, readFileSync(file, 'utf8').replace(`'${NAME}'`, `'${OTHER}'`))
  const core = await import(pathToFileURL(join(folder, 'src/index.ts')).href) as typeof import('../src/index.ts')

  // One report says it is simulated and one does not, because their titles and notices differ.
  for (const simulation of [true, false]) {
    const value = { ...report('v1/complete'), simulation } as ReturnType<typeof report>
    const html = core.exportHtml(value)
    const markdown = core.exportMarkdown(value)
    const pdf = Buffer.from(core.exportPdf(value)).toString('latin1')
    assert.match(html, simulation ? /<title>Simulated Another &amp; Näme 2 report / : /<title>Another &amp; Näme 2 report /)
    assert.ok(!html.includes('Another & '), 'the name is escaped in HTML')
    assert.match(markdown, /^# Another .*Näme 2 FULL SPECTRUM report$/m)
    assert.match(pdf, simulation ? /\/Title \(Simulated Another & N\\344me 2 report / : /\/Title \(Another & N\\344me 2 report /)
    for (const text of [html, markdown, pdf]) assert.ok(!text.includes(NAME))
    // The name is no part of a report, so its digest stays.
    assert.equal(core.digestHex(core.canonicalBytes(value)), digestHex(canonicalBytes(value)))

    const path = join(folder, `${simulation}.json`)
    writeFileSync(path, canonicalBytes(value))
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(folder, 'src/cli.ts'), 'verify', path, digestHex(canonicalBytes(value))], { encoding: 'utf8' })
    assert.equal(status, 0, stderr)
    assert.ok(!`${stdout}${stderr}`.includes(NAME), stdout + stderr)
  }
})
