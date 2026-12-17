import { describe, it, expect } from 'vitest'
import { faultCounts, frequentMachines } from '../../src/domain/inspection/dashboardPanels.js'

const req = (id, over) => ({
  requestId: id, siteId: 'ST-01', machineId: 'EQ-01', title: '모터 과전류', priority: 'MID', status: 'REQUESTED',
  requestedAt: '2026-12-10T00:00:00.000Z', recurCount: 0, ...over,
})

describe('faultCounts (이상 종류별 건수)', () => {
  const NOW = '2026-12-17T00:00:00.000Z'
  const requests = [
    req('1', { source: 'SENSOR', ruleId: 'motor-overcurrent', requestedAt: '2026-12-15T00:00:00.000Z', recurCount: 2 }),
    req('2', { source: 'SENSOR', ruleId: 'motor-overcurrent', requestedAt: '2026-12-01T00:00:00.000Z', status: 'COMPLETED' }),
    req('3', { source: 'LOG', ruleId: 'bearing-hot', title: '로그 분석: 베어링 온도 상승 추세', requestedAt: '2026-12-10T00:00:00.000Z' }),
    req('4', { source: 'SENSOR', ruleId: 'fire', requestedAt: '2026-12-16T00:00:00.000Z', status: 'COMPLETED' }),
    req('5', { source: 'SENSOR', ruleId: 'fire', status: 'CANCELLED' }), // 취소는 세지 않음
    req('6', { source: 'SENSOR', ruleId: 'vibration-high', requestedAt: '2026-11-01T00:00:00.000Z' }), // 30일 밖
    req('7', { source: 'MANUAL', title: '정기 점검', requestedAt: '2026-12-12T00:00:00.000Z' }), // 직접 등록
    req('8', { source: 'SENSOR', ruleId: 'old-rule', title: '예전 기준', requestedAt: '2026-12-11T00:00:00.000Z' }), // 지금 없는 기준
  ]

  it('센서·로그가 만든 요청을 기준별로 (요청 + 재발생) 센다, 많은 순, 같으면 이름순', () => {
    const { rows } = faultCounts({ requests, now: NOW })
    expect(rows.map((r) => [r.ruleId, r.count])).toEqual([
      ['motor-overcurrent', 4],
      ['bearing-hot', 1],
      ['old-rule', 1],
      ['fire', 1],
    ])
    expect(rows[0]).toMatchObject({ label: '모터 과전류', requestCount: 2, recurCount: 2, openCount: 1, priority: 'HIGH' })
  })

  it('이름은 센서 기준 제목에서 괄호 설명을 뺀 것, 모르는 기준은 요청 제목', () => {
    const { rows } = faultCounts({ requests, now: NOW })
    expect(rows.find((r) => r.ruleId === 'bearing-hot').label).toBe('베어링 과열')
    expect(rows.find((r) => r.ruleId === 'fire').label).toBe('화재(불꽃) 감지')
    expect(rows.find((r) => r.ruleId === 'old-rule').label).toBe('예전 기준')
  })

  it('직접 등록한 요청은 건수만 따로 돌려준다', () => {
    expect(faultCounts({ requests, now: NOW }).manualCount).toBe(1)
  })

  it('기간 안 요청이 없으면 빈 목록', () => {
    expect(faultCounts({ requests: [], now: NOW })).toEqual({ rows: [], manualCount: 0 })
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
