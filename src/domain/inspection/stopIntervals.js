import { recordedStop } from './stop.js'

// 점검 요청 하나가 설비를 멈춘 구간. 비가동 분석과 위탁운영 보고서 가동률이 같은 규칙을 쓴다.
// - 완료 때 정지 사유를 적었으면: 완료 시각에서 적은 정지 시간만큼 거슬러 올라간 구간. 적은 시간을 그대로 센다(rate 1).
//   (정지 없음이면 null)
// - 예전 기록(사유 없음): 긴급 요청 또는 「점검 불가」 결과만, 요청~완료(끝나지 않았으면 지금).
//   하루 내내 멈췄다고 보지 않고 달력 시간 × 하루 가동 시간 ÷ 24로 센다(rate hoursPerDay/24).
// reason: STOP_REASONS 키, 예전 기록은 'UNKNOWN'

const HOUR_MS = 3_600_000
export const UNKNOWN_REASON = 'UNKNOWN'

const isLegacyStop = (r) => r.priority === 'HIGH' || r.completion?.result === 'FAIL'

export const stopInterval = (request, { hoursPerDay, now }) => {
  if (request.status === 'CANCELLED') return null
  const recorded = request.status === 'COMPLETED' ? recordedStop(request.completion) : null
  if (recorded) {
    if (recorded.reason === 'NONE') return null
    const toMs = Date.parse(request.completedAt)
    return { reason: recorded.reason, recorded: true, open: false, fromMs: toMs - recorded.hours * HOUR_MS, toMs, rate: 1 }
  }
  if (!isLegacyStop(request)) return null
  return {
    reason: UNKNOWN_REASON,
    recorded: false,
    open: !request.completedAt,
    fromMs: Date.parse(request.requestedAt),
    toMs: request.completedAt ? Date.parse(request.completedAt) : Date.parse(now),
    rate: hoursPerDay / 24,
  }
}

// 구간을 [startMs, endMs)로 자른다. 겹치지 않으면 null
export const clipInterval = (interval, startMs, endMs) => {
  const fromMs = Math.max(interval.fromMs, startMs)
  const toMs = Math.min(interval.toMs, endMs)
  return toMs > fromMs ? { ...interval, fromMs, toMs } : null
}

const round1 = (n) => Math.round(n * 10) / 10

// 구간 하나의 정지 시간(반올림 전). 여러 구간을 더할 때는 이 값을 더한 뒤 한 번만 반올림한다.
export const intervalHoursRaw = (interval) => ((interval.toMs - interval.fromMs) / HOUR_MS) * interval.rate
export const intervalHours = (interval) => round1(intervalHoursRaw(interval))

// 겹치는 구간은 한 번만 센다 (같은 시간에 요청이 여럿이어도). 겹친 곳은 가장 큰 rate로 센다. 반올림 전 값.
export const unionHoursRaw = (intervals) => {
  const edges = [...new Set(intervals.flatMap((i) => [i.fromMs, i.toMs]))].sort((a, b) => a - b)
  return edges.slice(1).reduce((sum, to, k) => {
    const from = edges[k]
    const rates = intervals.filter((i) => i.fromMs <= from && i.toMs >= to).map((i) => i.rate)
    return rates.length === 0 ? sum : sum + ((to - from) / HOUR_MS) * Math.max(...rates)
  }, 0)
}
