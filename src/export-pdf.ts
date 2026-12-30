/**
 * A small PDF 1.4 writer: no dependencies, no timestamps, plain ASCII, so equal reports give equal bytes. The pages come
 * from export-pages.ts. Every character that the fonts cannot draw is printed as its code point, and the cover says so.
 */
import { DIGEST_LIMITS, fileTitle, LIMITS_TITLE } from './export-model.ts'
import { buildPages, LONG_ACTION, owlName, pageNumber, pageOnly, type CheckGroup, type Chunk, type FindingPart, type Item, type Pages } from './export-pages.ts'
import { columns, encode, literal, widthOf, wrap, type FontName } from './export-pdf-text.ts'
import { PICTURE } from './export-picture.ts'
import { NAME } from './name.ts'
import type { Report } from './types.ts'

/** A4 in points. Here y is counted from the top. */
const PAGE = { width: 595, height: 842, left: 36, right: 559, top: 88, bottom: 778 }
const WIDTH = PAGE.right - PAGE.left
/** Colour that reaches the edge goes a little past it, so that no viewer shows a white hairline there. */
const PAST = 3
/** The text of evidence stands inside its tinted box. */
const BOX = { left: 48, right: 547 }

const colour = (hex: string) => [0, 2, 4].map((i) => +(parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ')
const NIGHT = colour('07131f')
const BAR = colour('081622')
const PATH = colour('102534')
const PAPER = colour('f6f9fa')
const INK = colour('162a39')
const GREEN = colour('07675e')
const BROWN = colour('85500b')
const HAIR = colour('abc3c9')
const EDGE = colour('8299a5')
const WHITE = colour('f7fbff')
const MINT = colour('96f8cf')
const AMBER = colour('ffc46b')
const PALE = colour('cbdae5')
const NIGHT_HAIR = colour('385161')
const TINT = { Base: colour('e4ebf0'), Head: colour('dcf0ec'), Release: colour('e4ebf0'), 'Read from': colour('e4ebf0') }

const n = (value: number) => String(+value.toFixed(2))
const flip = (y: number) => n(PAGE.height - y)
/** One thing on a page. `state` (colours, line width) is only written where it changes, because long reports have many lines. */
interface Drawn { state: string; draw: string }
const written = (parts: Drawn[]) => parts.map(({ state, draw }, i) => (parts[i - 1]?.state === state ? draw : `${state}${state && ' '}${draw}`)).join('\n')

/** The mark and the triangles and arrows are drawn, because the standard fonts do not have them. */
const triangle = (x: number, y: number, size: number, fill: string): Drawn =>
  ({ state: `${fill} rg`, draw: `${n(x)} ${flip(y)} m ${n(x + size)} ${flip(y)} l ${n(x + size / 2)} ${flip(y - size)} l f` })
const arrow = (x: number, y: number, stroke: string): Drawn => ({
  state: `${stroke} RG 1.3 w`,
  draw: `${n(x)} ${flip(y)} m ${n(x + 7)} ${flip(y)} l S ${n(x + 4.4)} ${flip(y - 2.6)} m ${n(x + 7)} ${flip(y)} l ${n(x + 4.4)} ${flip(y + 2.6)} l S`,
})
const box = (x: number, y: number, width: number, height: number, fill: string): Drawn =>
  ({ state: `${fill} rg`, draw: `${n(x)} ${flip(y + height)} ${n(width)} ${n(height)} re f` })
/** Courier is very thin, so its letters get an outline of the same colour. */
const drawText = (text: string, x: number, y: number, font: FontName, size: number, fill: string, spacing = 0): Drawn => ({
  state: font === 'F3' ? `${fill} rg ${fill} RG 0.16 w 2 Tr` : `${fill} rg 0 Tr`,
  draw: `BT${spacing === 0 ? '' : ` ${n(spacing)} Tc`} /${font} ${n(size)} Tf ${n(x)} ${flip(y)} Td ${literal(text)} Tj${spacing === 0 ? '' : ' 0 Tc'} ET`,
})

interface Style { font: FontName; size: number; leading: number; fill: string; spacing?: number }
const LABEL: Style = { font: 'F4', size: 10.4, leading: 13.4, fill: GREEN }
const TEXT: Style = { font: 'F1', size: 12, leading: 16.2, fill: INK }
const SMALL: Style = { font: 'F1', size: 11.4, leading: 15, fill: INK }
const MONO: Style = { font: 'F3', size: 9.6, leading: 12.6, fill: INK }
const CODE: Style = { font: 'F3', size: 9.5, leading: 11.2, fill: INK }
const CODE_COLUMNS = Math.floor((BOX.right - BOX.left) / (CODE.size * 0.6))

interface Cell { text: string; x: number; font: FontName; size: number; fill: string }
interface Sheet {
  /** Some texts name a page, and its number is only known at the end. */
  draw: (Drawn | (() => Drawn))[]
  links: { x: number; y: number; width: number; height: number; to: string }[]
}

/** Draws from top to bottom and goes to the next page when one is full. */
function layout(pages: Pages, replaced: number) {
  const sheets: Sheet[] = []
  const targets = new Map<string, { sheet: number; y: number }>()
  let sheet: Sheet
  let y = 0
  /** The label of this part of the report, and what a page overleaf continues. */
  let partLabel = ''
  let continues = ''

  const open = (label: string) => {
    sheets.push(sheet = { draw: [box(-PAST, -PAST, PAGE.width + 2 * PAST, PAGE.height + 2 * PAST, PAPER), box(-PAST, -PAST, PAGE.width + 2 * PAST, 60 + PAST, BAR), drawText(label, PAGE.left, 97, 'F4', LABEL.size, GREEN)], links: [] })
    y = PAGE.top + 16
  }
  const overleaf = () => open(continues === '' ? partLabel : `${partLabel} / ${continues}, CONTINUED`)
  const mark = (name: string, at = y) => targets.set(name, { sheet: sheets.length - 1, y: at })
  const need = (height: number) => { if (y + height > PAGE.bottom) overleaf() }
  /** Draws something again from the top of the next page if it goes on overleaf, `isWanted` and it fits there. */
  const together = (draw: () => void, isWanted: (from: number) => boolean) => {
    const before = { count: sheets.length, sheet, y, draw: sheet.draw.length, links: sheet.links.length }
    draw()
    if (sheets.length !== before.count + 1 || !isWanted(before.y) || y + PAGE.bottom - before.y >= PAGE.bottom - 20) return
    sheets.length = before.count
    sheet = before.sheet
    sheet.draw.length = before.draw
    sheet.links.length = before.links
    open(partLabel)
    draw()
  }
  /** Draws a part of the report closer together if its last page would hold only a little, or else moves a whole block there. */
  const fitted = (draw: (gap: number, isWhole: boolean) => void) => {
    const count = sheets.length
    const isShort = () => sheets.length > count + 1 && y < PAGE.top + (PAGE.bottom - PAGE.top) * 0.3
    draw(1, false)
    if (!isShort()) return
    const normal = sheets.length
    for (const gap of [0.5, 0.35]) {
      sheets.length = count
      draw(gap, false)
      if (sheets.length < normal) return
    }
    sheets.length = count
    draw(1, true)
  }
  const put = (text: string, x: number, style: Style, baseline: number, on = sheet) => {
    if (text.trim() !== '') on.draw.push(drawText(text, x, baseline, style.font, style.size, style.fill, style.spacing))
  }
  /** One line at the current place. */
  const line = (text: string, style: Style, x = PAGE.left) => {
    need(style.leading)
    put(text, x, style, y + (style.leading + style.size * 0.7) / 2)
    y += style.leading
  }
  const linesOf = (text: string, style: Style, width = WIDTH) => wrap(text, style.font, style.size, width)
  const paragraph = (text: string, style: Style, width = WIDTH) => { for (const part of linesOf(text, style, width)) line(part, style) }
  const exact = (text: string, style: Style) => { for (const part of columns(text, Math.floor(WIDTH / (style.size * 0.6)))) line(part, style) }
  const rule = (fill = HAIR, at = y) => sheet.draw.push(box(PAGE.left, at, WIDTH, 0.75, fill))
  const link = (to: string, x: number, top: number, width: number, height: number) => sheet.links.push({ x, y: top, width, height, to })
  /** "04" and an arrow at the right edge. Drawn after the text beside it, because readers follow the order of drawing. */
  const pageLink = (to: string, baseline: number, fill: string, on = sheet) => {
    on.draw.push(() => {
      const text = pageOnly(targets.get(to)!.sheet + 1)
      return drawText(text, PAGE.right - 12 - text.length * 6.6, baseline, 'F4', 11, fill)
    }, arrow(PAGE.right - 7, baseline - 3.6, fill))
  }
  /** The first `max` lines. If there are more, the last one ends in an ellipsis. */
  const clamp = (text: string, style: Style, width: number, max: number): string[] => {
    const lines = linesOf(text, style, width)
    if (lines.length <= max) return lines
    let last = `${lines[max - 1]}\x85`
    while (widthOf(last, style.font) * style.size > width * 1000) last = `${last.replace(/ +[^ ]*$|.\x85$/, '')}\x85`
    return [...lines.slice(0, max - 1), last]
  }

  /** A page of its own for each part of the report. A long part goes on overleaf, with its label only. */
  const title = (label: string, heading: string, target: string) => {
    partLabel = label
    continues = ''
    open(label)
    mark(target, 0)
    let size = 32
    while (size > 20 && widthOf(heading, 'F2') * size > WIDTH * 1000) size -= 2
    const style: Style = { font: 'F2', size, leading: size * 1.13, fill: INK, spacing: size > 28 ? -0.6 : 0 }
    y += 3
    for (const part of clamp(heading, style, WIDTH, 2)) line(part, style)
    y += 8
  }

  // ---- evidence

  /** Rows of text on a tinted ground, over as many pages as they need. */
  const tinted = (rows: { cells: Cell[]; height: number }[], fill: string, top: number, bottom: number, target = '') => {
    for (let i = 0; i < rows.length;) {
      let height = top + bottom
      let end = i
      while (end < rows.length && y + height + rows[end]!.height <= PAGE.bottom) height += rows[end++]!.height
      if (end === i || (i === 0 && end < Math.min(rows.length, 3))) {
        overleaf()
        continue
      }
      if (i === 0 && target !== '') mark(target, y - 10)
      sheet.draw.push(box(PAGE.left, y, WIDTH, height, fill))
      let rowTop = y + top
      for (; i < end; i++) {
        const row = rows[i]!
        for (const cell of row.cells) {
          if (cell.text.trim() !== '') sheet.draw.push(drawText(cell.text, cell.x, rowTop + (row.height + cell.size * 0.7) / 2, cell.font, cell.size, cell.fill))
        }
        rowTop += row.height
      }
      y += height
      if (i < rows.length) overleaf()
    }
  }
  /** `target` is the place that the list of files names. */
  const bar = ({ path, part }: Item, target: string) => {
    const count = Math.floor((BOX.right - BOX.left) / 6.6)
    const rows = columns(path, count).map((text) => ({ cells: [{ text, x: BOX.left, font: 'F4', size: 11, fill: WHITE } as Cell], height: 14 }))
    if (part !== undefined) {
      const cell: Cell = { text: part, x: BOX.right - part.length * 6, font: 'F4', size: 10, fill: MINT }
      const last = rows.at(-1)!
      if (last.cells[0]!.text.length * 6.6 + part.length * 6 + 12 <= BOX.right - BOX.left) last.cells.push(cell)
      else rows.push({ cells: [cell], height: 14 })
    }
    tinted(rows, PATH, 8, 8, target)
  }
  /** `path` is given where no bar names it. */
  const chunk = (item: Chunk, path: string | undefined, isWhole: boolean) => {
    const size = CODE.size
    const cell = (text: string, x: number, font: FontName, fill: string): Cell => ({ text, x, font, size, fill })
    // Without "base" or "head", a word in front keeps a release and a pointer apart.
    const names: { text: string; font: FontName; fill: string; word: string }[] = [
      ...(path === undefined ? [] : [{ text: path, font: 'F4' as const, fill: GREEN, word: '' }]),
      ...(item.release === undefined ? [] : [{ text: item.release, font: 'F3' as const, fill: INK, word: 'release ' }]),
      ...(item.pointer === undefined || (isWhole && item.side !== 'Read from') ? []
        : [{ text: item.pointer === '' ? 'whole value' : item.pointer, font: 'F3' as const, fill: INK, word: item.release === undefined || item.pointer === '' ? '' : 'pointer ' }]),
    ]
    const step = size * 0.6
    const idX = BOX.right - item.id.length * step
    const side = item.side.toUpperCase()
    const rows: { cells: Cell[]; height: number }[] = []
    const first = [cell(side, BOX.left, 'F4', GREEN)]
    if (names.length > 0 && BOX.left + (side.length + names.reduce((sum, { text, word }) => sum + word.length + text.length + 2, 0)) * step + 12 <= idX) {
      let x = BOX.left + side.length * step
      names.forEach(({ text, font, fill, word }, i) => {
        x += step
        if (i === 0) {
          first.push(cell('\xb7', x, 'F4', GREEN))
          x += 2 * step
        }
        if (word !== '') first.push(cell(word, x, 'F4', GREEN))
        x += word.length * step
        first.push(cell(text, x, font, fill))
        x += text.length * step
      })
      names.length = 0
    }
    if (idX >= BOX.left + (side.length + 2) * step) first.push(cell(item.id, idX, 'F3', INK))
    else names.unshift({ text: item.id, font: 'F3', fill: INK, word: '' })
    rows.push({ cells: first, height: 14 })
    for (const { text, font, fill, word } of names) {
      columns(text, CODE_COLUMNS - word.length).forEach((part, i) => rows.push({
        cells: [...(i === 0 ? [cell(word, BOX.left, 'F4', GREEN)] : []), cell(part, BOX.left + word.length * step, font, fill)], height: 12,
      }))
    }
    rows.push({ cells: [], height: 3 })
    if (item.excerpt === '') rows.push({ cells: [{ text: 'Empty', x: BOX.left, font: 'F1', size, fill: INK }], height: CODE.leading })
    else if (item.excerpt !== undefined) {
      for (const text of wrap(item.excerpt, 'F3', size, BOX.right - BOX.left)) rows.push({ cells: [cell(text, BOX.left, 'F3', INK)], height: CODE.leading })
    }
    tinted(rows, TINT[item.side], 6, 8)
    y += 0.8
    if (item.sameAsBase) {
      need(34)
      y += 6
      line('READING THIS EVIDENCE', LABEL)
      line('The visible excerpts match. Any difference is further on, in the complete files.', SMALL)
    }
  }
  const evidence = (item: Item, isWhole: boolean, target: string) => {
    const lines = Math.ceil(item.path.length / 75) + 1
    continues = ''
    if (lines < 20) need(34 + lines * 14 + 60)
    rule()
    y += 10
    bar(item, target)
    // The file is named only where its whole path fits.
    if ((partLabel.length + item.path.length + 14) * LABEL.size * 0.6 <= WIDTH) continues = item.path
    for (const part of item.chunks) {
      chunk(part, undefined, isWhole)
    }
    y += 13
  }

  // ---- cover

  sheets.push(sheet = { draw: [], links: [] })
  mark('overview', 0)
  const { service } = pages
  const COVER_TEXT: Style = { font: 'F1', size: 12.2, leading: 16.6, fill: PALE }
  const COVER_LABEL: Style = { ...LABEL, fill: MINT }
  const COVER_HEAD: Style = { font: 'F2', size: 16.4, leading: 21, fill: WHITE }
  /** The first whole sentences that fit into `max` lines. */
  const whole = (sentences: string[], max: number): string[] => {
    let lines: string[] = []
    for (let end = 1; end <= sentences.length; end++) {
      const more = linesOf(sentences.slice(0, end).join(' '), COVER_TEXT)
      if (more.length > max) break
      lines = more
    }
    return lines
  }
  const NOTICE: Style = { font: 'F2', size: 10, leading: 13, fill: AMBER }
  const cover = (count: number, detailLines: number, stepLines: number) => {
    sheets.length = 1
    sheet = sheets[0]!
    sheet.draw = [
      box(-PAST, -PAST, PAGE.width + 2 * PAST, PAGE.height + 2 * PAST, NIGHT),
      { state: '', draw: `q ${PAGE.width + PAST} 0 0 ${n((PAGE.width + PAST) * PICTURE.height / PICTURE.width)} 0 ${n(PAGE.height + PAST - (PAGE.width + PAST) * PICTURE.height / PICTURE.width)} cm /Sky Do Q` },
    ]
    sheet.links = []
    put('MISSION DEBRIEF', PAGE.left, COVER_LABEL, 119)
    // The aircraft begins at about 260 points, so a name of two words takes two lines.
    const words = widthOf(service, 'F2') * 58 > 225_000 ? service.split(' ') : [service]
    const size = words.length > 1 ? 39 : 58
    y = 125
    for (const word of words) line(word, { font: 'F2', size, leading: words.length > 1 ? 38 : 64, fill: WHITE, spacing: -1.2 }, PAGE.left - (words.length > 1 ? 1.5 : 3))
    y += 6
    pages.names.forEach((lines, i) => {
      const size = Math.min(18, Math.floor(2_260_000 / Math.max(...lines.map((part) => widthOf(part, 'F2')))) / 10)
      const style: Style = i === 0 ? { font: 'F2', size, leading: 21, fill: WHITE } : { ...MONO, size: 10.2, leading: 12.8, fill: WHITE }
      for (const part of lines) line(part, style)
      y += i === 0 ? 4 : 1
    })

    pages.numbers.forEach(({ label, value, isAmber }, i) => {
      const x = PAGE.left + i * 136
      put(label.toUpperCase(), x, COVER_LABEL, 330)
      put(value, x, { font: 'F2', size: Math.min(25, Math.floor(114_500 / widthOf(value, 'F2'))), leading: 0, fill: isAmber ? AMBER : WHITE }, 362)
    })
    y = 385
    const notices = [
      ...(pages.isSimulated ? [pages.notice] : []),
      ...(replaced > 0 ? [`This PDF cannot draw ${replaced} character${replaced === 1 ? '' : 's'} used in the report. Each one is printed as its Unicode code point, for example [U+4E2D]. The JSON report contains the original text.`] : []),
    ]
    for (const text of notices) {
      const lines = linesOf(text, NOTICE, WIDTH - 24)
      const height = lines.length * NOTICE.leading + 12
      sheet.draw.push({ state: `${AMBER} RG 1 w`, draw: `${PAGE.left}.5 ${flip(y + height)} ${WIDTH - 1} ${height} re S` })
      y += 6
      for (const part of lines) line(part, NOTICE, PAGE.left + 12)
      y += 14
    }
    if (notices.length === 0) rule(NIGHT_HAIR)
    y += notices.length === 0 ? 20 : 2

    line(`FINDINGS${pages.findingsLabel === '' ? '' : ` / ${pages.findingsLabel.toUpperCase()}`}`, COVER_LABEL)
    y += 2
    const shown = pages.first.slice(0, count)
    if (shown.length === 0) paragraph(pages.noFindings, COVER_TEXT)
    for (const { finding, title: heading, detail } of shown) {
      const top = y
      for (const part of clamp(heading, COVER_HEAD, WIDTH - 46, 2)) line(part, COVER_HEAD)
      pageLink(`f${finding.number}`, top + 14.5, MINT)
      for (const part of whole(detail, detailLines)) line(part, COVER_TEXT)
      link(`f${finding.number}`, PAGE.left, top, WIDTH, y - top)
      y += 7
    }
    const others = pages.findings.length - shown.length
    if (others > 0) line(`${others} more under Findings.`, COVER_TEXT)

    const steps = [
      ...shown.filter(({ finding }) => finding.recommendation !== undefined).map(({ finding, recommendation }) =>
        ({ label: `ACTION FOR ${finding.label}`, lines: whole(recommendation, stepLines), to: `f${finding.number}` })),
      ...(pages.open > 0 ? [{
        label: pages.words.missing.toUpperCase(), to: 'coverage', lines: linesOf(pages.openText, COVER_TEXT),
      }] : []),
    ]
    if (steps.length > 0) {
      y += 9
      rule(NIGHT_HAIR)
      y += 11
      line('WHAT TO DO NEXT', COVER_LABEL)
      y += 3
      steps.forEach(({ label, lines, to }, i) => {
        const top = y
        line(`${pageOnly(i + 1)} / ${label}`, COVER_LABEL)
        for (const part of lines.length > 0 ? lines : [LONG_ACTION]) line(part, COVER_TEXT)
        link(to, PAGE.left, top, WIDTH, y - top)
        y += 3
      })
    }
    y += 9
    rule(NIGHT_HAIR)
    y += 11
    line(pages.scopeLabel.toUpperCase(), COVER_LABEL)
    paragraph(pages.scope, COVER_TEXT)
  }
  // The fullest cover that ends above the footer. Everything on it stands in full on the pages after it.
  for (const [count, detailLines, stepLines] of [[3, 3, 2], [3, 2, 2], [3, 1, 1], [3, 0, 1], [2, 1, 1], [2, 0, 1], [1, 0, 1]] as const) {
    cover(count, detailLines, stepLines)
    if (sheets.length === 1 && y <= PAGE.bottom) break
  }

  // ---- check coverage

  let section = 0
  const numbered = (label: string) => `${pageOnly(++section)} / ${label}`
  const log = numbered('ASSESSMENT LOG')
  fitted((gap, isWhole) => {
    title(log, pages.words.title, 'coverage')
    paragraph(pages.coverageText, TEXT)
    y += 8 * gap
    for (const group of pages.groups) together(() => drawGroup(group, gap), () => isWhole)
  })
  function drawGroup(group: CheckGroup, gap: number) {
    continues = ''
    need(60 + 30 * gap)
    y += 8 * gap
    // Nothing about a copy that was tried is green, whatever was found.
    const color = pages.isTrial ? INK : GREEN
    sheet.draw.push(triangle(PAGE.left + 2, y + 15.5, 10, color))
    const heading = `${owlName(group.agent).replace(' \xb7 ', ' / ')} \xb7 `
    const style: Style = { font: 'F2', size: 15.5, leading: 20, fill: color }
    line(heading, style, PAGE.left + 19)
    put(group.status, PAGE.left + 19 + widthOf(heading, 'F2') * 0.0155, { ...style, fill: group.isOpen ? BROWN : color }, y - style.leading + 15.4)
    y += 7 * gap
    continues = `${heading}${group.status}`.toUpperCase()
    for (const { check, id, reason, badge } of group.checks) {
      need(34 + 14 * gap)
      rule()
      y += 9 * gap
      const name: Style = { ...TEXT, font: 'F2', fill: color }
      const lines = linesOf(check, name)
      const width = (badge ?? id).length * MONO.size * 0.6
      const isBeside = lines.length === 1 && widthOf(lines[0]!, 'F2') * 0.012 + width + 14 <= WIDTH
      for (const part of lines) line(part, name)
      if (badge) put(badge, PAGE.right - width, { ...MONO, font: 'F4', fill: badge === 'Found' ? BROWN : INK }, y - name.leading + 11.6)
      else if (isBeside) put(id, PAGE.right - width, MONO, y - name.leading + 11.6)
      else exact(id, MONO)
      if (reason !== undefined) paragraph(reason, { ...TEXT, size: gap < 1 ? 11 : 11.8, leading: gap < 1 ? 14.4 : 16 })
      y += 9 * gap
    }
  }

  // ---- findings

  title(numbered('REVIEW PRIORITIES'), 'Findings', 'findings')
  if (pages.findings.length === 0) paragraph(pages.noFindings, TEXT)
  // One that begins in the lower half and goes on overleaf begins overleaf instead, if it fits there.
  for (const finding of pages.findings) together(() => drawFinding(finding), (from) => from > PAGE.height / 2)
  function drawFinding(finding: FindingPart) {
    continues = ''
    need(95)
    rule()
    y += 9
    mark(`f${finding.number}`, y - 12)
    const { label } = finding
    continues = `${label} \xb7 ${finding.agent}`
    sheet.draw.push(triangle(PAGE.left + (label.length + 1) * LABEL.size * 0.6 + 0.5, y + 10.2, 6.5, GREEN))
    line(`${label}   ${owlName(finding.agent)} / ${finding.impact} / ${finding.confidence}`.toUpperCase(), LABEL)
    y += 3
    paragraph(finding.title, { font: 'F2', size: 17, leading: 21, fill: INK })
    y += 1
    exact(finding.id, { ...MONO, size: 10, leading: 14 })
    y += 3
    const body: Style = { ...TEXT, size: 11.8, leading: 15.6 }
    if (finding.detail !== undefined) paragraph(finding.detail, body)
    if (finding.recommendation !== undefined) {
      need(34)
      y += 6
      line('RECOMMENDED ACTION', LABEL)
      paragraph(finding.recommendation, body)
    }
    y += 8
    for (const item of finding.inline) for (const part of item.chunks) chunk(part, item.path, false)
    if (finding.index.length > 0) {
      y -= 3
      for (const { path, key } of finding.index) {
        const target = `e${finding.number}.${key}`
        const style: Style = { font: 'F3', size: 10.4, leading: 14, fill: GREEN }
        const lines = columns(path, 73)
        need(22)
        y += 3.5
        const isShort = lines.length < 40
        if (isShort) need(lines.length * style.leading)
        const top = y
        const first = sheet
        for (const part of lines) line(part, style)
        pageLink(target, top + 10.6, GREEN, first)
        y += 3.5
        if (isShort) link(target, PAGE.left, top - 3, WIDTH, y - top + 3)
      }
    }
    for (const { id, finding: first } of finding.earlier) {
      const text = `Printed in full under finding ${first.label}`
      const lines = columns(id, CODE_COLUMNS)
      need(lines.length * MONO.leading + 14)
      const top = y
      for (const part of lines) line(part, MONO)
      line(text, SMALL)
      pageLink(`f${first.number}`, y - 4, GREEN)
      link(`f${first.number}`, PAGE.left, top, WIDTH, y - top)
      y += 4
    }
    y += 10
  }

  // ---- scenarios

  if (pages.scenarios.length > 0) {
    title(numbered('RECORDED OUTCOMES'), 'Scenarios', 'scenarios')
    for (const { role, action, expected, observed, result, isWrong } of pages.scenarios) {
      need(48)
      rule()
      y += 7
      const [first, top] = [sheet, y]
      paragraph(action, { ...TEXT, font: 'F2', fill: GREEN }, WIDTH - 150)
      put(result, PAGE.right - result.length * LABEL.size * 0.6, { ...LABEL, fill: isWrong ? BROWN : GREEN }, top + 11.6, first)
      paragraph(`Role: ${role}`, SMALL)
      paragraph(`Expected: ${expected}. Observed: ${observed}.`, SMALL)
      y += 7
    }
  }

  // ---- evidence

  if (pages.evidence.length > 0) section++
  pages.evidence.forEach(({ finding, title: heading, part, parts, items, isWhole, note }, i) => {
    title(`${pageOnly(section)} / ${finding.agent} \xb7 ${finding.label} / EVIDENCE ${part} OF ${parts}`, heading, `e${i}`)
    line(note, SMALL)
    y += 12
    for (const item of items) {
      const target = `e${finding.number}.${item.key}`
      evidence(item, isWhole, targets.has(target) ? '' : target)
    }
  })

  // ---- mission record

  const runs = numbered('OWL RUNS AND INTEGRITY')
  fitted((gap, isWhole) => {
    title(runs, 'Mission record', 'record')
    paragraph(pages.recordText, TEXT)
    y += 8 * gap
    const small: Style = { ...SMALL, leading: 13 + 2 * gap }
    for (const { agent, version, scope, status } of pages.runs) {
      continues = ''
      need(50)
      rule()
      y += 7 * gap
      const style: Style = { font: 'F2', size: 12, leading: 16, fill: GREEN }
      sheet.draw.push(triangle(PAGE.left + 1, y + 12, 7.5, GREEN))
      const [first, top] = [sheet, y]
      const name = owlName(agent).replace(' \xb7 ', ' (')
      linesOf(`${name}) / ${/^\d/.test(version) ? 'v' : ''}${version}`, style, WIDTH - 90).forEach((part, i) => line(part, style, PAGE.left + (i === 0 ? 14 : 0)))
      put(status, PAGE.right - status.length * MONO.size * 0.6, { ...MONO, fill: status === 'completed' ? INK : BROWN }, top + 11.6, first)
      continues = `${name})`
      paragraph(scope, small)
      y += 6 * gap
    }
    together(() => {
      continues = ''
      rule()
      y += 9 * gap
      const heading = pages.identifiersLabel.toUpperCase()
      line(`${heading} / REPORT VERSION ${pages.version}`, LABEL)
      continues = heading
      y += 3 * gap
      for (const [label, value] of pages.identifiers) {
        need(28)
        line(label, { ...SMALL, font: 'F2', leading: 13 + gap })
        exact(value, { ...MONO, size: 10, leading: 12 + gap })
        y += 3 * gap
      }
      continues = ''
      need(100)
      y += 6 * gap
      line(LIMITS_TITLE, { ...small, font: 'F2' })
      paragraph(pages.limits, small)
      y += 6 * gap
      paragraph(DIGEST_LIMITS, small)
    }, () => isWhole)
  })
  return { sheets, targets }
}

/** The foot of a page. */
function furniture(pages: Pages, number: number, of: number): Drawn[] {
  const isCover = number === 1
  const fill = isCover ? WHITE : INK
  const text = [...(pages.isSimulated ? ['SIMULATED RESULT'] : []), pages.foot.toUpperCase(), encode(pageNumber(number, of), false).text].join(' / ')
  const size = 9
  const step = size * 0.6
  const id = columns(pages.missionId, Math.floor(WIDTH / step))
  const isBeside = (pages.missionId.length + text.length + 2) * step <= WIDTH
  return [
    box(PAGE.left, 789, WIDTH, 0.9, EDGE),
    ...id.map((part, i) => drawText(part, PAGE.left, isBeside ? 809 : 816 + i * 11, 'F3', size, fill)),
    drawText(text, PAGE.right - text.length * step, isBeside ? 809 : 804, 'F3', size, fill),
  ]
}

/** The mark, the name and the service. The same on every page, so the file has it once. */
function headline(service: string): string {
  const name = encode(NAME, false).text
  const size = Math.min(15.5, 200_000 / widthOf(name, 'F2'))
  const right = `${service}   /   MISSION REPORT`
  const wing = [[0, 0], [23, 0], [49, 25], [40, 34], [], [100, 0], [77, 0], [51, 25], [60, 34], []]
  let isStart = true
  const path = wing.map(([x, y]) => {
    if (x === undefined) {
      isStart = true
      return 'h'
    }
    const part = `${n(PAGE.left + x * 0.37)} ${flip(23.5 + y! * 0.37)} ${isStart ? 'm' : 'l'}`
    isStart = false
    return part
  }).join(' ')
  return written([
    { state: `${MINT} rg`, draw: `${path} f` }, drawText(name, 83, 34.5, 'F2', size, WHITE, 4.4),
    drawText(right, PAGE.right - right.length * 6, 32.5, 'F4', 10, MINT),
  ])
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
/** The picture as ASCII, so that the whole file stays plain text. */
function ascii85(base64: string): string {
  const values = new Map([...BASE64].map((char, i) => [char, i]))
  const bytes: number[] = []
  let held = 0
  let bits = 0
  for (const char of base64.replace(/=+$/, '')) {
    held = (held << 6 | values.get(char)!) & 0xffff
    bits += 6
    if (bits >= 8) bytes.push(held >> (bits -= 8) & 0xff)
  }
  const out: string[] = []
  for (let i = 0; i < bytes.length; i += 4) {
    const count = Math.min(4, bytes.length - i)
    let value = 0
    for (let k = 0; k < 4; k++) value = value * 256 + (bytes[i + k] ?? 0)
    if (value === 0 && count === 4) {
      out.push('z')
      continue
    }
    let group = ''
    for (let k = 0; k < 5; k++) {
      group = String.fromCharCode(33 + value % 85) + group
      value = Math.floor(value / 85)
    }
    out.push(group.slice(0, count + 1))
  }
  return `${out.join('')}~>`
}
/** Always the same, so it is made once. */
let sky: string | undefined

export function exportPdf(report: Report): Uint8Array<ArrayBuffer> {
  let replaced = 0
  const pages = buildPages(report, (text, exact) => {
    const result = encode(text, exact)
    replaced += result.replaced
    return result.text
  })
  const { sheets, targets } = layout(pages, replaced)
  sky ??= ascii85(PICTURE.base64)

  const stream = (dictionary: string, content: string) => `<< ${dictionary}/Length ${content.length} >>\nstream\n${content}\nendstream`
  const outline = ([['Overview', 'overview'], [pages.words.title, 'coverage'], ['Findings', 'findings'], ['Scenarios', 'scenarios'], ['Evidence', 'e0'], ['Mission record', 'record']] as const)
    .filter(([, target]) => targets.has(target))
  // Objects 1 to 10 are fixed, then the outline. Each page then takes two: the page and its content.
  const firstPage = 11 + outline.length
  const destination = (target: string) => {
    const { sheet, y } = targets.get(target)!
    return `[${firstPage + sheet * 2} 0 R /XYZ 0 ${flip(Math.max(0, y))} null]`
  }
  const font = (name: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /Lang (en) /Outlines 10 0 R >>',
    `<< /Type /Pages /Count ${sheets.length} /Kids [${sheets.map((_, i) => `${firstPage + i * 2} 0 R`).join(' ')}] >>`,
    font('Helvetica'), font('Helvetica-Bold'), font('Courier'), font('Courier-Bold'),
    `<< /Title ${literal(fileTitle(report))} /Producer (@argyne/core) >>`,
    stream(`/Type /XObject /Subtype /Image /Width ${PICTURE.width} /Height ${PICTURE.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCII85Decode /DCTDecode] `, sky),
    stream(`/Type /XObject /Subtype /Form /BBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F2 4 0 R /F4 6 0 R >> >> `, headline(pages.service)),
    `<< /Type /Outlines /Count ${outline.length} /First 11 0 R /Last ${firstPage - 1} 0 R >>`,
    ...outline.map(([name, target], i) => `<< /Title (${name}) /Parent 10 0 R${i > 0 ? ` /Prev ${10 + i} 0 R` : ''}${
      i < outline.length - 1 ? ` /Next ${12 + i} 0 R` : ''} /Dest ${destination(target)} >>`),
  ]
  sheets.forEach((sheet, i) => {
    const links = sheet.links.map(({ x, y, width, height, to }) =>
      `<< /Type /Annot /Subtype /Link /Rect [${n(x)} ${flip(y + height)} ${n(x + width)} ${flip(y)}] /Border [0 0 0] /Dest ${destination(to)} >>`)
    const content = [
      written(sheet.draw.map((part) => (typeof part === 'function' ? part() : part))), '/Top Do', written(furniture(pages, i + 1, sheets.length)),
    ].join('\n')
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R /F4 6 0 R >> /XObject << /Top 9 0 R${
        i === 0 ? ' /Sky 8 0 R' : ''} >> >>${links.length > 0 ? ` /Annots [${links.join(' ')}]` : ''} /Contents ${firstPage + i * 2 + 1} 0 R >>`,
      stream('', content),
    )
  })

  // Everything written is ASCII, so string positions are byte offsets.
  const parts = ['%PDF-1.4\n']
  let position = parts[0]!.length
  const offsets = objects.map((object, i) => {
    const start = position
    const text = `${i + 1} 0 obj\n${object}\nendobj\n`
    parts.push(text)
    position += text.length
    return start
  })
  parts.push(
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`,
    offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join(''),
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${position}\n%%EOF\n`,
  )
  return new Uint8Array(new TextEncoder().encode(parts.join('')))
}
