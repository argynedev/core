#!/usr/bin/env node
/** The argyne command. This is the only module in src/ that uses Node APIs. */
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import type { ValidationIssue } from './canonical.ts'
import { checkNotice, visible } from './export-model.ts'
import { digestHex } from './sha256.ts'
import { parseJson, parseReport } from './parse.ts'
import { validateMission, validateReplay } from './validate.ts'

/** 1 is left to Node, which uses it for an unexpected crash. */
const EXIT = { ok: 0, usage: 2, altered: 3, malformed: 4, unreadable: 5 } as const

const HELP = `Usage:
  argyne verify <report.json> <sha256>
  argyne validate <file.json> [--kind report|mission] [--profile minimal|full]
  argyne validate <replay.json> --kind replay --report <report.json>

verify    Hashes the file's bytes as received and compares them with the digest,
          then checks that the file is a valid report of version 1 or 2.
validate  Checks a file against its format. The default is a minimal report. A report
          can have version 1, or version 2 for one contract.

Exit codes:
  0  passed
  2  usage error
  3  altered: the file's bytes do not have the expected digest
  4  malformed: the file is not valid data
  5  the file could not be read
`

class Stop extends Error {
  readonly exitCode: number
  constructor(exitCode: number, message: string) {
    super(message)
    this.exitCode = exitCode
  }
}

const usage = (message: string) => new Stop(EXIT.usage, `${message}\nRun "argyne --help" for usage.`)

function read(path: string): Uint8Array {
  try {
    return readFileSync(path)
  } catch (error) {
    throw new Stop(EXIT.unreadable, `Cannot read ${path}: ${(error as NodeJS.ErrnoException).code ?? 'unknown error'}`)
  }
}

function malformed(summary: string, issues: ValidationIssue[]): Stop {
  return new Stop(EXIT.malformed, [summary, ...issues.map((issue) => `  ${issue.path} ${issue.message}`)].join('\n'))
}

function verify(path: string, expectedInput: string): string {
  if (!/^[0-9a-f]{64}$/i.test(expectedInput)) throw usage('The digest must be 64 hex characters, without a 0x prefix.')
  const expected = expectedInput.toLowerCase()
  const bytes = read(path)
  const actual = digestHex(bytes)
  if (actual !== expected) {
    throw new Stop(EXIT.altered, `ALTERED: the file does not have the expected digest.\n  expected ${expected}\n  actual   ${actual}`)
  }
  const { value: report, issues } = parseReport(bytes)
  if (!report) throw malformed('MALFORMED: the digest matches, but the file is not a valid report of version 1 or 2.', issues)
  return [
    'MATCH: the file has the expected digest.',
    `  sha256   ${actual}`,
    `  mission  ${report.missionId}`,
    `  coverage ${report.coverage}`,
    `  ${report.simulation ? 'This is a simulated report.' : checkNotice(report)}`,
    'A match shows that this copy is unaltered. It does not show who issued the report, and it is not a safety result.',
  ].join('\n')
}

function validate(path: string, options: { kind: string; profile?: string | undefined; report?: string | undefined }): string {
  const { kind, profile = 'minimal', report: reportPath } = options
  if (kind !== 'report' && kind !== 'mission' && kind !== 'replay') throw usage('--kind must be report, mission or replay.')
  if (profile !== 'minimal' && profile !== 'full') throw usage('--profile must be minimal or full.')
  if (kind !== 'report' && options.profile !== undefined) throw usage('--profile only applies to a report.')
  if (kind === 'replay' && reportPath === undefined) throw usage('A replay is checked against its report. Add --report <report.json>.')
  if (kind !== 'replay' && reportPath !== undefined) throw usage('--report only applies to a replay.')

  const bytes = read(path)
  let issues: ValidationIssue[]
  let version = '1'
  if (kind === 'report') {
    issues = parseReport(bytes, { profile }).issues
    // Also for a file with mistakes, so that it is not called a bad report of another version.
    const { value } = parseJson(bytes)
    if (typeof value === 'object' && value !== null && (value as { version?: unknown }).version === 2) version = '2'
  } else {
    const parsed = parseJson(bytes)
    issues = parsed.issues
    if (issues.length === 0 && kind === 'mission') issues = validateMission(parsed.value)
    if (issues.length === 0 && kind === 'replay') {
      const report = parseReport(read(reportPath!))
      if (!report.value) throw malformed('MALFORMED: the report given with --report is not a valid report of version 1 or 2.', report.issues)
      issues = validateReplay(parsed.value, report.value)
    }
  }
  const name = kind === 'report' ? `${profile} v${version} report` : `v1 ${kind}`
  if (issues.length > 0) throw malformed(`MALFORMED: the file is not a valid ${name}.`, issues)
  return `VALID: the file is a well-formed ${name}. This checks its format, not whether its contents are true.`
}

function run(argv: string[]): string {
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        kind: { type: 'string' },
        profile: { type: 'string' },
        report: { type: 'string' },
        help: { type: 'boolean', short: 'h' },
      },
    })
  } catch (error) {
    throw usage((error as Error).message)
  }
  const { values, positionals } = parsed
  if (values.help) return HELP.trimEnd()
  const [command, ...args] = positionals
  if (command === 'verify') {
    if (args.length !== 2) throw usage('verify needs a report file and a SHA-256 digest.')
    if (values.kind !== undefined || values.profile !== undefined || values.report !== undefined) throw usage('verify takes no options.')
    return verify(args[0]!, args[1]!)
  }
  if (command === 'validate') {
    if (args.length !== 1) throw usage('validate needs one file.')
    return validate(args[0]!, { kind: values.kind ?? 'report', profile: values.profile, report: values.report })
  }
  throw usage(command === undefined ? 'A command is required.' : `Unknown command ${JSON.stringify(command)}.`)
}

try {
  process.stdout.write(`${visible(run(process.argv.slice(2)))}\n`)
} catch (error) {
  if (!(error instanceof Stop)) throw error
  process.stderr.write(`${visible(error.message)}\n`)
  process.exitCode = error.exitCode
}
