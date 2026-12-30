/** Two versions and the contract beside them. No export may name a version for what was read of the contract. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contractPart, contractSource, exportHtml, exportMarkdown, exportPdf, isOfContract, validateReport, type Report, type ReportV1 } from '../src/index.ts'
import { buildPages } from '../src/export-pages.ts'
import { contractReport } from './support/contract.ts'
import { pdfText } from './support/pdf.ts'

const ADDRESS = '0xA11cE00000000000000000000000000000000077'
const NAME = 'Contract 0xA11c\u20260077, read at 2026-12-30T10:20:30Z'
const [OLDER, NEWER] = ['v1.0.0 at 1111111', 'v1.1.0 at 2222222']

const spectrum = (more = 0): ReportV1 => {
  const report: ReportV1 = {
    version: 1, missionId: 'both-1', service: 'FULL SPECTRUM', simulation: false, coverage: 'partial',
    releases: { base: { release: OLDER, digest: 'ab'.repeat(32) }, head: { release: NEWER, digest: 'cd'.repeat(32) } },
    evidence: [
      { id: 'pair-1', path: 'interface.json', release: NEWER, pointer: '/0', excerpt: 'mint(address)' },
      { id: 'read-1', path: 'contract/chain/read.json', release: NEWER, pointer: '', excerpt: '{}' },
      { id: 'found-1', path: 'contract/chain/compared.json', release: NEWER, pointer: '/files/0', excerpt: 'src/A.sol' },
      ...Array.from({ length: more }, (_, i) => ({ id: `more-${i}`, path: 'contract/chain/compared.json', release: NEWER, pointer: `/files/${i + 1}`, excerpt: 'line\n'.repeat(9) })),
    ],
    findings: [
      { id: 'finding-1', agent: 'SENTINEL', title: 'One', evidence: ['pair-1'], detail: 'One.', impact: 'low', confidence: 'high', recommendation: 'Look.' },
      { id: 'finding-2', agent: 'MIRROR', title: 'Two', evidence: ['read-1', 'found-1', ...Array.from({ length: more }, (_, i) => `more-${i}`)], detail: 'Two.', impact: 'medium', confidence: 'high', recommendation: 'Look.' },
    ],
    agents: (['SENTINEL', 'CORTEX', 'MIRROR'] as const).map((callsign) => ({ callsign, version: '1.2.0', scope: 'Both.', status: callsign === 'CORTEX' ? 'incomplete' : 'completed' })),
    assessments: [
      { id: 'mirror.published', agent: 'MIRROR', check: 'Compare', status: 'assessed', reason: `Contract ${ADDRESS} on Robinhood Chain, read at 2026-12-30T10:20:30Z. 3 published files were compared.` },
      { id: 'cortex.notes', agent: 'CORTEX', check: 'Notes', status: 'not_assessed', reason: 'None.' },
    ],
  }
  assert.deepEqual(validateReport(report), [])
  return report
}
const squash = (text: string) => text.replace(/\s+/g, '')
const times = (text: string, part: string) => squash(text).split(squash(part)).length - 1

test('the contract is read from the first sentence of MIRROR, and nowhere else', () => {
  const report = spectrum()
  assert.deepEqual(contractPart(report), { address: ADDRESS, network: 'Robinhood Chain', readAt: '2026-12-30T10:20:30Z' })
  assert.deepEqual(report.evidence.map((e) => isOfContract(report, e)), [false, true, true])
  assert.deepEqual(report.evidence.map((e) => contractSource(report, e)), [undefined, { name: NAME }, { name: NAME, file: 'chain/compared.json' }])
  const changed: ((r: any) => void)[] = [
    (r) => { r.service = 'RECON' }, (r) => { delete r.assessments }, (r) => { delete r.assessments[0].reason }, (r) => { r.assessments[0].agent = 'ORIGIN' },
    (r) => { r.assessments[0].reason = `See ${r.assessments[0].reason}` }, (r) => { r.assessments[0].reason = 'Add the address of the contract' },
  ]
  for (const change of changed) {
    const other = spectrum()
    change(other)
    assert.equal(contractPart(other), undefined)
    assert.ok(other.evidence.every((e) => !isOfContract(other, e)))
  }
  assert.equal(contractPart(contractReport()), undefined)
})

for (const [format, text] of Object.entries({
  html: (r: Report) => exportHtml(r).replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' '),
  markdown: (r: Report) => exportMarkdown(r).replace(/\\(.|\n)/g, '$1'),
  pdf: (r: Report) => pdfText(exportPdf(r)),
})) {
  test(`${format}: evidence of the contract names the contract, and never a version`, () => {
    for (const more of [0, 25]) {
      const all = text(spectrum(more))
      assert.ok(times(all, NAME) >= 2)
      assert.equal(times(all, 'contract/chain'), 0)
      assert.ok(times(all, 'chain/compared.json') >= 1)
      // The whole address stands among the identifiers.
      assert.ok(times(all, `${ADDRESS} on Robinhood Chain, read at 2026-12-30T10:20:30Z`) >= 2)
    }
    // As often as without the evidence of the contract.
    const without = spectrum()
    without.findings[1]!.evidence = ['pair-1']
    without.evidence.splice(1)
    const [name, alone] = [text(spectrum()), text(without)]
    assert.ok(times(name, NEWER) <= times(alone, NEWER))
  })
}

test('the notice says what was looked at: not only supplied files, and not only by fixed rules', () => {
  const notice = 'Checks of two versions and of what is published for one contract address.'
  const texts = (r: Report) => [exportHtml(r).replace(/<style>[\s\S]*?<\/style>/, ''), exportMarkdown(r), pdfText(exportPdf(r))]
  for (const text of texts(spectrum())) {
    assert.ok(times(text, notice) >= 1)
    assert.doesNotMatch(text, /fixed\s+rule/i)
  }
  // Without a contract everything is as it was.
  const alone = spectrum()
  alone.assessments![0]!.reason = 'Add the address of the contract'
  for (const text of texts(alone)) {
    assert.ok(times(text, 'Fixed rule checks of the files that were supplied.') >= 1)
    assert.equal(times(text, notice), 0)
  }
  assert.deepEqual([buildPages(spectrum()).scopeLabel, buildPages(alone).scopeLabel, buildPages({ ...alone, simulation: true }).scopeLabel], ['Scope', 'Scope / Fixed rules', 'Scope'])
})

test('the pages keep the sides of the versions and add no third one', () => {
  const pages = buildPages(spectrum())
  assert.deepEqual(pages.findings.map((f) => f.inline.map((item) => [item.path, item.chunks[0]!.side])), [[[NAME, 'Read from'], [`${NAME}, chain/compared.json`, 'Read from']], [['interface.json', 'Head']]])
})
