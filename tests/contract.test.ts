import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ArgyneValidationError, assertContractMission, assertMission, assertReport, canonicalBytes, parseReport, releaseDigest,
  SERVICES, validateContractMission, validateMission, validateReplay, validateReport, type Report, type ValidationIssue,
} from '../src/index.ts'
import type { Case } from './support/cases.ts'
import {
  CONTRACT_MISSION_SHAPE, CONTRACT_REPORT_RULES, CONTRACT_REPORT_SHAPE, changedContract, contractMission, contractReplay, contractReport,
} from './support/contract.ts'
import { SETS, jsonOf, mission, replay, report } from './support/fixtures.ts'

const PROFILES = ['minimal', 'full'] as const

function expectIssue(issues: ValidationIssue[], { path, code }: Case): void {
  assert.ok(issues.some((issue) => issue.path === path && issue.code === code), `no ${code} at ${path} in ${JSON.stringify(issues, null, 2)}`)
}

test('a contract mission, its report and its replay are valid', () => {
  assert.deepEqual(validateContractMission(contractMission()), [])
  for (const profile of PROFILES) assert.deepEqual(validateReport(contractReport(), { profile }), [])
  assert.deepEqual(validateReplay(contractReplay(), contractReport()), [])
  const { simulation, ...simulated } = contractMission()
  assert.equal(simulation, false)
  assert.deepEqual(validateContractMission(simulated), [])
})

for (const item of [...CONTRACT_REPORT_SHAPE, ...CONTRACT_REPORT_RULES]) {
  test(`contract report rejected: ${item.name}`, () => {
    for (const profile of PROFILES) expectIssue(validateReport(changedContract('report', item), { profile }), item)
  })
}
for (const item of CONTRACT_MISSION_SHAPE) {
  test(`contract mission rejected: ${item.name}`, () => expectIssue(validateContractMission(changedContract('mission', item)), item))
}

test('both profiles give the same issues for a contract report', () => {
  for (const item of [...CONTRACT_REPORT_SHAPE, ...CONTRACT_REPORT_RULES].filter(({ name }) => !name.startsWith('version'))) {
    const value = changedContract('report', item)
    assert.deepEqual(validateReport(value), validateReport(value, { profile: 'full' }), item.name)
  }
})

test('validateMission refuses every contract mission, whatever else it holds', () => {
  const contract = contractMission()
  const pair = mission('v1/complete')
  for (const value of [contract, { ...contract, base: contract.head }, { ...pair, version: 2 }, { ...pair, version: 1 }]) {
    assert.ok(validateMission(value).some(({ path, code }) => path === '$.version' && code === 'unknown_key'))
    assert.throws(() => assertMission(value), ArgyneValidationError)
  }
  // Without its version it is only a pair that lacks its base.
  const { version, ...rest } = contract
  assert.equal(version, 2)
  assert.deepEqual(validateMission(rest).map(({ path, code }) => [path, code]), [['$.base', 'required']])
})

test('a mission for a pair is no contract mission', () => {
  for (const set of SETS) assert.notEqual(validateContractMission(mission(set)).length, 0)
  for (const service of SERVICES) {
    const issues = validateContractMission({ ...contractMission(), service }).map((i) => i.path)
    assert.deepEqual(issues, service === 'AEGIS' || service === 'PROVING GROUND' ? [] : ['$.service'], service)
  }
})

test('a pair marked as version 2 is refused, and the version is named', () => {
  for (const set of SETS) {
    const issues = validateReport({ ...report(set), version: 2 })
    assert.ok(issues.some((i) => i.path === '$.version' && i.message === 'is 2, which is for one release, but $.releases has a base'))
    assert.ok(issues.some((i) => i.path === '$.releases.base' && i.message === 'is not part of the v2 format'))
  }
  assert.notEqual(validateReport({ ...jsonOf('seed/report.json') as Report, version: 2 }).length, 0)
})

test('any other version is refused with the two that are supported', () => {
  for (const version of [0, 3, '2', null, [2]]) {
    for (const value of [{ ...report('v1/complete'), version }, { ...contractReport(), version }]) {
      const found = validateReport(value).find((i) => i.path === '$.version')
      assert.match(found?.message ?? '', /^must be a supported version \(1, 2\), got /, JSON.stringify(version))
    }
  }
})

test('evidence of a contract report comes from its one release', () => {
  const value: any = contractReport()
  value.evidence[1].release = 'elsewhere'
  const [issue, ...more] = validateReport(value)
  assert.deepEqual(more, [])
  assert.equal(issue!.path, '$.evidence[1].release')
  assert.equal(issue!.message, `is "elsewhere", which is not in $.releases (${JSON.stringify(value.releases.head.release)})`)
  // Naming the other release as base does not make it known.
  value.releases.base = { release: 'elsewhere', digest: 'cd'.repeat(32) }
  assert.ok(validateReport(value).some((i) => i.path === '$.evidence[1].release' && i.code === 'dangling'))
})

test('a replay is checked against a contract report by the same rules', () => {
  const lost = contractReplay()
  lost.events.pop()
  assert.deepEqual(validateReplay(lost, contractReport()).map((i) => i.code), ['uncovered'])
  const wrong = contractReplay()
  wrong.events[0]!.agent = 'DELTA'
  assert.ok(validateReplay(wrong, contractReport()).every((i) => i.code === 'mismatch'))
  const broken: any = contractReport()
  broken.releases.base = broken.releases.head
  assert.equal(validateReplay(contractReplay(), broken).at(-1)!.code, 'report')
  assert.notEqual(validateReplay(replay('v1/complete'), contractReport()).length, 0)
})

test('the bytes of a contract report are read like those of any report', () => {
  const bytes = canonicalBytes(contractReport())
  assert.deepEqual(parseReport(bytes), { value: contractReport(), issues: [] })
  assert.deepEqual(parseReport(new TextEncoder().encode(JSON.stringify(contractReport()))).issues.map((i) => i.code), ['not_canonical'])
  assert.match(releaseDigest(contractMission().head), /^[0-9a-f]{64}$/)
})

test('the version tells the two reports apart', () => {
  // This only has to pass the type check: a report is read as a pair only after its version was looked at.
  const names = (value: Report): string[] => value.version === 2
    ? [value.releases.head.release]
    : value.releases ? [value.releases.base.release, value.releases.head.release] : []
  assert.equal(names(contractReport()).length, 1)
  assert.equal(names(report('v1/complete')).length, 2)
})

test('the mission limits hold for a contract mission too', () => {
  const value: any = contractMission()
  let deep: unknown = 1
  for (let i = 0; i < 61; i++) deep = [deep]
  value.head.files['deep.json'] = deep
  assert.deepEqual(validateContractMission(value), [])
  value.head.files['deep.json'] = [deep]
  assert.deepEqual(validateContractMission(value).map((i) => i.message), ['is nested more than 64 levels deep'])
})

test('no input makes the contract validators throw', () => {
  const values: unknown[] = [undefined, null, true, 0, -1, 2, '', 'x', [], [null], {}, { version: 2 }, Object.assign([], { version: 2 }), new Map(), () => 2]
  const check = (value: unknown) => {
    for (const issues of [validateContractMission(value), validateReport(value), validateReplay(contractReplay(), value)]) {
      assert.ok(issues.every((i) => i.path.startsWith('$') && i.message !== ''))
    }
  }
  const walk = (root: unknown, parent: any) => {
    for (const key of Object.keys(parent)) {
      const original = parent[key]
      for (const value of values) {
        parent[key] = value
        check(root)
      }
      parent[key] = original
      if (original !== null && typeof original === 'object') walk(root, original)
    }
  }
  for (const value of values) {
    check(value)
    assert.notEqual(validateContractMission(value).length, 0)
    assert.notEqual(validateReport(value).length, 0)
  }
  for (const root of [contractMission(), contractReport()]) walk(root, root)
})

test('an accessor that would change its answer is refused unread', () => {
  let asked = 0
  const value = Object.defineProperty({ ...contractMission() }, 'version', { get: () => (asked++, 2), enumerable: true })
  assert.notEqual(validateContractMission(value).length, 0)
  assert.notEqual(validateReport(value).length, 0)
  assert.equal(asked, 0)
})

test('the assert helpers throw with every issue attached', () => {
  assert.doesNotThrow(() => assertContractMission(contractMission()))
  assert.doesNotThrow(() => assertReport(contractReport(), { profile: 'full' }))
  assert.throws(() => assertContractMission({}), (error) =>
    error instanceof ArgyneValidationError && error.issues.length === 4 && error.message.startsWith('Invalid contract mission: $.version is required'))
})
