import { buildDocument, codePoint, type Block } from './export-model.ts'
import type { Report } from './types.ts'

/**
 * Markdown readers drop spaces at the ends of a line and merge the ones inside it. In exact text, such
 * as a path, those spaces and any tabs are shown as code points instead.
 */
function markSpaces(line: string): string {
  return line.replace(/^ +| +$|(?<= ) +|\t/g, (run) => [...run].map((char) => `[${codePoint(char)}]`).join(''))
}

/** Escapes one line so that Markdown, inline HTML and automatic links all stay plain text. */
function escapeLine(line: string): string {
  const lead = /^[ \t]*/.exec(line)![0]
  const text = line.slice(lead.length)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/[\\`*_[\]{}|~#$!]/g, '\\$&')
    .replace(/:(?=\S)/g, '\\:') // URL schemes and :emoji: codes
    .replace(/@/g, '&#64;') // mentions and email links
    .replace(/(www)\./gi, '$1\\.') // even inside a word, because renderers link it after an underscore
    .replace(/^[-+=]/, '\\$&') // lists and underlined headings
    .replace(/^(\d+)([.)])/, '$1\\$2')
  return '&nbsp;'.repeat(lead.replace(/\t/g, '    ').length) + text
}

/** Keeps line breaks as hard breaks inside one paragraph or list item. */
function escape(text: string, indent = '', exact = false): string {
  return text.split('\n').map((line) => (line === '' ? '&nbsp;' : escapeLine(exact ? markSpaces(line) : line))).join(`\\\n${indent}`)
}

/** Headings hold a single line, so a line break is shown as a mark instead. */
const heading = (text: string) => escapeLine(text.trim().replace(/\n/g, ' ↵ '))

function render(block: Block): string {
  switch (block.kind) {
    case 'title': return `# ${heading(block.text)}`
    case 'notice': return `> **${escape(block.text, '> ')}**`
    case 'heading': return `${'#'.repeat(block.level)} ${heading(block.text)}`
    case 'text': return escape(block.text)
    case 'facts': return block.rows.map(([label, value, exact]) => `- **${escape(label)}:** ${escape(value, '  ', exact)}`).join('\n')
  }
}

export function exportMarkdown(report: Report): string {
  const out: string[] = []
  let previous: Block | undefined
  for (const block of buildDocument(report)) {
    // Two lists in a row would merge into one, so separate them.
    if (block.kind === 'facts' && previous?.kind === 'facts') out.push('<!-- -->')
    out.push(render(block))
    previous = block
  }
  return `${out.join('\n\n')}\n`
}
