import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { MissionInput, Replay, ReportV1 } from '../../src/index.ts'

export const pathOf = (name: string) => fileURLToPath(new URL(`../../fixtures/${name}`, import.meta.url))
export const bytesOf = (name: string): Uint8Array => readFileSync(pathOf(name))
export const jsonOf = (name: string): unknown => JSON.parse(readFileSync(pathOf(name), 'utf8'))
export const digestIn = (name: string) => readFileSync(pathOf(name), 'utf8').trim()

/** Fresh copies on every call, so that a test can change them. */
export const report = (name: string) => jsonOf(`${name}/report.json`) as ReportV1
export const replay = (name: string) => jsonOf(`${name}/replay.json`) as Replay
export const mission = (name: string) => jsonOf(`${name}/mission.json`) as MissionInput
export const SETS = ['v1/complete', 'v1/incomplete'] as const

export const seedMission = () => ({
  missionId: 'demo-001',
  service: 'FULL SPECTRUM',
  base: jsonOf('seed/base.json'),
  head: jsonOf('seed/head.json'),
  scenarios: jsonOf('seed/scenarios.json'),
})
