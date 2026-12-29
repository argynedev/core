/**
 * A small PDF 1.4 writer: no dependencies, no timestamps, no compression, so equal reports give equal
 * bytes. It uses the standard Helvetica fonts, which PDF viewers supply and which cover Western
 * European text only. Every other character is printed as its code point, for example [U+4E2D],
 * and the document says so on its first page.
 */
import { buildDocument, codePoint, fileTitle, RULE_CHECK_NOTICE, visible, type Block } from './export-model.ts'
import type { Report } from './types.ts'

const PAGE = { width: 595, height: 842, margin: 50, bottom: 60 } // A4 in points
const VALUE_X = 170
const VALUE_WIDTH = PAGE.width - PAGE.margin - VALUE_X

type FontName = 'F1' | 'F2'

/** Advance widths for WinAnsi bytes 0x20 to 0xFF, in thousandths of the font size. */
const WIDTHS: Record<FontName, readonly number[]> = {
  F1: [
    278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
    1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
    333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
    556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 0,
    556, 0, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0,
    0, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 0, 500, 667,
    278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333,
    400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611,
    667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
    722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
    556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
  ],
  F2: [
    278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
    556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
    975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
    667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
    333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
    611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 0,
    556, 0, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0,
    0, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 0, 500, 667,
    278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333,
    400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611,
    722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
    722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
    556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278,
    611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556,
  ],
}

/** WinAnsi bytes 0x80 to 0x9F. Zero marks the unassigned ones. */
const HIGH = [
  0x20ac, 0, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0, 0x017d, 0,
  0, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0, 0x017e, 0x0178,
]
const WIN_ANSI = new Map<number, number>()
for (let byte = 0x20; byte <= 0x7e; byte++) WIN_ANSI.set(byte, byte)
for (let byte = 0xa1; byte <= 0xff; byte++) WIN_ANSI.set(byte, byte)
WIN_ANSI.delete(0xad) // The soft hyphen would look like a hyphen, and the no-break space (0xA0) like a space.
HIGH.forEach((code, i) => { if (code > 0) WIN_ANSI.set(code, 0x80 + i) })

/**
 * Turns text into WinAnsi characters (one per byte) and counts what it had to print as a code point.
 * Nothing is replaced silently. The text is not normalised, because that would turn some characters
 * into others that only look alike. The characters "[U+" in the input are marked too, so that text
 * cannot imitate a code point.
 *
 * In exact text, every character must stay recognisable. Line breaks are marked, and so are spaces that
 * would be lost at either end or at a wrapped line.
 */
function encode(text: string, exact: boolean): { text: string; replaced: number } {
  const source = exact ? text : text.replace(/\r\n/g, '\n')
  const attempt = (markSpaces: boolean) => {
    const first = source.search(/[^ ]/)
    const last = source.trimEnd().length
    let out = ''
    let replaced = 0
    let run: string[] = []
    const flush = () => {
      if (run.length > 0) out += `[${run.join(' ')}]`
      replaced += run.length
      run = []
    }
    let position = 0
    for (const char of source) {
      const at = position
      position += char.length
      const byte = char === '\n' && !exact ? 0x0a : WIN_ANSI.get(char.codePointAt(0)!)
      const lost = char === ' ' && exact && (markSpaces || at < first || at >= last)
      if (visible(char) !== char) { // hidden characters look the same as in the other exports
        flush()
        out += `[${codePoint(char)}]`
        replaced++
      } else if (byte === undefined || lost || (char === '[' && source.startsWith('[U+', at))) run.push(codePoint(char))
      else {
        flush()
        out += String.fromCharCode(byte)
      }
    }
    flush()
    return { text: out, replaced }
  }
  const result = attempt(false)
  return exact && widthOf(result.text, 'F1') * 10 > VALUE_WIDTH * 1000 ? attempt(true) : result
}

/**
 * The width in thousandths of the font size. These are whole numbers, so a text and its parts add up
 * to exactly the same width.
 */
function widthOf(text: string, font: FontName): number {
  let total = 0
  for (let i = 0; i < text.length; i++) total += WIDTHS[font][text.charCodeAt(i) - 0x20] ?? 0
  return total
}

/** Breaks at spaces, and inside a word only when the word is wider than a line. */
function wrap(text: string, font: FontName, size: number, width: number): string[] {
  const fits = (units: number) => units * size <= width * 1000
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    let used = 0
    for (const token of paragraph.match(/ +|[^ ]+/g) ?? []) {
      const wide = widthOf(token, font)
      if (fits(used + wide)) {
        line += token
        used += wide
        continue
      }
      if (token.startsWith(' ')) { // a break replaces the spaces it falls on
        lines.push(line)
        line = ''
        used = 0
        continue
      }
      if (line.trim() !== '') {
        lines.push(line.trimEnd())
        line = ''
        used = 0
      }
      for (const char of token) {
        const step = widthOf(char, font)
        if (!fits(used + step) && line !== '') {
          lines.push(line)
          line = ''
          used = 0
        }
        line += char
        used += step
      }
    }
    lines.push(line)
  }
  return lines
}

/** A PDF literal string in plain ASCII. */
function literal(text: string): string {
  return `(${text.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, (char) => `\\${char.charCodeAt(0).toString(8).padStart(3, '0')}`)})`
}

function layout(blocks: Block[]): string[][] {
  const pages: string[][] = [[]]
  let y = PAGE.height - PAGE.margin
  const newPage = () => {
    pages.push([])
    y = PAGE.height - PAGE.margin
  }
  const room = (height: number) => { if (y - height < PAGE.bottom) newPage() }
  const draw = (text: string, x: number, font: FontName, size: number) => {
    if (text.trim() !== '') pages.at(-1)!.push(`BT /${font} ${size} Tf ${x} ${y} Td ${literal(text)} Tj ET`)
  }
  const paragraph = (text: string, font: FontName, size: number, leading: number) => {
    for (const line of wrap(text, font, size, PAGE.width - 2 * PAGE.margin)) {
      room(leading)
      y -= leading
      draw(line, PAGE.margin, font, size)
    }
  }
  for (const block of blocks) {
    switch (block.kind) {
      case 'title':
        paragraph(block.text, 'F2', 18, 24)
        y -= 6
        break
      case 'notice':
        paragraph(block.text, 'F2', 10, 14)
        y -= 8
        break
      case 'heading': {
        const [size, leading, gap] = block.level === 2 ? [14, 18, 14] : [11, 15, 8]
        // Keep a heading with the first lines that follow it.
        const height = wrap(block.text, 'F2', size, PAGE.width - 2 * PAGE.margin).length * leading
        room(Math.min(gap + height + 45, 400))
        y -= gap
        paragraph(block.text, 'F2', size, leading)
        y -= 3
        break
      }
      case 'text':
        paragraph(block.text, 'F1', 10, 14)
        y -= 6
        break
      case 'facts': {
        const rows = block.rows.map(([label, value]) => ({ label, lines: wrap(value, 'F1', 10, VALUE_WIDTH) }))
        // Keep a short group on one page. A long one starts here and continues overleaf.
        const height = rows.reduce((total, row) => total + row.lines.length * 14, 0)
        if (height <= 200) room(height)
        for (const { label, lines } of rows) {
          lines.forEach((line, i) => {
            room(14)
            y -= 14
            if (i === 0) draw(label, PAGE.margin, 'F2', 10)
            draw(line, VALUE_X, 'F1', 10)
          })
        }
        y -= 8
        break
      }
    }
  }
  return pages
}

export function exportPdf(report: Report): Uint8Array<ArrayBuffer> {
  let replaced = 0
  const blocks = buildDocument(report, (text, exact) => {
    const result = encode(text, exact)
    replaced += result.replaced
    return result.text
  })
  if (replaced > 0) {
    blocks.splice(2, 0, {
      kind: 'notice',
      text: `This PDF cannot draw ${replaced} character${replaced === 1 ? '' : 's'} used in the report. Each one is printed as its Unicode code point, for example [U+4E2D]. The JSON report contains the original text.`,
    })
  }

  const pages = layout(blocks)
  // Objects 1 to 5 are fixed. Each page then takes two: the page and its content.
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R /Lang (en) >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Title ${literal(fileTitle(report))} /Producer (@argyne/core) >>`,
  ]
  pages.forEach((lines, i) => {
    const last = `Coverage: ${report.coverage}. Page ${i + 1} of ${pages.length}`
    // The longer notice needs a line of its own.
    const footer = report.simulation ? [`Simulated result. ${last}`] : [RULE_CHECK_NOTICE, last]
    const content = [
      ...lines, ...footer.map((line, n) => `BT /F1 8 Tf ${PAGE.margin} ${32 + (footer.length - 1 - n) * 10} Td ${literal(line)} Tj ET`),
    ].join('\n')
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.width} ${PAGE.height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + i * 2} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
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
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${position}\n%%EOF\n`,
  )
  return new Uint8Array(new TextEncoder().encode(parts.join('')))
}
