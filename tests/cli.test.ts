import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { canonicalBytes, digestHex } from '../src/index.ts'
import { contractReplay, contractReport } from './support/contract.ts'
import { SETS, bytesOf, digestIn, pathOf, report } from './support/fixtures.ts'

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
const argyne = (...args: string[]) => {
  const run = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
  return { code: run.status, out: run.stdout, err: run.stderr }
}
const folder = mkdtempSync(join(tmpdir(), 'argyne-core-'))
after(() => rmSync(folder, { recursive: true }))
const save = (name: string, content: Uint8Array | string) => {
  const file = join(folder, name)
  writeFileSync(file, content)
  return file
}
const DIGEST = digestIn('v1/complete/report.sha256')
const REPORT = pathOf('v1/complete/report.json')

test('verify accepts each fixture with its recorded digest', () => {
  for (const set of ['seed', ...SETS]) {
    const run = argyne('verify', pathOf(`${set}/report.json`), digestIn(`${set}/report.sha256`))
    assert.equal(run.code, 0, run.err)
    assert.match(run.out, /^MATCH/)
    assert.match(run.out, /does not show who issued the report, and it is not a safety result/)
    assert.match(run.out, /simulated report/)
    assert.equal(run.err, '')
  }
})

test('verify says what kind of report it is', () => {
  const value = { ...report('v1/complete'), simulation: false }
  const run = argyne('verify', save('real.json', canonicalBytes(value)), digestHex(canonicalBytes(value)))
  assert.equal(run.code, 0, run.err)
  assert.match(run.out, /^  Fixed rule checks of the files that were supplied\.$/m)
  assert.match(run.out, /does not show who issued the report, and it is not a safety result/)
  assert.doesNotMatch(run.out, /simulat/i)
  assert.doesNotMatch(argyne('verify', REPORT, DIGEST).out, /Fixed rule checks/)
})

test('verify accepts an uppercase digest', () => {
  assert.equal(argyne('verify', REPORT, DIGEST.toUpperCase()).code, 0)
})

test('verify exits 3 when one field changes, even if the copy is a valid report', () => {
  const value = report('v1/complete')
  value.findings[0]!.impact = 'low'
  const run = argyne('verify', save('altered.json', canonicalBytes(value)), DIGEST)
  assert.equal(run.code, 3)
  assert.match(run.err, /^ALTERED/)
  assert.equal(run.out, '')
})

test('verify hashes bytes as received: the same data in other bytes is altered', () => {
  const source = new TextDecoder().decode(bytesOf('v1/complete/report.json'))
  for (const [i, text] of [source.trimEnd(), `${source}\n`, JSON.stringify(JSON.parse(source)), source.replaceAll('\n', '\r\n'), `\uFEFF${source}`, ''].entries()) {
    assert.equal(argyne('verify', save(`bytes-${i}.json`, text), DIGEST).code, 3, String(i))
  }
})

test('verify exits 4 when the digest matches something that is not a v1 report', () => {
  for (const [name, content] of [['text', 'hello'], ['object', '{}\n'], ['minified', JSON.stringify(report('v1/complete'))]] as const) {
    const bytes = new TextEncoder().encode(content)
    const run = argyne('verify', save(`${name}.json`, bytes), digestHex(bytes))
    assert.equal(run.code, 4, name)
    assert.match(run.err, /^MALFORMED: the digest matches, but/)
  }
})

test('unreadable files exit 5', () => {
  assert.equal(argyne('verify', join(folder, 'missing.json'), DIGEST).code, 5)
  assert.equal(argyne('verify', folder, DIGEST).code, 5)
  assert.equal(argyne('validate', join(folder, 'missing.json')).code, 5)
})

test('usage errors exit 2', () => {
  const cases = [
    [], ['unknown'], ['verify'], ['verify', REPORT], ['verify', REPORT, 'abc'], ['verify', REPORT, `0x${DIGEST}`],
    ['verify', REPORT, DIGEST, 'extra'], ['verify', REPORT, DIGEST, '--profile', 'full'], ['verify', REPORT, DIGEST, '--force'],
    ['validate'], ['validate', REPORT, REPORT], ['validate', REPORT, '--kind', 'receipt'], ['validate', REPORT, '--profile', 'strict'],
    ['validate', REPORT, '--kind', 'replay'], ['validate', REPORT, '--report', REPORT], ['validate', REPORT, '--kind', 'mission', '--profile', 'full'],
  ]
  for (const args of cases) {
    const run = argyne(...args)
    assert.equal(run.code, 2, args.join(' '))
    assert.notEqual(run.err, '')
    assert.equal(run.out, '')
  }
})

test('--help exits 0 and documents every exit code', () => {
  const run = argyne('--help')
  assert.equal(run.code, 0)
  for (const code of [0, 2, 3, 4, 5]) assert.match(run.out, new RegExp(`^  ${code}  `, 'm'))
})

test('validate accepts every fixture', () => {
  for (const set of SETS) {
    assert.equal(argyne('validate', pathOf(`${set}/report.json`), '--profile', 'full').code, 0)
    assert.equal(argyne('validate', pathOf(`${set}/mission.json`), '--kind', 'mission').code, 0)
    assert.equal(argyne('validate', pathOf(`${set}/replay.json`), '--kind', 'replay', '--report', pathOf(`${set}/report.json`)).code, 0)
  }
  assert.equal(argyne('validate', pathOf('seed/report.json')).code, 0)
})

test('a report about one contract is named with its version, and with its own notice', () => {
  const bytes = canonicalBytes(contractReport())
  const file = save('contract.json', bytes)
  assert.match(argyne('validate', file).out, /^VALID: the file is a well-formed minimal v2 report\./)
  assert.match(argyne('validate', file, '--profile', 'full').out, /^VALID: the file is a well-formed full v2 report\./)
  assert.match(argyne('validate', REPORT).out, /^VALID: the file is a well-formed minimal v1 report\./)
  const verified = argyne('verify', file, digestHex(bytes))
  assert.equal(verified.code, 0, verified.err)
  assert.match(verified.out, /^  Fixed rule checks of what is published for one contract address\.$/m)
  assert.doesNotMatch(verified.out, /supplied/)
  assert.equal(argyne('validate', save('contract-replay.json', canonicalBytes(contractReplay())), '--kind', 'replay', '--report', file).code, 0)
  const wrong = argyne('validate', save('wrong-contract.json', canonicalBytes({ ...contractReport(), scenarios: [] })))
  assert.equal(wrong.code, 4)
  assert.match(wrong.err, /^MALFORMED: the file is not a valid minimal v2 report\./)
})

test('validate exits 4 and names each problem', () => {
  const full = argyne('validate', pathOf('seed/report.json'), '--profile', 'full')
  assert.equal(full.code, 4)
  assert.match(full.err, /\$\.releases is required/)
  const crossed = argyne('validate', pathOf('v1/complete/replay.json'), '--kind', 'replay', '--report', pathOf('v1/incomplete/report.json'))
  assert.equal(crossed.code, 4)
  assert.match(crossed.err, /\$\.missionId/)
  assert.equal(argyne('validate', save('broken.json', '{')).code, 4)
  assert.equal(argyne('validate', pathOf('v1/complete/replay.json'), '--kind', 'replay', '--report', save('broken-report.json', '{')).code, 4)
})

test('file contents cannot send control sequences to the terminal', () => {
  const run = argyne('validate', save('escape.json', JSON.stringify({ '\u001B[2J\u009B\u202E': 1 })))
  assert.equal(run.code, 4)
  assert.doesNotMatch(run.err, /[\u001B\u009B\u202E]/)
})
