import { describe, it, expect, vi } from 'vitest'
import { parseTargetTons, planProgress, suggestTargets } from '../../src/domain/process/plan.js'
import { createProcessTargetStore, normalizeTargetState } from '../../src/data/processTargetStore.js'

const NOW = '2026-12-10T03:00:00.000Z' // 한국 12-10 (31일 중 10일째)
const sites = [{ siteId: 'ST-01', name: '선별동' }, { siteId: 'ST-03', name: '선별장' }, { siteId: 'ST-04', name: '재활용' }, { siteId: 'ST-09', name: '닫음', active: false }]
const inbound = (siteId, kg, at = NOW) => ({ id: `${siteId}-${at}-${kg}`, kind: 'IN', at, siteId, kg })

describe('planProgress (계획 대비 실적)', () => {
  const entries = [
    inbound('ST-01', 100_000, '2026-12-01T01:00:00.000Z'),
    inbound('ST-01', 20_000),
    inbound('ST-03', 50_000, '2026-12-05T01:00:00.000Z'),
    inbound('ST-04', 9_000, '2026-11-28T01:00:00.000Z'),
    { id: 'o', kind: 'OUT', at: NOW, siteId: 'ST-01', kg: 99_000, product: 'SRF' },
  ]
  const targets = { 'ST-01': { monthlyTons: 310 }, 'ST-03': { monthlyTons: 310 } }
  const result = planProgress({ sites, targets, entries, now: NOW })
  const row = (id) => result.rows.find((r) => r.siteId === id)

  it('이번 달 반입만 실적으로 세고, 사용 중지 현장은 뺀다', () => {
    expect(result.rows.map((r) => r.siteId)).toEqual(['ST-01', 'ST-03', 'ST-04'])
    expect(row('ST-01')).toMatchObject({ targetKg: 310_000, actualKg: 120_000, todayKg: 20_000, dailyTargetKg: 10_000 })
    expect(row('ST-04')).toMatchObject({ targetKg: 0, actualKg: 0, pace: 'NONE', rate: null })
  })

  it('기대 진도(어제까지 9/31)와 견주어 판정하고, 월말 예상(어제까지 평균)·남은 날 하루 필요량을 낸다', () => {
    expect(result).toMatchObject({ day: 10, days: 31 })
    expect(row('ST-01')).toMatchObject({ expectedKg: 90_000, pace: 'ON', forecastKg: 344_444, remainingDays: 22, neededPerDayKg: 8_637 })
    expect(row('ST-01').rate).toBeCloseTo(120 / 310)
    expect(row('ST-03').pace).toBe('BEHIND')
  })

  it('기대 진도의 90% 이상이면 조금 늦음, 목표를 넘으면 달성', () => {
    const near = planProgress({ sites, targets: { 'ST-01': { monthlyTons: 132 } }, entries, now: NOW }) // 기대 38.3톤보다 많지만 목표 132톤 전
    expect(near.rows[0].pace).toBe('ON')
    const watch = planProgress({ sites, targets: { 'ST-01': { monthlyTons: 440 } }, entries, now: NOW }) // 기대 127.7톤, 실적 120 (94%)
    expect(watch.rows[0].pace).toBe('WATCH')
    const done = planProgress({ sites, targets: { 'ST-01': { monthlyTons: 100 } }, entries, now: NOW })
    expect(done.rows[0]).toMatchObject({ pace: 'DONE', neededPerDayKg: 0 })
  })

  it('1일 아침(아직 반입 없음)에는 늦음이 아니라 계획대로, 월말 예상은 없음', () => {
    const first = planProgress({ sites, targets, entries: [], now: '2026-12-01T00:00:00.000Z' })
    expect(first.rows[0]).toMatchObject({ pace: 'ON', expectedKg: 0, expectedRate: 0, forecastKg: null, remainingDays: 31, neededPerDayKg: 10_000 })
  })

  it('말일에는 남은 날이 오늘 하루, 1월 1일은 새 달로 센다', () => {
    const last = planProgress({ sites, targets, entries, now: '2026-12-31T03:00:00.000Z' })
    expect(last.rows[0]).toMatchObject({ remainingDays: 1, neededPerDayKg: 190_000 })
    const jan = planProgress({ sites, targets, entries, now: '2027-01-01T03:00:00.000Z' })
    expect(jan).toMatchObject({ month: '2027-01', day: 1, days: 31 })
    expect(jan.rows[0].actualKg).toBe(0)
  })

  it('합계는 목표가 있는 시설만 더하고, 목표가 하나도 없으면 null', () => {
    expect(result.total).toMatchObject({ targetKg: 620_000, actualKg: 170_000, todayKg: 20_000 })
    expect(planProgress({ sites, targets: {}, entries, now: NOW }).total).toBeNull()
  })
})

describe('suggestTargets (목표 예시)', () => {
  it('지난달 반입에 5%를 더해 10톤 단위로 올린다. 지난달 실적이 없는 시설은 뺀다', () => {
    const entries = [inbound('ST-01', 200_000, '2026-11-15T01:00:00.000Z'), inbound('ST-01', 50_000, '2026-12-01T01:00:00.000Z'), inbound('ST-03', 30_000, '2026-11-30T15:00:00.000Z')]
    // ST-03의 11-30T15:00Z는 한국 12-01이라 지난달이 아니다
    expect(suggestTargets({ sites, entries, now: NOW })).toEqual([{ siteId: 'ST-01', monthlyTons: 210 }])
  })

  it('1월이면 지난해 12월을 보고, 100톤 미만은 1톤 단위로 올린다', () => {
    const entries = [inbound('ST-04', 95_000, '2026-12-20T01:00:00.000Z'), inbound('ST-01', 2_000, '2026-12-21T01:00:00.000Z')]
    expect(suggestTargets({ sites, entries, now: '2027-01-05T03:00:00.000Z' })).toEqual([{ siteId: 'ST-01', monthlyTons: 3 }, { siteId: 'ST-04', monthlyTons: 100 }])
  })
})

describe('parseTargetTons', () => {
  it('빈칸은 지움, 쉼표는 허용, 소수 한 자리까지, 범위 확인', () => {
    expect(parseTargetTons('')).toEqual({ ok: true, value: null })
    expect(parseTargetTons(' 1,200.5 ')).toEqual({ ok: true, value: 1200.5 })
    expect(parseTargetTons('1,0,0').ok).toBe(false)
    expect(parseTargetTons('12,00').ok).toBe(false)
    expect(parseTargetTons('12.34').ok).toBe(false)
    expect(parseTargetTons('-3').ok).toBe(false)
    expect(parseTargetTons('0').ok).toBe(false)
    expect(parseTargetTons('abc').ok).toBe(false)
    expect(parseTargetTons('2000000').ok).toBe(false)
  })
})

describe('createProcessTargetStore', () => {
  const memoryStorage = (initial = null, failSave = false) => {
    let saved = initial
    return { load: () => saved, save: (s) => (failSave ? false : ((saved = s), true)), clear: () => ((saved = null), true), peek: () => saved }
  }
  const AT = '2026-12-10T03:00:00.000Z'

  it('목표를 저장·지우고 알린다. 모르는 시설 칸은 무시한다', () => {
    const storage = memoryStorage()
    const store = createProcessTargetStore({ storage, now: () => AT })
    const listener = vi.fn()
    store.subscribe(listener)
    expect(store.saveTargets({ 'ST-01': '300', 'ST-03': '', 'ST-99': '5' }, ['ST-01', 'ST-03'])).toEqual({ ok: true })
    expect(store.targets()).toEqual({ 'ST-01': { monthlyTons: 300, updatedAt: AT } })
    expect(storage.peek()).toEqual(store.getState())
    store.saveTargets({ 'ST-01': '' }, ['ST-01'])
    expect(store.targets()).toEqual({})
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('하나라도 틀리면 아무것도 바꾸지 않고 칸별 오류를 돌려준다', () => {
    const store = createProcessTargetStore({ storage: memoryStorage({ targets: { 'ST-01': { monthlyTons: 100 } } }) })
    const result = store.saveTargets({ 'ST-01': '200', 'ST-03': 'x' }, ['ST-01', 'ST-03'])
    expect(result.ok).toBe(false)
    expect(Object.keys(result.errors)).toEqual(['ST-03'])
    expect(store.targets()['ST-01'].monthlyTons).toBe(100)
  })

  it('저장 실패는 경고로 알리고, 초기화하면 비운다', () => {
    const store = createProcessTargetStore({ storage: memoryStorage(null, true) })
    expect(store.saveTargets({ 'ST-01': '10' }, ['ST-01']).warning).toMatch(/저장하지 못했습니다/)
    store.resetAll()
    expect(store.targets()).toEqual({})
  })

  it('불러올 때 틀린 목표만 뺀다', () => {
    const data = { targets: { 'ST-01': { monthlyTons: 50 }, 'ST-02': { monthlyTons: -1 }, bad: { monthlyTons: 5 }, 'ST-03': null } }
    expect(normalizeTargetState(data)).toEqual({ targets: { 'ST-01': { monthlyTons: 50 } } })
  })
})
