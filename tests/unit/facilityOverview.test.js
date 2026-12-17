import { describe, it, expect } from 'vitest'
import { buildFacilityOverview, FACILITY_LEVELS, unplacedMachines } from '../../src/domain/inspection/facilityOverview.js'

const NOW = '2026-12-17T03:00:00.000Z'
const sites = [
  { siteId: 'ST-01', name: '선별동', sector: 'OPERATION', region: '경북' },
  { siteId: 'ST-02', name: '건조동', sector: 'OPERATION', region: '경북' },
  { siteId: 'ST-05', name: 'SRF 시설', sector: 'SRF', region: '경기' },
  { siteId: 'ST-09', name: '닫은 현장', sector: 'CLEANUP', active: false },
]
const machines = [
  { machineId: 'EQ-01', model: 'SH', name: '파쇄기 1호기', siteId: 'ST-01' },
  { machineId: 'EQ-02', model: 'IS', name: '선별기 1호기', siteId: 'ST-01' },
  { machineId: 'EQ-04', model: 'DR', name: '건조기 1호기', siteId: 'ST-02' },
  { machineId: 'EQ-06', model: 'SH', name: '파쇄기 2호기', siteId: null },
]
const parts = [
  { partNo: 'RC-EQ-001', name: '파쇄 칼날 세트', unit: 'SET', active: true },
  { partNo: 'RC-SP-002', name: 'V벨트 세트', unit: 'SET', active: true },
]
const stockMap = new Map([['RC-EQ-001', 1], ['RC-SP-002', 5]])

const req = (over) => ({
  requestId: 'R', siteId: 'ST-01', machineId: 'EQ-01', title: '점검', priority: 'MID', source: 'MANUAL',
  status: 'REQUESTED', requestedAt: '2026-12-10T00:00:00.000Z', completedAt: null, completion: null, ...over,
})

const requests = [
  req({ requestId: 'A', priority: 'HIGH', source: 'SENSOR', title: '모터 과전류', requestedParts: [{ partNo: 'RC-EQ-001', qty: 2 }, { partNo: 'RC-SP-002', qty: 1 }] }),
  req({ requestId: 'B', machineId: 'EQ-02', status: 'IN_PROGRESS', requestedParts: [{ partNo: 'RC-SP-002', qty: 1 }] }),
  req({ requestId: 'C', status: 'COMPLETED', title: '칼날 교체', completedAt: '2026-12-16T02:00:00.000Z', completion: { result: 'ISSUE', usedParts: [{ partNo: 'RC-EQ-001', qty: 1 }, { partNo: 'RC-SP-002', qty: 2 }] } }),
  req({ requestId: 'D', status: 'COMPLETED', title: '지난달 점검', completedAt: '2026-11-20T02:00:00.000Z', completion: { result: 'OK', usedParts: [{ partNo: 'RC-SP-002', qty: 4 }] } }),
  req({ requestId: 'E', siteId: 'ST-02', machineId: 'EQ-04', priority: 'LOW', status: 'ASSIGNED', title: '함수율 확인' }),
  req({ requestId: 'F', siteId: 'ST-05', machineId: 'EQ-05', status: 'CANCELLED' }),
]

const overview = buildFacilityOverview({ sites, machines, requests, parts, stockMap, now: NOW })
const card = (siteId) => overview.find((c) => c.siteId === siteId)

describe('buildFacilityOverview (시설별 통합 현황)', () => {
  it('사용 중인 현장만, 긴급 → 열린 요청 → 정상 순으로 놓는다', () => {
    expect(overview.map((c) => [c.siteId, c.level])).toEqual([['ST-01', 'DANGER'], ['ST-02', 'WARN'], ['ST-05', 'OK']])
    expect(Object.keys(FACILITY_LEVELS)).toEqual(['DANGER', 'WARN', 'OK'])
  })

  it('열린 요청 수, 긴급 수, 점검 중 수를 센다 (완료·취소는 빼고)', () => {
    expect(card('ST-01')).toMatchObject({ name: '선별동', sector: 'OPERATION', open: 2, high: 1, inProgress: 1 })
    expect(card('ST-05')).toMatchObject({ open: 0, high: 0, inProgress: 0 })
  })

  it('배치된 설비마다 감지된 이상(열린 자동 요청)과 열린 요청 여부를 보여 준다', () => {
    expect(card('ST-01').machines).toEqual([
      { machineId: 'EQ-01', name: '파쇄기 1호기', model: 'SH', state: 'ALERT', alerts: ['모터 과전류'] },
      { machineId: 'EQ-02', name: '선별기 1호기', model: 'IS', state: 'OPEN', alerts: [] },
    ])
    expect(card('ST-02').machines[0].state).toBe('OPEN')
    expect(card('ST-05').machines).toEqual([])
  })

  it('가장 최근에 완료한 점검을 보여 준다', () => {
    expect(card('ST-01').lastCompleted).toEqual({ requestId: 'C', title: '칼날 교체', completedAt: '2026-12-16T02:00:00.000Z', result: 'ISSUE' })
    expect(card('ST-02').lastCompleted).toBeNull()
  })

  it('열린 요청의 부품 출고 요청을 품번별로 합쳐, 재고로 감당 못 하는 종류를 센다', () => {
    // RC-EQ-001 2개 요청 / 재고 1 → 부족, RC-SP-002 1+1=2개 / 재고 5 → 가능
    expect(card('ST-01').partRequest).toEqual({ kinds: 2, needsCheck: 1 })
    expect(card('ST-02').partRequest).toEqual({ kinds: 0, needsCheck: 0 })
  })

  it('이번 달(현지 시간) 완료 점검 수와 사용 부품 종류 수 (단위가 달라 수량은 합치지 않음)', () => {
    expect(card('ST-01').month).toEqual({ completed: 1, partKinds: 2 })
    expect(card('ST-05').month).toEqual({ completed: 0, partKinds: 0 })
  })

  it('완료 결과가 없는 완료 요청도 최근 완료로 보여 준다 (결과는 빈 값)', () => {
    const [c] = buildFacilityOverview({ sites: [sites[2]], machines: [], requests: [req({ requestId: 'G', siteId: 'ST-05', status: 'COMPLETED', completedAt: NOW })], parts, stockMap, now: NOW })
    expect(c.lastCompleted).toMatchObject({ requestId: 'G', result: '' })
    expect(c.month).toEqual({ completed: 1, partKinds: 0 })
  })

  it('설비의 상태는 지금 배치된 현장과 상관없이 그 설비의 열린 요청으로 본다 (설비를 옮겨도 이상이 사라지지 않게)', () => {
    const moved = machines.map((m) => (m.machineId === 'EQ-01' ? { ...m, siteId: 'ST-05' } : m))
    const result = buildFacilityOverview({ sites, machines: moved, requests, parts, stockMap, now: NOW })
    expect(result.find((c) => c.siteId === 'ST-05').machines[0]).toMatchObject({ machineId: 'EQ-01', state: 'ALERT', alerts: ['모터 과전류'] })
  })

  it('등급이 같으면 긴급 수, 열린 요청 수 순으로 놓는다', () => {
    const two = [req({ requestId: 'X1', siteId: 'ST-05' }), req({ requestId: 'X2', siteId: 'ST-02' }), req({ requestId: 'X3', siteId: 'ST-02' })]
    const order = buildFacilityOverview({ sites: sites.slice(1, 3), machines: [], requests: two, parts, stockMap, now: NOW }).map((c) => c.siteId)
    expect(order).toEqual(['ST-02', 'ST-05'])
  })

  it('데이터가 없으면 빈 목록', () => {
    expect(buildFacilityOverview({ sites: [], machines: [], requests: [], parts: [], stockMap: new Map(), now: NOW })).toEqual([])
  })
})

describe('unplacedMachines (카드에 나오지 않는 설비)', () => {
  it('현장에 없거나(본사 정비 중), 사용 중지·삭제된 현장에 있는 설비', () => {
    const list = [...machines, { machineId: 'EQ-07', name: '건조기 2호기', siteId: 'ST-09' }, { machineId: 'EQ-08', name: '선별기 3호기', siteId: 'ST-99' }]
    expect(unplacedMachines(list, sites).map((m) => m.machineId)).toEqual(['EQ-06', 'EQ-07', 'EQ-08'])
  })
})
