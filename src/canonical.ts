/**
 * Canonical v1 bytes: object keys sorted by UTF-16 code unit, arrays in order, two-space indent,
 * raw UTF-8, one final LF.
 *
 * Keys are written directly in sorted order. Rebuilding a sorted object and passing it to
 * JSON.stringify would not work for every input, because JavaScript objects always list
 * integer-like keys ("9", "10") first and in numeric order.
 */
import { createHasher } from './sha256.ts'
import type { ReleaseSnapshot } from './types.ts'

/** Deeper nesting is refused so that hostile input cannot exhaust the stack. */
export const MAX_DEPTH = 256

/** Missions have a lower limit. It counts the mission itself, a release and its files as three levels. */
export const MAX_MISSION_DEPTH = 64

export interface ValidationIssue {
  /** Where the problem is, for example `$.findings[0].evidence[1]`. */
  path: string
  /** Stable machine-readable category. */
  code: string
  message: string
}

/** Thrown when a value cannot be written as JSON without being altered. */
export class CanonicalError extends TypeError {
  override name = 'CanonicalError'
  readonly issues: ValidationIssue[]
  constructor(issues: ValidationIssue[]) {
    const first = issues[0]
    super(`Not canonical JSON data: ${first ? `${first.path} ${first.message}` : 'unknown reason'}`)
    this.issues = issues
  }
}

/** Validators list this many issues. One more entry, with the code "more", counts the rest. */
export const MAX_ISSUES = 100
const MAX_NAME = 120
const MAX_PATH = 1000

/** True if a cut before this index would separate the two halves of a character above U+FFFF. */
const splitsPair = (text: string, index: number): boolean =>
  /^[\uD800-\uDBFF][\uDC00-\uDFFF]$/.test(text.slice(index - 1, index + 1))

/**
 * The first `length` UTF-16 units of a longer text, or one fewer rather than half a character.
 * A surrogate that has no partner in the text itself is kept.
 */
export function firstPart(text: string, length: number): string {
  return text.slice(0, splitsPair(text, length) ? length - 1 : length)
}

/** The same for the end of a longer text. */
function lastPart(text: string, length: number): string {
  const start = text.length - length
  return text.slice(splitsPair(text, start) ? start + 1 : start)
}

/**
 * Adds a key to a path. A long key is shortened first, keeping both ends. Otherwise one long name with
 * many bad values below it would be scanned and copied once for each of them.
 */
export function childPath(path: string, key: string | number): string {
  if (typeof key === 'number') return `${path}[${key}]`
  const name = key.length > MAX_NAME ? `${firstPart(key, 80)}...${lastPart(key, 37)}` : key
  return /^[A-Za-z_$][\w$]*$/.test(name) ? `${path}.${name}` : `${path}[${JSON.stringify(name)}]`
}

/** Collects issues up to the limit and only counts the ones after it. */
export class IssueList {
  readonly #listed: ValidationIssue[] = []
  #total = 0

  /** The path may be a function, which is only called for an issue that will be listed. */
  add(path: string | (() => string), code: string, message: string): void {
    this.#total++
    if (this.#listed.length >= MAX_ISSUES) return
    const full = typeof path === 'string' ? path : path()
    this.#listed.push({
      path: full.length > MAX_PATH ? `${firstPart(full, 600)}...${lastPart(full, 397)}` : full,
      code,
      message,
    })
  }

  get total(): number {
    return this.#total
  }

  finish(): ValidationIssue[] {
    const rest = this.#total - this.#listed.length
    if (rest === 0) return this.#listed
    const count = rest.toLocaleString('en-US')
    const message = rest === 1 ? `has ${count} more issue that is not listed` : `has ${count} more issues that are not listed`
    return [...this.#listed, { path: '$', code: 'more', message }]
  }
}

/** How many issues there were, including those that a finished list only counts. */
export function issueTotal(issues: ValidationIssue[]): number {
  const last = issues.at(-1)
  return last?.code === 'more' ? issues.length - 1 + Number(last.message.replace(/\D/g, '')) : issues.length
}

function isPlainObject(value: object): boolean {
  const proto: unknown = Object.getPrototypeOf(value)
  // A null prototype, or an Object.prototype from this or another realm.
  return proto === null || (Object.getPrototypeOf(proto) === null && Object.hasOwn(proto as object, 'hasOwnProperty'))
}

/**
 * Lists every place where JSON would drop or alter the value. Never invokes accessors or toJSON.
 * Arrays and objects may be nested `maxDepth` levels, counting the outermost one. The walk stops
 * there, so its own recursion is bounded too. The list is limited, as described at MAX_ISSUES.
 */
export function plainDataIssues(root: unknown, maxDepth = MAX_DEPTH): ValidationIssue[] {
  const issues = new IssueList()
  const ancestors = new Set<object>()
  const trail: (string | number)[] = [] // the path is only written out when there is an issue
  const add = (message: string, ...key: (string | number)[]): void => {
    issues.add(() => [...trail, ...key].reduce<string>(childPath, '$'), 'not_json', message)
  }
  const enter = (key: string | number, value: unknown): void => {
    trail.push(key)
    visit(value)
    trail.pop()
  }

  const visit = (value: unknown): void => {
    switch (typeof value) {
      case 'boolean':
        return
      case 'string':
        if (!value.isWellFormed()) add('contains an unpaired surrogate, which UTF-8 cannot represent')
        return
      case 'number':
        if (!Number.isFinite(value)) add(`is ${value}, which JSON has no form for`)
        else if (Object.is(value, -0)) add('is negative zero, which JSON.stringify would change to 0')
        return
      case 'object':
        break
      default:
        add(`is ${typeof value === 'undefined' ? 'undefined' : `a ${typeof value}`}, which JSON has no form for`)
        return
    }
    if (value === null) return
    if (ancestors.has(value)) return add('refers back to one of its own parents')
    if (trail.length >= maxDepth) return add(`is nested more than ${maxDepth} levels deep`)

    const array = Array.isArray(value)
    if (!array && !isPlainObject(value)) return add('is not a plain object, so JSON would lose its type')
    ancestors.add(value)
    if (array) {
      for (let i = 0; i < value.length; i++) {
        const slot = Object.getOwnPropertyDescriptor(value, i)
        if (!slot) add('is an empty array slot, which JSON.stringify would change to null', i)
        else if (!('value' in slot)) add('is an accessor, not a stored value', i)
        else enter(i, slot.value)
      }
    }
    for (const key of Reflect.ownKeys(value)) {
      if (typeof key === 'symbol') {
        add('has a symbol key, which JSON would drop')
        continue
      }
      if (array) {
        if (key === 'length' || (/^(0|[1-9]\d*)$/.test(key) && Number(key) < value.length)) continue
        add('is a named property on an array, which JSON would drop', key)
        continue
      }
      const property = Object.getOwnPropertyDescriptor(value, key)!
      if (!key.isWellFormed()) add('has a key with an unpaired surrogate, which UTF-8 cannot represent', key)
      if (!property.enumerable) add('is not enumerable, so JSON would drop it', key)
      else if (!('value' in property)) add('is an accessor, not a stored value', key)
      else enter(key, property.value)
    }
    ancestors.delete(value)
  }

  visit(root)
  return issues.finish()
}

/** Text is encoded in pieces of about this many characters. */
const PIECE = 0x10000

/**
 * Passes the canonical bytes to `sink` in pieces. Indentation can make the canonical form of a small
 * nested value many times larger than its JSON, so the whole text is never held in memory.
 */
function writeCanonical(root: unknown, sink: (bytes: Uint8Array) => void): void {
  const issues = plainDataIssues(root)
  if (issues.length > 0) throw new CanonicalError(issues)
  const encoder = new TextEncoder()
  let text = ''
  const put = (part: string): void => {
    text += part
    if (text.length < PIECE) return
    sink(encoder.encode(text))
    text = ''
  }
  const write = (value: unknown, line: string): void => {
    if (value === null || typeof value !== 'object') return put(JSON.stringify(value))
    const inner = `${line}  `
    if (Array.isArray(value)) {
      if (value.length === 0) return put('[]')
      for (let i = 0; i < value.length; i++) {
        put(i === 0 ? `[${inner}` : `,${inner}`)
        write(value[i], inner)
      }
      return put(`${line}]`)
    }
    const record = value as Record<string, unknown>
    const keys = Object.keys(record).sort() // default order compares UTF-16 code units
    if (keys.length === 0) return put('{}')
    keys.forEach((key, i) => {
      put(`${i === 0 ? '{' : ','}${inner}${JSON.stringify(key)}: `)
      write(record[key], inner)
    })
    put(`${line}}`)
  }
  write(root, '\n')
  sink(encoder.encode(`${text}\n`))
}

/** The exact bytes to store, send and hash. Throws CanonicalError if JSON would alter the value. */
export function canonicalBytes(value: unknown): Uint8Array<ArrayBuffer> {
  const pieces: Uint8Array[] = []
  let length = 0
  writeCanonical(value, (piece) => {
    pieces.push(piece)
    length += piece.length
  })
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const piece of pieces) {
    bytes.set(piece, offset)
    offset += piece.length
  }
  return bytes
}

/** The digest used in `report.releases`: SHA-256 of the snapshot's canonical bytes. */
export function releaseDigest(snapshot: ReleaseSnapshot): string {
  const hasher = createHasher()
  writeCanonical(snapshot, hasher.update)
  return hasher.hex()
}
