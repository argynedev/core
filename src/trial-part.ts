/** PROVING GROUND on one contract: what was tried on a fresh copy of it. What the exports and the pages say alike about such a report stands here. */
import { SCENARIO_IDS, type ScenarioId } from './tried.ts'
import type { Assessment, Evidence, Report } from './types.ts'

/** Whether this report is about a copy that was tried. The older form of the service compares two releases and has version 1. */
export const isTrial = (report: Report): boolean => report.version === 2 && report.service === 'PROVING GROUND'

/** What was done, in one line. */
export const TRIAL_NOTICE = 'Fixed scenarios tried on a fresh copy of one contract.'
/** Stands wherever the scenarios are shown. Both facts belong to every result. */
export const TRIAL_LINE = 'The copy starts as on the first day and has no real exchange. A contract can also notice that it is a copy and behave differently.'

/** Each scenario is one check of the report: `sentinel.tried-` or `nexus.tried-` and its id. */
export const TRIED_CHECK = /^(?:sentinel|nexus)\.tried-([a-z-]+)$/
/** The last sentence of the reason of this check. The report has no field for the number, so it is written and read only here. */
const COUNTED = 'nexus.tried-copy'
const LAST = /(?:^|\. )(\d{1,3}(?:,\d{3})*) (?:tries were|try was) made on the copy\.$/
const counted = (n: number) => n.toLocaleString('en-US')
export const triesSentence = (tries: number): string => `${counted(tries)} ${tries === 1 ? 'try was' : 'tries were'} made on the copy.`

/** How often something was tried, or undefined if the report does not say it. */
export function triesOf(report: Report): number | undefined {
  if (!isTrial(report)) return undefined
  const reason = report.assessments?.find(({ id, agent }) => id === COUNTED && agent === 'NEXUS')?.reason
  const [, tries] = LAST.exec(reason ?? '') ?? []
  return tries === undefined ? undefined : Number(tries.replaceAll(',', ''))
}

export type TriedBadge = 'Found' | 'Nothing found' | 'Not tried'
export interface BadgedScenario {
  id: ScenarioId
  /** Its place in chain/tried.json, which evidence points to. */
  index: number
  badge: TriedBadge
  check: Assessment
  /** What findings cite of it. Empty unless something was found. */
  evidence: Evidence[]
}
const PATH = 'chain/tried.json'
/**
 * The twelve scenarios with their badges, always in the fixed order, from the report alone: what a finding points to is
 * Found, and only what was tried can be Nothing found. The reading of the published source is no scenario and not among them.
 */
export function badgesOf(report: Report): BadgedScenario[] {
  if (!isTrial(report)) return []
  const records = new Map(report.evidence.map((one) => [one.id, one]))
  const cited = [...new Set(report.findings.flatMap(({ evidence }) => evidence))].flatMap((id) => records.get(id) ?? []).filter(({ path }) => path === PATH)
  return SCENARIO_IDS.flatMap((id, index): BadgedScenario[] => {
    const check = report.assessments?.find((one) => TRIED_CHECK.exec(one.id)?.[1] === id)
    if (!check) return []
    const own = cited.filter(({ pointer }) => pointer === `/scenarios/${index}` || pointer?.startsWith(`/scenarios/${index}/`))
    const badge = check.status === 'not_assessed' ? 'Not tried' : own.length ? 'Found' : 'Nothing found'
    return [{ id, index, badge, check, evidence: badge === 'Found' ? own : [] }]
  })
}
/** What a trial checked beside its scenarios: that the published source could be read. */
export const besideScenarios = (report: Report): Assessment[] => (isTrial(report) ? (report.assessments ?? []).filter(({ id }) => !TRIED_CHECK.test(id)) : [])

/** `3 of 12 scenarios were not tried.`, or that all were. */
export function howManyTried(report: Report): string {
  const all = badgesOf(report), open = all.filter(({ badge }) => badge === 'Not tried').length
  return open ? `${open} of ${all.length} scenarios ${open === 1 ? 'was' : 'were'} not tried.` : `All ${all.length} scenarios were tried on the copy.`
}

/** The network of the contract. A report of version 2 has no field for it, but this check says at its end what was read, and it is read only here. */
const SOURCE = 'sentinel.source'
const NETWORK = /(?:^|\. )This was read for 0x[0-9a-fA-F]{40} on ([^\n]{1,80}?)\.$/
export function trialNetwork(report: Report): string | undefined {
  return isTrial(report) ? NETWORK.exec(report.assessments?.find(({ id, agent }) => id === SOURCE && agent === 'SENTINEL')?.reason ?? '')?.[1] : undefined
}

/** The steps of a call that was tried, one in a line and without the arrows of the evidence: `owner(): setGuard(true), done`. */
export const stepLines = (excerpt: string): string => excerpt.split('; ').map((step) => step.replace(' -> ', ', ')).join('\n')
export const isOfTrial = (report: Report, { path }: Evidence): boolean => path === PATH && isTrial(report)

/** Words for how much was looked at. A trial has its own: "complete" beside a contract could be read as a good result. */
export const wordsOf = (report: Report) => (isTrial(report) ? TRIAL_WORDS : CHECK_WORDS)
const CHECK_WORDS = {
  coverage: 'Coverage', complete: 'Complete', partial: 'Partial', assessed: 'Assessed', notAssessed: 'Not assessed', title: 'Check coverage',
  foot: { complete: 'complete coverage', partial: 'partial coverage' }, missing: 'Complete the missing checks', done: 'Assessed checks',
}
/** At the foot stands what was done and never how much of it: "all" at the end of a page reads like a verdict. */
const TRIAL_WORDS: typeof CHECK_WORDS = {
  coverage: 'Scenarios', complete: 'All tried', partial: 'Not all', assessed: 'Tried', notAssessed: 'Not tried', title: 'What was tried',
  foot: { complete: 'tried on a copy', partial: 'tried on a copy' }, missing: 'What was not tried', done: 'What was tried',
}

/** What somebody with a say can do against a buyer. If one of these was not tried, that is said before anything else. */
const AGAINST_A_BUYER: ReadonlySet<ScenarioId> = new Set(['stop', 'fee', 'take', 'create'])
/** In place of "No findings". It is about the tries and never about the contract, and what was not tried is said with it. */
export function nothingFound(report: Report): string {
  const tries = triesOf(report), all = badgesOf(report), open = all.filter(({ badge }) => badge === 'Not tried')
  if (open.some(({ id }) => AGAINST_A_BUYER.has(id))) return `${open.length} of ${all.length} scenarios could not be tried on the copy, so this result is not complete. Nothing was found in ${!tries ? 'what was tried' : tries === 1 ? 'the one try that was made' : `the ${counted(tries)} tries that were made`}.`
  return `Nothing was found ${tries ? `in ${counted(tries)} ${tries === 1 ? 'try' : 'tries'} ` : ''}on the copy.${open.length ? ` ${howManyTried(report)}` : ''}`
}
