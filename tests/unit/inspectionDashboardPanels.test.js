import { describe, it, expect } from 'vitest'
import { faultCounts, weeklyRequestCounts } from '../../src/domain/inspection/dashboardPanels.js'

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

describe('weeklyRequestCounts (최근 7일 점검 요청·완료)', () => {
  // 시간대 영향을 피하려고 하루 한가운데(로컬 정오 근처) 시각을 쓴다
  const at = (day) => new Date(`${day}T12:00:00`).toISOString()
  const NOW = at('2026-12-17')

  it('오늘을 끝으로 7일, 날마다 들어온 요청(취소 제외)과 완료한 요청 수', () => {
    const requests = [
      req('A', { requestedAt: at('2026-12-17') }),
      req('B', { requestedAt: at('2026-12-15'), status: 'COMPLETED', completedAt: at('2026-12-17') }),
      req('C', { requestedAt: at('2026-12-11'), status: 'COMPLETED', completedAt: at('2026-12-11') }),
      req('D', { requestedAt: at('2026-12-16'), status: 'CANCELLED' }),
      req('E', { requestedAt: at('2026-12-10'), status: 'COMPLETED', completedAt: at('2026-12-10') }), // 7일 밖
    ]
    expect(weeklyRequestCounts({ requests, now: NOW })).toEqual([
      { day: '2026-12-11', requested: 1, completed: 1 },
      { day: '2026-12-12', requested: 0, completed: 0 },
      { day: '2026-12-13', requested: 0, completed: 0 },
      { day: '2026-12-14', requested: 0, completed: 0 },
      { day: '2026-12-15', requested: 1, completed: 0 },
      { day: '2026-12-16', requested: 0, completed: 0 },
      { day: '2026-12-17', requested: 1, completed: 1 },
    ])
  })

  it('요청이 없으면 7일 모두 0', () => {
    const series = weeklyRequestCounts({ requests: [], now: NOW })
    expect(series).toHaveLength(7)
    expect(series.every((d) => d.requested === 0 && d.completed === 0)).toBe(true)
  })
})
