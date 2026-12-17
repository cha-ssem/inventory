import { describe, it, expect } from 'vitest'
import { generateLedgerSample } from '../../src/data/ledgerSample.js'
import { isValidLedgerEvent, isValidContract } from '../../src/domain/ledger/validation.js'
import { summarize } from '../../src/domain/ledger/summary.js'
import { toDateKey, addDays } from '../../src/domain/dates.js'

const NOW = '2026-12-17T03:00:00.000Z'
const sample = generateLedgerSample({ now: NOW })

describe('generateLedgerSample', () => {
  it('최근 60일 반입·출하와 실사, 공급계약 (모두 형식이 맞고 미래 기록 없음)', () => {
    expect(sample.events.every(isValidLedgerEvent)).toBe(true)
    expect(sample.contracts.every(isValidContract)).toBe(true)
    expect(sample.events.every((e) => e.at <= NOW)).toBe(true)
    const days = new Set(sample.events.map((e) => toDateKey(e.at)))
    expect(days.has(addDays(toDateKey(NOW), -59))).toBe(true)
    expect(new Set(sample.events.map((e) => e.kind))).toEqual(new Set(['IN', 'OUT', 'COUNT']))
  })

  it('같은 시각이면 언제 불러와도 같은 내용 (ID도 고정이라 여러 기기에서 겹치지 않음)', () => {
    expect(generateLedgerSample({ now: NOW })).toEqual(sample)
  })

  it('회수율이 현실적인 범위 (70~95%), 잔재물은 따로', () => {
    const s = summarize(sample.events, { from: addDays(toDateKey(NOW), -29), to: toDateKey(NOW) })
    expect(s.recoveryRate).toBeGreaterThan(0.7)
    expect(s.recoveryRate).toBeLessThan(0.95)
    expect(s.residueKg).toBeGreaterThan(0)
  })

  it('계근표 번호는 시설 안에서 겹치지 않는다', () => {
    const loads = sample.events.filter((e) => e.kind !== 'COUNT')
    expect(new Set(loads.map((e) => `${e.siteId}|${e.ticketNo}`)).size).toBe(loads.length)
  })
})
