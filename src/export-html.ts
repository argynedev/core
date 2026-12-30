import { DIGEST_LIMITS, fileTitle, LIMITS_TITLE } from './export-model.ts'
import { buildPages, LONG_ACTION, owlName, pageNumber, pageOnly, type Chunk, type FindingPart } from './export-pages.ts'
import { wrap, type FontName } from './export-pdf-text.ts'
import { PICTURE } from './export-picture.ts'
import { NAME } from './name.ts'
import type { TriedBadge } from './trial-part.ts'
import type { Report } from './types.ts'

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ENTITIES[char]!)

/** Marks are isolated, so that their Latin letters do not decide or disturb the direction of the text around them. */
const value = (text: string) => escape(text).replace(/\[U\+[0-9A-F]{4,6}\]/g, '<bdi>$&</bdi>')

/** The sizes are those of the PDF: a page is 800 by 1130 pixels, and a page of evidence holds the same. */
const STYLE = `
@page { size: 800px 1130px; margin: 0; }
:root { color-scheme: light; --mono: 'DejaVu Sans Mono', Menlo, Consolas, 'Liberation Mono', monospace; }
* { box-sizing: border-box; }
body { background: #030b13; color: #162a39; font: 16px/1.4 'Liberation Sans', Arial, Helvetica, sans-serif; margin: 0; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
h1, h2, h3, h4, p, pre, code, dd { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
nav { background: #102534; padding: 17px; position: sticky; text-align: center; top: 0; z-index: 2; }
nav a { color: #96f8cf; display: inline-block; font: 14px var(--mono); margin: 0 14px; text-decoration: none; }
a:hover { text-decoration: underline; }
section { background: #f6f9fa; margin: 0 auto 16px; max-width: 100%; min-height: 1130px; padding: 30px 48px 96px; position: relative; scroll-margin-top: 54px; width: 800px; }
article { scroll-margin-top: 64px; }
header div, footer div, .row { display: flex; gap: 6px 16px; justify-content: space-between; }
header { margin: -30px -48px 36px; }
header div { align-items: center; background: #081622; color: #f7fbff; height: 80px; padding: 0 48px; }
.row > :last-child { flex: none; max-width: 60%; }
.name { align-items: center; display: flex; font-size: 20px; font-weight: 700; gap: 13px; letter-spacing: 6px; }
.name::before { background: #96f8cf; clip-path: polygon(0 0, 23% 0, 49% 71%, 40% 97%, 0 0, 100% 0, 77% 0, 51% 71%, 60% 97%, 100% 0); content: ''; height: 18px; width: 50px; }
.kind { color: #96f8cf; font: 700 13px var(--mono); text-align: right; text-transform: uppercase; }
footer { bottom: 28px; font: 12px var(--mono); left: 48px; position: absolute; right: 48px; }
footer div { border-top: 1px solid #8299a5; padding-top: 14px; }
footer span { overflow-wrap: anywhere; }
footer span:last-child { flex: none; text-align: right; text-transform: uppercase; }
footer.long { bottom: 22px; font-size: 10px; }
.label { color: #07675e; font: 700 13px/1.4 var(--mono); text-transform: uppercase; }
.label.tag { color: #85500b; }
h2 { font-size: 43px; letter-spacing: -1px; line-height: 1.1; margin: 8px 0 14px; }
h2.long { font-size: 28px; letter-spacing: 0; }
.group { color: #07675e; font-size: 21px; margin: 24px 0 9px; }
.group::before, .mark { background: currentColor; clip-path: polygon(50% 0, 100% 100%, 0 100%); content: ''; display: inline-block; height: .62em; margin: 0 .3em 0 .1em; width: .66em; }
.label .mark { margin: 0 .6em 0 .2em; }
.tag { color: #85500b; }
.check, article { border-top: 1px solid #abc3c9; padding: 12px 0; }
h2 + p + .check { margin-top: 16px; }
.check h3, .check h4 { color: #07675e; font-size: 16px; }
.check code, .check .state { font: 12px/1.8 var(--mono); }
article h3 { font-size: 23px; line-height: 1.22; margin: 5px 0 4px; }
code { font: 13px/1.4 var(--mono); }
article p { margin: 5px 0; }
article .label { margin-top: 9px; }
article > .label:first-child { margin-top: 0; }
.chunk { background: #e4ebf0; border-bottom: 1px solid #f6f9fa; padding: 9px 16px 11px; }
.head { background: #dcf0ec; }
.chunk code { font-size: 12.4px; }
.chunk .label { font-size: 12.4px; text-transform: none; }
pre { font: 12.4px/1.21 var(--mono); margin-top: 5px; }
.chunks { margin: 12px 0 5px; }
.item { border-top: 1px solid #abc3c9; margin-top: 16px; padding-top: 13px; }
.path { background: #102534; color: #f7fbff; display: flex; font: 700 14.5px/1.3 var(--mono); gap: 16px; justify-content: space-between; padding: 11px 16px; }
.path span { color: #96f8cf; flex: none; font-size: 13px; }
.hidden { clip-path: inset(50%); height: 1px; overflow: hidden; position: absolute; width: 1px; }
.path, .chunk { overflow-wrap: anywhere; white-space: pre-wrap; }
.reading { padding-top: 9px; }
.to { color: #07675e; display: flex; font: 14px/1.4 var(--mono); gap: 16px; justify-content: space-between; padding: 5px 0; text-decoration: none; }
.to span { overflow-wrap: anywhere; white-space: pre-wrap; }
.to b { white-space: nowrap; }
.to:hover { background: #ccf5e7; }
.go { background: currentColor; clip-path: polygon(0 42%, 70% 42%, 48% 14%, 62% 4%, 100% 50%, 62% 96%, 48% 86%, 70% 58%, 0 58%); display: inline-block; height: .7em; margin-left: .55em; width: .85em; }
dl { margin: 6px 0 14px; }
.check dl + h3 { color: inherit; }
dt { font-size: 15px; font-weight: 700; margin-top: 7px; }
.small { font-size: 15px; margin-top: 9px; }
.cover { background: #07131f; color: #f7fbff; }
.cover header { position: relative; z-index: 1; }
.cover header div { background: none; }
.cover .label { color: #96f8cf; }
.cover p { color: #cbdae5; }
.sky { background: url(data:image/jpeg;base64,${PICTURE.base64}) center / 100% 100%; height: 438px; inset: 0 0 auto; position: absolute; }
.hero { min-height: 284px; margin-top: 44px; position: relative; width: 310px; z-index: 1; }
.hero h1 { font-size: 78px; letter-spacing: -2px; line-height: 1.08; margin-left: -4px; }
.hero h1.two { font-size: 52px; line-height: 1; margin: 4px 0 6px -2px; overflow-wrap: normal; }
.hero .release { color: #f7fbff; font-size: 23px; font-weight: 700; line-height: 1.2; margin: 9px 0 6px; }
.hero .release.long { font-size: 17px; }
.hero code { display: block; margin-bottom: 1px; }
.numbers { border-bottom: 1px solid #385161; display: grid; grid-template-columns: repeat(4, 1fr); margin-bottom: 26px; padding-bottom: 22px; position: relative; z-index: 1; }
.numbers p:last-child { color: #f7fbff; font-size: 34px; font-weight: 700; line-height: 1.3; }
.numbers p.words:last-child { font-size: 19px; line-height: 2.3; }
.numbers p.amber:last-child { color: #ffc46b; }
.notice { border: 1px solid #ffc46b; margin-bottom: 22px; padding: 9px 14px; }
.cover .notice { color: #ffc46b; font-weight: 700; }
.cover .top { color: #f7fbff; display: block; margin-top: 6px; text-decoration: none; }
.cover strong { font-size: 21px; line-height: 1.25; min-width: 0; overflow-wrap: anywhere; white-space: pre-wrap; }
.cover .top .row b { color: #96f8cf; font: 700 14px/1.9 var(--mono); white-space: nowrap; }
.block { border-top: 1px solid #385161; margin-top: 14px; padding-top: 14px; }
.block p + .label { margin-top: 8px; }
@media screen and (max-width: 760px) {
  nav { padding: 11px 0; }
  nav a { font-size: 12px; margin: 3px 5px; }
  section { min-height: 0; padding: 30px 20px 120px; scroll-margin-top: 44px; }
  header { margin: -30px -20px 25px; }
  header div { height: 70px; padding: 0 20px; }
  .name { font-size: 15px; gap: 9px; letter-spacing: 3px; }
  .name::before { height: 14px; width: 38px; }
  .kind { font-size: 9.5px; }
  footer { font-size: 11px; left: 20px; right: 20px; }
  footer div { flex-wrap: wrap; }
  footer span:last-child { flex: 0 1 auto; text-align: left; }
  h2 { font-size: 34px; }
  .row { flex-wrap: wrap; }
  .group { font-size: 18px; }
  .sky { background-position: right 60%; background-size: 150% auto; height: 66vw; margin: 0 -20px 8px; -webkit-mask-image: linear-gradient(transparent, #000 30%); mask-image: linear-gradient(transparent, #000 30%); position: static; }
  .hero { min-height: 0; margin-top: 10px; width: auto; }
  .hero h1 { font-size: 55px; }
  .hero h1.two { font-size: 46px; }
  .numbers { gap: 14px; grid-template-columns: 1fr 1fr; }
  .numbers p:last-child { font-size: 26px; }
  .cover strong { font-size: 18px; }
  .cover .top .row { flex-wrap: nowrap; }
  .chunk { padding: 9px 12px 11px; }
  .chunk, code, pre { font-size: 12px; }
}
@media print {
  body { background: #f6f9fa; }
  nav { display: none; }
  section { -webkit-box-decoration-break: clone; box-decoration-break: clone; break-after: page; margin: 0; }
  section:last-child { break-after: auto; }
  .group { margin: 13px 0 6px; }
  .check { font-size: 15px; line-height: 1.35; padding: 7px 0; }
  article { font-size: 15px; padding: 10px 0; }
  article h3 { font-size: 21px; }
  .to { font-size: 13px; padding: 4px 0; }
  .numbers { margin-bottom: 20px; }
  .block { margin-top: 10px; padding-top: 10px; }
  .cover { font-size: 15px; }
  .hero { margin-top: 14px; }
  .cover strong { font-size: 19px; }
  .cover .top { margin-top: 4px; }
  .notice { margin-bottom: 14px; padding: 7px 14px; }
  dl { margin: 3px 0 9px; }
  dt { margin-top: 4px; }
  h2, h3, h4, .group, .label, .path, article > code, article > p { break-after: avoid; }
  article > code { display: block; }
  .check, .chunk, .to, article.whole { break-inside: avoid; }
  /* As a table, a section that needs several sheets has its head and foot on each of them. */
  section { display: table; height: 1130px; padding: 0; table-layout: fixed; width: 800px; }
  section header { break-inside: avoid; display: table-header-group; }
  section header div { background-clip: padding-box; border-bottom: 30px solid transparent; height: 110px; }
  section .body { display: table-row-group; }
  section .body > div { padding: 0 48px; }
  section footer { break-inside: avoid; display: table-footer-group; position: static; }
  section footer div { margin: 14px 48px 28px; }
}
`

/** Only in a report about a copy that was tried: its scenarios are not green, whatever was found. */
const TRIAL_STYLE = `
.trial .check h3, .trial .check h4, .trial .group { color: inherit; }
.badge { border: 1px solid #8299a5; font: 700 12px/1.4 var(--mono); padding: 2px 8px; white-space: nowrap; }
.badge.found { border-color: #85500b; color: #85500b; }
.badge.open { border-style: dashed; }
`
const BADGE: Record<TriedBadge, string> = { Found: ' found', 'Nothing found': '', 'Not tried': ' open' }

const label = (text: string) => `<p class="label">${text}</p>`
/** An arrow, drawn. */
const GO = '<i class="go"></i>'
const pageLink = (to: string, content: string, page: number) => `<a class="to" href="#${to}"><span><bdi>${content}</bdi></span><b>${pageOnly(page)}${GO}</b></a>`
const text = (content: string) => `<p dir="auto">${value(content)}</p>`
/** About how many lines a text takes on the printed cover. Arial has the widths of Helvetica. */
const linesOf = (content: string, font: FontName, size: number, width: number) =>
  content === '' ? 0 : wrap(content.replace(/[^\x20-\x7e]/g, 'W'), font, size, width).length
/** The first whole sentences that fit into two lines there. */
function brief(sentences: string[]): string {
  const end = sentences.findIndex((_, i) => linesOf(sentences.slice(0, i + 1).join(' '), 'F1', 16, 704) > 2)
  return (end < 0 ? sentences : sentences.slice(0, end)).join(' ')
}

/** `path` is given where no bar names it. */
function chunkHtml(chunk: Chunk, path: string | undefined, isWhole: boolean): string {
  const names = [
    path === undefined ? '' : `<span class="label"> \u00b7 <bdi>${value(path)}</bdi></span>`,
    chunk.release === undefined ? '' : ` <span class="label">release</span> <code><bdi>${value(chunk.release)}</bdi></code>`,
    chunk.pointer === undefined || (isWhole && chunk.side !== 'Read from') ? '' : `${chunk.release === undefined || chunk.pointer === '' ? '' : ' <span class="label">pointer</span>'} <code>${chunk.pointer === '' ? 'whole value' : `<bdi>${value(chunk.pointer)}</bdi>`}</code>`,
  ].join('')
  const excerpt = chunk.excerpt === undefined ? '' : chunk.excerpt === '' ? '<p>Empty</p>' : `<pre dir="auto">${value(chunk.excerpt)}</pre>`
  const reading = `<div class="reading">${label('Reading this evidence')}<p>The visible excerpts match. Any difference is further on, in the complete files.</p></div>`
  return `<div class="chunk${chunk.side === 'Head' ? ' head' : ''}"><div class="row"><div><span class="label">${chunk.side.toUpperCase()}</span>${names}</div><code>${chunk.id}</code></div>${excerpt}</div>${chunk.sameAsBase ? reading : ''}`
}

/** A complete HTML page with no scripts and no remote resources. Its links lead to its own parts. */
export function exportHtml(report: Report): string {
  const pages = buildPages(report)
  const hasScenarios = pages.scenarios.length > 0
  const firstEvidence = hasScenarios ? 5 : 4
  const last = firstEvidence + pages.evidence.length
  let page = 0
  let part = 0
  const numbered = (name: string) => label(`${pageOnly(++part)} / ${name}`)
  const section = (content: string) => {
    page++
    return `<section id="p${page}"${page === 1 ? ' class="cover"' : ''}>
<header><div><span class="name">${escape(NAME)}</span><span class="kind">${escape(pages.service)} &nbsp; / &nbsp; Mission report</span></div></header>
<div class="body"><div>
${content}
</div></div>
<footer${pages.missionId.length > 40 ? ' class="long"' : ''}><div><span>${pages.missionId}</span><span>${pages.isSimulated ? 'Simulated result / ' : ''}${pages.foot} / ${pageNumber(page, last)}</span></div></footer>
</section>`
  }

  // The fullest cover that fits on one printed sheet, by its height in pixels. The rest stands under Findings.
  const covers = ([[3, true], [3, false], [2, false], [1, false]] as const).map(([count, hasDetail]) =>
    pages.first.slice(0, count).map(({ finding, title, detail, recommendation }) => ({ finding, title, detail: hasDetail ? brief(detail) : '', recommendation: brief(recommendation) })))
  const first = covers.find((shown) => shown.reduce((sum, { title, detail, recommendation }) =>
    sum + 30 + linesOf(title, 'F2', 19, 640) * 24 + (linesOf(detail, 'F1', 15, 704) + linesOf(recommendation, 'F1', 15, 704)) * 21,
  (pages.isSimulated ? 130 : 66) + (pages.open > 0 ? 47 : 0)) <= 445) ?? covers.at(-1)!
  const steps = [
    ...first.filter(({ finding }) => finding.recommendation !== undefined).map(({ finding, recommendation }) => ({ name: `Action for ${finding.label}`, content: text(recommendation || LONG_ACTION) })),
    ...(pages.open > 0 ? [{ name: pages.words.missing, content: `<p>${pages.openText}</p>` }] : []),
  ]
  const [name, ...otherNames] = pages.names
  const others = pages.findings.length - first.length
  const cover = () => section([
    `<div class="hero">${label('Mission debrief')}<h1${pages.service.length > 8 ? ' class="two"' : ''}>${escape(pages.service)}</h1>${
      name === undefined ? '' : `<p class="release${name.some((line) => line.length > 24 || (pages.version === 2 && linesOf(line, 'F2', 23, 310) > 1)) ? ' long' : ''}" dir="auto">${value(name.join('\n'))}</p>`}${otherNames.map((other) => `<code dir="auto">${value(other.join('\n'))}</code>`).join('')}</div>`,
    '<div class="sky"></div>',
    `<div class="numbers">${pages.numbers.map((number) =>
      `<div>${label(number.label)}<p class="${number.isAmber ? 'amber' : ''}${number.value.length > 9 ? ' words' : ''}">${number.value}</p></div>`).join('')}</div>`,
    pages.isSimulated ? `<p class="notice" role="note">${escape(pages.notice)}</p>` : '',
    label(`Findings${pages.findingsLabel === '' ? '' : ` / ${pages.findingsLabel}`}`),
    first.length === 0 ? `<p>${pages.noFindings}</p>` : '',
    ...first.map(({ finding, title, detail }) =>
      `<a class="top" href="#f${finding.number}"><span class="row"><strong dir="auto">${value(title)}</strong><b>${pageOnly(3)}${GO}</b></span></a>${detail === '' ? '' : text(detail)}`),
    others > 0 ? `<p>${others} more under Findings.</p>` : '',
    steps.length === 0 ? '' : `<div class="block">${label('What to do next')}${steps.map((step, i) => `${label(`${pageOnly(i + 1)} / ${step.name}`)}${step.content}`).join('')}</div>`,
    `<div class="block">${label(pages.scopeLabel)}<p>${pages.scope}</p></div>`,
  ].filter(Boolean).join('\n'))

  const coverage = () => section([
    numbered('Assessment log'), '<h2>' + pages.words.title + '</h2>', `<p>${pages.coverageText}</p>`,
    ...pages.groups.flatMap(({ agent, status, isOpen, checks }) => [
      `<h3 class="group">${owlName(agent).replace(' \u00b7 ', ' / ')} \u00b7 <span${isOpen ? ' class="tag"' : ''}>${status}</span></h3>`,
      ...checks.map(({ check, id, reason, badge }) =>
        `<div class="check"><div class="row"><h4 dir="auto">${value(check)}</h4>${badge ? `<span class="badge${BADGE[badge]}">${badge}</span>` : `<code>${id}</code>`}</div>${reason === undefined ? '' : text(reason)}</div>`),
    ]),
  ].join('\n'))

  const findingHtml = (finding: FindingPart) => [
    // One with a list of files can be longer than a sheet.
    `<article id="f${finding.number}"${finding.index.length > 0 ? '' : ' class="whole"'}>${label(`${finding.label} <span class="mark"></span>${owlName(finding.agent)} / ${finding.impact} / ${finding.confidence}`)}`,
    `<h3 dir="auto">${value(finding.title)}</h3>`,
    `<code>${finding.id}</code>`,
    finding.detail === undefined ? '' : text(finding.detail),
    finding.recommendation === undefined ? '' : `${label('Recommended action')}${text(finding.recommendation)}`,
    finding.inline.length === 0 ? '' : `<div class="chunks">${finding.inline.flatMap((item) => item.chunks.map((chunk) => chunkHtml(chunk, item.path, false))).join('\n')}</div>`,
    ...finding.index.map(({ path, page: at }) => pageLink(`p${firstEvidence + at}`, value(path), firstEvidence + at)),
    ...finding.earlier.map(({ id, finding: first }) => pageLink(`f${first.number}`, `${id} Printed in full under finding ${first.label}`, 3)),
    '</article>',
  ].filter(Boolean).join('\n')
  const findings = () => section([
    numbered('Review priorities'), '<h2>Findings</h2>', ...(pages.findings.length === 0 ? [`<p>${pages.noFindings}</p>`] : pages.findings.map(findingHtml)),
  ].join('\n'))

  const scenarios = () => section([
    numbered('Recorded outcomes'), '<h2>Scenarios</h2>',
    ...pages.scenarios.map(({ role, action, expected, observed, result, isWrong }) =>
      `<div class="check"><div class="row"><h3 dir="auto">${value(action)}</h3><span class="label${isWrong ? ' tag' : ''}">${result}</span></div><p>Role: <bdi>${value(role)}</bdi></p><p>Expected: ${expected}. Observed: ${observed}.</p></div>`),
  ].join('\n'))

  const evidence = () => {
    if (pages.evidence.length > 0) part++
    return pages.evidence.map(({ finding, title, part: number, parts, items, isWhole, note }) => section([
      label(`${pageOnly(part)} / ${finding.agent} \u00b7 ${finding.label} / Evidence ${number} of ${parts}`),
      `<h2${title.length > 32 ? ' class="long"' : ''} dir="auto">${value(title)}<span class="hidden">, evidence ${number} of ${parts}</span></h2>`,
      `<p>${note}</p>`,
      ...items.map((item) => `<div class="item"><h3 class="path"><bdi>${value(item.path)}</bdi>${item.part === undefined ? '' : `<span>${item.part}</span>`}</h3>\n${item.chunks.map((chunk) => chunkHtml(chunk, undefined, isWhole)).join('\n')}</div>`),
    ].join('\n')))
  }

  const record = () => section([
    numbered('OWL runs and integrity'), '<h2>Mission record</h2>',
    `<p>${pages.recordText}</p>`,
    ...pages.runs.map(({ agent, version, scope, status }) =>
      `<div class="check"><div class="row"><h3><span class="mark"></span>${owlName(agent).replace(' \u00b7 ', ' (')}) / <bdi>${/^\d/.test(version) ? 'v' : ''}${value(version)}</bdi></h3><code${status === 'completed' ? '' : ' class="tag"'}>${status}</code></div>${text(scope)}</div>`),
    `<div class="check">${label(`${pages.identifiersLabel} / Report version ${pages.version}`)}`,
    `<dl>${pages.identifiers.map(([term, content]) => `<dt>${term}</dt><dd dir="auto"><code>${value(content)}</code></dd>`).join('\n')}</dl>`,
    `<h3>${LIMITS_TITLE}</h3><p>${pages.limits}</p><p class="small">${DIGEST_LIMITS}</p></div>`,
  ].join('\n'))

  const body = [cover(), coverage(), findings(), ...(hasScenarios ? [scenarios()] : []), ...evidence(), record()].join('\n')
  const nav = [['Overview', 1], ['Checks', 2], ['Findings', 3], ...(hasScenarios ? [['Scenarios', 4]] : []), ...(pages.evidence.length > 0 ? [['Evidence', firstEvidence]] : []), ['Record', last]]
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(fileTitle(report))}</title>
<style>${STYLE}${pages.isTrial ? TRIAL_STYLE : ''}</style>
</head>
<body${pages.isTrial ? ' class="trial"' : ''}>
<nav aria-label="Parts of the report">${nav.map(([title, to]) => `<a href="#p${to}">${title}</a>`).join('')}</nav>
<main>
${body}
</main>
</body>
</html>
`
}
