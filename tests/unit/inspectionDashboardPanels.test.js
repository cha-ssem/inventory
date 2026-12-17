import { describe, it, expect } from 'vitest'
import { blockedRequests, frequentMachines } from '../../src/domain/inspection/dashboardPanels.js'

const parts = [
  { partNo: 'RC-EQ-001', name: '파쇄 칼날 세트', unit: 'SET' },
  { partNo: 'RC-EQ-003', name: '베어링 유닛', unit: 'EA' },
  { partNo: 'RC-SP-002', name: 'V벨트 세트', unit: 'SET' },
  { partNo: 'RC-OLD', name: '단종 부품', unit: 'EA', active: false },
]
const req = (id, over) => ({
  requestId: id, siteId: 'ST-01', machineId: 'EQ-01', title: '모터 과전류', priority: 'MID', status: 'REQUESTED',
  requestedAt: '2026-12-10T00:00:00.000Z', recurCount: 0, ...over,
})

describe('blockedRequests (부품 때문에 막힌 요청)', () => {
  const stockMap = new Map([['RC-EQ-001', 1], ['RC-EQ-003', 0], ['RC-SP-002', 5]])

  it('재고가 요청 수량보다 적은 부품이 있는 열린 요청만, 모자란 부품 줄과 함께', () => {
    const requests = [
      req('R-1', { requestedParts: [{ partNo: 'RC-EQ-003', qty: 1 }, { partNo: 'RC-SP-002', qty: 1 }] }),
      req('R-2', { requestedParts: [{ partNo: 'RC-SP-002', qty: 1 }] }), // 충분
      req('R-3', { status: 'COMPLETED', requestedParts: [{ partNo: 'RC-EQ-003', qty: 1 }] }), // 닫힌 요청
      req('R-4'), // 부품 요청 없음
    ]
    const result = blockedRequests({ requests, parts, stockMap })
    expect(result.map((b) => b.request.requestId)).toEqual(['R-1'])
    expect(result[0].lines).toEqual([{ partNo: 'RC-EQ-003', name: '베어링 유닛', unit: 'EA', qty: 1, stock: 0, state: 'SHORT', shared: false }])
  })

  it('같은 부품을 여러 요청이 원하면 긴급 → 먼저 요청한 순으로 재고를 나눠, 뒤 요청을 막힌 것으로 본다', () => {
    const requests = [
      req('R-old', { requestedAt: '2026-12-01T00:00:00.000Z', requestedParts: [{ partNo: 'RC-EQ-001', qty: 1 }] }),
      req('R-high', { priority: 'HIGH', requestedAt: '2026-12-05T00:00:00.000Z', requestedParts: [{ partNo: 'RC-EQ-001', qty: 1 }] }),
    ]
    const result = blockedRequests({ requests, parts, stockMap })
    expect(result.map((b) => b.request.requestId)).toEqual(['R-old'])
    expect(result[0].lines[0]).toMatchObject({ partNo: 'RC-EQ-001', qty: 1, stock: 1, shared: true })
  })

  it('사용 중지·알 수 없는 부품도 막힌 것으로 본다', () => {
    const requests = [req('R-5', { requestedParts: [{ partNo: 'RC-OLD', qty: 1 }, { partNo: 'XX-1', qty: 1 }] })]
    const [blocked] = blockedRequests({ requests, parts, stockMap: new Map([['RC-OLD', 9]]) })
    expect(blocked.lines.map((l) => l.state)).toEqual(['INACTIVE', 'UNKNOWN'])
  })

  it('긴급 → 오래된 순으로 돌려준다', () => {
    const short = [{ partNo: 'RC-EQ-003', qty: 1 }]
    const requests = [
      req('A', { requestedAt: '2026-12-09T00:00:00.000Z', requestedParts: short }),
      req('B', { requestedAt: '2026-12-01T00:00:00.000Z', requestedParts: short }),
      req('C', { priority: 'HIGH', requestedAt: '2026-12-10T00:00:00.000Z', requestedParts: short }),
    ]
    expect(blockedRequests({ requests, parts, stockMap }).map((b) => b.request.requestId)).toEqual(['C', 'B', 'A'])
  })
})

describe('frequentMachines (자주 고장 나는 설비)', () => {
  const machines = [
    { machineId: 'EQ-01', name: '파쇄기 1호기', siteId: 'ST-01' },
    { machineId: 'EQ-02', name: '선별기 1호기', siteId: 'ST-01' },
    { machineId: 'EQ-06', name: '파쇄기 2호기', siteId: null },
  ]
  const sites = [{ siteId: 'ST-01', name: '선별동' }]
  const NOW = '2026-12-17T00:00:00.000Z'
  const requests = [
    req('1', { requestedAt: '2026-12-15T00:00:00.000Z', recurCount: 2 }),
    req('2', { requestedAt: '2026-12-01T00:00:00.000Z', status: 'COMPLETED' }),
    req('3', { title: '베어링 과열', requestedAt: '2026-12-02T00:00:00.000Z', status: 'COMPLETED' }),
    req('4', { machineId: 'EQ-02', title: '송풍 풍량 저하', requestedAt: '2026-12-16T00:00:00.000Z' }),
    req('5', { machineId: 'EQ-02', status: 'CANCELLED' }), // 취소는 세지 않음
    req('6', { machineId: 'EQ-02', requestedAt: '2026-11-01T00:00:00.000Z' }), // 30일 밖
    req('7', { machineId: 'EQ-06', siteId: 'ST-09', requestedAt: '2026-12-03T00:00:00.000Z' }),
  ]

  it('최근 30일 요청(취소 제외)과 재발생을 합친 횟수가 많은 순, 같으면 최근 순', () => {
    const result = frequentMachines({ requests, machines, sites, now: NOW })
    expect(result.map((m) => [m.machineId, m.count])).toEqual([['EQ-01', 5], ['EQ-02', 1], ['EQ-06', 1]])
    expect(result[0]).toMatchObject({ name: '파쇄기 1호기', siteName: '선별동', requestCount: 3, recurCount: 2, openCount: 1, topIssue: '모터 과전류', lastAt: '2026-12-15T00:00:00.000Z' })
  })

  it('현장이 없는 설비(본사 정비 중)는 그렇게 표시하고, 개수 제한을 지킨다', () => {
    const result = frequentMachines({ requests, machines, sites, now: NOW, limit: 3 })
    expect(result.find((m) => m.machineId === 'EQ-06').siteName).toBe('본사 정비 중')
    expect(frequentMachines({ requests, machines, sites, now: NOW, limit: 1 })).toHaveLength(1)
  })

  it('목록에 없는 설비는 ID로 보여 주고, 기간 안 요청이 없으면 빈 목록', () => {
    const lost = [req('9', { machineId: 'EQ-99' })]
    expect(frequentMachines({ requests: lost, machines, sites, now: NOW })[0].name).toBe('EQ-99')
    expect(frequentMachines({ requests: [], machines, sites, now: NOW })).toEqual([])
  })
})
