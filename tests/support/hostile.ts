/**
 * Input built to make error lists or exports grow far beyond its own size. Every body is about 1 MiB
 * with fewer than 25,000 values. Run as a script, "node hostile.ts <name>" reports time and memory.
 */
import { pathToFileURL } from 'node:url'
import {
  canonicalBytes, exportHtml, exportMarkdown, exportPdf, validateMission, validateReplay, validateReport,
  type Report, type ValidationIssue,
} from '../../src/index.ts'
import { replay, report } from './fixtures.ts'

const SIZE = 1_000_000
const COUNT = 24_000
const negativeZeros = (count = COUNT) => `[${Array(count).fill('-0').join(',')}]`
const list = (count: number, item: (i: number) => unknown) => Array.from({ length: count }, (_, i) => item(i))

/** A mission body whose head files are given as JSON text, so that "-0" survives. */
const withFiles = (files: string): unknown => JSON.parse(
  `{"missionId":"m","service":"RECON","base":{"release":"1","source":"s","files":{}},"head":{"release":"2","source":"s","files":${files}}}`)
const missionWith = (change: (value: any) => void) => {
  const value = withFiles('{}')
  change(value)
  return value
}
const reportWith = (change: (value: any) => void) => {
  const value = report('v1/complete')
  change(value)
  return value
}
const inside = (levels: number, key: string, content: string) => `{${JSON.stringify(key)}:`.repeat(levels) + content + '}'.repeat(levels)

export const VALIDATIONS: Record<string, () => () => ValidationIssue[]> = {
  'one long file name with a space': () => {
    const value = withFiles(inside(1, `a b${'x'.repeat(900_000)}`, negativeZeros()))
    return () => validateMission(value)
  },
  'one long file name that is an identifier': () => {
    const value = withFiles(inside(1, 'x'.repeat(900_000), negativeZeros()))
    return () => validateMission(value)
  },
  'one long file name of control characters': () => {
    const value = withFiles(inside(1, '\u0001'.repeat(150_000), negativeZeros()))
    return () => validateMission(value)
  },
  'long names at every level': () => {
    const value = withFiles(inside(60, `a b${'x'.repeat(15_000)}`, negativeZeros()))
    return () => validateMission(value)
  },
  'bad values at the deepest level': () => {
    const value = withFiles(inside(60, '"', negativeZeros()))
    return () => validateMission(value)
  },
  'many unknown fields in a mission': () => {
    const value = missionWith((m) => { for (let i = 0; i < COUNT; i++) m.head[`${i} ${'x'.repeat(30)}`] = 0 })
    return () => validateMission(value)
  },
  'many blank file names': () => {
    const value = missionWith((m) => { for (let i = 1; i < 1400; i++) m.head.files[' '.repeat(i)] = 0 })
    return () => validateMission(value)
  },
  'many wrong scenarios': () => {
    const value = missionWith((m) => { m.scenarios = list(COUNT, (i) => (i === 0 ? 'x'.repeat(SIZE / 2) : 0)) })
    return () => validateMission(value)
  },
  'canonical bytes of one long file name': () => {
    const value = withFiles(inside(1, `a b${'x'.repeat(900_000)}`, negativeZeros()))
    return () => {
      try { canonicalBytes(value) } catch (error) { return (error as { issues: ValidationIssue[] }).issues }
      return []
    }
  },
  'one long finding id with many missing references': () => {
    const value = reportWith((r) => {
      r.findings[0].id = 'f'.repeat(SIZE / 2)
      r.findings[0].evidence = list(COUNT, (i) => `x${i}`)
    })
    return () => validateReport(value)
  },
  'one long unknown field beside many wrong findings': () => {
    const value = reportWith((r) => {
      r['x'.repeat(SIZE / 2)] = 0
      r.findings = list(COUNT, () => 0)
    })
    return () => validateReport(value, { profile: 'full' })
  },
  'one long release name with much foreign evidence': () => {
    const value = reportWith((r) => {
      r.releases.head.release = 'r'.repeat(SIZE / 2)
      r.evidence = list(COUNT / 4, (i) => ({ id: `e${i}`, path: 'p', release: 'other' }))
    })
    return () => validateReport(value)
  },
  'one long repeated id': () => {
    const long = 'i'.repeat(SIZE / 100)
    const value = reportWith((r) => { r.findings = list(100, () => ({ ...r.findings[0], id: long })) })
    return () => validateReport(value)
  },
  'a replay with one long id and many unknown findings': () => {
    const value: any = replay('v1/complete')
    value.missionId = 'm'.repeat(SIZE / 2)
    value.events[0].findings = list(COUNT, (i) => `x${i}`)
    const against = report('v1/complete')
    return () => validateReplay(value, against)
  },
}

/** A valid report in which many findings cite the same long evidence. */
function sharedEvidence(): Report {
  const value = report('v1/complete')
  value.evidence = [{ ...value.evidence[0]!, excerpt: 'x'.repeat(SIZE / 2) }]
  value.findings = list(3000, (i) => ({ ...value.findings[0]!, id: `f${i}`, evidence: [value.evidence[0]!.id] })) as Report['findings']
  return value
}
export const EXPORTS: Record<string, () => () => number> = Object.fromEntries(
  Object.entries({ html: exportHtml, markdown: exportMarkdown, pdf: exportPdf }).map(([format, run]) => [
    `${format} of evidence shared by many findings`,
    () => {
      const value = sharedEvidence()
      return () => run(value).length
    },
  ]))

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const run = { ...VALIDATIONS, ...EXPORTS }[process.argv[2]!]!()
  const before = process.memoryUsage().rss
  const start = performance.now()
  const result = run()
  const ms = performance.now() - start
  const mib = (process.resourceUsage().maxRSS * 1024 - before) / 2 ** 20
  const size = typeof result === 'number' ? result : JSON.stringify(result).length
  console.log(JSON.stringify({ ms: Math.round(ms), mib: Math.max(0, Math.round(mib)), entries: typeof result === 'number' ? 1 : result.length, size }))
}
