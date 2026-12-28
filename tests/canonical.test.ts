import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import vm from 'node:vm'
import { CanonicalError, MAX_DEPTH, canonicalBytes, digestHex, releaseDigest, validateMission, validateReplay, validateReport } from '../src/index.ts'
import { SETS, jsonOf, pathOf } from './support/fixtures.ts'

const text = (value: unknown) => new TextDecoder().decode(canonicalBytes(value))

const AWKWARD = {
  // Integer-like keys, which JavaScript objects list first and in numeric order.
  keys: { b: 1, 10: 1, 9: 1, a: 1, '': 1, '01': 1, A: 1, _: 1, 'é': 1 },
  // UTF-16 order puts the emoji first. Code point order would put it last.
  utf16: { '\uFF5E': 1, '\u{1F989}': 1 },
  strings: ['"\\/\b\f\n\r\t\u0000\u001f\u007f\u2028', '中文 עברית 🦉', '</script>', 'e\u0301', 'é'],
  numbers: [0, 1, -1, 1.5, 100, 1e20, 1e21, 1.25e21, 123456789012345680000, 1e-6, 1e-7, 1.5e-9, 0.1, 5e-324, 1.7976931348623157e308, 2 ** 53],
  empty: [{}, [], '', null, true, false],
}

test('keys are sorted by UTF-16 code unit, even when they look like integers', () => {
  assert.equal(text({ b: 1, 10: 2, 9: [], a: {} }), '{\n  "10": 2,\n  "9": [],\n  "a": {},\n  "b": 1\n}\n')
  assert.deepEqual([...text(AWKWARD.utf16).matchAll(/"(.+?)"/g)].map((m) => m[1]), ['\u{1F989}', '\uFF5E'])
})

test('output matches JSON.stringify for ordinary sorted data and parses back unchanged', () => {
  const sorted = { a: [1, { b: 'x', c: null }], d: { e: [], f: {} }, g: 'é\n"' }
  assert.equal(text(sorted), `${JSON.stringify(sorted, null, 2)}\n`)
  assert.deepEqual(JSON.parse(text(AWKWARD)), AWKWARD)
})

test('input is not modified, and key order does not affect the bytes', () => {
  const value = Object.freeze({ b: Object.freeze([2, 1]), a: 1 })
  assert.equal(text(value), text({ a: 1, b: [2, 1] }))
  assert.deepEqual(Object.keys(value), ['b', 'a'])
})

test('a "__proto__" key is ordinary data', () => {
  assert.equal(text(JSON.parse('{"__proto__": {"x": 1}}')), '{\n  "__proto__": {\n    "x": 1\n  }\n}\n')
})

test('plain data from another realm, or without a prototype, is accepted', () => {
  assert.equal(text(vm.runInNewContext('({ b: [1], a: {} })')), text({ a: {}, b: [1] }))
  assert.equal(text(Object.assign(Object.create(null), { a: 1 })), text({ a: 1 }))
})

test('the same object may appear twice, but not inside itself', () => {
  const shared = { x: 1 }
  assert.equal(text([shared, shared]), text([{ x: 1 }, { x: 1 }]))
})

const cyclic: Record<string, unknown> = {}
cyclic['self'] = cyclic
const nested = (levels: number) => {
  let value: unknown = 1
  for (let i = 0; i < levels; i++) value = [value]
  return value
}
const sparse = [1, 2, 3]
delete sparse[1]

const ALTERED: [name: string, value: unknown, path: string][] = [
  ['undefined', undefined, '$'],
  ['an undefined property', { a: { b: undefined } }, '$.a.b'],
  ['undefined in an array', [1, undefined], '$[1]'],
  ['NaN', { a: NaN }, '$.a'],
  ['Infinity', [Infinity], '$[0]'],
  ['-Infinity', [-Infinity], '$[0]'],
  ['negative zero', { a: -0 }, '$.a'],
  ['a function', { a: () => 1 }, '$.a'],
  ['a toJSON method', { toJSON: () => 1 }, '$.toJSON'],
  ['a symbol', { a: Symbol('x') }, '$.a'],
  ['a symbol key', { [Symbol('x')]: 1 }, '$'],
  ['a bigint', { a: 1n }, '$.a'],
  ['a Date', { a: new Date(0) }, '$.a'],
  ['a Map', { a: new Map([[1, 2]]) }, '$.a'],
  ['a byte array', { a: new Uint8Array(2) }, '$.a'],
  ['a boxed string', { a: new String('x') }, '$.a'],
  ['a class instance', { a: new (class Thing { x = 1 })() }, '$.a'],
  ['inherited properties', { a: Object.create({ x: 1 }) }, '$.a'],
  ['an accessor', { get a() { throw new Error('must not run') } }, '$.a'],
  ['a hidden property', Object.defineProperty({}, 'a', { value: 1, enumerable: false }), '$.a'],
  ['an empty array slot', sparse, '$[1]'],
  ['a named property on an array', Object.assign([1], { extra: 1 }), '$.extra'],
  ['an unpaired surrogate', { a: 'x\uD800' }, '$.a'],
  ['an unpaired surrogate in a key', { '\uDC00': 1 }, '$["\\udc00"]'],
  ['a cycle', cyclic, '$.self'],
  ['excessive nesting', nested(MAX_DEPTH + 1), `$${'[0]'.repeat(MAX_DEPTH)}`],
  ['nesting that would exhaust the stack', nested(200_000), `$${'[0]'.repeat(MAX_DEPTH)}`],
]
for (const [name, value, path] of ALTERED) {
  test(`canonicalBytes refuses ${name}, and validators report it without throwing`, () => {
    assert.throws(() => canonicalBytes(value), (error) => {
      assert.ok(error instanceof CanonicalError)
      assert.equal(error.issues[0]!.path, path)
      return true
    })
    for (const issues of [validateReport(value), validateReplay(value, value), validateMission(value)]) {
      // Missions have a lower nesting limit, so they stop sooner on the same path.
      if (name.includes('nesting')) assert.ok(path.startsWith(issues[0]!.path))
      else assert.equal(issues[0]!.path, path)
      assert.equal(issues[0]!.code, 'not_json')
    }
  })
}

test('nesting up to the limit is accepted', () => {
  assert.doesNotThrow(() => canonicalBytes(nested(MAX_DEPTH)))
})

const python = spawnSync('python3', ['-I', '--version']).status === 0
test('an independent Python implementation produces the same digests', { skip: python ? false : 'python3 is not installed' }, (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'argyne-core-'))
  t.after(() => rmSync(folder, { recursive: true }))
  const awkward = join(folder, 'awkward.json')
  writeFileSync(awkward, JSON.stringify(AWKWARD))
  const files = [
    ...['report', 'replay', 'base', 'head', 'scenarios'].map((name) => pathOf(`seed/${name}.json`)),
    ...SETS.flatMap((set) => ['mission', 'report', 'replay'].map((name) => pathOf(`${set}/${name}.json`))),
  ]
  const script = fileURLToPath(new URL('support/canonical.py', import.meta.url))
  const other = (file: string) => {
    const run = spawnSync('python3', ['-I', script, file], { encoding: 'utf8' })
    assert.equal(run.status, 0, run.stderr)
    return run.stdout.trim()
  }
  assert.equal(other(pathOf('seed/report.json')), '06e44239f6ccef5c595065834625a364777edefabc7ca1dfe31f9e2eb0aa1040')
  for (const file of files) assert.equal(other(file), digestHex(canonicalBytes(jsonOf(file.slice(pathOf('').length)))), file)
  assert.equal(other(awkward), digestHex(canonicalBytes(AWKWARD)))
})

test('a release digest equals the digest of its canonical bytes, however large or nested', () => {
  const awkward = { release: '1', source: 's', files: { AWKWARD } }
  assert.equal(releaseDigest(awkward), digestHex(canonicalBytes(awkward)))
  const wide = Array.from({ length: 30_000 }, (_, i) => [i, `é🦉${i}`, {}])
  for (const content of [nested(50), wide, 'x🦉'.repeat(200_000), Array.from({ length: 200 }, () => nested(60))]) {
    const snapshot = { release: '1', source: 's', files: { content } }
    assert.equal(releaseDigest(snapshot), digestHex(canonicalBytes(snapshot)))
    assert.equal(text(snapshot), JSON.stringify(JSON.parse(text(snapshot)), null, 2) + '\n')
  }
})
