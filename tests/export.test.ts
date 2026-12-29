import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { ArgyneValidationError, canonicalBytes, digestHex, exportHtml, exportMarkdown, exportPdf, type Report } from '../src/index.ts'
import { SETS, digestIn, jsonOf, report } from './support/fixtures.ts'
import { latin1, pdfPages, pdfText } from './support/pdf.ts'

const HOSTILE = `<script>alert(1)</script><img src=x onerror=alert(1)> "'& [x](javascript:alert(1)) ![i](http://evil.example/i) \`code\` **bold** <!-- --> | # $x$ @someone www.evil.example _www.evil.example a_www.evil.example WWW.evil.example`

function withText(text: string): Report {
  const value = report('v1/incomplete')
  value.findings[0]!.title = text
  value.findings[0]!.detail = text
  value.findings[0]!.recommendation = text
  value.evidence[0]!.path = text
  value.evidence[0]!.pointer = text
  value.evidence[0]!.excerpt = text
  value.assessments![1]!.check = text
  value.assessments![1]!.reason = text
  value.agents![0]!.version = text
  value.agents![0]!.scope = text
  value.scenarios = [{ role: text, action: text, expected: false, observed: true }]
  return value
}

const squash = (text: string) => text.replace(/\s+/g, '')

/** Reads the cross-reference table and checks that every entry points at its object. */
function checkPdfStructure(bytes: Uint8Array): void {
  const text = latin1(bytes)
  assert.match(text, /^%PDF-1\.4\n/)
  assert.match(text, /^[\x0a\x20-\x7e]*$/)
  const start = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1])
  const table = /^xref\n0 (\d+)\n0000000000 65535 f \n((?:\d{10} 00000 n \n)+)trailer/.exec(text.slice(start))!
  const offsets = table[2]!.trimEnd().split('\n').map((line) => Number(line.slice(0, 10)))
  assert.equal(offsets.length, Number(table[1]) - 1)
  offsets.forEach((offset, i) => assert.ok(text.startsWith(`${i + 1} 0 obj\n`, offset), `object ${i + 1}`))
  for (const stream of text.matchAll(/\/Length (\d+) >>\nstream\n([\s\S]*?)\nendstream/g)) {
    assert.equal(stream[2]!.length, Number(stream[1]))
  }
}

/** An example as a report of real checks, whose own texts do not speak of a simulation. */
const withoutTheWord = (set: (typeof SETS)[number]): Report =>
  ({ ...JSON.parse(JSON.stringify({ ...report(set), simulation: undefined }).replace(/simulat\w*|locally/gi, 'x')), simulation: false })

const readable = {
  html: (r: Report) => exportHtml(r).replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'),
  markdown: (r: Report) => exportMarkdown(r).replace(/\\(.|\n)/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#64;/g, '@').replace(/&amp;/g, '&'),
  pdf: (r: Report) => pdfText(exportPdf(r)),
}

for (const [format, read] of Object.entries(readable)) {
  test(`${format}: every fact in the examples appears, along with the simulation notice`, () => {
    for (const set of SETS) {
      const value = report(set)
      const text = squash(read(value))
      const expected = [
        'SIMULATED RESULT', 'It is not a production result.', value.missionId, value.service, digestIn(`${set}/report.sha256`),
        value.releases!.base.digest, value.releases!.head.digest,
        ...value.findings.flatMap((f) => [f.id, f.title, f.detail!, f.recommendation!]),
        ...value.evidence.flatMap((e) => [e.id, e.path, e.pointer!, e.excerpt!]),
        ...value.assessments!.flatMap((a) => [a.id, a.check, a.reason!]),
        ...value.agents!.flatMap((a) => [a.callsign, a.scope, a.version]),
      ]
      for (const item of expected) assert.ok(text.includes(squash(item)), `${set}: ${item}`)
      // Labels can be in capitals. HTML and PDF name the two levels in one line, Markdown in a list.
      for (const f of value.findings) {
        const levels = format === 'markdown' ? `**Impact:** ${f.impact}- **Confidence:** ${f.confidence}` : `${f.impact}${f.impact === 'info' ? '' : ' impact'} / ${f.confidence} confidence`
        assert.ok(text.toLowerCase().includes(squash(levels).toLowerCase()), `${set}: ${levels}`)
      }
    }
  })

  test(`${format}: coverage and each check not assessed are stated`, () => {
    const partial = squash(read(report('v1/incomplete')))
    assert.match(partial, /CoveragePartial|\*\*Coverage:\*\*Partial/i)
    assert.ok(partial.includes(squash('2 checks could not be assessed')))
    const complete = squash(read(report('v1/complete')))
    assert.ok(complete.includes(squash('Complete for the checks listed')))
    assert.ok(!complete.includes(squash('could not be assessed')))
    const seed = squash(read(jsonOf('seed/report.json') as Report))
    assert.ok(seed.includes(squash('does not list which checks were not assessed')))
  })

  test(`${format}: no findings is never presented as a safe result`, () => {
    const text = read({ ...report('v1/complete'), findings: [], evidence: [] })
    assert.ok(squash(text).includes(squash('No findings were recorded. That only covers the checks listed')))
    assert.doesNotMatch(text, /\bis (safe|secure)\b|\bno (issues|problems|vulnerabilities)\b|\bpassed\b|\bcertified\b/i)
  })

  test(`${format}: a report of real rule checks says so instead, and keeps every limit`, () => {
    for (const set of SETS) {
      const [real, simulated] = [false, true].map((simulation) => squash(read({ ...report(set), simulation }))) as [string, string]
      assert.ok(real.includes(squash('Fixed rule checks of the files that were supplied.')), set)
      assert.ok(!simulated.includes(squash('Fixed rule checks')), set)
      for (const text of [real, simulated]) assert.doesNotMatch(text, /professional ?audit|certification/i, set)
      assert.doesNotMatch(squash(read(withoutTheWord(set))), /simulat|production ?result|locally/i, set)
      for (const limit of ['What this report does not show', 'This report describes only the checks it lists, on the inputs that were supplied.', 'It does not show who issued the report.']) {
        assert.ok(real.includes(squash(limit)), limit)
      }
    }
  })

  test(`${format}: hidden and direction-changing characters are made visible`, () => {
    const text = read(withText('safe\u202Eexe.txt\u0000\u200B\u{E0041}\u001B[31m'))
    for (const mark of ['[U+202E]', '[U+0000]', '[U+200B]', '[U+E0041]', '[U+001B]']) assert.ok(squash(text).includes(mark), mark)
    assert.doesNotMatch(text, /[\u0000\u001B\u200B\u202E]/)
  })
}

test('the title of a file says "Simulated" only for a simulated report', () => {
  for (const [simulation, title] of [[true, 'Simulated ARGYNE report '], [false, 'ARGYNE report ']] as const) {
    const value = { ...report('v1/complete'), simulation }
    assert.ok(exportHtml(value).includes(`<title>${title}${value.missionId}</title>`))
    assert.ok(Buffer.from(exportPdf(value)).toString('latin1').includes(`/Title (${title}${value.missionId})`))
  }
})

test('exports are deterministic and do not depend on key order', () => {
  const value = report('v1/incomplete')
  const reordered = Object.fromEntries(Object.entries(value).reverse()) as unknown as Report
  assert.equal(exportHtml(value), exportHtml(reordered))
  assert.equal(exportMarkdown(value), exportMarkdown(reordered))
  assert.equal(digestHex(exportPdf(value)), digestHex(exportPdf(reordered)))
})

test('exports follow the report, not the fixture', () => {
  const value = report('v1/complete')
  value.findings[0]!.title = 'An entirely different observation'
  for (const read of Object.values(readable)) assert.ok(squash(read(value)).includes('Anentirelydifferentobservation'))
})

test('exports refuse an invalid report', () => {
  for (const run of [exportHtml, exportMarkdown, exportPdf]) {
    assert.throws(() => run({ ...report('v1/complete'), coverage: 'partial' }), ArgyneValidationError)
  }
})

test('HTML: input cannot create elements, attributes or entities', () => {
  const tags = (html: string) => [...html.matchAll(/<\/?[a-z][^>]*>/gi)].map((m) => m[0])
  const plain = withText('plain')
  assert.deepEqual(tags(exportHtml(withText(HOSTILE))), tags(exportHtml(plain)))
  const html = exportHtml(withText(HOSTILE))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(html.includes(`content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"`))
  assert.doesNotMatch(html, /<script|<img|<link|<iframe/i)
  // Its links lead to its own parts, and its one picture is in the file.
  for (const [tag] of html.matchAll(/<a [^>]*>/g)) assert.match(tag, /^<a (?:class="\w+" )?href="#[pf]\d+">$/)
  assert.deepEqual([...html.matchAll(/url\((.{0,23})/g)].map((m) => m[1]), ['data:image/jpeg;base64,'])
  assert.ok(exportHtml(withText('&lt;b&gt;')).includes('&amp;lt;b&amp;gt;'))
})

test('Markdown: input cannot create markup, links or new blocks', () => {
  const markdown = exportMarkdown(withText(`${HOSTILE}\n# heading\n- item\n1. item\n===\n---\n> quote\n    code\n\n\`\`\`\nfence`))
  assert.doesNotMatch(markdown.replaceAll('<!-- -->', ''), /<|(^|[^\\])[`$|]|javascript:|http:|www\.evil|@/im)
  for (const line of ['\\# heading', '\\- item', '1\\. item', '\\===', '\\---', '&gt; quote', '&nbsp;&nbsp;&nbsp;&nbsp;code', '\\`\\`\\`']) {
    assert.ok(markdown.includes(`\\\n  ${line}`), line)
  }
  // Every heading line still belongs to the document itself.
  const headings = (text: string) => text.split('\n').filter((line) => /^\s*#{1,6} /.test(line)).length
  assert.equal(headings(markdown), headings(exportMarkdown(withText('plain'))))
})

test('PDF: structure is valid for short, long and awkward reports', () => {
  const long = report('v1/complete')
  long.findings[0]!.detail = 'Long text. '.repeat(3000)
  long.findings[1]!.title = 'x'.repeat(5000)
  for (const value of [jsonOf('seed/report.json') as Report, report('v1/complete'), withText(HOSTILE), withText('(\\) endstream endobj \\'), long]) {
    checkPdfStructure(exportPdf(value))
  }
})

test('PDF: long reports are paginated, numbered and complete, and nothing leaves the page', () => {
  const value = report('v1/complete')
  value.findings[0]!.detail = Array.from({ length: 400 }, (_, i) => `sentence-${i}`).join(' and then ')
  value.findings[0]!.evidence = value.evidence.map((e) => e.id)
  value.evidence[0]!.excerpt = '¤'.repeat(2000)
  const bytes = exportPdf(value)
  const pages = pdfPages(bytes)
  assert.ok(pages.length > 5)
  const two = (number: number) => String(number).padStart(2, '0')
  const footer = (i: number) => `COMPLETE COVERAGE / ${two(i + 1)} \u2014 ${two(pages.length)}`
  pages.forEach((lines, i) => assert.deepEqual(lines.slice(-2), [value.missionId, `SIMULATED RESULT / ${footer(i)}`]))
  // The notice of a simulated report takes room on the cover only.
  const real = exportPdf({ ...value, simulation: false })
  checkPdfStructure(real)
  const realPages = pdfPages(real)
  assert.equal(realPages.length, pages.length)
  realPages.forEach((lines, i) => assert.deepEqual(lines.slice(-2), [value.missionId, footer(i)]))

  const text = pdfText(bytes)
  for (let i = 0; i < 400; i++) assert.match(text, new RegExp(`\\bsentence-${i}\\b`))
  // Three findings cite this evidence, so its excerpt appears three times.
  assert.equal(text.match(/¤/g)!.length, 6000)
  const places = [...latin1(bytes).matchAll(/Tf ([\d.]+) ([\d.]+) Td/g)]
  assert.ok(places.length > 400)
  for (const [, x, y] of places) assert.ok(Number(x) >= 33 && Number(x) < 559 && Number(y) >= 14 && Number(y) <= 820, `${x},${y}`)
})

test('PDF: Western European text is drawn as written', () => {
  const sample = 'Zoë – “Ærøskøbing” costs €5… ½ naïve ŠŽ™'
  assert.ok(pdfText(exportPdf(withText(sample))).includes(sample))
  assert.ok(!pdfText(exportPdf(withText(sample))).includes('This PDF cannot draw'))
})

test('PDF: characters it cannot draw are printed as code points, counted and explained', () => {
  const value = report('v1/complete')
  value.findings[0]!.title = '中文 title 🦉'
  value.findings[0]!.detail = 'עברית'
  value.findings[0]!.recommendation = 'cafe\u0301'
  const text = pdfText(exportPdf(value))
  assert.ok(squash(text).includes(squash('[U+4E2D U+6587] title [U+1F989]')))
  assert.ok(squash(text).includes(squash('[U+05E2 U+05D1 U+05E8 U+05D9 U+05EA]')))
  assert.ok(squash(text).includes(squash('This PDF cannot draw 9 characters used in the report')))
  assert.ok(text.includes('cafe[U+0301]'))
  for (const read of [exportHtml, exportMarkdown]) assert.ok(read(value).includes('中文 title 🦉'))
})

function pdfFile(t: TestContext, bytes: Uint8Array): string {
  const folder = mkdtempSync(join(tmpdir(), 'argyne-core-'))
  t.after(() => rmSync(folder, { recursive: true }))
  const file = join(folder, 'report.pdf')
  writeFileSync(file, bytes)
  return file
}

const poppler = spawnSync('pdftotext', ['-v']).status === 0
test('PDF: an independent reader extracts the same text', { skip: poppler ? false : 'pdftotext is not installed' }, (t) => {
  const value = withText(HOSTILE)
  const run = spawnSync('pdftotext', ['-raw', pdfFile(t, exportPdf(value)), '-'], { encoding: 'utf8' })
  assert.equal(run.status, 0)
  assert.equal(run.stderr, '')
  assert.ok(squash(run.stdout).includes(squash(HOSTILE)))
  assert.ok(squash(run.stdout).includes(digestHex(canonicalBytes(value))))
})

test('PDF: an independent reader places every word inside the margins', { skip: poppler ? false : 'pdftotext is not installed' }, (t) => {
  const value = withText(`${'WMW'.repeat(300)} ${'il.'.repeat(300)} ${'words of text '.repeat(100)} ${'Ææœ€'.repeat(100)} 中文${'🦉'.repeat(50)}`)
  const run = spawnSync('pdftotext', ['-bbox', pdfFile(t, exportPdf(value)), '-'], { encoding: 'utf8' })
  assert.equal(run.status, 0)
  const words = [...run.stdout.matchAll(/xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)"/g)].map((m) => m.slice(1).map(Number))
  assert.ok(words.length > 200)
  for (const [left, top, right, bottom] of words) assert.ok(left! >= 32 && top! >= 20 && right! <= 560 && bottom! <= 830, `${left},${top},${right},${bottom}`)
})

/** The one hidden-character set, written out here independently of the source. Ranges are inclusive. */
const HIDDEN: [number, number][] = [
  [0x00, 0x08], [0x0b, 0x1f], [0x7f, 0x9f], [0xad, 0xad], [0x34f, 0x34f], [0x61c, 0x61c], [0x115f, 0x1160], [0x17b4, 0x17b5],
  [0x180b, 0x180e], [0x200b, 0x200b], [0x200e, 0x200f], [0x2028, 0x202e], [0x2060, 0x2069], [0x2800, 0x2800], [0x3164, 0x3164],
  [0xfeff, 0xfeff], [0xffa0, 0xffa0], [0xfff9, 0xfffb], [0xe0000, 0xe007f], [0xe0100, 0xe01ef],
]
const isHidden = (code: number) => HIDDEN.some(([from, to]) => code >= from && code <= to)

test('HTML and Markdown mark exactly the hidden characters, across every code point', () => {
  // Each code point sits between two digits of its own line, so one report can hold them all.
  const codes = Array.from({ length: 0x110000 }, (_, code) => code).filter((code) => code !== 0x0a && (code < 0xd800 || code > 0xdfff))
  const value = report('v1/complete')
  value.findings[0]!.detail = codes.map((code) => `<${code.toString(36)}=${String.fromCodePoint(code)}>`).join('\n')
  const html = exportHtml(value)
  const markdown = exportMarkdown(value)
  const read = (text: string) => {
    const seen = new Set<number>()
    for (const [, code, shown] of text.matchAll(/&lt;([0-9a-z]+)\\?=(?:<bdi>)?\\?\[U\+([0-9A-F]+)\\?\](?:<\/bdi>)?&gt;/g)) {
      assert.equal(parseInt(code!, 36), parseInt(shown!, 16))
      seen.add(parseInt(code!, 36))
    }
    return [...seen].sort((a, b) => a - b)
  }
  const expected = codes.filter(isHidden)
  assert.deepEqual(read(html), expected)
  assert.deepEqual(read(markdown), expected)
  assert.doesNotMatch(html + markdown, /[\u200E\u200F\u061C\u3164\u2800]/)
})

test('the PDF marks every hidden character too', () => {
  const value = report('v1/complete')
  const codes = HIDDEN.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => from + i))
  value.findings[0]!.detail = codes.map((code) => `x${String.fromCodePoint(code)}`).join('')
  const text = squash(pdfPages(exportPdf(value), 'body').flat().join('')) // without the labels and footers
  assert.ok(text.includes(codes.map((code) => `x[U+${code.toString(16).toUpperCase().padStart(4, '0')}]`).join('')))
})

test('real right-to-left text, joiners and emoji keep their characters', () => {
  const sample = 'שלום 1.4.0 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645 👩\u200D💻 ❤\uFE0F'
  const value = report('v1/complete')
  value.findings[0]!.detail = sample
  assert.ok(exportHtml(value).includes(`<p dir="auto">${sample}</p>`))
  assert.ok(exportMarkdown(value).includes(sample))
})

test('a title made only of a blank filler is not exported as an empty heading', () => {
  const value = report('v1/complete')
  value.findings[0]!.title = '\u3164'
  assert.ok(exportHtml(value).includes('<h3 dir="auto"><bdi>[U+3164]</bdi></h3>'))
})

test('HTML: a marked character does not change the direction of the text around it', () => {
  // A browser skips <bdi> when it works out dir="auto", so Hebrew stays right to left and numbers left to right.
  const value = report('v1/complete')
  value.findings[0]!.detail = '\u200F1.4.0 → 1.5.0'
  value.findings[1]!.detail = '\u200Fשלום 1.4.0'
  const html = exportHtml(value)
  assert.ok(html.includes('<p dir="auto"><bdi>[U+200F]</bdi>1.4.0 → 1.5.0</p>'))
  assert.ok(html.includes('<p dir="auto"><bdi>[U+200F]</bdi>שלום 1.4.0</p>'))
})

for (const [format, read] of Object.entries(readable)) {
  test(`${format}: scenarios the report did not compare carry no verdict`, () => {
    const value = report('v1/incomplete')
    value.scenarios = [
      { role: 'reader', action: 'view', expected: true, observed: true },
      { role: 'reader', action: 'approve', expected: false, observed: true },
    ]
    const compared = squash(read(value))
    assert.ok(compared.includes('Asexpected') && compared.includes('MISMATCH'))
    assert.ok(!compared.includes(squash('Supplied, not compared')))

    const record = { id: 'mission.scenarios', agent: 'SENTINEL', check: 'Compare scenarios', reason: 'This service does not compare them.' } as const
    value.assessments!.push({ ...record, status: 'not_assessed' })
    const text = squash(read(value))
    assert.equal(text.split(squash('Supplied, not compared')).length - 1, 2)
    assert.doesNotMatch(text, /asexpected|mismatch/i)
    for (const shown of ['allowed', 'refused', 'approve']) assert.ok(text.includes(shown))

    value.assessments!.pop()
    value.assessments!.push({ ...record, status: 'assessed' })
    assert.ok(squash(read(value)).includes('MISMATCH'))
  })
}

/** Exactly as wide as the value column, although its word widths add up to slightly more in floating point. */
const EXACT_FIT = 'omraotcaoc iotao iimriaa mrcrissr rr smtt csimcioc ma mc r.mrosim mrrmct mrsamam'

test('PDF: a path exactly one line wide stays on one line, with every space', () => {
  const value = report('v1/complete')
  value.evidence[0]!.path = EXACT_FIT
  assert.ok(pdfPages(exportPdf(value)).flat().includes(EXACT_FIT))
})

test('PDF: different evidence paths never look the same', () => {
  const long = 'folder name/'.repeat(8)
  const fill = 'x'.repeat(75) // one line of the dark bar over a file
  const inline = 'x'.repeat(87) // one line of evidence under its finding
  const paths = [
    'Keys.json', '\u212Aeys.json', '[U+212A]eys.json', '[U+005B]U+212A]eys.json', 'a;b', 'a\u037Eb', 'a`b', 'a\u1FEFb', '\u00C5', '\u212B', 'A\u030A',
    'é', 'e\u0301', 'a b', 'a  b', 'a\u00A0b', 'a\tb', 'a    b', 'a\nb', 'a\rb', 'a\r\nb', ' a b', 'a b ', 'a\u00ADb', 'a-b', 'a\u2010b', 'a\u2212b',
    '中文', '中 文', '[U+4E2D U+6587]', 'a\u200Db', 'a\u200Cb', 'ab', 'a\uFE0Fb',
    long, long.replace('name/folder', 'name/ folder'), `${long} `, long.replaceAll(' ', '\n'), long.replaceAll(' ', '\u00A0'),
    `${fill}y`, `${fill} y`, `${fill}  y`, `${fill}\ny`,
    inline, `${inline}y`, `${inline} y`, `${inline}  y`, `${inline.slice(1)} y`, `${inline.slice(1)}y`, `${inline.slice(1)}  y`,
    EXACT_FIT, EXACT_FIT.replace(' mrsamam', 'mrsamam'), EXACT_FIT.replace(' mrsamam', '  mrsamam'),
  ]
  const drawn = new Map<string, string>()
  for (const path of paths) {
    const value = report('v1/complete')
    value.evidence[0]!.path = path
    const text = latin1(exportPdf(value))
    // What a reader sees: every string and its position, apart from the digest and the character count.
    const seen = [...text.matchAll(/Tf ([\d.]+) [\d.]+ Td (\(.*\)) Tj/g)].map((m) => `${m[1]} ${m[2]!.replace(/[0-9a-f]{64}/, '')}`)
      .filter((line) => !/cannot draw|Page \d/.test(line)).join('\n')
    assert.equal(drawn.get(seen), undefined, `${JSON.stringify(path)} looks like ${JSON.stringify(drawn.get(seen))}`)
    drawn.set(seen, path)
  }
  assert.equal(new Set(paths).size, drawn.size)
})

const pandoc = spawnSync('pandoc', ['--version']).status === 0
test('Markdown: an independent GitHub-style reader finds no links', { skip: pandoc ? false : 'pandoc is not installed' }, () => {
  const text = '_www.evil.example/login a_www.evil.example *www.evil.example (WWW.evil.example http://evil.example _https://evil.example a@evil.example ftp://evil.example mailto:a@evil.example'
  const value = withText(text)
  value.evidence[0]!.release = value.releases!.head.release = text
  for (const item of value.evidence) if (item.release === '1.5.0') item.release = text
  const run = spawnSync('pandoc', ['-f', 'gfm', '-t', 'html'], { input: exportMarkdown(value), encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  assert.ok(run.stdout.includes('evil.example'))
  assert.deepEqual(run.stdout.match(/<a\s[^>]*>/g), null)
})

const SPACED = ['fee table.json', 'fee  table.json', 'fee   table.json', 'a.txt', 'a.txt ', 'a.txt  ', ' a.txt', '  a.txt', 'a\tb', 'a b', 'a \nb', 'a\n b', 'a\nb']

test('Markdown: paths, pointers and release names show every space a reader would lose', () => {
  const lines = (change: (value: Report) => void, label: string) => {
    const value = report('v1/complete')
    change(value)
    return exportMarkdown(value).split(`- **${label}:** `)[1]!.split('\n- ')[0]!.split('\n\n')[0]!
  }
  assert.equal(lines((r) => { r.evidence[0]!.path = 'fee table.json' }, 'Path'), 'fee table.json')
  assert.equal(lines((r) => { r.evidence[0]!.path = 'fee  table.json' }, 'Path'), 'fee \\[U+0020\\]table.json')
  assert.equal(lines((r) => { r.evidence[0]!.path = ' a.txt ' }, 'Path'), '\\[U+0020\\]a.txt\\[U+0020\\]')
  assert.equal(lines((r) => { r.evidence[0]!.pointer = '/a  b' }, 'Pointer'), '/a \\[U+0020\\]b')
  // Prose and excerpts are not exact values, so they stay as they were.
  assert.equal(lines((r) => { r.findings[0]!.detail = 'two  spaces ' }, 'Detail'), 'two  spaces ')
  assert.equal(lines((r) => { r.evidence[0]!.excerpt = '  indented' }, 'Excerpt'), '&nbsp;&nbsp;indented')
})

test('Markdown: an independent reader shows different spacing in paths differently', { skip: pandoc ? false : 'pandoc is not installed' }, () => {
  const seen = new Map<string, string>()
  for (const path of SPACED) {
    const value = report('v1/complete')
    value.evidence[0]!.path = path
    const run = spawnSync('pandoc', ['-f', 'gfm', '-t', 'html', '--wrap=none'], { input: exportMarkdown(value), encoding: 'utf8' })
    // As a browser would show it: line breaks kept, other white space collapsed.
    const shown = /<strong>Path:<\/strong>([\s\S]*?)<\/li>/.exec(run.stdout)![1]!.replace(/\s+/g, ' ').trim()
    assert.equal(seen.get(shown), undefined, `${JSON.stringify(path)} looks like ${JSON.stringify(seen.get(shown))}`)
    seen.set(shown, path)
  }
})
