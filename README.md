# @argyne/core

The ARGYNE v1 formats for missions, reports and replays, with validators, a canonical digest, report exports and an offline command-line verifier.

**The examples here are local and simulated.** The example project is fictional. A matching digest shows that a copy is unaltered. It does not show who issued a report or that any software is safe.

Requires Node 24 or later. There are no runtime dependencies.

```sh
npm install        # development tools only: typescript, @types/node, ajv
npm test
npm run typecheck
```

## Verify a report offline

```console
$ node src/cli.ts verify fixtures/v1/incomplete/report.json 3b310c57a4273f59c6e1a8d7b48ff71bdd77028d87545343a8fa8c55feeea7ba
MATCH: the file has the expected digest.
  sha256   3b310c57a4273f59c6e1a8d7b48ff71bdd77028d87545343a8fa8c55feeea7ba
  mission  example-v1-incomplete
  coverage partial
  This is a simulated report.
A match shows that this copy is unaltered. It does not show who issued the report, and it is not a safety result.
```

Change one field and the copy is rejected:

```console
$ sed 's/"impact": "medium"/"impact": "low"/' fixtures/v1/incomplete/report.json > /tmp/altered.json
$ node src/cli.ts verify /tmp/altered.json 3b310c57a4273f59c6e1a8d7b48ff71bdd77028d87545343a8fa8c55feeea7ba
ALTERED: the file does not have the expected digest.
  expected 3b310c57a4273f59c6e1a8d7b48ff71bdd77028d87545343a8fa8c55feeea7ba
  actual   5eb16f61b876c1f221a0434be4a25d0ff990f3e776773a1645624982265d4ca4
```

Check the format of a file without a digest:

```console
$ node src/cli.ts validate fixtures/v1/incomplete/replay.json --kind replay --report fixtures/v1/incomplete/report.json
VALID: the file is a well-formed v1 replay. This checks its format, not whether its contents are true.
```

`--kind` is `report` (the default), `mission` or `replay`. Add `--profile full` for reports produced by the squadron. A report can have version 1, or version 2 for one contract, and the answer names which.

| Exit code | Meaning |
| --- | --- |
| 0 | Passed |
| 2 | Usage error |
| 3 | Altered: the bytes do not have the expected digest |
| 4 | Malformed: the file is not valid data |
| 5 | The file could not be read |

Code 1 is left to Node for an unexpected crash. The digest is checked first, so a damaged file reports 3. Code 4 from `verify` means the digest matched something that is not a valid report of version 1 or 2.

A package that depends on core gets the command as `npx argyne`.

## Use it from another package

Add `"@argyne/core": "file:../core"` to `dependencies` and import the public entry only.

```js
import { readFile } from 'node:fs/promises'
import { digestHex, exportMarkdown, parseReport, validateReplay } from '@argyne/core'

const folder = '@argyne/core/fixtures/v1/incomplete'
const read = (name) => readFile(new URL(import.meta.resolve(`${folder}/${name}`)))

const bytes = await read('report.json')
console.log(digestHex(bytes) === (await read('report.sha256')).toString().trim())

const { value: report, issues } = parseReport(bytes, { profile: 'full' })
console.log(issues.length, report.coverage, report.findings.length)
console.log(report.assessments.filter((a) => a.status === 'not_assessed').map((a) => a.reason))

const replay = JSON.parse(await read('replay.json'))
replay.events[1].findings.pop()
console.log(validateReplay(replay, report))
console.log(exportMarkdown(report).split('\n')[0])
```

Output:

```
true
0 partial 5
[
  'The head release does not supply notes.md.',
  'The head release does not supply a deployment label.'
]
[
  {
    path: '$.events',
    code: 'uncovered',
    message: 'never shows finding "finding-new-preview"'
  }
]
# ARGYNE FULL SPECTRUM report
```

| Export | Notes |
| --- | --- |
| `canonicalBytes(value)` | The exact `Uint8Array` to store, send and hash. Throws `CanonicalError`. |
| `digestHex(bytes)` | Synchronous, lowercase hex. Takes bytes only and throws on a string. |
| `releaseDigest(snapshot)` | The value for `report.releases.base.digest` and `head.digest`. It hashes in pieces, so prefer it to `digestHex(canonicalBytes(snapshot))` for large input. |
| `validateReport(value, { profile })` | Returns a list of `{ path, code, message }`. The profile is `minimal` by default. |
| `validateReplay(replay, report)` | The report is required. |
| `validateMission(value)` | |
| `assertReport`, `assertReplay`, `assertMission` | The same checks, but they throw `ArgyneValidationError` with `.issues`. |
| `parseReport(bytes, { profile })` | For bytes from outside. Also requires canonical form. Returns `{ value, issues }`. |
| `parseJson(bytes)` | Strict UTF-8 and JSON. Returns `{ value, issues }`. |
| `exportHtml(report)`, `exportMarkdown(report)` | Return a string. |
| `exportPdf(report)` | Returns a `Uint8Array`. |
| `assertTrialInput`, `assertTrialResult`, `SCENARIO_IDS`, `NOT_TRIED` | For PROVING GROUND on one contract: what goes into a trial of a copy, and what comes out. They throw a `TypeError`. |
| `isTrial(report)`, `nothingFound(report)`, `triesOf(report)`, `TRIAL_NOTICE`, `TRIAL_LINE` | What every page says of such a report. `fixtures/tried.ts` has a made-up result for each case. |
| `CALLSIGNS`, `SERVICES`, `OWL_IDS`, `ID_PATTERN`, `DIGEST_PATTERN`, `MAX_DEPTH`, `MAX_ISSUES`, `MAX_MISSION_DEPTH`, `MAX_RELEASE_NAME` | Constants, alongside every record type. |

**An empty list means valid, and an empty list is truthy.** Test `issues.length === 0`, or use an assert helper.

A list holds at most 100 issues. If there are more, one last entry has the code `more` and says how many are not listed. Names over 120 characters are shortened in paths, and long values are shortened in messages, so the size of an error list never follows the size of the input.

### In a browser

The public entry uses no Node modules or globals, so a console can import all of it, including the synchronous SHA-256 and the PDF export. Only `src/cli.ts` uses Node, and the public entry does not reach it. `tests/package.test.ts` checks both points.

## Canonical bytes and digest

Object keys are sorted by UTF-16 code unit, arrays keep their order, the indent is two spaces, text is raw UTF-8, and the file ends in one line feed. The digest is the SHA-256 of those bytes. To verify a copy, hash the bytes you received and never write the JSON out again.

The locked vector is `fixtures/seed/report.json`, with digest `06e44239f6ccef5c595065834625a364777edefabc7ca1dfe31f9e2eb0aa1040`.

Two details matter to anyone writing another implementation:

- Sort keys as you write them. Building a sorted JavaScript object first puts integer-like keys such as `"9"` and `"10"` in numeric order, which is wrong. The correct order is `"10"`, `"9"`.
- Sort by UTF-16 code unit, not by code point. The two differ for characters above U+FFFF.

`tests/support/canonical.py` is a second implementation that uses only Python's standard library. The tests compare the two.

`canonicalBytes` refuses any value that JSON would drop or alter: `undefined`, `NaN`, infinities, negative zero, functions, symbols, bigints, dates, maps, class instances, accessors, hidden properties, empty array slots, unpaired surrogates and cycles. It also refuses nesting beyond 256 levels. It cannot detect precision that was lost earlier, for example when `JSON.parse` read an integer above 2^53.

## Rules the validators enforce

`schemas/` holds JSON Schema (2020-12) files for structure: `report`, `report-full`, `replay` and `mission`. The validators check the same structure plus these rules, which the schemas do not cover:

- Every value must be plain JSON data.
- Ids are unique within each list, and each agent has one run.
- Every evidence reference exists, and every evidence record is used by a finding.
- If `releases` is present, evidence comes from one of the two, or in version 2 from the only one.
- If `agents` is present, findings and assessed checks belong to a listed agent. An OWL that did not run may still explain a check that was not assessed.
- `coverage` agrees with the assessments and runs. Any `not_assessed` check or `incomplete` run makes it `partial`. If neither exists, it is `complete`.
- A replay has the report's mission id, runs in time order, credits each item to the agent named in the report, and shows every finding exactly once.

Missions have two limits that reports and replays do not:

- At most 64 levels of nesting in the whole mission. The mission, a release and its `files` are the first three.
- At most 1,000 characters in a release name, counted as UTF-16 code units. The schema counts code points instead, so it is slightly looser for characters above U+FFFF. It cannot express the nesting limit.

The full profile requires every optional report field except `scenarios`. That includes `reason` on assessed checks. `pointer` and `excerpt` may be empty strings.

The fixtures use two conventions of their own. `pointer` is a JSON Pointer into the file's value, with `""` for the whole value. A `path` of `snapshot` cites a field of the release itself, such as `/deployment`. The validators do not require either.

## Exports

HTML, Markdown and PDF are built from the report alone, with shared sentences and rules, so they carry the same facts. Each one states whether the result is simulated, shows the coverage and lists every check that was not assessed. An invalid report is refused.

- A report of two releases with `"simulation": false` says "Fixed rule checks of the files that were supplied." The verifier says it too. Only the service that runs a mission may set `simulation: false` in the mission, never the person who supplies the files. A mission takes no other value, and without the field its report is marked as simulated.
- A FULL SPECTRUM report can hold a contract beside its two versions. `contractPart(report)` gives its address, network and time, and `isOfContract(report, evidence)` says what is about it. Exports then name the contract and not the version, and the notice is "Checks of two versions and of what is published for one contract address."
- A report of version 2 is about one contract. It says "Checks of what is published for one contract address.", names the contract and its SHA-256 in place of two releases, and evidence says "Read from". The cover shows the address and when it was read. No page speaks of a base, a head or a comparison, except to say that nothing was compared with an earlier version.
- HTML and PDF have the same parts: a cover with the four numbers, the findings with the highest impact and what to do next, then "Check coverage", "Findings", the pages of evidence and "Mission record". `src/export-pages.ts` decides what stands on them.
- Findings are numbered F01, F02 and so on by impact, highest first. Markdown and JSON keep the order of the report.
- Short evidence stands under its finding. Longer evidence has its own pages, and the finding lists each file with a link and a page number. The HTML counts its sections and the PDF its sheets, so the same file can have another number in each.
- The cover shortens long names and texts, marked with "…". The complete text is always inside.
- The only picture is a JPEG of 65 kB in `src/export-picture.ts`. HTML and PDF carry it inside the file. Neither loads anything, runs a script or links outside itself.
- Evidence is printed under every finding that cites it. If long evidence is cited so often that the repeats pass one million characters, later findings point to the first copy instead.
- Input text is escaped in every format, and Markdown text is never turned into a link.
- Characters that are invisible, look blank or change text direction appear as code points such as `[U+202E]`. Windows line endings are shown as ordinary line breaks.
- If the report records `mission.scenarios` as not assessed, each scenario reads "Supplied, not compared", with no verdict.
- The PDF contains no timestamp, so the same report always gives the same bytes.
- **The PDF fonts cover Western European text only.** They are the standard Helvetica and Courier, which each reader supplies. Any other character is printed as its code point, such as `[U+4E2D]`, and a notice gives the count.
- The PDF is not tagged for screen readers. Use the HTML version where accessibility matters.

### Which characters are marked

All exports and the command line mark these: U+0000-0008, U+000B-001F, U+007F-009F, U+00AD, U+034F, U+061C, U+115F-1160, U+17B4-17B5, U+180B-180E, U+200B, U+200E-200F, U+2028-202E, U+2060-2069, U+2800, U+3164, U+FEFF, U+FFA0, U+FFF9-FFFB, U+E0000-E007F and U+E0100-E01EF.

HTML and Markdown leave these unmarked, although they are invisible or easy to miss:

- **U+200C and U+200D**, the zero-width non-joiner and joiner. Persian, Indic scripts and combined emoji need them.
- **U+FE0F**, which selects the emoji form of a character, and the related selectors U+FE00-FE0E.
- **Tabs, no-break spaces and other wide or narrow spaces**, which look like ordinary spaces.

Markdown readers drop some ordinary spaces. In paths, pointers and release names, the Markdown export therefore prints tabs, spaces at either end of a line, and every space after the first in a row as code points, such as `[U+0020]`. The HTML export keeps all spaces as they are.

Letters that merely look alike, such as Latin and Cyrillic "a", are not marked either. Right-to-left letters set the direction of their own value, as they do in any browser.

The PDF is stricter, because it marks whatever its font cannot draw distinctly. That includes all of the characters above, and accents stored as separate characters: "e" followed by U+0301 is printed as `e[U+0301]`. The text `[U+` in a report is printed as `[U+005B]U+`, so it cannot imitate a mark. In paths, pointers and release names, line breaks and spaces at either end are marked too, and lines break after a fixed number of characters. Two different paths therefore never look the same in the PDF.

## Before publishing

This package is not on npm yet. Node does not run TypeScript from inside `node_modules`, so a registry release needs a JavaScript build. A local `file:` dependency works because npm links to this folder. MIT licence, see [LICENSE](LICENSE).
