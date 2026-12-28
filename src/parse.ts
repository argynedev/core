import { canonicalBytes, type ValidationIssue } from './canonical.ts'
import type { Profile, Report } from './types.ts'
import { validateReport } from './validate.ts'

export type Parsed<T> = { value: T; issues: [] } | { value: undefined; issues: ValidationIssue[] }

function failure(code: string, message: string): { value: undefined; issues: ValidationIssue[] } {
  return { value: undefined, issues: [{ path: '$', code, message }] }
}

/** Strict UTF-8 and JSON. A byte order mark is refused. Repeated keys are not detected here. */
export function parseJson(bytes: Uint8Array): Parsed<unknown> {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return failure('encoding', 'is not valid UTF-8')
  }
  try {
    return { value: JSON.parse(text) as unknown, issues: [] }
  } catch {
    return failure('json', 'is not valid JSON')
  }
}

/**
 * Reads report bytes as received. Beyond validateReport, this requires the bytes to be canonical,
 * which also exposes repeated keys: JSON.parse keeps only the last one, without any warning.
 */
export function parseReport(bytes: Uint8Array, options: { profile?: Profile } = {}): Parsed<Report> {
  const parsed = parseJson(bytes)
  if (parsed.issues.length > 0) return { value: undefined, issues: parsed.issues }
  const issues = validateReport(parsed.value, options)
  if (issues.length > 0) return { value: undefined, issues }
  const canonical = canonicalBytes(parsed.value)
  if (canonical.length !== bytes.length || canonical.some((byte, i) => byte !== bytes[i])) {
    return failure('not_canonical', 'is not in canonical form (check key order, repeated keys, spacing and the final newline)')
  }
  return { value: parsed.value as Report, issues: [] }
}
