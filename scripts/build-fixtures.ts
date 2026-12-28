/**
 * Writes fixtures/v1 from the example data below. Everything here is fictional and written by hand:
 * these are format examples, not the output of the OWL squadron. Run with "npm run fixtures".
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import {
  assertReport, canonicalBytes, digestHex, releaseDigest, validateMission, validateReplay,
  type AgentRun, type Callsign, type Evidence, type MissionInput, type ReleaseSnapshot, type Replay, type Report,
} from '../src/index.ts'

const base: ReleaseSnapshot = {
  release: '1.4.0',
  source: 'fictional/harbor-vault',
  artifact: 'harbor-vault-1.4.0',
  deployment: 'harbor-vault-1.4.0',
  provenance: 'self-declared',
  files: {
    'interface.json': ['balance()', 'deposit(uint256)', 'withdraw(uint256)'],
    'roles.json': { 'withdraw(uint256)': 'owner' },
    'dependencies.json': { 'example-lib': '1.0.0', 'example-math': '2.1.0' },
    'notes.md': 'Fictional release 1.4.0\nInitial example release.',
  },
}
const head: ReleaseSnapshot = {
  release: '1.5.0',
  source: 'fictional/harbor-vault',
  artifact: 'harbor-vault-1.5.0',
  deployment: 'harbor-vault-1.4.0',
  provenance: 'self-declared',
  files: {
    'interface.json': ['balance()', 'deposit(uint256)', 'preview()', 'setFee(uint256)', 'withdraw(uint256)'],
    'roles.json': { 'setFee(uint256)': 'operator', 'withdraw(uint256)': 'owner' },
    'dependencies.json': { 'example-lib': '1.1.0', 'example-math': '2.1.0', 'example-queue': '0.3.0' },
    'notes.md': 'Fictional release 1.5.0\nAdds preview().',
  },
}

const complete: MissionInput = { missionId: 'example-v1-complete', service: 'FULL SPECTRUM', base, head }

// The same release pair, with the head deployment and head notes left out.
const { deployment: _deployment, ...headWithoutDeployment } = head
const { 'notes.md': _notes, ...filesWithoutNotes } = head.files
const incomplete: MissionInput = {
  missionId: 'example-v1-incomplete',
  service: 'FULL SPECTRUM',
  base,
  head: { ...headWithoutDeployment, files: filesWithoutNotes },
}

/** Quotes evidence from the input itself, so that an excerpt cannot drift from its source. */
function cite(mission: MissionInput, side: 'base' | 'head', id: string, path: string, key: string | number | null): Evidence {
  const snapshot = mission[side]
  const root: unknown = path === 'snapshot' ? snapshot : snapshot.files[path]
  const value = key === null ? root : (root as Record<string | number, unknown>)[key]
  if (value === undefined) throw new Error(`No ${path} ${key} in ${side}`)
  return {
    id,
    path,
    release: snapshot.release,
    pointer: key === null ? '' : `/${key}`,
    excerpt: typeof value === 'string' ? value : JSON.stringify(value),
  }
}

const releases = (mission: MissionInput) => ({
  base: { release: mission.base.release, digest: releaseDigest(mission.base) },
  head: { release: mission.head.release, digest: releaseDigest(mission.head) },
})

const SCOPES: Record<Callsign, string> = {
  SENTINEL: 'Declared contract interfaces and roles',
  CORTEX: 'Release notes compared with interface and dependency changes',
  ORIGIN: 'Declared provenance and its limits',
  MIRROR: 'Supplied artifact and deployment labels',
  NEXUS: 'Declared dependencies',
  DELTA: 'Changed files between the two releases',
}
const runs = (unfinished: Callsign[]): AgentRun[] => (Object.keys(SCOPES) as Callsign[]).map((callsign) => ({
  callsign, version: '1.0.0', scope: SCOPES[callsign], status: unfinished.includes(callsign) ? 'incomplete' : 'completed',
}))

const newRole = {
  id: 'finding-new-operator-role',
  agent: 'SENTINEL',
  title: 'New setFee(uint256) function is assigned to a new operator role',
  detail: 'Release 1.5.0 declares setFee(uint256) and assigns it to "operator". Release 1.4.0 declares neither.',
  impact: 'medium',
  confidence: 'high',
  recommendation: 'Confirm who holds the operator role and whether fee changes have limits.',
  evidence: ['ev-head-setfee', 'ev-head-setfee-role'],
} as const
const newDependency = {
  id: 'finding-new-dependency',
  agent: 'NEXUS',
  title: 'example-queue 0.3.0 was added and example-lib moved to 1.1.0',
  detail: 'The comparison covers declared versions only. The packages themselves were not examined.',
  impact: 'low',
  confidence: 'high',
  recommendation: 'Review the new dependency and the example-lib changes before release.',
  evidence: ['ev-base-lib', 'ev-head-lib', 'ev-head-queue'],
} as const
const selfDeclared = {
  id: 'finding-self-declared-provenance',
  agent: 'ORIGIN',
  title: 'Provenance is self-declared',
  detail: 'The head release describes its own origin. No independent attestation was supplied.',
  impact: 'info',
  confidence: 'high',
  recommendation: 'Supply a build attestation if origin matters to the reader.',
  evidence: ['ev-head-provenance'],
} as const

const completeReport: Report = {
  version: 1,
  missionId: complete.missionId,
  service: complete.service,
  simulation: true,
  coverage: 'complete',
  releases: releases(complete),
  agents: runs([]),
  assessments: [
    { id: 'check-interface', agent: 'SENTINEL', check: 'Compare declared interfaces and roles', status: 'assessed', reason: 'Both releases supply interface.json and roles.json.' },
    { id: 'check-notes', agent: 'CORTEX', check: 'Compare release notes with declared changes', status: 'assessed', reason: 'Both releases supply notes.md.' },
    { id: 'check-provenance', agent: 'ORIGIN', check: 'Record declared provenance', status: 'assessed', reason: 'Both releases declare their provenance.' },
    { id: 'check-deployment', agent: 'MIRROR', check: 'Compare head artifact and deployment labels', status: 'assessed', reason: 'The head release supplies both labels. Only labels were compared, not deployed code.' },
    { id: 'check-dependencies', agent: 'NEXUS', check: 'Compare declared dependencies', status: 'assessed', reason: 'Both releases supply dependencies.json.' },
    { id: 'check-files', agent: 'DELTA', check: 'List changed files', status: 'assessed', reason: 'Both releases supply files.' },
  ],
  evidence: [
    cite(complete, 'head', 'ev-head-setfee', 'interface.json', 3),
    cite(complete, 'head', 'ev-head-setfee-role', 'roles.json', 'setFee(uint256)'),
    cite(complete, 'head', 'ev-head-notes', 'notes.md', null),
    cite(complete, 'base', 'ev-base-lib', 'dependencies.json', 'example-lib'),
    cite(complete, 'head', 'ev-head-lib', 'dependencies.json', 'example-lib'),
    cite(complete, 'head', 'ev-head-queue', 'dependencies.json', 'example-queue'),
    cite(complete, 'head', 'ev-head-provenance', 'snapshot', 'provenance'),
    cite(complete, 'head', 'ev-head-artifact', 'snapshot', 'artifact'),
    cite(complete, 'head', 'ev-head-deployment', 'snapshot', 'deployment'),
  ],
  findings: [
    { ...newRole, evidence: [...newRole.evidence] },
    {
      id: 'finding-notes-omit-setfee',
      agent: 'CORTEX',
      title: 'Release notes do not mention setFee(uint256)',
      detail: 'The notes mention preview() but not the new setFee(uint256) function.',
      impact: 'medium',
      confidence: 'high',
      recommendation: 'Add setFee(uint256) and its role to the release notes.',
      evidence: ['ev-head-setfee', 'ev-head-setfee-role', 'ev-head-notes'],
    },
    {
      id: 'finding-notes-omit-dependencies',
      agent: 'CORTEX',
      title: 'Release notes do not mention the dependency changes',
      detail: 'example-lib changed version and example-queue is new. The notes mention neither.',
      impact: 'low',
      confidence: 'high',
      recommendation: 'List dependency changes in the release notes.',
      evidence: ['ev-base-lib', 'ev-head-lib', 'ev-head-queue', 'ev-head-notes'],
    },
    { ...selfDeclared, evidence: [...selfDeclared.evidence] },
    {
      id: 'finding-deployment-label-differs',
      agent: 'MIRROR',
      title: 'Head deployment label does not match the head artifact',
      detail: 'The artifact is labelled harbor-vault-1.5.0 and the deployment harbor-vault-1.4.0. Labels alone cannot show what is deployed.',
      impact: 'medium',
      confidence: 'medium',
      recommendation: 'Check which build is deployed.',
      evidence: ['ev-head-artifact', 'ev-head-deployment'],
    },
    { ...newDependency, evidence: [...newDependency.evidence] },
    {
      id: 'finding-changed-files',
      agent: 'DELTA',
      title: 'All four supplied files changed',
      detail: 'interface.json, roles.json, dependencies.json and notes.md differ between the releases.',
      impact: 'info',
      confidence: 'high',
      recommendation: 'Use the list to plan the release review.',
      evidence: ['ev-head-setfee', 'ev-head-setfee-role', 'ev-head-lib', 'ev-head-notes'],
    },
  ],
}

const completeReplay: Replay = {
  missionId: complete.missionId,
  events: [
    { second: 0, agent: 'DELTA', label: 'Lists changed files', findings: ['finding-changed-files'], assessments: ['check-files'] },
    { second: 6, agent: 'SENTINEL', label: 'Compares interfaces and roles', findings: ['finding-new-operator-role'], assessments: ['check-interface'] },
    { second: 12, agent: 'NEXUS', label: 'Compares dependencies', findings: ['finding-new-dependency'], assessments: ['check-dependencies'] },
    { second: 18, agent: 'CORTEX', label: 'Reads the release notes', findings: ['finding-notes-omit-setfee', 'finding-notes-omit-dependencies'], assessments: ['check-notes'] },
    { second: 24, agent: 'ORIGIN', label: 'Records provenance', findings: ['finding-self-declared-provenance'], assessments: ['check-provenance'] },
    { second: 30, agent: 'MIRROR', label: 'Compares labels', findings: ['finding-deployment-label-differs'], assessments: ['check-deployment'] },
  ],
}

const incompleteReport: Report = {
  version: 1,
  missionId: incomplete.missionId,
  service: incomplete.service,
  simulation: true,
  coverage: 'partial',
  releases: releases(incomplete),
  agents: runs(['CORTEX', 'MIRROR']),
  assessments: [
    completeReport.assessments![0]!,
    { id: 'check-notes', agent: 'CORTEX', check: 'Compare release notes with declared changes', status: 'not_assessed', reason: 'The head release does not supply notes.md.' },
    completeReport.assessments![2]!,
    { id: 'check-deployment', agent: 'MIRROR', check: 'Compare head artifact and deployment labels', status: 'not_assessed', reason: 'The head release does not supply a deployment label.' },
    completeReport.assessments![4]!,
    completeReport.assessments![5]!,
  ],
  evidence: [
    cite(incomplete, 'head', 'ev-head-setfee', 'interface.json', 3),
    cite(incomplete, 'head', 'ev-head-preview', 'interface.json', 2),
    cite(incomplete, 'head', 'ev-head-setfee-role', 'roles.json', 'setFee(uint256)'),
    cite(incomplete, 'head', 'ev-head-roles', 'roles.json', null),
    cite(incomplete, 'base', 'ev-base-lib', 'dependencies.json', 'example-lib'),
    cite(incomplete, 'head', 'ev-head-lib', 'dependencies.json', 'example-lib'),
    cite(incomplete, 'head', 'ev-head-queue', 'dependencies.json', 'example-queue'),
    cite(incomplete, 'head', 'ev-head-provenance', 'snapshot', 'provenance'),
    cite(incomplete, 'base', 'ev-base-notes', 'notes.md', null),
  ],
  findings: [
    { ...newRole, evidence: [...newRole.evidence] },
    {
      id: 'finding-new-preview',
      agent: 'SENTINEL',
      title: 'New preview() function has no declared role',
      detail: 'Release 1.5.0 declares preview(), and roles.json does not list it.',
      impact: 'info',
      confidence: 'high',
      recommendation: 'Confirm that preview() is meant to be open to every caller.',
      evidence: ['ev-head-preview', 'ev-head-roles'],
    },
    { ...selfDeclared, evidence: [...selfDeclared.evidence] },
    { ...newDependency, evidence: [...newDependency.evidence] },
    {
      id: 'finding-changed-files',
      agent: 'DELTA',
      title: 'Three supplied files changed and notes.md is missing from the head release',
      detail: 'interface.json, roles.json and dependencies.json differ. notes.md is present only in release 1.4.0.',
      impact: 'info',
      confidence: 'high',
      recommendation: 'Supply the head release notes and run the comparison again.',
      evidence: ['ev-head-setfee', 'ev-head-setfee-role', 'ev-head-lib', 'ev-base-notes'],
    },
  ],
}

const incompleteReplay: Replay = {
  missionId: incomplete.missionId,
  events: [
    { second: 0, agent: 'DELTA', label: 'Lists changed files', findings: ['finding-changed-files'], assessments: ['check-files'] },
    { second: 6, agent: 'SENTINEL', label: 'Compares interfaces and roles', findings: ['finding-new-operator-role', 'finding-new-preview'], assessments: ['check-interface'] },
    { second: 12, agent: 'NEXUS', label: 'Compares dependencies', findings: ['finding-new-dependency'], assessments: ['check-dependencies'] },
    { second: 18, agent: 'CORTEX', label: 'Not assessed: no head release notes', findings: [], assessments: ['check-notes'] },
    { second: 24, agent: 'ORIGIN', label: 'Records provenance', findings: ['finding-self-declared-provenance'], assessments: ['check-provenance'] },
    { second: 30, agent: 'MIRROR', label: 'Not assessed: no head deployment label', findings: [], assessments: ['check-deployment'] },
  ],
}

const sets = [
  { name: 'complete', mission: complete, report: completeReport, replay: completeReplay },
  { name: 'incomplete', mission: incomplete, report: incompleteReport, replay: incompleteReplay },
]
for (const { name, mission, report, replay } of sets) {
  assertReport(report, { profile: 'full' })
  const issues = [...validateMission(mission), ...validateReplay(replay, report)]
  if (issues.length > 0) throw new Error(`${name}: ${JSON.stringify(issues, null, 2)}`)
  const folder = new URL(`../fixtures/v1/${name}/`, import.meta.url)
  mkdirSync(folder, { recursive: true })
  const bytes = canonicalBytes(report)
  writeFileSync(new URL('mission.json', folder), canonicalBytes(mission))
  writeFileSync(new URL('report.json', folder), bytes)
  writeFileSync(new URL('report.sha256', folder), `${digestHex(bytes)}\n`)
  writeFileSync(new URL('replay.json', folder), canonicalBytes(replay))
  console.log(`${name} ${digestHex(bytes)}`)
}
