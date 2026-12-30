/**
 * What goes into a trial of PROVING GROUND and what comes out of it. It imports nothing, so the program in the sealed
 * place, the server and the pages can all use it. There is no sentence in it: the words are made elsewhere, so a hostile
 * contract cannot bring one.
 */

export type ScenarioId = 'copy' | 'open' | 'send' | 'buy' | 'sell' | 'test-look' | 'stop' | 'fee' | 'take' | 'create' | 'stranger' | 'given-up'
export type NotTried = 'construction' | 'different' | 'no_coins' | 'time' | 'missing'

/** What the ground program gets. Hex without 0x. */
export interface TrialInput {
  version: 1
  chain: number               // the copy answers with it
  constructorInputs: string[] // declared types, to tell addresses from amounts
  creation: string            // at most 49,152 bytes, without the construction values
  values: string              // the encoded construction values, may be empty
  runtime: string | null      // the code at the address
  fixedAt: [start: number, length: number][]   // places that construction fills in
  functions: { name: string; inputs: string[]; outputs: string[]; changes: boolean }[]
  at?: string                 // 40 letters: the address of the contract. With it the copy stands at the same one
}
export interface Step {
  by: string                  // 'maker' | 'buyer' | 'pool' | 'stranger' | 'owner()' ...
  call: string                // from the published list and our own words: 'setListed(buyer, true)'
  done: boolean
}
export interface Way {
  effect: 'stops-selling' | 'stops-sending' | 'fee' | 'takes' | 'creates' | 'opens'
  steps: Step[]
  arrives?: number            // of 100
  part?: string               // decimal text: new coins as a share of all, or 'any'
  stillAfterGivenUp?: boolean
  usedStandIn: boolean
}
export interface Scenario {
  id: ScenarioId
  state: 'expected' | 'other' | 'not_tried'
  numbers: Record<string, number>   // calls, singles, pairs, pairsOfAll, arrives ...
  ways: Way[]                        // at most 5, the worst first
}
export interface Tried {
  version: 1
  sameCode: boolean | null    // null: Sourcify does not name the places, so it could not be compared
  standIns: number
  roles: string[]
  scenarios: Scenario[]       // always all 12, in the order above
  calls: number
  ended: 'all' | 'calls' | 'gas' | 'clock'
  outside?: string[]          // what the contract calls the place outside of it where a sale is decided: 'curve()'. At most 3
}
export type TrialResult = { tried: Tried } | { notTried: NotTried }

/** The order of `Tried.scenarios`. */
export const SCENARIO_IDS: readonly ScenarioId[] = ['copy', 'open', 'send', 'buy', 'sell', 'test-look', 'stop', 'fee', 'take', 'create', 'stranger', 'given-up']
export const NOT_TRIED: readonly NotTried[] = ['construction', 'different', 'no_coins', 'time', 'missing']

const EFFECTS = ['stops-selling', 'stops-sending', 'fee', 'takes', 'creates', 'opens']
const STATES = ['expected', 'other', 'not_tried']
const ENDS = ['all', 'calls', 'gas', 'clock']
/** Letters of a name, our own words and numbers. Nothing in it can end a line, a tag or a quotation. */
const WORDS = /^[A-Za-z0-9_$?\u2026.,()[\] -]+$/
const HEX = /^(?:[0-9a-f]{2})*$/
/** The engine gives at most 24 numbers, in `sell`. A new one must not turn a finished trial into a fault of ours. */
const MOST_NUMBERS = 30
/** Three calls that give up a say, two waits, two calls, one later look and what a new buyer does: 10 at most. */
const MOST_STEPS = 12
/** Shares of a sale. In one that is as expected none of them is lower than this. */
const SHARES_OF_SALE = ['arrives', 'all', 'again', 'approved', 'others', 'second', 'parts', 'busy', 'later', 'small', 'deep', 'shallow']
/** These are the same in one that is as expected, but they can all be 0: then a buyer had to wait longer, which `waited` in `open` says. */
const MOMENTS = ['nextBlock', 'tenSeconds', 'day']
const ENOUGH = 90
/** Functions of which nobody knows what they can do. Beside one of these, "none" would say too much. */
const UNKNOWN = ['unlistedUnknown', 'unknown', 'opaque', 'leftOut', 'valueUnknown', 'madeUnknown', 'forwarder', 'borrows']

type Fields = Record<string, unknown>

function need(ok: boolean, where: string, what: string): asserts ok {
  if (!ok) throw new TypeError(`${where} must be ${what}`)
}
function fields(x: unknown, where: string, names: readonly string[], optional: readonly string[] = []): Fields {
  need(typeof x === 'object' && x !== null && !Array.isArray(x), where, 'an object')
  const has = Object.keys(x)
  need(names.every((name) => Object.hasOwn(x, name)) && has.every((name) => names.includes(name) || optional.includes(name)), where, `an object with ${names.join(', ')}`)
  return x as Fields
}
function list(x: unknown, where: string, most: number): unknown[] {
  need(Array.isArray(x) && x.length <= most, where, `a list of at most ${most}`)
  return x
}
function text(x: unknown, where: string, most: number, form?: RegExp): string {
  need(typeof x === 'string' && x.length <= most && (!form || form.test(x)), where, `a text of at most ${most} characters in the agreed form`)
  return x
}
function whole(x: unknown, where: string, most: number): number {
  need(typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= most, where, `a whole number from 0 to ${most}`)
  return x
}

export function assertTrialInput(x: unknown): asserts x is TrialInput {
  const input = fields(x, 'input', ['version', 'chain', 'constructorInputs', 'creation', 'values', 'runtime', 'fixedAt', 'functions'], ['at'])
  need(input.version === 1, 'version', '1')
  need(whole(input.chain, 'chain', Number.MAX_SAFE_INTEGER) > 0, 'chain', 'above 0')
  if (Object.hasOwn(input, 'at')) text(input.at, 'at', 40, /^[0-9a-f]{40}$/)
  const types = (value: unknown, where: string) => { for (const type of list(value, where, 100)) text(type, where, 2000) }
  types(input.constructorInputs, 'constructorInputs')
  text(input.creation, 'creation', 2 * 49_152, HEX)
  text(input.values, 'values', 2 * 49_152, HEX)
  const runtime = input.runtime === null ? null : text(input.runtime, 'runtime', 2 * 49_152, HEX)
  for (const place of list(input.fixedAt, 'fixedAt', 5000)) {
    const [start, length] = list(place, 'fixedAt', 2)
    need(whole(start, 'fixedAt', 49_152) + whole(length, 'fixedAt', 49_152) <= (runtime ?? '').length / 2, 'fixedAt', 'inside the code')
  }
  for (const item of list(input.functions, 'functions', 4000)) {
    const one = fields(item, 'functions', ['name', 'inputs', 'outputs', 'changes'])
    text(one.name, 'functions', 20_000)
    types(one.inputs, 'functions')
    types(one.outputs, 'functions')
    need(typeof one.changes === 'boolean', 'functions', 'marked with true or false')
  }
}

export function assertTrialResult(x: unknown): asserts x is TrialResult {
  need(typeof x === 'object' && x !== null, 'result', 'an object')
  if (Object.hasOwn(x, 'notTried')) return need(NOT_TRIED.includes(fields(x, 'result', ['notTried']).notTried as NotTried), 'notTried', 'one of the five reasons')
  const tried = fields(fields(x, 'result', ['tried']).tried, 'tried', ['version', 'sameCode', 'standIns', 'roles', 'scenarios', 'calls', 'ended'], ['outside'])
  need(tried.version === 1, 'version', '1')
  need(tried.sameCode === null || typeof tried.sameCode === 'boolean', 'sameCode', 'true, false or null')
  whole(tried.standIns, 'standIns', 1e6)
  whole(tried.calls, 'calls', 1e6)
  need(ENDS.includes(tried.ended as string), 'ended', ENDS.join(', '))
  for (const role of list(tried.roles, 'roles', 64)) text(role, 'roles', 80, WORDS)
  if (Object.hasOwn(tried, 'outside')) for (const name of list(tried.outside, 'outside', 3)) text(name, 'outside', 80, WORDS)
  const scenarios = list(tried.scenarios, 'scenarios', SCENARIO_IDS.length)
  need(scenarios.length === SCENARIO_IDS.length, 'scenarios', `all ${SCENARIO_IDS.length}`)
  scenarios.forEach((item, i) => {
    const id = SCENARIO_IDS[i]!, one = fields(item, id, ['id', 'state', 'numbers', 'ways'])
    need(one.id === id, id, 'in its place')
    need(STATES.includes(one.state as string), id, STATES.join(', '))
    const numbers = Object.entries(fields(one.numbers, id, [], Object.keys(one.numbers ?? {})))
    need(numbers.length <= MOST_NUMBERS, id, `with at most ${MOST_NUMBERS} numbers`)
    for (const [name, value] of numbers) need(/^[a-zA-Z]{1,20}$/.test(name) && typeof value === 'number' && value >= 0 && value <= Number.MAX_SAFE_INTEGER, id, 'with plain numbers')
    for (const way of list(one.ways, id, 5)) assertWay(way, id)
  })
  assertAgrees(tried as unknown as Tried)
}

/** A result that contradicts itself is a fault of ours. Otherwise a report could say "Nothing found" beside a number that says the opposite. */
function assertAgrees({ sameCode, scenarios }: Tried) {
  // Another code ends a trial before anything is tried, with `different`.
  need(sameCode !== false, 'sameCode', 'true or null after a trial')
  for (const { id, state, numbers, ways } of scenarios) {
    if (id === 'copy') { need(state === (sameCode ? 'expected' : 'not_tried'), id, 'as sameCode says'); continue }
    // `open` alone can have a way without being `other`: the call that opened it.
    need(state === 'other' || ways.length === 0 || (id === 'open' && ways.every(({ effect }) => effect === 'opens')), id, 'other, because it has a way')
    // More than everything cannot be left of what somebody took.
    if (id === 'take') need(['left', 'poolLeft'].every((name) => (numbers[name] ?? 0) <= 100), id, 'as its numbers say')
    if (state !== 'expected') continue
    const is = (name: string, fits: (value: number) => boolean) => { const value = numbers[name]; return value === undefined || fits(value) }
    const fits = id === 'send' ? is('arrives', (n) => n === 100) && is('guess', (n) => n === 0) : id === 'buy' ? is('arrives', (n) => n >= ENOUGH) && ['outside', 'guess'].every((name) => is(name, (n) => n === 0))
      : id === 'sell' ? SHARES_OF_SALE.every((name) => is(name, (n) => n >= ENOUGH)) && ['limited', 'unsure', 'closed', 'outside'].every((name) => is(name, (n) => n === 0)) && numbers.elsewhere === undefined
          && new Set(MOMENTS.flatMap((name) => numbers[name] ?? [])).size < 2
      : id === 'open' ? ['buyOnly', 'onlyNamed', 'closed', 'outside'].every((name) => is(name, (n) => n === 0))
      : id === 'fee' ? is('outside', (n) => n === 0) && UNKNOWN.every((name) => is(name, (n) => n === 0))
      : id === 'stop' || id === 'take' || id === 'create' ? ['asksOthers', ...UNKNOWN].every((name) => is(name, (n) => n === 0))
      : id === 'test-look' ? is('chain', (chain) => is('test', (test) => test === chain)) : id === 'given-up' ? is('still', (n) => n === 0) && is('exists', (n) => n > 0) : true
    need(fits, id, 'as its numbers say')
  }
}

function assertWay(x: unknown, where: string) {
  const way = fields(x, where, ['effect', 'steps', 'usedStandIn'], ['arrives', 'part', 'stillAfterGivenUp'])
  need(EFFECTS.includes(way.effect as string), where, `with an effect of ${EFFECTS.join(', ')}`)
  need(typeof way.usedStandIn === 'boolean', where, 'marked with true or false')
  if (Object.hasOwn(way, 'stillAfterGivenUp')) need(typeof way.stillAfterGivenUp === 'boolean', where, 'marked with true or false')
  if (Object.hasOwn(way, 'arrives')) need(typeof way.arrives === 'number' && way.arrives >= 0 && way.arrives <= 100, where, 'with a share from 0 to 100')
  if (Object.hasOwn(way, 'part')) text(way.part, where, 40, /^(?:any|\d+(?:\.\d+)?)$/)
  for (const item of list(way.steps, where, MOST_STEPS)) {
    const step = fields(item, where, ['by', 'call', 'done'])
    text(step.by, where, 80, WORDS)
    text(step.call, where, 240, WORDS)
    need(typeof step.done === 'boolean', where, 'marked with true or false')
  }
}
