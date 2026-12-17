import { describe, it, expect } from 'vitest'
import { weeklyFlow } from '../../src/domain/inspection/weeklyFlow.js'

// 시간대 영향을 피하려고 그날 로컬 정오를 쓴다
const at = (day, hour = 12) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).toISOString()
const NOW = at('2026-12-17', 18)

const req = (id, over) => ({
  requestId: id, status: 'REQUESTED', requestedAt: at('2026-12-15'), completedAt: null, history: [], ...over,
})
const done = (id, from, to) => req(id, { requestedAt: at(from), status: 'COMPLETED', completedAt: at(to) })
const cancelled = (id, from, on) =>
  req(id, { requestedAt: at(from), status: 'CANCELLED', history: [{ type: 'REQUEST', at: at(from) }, { type: 'CANCEL', at: at(on) }] })

describe('weeklyFlow (최근 7일 점검 요청·완료)', () => {
  const requests = [
    req('A', { requestedAt: at('2026-12-17') }), // 오늘 들어와 열림
    done('B', '2026-12-15', '2026-12-17'), // 2일 걸림
    done('C', '2026-12-11', '2026-12-12'), // 1일
    req('D', { requestedAt: at('2026-12-01') }), // 7일 전부터 열려 있던 요청
    cancelled('E', '2026-12-09', '2026-12-13'), // 13일에 취소: 그 전까지는 열린 요청
    done('F', '2026-12-05', '2026-12-08'), // 지난주 완료, 3일
    done('G', '2026-12-04', '2026-12-04'), // 지난주 요청·완료, 0일
  ]
  const flow = weeklyFlow({ requests, now: NOW })

  it('날마다 요청(취소 제외)·완료·그날 끝 열린 요청, 요일과 오늘 표시', () => {
    expect(flow.series).toEqual([
      { day: '2026-12-11', weekday: '금', today: false, requested: 1, completed: 0, open: 3 },
      { day: '2026-12-12', weekday: '토', today: false, requested: 0, completed: 1, open: 2 },
      { day: '2026-12-13', weekday: '일', today: false, requested: 0, completed: 0, open: 1 },
      { day: '2026-12-14', weekday: '월', today: false, requested: 0, completed: 0, open: 1 },
      { day: '2026-12-15', weekday: '화', today: false, requested: 1, completed: 0, open: 2 },
      { day: '2026-12-16', weekday: '수', today: false, requested: 0, completed: 0, open: 2 },
      { day: '2026-12-17', weekday: '목', today: true, requested: 1, completed: 1, open: 2 },
    ])
  })

  it('이번 7일 합계: 요청·완료, 열린 요청 변화(7일 전 끝 → 오늘), 평균 처리 일수', () => {
    // 12-10 끝 열린 요청: D, E → 2. 오늘 2 → 변화 0
    expect(flow.current).toEqual({ requested: 3, completed: 2, openStart: 2, openEnd: 2, openChange: 0, avgLeadDays: 1.5 })
  })

  it('지난 7일(12-04 ~ 12-10)과 비교할 숫자', () => {
    expect(flow.previous).toEqual({ requested: 2, completed: 2, avgLeadDays: 1.5 })
  })

  it('완료가 없으면 평균 처리 일수는 null', () => {
    const empty = weeklyFlow({ requests: [], now: NOW })
    expect(empty.current).toEqual({ requested: 0, completed: 0, openStart: 0, openEnd: 0, openChange: 0, avgLeadDays: null })
    expect(empty.series).toHaveLength(7)
  })

  it('취소 시각을 모르는 옛 취소 요청은 들어온 날 바로 닫힌 것으로 본다', () => {
    const old = req('X', { requestedAt: at('2026-12-12'), status: 'CANCELLED', history: [] })
    const series = weeklyFlow({ requests: [old], now: NOW }).series
    expect(series.every((d) => d.open === 0 && d.requested === 0)).toBe(true)
  })
})
