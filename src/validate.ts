/**
 * Validators return a list of issues, empty when the value is valid. They never throw. The list and
 * every text in it are limited in size, whatever the input is: see MAX_ISSUES.
 * Note that an empty array is truthy: test `issues.length === 0`.
 */
import { IssueList, MAX_MISSION_DEPTH, childPath, firstPart, issueTotal, plainDataIssues, type ValidationIssue } from './canonical.ts'
import { CALLSIGNS, CONTRACT_SERVICES, SERVICES, type ContractMission, type MissionInput, type Profile, type Replay, type Report } from './types.ts'

export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
export const DIGEST_PATTERN = /^[0-9a-f]{64}$/
/** For missions, in UTF-16 code units, as in a string's length. Evidence repeats the name, so a long one grows a report quickly. */
export const MAX_RELEASE_NAME = 1000

type Json = Record<string, unknown>
type Check = (value: unknown, path: string) => boolean

/** Thrown by the assert helpers and the exporters. */
export class ArgyneValidationError extends TypeError {
  override name = 'ArgyneValidationError'
  readonly issues: ValidationIssue[]
  constructor(what: string, issues: ValidationIssue[]) {
    const first = issues[0]
    const total = issueTotal(issues)
    const more = total > 1 ? ` (and ${(total - 1).toLocaleString('en-US')} more)` : ''
    super(`Invalid ${what}: ${first ? `${first.path} ${first.message}` : 'unknown reason'}${more}`)
    this.issues = issues
  }
}

function show(value: unknown): string {
  if (Array.isArray(value)) return 'an array'
  if (value !== null && typeof value === 'object') return 'an object'
  // Cut before quoting, so that the cost does not depend on the length of the value.
  const text = JSON.stringify(typeof value === 'string' ? firstPart(value, 100) : value)
  return text.length > 80 ? `${firstPart(text, 77)}...` : text
}

/** Shape checks over data already known to be plain JSON. */
function checker(version: 1 | 2 = 1) {
  const issues = new IssueList()
  const add = (path: string, code: string, message: string): false => {
    issues.add(path, code, message)
    return false
  }
  const text: Check = (v, p) =>
    typeof v !== 'string' ? add(p, 'type', `must be a string, got ${show(v)}`)
      : /\S/.test(v) || add(p, 'value', 'must not be blank')
  const anyText: Check = (v, p) => typeof v === 'string' || add(p, 'type', `must be a string, got ${show(v)}`)
  const flag: Check = (v, p) => typeof v === 'boolean' || add(p, 'type', `must be true or false, got ${show(v)}`)
  const pattern = (re: RegExp, what: string): Check => (v, p) =>
    typeof v !== 'string' ? add(p, 'type', `must be a string, got ${show(v)}`)
      : re.test(v) || add(p, 'format', `must be ${what}, got ${show(v)}`)
  const id = pattern(ID_PATTERN, 'an id matching ^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$')
  const digest = pattern(DIGEST_PATTERN, '64 lowercase hex characters')
  const oneOf = (allowed: readonly unknown[], what: string): Check => (v, p) =>
    allowed.includes(v) || add(p, 'value', `must be ${what} (${allowed.map(show).join(', ')}), got ${show(v)}`)
  const object = (fields: Record<string, Check>, optional: readonly string[] = []): Check => (v, p) => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return add(p, 'type', `must be an object, got ${show(v)}`)
    const before = issues.total
    for (const [key, check] of Object.entries(fields)) {
      if (Object.hasOwn(v, key)) check((v as Json)[key], childPath(p, key))
      else if (!optional.includes(key)) add(childPath(p, key), 'required', 'is required')
    }
    for (const key of Object.keys(v)) {
      if (!Object.hasOwn(fields, key)) add(childPath(p, key), 'unknown_key', `is not part of the v${version} format`)
    }
    return issues.total === before
  }
  const list = (item: Check, min = 0): Check => (v, p) => {
    if (!Array.isArray(v)) return add(p, 'type', `must be an array, got ${show(v)}`)
    const before = issues.total
    if (v.length < min) add(p, 'value', `must have at least ${min} item${min === 1 ? '' : 's'}`)
    v.forEach((entry, i) => item(entry, childPath(p, i)))
    return issues.total === before
  }
  return { add, finish: () => issues.finish(), text, anyText, flag, id, digest, oneOf, object, list }
}

type Checker = ReturnType<typeof checker>

const isObject = (value: unknown): value is Json => value !== null && typeof value === 'object' && !Array.isArray(value)

const agentCheck = (c: Checker) => c.oneOf(CALLSIGNS, 'a known agent')
const scenarioCheck = (c: Checker) => c.object({ role: c.text, action: c.text, expected: c.flag, observed: c.flag })

/** The objects in `parent[key]`, with their paths, skipping entries already reported as malformed. */
function records(parent: Json, key: string, path = '$'): { value: Json; path: string }[] {
  const value = parent[key]
  if (!Array.isArray(value)) return []
  return value.flatMap((entry: unknown, i) =>
    entry !== null && typeof entry === 'object' && !Array.isArray(entry)
      ? [{ value: entry as Json, path: childPath(childPath(path, key), i) }] : [])
}

function strings(parent: Json, key: string, path: string): { value: string; path: string }[] {
  const value = parent[key]
  if (!Array.isArray(value)) return []
  return value.flatMap((entry: unknown, i) =>
    typeof entry === 'string' ? [{ value: entry, path: childPath(childPath(path, key), i) }] : [])
}

/** Reports repeats and returns the first record for each key. */
function index(c: Checker, entries: { value: Json; path: string }[], key: string): Map<string, Json> {
  const seen = new Map<string, Json>()
  const firstPath = new Map<string, string>()
  for (const { value, path } of entries) {
    const name = value[key]
    if (typeof name !== 'string') continue
    if (seen.has(name)) c.add(childPath(path, key), 'duplicate', `repeats ${show(name)}, already used at ${firstPath.get(name)}`)
    else {
      seen.set(name, value)
      firstPath.set(name, childPath(path, key))
    }
  }
  return seen
}

function noRepeats(c: Checker, refs: { value: string; path: string }[]): void {
  const seen = new Set<string>()
  for (const ref of refs) {
    if (seen.has(ref.value)) c.add(ref.path, 'duplicate', `lists ${show(ref.value)} twice`)
    seen.add(ref.value)
  }
}

export function validateReport(input: unknown, options: { profile?: Profile } = {}): ValidationIssue[] {
  const profile = options?.profile ?? 'minimal'
  if (profile !== 'minimal' && profile !== 'full') {
    return [{ path: '$', code: 'profile', message: `cannot be checked against unknown profile ${show(profile)}` }]
  }
  const issues = plainDataIssues(input)
  if (issues.length > 0) return issues

  // Version 2 is about one release. It has one profile, in which everything but the scenarios is required.
  const single = isObject(input) && input['version'] === 2
  const c = checker(single ? 2 : 1)
  const full = single || profile === 'full'
  const agent = agentCheck(c)
  const optional = (...keys: string[]) => (full ? [] : keys)
  const release = c.object({ release: c.text, digest: c.digest })
  c.object({
    version: c.oneOf([1, 2], 'a supported version'),
    missionId: c.id,
    service: c.oneOf(SERVICES, 'a known service'),
    simulation: c.flag,
    coverage: c.oneOf(['complete', 'partial'], 'a coverage value'),
    evidence: c.list(c.object(
      { id: c.id, path: c.text, release: c.text, pointer: c.anyText, excerpt: c.anyText },
      optional('pointer', 'excerpt'),
    )),
    findings: c.list(c.object(
      {
        id: c.id,
        agent,
        title: c.text,
        evidence: c.list(c.id, 1),
        detail: c.text,
        impact: c.oneOf(['info', 'low', 'medium', 'high'], 'an impact'),
        confidence: c.oneOf(['low', 'medium', 'high'], 'a confidence'),
        recommendation: c.text,
      },
      optional('detail', 'impact', 'confidence', 'recommendation'),
    )),
    agents: c.list(c.object({
      callsign: agent, version: c.text, scope: c.text, status: c.oneOf(['completed', 'incomplete'], 'a run status'),
    }), full ? 1 : 0),
    assessments: c.list(c.object(
      { id: c.id, agent, check: c.text, status: c.oneOf(['assessed', 'not_assessed'], 'an assessment status'), reason: c.text },
      optional('reason'),
    ), full ? 1 : 0),
    releases: c.object(single ? { head: release } : { base: release, head: release }),
    ...(single ? {} : { scenarios: c.list(scenarioCheck(c)) }),
  }, ['scenarios', ...optional('agents', 'assessments', 'releases')])(input, '$')

  if (!isObject(input)) return c.finish()
  const report = input
  const evidence = records(report, 'evidence')
  const findings = records(report, 'findings')
  const assessments = records(report, 'assessments')
  const agents = records(report, 'agents')

  const evidenceById = index(c, evidence, 'id')
  index(c, findings, 'id')
  index(c, assessments, 'id')
  const agentsByCallsign = index(c, agents, 'callsign')

  // Evidence and findings must refer to each other completely.
  const used = new Set<string>()
  for (const finding of findings) {
    const refs = strings(finding.value, 'evidence', finding.path)
    noRepeats(c, refs)
    for (const ref of refs) {
      used.add(ref.value)
      if (!evidenceById.has(ref.value)) c.add(ref.path, 'dangling', `refers to evidence ${show(ref.value)}, which is not in $.evidence`)
    }
  }
  for (const { value, path } of evidence) {
    if (typeof value['id'] === 'string' && !used.has(value['id'])) {
      c.add(childPath(path, 'id'), 'unused', `is evidence ${show(value['id'])}, which no finding refers to`)
    }
  }

  // Evidence must come from one of the two compared releases, or from the only one.
  const releases = report['releases'] as { base?: { release?: unknown }; head?: { release?: unknown } } | null | undefined
  const names = single ? [releases?.head?.release] : [releases?.base?.release, releases?.head?.release]
  // The version may be what is wrong here, not the base.
  if (single && isObject(releases) && Object.hasOwn(releases, 'base')) {
    c.add('$.version', 'value', 'is 2, which is for one release, but $.releases has a base')
  }
  if (names.every((name) => typeof name === 'string')) {
    for (const { value, path } of evidence) {
      if (typeof value['release'] === 'string' && !names.includes(value['release'])) {
        c.add(childPath(path, 'release'), 'dangling', `is ${show(value['release'])}, which is not in $.releases (${names.map(show).join(', ')})`)
      }
    }
  }

  // Work must come from an agent that ran. An OWL that did not run may still explain why.
  if (Array.isArray(report['agents'])) {
    const ran = (entry: { value: Json; path: string }, what: string) => {
      const callsign = entry.value['agent']
      if (typeof callsign === 'string' && (CALLSIGNS as readonly string[]).includes(callsign) && !agentsByCallsign.has(callsign)) {
        c.add(childPath(entry.path, 'agent'), 'dangling', `credits ${what} to ${callsign}, which is not in $.agents`)
      }
    }
    for (const finding of findings) ran(finding, 'a finding')
    for (const entry of assessments) if (entry.value['status'] === 'assessed') ran(entry, 'an assessed check')
  }

  for (const { value, path } of assessments) {
    if (!full && value['status'] === 'not_assessed' && !Object.hasOwn(value, 'reason')) {
      c.add(childPath(path, 'reason'), 'required', 'is required when a check was not assessed')
    }
  }

  // Coverage must agree with the assessments and runs that are recorded.
  const missing = assessments.filter(({ value }) => value['status'] === 'not_assessed').length
  const unfinished = agents.filter(({ value }) => value['status'] === 'incomplete').length
  if (report['coverage'] === 'complete') {
    if (missing > 0) c.add('$.coverage', 'coverage', `is "complete", but ${missing} assessment${missing === 1 ? ' is' : 's are'} not_assessed`)
    if (unfinished > 0) c.add('$.coverage', 'coverage', `is "complete", but ${unfinished} agent run${unfinished === 1 ? ' is' : 's are'} incomplete`)
    if (Array.isArray(report['assessments']) && report['assessments'].length === 0) {
      c.add('$.coverage', 'coverage', 'is "complete", but $.assessments is empty')
    }
  } else if (report['coverage'] === 'partial' && assessments.length > 0 && missing === 0 && unfinished === 0) {
    c.add('$.coverage', 'coverage', 'is "partial", but every assessment is assessed and no agent run is incomplete')
  }
  return c.finish()
}

/** A replay only has meaning beside its report, so the report is required. */
export function validateReplay(input: unknown, reportInput: unknown): ValidationIssue[] {
  const issues = plainDataIssues(input)
  if (issues.length > 0) return issues
  const c = checker()
  const time: Check = (v, p) =>
    typeof v !== 'number' ? c.add(p, 'type', `must be a number, got ${show(v)}`)
      : v >= 0 || c.add(p, 'value', `must be zero or more, got ${v}`)
  c.object({
    missionId: c.id,
    events: c.list(c.object(
      { second: time, agent: agentCheck(c), findings: c.list(c.id), label: c.text, assessments: c.list(c.id) },
      ['label', 'assessments'],
    )),
  })(input, '$')

  const reportIssues = validateReport(reportInput)
  if (reportIssues.length > 0) {
    c.add('$', 'report', `cannot be checked, because the report is invalid: ${reportIssues[0]!.path} ${reportIssues[0]!.message}`)
    return c.finish()
  }
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return c.finish()
  const replay = input as Json
  const report = reportInput as Report

  if (typeof replay['missionId'] === 'string' && replay['missionId'] !== report.missionId) {
    c.add('$.missionId', 'mismatch', `is ${show(replay['missionId'])}, but the report is for ${show(report.missionId)}`)
  }
  const known = {
    findings: new Map(report.findings.map((f) => [f.id, f.agent])),
    assessments: new Map((report.assessments ?? []).map((a) => [a.id, a.agent])),
  }
  const shown = { findings: new Map<string, string>(), assessments: new Map<string, string>() }
  let previous = -Infinity
  for (const event of records(replay, 'events')) {
    const second = event.value['second']
    if (typeof second === 'number') {
      if (second < previous) c.add(childPath(event.path, 'second'), 'order', `is ${second}, earlier than the event before it (${previous})`)
      previous = Math.max(previous, second)
    }
    for (const kind of ['findings', 'assessments'] as const) {
      for (const ref of strings(event.value, kind, event.path)) {
        const owner = known[kind].get(ref.value)
        const earlier = shown[kind].get(ref.value)
        if (owner === undefined) c.add(ref.path, 'dangling', `refers to ${show(ref.value)}, which is not in the report's ${kind}`)
        else if (typeof event.value['agent'] === 'string' && owner !== event.value['agent']) {
          c.add(ref.path, 'mismatch', `credits ${show(ref.value)} to ${show(event.value['agent'])}, but the report credits ${owner}`)
        }
        if (earlier !== undefined) c.add(ref.path, 'duplicate', `repeats ${show(ref.value)}, already shown at ${earlier}`)
        else shown[kind].set(ref.value, ref.path)
      }
    }
  }
  for (const id of known.findings.keys()) {
    if (!shown.findings.has(id)) c.add('$.events', 'uncovered', `never shows finding ${show(id)}`)
  }
  return c.finish()
}

/** One release as it is supplied to a mission. */
function snapshotCheck(c: Checker): Check {
  const files: Check = (v, p) => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return c.add(p, 'type', `must be an object, got ${show(v)}`)
    const blank = Object.keys(v).filter((key) => !/\S/.test(key))
    for (const key of blank) c.add(childPath(p, key), 'value', 'has a blank file name')
    return blank.length === 0
  }
  const releaseName: Check = (v, p) => c.text(v, p) && ((v as string).length <= MAX_RELEASE_NAME
    || c.add(p, 'length', `must not be longer than ${MAX_RELEASE_NAME.toLocaleString('en-US')} characters`))
  return c.object(
    { release: releaseName, source: c.text, artifact: c.text, deployment: c.text, provenance: c.text, files },
    ['artifact', 'deployment', 'provenance'],
  )
}

const simulationCheck = (c: Checker): Check => (v, p) => v === false || c.add(p, 'value', `must be false or left out, got ${show(v)}`)

/** For two releases. A mission for one contract is refused here, so no request from outside can have that form. */
export function validateMission(input: unknown): ValidationIssue[] {
  const issues = plainDataIssues(input, MAX_MISSION_DEPTH)
  if (issues.length > 0) return issues
  const c = checker()
  const snapshot = snapshotCheck(c)
  c.object(
    {
      missionId: c.id,
      service: c.oneOf(SERVICES, 'a known service'),
      base: snapshot,
      head: snapshot,
      scenarios: c.list(scenarioCheck(c)),
      simulation: simulationCheck(c),
    },
    ['scenarios', 'simulation'],
  )(input, '$')
  return c.finish()
}

/** For one contract. Only the platform makes such a mission. */
export function validateContractMission(input: unknown): ValidationIssue[] {
  const issues = plainDataIssues(input, MAX_MISSION_DEPTH)
  if (issues.length > 0) return issues
  const c = checker(2)
  c.object(
    {
      version: c.oneOf([2], 'the version for one contract'),
      missionId: c.id,
      service: c.oneOf(CONTRACT_SERVICES, 'a service for one contract'),
      head: snapshotCheck(c),
      simulation: simulationCheck(c),
    },
    ['simulation'],
  )(input, '$')
  return c.finish()
}

export function assertReport(input: unknown, options: { profile?: Profile } = {}): asserts input is Report {
  const issues = validateReport(input, options)
  if (issues.length > 0) throw new ArgyneValidationError('report', issues)
}

export function assertReplay(input: unknown, report: unknown): asserts input is Replay {
  const issues = validateReplay(input, report)
  if (issues.length > 0) throw new ArgyneValidationError('replay', issues)
}

export function assertMission(input: unknown): asserts input is MissionInput {
  const issues = validateMission(input)
  if (issues.length > 0) throw new ArgyneValidationError('mission input', issues)
}

export function assertContractMission(input: unknown): asserts input is ContractMission {
  const issues = validateContractMission(input)
  if (issues.length > 0) throw new ArgyneValidationError('contract mission', issues)
}
