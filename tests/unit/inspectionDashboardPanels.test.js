import { describe, it, expect } from 'vitest'
import { faultCounts, faultTypeOptions } from '../../src/domain/inspection/dashboardPanels.js'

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

  it('종류마다 설비별 횟수(요청 + 재발생), 많은 순 · 같으면 이름순, 이름을 모르면 설비 ID', () => {
    const machines = [{ machineId: 'EQ-01', name: '파쇄기 1호기' }, { machineId: 'EQ-02', name: '선별기 1호기' }]
    const list = [
      req('m1', { source: 'SENSOR', ruleId: 'motor-overcurrent', machineId: 'EQ-02', requestedAt: '2026-12-15T00:00:00.000Z' }),
      req('m2', { source: 'SENSOR', ruleId: 'motor-overcurrent', machineId: 'EQ-01', requestedAt: '2026-12-14T00:00:00.000Z', recurCount: 1 }),
      req('m3', { source: 'SENSOR', ruleId: 'motor-overcurrent', machineId: 'EQ-09', requestedAt: '2026-12-13T00:00:00.000Z' }),
    ]
    const [row] = faultCounts({ requests: list, machines, now: NOW }).rows
    expect(row.machines).toEqual([
      { machineId: 'EQ-01', name: '파쇄기 1호기', count: 2 },
      { machineId: 'EQ-09', name: 'EQ-09', count: 1 },
      { machineId: 'EQ-02', name: '선별기 1호기', count: 1 },
    ].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko')))
  })

  it('직접 등록한 요청은 건수만 따로 돌려준다', () => {
    expect(faultCounts({ requests, now: NOW }).manualCount).toBe(1)
  })

  it('기간 안 요청이 없으면 빈 목록', () => {
    expect(faultCounts({ requests: [], now: NOW })).toEqual({ rows: [], manualCount: 0 })
  })
})

describe('faultTypeOptions (목록의 이상 종류 필터)', () => {
  it('요청에 나온 센서 기준만, 짧은 이름 가나다순 (기간 제한 없음)', () => {
    const list = [
      req('1', { ruleId: 'vibration-high', requestedAt: '2025-01-01T00:00:00.000Z' }),
      req('2', { ruleId: 'motor-overcurrent' }),
      req('3', { ruleId: 'motor-overcurrent' }),
      req('4', { ruleId: 'old-rule', title: '예전 기준' }),
      req('5', {}),
    ]
    expect(faultTypeOptions(list)).toEqual([
      { ruleId: 'motor-overcurrent', label: '모터 과전류' },
      { ruleId: 'old-rule', label: '예전 기준' },
      { ruleId: 'vibration-high', label: '진동 이상' },
    ])
  })
})
