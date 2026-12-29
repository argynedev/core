import type { ContractMission, Replay, ReportV2 } from '../../src/index.ts'
import type { Case } from './cases.ts'

/** Made up. Fresh copies on every call, so that a test can change them. */
const RELEASE = '0xA11cE00000000000000000000000000000000001 read at 2026-12-29T07:05:12Z'

export const contractMission = (): ContractMission => ({
  version: 2,
  missionId: 'contract-1',
  service: 'AEGIS',
  head: {
    release: RELEASE,
    source: 'Sourcify, chain 4663',
    provenance: 'Made up for the tests',
    files: { 'interface.json': ['mint(address,uint256)', 'transfer(address,uint256)'], 'chain/read.json': { v: 1, madeUp: true, gaps: [] } },
  },
  simulation: false,
})

export const contractReport = (): ReportV2 => ({
  version: 2,
  missionId: 'contract-1',
  service: 'AEGIS',
  simulation: false,
  coverage: 'partial',
  evidence: [
    { id: 'ev-1', path: 'interface.json', release: RELEASE, pointer: '/0', excerpt: 'mint(address,uint256)' },
    { id: 'ev-2', path: 'interface.json', release: RELEASE, pointer: '', excerpt: '' },
  ],
  findings: [
    {
      id: 'finding-1', agent: 'SENTINEL', title: 'New tokens: mint(address,uint256)', evidence: ['ev-1'],
      detail: 'Only names were read.', impact: 'high', confidence: 'medium', recommendation: 'Read this function.',
    },
    {
      id: 'finding-2', agent: 'NEXUS', title: '1 library is linked', evidence: ['ev-1', 'ev-2'],
      detail: 'One name and one address.', impact: 'info', confidence: 'high', recommendation: 'Look at it.',
    },
  ],
  agents: [
    { callsign: 'SENTINEL', version: '1.3.0', scope: 'One contract.', status: 'completed' },
    { callsign: 'NEXUS', version: '1.3.0', scope: 'One contract.', status: 'completed' },
  ],
  assessments: [
    { id: 'sentinel.new-tokens', agent: 'SENTINEL', check: 'Look for new tokens', status: 'assessed', reason: 'Two names were read.' },
    { id: 'sentinel.holders', agent: 'SENTINEL', check: 'Read who the owner is now', status: 'not_assessed', reason: 'It was not read.' },
    { id: 'nexus.libraries', agent: 'NEXUS', check: 'List linked libraries', status: 'assessed', reason: 'One was named.' },
  ],
  releases: { head: { release: RELEASE, digest: 'ab'.repeat(32) } },
})

export const contractReplay = (): Replay => ({
  missionId: 'contract-1',
  events: [
    { second: 0, agent: 'SENTINEL', findings: ['finding-1'], label: 'Names read', assessments: ['sentinel.new-tokens', 'sentinel.holders'] },
    { second: 3, agent: 'NEXUS', findings: ['finding-2'], label: 'Libraries read', assessments: ['nexus.libraries'] },
  ],
})

/** What JSON Schema can express too. */
export const CONTRACT_REPORT_SHAPE: Case[] = [
  { name: 'a base release', change: (r) => { r.releases.base = { ...r.releases.head } }, path: '$.releases.base', code: 'unknown_key' },
  { name: 'an empty base', change: (r) => { r.releases.base = null }, path: '$.releases.base', code: 'unknown_key' },
  { name: 'no head release', change: (r) => { delete r.releases.head }, path: '$.releases.head', code: 'required' },
  { name: 'a base in place of the head', change: (r) => { r.releases = { base: r.releases.head } }, path: '$.releases.head', code: 'required' },
  { name: 'no releases', change: (r) => { delete r.releases }, path: '$.releases', code: 'required' },
  { name: 'scenarios', change: (r) => { r.scenarios = [{ role: 'reader', action: 'view', expected: true, observed: true }] }, path: '$.scenarios', code: 'unknown_key' },
  { name: 'an empty list of scenarios', change: (r) => { r.scenarios = [] }, path: '$.scenarios', code: 'unknown_key' },
  { name: 'no agents', change: (r) => { delete r.agents }, path: '$.agents', code: 'required' },
  { name: 'an empty list of agents', change: (r) => { r.agents = [] }, path: '$.agents', code: 'value' },
  { name: 'no assessments', change: (r) => { delete r.assessments }, path: '$.assessments', code: 'required' },
  { name: 'an empty list of assessments', change: (r) => { r.assessments = [] }, path: '$.assessments', code: 'value' },
  { name: 'an assessed check without a reason', change: (r) => { delete r.assessments[0].reason }, path: '$.assessments[0].reason', code: 'required' },
  { name: 'evidence without a pointer', change: (r) => { delete r.evidence[0].pointer }, path: '$.evidence[0].pointer', code: 'required' },
  { name: 'evidence without an excerpt', change: (r) => { delete r.evidence[0].excerpt }, path: '$.evidence[0].excerpt', code: 'required' },
  ...['detail', 'impact', 'confidence', 'recommendation'].map((key): Case => (
    { name: `a finding without ${key}`, change: (r) => { delete r.findings[0][key] }, path: `$.findings[0].${key}`, code: 'required' })),
  { name: 'another field', change: (r) => { r.contract = '0x0' }, path: '$.contract', code: 'unknown_key' },
  { name: 'version 1', change: (r) => { r.version = 1 }, path: '$.releases.base', code: 'required' },
  { name: 'version 3', change: (r) => { r.version = 3 }, path: '$.version', code: 'value' },
  { name: 'version as a string', change: (r) => { r.version = '2' }, path: '$.version', code: 'value' },
]

/** Rules about relationships, which only the validators check. */
export const CONTRACT_REPORT_RULES: Case[] = [
  { name: 'evidence from another release', change: (r) => { r.evidence[0].release = '1.0.0' }, path: '$.evidence[0].release', code: 'dangling' },
  { name: 'evidence that no finding uses', change: (r) => { r.evidence.push({ ...r.evidence[0], id: 'ev-spare' }) }, path: '$.evidence[2].id', code: 'unused' },
  { name: 'a reference to missing evidence', change: (r) => { r.findings[0].evidence.push('ev-9') }, path: '$.findings[0].evidence[1]', code: 'dangling' },
  { name: 'a repeated finding id', change: (r) => { r.findings[1].id = 'finding-1' }, path: '$.findings[1].id', code: 'duplicate' },
  { name: 'a finding from an agent that did not run', change: (r) => { r.agents.pop() }, path: '$.findings[1].agent', code: 'dangling' },
  { name: 'complete coverage with a check not assessed', change: (r) => { r.coverage = 'complete' }, path: '$.coverage', code: 'coverage' },
]

export const CONTRACT_MISSION_SHAPE: Case[] = [
  { name: 'a base', change: (m) => { m.base = structuredClone(m.head) }, path: '$.base', code: 'unknown_key' },
  { name: 'no head', change: (m) => { delete m.head }, path: '$.head', code: 'required' },
  { name: 'scenarios', change: (m) => { m.scenarios = [] }, path: '$.scenarios', code: 'unknown_key' },
  { name: 'no version', change: (m) => { delete m.version }, path: '$.version', code: 'required' },
  { name: 'version 1', change: (m) => { m.version = 1 }, path: '$.version', code: 'value' },
  { name: 'version 3', change: (m) => { m.version = 3 }, path: '$.version', code: 'value' },
  { name: 'version as a string', change: (m) => { m.version = '2' }, path: '$.version', code: 'value' },
  { name: 'another service', change: (m) => { m.service = 'NEXUS' }, path: '$.service', code: 'value' },
  { name: 'a service that needs a pair', change: (m) => { m.service = 'FULL SPECTRUM' }, path: '$.service', code: 'value' },
  { name: 'simulation true', change: (m) => { m.simulation = true }, path: '$.simulation', code: 'value' },
  { name: 'a release name of 1,001 characters', change: (m) => { m.head.release = 'r'.repeat(1001) }, path: '$.head.release', code: 'length' },
  { name: 'files as a list', change: (m) => { m.head.files = [] }, path: '$.head.files', code: 'type' },
  { name: 'a blank file name', change: (m) => { m.head.files[' '] = 1 }, path: '$.head.files[" "]', code: 'value' },
  { name: 'no source', change: (m) => { delete m.head.source }, path: '$.head.source', code: 'required' },
  { name: 'another field', change: (m) => { m.contract = {} }, path: '$.contract', code: 'unknown_key' },
]

export function changedContract(kind: 'report' | 'mission', item: Case): unknown {
  const value = kind === 'report' ? contractReport() : contractMission()
  item.change(value)
  return value
}
