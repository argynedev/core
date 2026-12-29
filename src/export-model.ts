/**
 * What every export format shares: how hidden characters are shown, the fixed sentences and the rule for repeated
 * evidence. Then the neutral document that Markdown renders. HTML and PDF have pages of their own, see export-pages.ts.
 * Text in the blocks is untrusted and unescaped: the renderer escapes every string it is given, labels included.
 */
import { canonicalBytes } from './canonical.ts'
import { NAME } from './name.ts'
import { digestHex } from './sha256.ts'
import { OWL_IDS, type Callsign, type Evidence, type Report, type Scenario } from './types.ts'
import { assertReport } from './validate.ts'

export type Block =
  | { kind: 'title'; text: string }
  | { kind: 'notice'; text: string }
  | { kind: 'heading'; level: 2 | 3; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'facts'; rows: Row[] }

/** `exact` marks a name that identifies something, such as a path, where every character counts. */
export type Row = [label: string, value: string, exact?: true]

export const SIMULATED_NOTICE =
  `SIMULATED RESULT. ${NAME} produced this report locally from supplied inputs. It is not a production result.`

/** For a report that is not marked as simulated: the notice, the PDF's footer and the command line. */
export const RULE_CHECK_NOTICE =
  'Fixed rule checks of the files that were supplied.'

/** For a report about one contract, where nobody supplied files. */
export const CONTRACT_NOTICE = 'Fixed rule checks of what is published for one contract address.'
const SIMULATED_CONTRACT_NOTICE = `SIMULATED RESULT. ${NAME} produced this report locally. It is not a production result.`

/** What was checked, for a report that is not marked as simulated. */
export const checkNotice = (report: Report): string => (report.version === 2 ? CONTRACT_NOTICE : RULE_CHECK_NOTICE)
export const noticeOf = (report: Report): string =>
  !report.simulation ? checkNotice(report) : report.version === 2 ? SIMULATED_CONTRACT_NOTICE : SIMULATED_NOTICE

/** The title of the file, for a browser tab or a PDF reader. */
export const fileTitle = (report: Report): string => `${report.simulation ? 'Simulated ' : ''}${NAME} report ${report.missionId}`

/**
 * Characters that are invisible, look blank, or can reorder the text around them: controls, soft
 * hyphen, direction marks and overrides, zero-width space, line separators, blank fillers, byte order
 * mark, tag characters and variation selectors. U+200C, U+200D and U+FE0F are left alone, because
 * real scripts and emoji need them.
 */
const HIDDEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B\u200E\u200F\u2028-\u202E\u2060-\u2069\u2800\u3164\uFEFF\uFFA0\uFFF9-\uFFFB\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu

export function codePoint(char: string): string {
  return `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`
}

/** Makes hidden characters visible as [U+XXXX], so a report cannot disguise its own text. */
export function visible(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(HIDDEN, (char) => `[${codePoint(char)}]`)
}

/** Sentences that every format uses. */
export const NO_FINDINGS = 'No findings were recorded. That only covers the checks listed in this report.'
export const LIMITS_TITLE = 'What this report does not show'
export const LIMITS =
  'This report describes only the checks it lists, on the inputs that were supplied.'
const CONTRACT_LIMITS =
  'This report describes only the checks it lists, on what is published for one contract. Nothing was compared with an earlier version.'
export const limitsOf = (report: Report): string => (report.version === 2 ? CONTRACT_LIMITS : LIMITS)
export const DIGEST_LIMITS =
  'The digest belongs to the canonical JSON report, not to this file. A matching digest shows that a JSON copy is unaltered. It does not show who issued the report.'

const COMPLETE = 'Complete for the checks listed'

/** What the report says about checks that were not assessed. */
export function notAssessedText(report: Report, runs = ' See the agent runs below.'): string {
  const skipped = (report.assessments ?? []).filter((a) => a.status === 'not_assessed').length
  if (skipped > 0) return `${plural(skipped, 'check')} could not be assessed.`
  if (!report.assessments) {
    return report.coverage === 'partial'
      ? 'Coverage is partial, but this report does not list which checks were not assessed.'
      : 'This report does not list its individual checks.'
  }
  if (report.coverage === 'partial') return 'No single check is marked as not assessed, but coverage is partial.' + runs
  return 'Every check listed in this report was assessed. Anything not listed was not examined.'
}

/** For the page that lists every check. */
export const coverageText = (report: Report): string =>
  `${report.coverage === 'complete' ? `${COMPLETE}. ` : ''}${notAssessedText(report, report.agents?.length ? ' See the OWL runs in the mission record.' : '')}`

/** A report about one contract has none. */
export const scenariosOf = (report: Report): Scenario[] => (report.version === 1 ? report.scenarios ?? [] : [])

/** Some services list supplied scenarios without comparing them. The report itself records that. */
export function scenarioResults(report: Report): string[] {
  const compared = !report.assessments?.some((a) => a.id === 'mission.scenarios' && a.status === 'not_assessed')
  return scenariosOf(report).map((s) => !compared ? 'Supplied, not compared' : s.expected === s.observed ? 'As expected' : 'MISMATCH')
}
export const outcome = (allowed: boolean) => (allowed ? 'allowed' : 'refused')

const owl = (callsign: Callsign) => `${callsign} (${OWL_IDS[callsign]})`
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
export const NOT_STATED = 'Not stated in the report'

/**
 * Evidence is printed under every finding that cites it. After this many repeated characters, longer
 * evidence is only printed the first time, so that an export cannot grow far beyond its report.
 */
const MAX_REPEATED = 1_000_000

/** Says for each use of an evidence record whether it is printed there. If not, it gives the first finding that has it. */
export function evidencePrinter<T>(): (item: Evidence, finding: T) => T | undefined {
  const printedUnder = new Map<string, T>()
  let repeated = 0
  return (item, finding) => {
    const first = printedUnder.get(item.id)
    if (first === undefined) {
      printedUnder.set(item.id, finding)
      return undefined
    }
    const size = item.path.length + item.release.length + (item.pointer?.length ?? 0) + (item.excerpt?.length ?? 0)
    if (size > 200 && repeated + size > MAX_REPEATED) return first
    repeated += size
    return undefined
  }
}

/** The releases with their digests, or the one contract. */
export function identifiersOf(report: Report): Row[] {
  if (report.version === 2) return [['Contract', report.releases.head.release, true], ['Contract SHA-256', report.releases.head.digest]]
  if (!report.releases) return []
  const { base, head } = report.releases
  return [['Base release', base.release, true], ['Base SHA-256', base.digest], ['Head release', head.release, true], ['Head SHA-256', head.digest]]
}

function blocks(report: Report): Block[] {
  const out: Block[] = []
  const heading = (level: 2 | 3, text: string) => out.push({ kind: 'heading', level, text })
  const say = (text: string) => out.push({ kind: 'text', text })
  const facts = (...rows: (Row | undefined)[]) =>
    out.push({ kind: 'facts', rows: rows.filter((row) => row !== undefined) })

  const assessments = report.assessments ?? []
  const skipped = assessments.filter((a) => a.status === 'not_assessed')
  const assessed = assessments.filter((a) => a.status === 'assessed')
  const evidence = new Map(report.evidence.map((e) => [e.id, e]))
  const printedElsewhere = evidencePrinter<string>()

  out.push({ kind: 'title', text: `${NAME} ${report.service} report` })
  out.push({ kind: 'notice', text: noticeOf(report) })
  facts(
    ['Mission', report.missionId],
    ['Service', report.service],
    ['Coverage', report.coverage === 'complete' ? COMPLETE : 'Partial'],
    ['Findings', String(report.findings.length)],
    ['Not assessed', report.assessments ? String(skipped.length) : NOT_STATED],
    ...identifiersOf(report),
    ['Format', `Report version ${report.version}`],
  )

  heading(2, 'Not assessed')
  say(notAssessedText(report))
  for (const item of skipped) {
    heading(3, item.check)
    facts(['Reason', item.reason ?? NOT_STATED], ['Agent', owl(item.agent)], ['Assessment', item.id])
  }

  heading(2, 'Findings')
  if (report.findings.length === 0) {
    say(NO_FINDINGS)
  }
  for (const finding of report.findings) {
    heading(3, finding.title)
    facts(
      ['Finding', finding.id],
      ['Agent', owl(finding.agent)],
      ['Impact', finding.impact ?? NOT_STATED],
      ['Confidence', finding.confidence ?? NOT_STATED],
      finding.detail === undefined ? undefined : ['Detail', finding.detail],
      finding.recommendation === undefined ? undefined : ['Recommended action', finding.recommendation],
    )
    for (const id of finding.evidence) {
      const item = evidence.get(id)!
      const first = printedElsewhere(item, finding.id)
      if (first !== undefined) {
        facts(['Evidence', item.id], ['Details', `Printed in full under finding ${first}`])
        continue
      }
      facts(
        ['Evidence', item.id],
        ['Path', item.path, true],
        [report.version === 2 ? 'Read from' : 'Release', item.release, true],
        item.pointer === undefined ? undefined : ['Pointer', item.pointer === '' ? 'Whole value' : item.pointer, true],
        item.excerpt === undefined ? undefined : ['Excerpt', item.excerpt === '' ? 'Empty' : item.excerpt],
      )
    }
  }

  if (assessed.length > 0) {
    heading(2, 'Assessed checks')
    for (const item of assessed) {
      facts(
        ['Check', item.check],
        ['Agent', owl(item.agent)],
        ['Assessment', item.id],
        item.reason === undefined ? undefined : ['Basis', item.reason],
      )
    }
  }
  if (report.agents && report.agents.length > 0) {
    heading(2, 'Agent runs')
    for (const run of report.agents) {
      facts(['Agent', owl(run.callsign)], ['Version', run.version], ['Scope', run.scope], ['Status', run.status])
    }
  }
  const scenarios = scenariosOf(report)
  if (scenarios.length > 0) {
    heading(2, 'Scenarios')
    const results = scenarioResults(report)
    scenarios.forEach((s, i) => {
      facts(
        ['Role', s.role],
        ['Action', s.action],
        ['Expected', outcome(s.expected)],
        ['Observed', outcome(s.observed)],
        ['Result', results[i]!],
      )
    })
  }

  heading(2, LIMITS_TITLE)
  say(limitsOf(report))
  facts(['Report SHA-256', digestHex(canonicalBytes(report))])
  say(DIGEST_LIMITS)
  return out
}

/**
 * Builds the document, with `show` applied to every text that can come from the report. Throws
 * ArgyneValidationError if the report is not a valid report of version 1 or 2.
 */
export function buildDocument(report: Report, show: (text: string, exact: boolean) => string = visible): Block[] {
  assertReport(report)
  return blocks(report).map((block) => block.kind === 'facts'
    ? { kind: 'facts', rows: block.rows.map(([label, value, exact]): Row => exact ? [label, show(value, true), true] : [label, show(value, false)]) }
    : { ...block, text: show(block.text, false) })
}
