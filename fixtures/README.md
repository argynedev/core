# Fixtures

**Simulated and fictional.** "harbor-vault", its releases and every finding are invented. No real software was examined.

| Folder | Contents |
| --- | --- |
| `seed/` | The original interoperability example, kept byte for byte. `report.json` is a valid minimal report, not a full one. |
| `v1/complete/` | Full profile. All six checks assessed. CORTEX has two findings. |
| `v1/incomplete/` | The same release pair without the head deployment and head notes. Both checks are `not_assessed`, so coverage is `partial`. SENTINEL has two findings. |

Each `v1/` folder holds `mission.json`, `report.json`, `report.sha256` and `replay.json`. The report was written by hand to show the format. It is not squadron output, so do not test an agent by comparing its report with these files.

Do not edit the JSON by hand. Change `scripts/build-fixtures.ts`, run `npm run fixtures`, and tell consumers the new digests.
