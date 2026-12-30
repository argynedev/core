/** PROVING GROUND on one contract: the fixed examples, and what every export says about such a report. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NOT_TRIED_EXAMPLES, TRIED_EXAMPLES } from '../fixtures/tried.ts'
import {
  assertTrialInput, assertTrialResult, badgesOf, exportHtml, exportMarkdown, exportPdf, howManyTried, isTrial, nothingFound, NOT_TRIED, SCENARIO_IDS, TRIAL_LINE, TRIAL_NOTICE, triesOf, triesSentence, trialNetwork, validateReport, type Report, type ReportV2, type Tried,
} from '../src/index.ts'
import { contractReport } from './support/contract.ts'
import { pdfPages, pdfText } from './support/pdf.ts'

const squash = (text: string) => text.replace(/\s+/g, '')
const read = {
  html: (r: Report) => exportHtml(r).replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' '),
  markdown: (r: Report) => exportMarkdown(r).replaceAll('<!-- -->', '').replace(/\\(.|\n)/g, '$1'),
  pdf: (r: Report) => pdfText(exportPdf(r)),
}
/** Twelve scenarios. The first `open` ones after the copy were not tried. */
const quiet = (tries: number | undefined, open = 0): ReportV2 => {
  const value: ReportV2 = { ...contractReport(), service: 'PROVING GROUND', findings: [], evidence: [], coverage: open ? 'partial' : 'complete' }
  value.agents = value.agents.map((run) => ({ ...run, status: open && run.callsign === 'SENTINEL' ? 'incomplete' : 'completed' }))
  value.assessments = SCENARIO_IDS.map((id, i) => i === 0
    ? { id: 'nexus.tried-copy', agent: 'NEXUS', check: 'Compare the code of the copy', status: 'assessed', reason: `A fresh copy was made.${tries === undefined ? '' : ` ${triesSentence(tries)}`}` }
    : { id: `sentinel.tried-${id}`, agent: 'SENTINEL', check: `Try ${id}`, status: i <= open ? 'not_assessed' : 'assessed', reason: 'Made up for this test.' })
  assert.deepEqual(validateReport(value, { profile: 'full' }), [])
  return value
}

test('every example has the agreed form, and all five reasons are there', () => {
  assert.equal(Object.keys(TRIED_EXAMPLES).length, 40)
  for (const [name, example] of Object.entries(TRIED_EXAMPLES)) assert.doesNotThrow(() => assertTrialResult(example), name)
  assert.deepEqual(Object.keys(NOT_TRIED_EXAMPLES), [...NOT_TRIED])
  for (const example of Object.values(NOT_TRIED_EXAMPLES)) assertTrialResult(example)
})

test('the examples keep the rules of the engine', () => {
  for (const [name, { tried }] of Object.entries(TRIED_EXAMPLES) as [string, { tried: Tried }][]) {
    for (const { id, state, numbers, ways } of tried.scenarios) {
      const where = `${name}, ${id}`
      if (state === 'not_tried') assert.equal(ways.length, 0, where)
      // `open` alone can be as expected with a way: the call that opened it.
      if (state === 'expected') assert.ok(ways.every(({ effect }) => effect === 'opens') && (id === 'open' || ways.length === 0), where)
      if ('singles' in numbers) assert.equal(numbers.calls, numbers.singles! + numbers.pairs! + (numbers.rows ?? 0), where)
      for (const { steps } of ways) for (const { by } of steps) assert.ok(['buyer', 'stranger', 'pool', 'another contract', 'the contract', 'clock', ...tried.roles].includes(by), `${where}: ${by}`)
    }
  }
})

test('nothing found is told about the tries and not about the contract', () => {
  const cases: [number | undefined, number, string][] = [
    [1234, 0, 'Nothing was found in 1,234 tries on the copy.'], [1, 0, 'Nothing was found in 1 try on the copy.'],
    [0, 0, 'Nothing was found on the copy.'], [undefined, 0, 'Nothing was found on the copy.'],
    [550, 1, 'Nothing was found in 550 tries on the copy. 1 of 12 scenarios was not tried.'], [550, 3, 'Nothing was found in 550 tries on the copy. 3 of 12 scenarios were not tried.'],
    // What somebody can do against a buyer was not tried: that comes first.
    [550, 6, '6 of 12 scenarios could not be tried on the copy, so this result is not complete. Nothing was found in the 550 tries that were made.'],
    [1, 11, '11 of 12 scenarios could not be tried on the copy, so this result is not complete. Nothing was found in the one try that was made.'],
    [undefined, 7, '7 of 12 scenarios could not be tried on the copy, so this result is not complete. Nothing was found in what was tried.'],
  ]
  for (const [tries, open, says] of cases) {
    const value = quiet(tries, open)
    assert.equal(nothingFound(value), says)
    assert.equal(triesOf(value), tries)
    for (const [format, text] of Object.entries(read)) assert.ok(squash(text(value)).includes(squash(says)), format)
  }
  for (const id of ['stop', 'fee', 'take', 'create', 'stranger', 'given-up', 'sell']) {
    const value = quiet(550)
    value.coverage = 'partial'; value.assessments!.find((one) => one.id.endsWith(`tried-${id}`))!.status = 'not_assessed'
    assert.equal(nothingFound(value).startsWith('1 of 12 scenarios could not be tried'), ['stop', 'fee', 'take', 'create'].includes(id), id)
  }
  assert.equal(triesOf(contractReport()), undefined)
})

for (const simulation of [false, true]) {
  test(`every export says what was tried, with both facts about the copy, and no verdict: ${simulation ? 'simulated' : 'real'}`, () => {
    const value = { ...quiet(1234, 2), simulation }
    for (const [format, text] of Object.entries(read)) {
      const all = squash(text(value))
      assert.equal(all.includes(squash(TRIAL_NOTICE)), !simulation, format)
      assert.ok(all.includes(squash(TRIAL_LINE)), format)
      assert.doesNotMatch(text(value), /No findings were recorded|what is published for one contract|earlier version|\bsafe\b|\bpassed\b|\bverified\b/i, format)
    }
    // On the cover as well, where somebody may stop reading.
    assert.ok(squash(pdfPages(exportPdf(value))[0]!.join(' ')).includes(squash(TRIAL_LINE)))
    assert.ok(squash(exportHtml(value).split('</section>')[0]!).includes(squash(TRIAL_LINE)))
  })
}

test('AEGIS and a comparison of recorded scenarios are no trial', () => {
  assert.equal(isTrial(quiet(1)), true)
  assert.equal(isTrial(contractReport()), false)
  for (const text of Object.values(read)) assert.ok(!squash(text({ ...contractReport(), findings: [], evidence: [] })).includes(squash(TRIAL_LINE)))
})

const found = (one: Tried, id: string) => one.scenarios.find((entry) => entry.id === id)!
test('a result that contradicts itself is refused, and an honest one that looks odd is not', () => {
  const fits = (change: (tried: Tried) => void, name: keyof typeof TRIED_EXAMPLES = 'nothing-found') => {
    const value = structuredClone(TRIED_EXAMPLES[name]) as { tried: Tried }
    change(value.tried)
    try { assertTrialResult(value); return true } catch (error) { assert.ok(error instanceof TypeError); return false }
  }
  assert.ok(fits(() => {}))
  assert.ok(!fits((t) => { t.sameCode = false }))
  assert.ok(!fits((t) => { t.sameCode = null }))
  assert.ok(fits((t) => { t.sameCode = null; found(t, 'copy').state = 'not_tried' }))
  for (const [id, name, value] of [
    ['send', 'arrives', 99], ['buy', 'arrives', 0], ['sell', 'arrives', 0], ['sell', 'day', 99], ['sell', 'again', 0], ['sell', 'others', 89], ['sell', 'later', 0], ['sell', 'small', 5], ['sell', 'deep', 0], ['sell', 'shallow', 89], ['sell', 'limited', 1], ['sell', 'unsure', 1],
    ['sell', 'elsewhere', 0], ['open', 'buyOnly', 1], ['open', 'onlyNamed', 1], ['open', 'closed', 1], ['sell', 'outside', 1], ['open', 'outside', 4], ['fee', 'outside', 2], ['buy', 'outside', 4], ['buy', 'guess', 1], ['send', 'guess', 1], ['test-look', 'chain', 0], ['given-up', 'still', 1], ['given-up', 'exists', 0],
  ] as const) {
    assert.ok(!fits((t) => { found(t, id).numbers[name] = value }), `${id} ${name} ${value}`)
    // The same number beside another state is no contradiction.
    assert.ok(fits((t) => { found(t, id).numbers[name] = value; found(t, id).state = 'other' }), `${id} ${name} ${value}`)
    assert.ok(fits((t) => { delete found(t, id).numbers[name] }), `${id} without ${name}`)
  }
  // What nobody knows is not told as nothing.
  for (const [id, name] of [['stop', 'asksOthers'], ['stop', 'unlistedUnknown'], ['stop', 'leftOut'], ['fee', 'opaque'], ['take', 'unlistedUnknown'], ['create', 'unknown'], ['stop', 'valueUnknown'], ['fee', 'madeUnknown'], ['take', 'forwarder'], ['fee', 'borrows'], ['take', 'borrows'], ['create', 'borrows']] as const) {
    assert.deepEqual((['expected', 'not_tried'] as const).map((state) => fits((t) => { const one = found(t, id); one.numbers = { ...one.numbers, [name]: 1 }; one.state = state })), [false, true], `${id} ${name}`)
  }
  assert.ok(!fits((t) => { found(t, 'stop').state = 'expected' }, 'stop-after-two-calls'))
  for (const name of ['left', 'poolLeft']) assert.deepEqual([100, 100.01].map((value) => fits((t) => { found(t, 'take').numbers[name] = value; found(t, 'take').state = 'other' })), [true, false], name)
  // Closed for days: every early moment is 0, and the sale is as expected.
  assert.deepEqual(['nextBlock', 'tenSeconds', 'day'].map((name) => found(TRIED_EXAMPLES['opens-after-days'].tried, 'sell').numbers[name]), [0, 0, 0])
})

test('the names of a place outside and the address of a copy are optional, and checked', () => {
  const fits = (outside: unknown) => { try { assertTrialResult({ tried: { ...TRIED_EXAMPLES['sold-in-another-place'].tried, outside } }); return true } catch (error) { assert.ok(error instanceof TypeError); return false } }
  assert.deepEqual([[], ['curve()'], ['a()', 'b()', 'c()'], ['a()', 'b()', 'c()', 'd()'], 'curve()', [7], ['<b>'], undefined].map(fits), [true, true, true, false, false, false, false, false])
  const input = { version: 1, chain: 4663, constructorInputs: [], creation: '60', values: '', runtime: null, fixedAt: [], functions: [] }
  const takes = (more: object) => { try { assertTrialInput({ ...input, ...more }); return true } catch (error) { assert.ok(error instanceof TypeError); return false } }
  assert.deepEqual([{}, { at: 'ab'.repeat(20) }, { at: `0x${'ab'.repeat(20)}` }, { at: 'AB'.repeat(20) }, { at: 'ab' }, { at: undefined }, { where: 'ab'.repeat(20) }].map(takes), [true, true, false, false, false, false, false])
})

test('the largest result of the engine fits, and one more does not', () => {
  const made = (steps: number, numbers: number) => {
    const value = structuredClone(TRIED_EXAMPLES['works-after-giving-up']) as { tried: Tried }, one = found(value.tried, 'given-up'), [step] = one.ways[0]!.steps
    one.ways[0]!.steps = Array.from({ length: steps }, () => ({ ...step! }))
    found(value.tried, 'sell').numbers = Object.fromEntries(Array.from({ length: numbers }, (_, i) => [`more${String.fromCharCode(97 + i % 26, 97 + Math.floor(i / 26))}`, 100]))
    return () => assertTrialResult(value)
  }
  // Three calls that give up a say, two waits, two calls, one later look, and what a new buyer does.
  assert.doesNotThrow(made(10, 20))
  assert.doesNotThrow(made(12, 30))
  assert.throws(made(13, 20), TypeError)
  assert.throws(made(10, 31), TypeError)
})

/** `open` not tried, `sell` with one finding, the rest without. */
function mixed(): ReportV2 {
  const value = quiet(550, 1), release = value.releases.head.release
  value.assessments.unshift({ id: 'sentinel.source', agent: 'SENTINEL', check: 'Read the published source', status: 'assessed', reason: `Sourcify states an exact match. This was read for ${release.slice(0, 42)} on Robinhood Chain.` })
  value.evidence = [{ id: 'ev-1', path: 'chain/tried.json', release, pointer: '/scenarios/6', excerpt: 'owner(): setGuard(true) -> done; buyer: sell 100 -> refused' }]
  value.findings = [{ id: 'f-1', agent: 'SENTINEL', title: 'On the copy, selling could be stopped', evidence: ['ev-1'], detail: 'On the copy, a buyer could no longer sell.', impact: 'high', confidence: 'high', recommendation: 'Look up who the owner is now.' }]
  assert.deepEqual(validateReport(value, { profile: 'full' }), [])
  return value
}
test('each scenario has one badge, from the report alone, and the reading of the source is none', () => {
  const value = mixed(), all = badgesOf(value)
  assert.deepEqual(all.map(({ id }) => id), SCENARIO_IDS)
  assert.deepEqual(all.map(({ index }) => index), SCENARIO_IDS.map((_, i) => i))
  assert.deepEqual(all.map(({ badge }) => badge), SCENARIO_IDS.map((id) => (id === 'open' ? 'Not tried' : id === 'stop' ? 'Found' : 'Nothing found')))
  assert.deepEqual(all.find(({ id }) => id === 'stop')!.evidence.map(({ id }) => id), ['ev-1'])
  assert.equal(howManyTried(value), '1 of 12 scenarios was not tried.')
  assert.equal(howManyTried(quiet(1)), 'All 12 scenarios were tried on the copy.')
  // A second way counts for its scenario, and /scenarios/1 is not /scenarios/11.
  value.evidence[0]!.pointer = '/scenarios/11/ways/2'
  assert.deepEqual(badgesOf(value).filter(({ badge }) => badge === 'Found').map(({ id }) => id), ['given-up'])
  assert.deepEqual(badgesOf(contractReport()), [])
})

test('the exports show the badges, count twelve scenarios, name the network and never look like a verdict', () => {
  const value = mixed(), html = exportHtml(value), markdown = exportMarkdown(value), pdf = pdfPages(exportPdf(value))
  assert.equal(trialNetwork(value), 'Robinhood Chain')
  const cards = [...html.matchAll(/<h4 dir="auto">([^<]+)<\/h4><span class="badge[^"]*">([^<]+)<\/span>/g)].map(([, name, badge]) => [name, badge])
  assert.deepEqual(cards, badgesOf(value).map(({ check, badge }) => [check.check, badge]))
  const results = [...markdown.matchAll(/^- \*\*Result:\*\* (.+)$/gm)].map(([, badge]) => badge)
  assert.deepEqual(results, badgesOf(value).map(({ badge }) => badge))
  const printed = pdf.flat().filter((line) => ['Found', 'Nothing found', 'Not tried'].includes(line))
  assert.deepEqual(['Found', 'Nothing found', 'Not tried'].map((badge) => printed.filter((line) => line === badge).length), [1, 10, 1])
  for (const [format, text] of Object.entries(read)) {
    const all = text(value)
    assert.ok(squash(all).includes('RobinhoodChain'), format)
    assert.ok(squash(all).includes('1of12scenarioswasnottried.'), format)
    // Neither thirteen, nor a good word at the foot of a page, nor the arrows of the evidence.
    assert.doesNotMatch(all, /\b13\b|all scenarios tried|\u2192|->|All tried/i, format)
    assert.ok(squash(all).includes('owner():setGuard(true),done'), format)
  }
  for (const page of pdf) assert.doesNotMatch(page.join(' '), /ALL SCENARIOS/i)
  assert.ok(pdf[0]!.join(' ').includes('Robinhood Chain') && html.split('</section>')[0]!.includes('Robinhood Chain'), 'on the cover')
  assert.match(html, /tried on a copy/i)
  // Green is only in the style that every service has. Here the names of the scenarios do not use it.
  assert.match(html, /\.trial \.check h3, \.trial \.check h4, \.trial \.group \{ color: inherit; \}/)
  assert.match(html, /<body class="trial">/)
  assert.doesNotMatch(exportHtml(contractReport()), /class="trial"|class="badge/)
})

test('a report without the sentence about the network leaves it out', () => {
  assert.equal(trialNetwork(quiet(1)), undefined)
  assert.equal(trialNetwork(contractReport()), undefined)
  for (const text of Object.values(read)) assert.doesNotMatch(text(quiet(1)), /undefined/)
})
