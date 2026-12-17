import { describe, it, expect } from 'vitest'
import { summarize, stockpiles, contractProgress, duplicateTicketIds } from '../../src/domain/ledger/summary.js'

// 한국 시간 기준: 2026-12-16T15:30Z = 12-17 00:30
const e = (over) => ({ id: over.id, kind: 'IN', at: '2026-12-17T01:00:00.000Z', siteId: 'ST-01', kg: 1000, ticketNo: '', partner: '한빛군청', ...over })
const entries = [
  e({ id: 'i1', kg: 10_000, wasteType: '폐비닐' }),
  e({ id: 'i2', kg: 5_000, wasteType: '생활폐기물 혼합', at: '2026-12-16T15:30:00.000Z' }),
  e({ id: 'i3', kg: 4_000, wasteType: '폐비닐', at: '2026-12-16T14:30:00.000Z' }), // 12-16 23:30
  e({ id: 'i4', kg: 7_000, wasteType: '폐비닐', siteId: 'ST-05' }),
  e({ id: 'o1', kind: 'OUT', kg: 9_000, product: 'SRF', partner: '○○시멘트' }),
  e({ id: 'o2', kind: 'OUT', kg: 3_000, product: 'RESIDUE', partner: '소각장' }),
  e({ id: 'o3', kind: 'OUT', kg: 2_000, product: 'SRF', partner: '○○시멘트', at: '2026-11-20T01:00:00.000Z' }),
]

describe('summarize (기간 합계·회수율)', () => {
  it('기간(현지 날짜)과 시설로 걸러 합계와 회수율을 낸다. 잔재물은 회수율에서 빼고 따로 비율로', () => {
    const s = summarize(entries, { from: '2026-12-17', to: '2026-12-17', siteId: 'ST-01' })
    expect(s).toMatchObject({ inKg: 15_000, outKg: 12_000, recoveryKg: 9_000, residueKg: 3_000 })
    expect(s.recoveryRate).toBeCloseTo(0.6)
    expect(s.residueRate).toBeCloseTo(0.2)
    expect(s.byProduct).toEqual({ SRF: 9_000, RESIDUE: 3_000 })
    expect(s.byWasteType).toEqual({ 폐비닐: 10_000, '생활폐기물 혼합': 5_000 })
  })

  it('시설을 안 고르면 전체, 반입이 0이면 회수율은 없음(null)', () => {
    expect(summarize(entries, { from: '2026-12-17', to: '2026-12-17' }).inKg).toBe(22_000)
    expect(summarize(entries, { from: '2026-11-01', to: '2026-11-30' })).toMatchObject({ inKg: 0, outKg: 2_000, recoveryRate: null, residueRate: null })
  })

  it('야적량 실사 기록은 합계에 넣지 않는다', () => {
    const withCount = [...entries, e({ id: 'c1', kind: 'COUNT', product: 'SRF', kg: 50_000 })]
    expect(summarize(withCount, { from: '2026-12-17', to: '2026-12-17', siteId: 'ST-01' }).outKg).toBe(12_000)
  })
})

describe('stockpiles (제품 야적량: 가장 최근 실사값)', () => {
  it('밀리초가 없는 일시(시트에서 고친 행)도 시간 순서대로 비교한다', () => {
    const counts = [
      e({ id: 'c0', kind: 'COUNT', product: 'SRF', kg: 1, at: '2026-12-16T01:00:00Z' }),
      e({ id: 'c1', kind: 'COUNT', product: 'SRF', kg: 2, at: '2026-12-16T01:00:00.500Z' }),
    ]
    expect(stockpiles(counts)[0].kg).toBe(2)
    expect(stockpiles([...counts].reverse())[0].kg).toBe(2)
    const after = e({ id: 'o9', kind: 'OUT', product: 'SRF', kg: 7, at: '2026-12-16T01:00:00.900Z' })
    const before = e({ id: 'o8', kind: 'OUT', product: 'SRF', kg: 5, at: '2026-12-16T01:00:00Z' })
    expect(stockpiles([...counts, after, before])[0].outSinceKg).toBe(7)
  })

  it('시설·제품마다 최근 실사값과, 실사 뒤 출하량을 함께 보여 준다', () => {
    const counts = [
      e({ id: 'c0', kind: 'COUNT', product: 'SRF', kg: 30_000, at: '2026-12-10T01:00:00.000Z' }),
      e({ id: 'c1', kind: 'COUNT', product: 'SRF', kg: 40_000, at: '2026-12-16T01:00:00.000Z' }),
      e({ id: 'c2', kind: 'COUNT', product: 'PYRO', kg: 0, at: '2026-12-16T01:00:00.000Z', siteId: 'ST-05' }),
    ]
    expect(stockpiles([...entries, ...counts])).toEqual([
      { siteId: 'ST-01', product: 'SRF', kg: 40_000, countedAt: '2026-12-16T01:00:00.000Z', outSinceKg: 9_000 },
      { siteId: 'ST-05', product: 'PYRO', kg: 0, countedAt: '2026-12-16T01:00:00.000Z', outSinceKg: 0 },
    ])
  })
})

describe('contractProgress (공급계약 달성률)', () => {
  it('계약 연도 안에 그 수요처로 나간 그 제품의 출하량 / 계약 물량', () => {
    const contracts = [{ contractId: 'K1', partner: '○○시멘트', product: 'SRF', year: 2026, targetTons: 100 }, { contractId: 'K2', partner: '△△', product: 'PYRO', year: 2027, targetTons: 10 }]
    const [k1, k2] = contractProgress(contracts, entries)
    expect(k1).toMatchObject({ contractId: 'K1', achievedKg: 11_000, targetKg: 100_000 })
    expect(k1.rate).toBeCloseTo(0.11)
    expect(k2).toMatchObject({ achievedKg: 0, rate: 0 })
  })
})

describe('duplicateTicketIds', () => {
  it('같은 시설에서 같은 계근표 번호를 쓴 반입·출하 기록 (빈 번호는 제외)', () => {
    const list = [e({ id: 'a', ticketNo: 'T1' }), e({ id: 'b', ticketNo: 'T1', kind: 'OUT' }), e({ id: 'c', ticketNo: 'T1', siteId: 'ST-05' }), e({ id: 'd', ticketNo: '' }), e({ id: 'f', ticketNo: '' })]
    expect([...duplicateTicketIds(list)].sort()).toEqual(['a', 'b'])
  })
})
