import { describe, it, expect } from 'vitest'
import { isValidLedgerEvent, normalizeLedgerState, isValidLedgerState, createContract, EMPTY_LEDGER } from '../../src/domain/ledger/validation.js'

const entry = { id: 'E-1', kind: 'IN', at: '2026-12-17T01:00:00.000Z', recordedAt: '2026-12-17T01:00:00.000Z', actor: '', siteId: 'ST-01', kg: 1000, ticketNo: '', vehicleNo: '', partner: '군청', wasteType: '폐비닐', memo: '' }
const contract = { contractId: 'K-1', partner: '○○시멘트', product: 'SRF', year: 2026, targetTons: 100000, updatedAt: '2026-12-17T01:00:00.000Z', deleted: false }

describe('isValidLedgerEvent (저장·동기화로 받은 기록 확인)', () => {
  it('반입·출하·실사·취소 기록의 형식을 확인한다', () => {
    expect(isValidLedgerEvent(entry)).toBe(true)
    expect(isValidLedgerEvent({ ...entry, kind: 'OUT', product: 'SRF' })).toBe(true)
    expect(isValidLedgerEvent({ id: 'V', kind: 'VOID', at: entry.at, targetId: 'E-1', reason: '잘못' })).toBe(true)
  })
  it.each([
    ['ID 없음', { id: '' }],
    ['알 수 없는 구분', { kind: 'MOVE' }],
    ['일시 형식', { at: '어제' }],
    ['무게가 소수', { kg: 1.5 }],
    ['무게 음수', { kg: -1 }],
    ['시설 없음', { siteId: '' }],
    ['출하 제품 없음', { kind: 'OUT', product: 'GOLD' }],
    ['객체 기본 속성 이름의 구분', { kind: 'toString' }],
    ['객체 기본 속성 이름의 제품', { kind: 'OUT', product: 'constructor' }],
  ])('%s → 거부', (_, patch) => expect(isValidLedgerEvent({ ...entry, ...patch })).toBe(false))
  it('취소 기록은 대상 ID가 있어야 한다', () => expect(isValidLedgerEvent({ id: 'V', kind: 'VOID', at: entry.at })).toBe(false))
})

describe('normalizeLedgerState', () => {
  it('형식이 틀린 기록·계약과 중복 ID는 빼고 나머지는 살린다', () => {
    const state = normalizeLedgerState({ events: [entry, { ...entry }, { ...entry, id: 'E-2', kg: 'x' }], contracts: [contract, { contractId: '' }] })
    expect(state.events.map((e) => e.id)).toEqual(['E-1'])
    expect(state.contracts).toEqual([contract])
    expect(isValidLedgerState(state)).toBe(true)
  })
  it('목록이 없으면 빈 장부로', () => {
    expect(normalizeLedgerState(null)).toEqual(EMPTY_LEDGER)
    expect(isValidLedgerState({ events: 'x' })).toBe(false)
  })
})

describe('createContract', () => {
  const ctx = { now: '2026-12-17T03:00:00.000Z', makeId: () => 'K-9' }
  it('수요처·제품·연도·계약 물량(톤)으로 만든다', () => {
    expect(createContract({ partner: ' ○○시멘트 ', product: 'SRF', year: '2026', targetTons: '100000' }, ctx)).toEqual({
      ok: true, value: { contractId: 'K-9', partner: '○○시멘트', product: 'SRF', year: 2026, targetTons: 100000, updatedAt: ctx.now, deleted: false },
    })
  })
  it.each([
    [{ partner: '' }, 'partner'],
    [{ product: 'RESIDUE' }, 'product'],
    [{ year: '1999' }, 'year'],
    [{ targetTons: '0' }, 'targetTons'],
    [{ targetTons: '1.5' }, 'targetTons'],
  ])('%o → 거부', (patch, field) => {
    const result = createContract({ partner: '○○', product: 'SRF', year: '2026', targetTons: '10', ...patch }, ctx)
    expect(result.ok).toBe(false)
    expect(result.errors[field]).toBeTruthy()
  })
})
