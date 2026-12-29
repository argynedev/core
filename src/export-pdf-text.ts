/**
 * Text for the PDF: the standard fonts, which PDF viewers supply, their widths and what they can draw. They cover Western
 * European text only. Every other character is printed as its code point, for example [U+4E2D].
 */
import { codePoint, visible } from './export-model.ts'

/** Helvetica, Helvetica-Bold, Courier and Courier-Bold. */
export type FontName = 'F1' | 'F2' | 'F3' | 'F4'

/** Advance widths for WinAnsi bytes 0x20 to 0xFF, in thousandths of the font size. */
const WIDTHS: Record<'F1' | 'F2', readonly number[]> = {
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

/** Every character of Courier has the same width. */
const MONO = 600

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
 * In exact text, every character must stay recognisable. Line breaks are marked, and so are spaces at either end.
 * Spaces inside it are safe, because exact text is always broken after a fixed number of characters, see `columns`.
 */
export function encode(text: string, exact: boolean): { text: string; replaced: number } {
  const source = exact ? text : text.replace(/\r\n/g, '\n')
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
    const lost = char === ' ' && exact && (at < first || at >= last)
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

/**
 * The width in thousandths of the font size. These are whole numbers, so a text and its parts add up
 * to exactly the same width.
 */
export function widthOf(text: string, font: FontName): number {
  if (font === 'F3' || font === 'F4') return text.length * MONO
  let total = 0
  for (let i = 0; i < text.length; i++) total += WIDTHS[font][text.charCodeAt(i) - 0x20] ?? 0
  return total
}

/** Breaks at spaces, and inside a word only when the word is wider than a line. */
export function wrap(text: string, font: FontName, size: number, width: number): string[] {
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

/**
 * Exact text in Courier, broken after a fixed number of characters and nowhere else. So every space keeps its place, and
 * two different texts never look the same.
 */
export function columns(text: string, count: number): string[] {
  const lines: string[] = []
  for (let at = 0; at === 0 || at < text.length; at += count) lines.push(text.slice(at, at + count))
  return lines
}

/** A PDF literal string in plain ASCII. */
export function literal(text: string): string {
  return `(${text.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, (char) => `\\${char.charCodeAt(0).toString(8).padStart(3, '0')}`)})`
}
