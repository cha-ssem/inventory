import { describe, it, expect } from 'vitest'
import { createEntryEvent, createVoidEvent, activeEntries, tonsToKg, formatTons } from '../../src/domain/ledger/entries.js'

const sites = [{ siteId: 'ST-01', name: '선별동' }, { siteId: 'ST-09', name: '닫은 곳', active: false }]
const ctx = { now: '2026-12-17T03:00:00.000Z', makeId: () => 'E-1', actor: ' 김계근 ' }
const inbound = { kind: 'IN', at: '2026-12-17T01:30:00.000Z', siteId: 'ST-01', tons: '12.34', ticketNo: ' T-001 ', vehicleNo: '12가 3456', partner: '한빛군청', wasteType: '폐비닐', memo: '' }

describe('tonsToKg / formatTons', () => {
  it('톤 입력을 kg 정수로 (소수 셋째 자리까지)', () => {
    expect(tonsToKg('12.34')).toBe(12340)
    expect(tonsToKg('0.0005')).toBe(1)
    expect(tonsToKg('abc')).toBeNaN()
  })
  it('kg을 톤 문자열로', () => {
    expect(formatTons(12340)).toBe('12.34')
    expect(formatTons(1_234_500)).toBe('1,234.5')
    expect(formatTons(0)).toBe('0')
    expect(formatTons(151_768, 1)).toBe('151.8')
  })
})

describe('createEntryEvent', () => {
  it('반입 기록을 만든다 (kg 정수, 공백 정리, 차량번호 띄어쓰기 제거)', () => {
    const result = createEntryEvent(inbound, { sites }, ctx)
    expect(result.ok).toBe(true)
    expect(result.value).toEqual({
      id: 'E-1', kind: 'IN', at: '2026-12-17T01:30:00.000Z', recordedAt: ctx.now, actor: '김계근',
      siteId: 'ST-01', kg: 12340, ticketNo: 'T-001', vehicleNo: '12가3456', partner: '한빛군청', wasteType: '폐비닐', memo: '',
    })
  })

  it('출하는 제품이 있어야 하고 성상 대신 제품을 저장한다', () => {
    const out = { ...inbound, kind: 'OUT', product: 'SRF', partner: '○○시멘트', wasteType: '폐비닐' }
    const result = createEntryEvent(out, { sites }, ctx)
    expect(result.value).toMatchObject({ kind: 'OUT', product: 'SRF', partner: '○○시멘트' })
    expect(result.value).not.toHaveProperty('wasteType')
    expect(createEntryEvent({ ...out, product: 'GOLD' }, { sites }, ctx).errors.product).toBeTruthy()
    expect(createEntryEvent({ ...out, product: 'constructor' }, { sites }, ctx).errors.product).toBeTruthy()
    expect(createEntryEvent({ ...out, kind: 'toString' }, { sites }, ctx).errors.kind).toBeTruthy()
  })

  it('야적량 실사는 시설·제품·무게만 (0톤도 가능)', () => {
    const result = createEntryEvent({ kind: 'COUNT', at: inbound.at, siteId: 'ST-01', product: 'SRF', tons: '0' }, { sites }, ctx)
    expect(result.ok).toBe(true)
    expect(result.value).toMatchObject({ kind: 'COUNT', product: 'SRF', kg: 0 })
  })

  it.each([
    ['시설 없음', { siteId: 'ST-99' }, 'siteId'],
    ['사용 중지 시설', { siteId: 'ST-09' }, 'siteId'],
    ['0톤', { tons: '0' }, 'tons'],
    ['음수', { tons: '-1' }, 'tons'],
    ['60톤 초과', { tons: '60.001' }, 'tons'],
    ['계근 일시 없음', { at: '' }, 'at'],
    ['미래 계근 일시', { at: '2026-12-18T03:00:00.000Z' }, 'at'],
    ['차량번호 형식', { vehicleNo: 'ABC123' }, 'vehicleNo'],
    ['반입처 없음', { partner: ' ' }, 'partner'],
    ['성상 없음', { wasteType: '' }, 'wasteType'],
    ['알 수 없는 구분', { kind: 'MOVE' }, 'kind'],
  ])('%s → 거부', (_, patch, field) => {
    const result = createEntryEvent({ ...inbound, ...patch }, { sites }, ctx)
    expect(result.ok).toBe(false)
    expect(result.errors[field]).toBeTruthy()
  })

  it('차량번호·계근표 번호는 없어도 된다', () => {
    expect(createEntryEvent({ ...inbound, vehicleNo: '', ticketNo: '' }, { sites }, ctx).ok).toBe(true)
  })
})

describe('createVoidEvent / activeEntries', () => {
  const a = { id: 'A', kind: 'IN', kg: 1000 }
  const b = { id: 'B', kind: 'OUT', kg: 500 }

  it('취소 기록을 덧붙이면 그 기록은 집계에서 빠진다 (지우지 않음)', () => {
    const v = createVoidEvent(a, ' 계근표 잘못 입력 ', { ...ctx, makeId: () => 'V-1' })
    expect(v.ok).toBe(true)
    expect(v.value).toMatchObject({ id: 'V-1', kind: 'VOID', targetId: 'A', reason: '계근표 잘못 입력', at: ctx.now })
    expect(activeEntries([a, b, v.value]).map((e) => e.id)).toEqual(['B'])
  })

  it('사유가 없거나 이미 취소한 기록·취소 기록 자체는 취소할 수 없다', () => {
    expect(createVoidEvent(a, '', ctx).ok).toBe(false)
    expect(createVoidEvent({ ...a, kind: 'VOID' }, '사유', ctx).ok).toBe(false)
    expect(createVoidEvent(undefined, '사유', ctx).ok).toBe(false)
  })
})
