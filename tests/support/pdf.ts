export const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString('latin1')

/** The content of each page, in order. Every page draws the head of the page last, before its footer. */
export const pageStreams = (bytes: Uint8Array): string[] =>
  [...latin1(bytes).matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => m[1]!).filter((content) => content.includes('\n/Top Do\n'))

/** The strings a PDF draws, page by page, decoded from its own content streams. `body` leaves out the label, which every page after the cover draws first, and the footer. */
export function pdfPages(bytes: Uint8Array, part: 'all' | 'body' = 'all'): string[][] {
  return pageStreams(bytes).map((content, page) =>
    [...(part === 'all' ? content : content.split('\n/Top Do\n')[0]!).matchAll(/Td \(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => {
      const raw = m[1]!.replace(/\\(\d{3}|.)/g, (_, code: string) => (code.length === 3 ? String.fromCharCode(parseInt(code, 8)) : code))
      return new TextDecoder('windows-1252').decode(Buffer.from(raw, 'latin1'))
    }).slice(part === 'body' && page > 0 ? 1 : 0))
}
export const pdfText = (bytes: Uint8Array) => pdfPages(bytes).flat().join(' ')
