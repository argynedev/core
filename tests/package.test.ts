import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { stripTypeScriptTypes } from 'node:module'
import { digestIn, jsonOf } from './support/fixtures.ts'

const source = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')
const imports = (text: string) => [...text.matchAll(/from '([^']+)'|import\('([^']+)'\)|^import '([^']+)'/gm)].map((m) => m[1] ?? m[2] ?? m[3]!)

/** Every module reachable from the public entry. */
function reachable(): Set<string> {
  const seen = new Set<string>()
  const visit = (name: string) => {
    if (seen.has(name)) return
    seen.add(name)
    for (const target of imports(source(name))) {
      assert.match(target, /^\.\/[\w-]+\.ts$/, `${name} imports ${target}`)
      visit(target.slice(2))
    }
  }
  visit('index.ts')
  return seen
}

test('nothing reachable from the public entry imports Node or a package', () => {
  const modules = reachable()
  assert.ok(modules.size > 8)
  assert.ok(!modules.has('cli.ts'))
  assert.deepEqual(readdirSync(new URL('../src', import.meta.url)).filter((name) => !modules.has(name)), ['cli.ts'])
})

test('the public entry works where Node globals do not exist', () => {
  // Joins the modules into one script and runs it in a realm that has only TextEncoder and TextDecoder.
  const order: string[] = []
  const place = (name: string) => {
    for (const target of imports(source(name))) if (!order.includes(target.slice(2))) place(target.slice(2))
    if (!order.includes(name)) order.push(name)
  }
  place('index.ts')
  const wrapped = order.filter((name) => name !== 'index.ts').map((name) => {
    const code = stripTypeScriptTypes(source(name))
    const names = [...code.matchAll(/^export (?:const|function|class) (\w+)/gm)].map((m) => m[1]!)
    const inputs = [...code.matchAll(/^import \{([^}]+)\}/gm)].flatMap((m) => m[1]!.split(',').map((s) => s.trim())).filter((s) => s !== '' && !s.startsWith('type'))
    const body = code.replace(/^import [\s\S]*? from '[^']+'$/gm, '').replace(/^export /gm, '')
    return `{ const { ${inputs.join(', ')} } = all; ${body}\n; Object.assign(all, { ${names.join(', ')} }) }`
  }).join('\n')
  const context = vm.createContext({ TextEncoder, TextDecoder, input: JSON.stringify(jsonOf('seed/report.json')) })
  const result = vm.runInContext(`const all = {};\n${wrapped}
    const report = JSON.parse(input);
    JSON.stringify([typeof process, typeof Buffer, all.validateReport(report).length, all.digestHex(all.canonicalBytes(report)),
      all.exportHtml(report).length > 0, all.exportMarkdown(report).length > 0, all.exportPdf(report).length > 0])`, context) as string
  assert.deepEqual(JSON.parse(result), ['undefined', 'undefined', 0, digestIn('seed/report.sha256'), true, true, true])
})

test('the package is private, dependency-free and exports what the contract names', async () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.private, true)
  assert.equal(manifest.dependencies, undefined)
  const core = await import('@argyne/core' as string)
  for (const name of ['canonicalBytes', 'digestHex', 'validateReport', 'validateReplay', 'validateMission', 'exportHtml', 'exportPdf', 'exportMarkdown']) {
    assert.equal(typeof core[name], 'function', name)
  }
})
