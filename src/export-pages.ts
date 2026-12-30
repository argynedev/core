/**
 * The pages of a report, for HTML and PDF: cover, check coverage, findings, scenarios, evidence and mission record. Built
 * only from the report, by fixed rules. Text is untrusted and unescaped: each renderer escapes every string it is given.
 */
import { canonicalBytes } from './canonical.ts'
import {
  BESIDE, checkNotice, coverageText, evidencePrinter, excerptOf, identifiersOf, limitsOf, noFindings, NOT_STATED, noticeOf, outcome, plural, RULE_CHECK_NOTICE, scenarioResults, scenariosOf, visible,
} from './export-model.ts'
import { contractPart, contractSource } from './contract-part.ts'
import { badgesOf, besideScenarios, howManyTried, isTrial, trialNetwork, wordsOf, type TriedBadge } from './trial-part.ts'
import { digestHex } from './sha256.ts'
import { CALLSIGNS, OWL_IDS, type Assessment, type Callsign, type Evidence, type Finding, type Report } from './types.ts'
import { assertReport } from './validate.ts'

/** Applied to every text of the report. `exact` marks a name that identifies something, where every character counts. */
export type Show = (text: string, exact: boolean) => string

export interface Chunk {
  id: string
  /** 'Read from' for what comes from a contract, alone or beside two versions. */
  side: 'Base' | 'Head' | 'Release' | 'Read from'
  /** Only where the side does not already say which release it is. */
  release?: string
  /** '' cites the whole value. */
  pointer?: string
  /** '' is an empty excerpt. */
  excerpt?: string
  /** The excerpt before it is the same text and both are cut off. */
  sameAsBase: boolean
  lines: number
}
export interface Item {
  path: string
  /** The place of the file among those of its finding. Different files can have the same `path` where it is shown. */
  key: number
  chunks: Chunk[]
  /** Only for a file on several pages, for example "Part 1 of 2". */
  part?: string
}

export interface FindingPart {
  /** From 1. */
  number: number
  label: string
  agent: Callsign
  impact: string
  confidence: string
  title: string
  id: string
  detail?: string
  recommendation?: string
  /** Little evidence stands under its finding. */
  inline: Item[]
  /** The rest has pages of its own. `page` is an index in `evidence`, where the file begins. */
  index: { path: string; key: number; page: number }[]
  /** Long evidence that an earlier finding already has. */
  earlier: { id: string; finding: FindingPart }[]
}

/** `title` is that of the finding, shortened, because every page repeats it. */
export interface EvidencePart { finding: FindingPart; title: string; part: number; parts: number; items: Item[]; isWhole: boolean; note: string }

export interface CheckGroup {
  agent: Callsign
  isOpen: boolean
  /** The word for it. */
  status: string
  /** `badge` only for a scenario of a trial. */
  checks: { check: string; id: string; reason?: string; badge?: TriedBadge }[]
}

export interface Pages {
  service: string
  missionId: string
  isSimulated: boolean
  /** A copy of one contract was tried. Then nothing about it is green, and `open` counts scenarios. */
  isTrial: boolean
  /** Words for how much was looked at. */
  words: ReturnType<typeof wordsOf>
  /** The same at the foot of every page. */
  foot: string
  isPartial: boolean
  notice: string
  /** Stands where a report has no finding. */
  noFindings: string
  /** Only names, each in lines and shortened where it needs more. The record has them in full. */
  names: string[][]
  numbers: { label: string; value: string; isAmber: boolean }[]
  findingsLabel: string
  /** The findings with the highest impact, shortened. Of the texts only the first whole sentences. */
  first: { finding: FindingPart; title: string; detail: string[]; recommendation: string[] }[]
  /** How many checks were not assessed. */
  open: number
  /** That, for the cover. */
  openText: string
  scopeLabel: string
  scope: string
  coverageText: string
  groups: CheckGroup[]
  findings: FindingPart[]
  scenarios: { role: string; action: string; expected: string; observed: string; result: string; isWrong: boolean }[]
  evidence: EvidencePart[]
  runs: { agent: Callsign; version: string; scope: string; status: string }[]
  recordText: string
  version: number
  /** Over the identifiers. */
  identifiersLabel: string
  identifiers: [label: string, value: string][]
  limits: string
}

/** What fits on an evidence page, in lines of an excerpt. The bar with the path and the head of a chunk take some too. */
const PAGE_LINES = 53
const BAR_LINES = 4.8
const CHUNK_LINES = 2.9
/** Letters in one line of an excerpt, with some room for words that do not break. */
export const EXCERPT_COLUMNS = 82
const INLINE = { chunks: 4, lines: 14 }
const COVER_FINDINGS = 3
/** Letters in a line of the names on the cover: the first one is large, the others are in Courier. */
const NAME_COLUMNS = { first: 28, other: 36 }

/** Shortened text never ends inside a mark such as [U+202E] or a surrogate pair. */
const whole = (text: string) => text.replace(/\[U\+[0-9A-FU+ ]*$/, '').replace(/[\uD800-\uDBFF]$/, '').trimEnd()

/** One line for the cover. */
function short(text: string, max: number, more: string): string {
  const line = text.slice(0, max * 4).replace(/\s+/g, ' ').trim()
  return line.length <= max && text.length <= max * 4 ? line : `${whole(line.slice(0, max - 1))}${more}`
}
/** The first whole sentences, of at most `max` letters together. None if the first one is longer. */
function sentences(text: string, max: number): string[] {
  const all = text.slice(0, max * 4).replace(/\s+/g, ' ').trim().match(/\S.*?[.!?](?= |$)|\S.*$/g) ?? []
  if (text.length > max * 4) all.pop() // it can be cut off
  let used = 0
  const end = all.findIndex((sentence) => (used += sentence.length + 1) > max + 1)
  return end < 0 ? all : all.slice(0, end)
}
/**
 * A name in at most `max` lines, broken where it has a space or a sign if the rest then fits. If it is too long, it is
 * shortened once, before its last line, because its end often holds the version and the commit.
 */
function nameLines(text: string, columns: number, max: number, more: string): string[] {
  if (text.length > columns * max) {
    const end = text.slice(-columns).replace(/^[\uDC00-\uDFFF]|^[0-9A-FU+ ]*\]/, '')
    const start = whole(text.slice(0, columns * (max - 1) - 1))
    return [...Array.from({ length: max - 1 }, (_, i) => start.slice(i * columns, (i + 1) * columns)).filter((line, i) => i === 0 || line !== ''), end]
      .map((line, i, lines) => (i === lines.length - 2 ? `${line}${more}` : line))
  }
  const lines: string[] = []
  let rest = text
  while (rest.length > columns) {
    const room = columns * (max - lines.length - 1)
    const at = [' ', '/', '@', '-', '_', '.'].map((sign) => rest.lastIndexOf(sign, columns - 1) + 1).find((end) => end > 0 && rest.length - end <= room)
      ?? (/[\uD800-\uDBFF]/.test(rest[columns - 1]!) ? columns - 1 : columns)
    lines.push(rest.slice(0, at))
    rest = rest.slice(at)
  }
  return [...lines, rest]
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/** The name that the platform gives to one contract. Any other name stays as it is. */
const CONTRACT = /^(0x[0-9a-fA-F]{40}) read at (\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):([0-5]\d):[0-5]\dZ$/

/** A whole address in two equal lines. */
const addressLines = (address: string): string[] => [address.slice(0, 21), address.slice(21)]
/** The one contract on the cover: its whole address, its network where the report states it, and when it was read. */
function contractNames(release: string, show: Show, more: string, network?: string): string[][] {
  const [, address, year, month, day, hour, minute] = CONTRACT.exec(release) ?? []
  if (address === undefined) return [['Contract', ...nameLines(show(release, true), NAME_COLUMNS.first, 2, more)]]
  return [
    ['Contract', ...addressLines(address)],
    ...(network === undefined ? [] : [nameLines(`on ${network}`, NAME_COLUMNS.other, 2, more)]),
    [`read on ${Number(day)} ${MONTHS[Number(month) - 1]} ${year}, ${hour}:${minute} UTC`],
  ].map((lines) => lines.map((line) => show(line, false)))
}

const RANK = { high: 3, medium: 2, low: 1, info: 0 } as const
const rank = (finding: Finding) => (finding.impact === undefined ? -1 : RANK[finding.impact])
const countLines = (text: string) => text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / EXCERPT_COLUMNS)), 0)
const pad = (n: number) => String(n).padStart(2, '0')
export const pageNumber = (n: number, of: number) => `${pad(n)} \u2014 ${pad(of)}`

/** The page number alone, as in the lists of evidence. */
export const pageOnly = pad

/** An item can still go on one of so many pages before the last one. */
const OPEN_PAGES = 6

/**
 * Splits the evidence of one finding into pages. An item stays whole and goes on the first page with room for it. One
 * that is longer than a page is split, and its path stands again on each of its pages, unless that is very long itself.
 * Its parts stay in order, so that base comes before head.
 */
function paginate(items: Item[]): Item[][] {
  const pages: { items: Item[]; used: number }[] = []
  /** Returns the page, on which or after which the next part can go. */
  const add = (item: Item, size: number, from: number): number => {
    let at = Math.max(from, pages.length - OPEN_PAGES)
    while (at < pages.length && pages[at]!.used + size > PAGE_LINES) at++
    const page = pages[at] ??= { items: [], used: 0 }
    page.items.push(item)
    page.used += size
    return at
  }
  const sizeOf = (chunk: Chunk) => CHUNK_LINES + chunk.lines + (chunk.sameAsBase ? 3.6 : 0)
  for (const { chunks, ...file } of items) {
    const bar = BAR_LINES + Math.floor(file.path.length / 70)
    const parts = [{ item: { ...file, chunks: [] } as Item, size: bar }]
    for (const chunk of chunks) {
      let part = parts.at(-1)!
      if (part.item.chunks.length > 0 && bar < 8 && part.size + sizeOf(chunk) > PAGE_LINES) parts.push(part = { item: { ...file, chunks: [] }, size: bar })
      part.item.chunks.push(chunk)
      part.size += sizeOf(chunk)
    }
    let at = 0
    parts.forEach(({ item, size }, i) => {
      if (parts.length > 1) item.part = `Part ${i + 1} of ${parts.length}`
      at = add(item, size, at)
    })
  }
  return pages.map((page) => page.items)
}

/** Throws ArgyneValidationError if the report is not a valid report of version 1 or 2. */
export function buildPages(report: Report, show: Show = visible): Pages {
  assertReport(report)
  const more = show('\u2026', false)
  /** Only of a pair. */
  const releases = report.version === 1 ? report.releases : undefined
  const assessments = report.assessments ?? []
  /** Empty for every other service. */
  const tried = badgesOf(report)
  const open = tried.length > 0 ? tried.filter(({ badge }) => badge === 'Not tried').length : assessments.filter((a) => a.status === 'not_assessed').length
  const records = new Map(report.evidence.map((e) => [e.id, e]))

  const sideOf = (release: string) =>
    report.version === 2 ? 'Read from' : !releases || releases.base.release === releases.head.release ? 'Release' : release === releases.base.release ? 'Base' : 'Head'
  /** Each record is prepared once, however many findings cite it. */
  const prepared = new Map<string, { path: string; chunk: Chunk }>()
  const prepare = (e: Evidence) => {
    let known = prepared.get(e.id)
    if (!known) {
      const source = contractSource(report, e)
      const side = source ? 'Read from' : sideOf(e.release)
      const written = excerptOf(report, e)
      const excerpt = written === undefined ? undefined : show(written, false)
      const path = !source ? show(e.path, true) : [show(source.name, false), ...(source.file === undefined ? [] : [show(source.file, true)])].join(', ')
      known = { path, chunk: {
        id: e.id, side, sameAsBase: false, lines: excerpt === undefined ? 0 : countLines(excerpt),
        ...(side === 'Release' && { release: show(e.release, true) }),
        ...(e.pointer !== undefined && { pointer: e.pointer === '' ? '' : show(e.pointer, true) }),
        ...(excerpt !== undefined && { excerpt }),
      } }
      prepared.set(e.id, known)
    }
    return known
  }
  /** Any difference is outside the excerpts: both show the same text of the same place and end where they were cut. */
  const isSameStart = (base: Evidence | undefined, head: Evidence) =>
    base !== undefined && base.path === head.path && base.pointer === head.pointer && base.excerpt === head.excerpt
    && sideOf(base.release) === 'Base' && sideOf(head.release) === 'Head' && head.excerpt !== undefined && head.excerpt.endsWith('\u2026')

  const evidence: EvidencePart[] = []
  const printedElsewhere = evidencePrinter<FindingPart>()
  // The highest impact first, and otherwise in the order of the report.
  const ordered = [...report.findings].sort((a, b) => rank(b) - rank(a))
  const findings = ordered.map((finding, i): FindingPart => {
    const part: FindingPart = {
      number: i + 1, label: `F${pad(i + 1)}`, agent: finding.agent, id: finding.id,
      impact: finding.impact === undefined ? 'impact not stated' : finding.impact === 'info' ? 'info' : `${finding.impact} impact`,
      confidence: finding.confidence === undefined ? 'confidence not stated' : `${finding.confidence} confidence`,
      title: show(finding.title, false),
      ...(finding.detail !== undefined && { detail: show(finding.detail, false) }),
      ...(finding.recommendation !== undefined && { recommendation: show(finding.recommendation, false) }),
      inline: [], index: [], earlier: [],
    }
    const items = new Map<string, Item>()
    let previous: Evidence | undefined
    for (const id of finding.evidence) {
      const record = records.get(id)!
      const earlier = printedElsewhere(record, part)
      if (earlier) {
        part.earlier.push({ id, finding: earlier })
        continue
      }
      const { path, chunk } = prepare(record)
      let item = items.get(record.path)
      if (!item) items.set(record.path, item = { path, key: items.size, chunks: [] })
      item.chunks.push(isSameStart(previous, record) ? { ...chunk, sameAsBase: true } : chunk)
      previous = record
    }
    const all = [...items.values()]
    const chunks = all.flatMap((item) => item.chunks)
    if (chunks.length <= INLINE.chunks && chunks.reduce((sum, chunk) => sum + chunk.lines, 0) <= INLINE.lines) part.inline = all
    else {
      const pages = paginate(all)
      const pageOf = new Map<number, number>()
      const title = short(part.title, 160, more)
      const isCut = (chunk: Chunk) => chunk.excerpt?.endsWith(more) === true
      // For each file, base and head of the same place. They can stand on different pages.
      const pairs = all.map(({ chunks }) => {
        const bases = new Map(chunks.filter((chunk) => chunk.side === 'Base').map((chunk) => [chunk.pointer, chunk]))
        const both = chunks.flatMap((chunk) => {
          const base = chunk.side === 'Head' ? bases.get(chunk.pointer) : undefined
          return base ? [base, chunk] : []
        })
        return { isCompared: both.length > 0, isCut: both.some(isCut) }
      })
      pages.forEach((onPage, n) => {
        for (const { key } of onPage) if (!pageOf.has(key)) pageOf.set(key, evidence.length)
        const here = onPage.flatMap((item) => item.chunks)
        const isWhole = here.every((chunk) => chunk.pointer === '')
        const isCompared = onPage.some(({ key }) => pairs[key]!.isCompared)
        const isCutPair = onPage.some(({ key }) => pairs[key]!.isCut)
        evidence.push({
          finding: part, title, part: n + 1, parts: pages.length, items: onPage, isWhole,
          note: [
            !isWhole ? 'Only the values named here are cited.' : `Each file is ${isCompared ? 'compared' : 'cited'} as a whole.`,
            isCutPair ? 'Excerpts may end before the first difference.' : here.some(isCut) ? 'Excerpts may be shortened.' : '',
          ].filter(Boolean).join(' '),
        })
      })
      part.index = all.map(({ path, key }) => ({ path, key, page: pageOf.get(key)! }))
    }
    return part
  })

  const words = wordsOf(report)
  const groupOfTrial = (agent: Callsign, status: string, all: { check: Assessment; badge?: TriedBadge }[]): CheckGroup[] => {
    const checks = all.filter(({ check }) => check.agent === agent)
    return checks.length === 0 ? [] : [{ agent, status, isOpen: false, checks: checks.map(({ check, badge }) => ({
      check: show(check.check, false), id: check.id, reason: show(check.reason ?? `Reason: ${NOT_STATED.toLowerCase()}.`, false), ...(badge && { badge }),
    })) }]
  }
  const groups = tried.length > 0 ? [
    ...(['NEXUS', 'SENTINEL'] as const).flatMap((agent) => groupOfTrial(agent, words.title, tried)),
    ...CALLSIGNS.flatMap((agent) => groupOfTrial(agent, BESIDE, besideScenarios(report).map((check) => ({ check })))),
  ] : (['assessed', 'not_assessed'] as const).flatMap((status) => CALLSIGNS.flatMap((agent): CheckGroup[] => {
    const checks = assessments.filter((a) => a.agent === agent && a.status === status)
    return checks.length === 0 ? [] : [{ agent, isOpen: status !== 'assessed', status: status === 'assessed' ? words.assessed : words.notAssessed, checks: checks.map((a) => ({
      check: show(a.check, false), id: a.id,
      ...(a.reason !== undefined ? { reason: show(a.reason, false) } : status === 'not_assessed' && { reason: `Reason: ${NOT_STATED.toLowerCase()}.` }),
    })) }]
  }))

  const highest = ordered[0]?.impact
  const isRanked = report.findings.every((finding) => finding.impact !== undefined)

  // By the convention of the squadron, /source of a snapshot is the source that a release names.
  const source = report.evidence.find((e) => e.path === 'snapshot' && e.pointer === '/source' && sideOf(e.release) === 'Head')?.excerpt
  const base = releases && show(releases.base.release, true)
  const named = [source, releases?.head.release].filter((name) => name !== undefined && name !== '').map((name) => show(name!, true))
  const results = scenarioResults(report)
  const isPartial = report.coverage === 'partial'
  const beside = contractPart(report), network = trialNetwork(report)
  return {
    service: report.service, missionId: report.missionId, isSimulated: report.simulation, version: report.version,
    isTrial: isTrial(report), words, foot: words.foot[report.coverage], isPartial,
    notice: noticeOf(report),
    names: report.version === 2 ? contractNames(report.releases.head.release, show, more, network) : base === undefined ? [] : [
      ...named.map((name, i) => nameLines(name, i === 0 ? NAME_COLUMNS.first : NAME_COLUMNS.other, named.length === 1 ? 3 : 2, more)),
      base.length + 14 <= NAME_COLUMNS.other ? [`compared with ${base}`] : ['compared with', ...nameLines(base, NAME_COLUMNS.other, 2, more)],
    ],
    numbers: tried.length > 0 ? [
      { label: words.coverage, value: String(tried.length), isAmber: false },
      ...(['Found', 'Nothing found', 'Not tried'] as const).map((badge) => {
        const count = tried.filter((one) => one.badge === badge).length
        return { label: badge, value: String(count), isAmber: count > 0 && badge !== 'Nothing found' }
      }),
    ] : [
      { label: words.coverage, value: isPartial ? words.partial : words.complete, isAmber: isPartial },
      { label: words.assessed, value: report.assessments ? `${assessments.length - open} / ${assessments.length}` : 'Not stated', isAmber: false },
      { label: 'Findings', value: String(findings.length), isAmber: false },
      { label: words.notAssessed, value: report.assessments ? String(open) : 'Not stated', isAmber: open > 0 || !report.assessments },
    ],
    noFindings: noFindings(report),
    findingsLabel: !isRanked || highest === undefined ? '' : highest === 'info' ? 'Informational' : `Highest impact ${highest}`,
    first: findings.slice(0, COVER_FINDINGS).map((finding) => ({
      finding, title: short(finding.title, 160, more), detail: sentences(finding.detail ?? '', 260), recommendation: sentences(finding.recommendation ?? '', 180),
    })),
    open, openText: tried.length > 0 ? `${howManyTried(report)} The reasons stand under ${words.title}.` : `${open === 1 ? '1 check was' : `${open} checks were`} not assessed. Check coverage gives ${open === 1 ? 'the reason' : 'the reason for each'}.`,
    scopeLabel: report.simulation || checkNotice(report) !== RULE_CHECK_NOTICE ? 'Scope' : 'Scope / Fixed rules',
    scope: `${report.simulation ? `This report covers only the checks it lists, on ${isTrial(report) ? 'a copy of one contract' : report.version === 2 ? 'what is published for one contract' : 'the inputs that were supplied'}.` : noticeOf(report)}${beside ? show(` Contract ${beside.address} on ${beside.network}.`, false) : ''}`,
    coverageText: coverageText(report), groups, findings, evidence,
    scenarios: scenariosOf(report).map((s, i) => ({
      role: show(s.role, false), action: show(s.action, false), expected: outcome(s.expected), observed: outcome(s.observed),
      result: results[i]!, isWrong: results[i] === 'MISMATCH',
    })),
    runs: (report.agents ?? []).map((run) => ({ agent: run.callsign, version: show(run.version, false), scope: show(run.scope, false), status: run.status })),
    recordText: `${report.agents?.length ? `${plural(report.agents.length, 'OWL run')} in this mission.` : 'This report does not list its OWL runs.'}${report.simulation ? '' : ` ${checkNotice(report)}`}`,
    identifiersLabel: report.version === 2 ? 'Contract identifiers' : 'Release identifiers', limits: limitsOf(report),
    identifiers: [
      ...identifiersOf(report).map(([label, value, exact]): [string, string] => [label, exact ? show(value, true) : value]),
      ['Canonical JSON report SHA-256', digestHex(canonicalBytes(report))],
    ],
  }
}

/** On the cover, for an action whose first sentence is too long to stand there. */
export const LONG_ACTION = 'The recommended action stands under Findings.'

export const owlName = (agent: Callsign) => `${agent} \u00b7 ${OWL_IDS[agent]}`
