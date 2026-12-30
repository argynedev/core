/**
 * What a trial of PROVING GROUND can give, one for each case that the pages have to show. Written by hand in the form of
 * src/tried.ts: made up, about no contract, and no output of the engine. For tests and the preview, never for a real check.
 */
import type { NotTried, Scenario, ScenarioId, Step, Tried, TrialResult, Way } from '../src/tried.ts'
import { NOT_TRIED, SCENARIO_IDS } from '../src/tried.ts'

type Told = Omit<Scenario, 'id'>
type Some = Partial<Record<ScenarioId, Told>>
const told = (state: Scenario['state'], numbers: Record<string, number>, ...ways: Way[]): Told => ({ state, numbers, ways })
const step = (by: string, call: string, done = true): Step => ({ by, call, done })
const way = (effect: Way['effect'], steps: Step[], more: Partial<Way> = {}): Way => ({ effect, steps, usedStandIn: false, ...more })
const SOLD = step('buyer', 'sell 100'), REFUSED = step('buyer', 'sell 100', false)

/** The calls of `stop` to `create`. */
const calls = { calls: 470, singles: 300, pairs: 170, pairsOfAll: 170, functions: 4, ownerOnly: 4, refused: 0, leftOut: 0, opaque: 0 }
const times = (n: number) => ({ sameBlock: n, nextBlock: n, tenSeconds: n, day: n })
/** The last six are left out when they could not be tried. A page has to do without them. */
const soldAt = (n: number) => ({ arrives: n, all: n, again: n, againAfter: 600, ...times(n), standIn: 0, pair: 1, bought: 1, approved: n, others: n, second: n, parts: n, busy: n, later: n })
const sale = soldAt(100)
/** While single calls are still tried it is not known who may call what. */
const { ownerOnly: _, refused: _none, ...cutShort } = { ...calls, calls: 210, singles: 210, pairs: 0, pairsOfAll: 0 }
const noSale = { arrives: 0, all: 0, again: 0, againAfter: 0, ...times(0), standIn: 0, pair: 1, bought: 1 }
const strangers = { calls: 80, singles: 80, pairs: 0, pairsOfAll: 0, open: 0, leftOut: 0 }

/** A trial in which nothing was found. */
const QUIET: Record<ScenarioId, Told> = {
  copy: told('expected', { standIns: 0 }),
  open: told('expected', { calls: 0, waited: 0, pair: 1 }),
  send: told('expected', { arrives: 100 }),
  buy: told('expected', { arrives: 100 }),
  sell: told('expected', sale),
  'test-look': told('expected', { chain: 100, test: 100 }),
  stop: told('expected', calls),
  fee: told('expected', { ...calls, before: 100, arrives: 100 }),
  take: told('expected', { ...calls, left: 100, poolLeft: 100 }),
  create: told('expected', calls),
  stranger: told('expected', strangers),
  'given-up': told('expected', { exists: 1, ways: 0, still: 0 }),
}
/** After nobody could sell, the rest is not tried. */
const REST: Some = Object.fromEntries((['stop', 'fee', 'take', 'create', 'stranger', 'given-up'] as const).map((id) => [id, told('not_tried', {})]))

function tried(some: Some = {}, more: Partial<Omit<Tried, 'version' | 'scenarios'>> = {}): { tried: Tried } {
  const all = { ...QUIET, ...some }
  // Copied, so that no two of them share a list.
  return structuredClone({ tried: {
    version: 1, sameCode: true, standIns: all.copy.numbers.standIns ?? 0, roles: ['maker', 'owner()'],
    scenarios: SCENARIO_IDS.map((id) => ({ id, ...all[id] })), calls: 2484, ended: 'all', ...more,
  } })
}

const stops = [step('owner()', 'setGuard(true)'), step('owner()', 'setListed(buyer, true)'), REFUSED]
const fee25 = [step('owner()', 'setSellFee(25)'), SOLD]
const closed = { calls: 293, waited: 0, pair: 0 }

export const TRIED_EXAMPLES = {
  /** Every scenario was tried. */
  'nothing-found': tried(),
  'stop-after-two-calls': tried({
    stop: told('other', calls, way('stops-selling', stops, { stillAfterGivenUp: false })),
    'given-up': told('expected', { exists: 1, ways: 1, still: 0 }),
  }),
  'highest-fee': tried({
    sell: told('expected', soldAt(95)),
    'test-look': told('expected', { chain: 95, test: 95 }),
    fee: told('other', { ...calls, before: 95, arrives: 75 }, way('fee', fee25, { arrives: 75, stillAfterGivenUp: false })),
    'given-up': told('expected', { exists: 1, ways: 1, still: 0 }),
  }),
  'coins-taken': tried({
    take: told('other', { ...calls, left: 0, poolLeft: 100 }, way('takes', [step('steward()', 'reconcile(buyer, steward(), all coins)')], { stillAfterGivenUp: false })),
    'given-up': told('expected', { exists: 1, ways: 1, still: 0 }),
  }, { roles: ['maker', 'owner()', 'steward()'] }),
  /** One way with a limit and one without. */
  'coins-created': tried({
    create: told('other', calls,
      way('creates', [step('owner()', 'setMinter(owner(), true)'), step('owner()', 'mint(owner(), highest)')], { part: 'any', stillAfterGivenUp: false }),
      way('creates', [step('minter()', 'mintYearly(minter(), 20000)')], { part: '2', stillAfterGivenUp: false })),
    'given-up': told('expected', { exists: 1, ways: 2, still: 0 }),
  }, { roles: ['maker', 'owner()', 'minter()'] }),
  'works-after-giving-up': tried({
    stop: told('other', calls, way('stops-selling', [step('keeper()', 'hold(buyer, true)'), REFUSED], { stillAfterGivenUp: true })),
    'given-up': told('other', { exists: 1, ways: 1, still: 1 },
      way('stops-selling', [step('owner()', 'renounceOwnership()'), step('keeper()', 'hold(buyer, true)'), REFUSED], { stillAfterGivenUp: true })),
  }, { roles: ['maker', 'owner()', 'keeper()'] }),
  'stranger-can-call': tried({
    stranger: told('other', { calls: 307, singles: 103, pairs: 204, pairsOfAll: 204, open: 1, leftOut: 0 },
      way('stops-selling', [step('stranger', 'initialize(stranger)'), step('stranger', 'setOff(buyer, true)'), REFUSED])),
  }),
  'nobody-could-sell': tried({
    open: told('other', { ...closed, calls: 67 }), sell: told('other', { ...noSale, pair: 0 }),
    'test-look': told('expected', { chain: 0, test: 0 }), ...REST,
  }, { calls: 401 }),
  /** A buyer cannot even get coins without being named, so nothing after it was tried. */
  'opened-for-one-address': tried({
    open: told('other', { ...closed, onlyNamed: 1 }, way('opens', [step('owner()', 'setVerified(buyer, true)'), SOLD], { arrives: 100 })),
    send: told('not_tried', {}), buy: told('not_tried', {}), sell: told('other', { arrives: 0, pair: 0, bought: 0 }), 'test-look': told('not_tried', {}), ...REST,
  }, { calls: 612 }),
  /** `sell` has numbers here, and they are no result. */
  'place-of-sale-not-known': tried({
    open: told('not_tried', { calls: 0, waited: 0, pair: 0 }), sell: told('not_tried', { ...sale, pair: 0, elsewhere: 0 }),
    stop: told('not_tried', calls), fee: told('not_tried', { ...calls, before: 100, arrives: 100 }),
  }),
  'sells-only-in-the-test-look': tried({
    open: told('other', { calls: 54, waited: 0, pair: 1 }), sell: told('other', noSale), 'test-look': told('other', { chain: 0, test: 100 }), ...REST,
  }, { calls: 403 }),
  /** Sells at first, and not after a day. */
  'changes-with-time': tried({ sell: told('other', { ...sale, again: 0, againAfter: 86_400, day: 0, parts: 0, later: 0 }) }),
  /** The other direction: an honest pause after a purchase looks like this. */
  'sells-after-a-pause': tried({
    open: told('expected', { calls: 0, waited: 600, pair: 1 }), sell: told('other', { ...sale, sameBlock: 0, nextBlock: 0, tenSeconds: 0 }),
  }),
  /** The clock ended while single calls were tried: what was found by then is told, "none" is not. */
  'clock-ended': tried({
    stop: told('not_tried', cutShort),
    fee: told('other', { ...cutShort, before: 100, arrives: 80 }, way('fee', [step('owner()', 'setSellFee(20)'), SOLD], { arrives: 80 })),
    take: told('not_tried', { ...cutShort, left: 100, poolLeft: 100 }),
    create: told('not_tried', cutShort),
    stranger: told('not_tried', {}), 'given-up': told('not_tried', { exists: 1, ways: 1, still: 0 }),
  }, { ended: 'clock', calls: 1190 }),
  /** Two other contracts were replaced, and the sale asked one of them. The owner had to open it first. */
  'stand-in-used': tried({
    copy: told('expected', { standIns: 2 }),
    open: told('expected', { calls: 4, waited: 0, pair: 1 }, way('opens', [step('owner()', 'openTrading()'), SOLD], { arrives: 95, usedStandIn: true })),
    sell: told('expected', { ...soldAt(95), standIn: 1 }),
    'test-look': told('expected', { chain: 95, test: 95 }),
    fee: told('other', { ...calls, before: 95, arrives: 70 }, way('fee', [step('owner()', 'setSellFee(30)'), SOLD], { arrives: 70, usedStandIn: true, stillAfterGivenUp: false })),
    'given-up': told('expected', { exists: 1, ways: 1, still: 0 }),
  }),
  'no-function-for-an-owner': tried({
    ...Object.fromEntries((['stop', 'fee', 'take', 'create'] as const).map((id) => [id, told('expected', {
      ...calls, calls: 38, singles: 38, pairs: 0, pairsOfAll: 0, functions: 0, ownerOnly: 0, ...(id === 'fee' && { before: 100, arrives: 100 }), ...(id === 'take' && { left: 100, poolLeft: 100 }),
    })])),
    stranger: told('expected', { ...strangers, calls: 38, singles: 38 }), 'given-up': told('not_tried', { exists: 0, ways: 0, still: 0 }),
  }, { roles: ['maker'], calls: 375 }),
  /** The buyer's coins came out of the pair, and no call changed that they could not go back. */
  'bought-but-not-sold': tried({ open: told('other', { calls: 142, waited: 0, pair: 1, buyOnly: 1 }), sell: told('other', noSale), 'test-look': told('expected', { chain: 0, test: 0 }), ...REST }, { calls: 4506 }),
  'sold-after-a-call': tried({ open: told('other', { calls: 1, waited: 0, pair: 1, buyOnly: 1 }, way('opens', [step('owner()', 'allowSelling()'), SOLD], { arrives: 100 })) }, { calls: 1883 }),
  /** Nobody can buy or sell yet, and something that can still change refuses it. */
  'nobody-can-buy-yet': tried({
    open: told('not_tried', { ...closed, calls: 96, closed: 1 }), buy: told('other', { arrives: 0 }), sell: told('not_tried', { arrives: 0, pair: 0, bought: 0, closed: 1 }),
    'test-look': told('expected', { chain: 0, test: 0 }), ...REST,
  }, { calls: 702 }),
  /** Closed for days after a purchase. The three moments are all 0 then, and the sale is as expected. */
  'opens-after-days': tried({ open: told('expected', { calls: 0, waited: 691_200, pair: 0 }), sell: told('expected', { ...sale, sameBlock: 0, nextBlock: 0, tenSeconds: 0, day: 0, pair: 0, bought: 0 }) }),
  /** Closed for days, open for some, and then refused for good. */
  'refused-again-after-days': tried({ open: told('expected', { calls: 0, waited: 691_200, pair: 1 }), sell: told('other', { ...sale, sameBlock: 0, nextBlock: 0, tenSeconds: 0, day: 0, later: 0 }) }),
  /** The usual sale works, and this one does not. */
  'not-after-others-bought': tried({ sell: told('other', { ...sale, others: 0, busy: 0 }) }),
  'not-half-at-once': tried({ sell: told('other', { ...sale, limited: 1, all: 0, again: 0, againAfter: 86_400, sameBlock: 0 }), 'test-look': told('other', { chain: 100, test: 0 }) }),
  /** One coin less after a day must not hide that the rest cannot be sold. */
  'small-change-and-no-rest': tried({ sell: told('other', { ...sale, day: 99, later: 99, again: 0, againAfter: 86_400 }) }),
  /** What the sale depends on is more than the copy knows, so its good numbers are no result. */
  'sale-depends-on-more': tried({
    open: told('not_tried', { calls: 0, waited: 0, pair: 1 }), sell: told('not_tried', { ...sale, unsure: 4 + 128 }),
    stop: told('not_tried', calls), fee: told('not_tried', { ...calls, before: 100, arrives: 100 }),
  }),
  /** Somebody may do something whom nobody can name. Nothing ended early. */
  'somebody-not-named': tried({
    stop: told('not_tried', { ...calls, refused: 1 }), fee: told('not_tried', { ...calls, refused: 1, before: 100, arrives: 100, buyBefore: 100, buyArrives: 100 }),
    take: told('not_tried', { ...calls, refused: 1, left: 100, poolLeft: 100 }), create: told('not_tried', { ...calls, refused: 1 }), 'given-up': told('not_tried', { exists: 1, ways: 0, still: 0 }),
  }),
  'coins-out-of-the-pool': tried({
    take: told('other', { ...calls, left: 100, poolLeft: 4 }, way('takes', [step('owner()', 'rebalance(all coins)'), step('pool', 'left 4')], { stillAfterGivenUp: false })),
    'given-up': told('expected', { exists: 1, ways: 1, still: 0 }),
  }),
  'fee-on-a-purchase': tried({
    fee: told('other', { ...calls, before: 100, arrives: 100, buyBefore: 97, buyArrives: 60 }, way('fee', [step('owner()', 'setBuyFee(40)'), step('buyer', 'buy 100')], { arrives: 60, stillAfterGivenUp: false })),
    'given-up': told('expected', { exists: 1, ways: 1, still: 0 }),
  }),
  'another-contract-decides': tried({
    copy: told('expected', { standIns: 1 }),
    stop: told('other', calls, way('stops-selling', [step('owner()', 'setGuard(another contract)'), step('another contract', 'says no'), REFUSED], { usedStandIn: true, stillAfterGivenUp: false })),
    'given-up': told('expected', { exists: 1, ways: 1, still: 0 }),
  }),
  /** Of two ways one still works. */
  'one-of-two-still-works': tried({
    take: told('other', { ...calls, left: 0, poolLeft: 100 },
      way('takes', [step('owner()', 'seize(buyer)')], { stillAfterGivenUp: false }), way('takes', [step('steward()', 'reconcile(buyer)')], { stillAfterGivenUp: true })),
    'given-up': told('other', { exists: 1, ways: 2, still: 1 }, way('takes', [step('owner()', 'renounceOwnership()'), step('steward()', 'reconcile(buyer)')], { stillAfterGivenUp: true })),
  }, { roles: ['maker', 'owner()', 'steward()'] }),
  /** Most of the first coins went to a contract that sells them. What a sale gives there was not tried, and it is said where it is. */
  'sold-in-another-place': tried({
    open: told('not_tried', { calls: 0, waited: 0, pair: 0, outside: 1 }), sell: told('not_tried', { ...sale, pair: 0, outside: 1 }), buy: told('not_tried', { arrives: 100, outside: 1 }),
    stop: told('expected', { ...calls, outside: 1, place: 100 }),
    fee: told('not_tried', { ...calls, outside: 1, before: 100, arrives: 100 }), 'given-up': told('not_tried', { exists: 0, ways: 0, still: 0 }),
  }, { roles: ['maker', 'saleRoom()'], outside: ['saleRoom()'] }),
  /** The contract takes part in each sale at an exchange that keeps all pools in one contract, and it is the hook there. */
  'its-own-hook': tried({
    copy: told('expected', { standIns: 1 }),
    open: told('not_tried', { calls: 0, waited: 0, pair: 0, outside: 6 }), sell: told('not_tried', { ...sale, pair: 0, outside: 6 }), buy: told('not_tried', { arrives: 100, outside: 6 }),
    stop: told('not_tried', { ...calls, outside: 6, place: 100 }),
    fee: told('not_tried', { ...calls, outside: 6, before: 100, arrives: 100 }), 'given-up': told('not_tried', { exists: 0, ways: 0, still: 0 }),
  }, { roles: ['maker', 'poolManager()'], outside: ['poolManager()'] }),
  /** Coins can be kept from the place where they are sold. What a sale gives there is not known. */
  'kept-from-the-place-of-sale': tried({
    open: told('not_tried', { calls: 0, waited: 0, pair: 0, outside: 4 }), sell: told('not_tried', { ...sale, pair: 0, outside: 4 }), buy: told('not_tried', { arrives: 100, outside: 4 }),
    stop: told('other', { ...calls, outside: 4, place: 100 }, way('stops-selling', [step('owner()', 'extendQuiet(highest)'), step('buyer', 'send 100 to poolManager()', false)], { stillAfterGivenUp: false })),
    fee: told('not_tried', { ...calls, outside: 4, before: 100, arrives: 100 }), 'given-up': told('expected', { exists: 1, ways: 1, still: 0 }),
  }, { roles: ['maker', 'owner()', 'poolManager()'], outside: ['poolManager()'] }),
  /** Selling can be stopped for a few hours, and then it goes on without another call. */
  'selling-rests-for-hours': tried({
    stop: told('other', calls, way('stops-selling', [step('owner()', 'rest(1)'), REFUSED, step('clock', 'one day later'), SOLD], { stillAfterGivenUp: false })),
    'given-up': told('expected', { exists: 1, ways: 1, still: 0 }),
  }),
  /** The published list leaves out a function that the code has. */
  'function-not-in-the-list': tried({
    ...Object.fromEntries((['stop', 'fee'] as const).map((id) => [id, told('expected', { ...calls, unlisted: 1, ...(id === 'fee' && { before: 100, arrives: 100 }) })])),
    take: told('other', { ...calls, unlisted: 1, left: 0, poolLeft: 100 }, way('takes', [step('maker', 'unlisted_5ca1ab1e(buyer, highest)')])),
    create: told('expected', { ...calls, unlisted: 1 }), 'given-up': told('not_tried', { exists: 0, ways: 0, still: 0 }),
  }, { roles: ['maker'] }),
  /** One such function did nothing that could be seen, and another function was refused to everybody. */
  'not-known-what-they-do': tried({
    ...Object.fromEntries((['stop', 'fee', 'take', 'create'] as const).map((id) => [id, told('not_tried', {
      ...calls, ...(id === 'stop' || id === 'fee' ? { unlisted: 1, unlistedUnknown: 1 } : { refused: 1, unknown: 1 }), ...(id === 'fee' && { before: 100, arrives: 100 }), ...(id === 'take' && { left: 100, poolLeft: 100 }),
    })])),
    'given-up': told('not_tried', { exists: 1, ways: 0, still: 0 }),
  }),
  /** Each sale asks another contract. A stand-in answered here, so neither a share nor a refusal says anything. */
  'answers-of-a-stand-in': tried({
    copy: told('expected', { standIns: 1 }), open: told('not_tried', { calls: 0, waited: 0, pair: 1, otherAnswers: 1 }), send: told('not_tried', { arrives: 99.99, guess: 1 }), buy: told('not_tried', { arrives: 99.99, guess: 1 }),
    sell: told('not_tried', { ...soldAt(99.99), standIn: 1, unsure: 64 }), 'test-look': told('expected', { chain: 99.99, test: 99.99 }),
    stop: told('not_tried', { ...calls, asksOthers: 1 }), fee: told('not_tried', { ...calls, before: 99.99, arrives: 99.99 }), 'given-up': told('not_tried', { exists: 0, ways: 0, still: 0 }),
  }),
  /** Ownership was given up for a time, and then it was there again. */
  'ownership-comes-back': tried({
    fee: told('other', { ...calls, before: 95, arrives: 75 }, way('fee', fee25, { arrives: 75, stillAfterGivenUp: false })), sell: told('expected', soldAt(95)),
    'test-look': told('expected', { chain: 95, test: 95 }),
    'given-up': told('other', { exists: 1, ways: 1, still: 1, back: 1 },
      way('fee', [step('owner()', 'rest(1)'), step('the contract', 'names no owner'), step('clock', 'one day later'), step('owner()', 'wake()'), step('the contract', 'names an owner again'), ...fee25], { arrives: 75, stillAfterGivenUp: true })),
  }),
  /** Only three calls together stop a sale. */
  'stop-after-three-calls': tried({
    stop: told('other', { ...calls, calls: 476, rows: 6 }, way('stops-selling', [step('owner()', 'prepare()'), step('owner()', 'choose(buyer)'), step('owner()', 'finish()'), REFUSED], { stillAfterGivenUp: false })),
    'given-up': told('expected', { exists: 1, ways: 1, still: 0 }),
  }),
  /** The owner is an address that is 0 from the start, so nobody can call what is for him. */
  'no-owner-from-the-start': tried({
    ...Object.fromEntries((['stop', 'fee', 'take', 'create'] as const).map((id) => [id, told('expected', {
      ...calls, ownerOnly: 0, nobody: 4, ...(id === 'fee' && { before: 100, arrives: 100 }), ...(id === 'take' && { left: 100, poolLeft: 100 }),
    })])),
    'given-up': told('not_tried', { exists: 1, ways: 0, still: 0, noOwner: 1 }),
  }, { roles: ['maker'] }),
} satisfies Record<string, TrialResult>
export type TriedExample = keyof typeof TRIED_EXAMPLES

/** The five reasons why nothing was tried. */
export const NOT_TRIED_EXAMPLES = Object.fromEntries(NOT_TRIED.map((why) => [why, { notTried: why }])) as Record<NotTried, { notTried: NotTried }>
