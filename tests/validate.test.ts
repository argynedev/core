import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ArgyneValidationError, CALLSIGNS, assertMission, assertReplay, assertReport, canonicalBytes, parseReport,
  validateMission, validateReplay, validateReport, type Report, type ValidationIssue,
} from '../src/index.ts'
import { MISSION_SHAPE, REPLAY_RULES, REPLAY_SHAPE, REPORT_RULES, REPORT_SHAPE, changed, type Case } from './support/cases.ts'
import { SETS, bytesOf, jsonOf, mission, replay, report, seedMission } from './support/fixtures.ts'

function expectIssue(issues: ValidationIssue[], { path, code }: Case): void {
  assert.ok(issues.some((issue) => issue.path === path && issue.code === code), `no ${code} at ${path} in ${JSON.stringify(issues, null, 2)}`)
}

test('the seed is a valid minimal report, replay and mission', () => {
  assert.deepEqual(validateReport(jsonOf('seed/report.json')), [])
  assert.deepEqual(validateReplay(jsonOf('seed/replay.json'), jsonOf('seed/report.json')), [])
  assert.deepEqual(validateMission(seedMission()), [])
})

test('the seed is not a full report, and each missing field is named', () => {
  const paths = validateReport(jsonOf('seed/report.json'), { profile: 'full' }).map((issue) => issue.path)
  for (const path of ['$.agents', '$.assessments', '$.releases', '$.evidence[0].pointer', '$.evidence[2].excerpt', '$.findings[1].impact', '$.findings[0].recommendation']) {
    assert.ok(paths.includes(path), path)
  }
  assert.ok(!paths.includes('$.scenarios'))
})

for (const set of SETS) {
  test(`${set} is valid under both profiles`, () => {
    assert.deepEqual(validateMission(mission(set)), [])
    assert.deepEqual(validateReport(report(set)), [])
    assert.deepEqual(validateReport(report(set), { profile: 'full' }), [])
    assert.deepEqual(validateReplay(replay(set), report(set)), [])
  })

  test(`${set} quotes evidence that exists in its mission`, () => {
    const input = mission(set)
    for (const item of report(set).evidence) {
      const snapshot = [input.base, input.head].find((s) => s.release === item.release)!
      let value: unknown = item.path === 'snapshot' ? snapshot : snapshot.files[item.path]
      if (item.pointer !== '') value = (value as Record<string, unknown>)[item.pointer!.slice(1)]
      assert.equal(item.excerpt, typeof value === 'string' ? value : JSON.stringify(value), item.id)
    }
  })
}

test('the examples show what the brief asks for', () => {
  const [full, partial] = [report('v1/complete'), report('v1/incomplete')]
  assert.equal(full.coverage, 'complete')
  assert.deepEqual(new Set(full.agents!.map((a) => a.callsign)), new Set(CALLSIGNS))
  assert.ok(full.findings.filter((f) => f.agent === 'CORTEX').length > 1)
  const paths = new Map(full.evidence.map((e) => [e.id, e.path]))
  assert.ok(full.findings.some((f) => new Set(f.evidence.map((id) => paths.get(id))).size > 1))

  const input = mission('v1/incomplete')
  assert.ok(!('deployment' in input.head) && !('notes.md' in input.head.files))
  assert.equal(partial.coverage, 'partial')
  assert.deepEqual(partial.assessments!.filter((a) => a.status === 'not_assessed').map((a) => a.id), ['check-notes', 'check-deployment'])
})

for (const item of [...REPORT_SHAPE, ...REPORT_RULES]) {
  test(`report rejected: ${item.name}`, () => {
    for (const profile of ['minimal', 'full'] as const) expectIssue(validateReport(changed('report', item), { profile }), item)
  })
}
for (const item of [...REPLAY_SHAPE, ...REPLAY_RULES]) {
  test(`replay rejected: ${item.name}`, () => expectIssue(validateReplay(changed('replay', item), report('v1/incomplete')), item))
}
for (const item of MISSION_SHAPE) {
  test(`mission rejected: ${item.name}`, () => expectIssue(validateMission(changed('mission', item)), item))
}

test('one broken rule gives one issue', () => {
  for (const item of REPORT_RULES.filter(({ code }) => code === 'duplicate')) {
    if (item.name === 'duplicate evidence id' || item.name === 'duplicate agent run') {
      assert.equal(validateReport(changed('report', item)).length, 1, item.name)
    }
  }
})

test('several problems are all reported', () => {
  const value = report('v1/complete')
  value.version = 3 as 1
  value.findings[0]!.evidence.push('nope')
  value.evidence[2]!.path = ''
  assert.deepEqual(validateReport(value).map((i) => i.path).sort(), ['$.evidence[2].path', '$.findings[0].evidence[2]', '$.version'])
})

test('complete coverage needs assessments, but a minimal report may omit the list', () => {
  const base = jsonOf('seed/report.json') as Report
  assert.deepEqual(validateReport({ ...base, coverage: 'complete' }), [])
  assert.equal(validateReport({ ...base, coverage: 'complete', assessments: [] })[0]!.path, '$.coverage')
  assert.deepEqual(validateReport({ ...base, coverage: 'partial', assessments: [] }), [])
})

test('an OWL that did not run may still explain a check that was not assessed', () => {
  const value = report('v1/incomplete')
  value.agents = value.agents!.filter((a) => a.callsign !== 'MIRROR')
  assert.deepEqual(validateReport(value, { profile: 'full' }), [])
  value.assessments![3]!.status = 'assessed'
  assert.equal(validateReport(value)[0]!.path, '$.assessments[3].agent')
})

test('a report with no findings and no evidence is valid', () => {
  const value = { ...report('v1/complete'), findings: [], evidence: [] }
  assert.deepEqual(validateReport(value, { profile: 'full' }), [])
  assert.deepEqual(validateReplay({ missionId: value.missionId, events: [] }, value), [])
})

test('a replay cannot be checked against an invalid report', () => {
  const issues = validateReplay(replay('v1/complete'), { ...report('v1/complete'), version: 2 })
  assert.equal(issues.at(-1)!.code, 'report')
  assert.equal(validateReplay(replay('v1/complete'), undefined).at(-1)!.code, 'report')
})

test('any JSON value at any position is handled without throwing', () => {
  const values: unknown[] = [null, true, 0, -1, '', 'x', [], [null], [[]], {}, { id: 1 }, { evidence: {} }]
  const everyPosition = (root: unknown, visit: (replace: (value: unknown) => void) => void) => {
    const walk = (parent: any) => {
      for (const key of Object.keys(parent)) {
        const original = parent[key]
        visit((value) => { parent[key] = value })
        parent[key] = original
        if (original !== null && typeof original === 'object') walk(original)
      }
    }
    walk(root)
  }
  const good = report('v1/incomplete')
  const targets = [
    { root: report('v1/incomplete'), check: (v: unknown) => [validateReport(v), validateReport(v, { profile: 'full' }), validateReplay(replay('v1/incomplete'), v)] },
    { root: replay('v1/incomplete'), check: (v: unknown) => [validateReplay(v, good)] },
    { root: mission('v1/incomplete'), check: (v: unknown) => [validateMission(v)] },
  ]
  for (const { root, check } of targets) {
    for (const value of values) check(value)
    everyPosition(root, (replace) => {
      for (const value of values) {
        replace(value)
        for (const issues of check(root)) assert.ok(issues.every((i) => i.path.startsWith('$') && i.message !== ''))
      }
    })
  }
})

test('an unknown profile is an issue, not a silent fallback', () => {
  assert.equal(validateReport(report('v1/complete'), { profile: 'strict' as 'full' })[0]!.code, 'profile')
})

test('the assert helpers throw with every issue attached', () => {
  assert.doesNotThrow(() => assertReport(report('v1/complete'), { profile: 'full' }))
  assert.doesNotThrow(() => assertReplay(replay('v1/complete'), report('v1/complete')))
  assert.doesNotThrow(() => assertMission(mission('v1/complete')))
  for (const run of [() => assertReport({}), () => assertReplay({}, {}), () => assertMission({})]) {
    assert.throws(run, (error) => error instanceof ArgyneValidationError && error.issues.length > 1 && error.message.includes('$.'))
  }
})

test('parseReport accepts only canonical UTF-8 bytes', () => {
  const bytes = bytesOf('v1/complete/report.json')
  const source = new TextDecoder().decode(bytes)
  const encode = (text: string) => new TextEncoder().encode(text)
  assert.deepEqual(parseReport(bytes, { profile: 'full' }).value, report('v1/complete'))
  const refused: [string, Uint8Array, string][] = [
    ['no final line feed', encode(source.trimEnd()), 'not_canonical'],
    ['Windows line endings', encode(source.replaceAll('\n', '\r\n')), 'not_canonical'],
    ['minified', encode(JSON.stringify(JSON.parse(source))), 'not_canonical'],
    ['a repeated key that hides an earlier value', encode(source.replace('"coverage": "complete"', '"coverage": "partial",\n  "coverage": "complete"')), 'not_canonical'],
    ['a byte order mark', encode(`\uFEFF${source}`), 'json'],
    ['trailing text', encode(`${source}x`), 'json'],
    ['nothing', new Uint8Array(), 'json'],
    ['invalid UTF-8', Uint8Array.from([0x22, 0xff, 0x22]), 'encoding'],
    ['an invalid report', canonicalBytes({}), 'required'],
  ]
  for (const [name, input, code] of refused) {
    const result = parseReport(input)
    assert.equal(result.value, undefined, name)
    assert.equal(result.issues[0]!.code, code, name)
  }
})

const levels = (count: number): unknown => {
  let value: unknown = 1
  for (let i = 0; i < count; i++) value = i % 2 ? [value] : { a: value }
  return value
}

test('a mission may be nested 64 levels in total and no deeper', () => {
  const value = mission('v1/complete')
  // The mission, its release and the file list are three levels, so a file can hold 61 more.
  value.head.files['deep.json'] = levels(61)
  assert.deepEqual(validateMission(value), [])
  for (const count of [62, 200, 200_000]) {
    value.head.files['deep.json'] = levels(count)
    const issues = validateMission(value)
    assert.equal(issues.length, 1)
    assert.match(issues[0]!.path, /^\$\.head\.files\["deep\.json"\]/)
    assert.equal(issues[0]!.message, 'is nested more than 64 levels deep')
  }
})

test('a mission release name may have 1,000 characters and no more', () => {
  for (const side of ['base', 'head'] as const) {
    const value = mission('v1/complete')
    value[side].release = 'r'.repeat(1000)
    assert.deepEqual(validateMission(value), [])
    value[side].release += 'r'
    assert.deepEqual(validateMission(value), [{ path: `$.${side}.release`, code: 'length', message: 'must not be longer than 1,000 characters' }])
  }
})

test('the mission limits do not apply to reports and replays', () => {
  const value = report('v1/complete')
  const long = 'r'.repeat(5000)
  for (const item of value.evidence) if (item.release === value.releases!.head.release) item.release = long
  value.releases!.head.release = long
  assert.deepEqual(validateReport(value, { profile: 'full' }), [])
  assert.deepEqual(validateReplay(replay('v1/complete'), value), [])
})
