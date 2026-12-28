import { buildDocument, type Block } from './export-model.ts'
import { NAME } from './name.ts'
import type { Report } from './types.ts'

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escape = (text: string) => text.replace(/[&<>"']/g, (char) => ENTITIES[char]!)

/** Marks are isolated, so that their Latin letters do not decide or disturb the direction of the text around them. */
const value = (text: string) => escape(text).replace(/\[U\+[0-9A-F]{4,6}\]/g, '<bdi>$&</bdi>')

const STYLE = `
:root { color-scheme: light dark; }
body { font: 16px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 48rem; padding: 2rem 1rem 4rem; }
h1 { font-size: 1.75rem; line-height: 1.2; }
h2 { border-top: 1px solid; font-size: 1.25rem; margin-top: 2.5rem; padding-top: 1rem; }
h3 { font-size: 1rem; margin: 1.75rem 0 0.5rem; }
h1, h2, h3, p, dd { overflow-wrap: anywhere; white-space: pre-wrap; }
.notice { border: 2px solid; font-weight: 600; padding: 0.75rem 1rem; }
dl { display: grid; gap: 0.25rem 1rem; grid-template-columns: 10rem minmax(0, 1fr); margin: 0 0 1rem; }
dt { font-weight: 600; }
dd { margin: 0; }
@media (max-width: 32rem) { dl { display: block; } dd { margin-bottom: 0.5rem; } }
@media print { body { max-width: none; padding: 0; } h2, h3 { break-after: avoid; } }
`

function render(block: Block): string {
  switch (block.kind) {
    case 'title': return `<h1>${escape(block.text)}</h1>`
    case 'notice': return `<p class="notice" role="note">${escape(block.text)}</p>`
    case 'heading': return `<h${block.level} dir="auto">${value(block.text)}</h${block.level}>`
    case 'text': return `<p>${escape(block.text)}</p>`
    case 'facts': return `<dl>\n${block.rows.map(([label, text]) => `<dt>${escape(label)}</dt><dd dir="auto">${value(text)}</dd>`).join('\n')}\n</dl>`
  }
}

/** A complete HTML page with no scripts, links or remote resources. */
export function exportHtml(report: Report): string {
  const body = buildDocument(report).map(render).join('\n')
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Simulated ${escape(NAME)} report ${escape(report.missionId)}</title>
<style>${STYLE}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`
}
