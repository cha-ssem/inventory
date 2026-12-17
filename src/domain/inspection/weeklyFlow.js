import { addDays, toDateKey } from '../dates.js'

// 현장점검 대시보드 「최근 7일 점검 요청·완료」: 날마다 들어온 요청·완료한 요청·그날 끝에 남은 열린 요청,
// 이번 7일 합계와 지난 7일 비교. 날짜는 기기 시간대 기준.

export const WEEK_DAYS = 7
const DAY_MS = 86_400_000
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

const weekdayOf = (dayKey) => {
  const [y, m, d] = dayKey.split('-').map(Number)
  return WEEKDAYS[new Date(y, m - 1, d).getDay()]
}

// 닫힌 날: 완료한 날, 취소는 취소 이벤트 날 (시각을 모르는 옛 기록은 들어온 날)
const closedKeyOf = (r) => {
  if (r.status === 'COMPLETED') return toDateKey(r.completedAt)
  if (r.status !== 'CANCELLED') return null
  const cancel = (r.history ?? []).find((e) => e.type === 'CANCEL')
  return toDateKey(cancel?.at ?? r.requestedAt)
}

const toRow = (r) => ({
  requestKey: toDateKey(r.requestedAt),
  closedKey: closedKeyOf(r),
  cancelled: r.status === 'CANCELLED',
  completedKey: r.status === 'COMPLETED' ? toDateKey(r.completedAt) : null,
  leadDays: r.status === 'COMPLETED' ? (Date.parse(r.completedAt) - Date.parse(r.requestedAt)) / DAY_MS : null,
})

const openAtEndOf = (rows, day) =>
  rows.filter((r) => r.requestKey <= day && !(r.closedKey && r.closedKey <= day)).length

const inRange = (key, from, to) => key !== null && key >= from && key <= to

const average = (values) =>
  values.length === 0 ? null : Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * 10) / 10

const periodTotals = (rows, from, to) => {
  const finished = rows.filter((r) => inRange(r.completedKey, from, to))
  return {
    requested: rows.filter((r) => !r.cancelled && inRange(r.requestKey, from, to)).length,
    completed: finished.length,
    avgLeadDays: average(finished.map((r) => Math.max(0, r.leadDays))),
  }
}

export const weeklyFlow = ({ requests, now, days = WEEK_DAYS }) => {
  const todayKey = toDateKey(now)
  const from = addDays(todayKey, 1 - days)
  const rows = requests.map(toRow)
  const series = Array.from({ length: days }, (_, i) => addDays(from, i)).map((day) => ({
    day,
    weekday: weekdayOf(day),
    today: day === todayKey,
    requested: rows.filter((r) => !r.cancelled && r.requestKey === day).length,
    completed: rows.filter((r) => r.completedKey === day).length,
    open: openAtEndOf(rows, day),
  }))
  const openStart = openAtEndOf(rows, addDays(from, -1))
  const openEnd = series[series.length - 1].open
  const { requested, completed, avgLeadDays } = periodTotals(rows, from, todayKey)
  return {
    series,
    current: { requested, completed, openStart, openEnd, openChange: openEnd - openStart, avgLeadDays },
    previous: periodTotals(rows, addDays(from, -days), addDays(from, -1)),
  }
}
