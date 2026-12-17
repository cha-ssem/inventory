import { describe, it, expect } from 'vitest'
import { formatElapsed, frequentMachines, overdueRequests } from '../../src/domain/inspection/dashboardPanels.js'

const req = (id, over) => ({
  requestId: id, siteId: 'ST-01', machineId: 'EQ-01', title: '모터 과전류', priority: 'MID', status: 'REQUESTED',
  requestedAt: '2026-12-10T00:00:00.000Z', recurCount: 0, ...over,
})

describe('overdueRequests (조치가 늦은 요청)', () => {
  const NOW = '2026-12-17T12:00:00.000Z'

  it('열린 요청만, 긴급 → 보통 → 낮음, 같은 우선순위는 오래 기다린 순, 경과 시간과 함께', () => {
    const requests = [
      req('A', { priority: 'MID', requestedAt: '2026-12-16T12:00:00.000Z' }),
      req('B', { priority: 'MID', requestedAt: '2026-12-10T12:00:00.000Z', status: 'ASSIGNED', assignee: '박점검' }),
      req('C', { priority: 'HIGH', requestedAt: '2026-12-17T10:00:00.000Z', status: 'IN_PROGRESS' }),
      req('D', { priority: 'LOW', requestedAt: '2026-12-01T00:00:00.000Z' }),
      req('E', { status: 'COMPLETED' }),
      req('F', { status: 'CANCELLED' }),
    ]
    const result = overdueRequests({ requests, now: NOW })
    expect(result.map((o) => o.request.requestId)).toEqual(['C', 'B', 'A', 'D'])
    expect(result[0].elapsedMs).toBe(2 * 3_600_000)
  })

  it('요청 시각이 지금보다 뒤면(기기 시계 차이) 경과 0', () => {
    const [o] = overdueRequests({ requests: [req('A', { requestedAt: '2026-12-18T00:00:00.000Z' })], now: NOW })
    expect(o.elapsedMs).toBe(0)
  })
})

describe('formatElapsed', () => {
  it.each([
    [0, '방금'],
    [59_000, '방금'],
    [40 * 60_000, '40분'],
    [5 * 3_600_000 + 20 * 60_000, '5시간 20분'],
    [3 * 3_600_000, '3시간'],
    [3 * 86_400_000 + 4 * 3_600_000 + 59 * 60_000, '3일 4시간'],
    [2 * 86_400_000, '2일'],
  ])('%d ms → %s', (ms, text) => {
    expect(formatElapsed(ms)).toBe(text)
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
