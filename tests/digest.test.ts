import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { canonicalBytes, digestHex, releaseDigest } from '../src/index.ts'
import { SETS, bytesOf, digestIn, jsonOf, mission, report } from './support/fixtures.ts'

const nodeDigest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const SEED_DIGEST = '06e44239f6ccef5c595065834625a364777edefabc7ca1dfe31f9e2eb0aa1040'

test('SHA-256 agrees with node:crypto at every length around the block boundaries', () => {
  for (let length = 0; length <= 300; length++) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 167 + length * 31) & 0xff)
    assert.equal(digestHex(bytes), nodeDigest(bytes), `length ${length}`)
  }
  const large = Uint8Array.from({ length: 3_000_001 }, (_, i) => (i * 7919) >>> 5)
  assert.equal(digestHex(large), nodeDigest(large))
})

test('SHA-256 hashes only the bytes inside a view, and accepts a Buffer', () => {
  const backing = Uint8Array.from({ length: 200 }, (_, i) => i)
  assert.equal(digestHex(backing.subarray(3, 130)), nodeDigest(backing.slice(3, 130)))
  assert.equal(digestHex(Buffer.from('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
})

test('digestHex refuses anything that is not a byte array', () => {
  for (const value of ['abc', [1, 2], new ArrayBuffer(4), new Uint16Array(2), null, undefined, {}]) {
    assert.throws(() => digestHex(value as Uint8Array), TypeError)
  }
})

test('the seed report reproduces the locked digest, from its bytes and from its data', () => {
  assert.equal(digestIn('seed/report.sha256'), SEED_DIGEST)
  assert.equal(digestHex(bytesOf('seed/report.json')), SEED_DIGEST)
  assert.equal(digestHex(canonicalBytes(jsonOf('seed/report.json'))), SEED_DIGEST)
})

test('changing any single byte of the seed report changes its digest', () => {
  const original = bytesOf('seed/report.json')
  for (let i = 0; i < original.length; i++) {
    const copy = Uint8Array.from(original)
    copy[i] = copy[i]! ^ 1
    assert.notEqual(digestHex(copy), SEED_DIGEST, `byte ${i}`)
  }
})

for (const set of SETS) {
  test(`${set} has canonical bytes, its recorded digest and matching release digests`, () => {
    for (const file of ['mission.json', 'report.json', 'replay.json']) {
      assert.deepEqual(canonicalBytes(jsonOf(`${set}/${file}`)), Uint8Array.from(bytesOf(`${set}/${file}`)), file)
    }
    assert.equal(nodeDigest(bytesOf(`${set}/report.json`)), digestIn(`${set}/report.sha256`))
    const { base, head } = mission(set)
    assert.deepEqual(report(set).releases, {
      base: { release: base.release, digest: releaseDigest(base) },
      head: { release: head.release, digest: releaseDigest(head) },
    })
  })
}
