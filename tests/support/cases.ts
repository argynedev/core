import type { Replay, Report } from '../../src/index.ts'
import { mission, replay, report } from './fixtures.ts'

/** Each case breaks one rule in a valid record. `path` is where the validator must report it. */
export interface Case {
  name: string
  change: (value: any) => void
  path: string
  code: string
}

/** Rules that JSON Schema can express too. */
export const REPORT_SHAPE: Case[] = [
  { name: 'missing version', change: (r) => { delete r.version }, path: '$.version', code: 'required' },
  { name: 'version 2', change: (r) => { r.version = 2 }, path: '$.version', code: 'value' },
  { name: 'version as a string', change: (r) => { r.version = '1' }, path: '$.version', code: 'value' },
  { name: 'unknown service', change: (r) => { r.service = 'aegis' }, path: '$.service', code: 'value' },
  { name: 'service named after an object method', change: (r) => { r.service = 'constructor' }, path: '$.service', code: 'value' },
  { name: 'simulation as a string', change: (r) => { r.simulation = 'true' }, path: '$.simulation', code: 'type' },
  { name: 'unknown coverage', change: (r) => { r.coverage = 'full' }, path: '$.coverage', code: 'value' },
  { name: 'extra root field', change: (r) => { r.wallet = '0x0' }, path: '$.wallet', code: 'unknown_key' },
  { name: 'extra "__proto__" field', change: (r) => { Object.defineProperty(r, '__proto__', { value: {}, enumerable: true, configurable: true }) }, path: '$.__proto__', code: 'unknown_key' },
  { name: 'extra nested field', change: (r) => { r.findings[0].severity = 'high' }, path: '$.findings[0].severity', code: 'unknown_key' },
  { name: 'findings as an object', change: (r) => { r.findings = {} }, path: '$.findings', code: 'type' },
  { name: 'null evidence entry', change: (r) => { r.evidence[1] = null }, path: '$.evidence[1]', code: 'type' },
  { name: 'array as a finding', change: (r) => { r.findings[0] = [] }, path: '$.findings[0]', code: 'type' },
  { name: 'unknown finding agent', change: (r) => { r.findings[0].agent = 'RAVEN' }, path: '$.findings[0].agent', code: 'value' },
  { name: 'unknown run agent', change: (r) => { r.agents[0].callsign = 'OWL-01' }, path: '$.agents[0].callsign', code: 'value' },
  { name: 'id with a space', change: (r) => { r.evidence[0].id = 'a b' }, path: '$.evidence[0].id', code: 'format' },
  { name: 'id ending in a line feed', change: (r) => { r.missionId += '\n' }, path: '$.missionId', code: 'format' },
  { name: 'id of 129 characters', change: (r) => { r.missionId = 'a'.repeat(129) }, path: '$.missionId', code: 'format' },
  { name: 'empty id', change: (r) => { r.assessments[0].id = '' }, path: '$.assessments[0].id', code: 'format' },
  { name: 'blank title', change: (r) => { r.findings[0].title = ' \n' }, path: '$.findings[0].title', code: 'value' },
  { name: 'finding without evidence', change: (r) => { r.findings[0].evidence = [] }, path: '$.findings[0].evidence', code: 'value' },
  { name: 'unknown impact', change: (r) => { r.findings[0].impact = 'critical' }, path: '$.findings[0].impact', code: 'value' },
  { name: 'unknown confidence', change: (r) => { r.findings[0].confidence = 'info' }, path: '$.findings[0].confidence', code: 'value' },
  { name: 'uppercase release digest', change: (r) => { r.releases.base.digest = 'A'.repeat(64) }, path: '$.releases.base.digest', code: 'format' },
  { name: 'missing head release', change: (r) => { delete r.releases.head }, path: '$.releases.head', code: 'required' },
  { name: 'not_assessed without a reason', change: (r) => { delete r.assessments[1].reason }, path: '$.assessments[1].reason', code: 'required' },
  { name: 'scenario with a missing outcome', change: (r) => { r.scenarios = [{ role: 'reader', action: 'view', expected: true }] }, path: '$.scenarios[0].observed', code: 'required' },
]

/** Rules about relationships, which only the validators check. These start from v1/incomplete. */
export const REPORT_RULES: Case[] = [
  { name: 'duplicate evidence id', change: (r) => { r.evidence.push({ ...r.evidence[0] }) }, path: '$.evidence[9].id', code: 'duplicate' },
  { name: 'duplicate finding id', change: (r) => { r.findings[1].id = r.findings[0].id }, path: '$.findings[1].id', code: 'duplicate' },
  { name: 'duplicate assessment id', change: (r) => { r.assessments[3].id = r.assessments[0].id }, path: '$.assessments[3].id', code: 'duplicate' },
  { name: 'duplicate agent run', change: (r) => { r.agents.push({ ...r.agents[0] }) }, path: '$.agents[6].callsign', code: 'duplicate' },
  { name: 'reference to missing evidence', change: (r) => { r.findings[1].evidence.push('ev-missing') }, path: '$.findings[1].evidence[2]', code: 'dangling' },
  { name: 'reference named after an object method', change: (r) => { r.findings[0].evidence.push('toString') }, path: '$.findings[0].evidence[2]', code: 'dangling' },
  { name: 'evidence that no finding uses', change: (r) => { r.evidence.push({ ...r.evidence[0], id: 'ev-spare' }) }, path: '$.evidence[9].id', code: 'unused' },
  { name: 'evidence from an unknown release', change: (r) => { r.evidence[0].release = '9.9.9' }, path: '$.evidence[0].release', code: 'dangling' },
  { name: 'finding from an agent that did not run', change: (r) => { r.agents = r.agents.filter((a: any) => a.callsign !== 'DELTA') }, path: '$.findings[4].agent', code: 'dangling' },
  { name: 'complete coverage with checks not assessed', change: (r) => { r.coverage = 'complete' }, path: '$.coverage', code: 'coverage' },
  { name: 'complete coverage with an incomplete run', change: (r) => { r.coverage = 'complete'; for (const a of r.assessments) a.status = 'assessed' }, path: '$.coverage', code: 'coverage' },
  { name: 'partial coverage with nothing missing', change: (r) => { for (const a of r.assessments) a.status = 'assessed'; for (const a of r.agents) a.status = 'completed' }, path: '$.coverage', code: 'coverage' },
]

export const REPLAY_SHAPE: Case[] = [
  { name: 'missing events', change: (r) => { delete r.events }, path: '$.events', code: 'required' },
  { name: 'negative time', change: (r) => { r.events[0].second = -1 }, path: '$.events[0].second', code: 'value' },
  { name: 'time as a string', change: (r) => { r.events[0].second = '0' }, path: '$.events[0].second', code: 'type' },
  { name: 'unknown agent', change: (r) => { r.events[0].agent = 'AWACS' }, path: '$.events[0].agent', code: 'value' },
  { name: 'missing findings', change: (r) => { delete r.events[3].findings }, path: '$.events[3].findings', code: 'required' },
  { name: 'extra field', change: (r) => { r.events[0].title = 'x' }, path: '$.events[0].title', code: 'unknown_key' },
  { name: 'blank label', change: (r) => { r.events[0].label = '' }, path: '$.events[0].label', code: 'value' },
]

export const REPLAY_RULES: Case[] = [
  { name: 'another mission', change: (r) => { r.missionId = 'other' }, path: '$.missionId', code: 'mismatch' },
  { name: 'a finding that is never shown', change: (r) => { r.events[1].findings.pop() }, path: '$.events', code: 'uncovered' },
  { name: 'no events at all', change: (r) => { r.events = [] }, path: '$.events', code: 'uncovered' },
  { name: 'an unknown finding', change: (r) => { r.events[0].findings.push('finding-x') }, path: '$.events[0].findings[1]', code: 'dangling' },
  { name: 'an unknown assessment', change: (r) => { r.events[0].assessments.push('check-x') }, path: '$.events[0].assessments[1]', code: 'dangling' },
  { name: 'a finding shown in two events', change: (r) => { r.events.push({ ...r.events[1], second: 40, assessments: [] }) }, path: '$.events[6].findings[0]', code: 'duplicate' },
  { name: 'a finding credited to another agent', change: (r) => { r.events[0].agent = 'NEXUS' }, path: '$.events[0].findings[0]', code: 'mismatch' },
  { name: 'events out of order', change: (r) => { r.events[2].second = 1 }, path: '$.events[2].second', code: 'order' },
]

export const MISSION_SHAPE: Case[] = [
  { name: 'simulation true', change: (m) => { m.simulation = true }, path: '$.simulation', code: 'value' },
  { name: 'simulation as a string', change: (m) => { m.simulation = 'false' }, path: '$.simulation', code: 'value' },
  { name: 'simulation as null', change: (m) => { m.simulation = null }, path: '$.simulation', code: 'value' },
  { name: 'simulation as zero', change: (m) => { m.simulation = 0 }, path: '$.simulation', code: 'value' },
  { name: 'simulation in a release', change: (m) => { m.head.simulation = false }, path: '$.head.simulation', code: 'unknown_key' },
  { name: 'release name of 1,001 characters', change: (m) => { m.head.release = 'r'.repeat(1001) }, path: '$.head.release', code: 'length' },
  { name: 'missing head', change: (m) => { delete m.head }, path: '$.head', code: 'required' },
  { name: 'unknown service', change: (m) => { m.service = 'STAKING' }, path: '$.service', code: 'value' },
  { name: 'files as a list', change: (m) => { m.base.files = [] }, path: '$.base.files', code: 'type' },
  { name: 'blank file name', change: (m) => { m.base.files[' '] = 1 }, path: '$.base.files[" "]', code: 'value' },
  { name: 'null deployment', change: (m) => { m.head.deployment = null }, path: '$.head.deployment', code: 'type' },
  { name: 'missing source', change: (m) => { delete m.base.source }, path: '$.base.source', code: 'required' },
  { name: 'extra field', change: (m) => { m.clientRequestId = 'x' }, path: '$.clientRequestId', code: 'unknown_key' },
  { name: 'scenario outcome as text', change: (m) => { m.scenarios = [{ role: 'a', action: 'b', expected: 'yes', observed: true }] }, path: '$.scenarios[0].expected', code: 'type' },
]

export function changed<T extends 'report' | 'replay' | 'mission'>(kind: T, item: Case): unknown {
  const value: Report | Replay | unknown = { report, replay, mission }[kind]('v1/incomplete')
  item.change(value)
  return value
}
