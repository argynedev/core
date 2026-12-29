import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import {
  ArgyneValidationError, CanonicalError, assertMission, canonicalBytes, exportHtml, exportMarkdown, exportPdf,
  validateMission, validateReport, type Report,
} from '../src/index.ts'
import { EXPORTS, VALIDATIONS } from './support/hostile.ts'
import { mission, report } from './support/fixtures.ts'

const script = fileURLToPath(new URL('support/hostile.ts', import.meta.url))
/** A separate process with a small heap, so that a failure ends that process and not the test run. */
function measure(name: string): { ms: number; mib: number; entries: number; size: number } {
  const run = spawnSync(process.execPath, ['--max-old-space-size=256', script, name], { encoding: 'utf8', timeout: 30_000 })
  assert.equal(run.status, 0, `${name} ended with ${run.signal ?? run.status}`)
  return JSON.parse(run.stdout)
}

for (const name of Object.keys(VALIDATIONS)) {
  test(`errors stay small and quick: ${name}`, () => {
    const { ms, mib, entries, size } = measure(name)
    assert.ok(entries >= 1 && entries <= 101, `${entries} entries`)
    assert.ok(size < 150_000, `${size} characters`)
    assert.ok(mib < 100, `${mib} MiB`)
    assert.ok(ms < 2000, `${ms} ms`) // The target is 500 ms. This leaves room for a busy machine.
  })
}

for (const name of Object.keys(EXPORTS)) {
  test(`exports do not multiply long text: ${name}`, () => {
    const { size } = measure(name)
    assert.ok(size < 8_000_000, `${size} bytes`)
  })
}

test('exactly 100 issues are listed in full, and any more are counted', () => {
  const wrong = (count: number) => {
    const value: any = mission('v1/complete')
    for (let i = 0; i < count; i++) value.head[`extra${i}`] = 0
    return validateMission(value)
  }
  assert.equal(wrong(100).length, 100)
  assert.ok(wrong(100).every((issue) => issue.code === 'unknown_key'))
  const more = wrong(101)
  assert.equal(more.length, 101)
  assert.deepEqual(more.at(-1), { path: '$', code: 'more', message: 'has 1 more issue that is not listed' })
  assert.deepEqual(wrong(350).at(-1), { path: '$', code: 'more', message: 'has 250 more issues that are not listed' })
  assert.deepEqual(more.slice(0, 100), wrong(100))
})

test('the same limit applies to values that are not JSON, and to the thrown errors', () => {
  const value: any = mission('v1/complete')
  value.head.files['list.json'] = Array(5000).fill(-0)
  assert.equal(validateMission(value).at(-1)!.message, 'has 4,900 more issues that are not listed')
  assert.throws(() => canonicalBytes(value), (error) => error instanceof CanonicalError && error.issues.length === 101)
  assert.throws(() => assertMission(value), (error) => error instanceof ArgyneValidationError && error.message.endsWith('(and 4,999 more)'))
})

test('names of ordinary length are shown whole, and long ones keep both ends', () => {
  const pathFor = (key: string) => {
    const value: any = mission('v1/complete')
    value.head.files[key] = -0
    return validateMission(value)[0]!.path
  }
  const ordinary = `src/${'a'.repeat(100)}.sol`
  assert.equal(pathFor(ordinary), `$.head.files["${ordinary}"]`)
  const path = pathFor(`start ${'m'.repeat(5000)} end.sol`)
  assert.match(path, /^\$\.head\.files\["start m+\.\.\.m+ end\.sol"\]$/)
  assert.ok(path.length < 200)
  assert.ok(pathFor('🦉'.repeat(5000)).isWellFormed())
})

test('evidence that several findings cite is repeated in full while it is short', () => {
  const value = report('v1/complete')
  const cited = value.findings.flatMap((f) => f.evidence).length
  assert.ok(cited > value.evidence.length)
  assert.equal(exportHtml(value).split('<pre dir="auto">').length - 1, cited)
})

test('long evidence is printed once, and later findings point to it', () => {
  const value = report('v1/complete')
  value.evidence[0]!.excerpt = 'q'.repeat(400_000)
  const users = value.findings.filter((f) => f.evidence.includes(value.evidence[0]!.id))
  assert.ok(users.length > 1)
  value.findings = [...value.findings, ...Array.from({ length: 5 }, (_, i) => ({ ...users[0]!, id: `again-${i}` }))]
  const total = users.length + 5
  const texts: string[] = [exportHtml(value), exportMarkdown(value), Buffer.from(exportPdf(value)).toString('latin1')]
  for (const text of texts) {
    const pointers = text.split(`Printed in full under finding`).length - 1
    const copies = (text.match(/q/g)!.length - (text.match(/q/g)!.length % 400_000)) / 400_000
    assert.ok(copies >= 1 && copies < total, `${copies} copies`)
    assert.equal(pointers + copies, total)
  }
})

test('a report with a very large number of pages can be exported to PDF', () => {
  const value: Report = report('v1/complete')
  value.findings[0]!.detail = `a${'\n'.repeat(3_500_000)}b`
  assert.deepEqual(validateReport(value, { profile: 'full' }), [])
  const text = Buffer.from(exportPdf(value).slice(-200)).toString('latin1')
  assert.match(text, /%%EOF\n$/)
})

/** The path reported for a bad value under this file name. */
const pathOfKey = (key: string) => {
  const value: any = mission('v1/complete')
  value.head.files = { [key]: -0 }
  return validateMission(value)[0]!.path
}
const HALF = /\\u[dD][89a-fA-F]|\uFFFD/
const PADS = ['', 'a', 'ab', 'abc']

test('a shortened name never shows half of an emoji, wherever the cuts fall', () => {
  for (const before of PADS) {
    for (const after of PADS) {
      const path = pathOfKey(`${before}${'😀'.repeat(400)}${after}`)
      assert.ok(path.isWellFormed())
      assert.doesNotMatch(path, HALF)
      // The first cut keeps 80 units and the last one 37. Each loses one more when it falls inside a pair.
      const first = before + '😀'.repeat(Math.floor((80 - before.length) / 2))
      const last = '😀'.repeat(Math.floor((37 - after.length) / 2)) + after
      assert.equal(path, `$.head.files["${first}...${last}"]`)
    }
  }
})

test('a shortened path never shows half of an emoji, wherever the cuts fall', () => {
  const seen = new Set<string>()
  for (const before of PADS) {
    for (const after of PADS) {
      const value: any = mission('v1/complete')
      let inner: unknown = -0
      for (let i = 0; i < 12; i++) inner = { [`${i === 11 ? before : ''}${'😀'.repeat(55)}${i === 0 ? after : ''}`]: inner }
      value.head.files = inner
      const { path } = validateMission(value)[0]!
      assert.ok(path.length > 900 && path.length <= 1000)
      assert.ok(path.isWellFormed())
      assert.doesNotMatch(path, HALF)
      seen.add(path)
    }
  }
  assert.equal(seen.size, 16)
})

test('a shortened value never shows half of an emoji, wherever the cut falls', () => {
  for (const before of PADS) {
    for (const length of [38, 39, 40, 49, 50, 51, 400]) {
      const value: any = mission('v1/complete')
      value.service = before + '😀'.repeat(length)
      const { message } = validateMission(value)[0]!
      assert.ok(message.isWellFormed())
      assert.doesNotMatch(message, HALF)
    }
  }
})

test('names that differ in a part that is kept stay different', () => {
  const names = PADS.flatMap((before) => PADS.flatMap((after) => ['😀', '😁', '🦉'].flatMap((emoji) => [
    `${before}${emoji}${'😀'.repeat(400)}${after}`, `${before}${'😀'.repeat(400)}${emoji}${after}`])))
  assert.equal(new Set(names.map(pathOfKey)).size, new Set(names).size)
})

test('an unpaired surrogate that is really in a name is still reported and shown, even at a cut', () => {
  const long = 'x'.repeat(400)
  const at = (index: number, half: string) => long.slice(0, index) + half + long.slice(index + 1)
  for (const [key, shown] of [
    [at(79, '\uD83D'), '\\ud83d...'], [at(79, '\uDE00'), '\\ude00...'], [at(363, '\uDE00'), '...\\ude00'], [at(363, '\uD83D'), '...\\ud83d'],
    [`😀\uDE00`, '😀\\ude00'],
  ] as const) {
    const value: any = mission('v1/complete')
    value.head.files = { [key]: 1 }
    const issue = validateMission(value)[0]!
    assert.equal(issue.message, 'has a key with an unpaired surrogate, which UTF-8 cannot represent')
    assert.ok(issue.path.includes(shown), issue.path)
  }
  // In the part that is cut away, it is still reported.
  const value: any = mission('v1/complete')
  value.head.files = { [at(200, '\uD83D')]: 1 }
  assert.match(validateMission(value)[0]!.message, /unpaired surrogate/)
})
