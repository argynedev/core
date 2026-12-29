/** The v1 record shapes. They are frozen: a change to any of them needs a new format version. */

/** OWL-01 to OWL-06, in this order. */
export const CALLSIGNS = ['SENTINEL', 'CORTEX', 'ORIGIN', 'MIRROR', 'NEXUS', 'DELTA'] as const
export type Callsign = (typeof CALLSIGNS)[number]

export const SERVICES = ['AEGIS', 'RECON', 'TRACE', 'PROVING GROUND', 'ORBIT', 'FULL SPECTRUM'] as const
export type Service = (typeof SERVICES)[number]

export const OWL_IDS: Readonly<Record<Callsign, string>> = Object.freeze({
  SENTINEL: 'OWL-01',
  CORTEX: 'OWL-02',
  ORIGIN: 'OWL-03',
  MIRROR: 'OWL-04',
  NEXUS: 'OWL-05',
  DELTA: 'OWL-06',
})

export type Impact = 'info' | 'low' | 'medium' | 'high'
export type Confidence = 'low' | 'medium' | 'high'
export type Coverage = 'complete' | 'partial'
export type Profile = 'minimal' | 'full'

export interface ReleaseSnapshot {
  release: string
  source: string
  artifact?: string
  deployment?: string
  provenance?: string
  files: Record<string, unknown>
}

export interface Scenario {
  role: string
  action: string
  expected: boolean
  observed: boolean
}

export interface MissionInput {
  missionId: string
  service: Service
  base: ReleaseSnapshot
  head: ReleaseSnapshot
  scenarios?: Scenario[]
  /**
   * Only `false`, and only from the service that runs the mission, never from the person who supplies the files. The
   * report is then marked as a real result of the rule checks. Without it, the report is marked as simulated.
   */
  simulation?: false
}

export interface Evidence {
  id: string
  path: string
  release: string
  pointer?: string
  excerpt?: string
}

export interface Finding {
  id: string
  agent: Callsign
  title: string
  evidence: string[]
  detail?: string
  impact?: Impact
  confidence?: Confidence
  recommendation?: string
}

export interface Assessment {
  id: string
  agent: Callsign
  check: string
  status: 'assessed' | 'not_assessed'
  reason?: string
}

export interface AgentRun {
  callsign: Callsign
  version: string
  scope: string
  status: 'completed' | 'incomplete'
}

export interface ReleaseRef {
  release: string
  digest: string
}

export interface Report {
  version: 1
  missionId: string
  service: Service
  simulation: boolean
  coverage: Coverage
  evidence: Evidence[]
  findings: Finding[]
  agents?: AgentRun[]
  assessments?: Assessment[]
  releases?: { base: ReleaseRef; head: ReleaseRef }
  scenarios?: Scenario[]
}

export interface ReplayEvent {
  second: number
  agent: Callsign
  findings: string[]
  label?: string
  assessments?: string[]
}

export interface Replay {
  missionId: string
  events: ReplayEvent[]
}
