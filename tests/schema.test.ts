import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { CALLSIGNS, DIGEST_PATTERN, ID_PATTERN, SERVICES, validateContractMission, validateMission, validateReplay, validateReport } from '../src/index.ts'
import { MISSION_SHAPE, REPLAY_RULES, REPLAY_SHAPE, REPORT_RULES, REPORT_SHAPE, changed } from './support/cases.ts'
import {
  CONTRACT_MISSION_SHAPE, CONTRACT_REPORT_RULES, CONTRACT_REPORT_SHAPE, changedContract, contractMission, contractReplay, contractReport,
} from './support/contract.ts'
import { SETS, jsonOf, mission, replay, report, seedMission } from './support/fixtures.ts'

const NAMES = ['report', 'report-full', 'replay', 'mission', 'contract-report', 'contract-mission'] as const
const schemas = new Map(NAMES.map((name) => [name, JSON.parse(readFileSync(new URL(`../schemas/${name}.schema.json`, import.meta.url), 'utf8'))]))
// strictRequired is off because the full profile requires fields that the minimal schema defines.
const ajv = new Ajv2020({ strict: true, strictRequired: false, strictTypes: false, allErrors: true, schemas: [...schemas.values()] })
const accepts = (name: (typeof NAMES)[number], value: unknown) => ajv.validate(`${name}.schema.json`, value)

test('schemas accept every fixture that the validators accept', () => {
  for (const set of SETS) {
    assert.ok(accepts('mission', mission(set)), ajv.errorsText())
    assert.ok(accepts('report', report(set)), ajv.errorsText())
    assert.ok(accepts('report-full', report(set)), ajv.errorsText())
    assert.ok(accepts('replay', replay(set)), ajv.errorsText())
  }
  assert.ok(accepts('mission', seedMission()), ajv.errorsText())
  assert.ok(accepts('report', jsonOf('seed/report.json')), ajv.errorsText())
  assert.ok(accepts('replay', jsonOf('seed/replay.json')), ajv.errorsText())
})

test('the schema and the validator accept a mission with simulation false', () => {
  const value = { ...mission('v1/complete'), simulation: false }
  assert.ok(accepts('mission', value), ajv.errorsText())
  assert.deepEqual(validateMission(value), [])
})

test('the full schema and the full profile name the same missing fields in the seed', () => {
  const seed = jsonOf('seed/report.json')
  assert.equal(accepts('report-full', seed), false)
  const fromSchema = ajv.errors!.map((e) => `$${e.instancePath.replace(/\/(\d+)/g, '[$1]').replaceAll('/', '.')}.${e.params['missingProperty']}`)
  assert.deepEqual(fromSchema.sort(), validateReport(seed, { profile: 'full' }).map((i) => i.path).sort())
})

test('schemas and validators reject the same structural mistakes', () => {
  for (const item of REPORT_SHAPE) {
    const value = changed('report', item)
    assert.equal(accepts('report', value), false, item.name)
    assert.equal(accepts('report-full', value), false, item.name)
    assert.notEqual(validateReport(value).length, 0, item.name)
  }
  for (const item of REPLAY_SHAPE) {
    const value = changed('replay', item)
    assert.equal(accepts('replay', value), false, item.name)
    assert.notEqual(validateReplay(value, report('v1/incomplete')).length, 0, item.name)
  }
  for (const item of MISSION_SHAPE) {
    const value = changed('mission', item)
    assert.equal(accepts('mission', value), false, item.name)
    assert.notEqual(validateMission(value).length, 0, item.name)
  }
})

test('relationship rules are left to the validators, as the README says', () => {
  for (const item of REPORT_RULES) assert.ok(accepts('report-full', changed('report', item)), `${item.name}: ${ajv.errorsText()}`)
  for (const item of REPLAY_RULES) assert.ok(accepts('replay', changed('replay', item)), `${item.name}: ${ajv.errorsText()}`)
})

/** Calls `same` for every field deleted or replaced by each of these values. */
const VALUES = [null, true, 0, 1, '', ' ', 'x', [], ['x'], {}]
const compare = (root: any, same: (label: string) => void, values: unknown[] = VALUES) => {
  const walk = (parent: any, path: string) => {
    for (const key of Object.keys(parent)) {
      const original = parent[key]
      for (const value of values) {
        parent[key] = value
        same(`${path}/${key} = ${JSON.stringify(value)}`)
      }
      if (!Array.isArray(parent)) {
        delete parent[key]
        same(`${path}/${key} deleted`)
      }
      parent[key] = original
      if (original !== null && typeof original === 'object') walk(original, `${path}/${key}`)
    }
  }
  walk(root, '')
}
const RELATIONS = new Set(['dangling', 'unused', 'coverage', 'uncovered', 'order', 'mismatch'])
// A repeated id inside one list is structural (uniqueItems); a repeated record id is not.
const structural = (issues: { path: string; code: string; message: string }[]) =>
  issues.filter((i) => !RELATIONS.has(i.code) && !(i.code === 'duplicate' && !i.message.startsWith('lists')))

test('schemas and validators agree on every single-field deletion and replacement', () => {
  const checkReport = report('v1/incomplete')
  compare(checkReport, (label) => {
    assert.equal(accepts('report', checkReport), structural(validateReport(checkReport)).length === 0, `minimal ${label}`)
    assert.equal(accepts('report-full', checkReport), structural(validateReport(checkReport, { profile: 'full' })).length === 0, `full ${label}`)
  })
  const checkReplay = replay('v1/incomplete')
  compare(checkReplay, (label) => {
    assert.equal(accepts('replay', checkReplay), structural(validateReplay(checkReplay, report('v1/incomplete'))).length === 0, label)
  })
  const checkMission = { ...mission('v1/incomplete'), scenarios: jsonOf('seed/scenarios.json'), simulation: false }
  compare(checkMission, (label) => {
    assert.equal(accepts('mission', checkMission), validateMission(checkMission).length === 0, label)
  })
})

test('schema constants match the exported ones', () => {
  const defs = (name: (typeof NAMES)[number]) => schemas.get(name).$defs
  for (const name of ['report', 'replay', 'mission'] as const) assert.equal(defs(name).id.pattern, ID_PATTERN.source)
  assert.deepEqual(defs('report').agent.enum, CALLSIGNS)
  assert.deepEqual(defs('replay').agent.enum, CALLSIGNS)
  assert.deepEqual(defs('report').service.enum, SERVICES)
  assert.deepEqual(defs('mission').service.enum, SERVICES)
  assert.equal(defs('report').releaseRef.properties.digest.pattern, DIGEST_PATTERN.source)
})

test('the contract schemas accept what the validators accept, and no other schema does', () => {
  assert.ok(accepts('contract-mission', contractMission()), ajv.errorsText())
  assert.ok(accepts('contract-report', contractReport()), ajv.errorsText())
  assert.ok(accepts('replay', contractReplay()), ajv.errorsText())
  assert.equal(accepts('mission', contractMission()), false)
  for (const name of ['report', 'report-full'] as const) assert.equal(accepts(name, contractReport()), false)
  for (const set of SETS) {
    assert.equal(accepts('contract-mission', mission(set)), false)
    assert.equal(accepts('contract-report', report(set)), false)
    assert.equal(accepts('contract-report', { ...report(set), version: 2 }), false)
  }
})

test('the contract schemas and validators reject the same structural mistakes', () => {
  for (const item of CONTRACT_REPORT_SHAPE) {
    const value = changedContract('report', item)
    assert.equal(accepts('contract-report', value), false, item.name)
    assert.notEqual(structural(validateReport(value)).length, 0, item.name)
  }
  for (const item of CONTRACT_MISSION_SHAPE) {
    const value = changedContract('mission', item)
    assert.equal(accepts('contract-mission', value), false, item.name)
    assert.notEqual(validateContractMission(value).length, 0, item.name)
  }
  for (const item of CONTRACT_REPORT_RULES) assert.ok(accepts('contract-report', changedContract('report', item)), `${item.name}: ${ajv.errorsText()}`)
})

test('the contract schemas and validators agree on every single-field deletion and replacement', () => {
  const values = [...VALUES, 2, 3, '2', 'AEGIS', false]
  const checkReport = contractReport()
  compare(checkReport, (label) => {
    for (const profile of ['minimal', 'full'] as const) {
      assert.equal(accepts('contract-report', checkReport), structural(validateReport(checkReport, { profile })).length === 0, `${profile} ${label}`)
    }
  }, values)
  const checkMission = contractMission()
  checkMission.head.artifact = 'a'
  checkMission.head.deployment = 'd'
  compare(checkMission, (label) => {
    assert.equal(accepts('contract-mission', checkMission), validateContractMission(checkMission).length === 0, label)
  }, values)
})
