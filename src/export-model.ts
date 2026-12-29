/**
 * One neutral document, built only from the report, that every export format renders. Text in the
 * blocks is untrusted and unescaped: each renderer escapes every string it is given, labels included.
 */
import { canonicalBytes } from './canonical.ts'
import { NAME } from './name.ts'
import { digestHex } from './sha256.ts'
import { OWL_IDS, type Callsign, type Report } from './types.ts'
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

const owl = (callsign: Callsign) => `${callsign} (${OWL_IDS[callsign]})`
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const NOT_STATED = 'Not stated in the report'

/**
 * Evidence is printed under every finding that cites it. After this many repeated characters, longer
 * evidence is only printed the first time, so that an export cannot grow far beyond its report.
 */
const MAX_REPEATED = 1_000_000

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
  const printedUnder = new Map<string, string>()
  let repeated = 0

  out.push({ kind: 'title', text: `${NAME} ${report.service} report` })
  out.push({ kind: 'notice', text: report.simulation ? SIMULATED_NOTICE : RULE_CHECK_NOTICE })
  facts(
    ['Mission', report.missionId],
    ['Service', report.service],
    ['Coverage', report.coverage === 'complete' ? 'Complete for the checks listed' : 'Partial'],
    ['Findings', String(report.findings.length)],
    ['Not assessed', report.assessments ? String(skipped.length) : NOT_STATED],
    report.releases && ['Base release', report.releases.base.release, true],
    report.releases && ['Base SHA-256', report.releases.base.digest],
    report.releases && ['Head release', report.releases.head.release, true],
    report.releases && ['Head SHA-256', report.releases.head.digest],
    ['Format', `Report version ${report.version}`],
  )

  heading(2, 'Not assessed')
  if (skipped.length > 0) {
    say(`${plural(skipped.length, 'check')} could not be assessed. A check that was not assessed is neither a pass nor a finding.`)
    for (const item of skipped) {
      heading(3, item.check)
      facts(['Reason', item.reason ?? NOT_STATED], ['Agent', owl(item.agent)], ['Assessment', item.id])
    }
  } else if (!report.assessments) {
    say(report.coverage === 'partial'
      ? 'Coverage is partial, but this report does not list which checks were not assessed.'
      : 'This report does not list its individual checks.')
  } else if (report.coverage === 'partial') {
    say('No single check is marked as not assessed, but coverage is partial. See the agent runs below.')
  } else {
    say('Every check listed in this report was assessed. Anything not listed was not examined.')
  }

  heading(2, 'Findings')
  if (report.findings.length === 0) {
    say('No findings were recorded. That only covers the checks listed in this report.')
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
      const first = printedUnder.get(id)
      if (first === undefined) printedUnder.set(id, finding.id)
      else {
        const size = item.path.length + item.release.length + (item.pointer?.length ?? 0) + (item.excerpt?.length ?? 0)
        if (size > 200 && repeated + size > MAX_REPEATED) {
          facts(['Evidence', item.id], ['Details', `Printed in full under finding ${first}`])
          continue
        }
        repeated += size
      }
      facts(
        ['Evidence', item.id],
        ['Path', item.path, true],
        ['Release', item.release, true],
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
  if (report.scenarios && report.scenarios.length > 0) {
    heading(2, 'Scenarios')
    // Some services list supplied scenarios without comparing them. The report itself records that.
    const compared = !skipped.some((a) => a.id === 'mission.scenarios')
    const outcome = (allowed: boolean) => (allowed ? 'allowed' : 'refused')
    for (const s of report.scenarios) {
      facts(
        ['Role', s.role],
        ['Action', s.action],
        ['Expected', outcome(s.expected)],
        ['Observed', outcome(s.observed)],
        ['Result', !compared ? 'Supplied, not compared' : s.expected === s.observed ? 'As expected' : 'MISMATCH'],
      )
    }
  }

  heading(2, 'What this report does not show')
  say('This report describes only the checks it lists, on the inputs that were supplied. An absence of findings is not evidence that problems are absent.')
  facts(['Report SHA-256', digestHex(canonicalBytes(report))])
  say('The digest belongs to the canonical JSON report, not to this file. A matching digest shows that a JSON copy is unaltered. It does not show who issued the report.')
  return out
}

/**
 * Builds the document, with `show` applied to every text that can come from the report. Throws
 * ArgyneValidationError if the report is not a valid v1 report.
 */
export function buildDocument(report: Report, show: (text: string, exact: boolean) => string = visible): Block[] {
  assertReport(report)
  return blocks(report).map((block) => block.kind === 'facts'
    ? { kind: 'facts', rows: block.rows.map(([label, value, exact]): Row => exact ? [label, show(value, true), true] : [label, show(value, false)]) }
    : { ...block, text: show(block.text, false) })
}
