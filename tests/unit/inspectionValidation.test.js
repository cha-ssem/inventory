import { describe, it, expect } from 'vitest'
import { isValidEvent, isValidInspectionState, isValidMachine, isValidSite, normalizeInspectionState } from '../../src/domain/inspection/validation.js'

const AT = '2026-10-19T01:00:00.000Z'
const site = { siteId: 'ST-01', name: '한빛군 자원순환센터 선별동', sector: 'OPERATION', region: '경남', contact: '김현장', active: true, createdAt: AT, updatedAt: AT }
const machine = { machineId: 'EQ-01', model: 'SH', name: 'V1 1호기', serial: 'V1-2501', siteId: 'ST-01', active: true, createdAt: AT, updatedAt: AT }
const request = {
  id: 'E-1', requestId: 'R-1', type: 'REQUEST', at: AT, actor: '김현장',
  payload: { siteId: 'ST-01', machineId: 'EQ-01', source: 'MANUAL', priority: 'MID', title: '정기 점검' },
}

describe('isValidSite', () => {
  it('올바른 현장을 받는다', () => expect(isValidSite(site)).toBe(true))
  it.each([
    ['ID 형식', { siteId: 'X-1' }],
    ['이름 없음', { name: '' }],
    ['분야', { sector: 'SPACE' }],
    ['수정일시', { updatedAt: 'x' }],
    ['사용 여부', { active: 'yes' }],
  ])('%s가 틀리면 거부한다', (_, change) => expect(isValidSite({ ...site, ...change })).toBe(false))
  it('null을 거부한다', () => expect(isValidSite(null)).toBe(false))
})

describe('isValidMachine', () => {
  it('올바른 설비를 받는다', () => expect(isValidMachine(machine)).toBe(true))
  it.each([
    ['ID 형식', { machineId: 'R1' }],
    ['모델', { model: 'V9' }],
    ['현장 ID', { siteId: 'nowhere' }],
    ['이름', { name: 3 }],
  ])('%s가 틀리면 거부한다', (_, change) => expect(isValidMachine({ ...machine, ...change })).toBe(false))
  it('배치 현장이 없어도(null) 받는다', () => expect(isValidMachine({ ...machine, siteId: null })).toBe(true))
})

describe('isValidEvent', () => {
  it('올바른 요청 이벤트를 받는다', () => expect(isValidEvent(request)).toBe(true))
  it('요청의 필요 부품(선택 항목) 형식이 틀려도 요청 자체는 버리지 않는다 (읽을 때는 너그럽게, 화면이 걸러 씀)', () => {
    const withParts = (requestedParts) => ({ ...request, payload: { ...request.payload, requestedParts } })
    expect(isValidEvent(withParts([{ partNo: 'RC-EQ-001', qty: 1 }]))).toBe(true)
    expect(isValidEvent(withParts([{ partNo: 'RC-EQ-001', qty: 0 }]))).toBe(true)
    expect(isValidEvent(withParts('RC-EQ-001'))).toBe(true)
  })
  it.each([
    ['ID', { id: '' }],
    ['요청 ID', { requestId: '' }],
    ['구분', { type: 'DELETE' }],
    ['일시', { at: '어제' }],
    ['담당', { actor: 5 }],
    ['내용', { payload: null }],
  ])('%s가 틀리면 거부한다', (_, change) => expect(isValidEvent({ ...request, ...change })).toBe(false))
  it('요청 이벤트는 현장·설비가 있어야 한다', () => {
    expect(isValidEvent({ ...request, payload: { ...request.payload, machineId: '' } })).toBe(false)
  })
  it.each([
    ['완료: 사용 부품 목록 없음', { type: 'COMPLETE', payload: { result: 'OK' } }],
    ['완료: 수량이 0', { type: 'COMPLETE', payload: { result: 'OK', usedParts: [{ partNo: 'A', qty: 0 }] } }],
    ['배정: 담당자 없음', { type: 'ASSIGN', payload: {} }],
    ['취소: 사유가 글자가 아님', { type: 'CANCEL', payload: { reason: 1 } }],
    ['재발생: 측정값 없음', { type: 'RECUR', payload: {} }],
  ])('%s면 거부한다 (화면이 그리다 멈추지 않도록)', (_, change) => {
    expect(isValidEvent({ ...request, id: 'E-9', ...change })).toBe(false)
  })

  it('다른 구분의 이벤트는 내용 형식만 본다', () => {
    expect(isValidEvent({ ...request, id: 'E-2', type: 'START', payload: {} })).toBe(true)
  })
})

describe('isValidInspectionState', () => {
  it('올바른 상태를 받는다', () => {
    expect(isValidInspectionState({ sites: [site], machines: [machine], events: [request] })).toBe(true)
  })
  it('빈 상태를 받는다', () => expect(isValidInspectionState({ sites: [], machines: [], events: [] })).toBe(true))
  it('배열이 아니면 거부한다', () => expect(isValidInspectionState({ sites: [], machines: [] })).toBe(false))
  it('ID가 겹치면 거부한다', () => {
    expect(isValidInspectionState({ sites: [site, site], machines: [], events: [] })).toBe(false)
    expect(isValidInspectionState({ sites: [], machines: [], events: [request, request] })).toBe(false)
  })
  it('잘못된 항목이 있으면 거부한다', () => {
    expect(isValidInspectionState({ sites: [], machines: [{ ...machine, model: '?' }], events: [] })).toBe(false)
  })
  it('null을 거부한다', () => expect(isValidInspectionState(null)).toBe(false))
})

describe('normalizeInspectionState (불러올 때 살리기)', () => {
  it('중복 ID와 형식이 틀린 항목만 빼고 나머지는 살린다', () => {
    const later = { ...site, name: '새 이름', updatedAt: '2026-10-19T02:00:00.000Z' }
    const data = { sites: [site, later, { ...site, siteId: 'bad' }], machines: [machine], events: [request, request, { ...request, id: 'E-2', type: '?' }] }
    const result = normalizeInspectionState(data)
    expect(result.sites).toEqual([later])
    expect(result.events).toEqual([request])
    expect(isValidInspectionState(result)).toBe(true)
  })

  it('배열이 아니면 손대지 않는다 (검증에서 거부됨)', () => {
    expect(normalizeInspectionState({ sites: 'x' })).toEqual({ sites: 'x' })
    expect(normalizeInspectionState(null)).toBe(null)
  })
})
