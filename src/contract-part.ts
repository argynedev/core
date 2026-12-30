/** The contract that FULL SPECTRUM checks beside two versions. The report has no field for it, so this is the only place that reads it. */
import type { Evidence, Report } from './types.ts'

export interface ContractPart { address: string; network: string; readAt: string }

const FOLDER = 'contract/'
/** The first sentence of this check, written by MIRROR in agents. */
const CHECK = 'mirror.published'
const SENTENCE = /^Contract (0x[0-9a-fA-F]{40}) on ([^\n]{1,80}?), read at (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z)\./

/** The contract of a FULL SPECTRUM report, or undefined. */
export function contractPart(report: Report): ContractPart | undefined {
  if (report.version !== 1 || report.service !== 'FULL SPECTRUM') return undefined
  const reason = report.assessments?.find(({ id, agent }) => id === CHECK && agent === 'MIRROR')?.reason
  const [, address, network, readAt] = SENTENCE.exec(reason ?? '') ?? []
  return address === undefined ? undefined : { address, network: network!, readAt: readAt! }
}

/** Whether this evidence is about the contract and not about a version. */
export function isOfContract(report: Report, evidence: Evidence): boolean {
  return evidence.path.startsWith(FOLDER) && contractPart(report) !== undefined
}

/** What stands for such evidence in place of the version. `file` is missing where the name says all. */
export function contractSource(report: Report, evidence: Evidence): { name: string; file?: string } | undefined {
  const part = evidence.path.startsWith(FOLDER) ? contractPart(report) : undefined
  if (!part) return undefined
  const file = evidence.path.slice(FOLDER.length)
  return { name: `Contract ${part.address.slice(0, 6)}\u2026${part.address.slice(-4)}, read at ${part.readAt}`, ...(file === 'chain/read.json' ? {} : { file }) }
}
