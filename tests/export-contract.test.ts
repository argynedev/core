/** Exports of a report about one contract. It has one release, so nothing in them may speak of two. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canonicalBytes, digestHex, exportHtml, exportMarkdown, exportPdf, validateReport, type Report, type ReportV2 } from '../src/index.ts'
import { buildPages } from '../src/export-pages.ts'
import { contractReport } from './support/contract.ts'
import { report } from './support/fixtures.ts'
import { pdfPages, pdfText } from './support/pdf.ts'

const NOTICE = 'Checks of what is published for one contract address.'
const LIMITS = 'on what is published for one contract. Nothing was compared with an earlier version.'
const ADDRESS = '0xA11cE00000000000000000000000000000000001'
const squash = (text: string) => text.replace(/\s+/g, '')

const read = {
  html: (r: Report) => exportHtml(r).replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'),
  markdown: (r: Report) => exportMarkdown(r).replace(/\\(.|\n)/g, '$1'),
  pdf: (r: Report) => pdfText(exportPdf(r)),
}

const named = (release: string): ReportV2 => {
  const value = contractReport()
  value.releases.head.release = release
  for (const e of value.evidence) e.release = release
  assert.deepEqual(validateReport(value), [])
  return value
}
/** With so much evidence that it needs pages of its own. The last one cites whole files only. */
const large = (): ReportV2 => {
  const value = contractReport()
  const { release } = value.releases.head
  value.findings[0]!.evidence.push(...Array.from({ length: 20 }, (_, i) => `more-${i}`))
  value.evidence.push(...Array.from({ length: 20 }, (_, i) => ({ id: `more-${i}`, path: 'chain/written.json', release, pointer: `/functions/f${i}()`, excerpt: 'line\n'.repeat(9) })))
  value.findings[1]!.evidence = ['whole']
  value.evidence.push({ id: 'whole', path: 'chain/published.json', release, pointer: '', excerpt: 'line\n'.repeat(20) })
  value.evidence.splice(1, 1)
  assert.deepEqual(validateReport(value), [])
  return value
}
const KINDS: Record<string, () => ReportV2> = {
  small: contractReport, large, 'no findings': () => ({ ...contractReport(), findings: [], evidence: [] }),
  simulated: () => ({ ...contractReport(), simulation: true }), 'another name': () => named('A contract'),
}

for (const [format, text] of Object.entries(read)) {
  for (const [kind, make] of Object.entries(KINDS)) {
    test(`${format}: one contract, and nothing that speaks of two releases: ${kind}`, () => {
      const value = make()
      const all = squash(text(value))
      const { release, digest } = value.releases.head
      for (const part of [LIMITS, 'Contract SHA-256', release, digest, digestHex(canonicalBytes(value)), ...value.findings.flatMap((f) => [f.title, f.detail!, f.recommendation!]), ...value.assessments.map((a) => a.reason!)]) {
        assert.ok(all.includes(squash(part)), part)
      }
      assert.equal(all.includes(squash(NOTICE)), !value.simulation)
      assert.equal(all.includes(squash('SIMULATED RESULT. ARGYNE produced this report locally. It is not a production result.')), value.simulation)
      if (value.evidence.length > 0) assert.match(all, /ReadFrom/i)
      // The one sentence that says that nothing was compared may stand.
      const rest = all.replaceAll('Nothingwascomparedwithanearlierversion.', '')
      assert.doesNotMatch(rest, /comparedwith|supplied|SHA-256base|Baserelease|Headrelease|Releaseidentifiers/i)
      assert.doesNotMatch(text(value), /\b(?:base|head)\b/i)
    })
  }
}

test('the cover shows the whole address and when it was read', () => {
  const names = [['Contract', '0xA11cE00000000000000', '000000000000000000001'], ['read on 29 December 2026, 07:05 UTC']]
  assert.deepEqual(buildPages(contractReport()).names, names)
  assert.equal(names[0]!.slice(1).join(''), ADDRESS)
  const cover = pdfPages(exportPdf(contractReport()))[0]!
  const at = cover.indexOf('Contract')
  assert.deepEqual(cover.slice(at, at + 4), names.flat())
  assert.match(exportHtml(contractReport()).split('</section>')[0]!, /<p class="release" dir="auto">Contract\n0xA11cE00000000000000\n000000000000000000001<\/p><code dir="auto">read on 29 December 2026, 07:05 UTC<\/code>/)
  // Wide letters get the smaller size, so that a line of the address never breaks.
  assert.match(exportHtml(named(`0x${'D'.repeat(40)} read at 2026-12-29T07:05:12Z`)), /<p class="release long"/)
})

test('a name in any other form is shown as it is', () => {
  for (const release of ['A contract', `${ADDRESS} read at 2026-13-29T07:05:12Z`, `${ADDRESS} read at 2026-12-29T07:05:12`, `${ADDRESS}0 read at 2026-12-29T07:05:12Z`, `${ADDRESS} read at 2026-12-29T24:05:12Z`, `${ADDRESS} read at 2026-12-29T07:05:12Z\n`, `${ADDRESS} at block 200`]) {
    const { names } = buildPages(named(release))
    assert.equal(names.length, 1, release)
    assert.equal(names[0]![0], 'Contract')
    assert.ok(!names.flat().some((line) => line.startsWith('read on')), release)
  }
  assert.deepEqual(buildPages(named('A contract')).names, [['Contract', 'A contract']])
  assert.match(exportHtml(named('<b>\u202e')), /&lt;b&gt;<bdi>\[U\+202E\]<\/bdi>/)
})

test('evidence says what it was read from, also where a page cites whole files', () => {
  const pages = buildPages(large())
  assert.deepEqual([...new Set(pages.evidence.flatMap((page) => page.items.flatMap((item) => item.chunks.map((chunk) => chunk.side))))], ['Read from'])
  assert.ok(pages.evidence.some((page) => page.isWhole))
  assert.ok(pages.evidence.every((page) => !/compared|difference/.test(page.note)))
  const html = exportHtml(large()).split('<section').at(-2)!
  assert.match(html, /<span class="label">READ FROM<\/span> <code>whole value<\/code>/)
  assert.ok(pdfPages(exportPdf(large())).at(-2)!.includes('whole value'))
  // In Markdown the name of the reading stands in full.
  assert.ok(read.markdown(contractReport()).includes(`- **Read from:** ${ADDRESS} read at 2026-12-29T07:05:12Z`))
})

test('the scope of a contract is only called scope, and a pair keeps its label', () => {
  const cover = (r: Report) => [exportHtml(r).split('</section>')[0]!, pdfPages(exportPdf(r))[0]!.join('\n')].join('\n')
  for (const make of Object.values(KINDS)) {
    assert.match(cover(make()), /<p class="label">Scope<\/p>/i)
    assert.match(cover(make()), /^SCOPE$/m)
    assert.doesNotMatch(cover(make()), /fixed rule/i)
  }
  assert.equal(cover({ ...report('v1/incomplete'), simulation: false }).match(/scope \/ fixed rules/gi)?.length, 2)
})

test('a pair keeps its words', () => {
  const pair = { ...report('v1/incomplete'), simulation: false }
  for (const text of Object.values(read)) {
    const all = squash(text(pair))
    for (const part of ['Base release', 'Head release', 'Fixed rule checks of the files that were supplied.', 'on the inputs that were supplied.']) assert.ok(all.includes(squash(part)), part)
    assert.doesNotMatch(all, /ReadFrom|ContractSHA-256/i)
  }
})
