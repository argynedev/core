/**
 * SHA-256 (FIPS 180-4) in plain TypeScript: synchronous, and free of Node imports so that a browser
 * can use it. tests/digest.test.ts checks it against node:crypto and Python's hashlib.
 */

/**
 * The first 32 bits of the fractional parts of the nth roots of the first primes. A double leaves at
 * least 17 spare bits here, so small differences in Math.cbrt between engines cannot matter.
 */
function rootConstants(count: number, root: (n: number) => number): Uint32Array {
  const out = new Uint32Array(count)
  let found = 0
  for (let n = 2; found < count; n++) {
    let prime = true
    for (let d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break }
    if (!prime) continue
    const value = root(n)
    out[found++] = Math.floor((value - Math.floor(value)) * 0x100000000)
  }
  return out
}

const K = rootConstants(64, Math.cbrt)
const INITIAL = rootConstants(8, Math.sqrt)

function compress(state: Uint32Array, w: Uint32Array, view: DataView, offset: number): void {
  for (let i = 0; i < 16; i++) w[i] = view.getUint32(offset + i * 4)
  for (let i = 16; i < 64; i++) {
    const a = w[i - 15]!
    const b = w[i - 2]!
    const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)
    const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10)
    w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) | 0
  }
  let a = state[0]! | 0, b = state[1]! | 0, c = state[2]! | 0, d = state[3]! | 0
  let e = state[4]! | 0, f = state[5]! | 0, g = state[6]! | 0, h = state[7]! | 0
  for (let i = 0; i < 64; i++) {
    const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
    const t1 = (h + s1 + ((e & f) ^ (~e & g)) + K[i]! + w[i]!) | 0
    const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
    const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) | 0
    h = g; g = f; f = e; e = (d + t1) | 0
    d = c; c = b; b = a; a = (t1 + t2) | 0
  }
  state[0] = state[0]! + a
  state[1] = state[1]! + b
  state[2] = state[2]! + c
  state[3] = state[3]! + d
  state[4] = state[4]! + e
  state[5] = state[5]! + f
  state[6] = state[6]! + g
  state[7] = state[7]! + h
}

/** A digest fed in pieces, so that large data never has to exist in one block. */
export interface Hasher {
  update(bytes: Uint8Array): void
  /** Ends the digest. Call it once, after the last update. */
  hex(): string
}

export function createHasher(): Hasher {
  const state = INITIAL.slice()
  const w = new Uint32Array(64)
  const block = new Uint8Array(64)
  const blockView = new DataView(block.buffer)
  let length = 0
  let held = 0 // bytes waiting in `block`

  const update = (bytes: Uint8Array): void => {
    length += bytes.byteLength
    let offset = 0
    if (held > 0) {
      offset = Math.min(64 - held, bytes.byteLength)
      block.set(bytes.subarray(0, offset), held)
      held += offset
      if (held < 64) return
      compress(state, w, blockView, 0)
      held = 0
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    for (; offset + 64 <= bytes.byteLength; offset += 64) compress(state, w, view, offset)
    block.set(bytes.subarray(offset))
    held = bytes.byteLength - offset
  }

  const hex = (): string => {
    const total = length
    const tail = new Uint8Array(held < 56 ? 64 - held : 128 - held)
    tail[0] = 0x80
    const view = new DataView(tail.buffer)
    view.setUint32(tail.length - 8, Math.floor(total / 0x20000000))
    view.setUint32(tail.length - 4, (total << 3) >>> 0)
    update(tail)
    let out = ''
    for (const word of state) out += word.toString(16).padStart(8, '0')
    return out
  }
  return { update, hex }
}

/** Lowercase hex SHA-256 of exactly these bytes. Strings are refused: encode or read bytes first. */
export function digestHex(bytes: Uint8Array): string {
  if (Object.prototype.toString.call(bytes) !== '[object Uint8Array]') {
    throw new TypeError('digestHex needs a Uint8Array of the exact bytes to hash')
  }
  const hasher = createHasher()
  hasher.update(bytes)
  return hasher.hex()
}
