import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { exportHtml, exportMarkdown, exportPdf, digestHex, SERVICES, validateReport, type Evidence, type Report, type ReportV1 } from '../src/index.ts'
import { buildPages } from '../src/export-pages.ts'
import { PICTURE } from '../src/export-picture.ts'
import { jsonOf, report } from './support/fixtures.ts'
import { latin1, pageStreams, pdfPages, pdfText } from './support/pdf.ts'

const squash = (text: string) => text.replace(/\s+/g, '')
const htmlText = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

/** A report shaped like one of RECON: `count` files that differ, with the given excerpts. */
function files(count: number, excerpts: (i: number) => [base: string, head: string] = (i) => [`old ${i}`, `new ${i}`]): Report {
  const value = report('v1/incomplete')
  const { base, head } = value.releases!
  value.simulation = false
  value.evidence = Array.from({ length: count }, (_, i) => [base, head].map((side, k): Evidence =>
    ({ id: `ev-${i}-${k}`, path: `source/file-${i}.txt`, release: side.release, pointer: '', excerpt: excerpts(i)[k]! }))).flat()
  value.findings = [{ id: 'delta.files', agent: 'DELTA', title: `${count} files differ`, detail: 'They differ.', impact: 'info', confidence: 'high', recommendation: 'Read them.', evidence: value.evidence.map((e) => e.id) }]
  assert.deepEqual(validateReport(value), [])
  return value
}
const seed = () => jsonOf('seed/report.json') as Report
const long = (name: string) => `${name}-${'long.name-'.repeat(40)}`.slice(0, 297) + 'END'
function longNames(): ReportV1 {
  const value: ReportV1 = JSON.parse(JSON.stringify(report('v1/incomplete')))
  const { base, head } = value.releases!
  for (const e of value.evidence) {
    e.release = long(e.release === base.release ? 'base' : 'head')
    e.path = long(e.path)
    e.pointer = long('/pointer')
  }
  base.release = long('base')
  head.release = long('head')
  value.missionId = 'm'.repeat(128)
  for (const f of value.findings) f.title = long(f.title)
  for (const a of value.assessments!) {
    a.check = long(a.check)
    a.id = a.id.padEnd(128, '9')
  }
  for (const a of value.agents!) a.version = long(a.version)
  value.scenarios = [{ role: long('role'), action: long('action'), expected: true, observed: false }]
  assert.deepEqual(validateReport(value), [])
  return value
}
const scenarios = (): Report => ({ ...report('v1/incomplete'), scenarios: [{ role: 'reader', action: 'approve', expected: false, observed: true }, { role: 'owner', action: 'pause', expected: true, observed: true }] })
const nothing = (): Report => {
  const value = report('v1/incomplete')
  return { ...value, findings: [], evidence: [], agents: [], assessments: value.assessments!.map((a) => ({ ...a, status: 'not_assessed', reason: 'No input.' })) }
}
const KINDS: Record<string, () => Report> = {
  complete: () => report('v1/complete'), incomplete: () => report('v1/incomplete'), 'without the optional parts': seed, 'long names': longNames, scenarios,
  'nothing assessed': nothing, 'no findings': () => ({ ...report('v1/complete'), findings: [], evidence: [] }), 'seven files': () => files(7),
  'many files': () => files(60, (i) => [`${'line\n'.repeat(i)}`, `${'word '.repeat(i * 3)}`]),
  ...Object.fromEntries(SERVICES.map((service) => [service, () => ({ ...report('v1/incomplete'), service, simulation: false })])),
}

/** Every link of a PDF with the page it is on and the page it leads to, and the entries of the outline. Pages count from 1. */
function pdfLinks(bytes: Uint8Array) {
  const text = latin1(bytes)
  const kids = /\/Kids \[([^\]]*)\]/.exec(text)![1]!.match(/\d+(?= 0 R)/g)!
  const pageOf = (object: string) => kids.indexOf(object) + 1
  const links = kids.flatMap((object, i) => {
    const page = new RegExp(`\\n${object} 0 obj\\n(.*)\\nendobj`).exec(text)![1]!
    return [...page.matchAll(/\/Rect \[([\d. ]+)\] \/Border \[0 0 0\] \/Dest \[(\d+) 0 R \/XYZ 0 ([\d.]+) null\]/g)].map((m) => {
      const [left, bottom, right, top] = m[1]!.split(' ').map(Number) as [number, number, number, number]
      return { from: i + 1, to: pageOf(m[2]!), left, bottom, right, top }
    })
  })
  const outline = [...text.matchAll(/\/Title \(([^)]*)\) \/Parent [^\n]*\/Dest \[(\d+) 0 R/g)].map((m) => [m[1]!, pageOf(m[2]!)] as const)
  return { links, outline, count: kids.length }
}

for (const [kind, make] of Object.entries(KINDS)) {
  test(`links lead to their parts: ${kind}`, () => {
    const value = make()
    const bytes = exportPdf(value)
    const { links, outline, count } = pdfLinks(bytes)
    const pages = pdfPages(bytes)
    assert.equal(pages.length, count)
    for (const link of links) assert.ok(link.to >= 1 && link.to <= count && link.left >= 36 && link.right <= 559 && link.bottom < link.top && link.bottom >= 60 && link.top <= 770, JSON.stringify(link))
    assert.deepEqual(outline.map(([name]) => name).filter((name) => name !== 'Scenarios' && name !== 'Evidence'), ['Overview', 'Check coverage', 'Findings', 'Mission record'])
    for (const [name, to] of outline.slice(1)) assert.ok(name === 'Evidence' ? pages[to - 1]!.some((line) => /\/ EVIDENCE 1 OF /.test(line)) : pages[to - 1]![1] === name, name) // after the label
    // The cover leads to the findings it names.
    const first = links.filter((link) => link.from === 1).slice(0, 1)[0]
    if (value.findings.length > 0) assert.ok(pages[first!.to - 1]!.some((line) => /^F\d+ /.test(line)))

    const html = exportHtml(value)
    const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!)
    assert.equal(new Set(ids).size, ids.length)
    for (const [, target] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(target!), target)
    const numbers = [...htmlText(html).matchAll(/coverage \/ (\d+) \u2014 (\d+)/g)].map((m) => [Number(m[1]), Number(m[2])])
    assert.deepEqual(numbers, numbers.map((_, i) => [i + 1, numbers.length]))
    assert.equal(ids.filter((id) => id.startsWith('p')).length, numbers.length)
  })
}

test('each file of a finding has a link and the number of the page with its evidence', () => {
  const value = files(30, (i) => ['line\n'.repeat(i % 9), 'line\n'.repeat(i % 5)])
  const bytes = exportPdf(value)
  const pages = pdfPages(bytes)
  const { links } = pdfLinks(bytes)
  const streams = pageStreams(bytes)
  for (let i = 0; i < 30; i++) {
    const path = `source/file-${i}.txt`
    const at = pages.findIndex((lines) => lines.includes(path) && !lines.some((line) => /EVIDENCE \d+ OF/.test(line)))
    const y = Number(new RegExp(`Tf 36 ([\\d.]+) Td \\(source/file-${i}\\.txt\\)`).exec(streams[at]!)![1])
    const link = links.find((entry) => entry.from === at + 1 && entry.bottom < y && entry.top > y)!
    assert.ok(pages[link.to - 1]!.includes(path) && pages[link.to - 1]!.some((line) => /EVIDENCE \d+ OF/.test(line)), path)
    assert.match(streams[at]!, new RegExp(`Td \\(source/file-${i}\\.txt\\)[^(]*\\(${String(link.to).padStart(2, '0')}\\)|\\(${String(link.to).padStart(2, '0')}\\)[^(]*\\(source/file-${i}\\.txt\\)`))
  }
  const html = exportHtml(value)
  for (let i = 0; i < 30; i++) {
    const [, target, number] = new RegExp(`href="#p(\\d+)"><span><bdi>source/file-${i}\\.txt</bdi></span><b>(\\d+)<i class="go"></i></b>`).exec(html)!
    assert.equal(Number(target), Number(number))
    const section = html.split(`<section id="p${target}"`)[1]!.split('</section>')[0]!
    assert.ok(section.includes(`<h3 class="path"><bdi>source/file-${i}.txt</bdi>`))
  }
})

test('the cover shows the four numbers of the report', () => {
  const read = (value: Report) => {
    const html = [...exportHtml(value).split('class="numbers">')[1]!.split('</div>\n')[0]!.matchAll(/<p class="label">([^<]+)<\/p><p class="([^"]*)">([^<]+)<\/p>/g)].map((m) => [m[1]!.toUpperCase(), m[3]!, m[2]!.includes('amber')])
    const cover = pageStreams(exportPdf(value))[0]!
    const pdf = ['COVERAGE', 'ASSESSED', 'FINDINGS', 'NOT ASSESSED'].map((label) => {
      const found = new RegExp(`Td \\(${label}\\) Tj ET\\n([\\d. ]+) rg 0 Tr BT /F2 [\\d.]+ Tf [\\d.]+ [\\d.]+ Td \\(([^)]+)\\)`).exec(cover)!
      return [label, found[2]!, found[1]!.startsWith('1 0.7')]
    })
    assert.deepEqual(pdf, html)
    return pdf.map(([, number, isAmber]) => `${number}${isAmber ? ' amber' : ''}`)
  }
  assert.deepEqual(read(report('v1/incomplete')), ['Partial amber', '4 / 6', '5', '2 amber'])
  assert.deepEqual(read(report('v1/complete')), ['Complete', '6 / 6', String(report('v1/complete').findings.length), '0'])
  assert.deepEqual(read(nothing()), ['Partial amber', '0 / 6', '0', '6 amber'])
  assert.deepEqual(read(seed()), ['Partial amber', 'Not stated', '2', 'Not stated amber'])
})

test('a source name stands on one line of the cover, or breaks after its slash', () => {
  for (const source of ['example-studio/lantern-vault', 'example-studio/harbor-player', 'a/b', 'example-organisation/example-long-repository', ...Array.from({ length: 11 }, (_, i) => `example/${'w'.repeat(i)}name-of-it`)]) {
    const value = report('v1/incomplete')
    value.evidence.push({ id: 'ev-source', path: 'snapshot', release: value.releases!.head.release, pointer: '/source', excerpt: source })
    value.findings[0]!.evidence.push('ev-source')
    assert.deepEqual(validateReport(value), [])
    const cover = pdfPages(exportPdf(value))[0]!
    const [owner, name] = source.split('/')
    assert.ok(cover.includes(source) || (source.length > 28 && cover.includes(`${owner}/`) && cover.includes(name!)), source)
  }
})

test('the cover names the findings with the highest impact first', () => {
  const value = report('v1/complete')
  const order = ['info', 'high', 'low', 'medium'] as const
  value.findings = value.findings.map((f, i) => ({ ...f, title: `Title ${i}`, detail: 'x', impact: order[i] ?? 'info' }))
  const cover = pdfPages(exportPdf(value))[0]!.join('|')
  assert.match(cover, /HIGHEST IMPACT HIGH.*Title 1\|.*Title 3\|.*Title 2\|/)
  assert.doesNotMatch(cover, /Title 0/)
  assert.match(exportHtml(value).split('</section>')[0]!, /Title 1<[\s\S]*Title 3<[\s\S]*Title 2</)
  // Without a stated impact, nothing is said about the highest one.
  delete value.findings[0]!.impact
  assert.doesNotMatch(pdfPages(exportPdf(value))[0]!.join('|'), /IMPACT|INFORMATIONAL/)
})

test('a simulated report says so on its cover and in every footer', () => {
  for (const simulation of [true, false]) {
    const value = { ...files(7), simulation }
    const pages = pdfPages(exportPdf(value))
    assert.equal(squash(pages[0]!.join('')).includes('SIMULATEDRESULT.ARGYNEproducedthisreportlocally'), simulation)
    for (const lines of pages) assert.equal(lines.at(-1)!.startsWith('SIMULATED RESULT / '), simulation)
    const html = exportHtml(value)
    const footers = [...html.matchAll(/<footer.*<\/footer>/g)].map((m) => m[0])
    assert.ok(footers.length > 4)
    for (const footer of footers) assert.equal(footer.includes('Simulated result / '), simulation)
    assert.equal(html.split('</section>')[0]!.includes('SIMULATED RESULT.'), simulation)
  }
})

test('two excerpts that are the same are explained only where both are cut off', () => {
  const note = 'The visible excerpts match. Any difference is further on, in the complete files.'
  const count = (excerpt: [string, string]) => {
    const value = files(5, (i) => (i === 0 ? excerpt : [`a${i}`, `b${i}`]))
    const [html, pdf] = [htmlText(exportHtml(value)), pdfText(exportPdf(value))].map((text) => text.split(note).length - 1)
    assert.equal(html, pdf)
    return html
  }
  assert.equal(count(['same start\u2026', 'same start\u2026']), 1)
  assert.equal(count(['same text', 'same text']), 0)
  assert.equal(count(['one start\u2026', 'other start\u2026']), 0)
})

test('long names stand in full, in both files', () => {
  const value = longNames()
  const names = [
    value.missionId, value.releases!.base.release, value.releases!.head.release, value.scenarios![0]!.role, value.scenarios![0]!.action,
    ...value.evidence.flatMap((e) => [e.id, e.path, e.pointer!]), ...value.findings.map((f) => f.title),
    ...value.assessments!.flatMap((a) => [a.check, a.id]), ...value.agents!.map((a) => a.version),
  ]
  const bytes = exportPdf(value)
  // A name can go on overleaf, after the footer and the label.
  const [html, pdf] = [squash(htmlText(exportHtml(value))), squash(`${pdfPages(bytes, 'body').flat().join('')} ${pdfText(bytes)}`)]
  for (const name of names) {
    assert.ok(html.includes(squash(name)), `HTML: ${name}`)
    assert.ok(pdf.includes(squash(name)), `PDF: ${name}`)
  }
})

test('a report without the optional parts says what it does not state', () => {
  for (const text of [htmlText(exportHtml(seed())), pdfText(exportPdf(seed()))]) {
    for (const part of ['impact not stated', 'confidence not stated', 'does not list its OWL runs', 'does not list which checks']) assert.ok(squash(text).toLowerCase().includes(squash(part).toLowerCase()), part)
    assert.doesNotMatch(text, /undefined|null|NaN/)
  }
})

/** The strings of a page of the PDF in order, each with its font, size and place. */
const drawnOn = (stream: string) => [...stream.matchAll(/\/(F\d) ([\d.]+) Tf ([\d.]+) ([\d.]+) Td \(((?:\\.|[^\\)])*)\) Tj/g)]
  .map((m) => ({ font: m[1]!, size: Number(m[2]), x: Number(m[3]), y: Number(m[4]), text: m[5]!.replace(/\\(\d{3}|.)/g, (_, code: string) => (code.length === 3 ? String.fromCharCode(parseInt(code, 8)) : code)) }))
const barsOn = (stream: string) => drawnOn(stream).filter(({ font, size, x }) => font === 'F4' && size === 11 && x === 48).map(({ text }) => text)

test('PDF: the number beside a file names the page where its bar is drawn, however its words break', () => {
  const word = (i: number) => 'abcdefghij'.repeat(6).slice(0, 45 + i % 16)
  const words = (count: number) => Array.from({ length: count }, (_, k) => word(k)).join(' ')
  const kinds = [
    files(12, (i) => [words(3 + i % 5), words(5 + i % 7)]),
    files(20, (i) => ['', words(1 + i % 9)]),
    files(9, () => [words(9), words(9)]),
  ]
  const pointers = files(14, () => ['a', 'b'])
  for (const e of pointers.evidence) e.pointer = `/${'p'.repeat(1200)}`
  let later = 0
  for (const value of [...kinds, pointers]) {
    const bytes = exportPdf(value)
    const streams = pageStreams(bytes)
    const { links } = pdfLinks(bytes)
    const lists = streams.flatMap((stream, page) => drawnOn(stream).filter(({ font, size }) => font === 'F3' && size === 10.4).map((entry) => ({ ...entry, page })))
    const paths = [...new Set(value.evidence.map((e) => e.path))]
    assert.deepEqual(lists.map(({ text }) => text), paths)
    for (const { text, y, page } of lists) {
      const number = drawnOn(streams[page]!).find((entry) => entry.font === 'F4' && entry.size === 11 && entry.x > 500 && Math.abs(entry.y - y) < 2)!
      const first = streams.findIndex((stream) => barsOn(stream).includes(text)) + 1
      assert.equal(Number(number.text), first, text)
      assert.equal(links.find((link) => link.from === page + 1 && link.bottom < y && link.top > y)!.to, first, text)
      if (!pdfPages(bytes)[first - 1]!.some((line) => /EVIDENCE \d+ OF \d+$/.test(line))) later++
    }
  }
  assert.ok(later > 0, 'no file stood on the second sheet of its part')
})

test('files that look the same where they are shown keep their own page', () => {
  const value = files(2, () => ['line\n'.repeat(40), 'line\n'.repeat(40)])
  value.evidence.forEach((e, i) => { e.path = i < 2 ? 'a\u202Eb' : 'a[U+202E]b' })
  assert.deepEqual(validateReport(value), [])
  assert.deepEqual([...exportHtml(value).matchAll(/href="#p(\d+)"><span>/g)].map((m) => m[1]), ['4', '6'])
})

test('the parts of a long file stay in order, base before head, and say that there are more', () => {
  const lines = (count: number) => Array.from({ length: count }, (_, i) => `line ${i}`).join('\n')
  const value = files(2, (i) => (i === 0 ? [lines(14), lines(12)] : [lines(45), lines(8)]))
  const { evidence } = buildPages(value)
  const parts = evidence.flatMap((part, page) => part.items.map((item) => ({ page, path: item.path, part: item.part, sides: item.chunks.map((chunk) => chunk.side) })))
  assert.deepEqual(parts, [
    { page: 0, path: 'source/file-0.txt', part: undefined, sides: ['Base', 'Head'] },
    { page: 1, path: 'source/file-1.txt', part: 'Part 1 of 2', sides: ['Base'] },
    { page: 2, path: 'source/file-1.txt', part: 'Part 2 of 2', sides: ['Head'] },
  ])
  const html = exportHtml(value)
  const pdf = pdfPages(exportPdf(value)).flat()
  for (const part of ['Part 1 of 2', 'Part 2 of 2']) assert.ok(html.includes(`<span>${part}</span></h3>`) && pdf.includes(part), part)
  // In reports of many sizes, no head comes before its base.
  for (let step = 1; step < 40; step++) {
    const order = buildPages(files(9, (i) => [lines(i * step % 50), lines(i * step * 7 % 47)])).evidence.flatMap((part) => part.items.flatMap((item) => item.chunks.map((chunk) => chunk.id)))
    for (let i = 0; i < 9; i++) assert.ok(order.indexOf(`ev-${i}-0`) < order.indexOf(`ev-${i}-1`))
  }
})

test('a very long title is not repeated in full on every page of evidence', () => {
  const value = files(2500, () => ['x', 'y'])
  value.findings[0]!.title = `${'w '.repeat(100_000)}END`
  const started = performance.now()
  const [html, pdf] = [exportHtml(value), exportPdf(value)]
  assert.ok(html.length < 5_000_000 && pdf.length < 12_000_000, `${html.length}, ${pdf.length}`)
  assert.ok(performance.now() - started < 6000) // it was 20 seconds
  assert.equal(html.split('w END').length - 1, 1)
  assert.equal(pdfText(pdf).split('w END').length - 1, 1)
})

test('the sentence over evidence speaks of a difference only where base and head are compared', () => {
  const notes = (value: Report) => [...new Set(buildPages(value).evidence.map(({ note }) => note))]
  const long = 'a line of text\n'.repeat(20)
  assert.deepEqual(notes(files(3, () => [long, long])), ['Each file is compared as a whole.'])
  assert.deepEqual(notes(files(3, () => [`${long}\u2026`, long])), ['Each file is compared as a whole. Excerpts may end before the first difference.'])
  const added = files(3, () => ['', `${long}\u2026`])
  added.evidence = added.evidence.filter((e) => e.release === added.releases!.head.release)
  added.findings[0]!.evidence = added.evidence.map((e) => e.id)
  assert.deepEqual(notes(added), ['Each file is cited as a whole. Excerpts may be shortened.'])
  for (const e of added.evidence) e.pointer = '/part'
  assert.deepEqual(notes(added), ['Only the values named here are cited. Excerpts may be shortened.'])
})

test('partial coverage without an open check points to the OWL runs of the mission record', () => {
  const value = report('v1/incomplete')
  for (const item of value.assessments!) item.status = 'assessed'
  assert.deepEqual(validateReport(value), [])
  for (const text of [htmlText(exportHtml(value)), pdfText(exportPdf(value))]) {
    assert.ok(squash(text).includes(squash('coverage is partial. See the OWL runs in the mission record.')))
    assert.ok(!squash(text).includes(squash('agent runs below')))
  }
  assert.match(exportMarkdown(value), /See the agent runs below/)
})

test('without a list of releases, a release and a pointer cannot be taken for each other', () => {
  const draw = (release: string, pointer: string) => {
    const value = seed()
    value.evidence = [{ id: 'e', path: 'f', release, pointer }]
    value.findings = [{ ...value.findings[0]!, evidence: ['e'] }]
    delete value.releases
    assert.deepEqual(validateReport(value), [])
    const lines = pageStreams(exportPdf(value)).flatMap((stream) => drawnOn(stream).filter(({ size }) => size === 9.5))
    return { pdf: lines.map(({ font, text }) => `${font} ${text}`).join('|'), html: exportHtml(value).split('class="chunk"')[1]!.split('</div></div>')[0]! }
  }
  const [a, b] = [draw('1.0 beta', '/x'), draw('1.0', 'beta /x')]
  assert.match(a.pdf, /F4 release \|F3 1\.0 beta\|F4 pointer \|F3 \/x/)
  assert.match(b.pdf, /F4 release \|F3 1\.0\|F4 pointer \|F3 beta \/x/)
  assert.match(a.html, /<span class="label">release<\/span> <code><bdi>1\.0 beta<\/bdi><\/code> <span class="label">pointer<\/span> <code><bdi>\/x</)
  // Long ones stand on lines of their own, each with its word.
  const long = draw('r'.repeat(200), '/p'.repeat(100)).pdf
  assert.match(long, /F4 release \|F3 r{79}\|F3 r{79}\|F3 r{42}\|F4 pointer \|F3 (?:\/p){39}\//)
})

test('PDF: a last page with only a little on it is avoided where a closer layout fits', () => {
  // The number of checks at which the page gets full differs, so this goes through many.
  for (let count = 5; count < 40; count++) {
    const value = report('v1/incomplete')
    const agents = ['SENTINEL', 'CORTEX', 'ORIGIN', 'MIRROR', 'NEXUS', 'DELTA'] as const
    value.assessments = [...value.assessments!, ...Array.from({ length: count }, (_, i) => ({ id: `more.${i}`, agent: agents[i % 6]!, check: `Check ${i}`, status: 'assessed' as const, reason: 'It was compared.' }))]
    const streams = pageStreams(exportPdf(value)).filter((stream) => stream.includes('ASSESSMENT LOG'))
    const lowest = (stream: string) => Math.min(...drawnOn(stream.split('\n/Top Do\n')[0]!).map(({ y }) => y))
    if (streams.length > 1) assert.ok(lowest(streams.at(-1)!) < 547, `${count} checks: the last page ends at ${lowest(streams.at(-1)!)}`)
    for (let i = 0; i < count; i++) assert.equal(streams.join('').split(`(more.${i})`).length, 2)
  }
})

test('PDF: a page overleaf says what it continues', () => {
  const value = files(90)
  value.assessments = [...value.assessments!, ...Array.from({ length: 30 }, (_, i) => ({ id: `more.${i}`, agent: 'NEXUS' as const, check: `Check ${i}`, status: 'not_assessed' as const, reason: 'No input.' }))]
  value.evidence[0]!.excerpt = 'word\n'.repeat(120)
  const labels = pdfPages(exportPdf(value)).slice(1).map((lines) => lines[0]!)
  assert.ok(labels.includes('01 / ASSESSMENT LOG / NEXUS / OWL-05 \u00b7 NOT ASSESSED, CONTINUED'), labels.join('\n'))
  assert.ok(labels.includes('02 / REVIEW PRIORITIES / F01 \u00b7 DELTA, CONTINUED'))
  assert.ok(labels.some((label) => /^03 \/ DELTA \u00b7 F01 \/ EVIDENCE 1 OF \d+ \/ source\/file-0\.txt, CONTINUED$/.test(label)))
})

test('PDF: text is drawn in the order in which it is read', () => {
  const value = files(7)
  const pages = pdfPages(exportPdf(value))
  const follows = (page: string[], ...parts: RegExp[]) => {
    const at = page.findIndex((_, i) => parts.every((part, k) => part.test(page[i + k] ?? '')))
    assert.ok(at >= 0, `${parts.join(', ')} in ${page.join('|')}`)
  }
  assert.match(pages[1]![0]!, /^01 \/ ASSESSMENT LOG$/)
  const open = value.assessments!.find((a) => a.status === 'not_assessed')!
  follows(pages[1]!, new RegExp(`^${open.agent} / OWL-0\\d \u00b7 $`), /^Not assessed$/, new RegExp(`^${open.check}$`), new RegExp(`^${open.id}$`))
  follows(pages[2]!, /^source\/file-0\.txt$/, /^04$/, /^source\/file-1\.txt$/, /^04$/)
  follows(pages.at(-1)!, /^[A-Z]+ \(OWL-0\d\) \/ v/, /^(completed|incomplete)$/)
  follows(pages[0]!, /^7 files differ$/, /^03$/, /^They differ\.$/)
})

test('the cover keeps the end of a long name, with its version and commit', () => {
  const commit = 'ae1d8c1ca46f'
  const cases: [string, string[]][] = [
    ['main at 3ebe3598aec8', ['main at 3ebe3598aec8']],
    [`feature/withdrawal-queue-with-delays-and-limits-for-operators at ${commit}`, ['feature/withdrawal-queue-with-delay\u2026', `limits-for-operators at ${commit}`]],
    [`@example-studio/contracts@1.1.0-beta.13 at ${commit}`, ['@example-studio/contracts@', `1.1.0-beta.13 at ${commit}`]],
  ]
  for (const [name, lines] of cases) {
    const value = report('v1/incomplete')
    const { base, head } = value.releases!
    for (const e of value.evidence) e.release = e.release === base.release ? 'v1' : name
    base.release = 'v1'
    head.release = name
    value.evidence.push({ id: 'ev-source', path: 'snapshot', release: name, pointer: '/source', excerpt: 'example/name' })
    value.findings[0]!.evidence.push('ev-source')
    assert.deepEqual(validateReport(value), [])
    assert.deepEqual(buildPages(value).names, [['example/name'], lines, ['compared with v1']])
    const cover = pdfPages(exportPdf(value))[0]!
    for (const line of lines) assert.ok(cover.includes(line), line)
    assert.ok(exportHtml(value).includes(`<code dir="auto">${lines.join('\n')}</code>`))
  }
  // Every length: at most the lines there is room for, nothing lost if nothing is marked as left out.
  for (let length = 1; length < 300; length++) {
    const value = report('v1/incomplete')
    const name = `${'ab c/d-e@'.repeat(40).slice(0, length - 1)}Z`
    for (const e of value.evidence) if (e.release === value.releases!.base.release) e.release = name
    value.releases!.base.release = name
    const lines = buildPages(value).names.at(-1)!
    assert.ok(lines.length <= 3 && lines.every((line) => line.length <= 36), lines.join('|'))
    const text = lines.join('').replace(/^compared with ?/, '')
    assert.ok(text === name || (text.includes('\u2026') && text.endsWith(name.slice(-36))), lines.join('|'))
  }
})

test('the cover shows whole sentences or none', () => {
  const first = 'The first sentence is short.'
  const second = `The second one is so long that ${'it needs many more words and '.repeat(12)}ends here.`
  const value = files(1)
  const covers = () => [htmlText(exportHtml(value).split('</section>')[0]!), pdfPages(exportPdf(value))[0]!.join(' ')]
  Object.assign(value.findings[0]!, { detail: `${first} ${second}`, recommendation: `${first} ${second}` })
  for (const cover of covers()) {
    assert.equal(cover.split(first).length - 1, 2)
    assert.ok(!cover.includes('The second one'))
  }
  Object.assign(value.findings[0]!, { detail: second, recommendation: second })
  for (const cover of covers()) assert.ok(!cover.includes('The second one') && cover.includes('The recommended action stands under Findings.'))
})

test('findings stand in the order of their impact, on the cover and on their pages', () => {
  const value = report('v1/complete')
  const order = ['info', 'high', 'low', 'medium'] as const
  value.findings = value.findings.map((f, i) => ({ ...f, title: `Title ${i}`, impact: order[i] ?? 'info' }))
  const expected = value.findings.map((_, i) => i).sort((a, b) => ['high', 'medium', 'low', 'info'].indexOf(value.findings[a]!.impact!) - ['high', 'medium', 'low', 'info'].indexOf(value.findings[b]!.impact!) || a - b)
  assert.deepEqual(buildPages(value).findings.map(({ label, title }) => `${label} ${title}`), expected.map((i, at) => `F0${at + 1} Title ${i}`))
  assert.deepEqual([...exportHtml(value).matchAll(/<article id="f(\d)"[\s\S]*?<h3 dir="auto">([^<]+)</g)].map((m) => `F0${m[1]} ${m[2]}`), expected.map((i, at) => `F0${at + 1} Title ${i}`))
})

test('PDF: the four numbers have one size as long as they fit', () => {
  for (const [value, sizes] of [[report('v1/complete'), [25, 25, 25, 25]], [report('v1/incomplete'), [25, 25, 25, 25]], [seed(), [25, 23, 25, 23]]] as const) {
    assert.deepEqual(drawnOn(pageStreams(exportPdf(value))[0]!).filter(({ y }) => y === 480).map(({ size }) => size), sizes)
  }
})

test('the cover says what its steps are', () => {
  const [one, two] = [report('v1/incomplete'), report('v1/incomplete')]
  one.assessments!.find((a) => a.status === 'not_assessed')!.status = 'assessed'
  for (const [value, sentence] of [[one, '1 check was not assessed. Check coverage gives the reason.'], [two, '2 checks were not assessed. Check coverage gives the reason for each.']] as const) {
    for (const text of [htmlText(exportHtml(value).split('</section>')[0]!), pdfPages(exportPdf(value))[0]!.join(' ')]) {
      assert.match(text.replace(/\s+/g, ' '), /WHAT TO DO NEXT 01 \/ ACTION FOR F01 /i)
      assert.ok(text.includes(sentence), sentence)
    }
  }
})

test('HTML: each page has headings that say where one is, without a missing level', () => {
  for (const value of [files(7, (i) => ['line\n'.repeat(20 + i), 'line\n'.repeat(20)]), scenarios(), report('v1/complete')]) {
    const headings = [...exportHtml(value).matchAll(/<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/g)].map((m) => ({ level: Number(m[1]), text: m[2]!.replace(/<[^>]+>/g, '') }))
    headings.forEach(({ level, text }, i) => assert.ok(level <= (headings[i - 1]?.level ?? 0) + 1, text))
    const parts = headings.filter(({ level }) => level === 2).map(({ text }) => text)
    assert.equal(new Set(parts).size, parts.length)
    for (const { items } of buildPages(value).evidence) for (const { path } of items) assert.ok(headings.some(({ level, text }) => level === 3 && text.startsWith(path)), path)
  }
})

test('HTML: the style keeps long words, wide names and printed sheets in order', () => {
  // Measured in a browser. This only holds the rules that did it.
  const style = /<style>([\s\S]*?)<\/style>/.exec(exportHtml(report('v1/complete')))![1]!
  assert.match(style, /\.cover strong \{[^}]*min-width: 0; overflow-wrap: anywhere;/)
  assert.match(style, /\.hero \{ min-height: 284px;/)
  assert.match(style, /footer span:last-child \{ flex: 0 1 auto;/)
  const print = style.split('@media print')[1]!
  for (const rule of [/section header \{ break-inside: avoid; display: table-header-group; \}/, /section footer \{ break-inside: avoid; display: table-footer-group; position: static; \}/, /article > code[^{]*\{ break-after: avoid; \}/, /article\.whole \{ break-inside: avoid; \}/]) assert.match(print, rule)
})

test('large reports stay complete', () => {
  const value = report('v1/incomplete')
  const { release } = value.releases!.head
  value.evidence = Array.from({ length: 5000 }, (_, i) => ({ id: `ev-n${i}x`, path: `source/n${i}x.txt`, release, pointer: '', excerpt: `value n${i}x` }))
  value.findings = Array.from({ length: 1000 }, (_, i) => ({ ...value.findings[0]!, id: `finding.n${i}x`, title: `Title n${i}x`, evidence: value.evidence.slice(i * 5, i * 5 + 5).map((e) => e.id) }))
  const pdf = new Set(pdfPages(exportPdf(value)).flat())
  const html = exportHtml(value)
  const found = new Set(html.match(/ev-n\d+x|finding\.n\d+x|value n\d+x/g))
  for (const e of value.evidence) assert.ok(pdf.has(e.id) && pdf.has(e.path) && pdf.has(e.excerpt!) && found.has(e.id) && found.has(e.excerpt!), e.id)
  for (const f of value.findings) assert.ok(pdf.has(f.id) && pdf.has(f.title) && found.has(f.id), f.id)
})

test('the picture is one small JPEG, the same in both files', () => {
  const jpeg = Buffer.from(PICTURE.base64, 'base64')
  assert.ok(jpeg.length < 90_000)
  assert.deepEqual([...jpeg.subarray(0, 3), ...jpeg.subarray(-2)], [0xff, 0xd8, 0xff, 0xff, 0xd9])
  const value = report('v1/complete')
  assert.equal(exportHtml(value).split(PICTURE.base64).length - 1, 1)
  const encoded = /\/Filter \[\/ASCII85Decode \/DCTDecode\] \/Length \d+ >>\nstream\n([\s\S]*?)~>\nendstream/.exec(latin1(exportPdf(value)))![1]!.replaceAll('z', '!!!!!')
  const bytes: number[] = []
  for (let i = 0; i < encoded.length; i += 5) {
    const group = encoded.slice(i, i + 5)
    const number = [...group.padEnd(5, 'u')].reduce((sum, char) => sum * 85 + char.charCodeAt(0) - 33, 0)
    bytes.push(...[24, 16, 8, 0].slice(0, group.length - 1).map((shift) => Math.floor(number / 2 ** shift) % 256))
  }
  assert.ok(Buffer.from(bytes).equals(jpeg))
})

test('the Markdown of the examples did not change with the look of the others', () => {
  const digest = (value: Report) => digestHex(new TextEncoder().encode(exportMarkdown(value)))
  assert.equal(digest(seed()), 'fe205253b964b35a166f09c2cfd4b47608624518d6f07614d7eb2d7ba734154d')
  assert.equal(digest(report('v1/complete')), '0660e1856bd60dfdc0e51cf174cb48743edfc9e571ee10af52899e6c80fcbc62')
  assert.equal(digest(report('v1/incomplete')), '2fcecf6ae581320c5007c99c27127bcb25d64ca8c1b6a1f007cce8fa007bdc63')
})

function pdfFile(t: TestContext, bytes: Uint8Array): string {
  const folder = mkdtempSync(join(tmpdir(), 'argyne-core-'))
  t.after(() => rmSync(folder, { recursive: true }))
  const file = join(folder, 'report.pdf')
  writeFileSync(file, bytes)
  return file
}
const poppler = spawnSync('pdftotext', ['-v']).status === 0
test('PDF: independent readers read and draw every kind without a warning, and no words overlap', { skip: poppler ? false : 'pdftotext is not installed' }, (t) => {
  for (const [kind, make] of Object.entries(KINDS)) {
    const file = pdfFile(t, exportPdf(make()))
    const drawn = spawnSync('pdftoppm', ['-r', '10', file, join(file, '..', 'page')], { encoding: 'utf8' })
    assert.equal(drawn.stderr, '', kind)
    assert.equal(drawn.status, 0, kind)
    const run = spawnSync('pdftotext', ['-bbox', file, '-'], { encoding: 'utf8' })
    assert.equal(run.stderr, '', kind)
    for (const [n, page] of run.stdout.split('<page ').slice(1).entries()) {
      const words = [...page.matchAll(/xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</g)].map((m) => {
        const [left, top, right, bottom] = m.slice(1, 5).map(Number) as [number, number, number, number]
        // Only the middle of each line: a font reserves more height than its letters take.
        const third = (bottom - top) / 3
        return { left, right, top: top + third, bottom: bottom - third, text: m[5]! }
      }).sort((a, b) => a.top - b.top)
      words.forEach((a, i) => {
        assert.ok(a.left >= 32 && a.right <= 560 && a.top > 20 && a.bottom < 842, `${kind}, page ${n + 1}: ${a.text}`)
        for (let k = i + 1; k < words.length && words[k]!.top < a.bottom; k++) {
          const b = words[k]!
          assert.ok(b.left >= a.right - 0.5 || a.left >= b.right - 0.5, `${kind}, page ${n + 1}: ${a.text} and ${b.text}`)
        }
      })
    }
  }
})
