import { addDays, toDateKey } from '../dates.js'
import { STOP_REASONS } from '../inspection/constants.js'
import { UNKNOWN_REASON, clipInterval, intervalHours, intervalHoursRaw, stopInterval, unionHoursRaw } from '../inspection/stopIntervals.js'
import { monthRange } from '../report/operation.js'
import { PROCESS_STAGES } from './constants.js'

// 비가동 분석: 한 달 동안 설비가 멈춘 시간을 사유별·설비별로 쌓고 가용률을 낸다.
// 정지 구간 규칙은 위탁운영 보고서와 같다 (domain/inspection/stopIntervals.js). 그달 1일~말일(이번 달이면 지금)에 든 부분만 센다.
// 설비별 정지 시간은 같은 설비에서 겹친 구간을 한 번만 세고, 전체는 설비별 합이다. 사유별은 기록마다 더한다(겹치면 각 사유에 모두 들어감).
// 가용률 = 1 - 정지 시간 ÷ (그달 지난 날 수 × 하루 가동 시간). 이번 달은 오늘도 하루로 센다.

export const REASON_LABELS = Object.freeze({ ...STOP_REASONS, [UNKNOWN_REASON]: '사유 미기록' })
// 표시 순서: 고장 → 계획 정비 → 투입 부족 → 정전 → 기타 → 미기록
const REASON_ORDER = ['BREAKDOWN', 'PLANNED', 'NO_FEED', 'POWER', 'OTHER', UNKNOWN_REASON]

const round1 = (n) => Math.round(n * 10) / 10
const localStartMs = (dateKey) => {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}

// 그달 1일 0시 ~ 다음 달 1일 0시, 이번 달이면 지금까지. 지난 날 수는 오늘을 하루로 센다.
const periodOf = (month, now) => {
  const range = monthRange(month)
  if (!range) return null
  const today = toDateKey(now)
  const startMs = localStartMs(range.from)
  const monthEndMs = localStartMs(addDays(range.to, 1))
  const isCurrent = today >= range.from && today <= range.to
  const days = isCurrent ? Number(today.slice(8, 10)) : today < range.from ? 0 : Number(range.to.slice(8, 10))
  return { ...range, startMs, endMs: Math.min(monthEndMs, Date.parse(now)), days, isCurrent }
}

const stageOf = (model) => PROCESS_STAGES.find((s) => s.model === model)?.label ?? ''

const stopsIn = (requests, period, { hoursPerDay, now }) =>
  requests
    .map((r) => {
      const interval = stopInterval(r, { hoursPerDay, now })
      const clipped = interval ? clipInterval(interval, period.startMs, period.endMs) : null
      return clipped ? { request: r, ...clipped, raw: intervalHoursRaw(clipped), hours: intervalHours(clipped) } : null
    })
    .filter(Boolean)

// 반올림 전 값을 더한 뒤 한 번만 반올림한다
const sumHours = (list) => round1(list.reduce((t, s) => t + s.raw, 0))

const byReasonOf = (stops) =>
  REASON_ORDER.map((reason) => {
    const mine = stops.filter((s) => s.reason === reason)
    return { reason, label: REASON_LABELS[reason], hours: sumHours(mine), count: mine.length }
  }).filter((r) => r.count > 0)

const availability = (hours, plannedHours) => (plannedHours > 0 ? Math.max(0, 1 - hours / plannedHours) : null)

const machineRow = (machine, stops, plannedHours) => {
  const mine = stops.filter((s) => s.request.machineId === machine.machineId)
  const raw = unionHoursRaw(mine)
  const hours = round1(raw)
  const reasons = byReasonOf(mine)
  const top = [...reasons].sort((a, b) => b.hours - a.hours)[0] ?? null
  return {
    machineId: machine.machineId,
    name: machine.name,
    stage: stageOf(machine.model),
    hours,
    count: mine.length,
    topReason: top ? { reason: top.reason, label: top.label, hours: top.hours } : null,
    availability: availability(raw, plannedHours),
    raw,
  }
}

const recordOf = (s, machines) => ({
  requestId: s.request.requestId,
  title: s.request.title,
  machineName: machines.find((m) => m.machineId === s.request.machineId)?.name ?? s.request.machineId,
  reason: s.reason,
  label: REASON_LABELS[s.reason],
  hours: s.hours,
  at: new Date(s.toMs).toISOString(),
  open: s.open,
})

// 이 범위의 설비: 지금 배치된 설비 + 그달 정지 기록이 있는 설비(다른 현장으로 옮겼어도)
const machinesInScope = (machines, siteIds, stops) => {
  const stopped = new Set(stops.map((s) => s.request.machineId))
  return machines.filter((m) => (m.siteId && siteIds.has(m.siteId)) || stopped.has(m.machineId))
}

const analyze = ({ sites, machines, requests, siteId, period, hoursPerDay, now }) => {
  const siteIds = new Set(sites.filter((s) => s.active !== false && (!siteId || s.siteId === siteId)).map((s) => s.siteId))
  const stops = stopsIn(requests.filter((r) => siteIds.has(r.siteId)), period, { hoursPerDay, now })
  const scope = machinesInScope(machines, siteIds, stops)
  const plannedPerMachine = period.days * hoursPerDay
  const byMachine = scope.map((m) => machineRow(m, stops, plannedPerMachine))
  const totalRaw = byMachine.reduce((t, m) => t + m.raw, 0)
  return {
    totalHours: round1(totalRaw),
    count: stops.length,
    unknownCount: stops.filter((s) => s.reason === UNKNOWN_REASON).length,
    plannedHours: plannedPerMachine * scope.length,
    availability: availability(totalRaw, plannedPerMachine * scope.length),
    byReason: byReasonOf(stops),
    byMachine: byMachine.map(({ raw, ...m }) => m).sort((a, b) => b.hours - a.hours || a.machineId.localeCompare(b.machineId)),
    records: [...stops].sort((a, b) => b.toMs - a.toMs).map((s) => recordOf(s, machines)),
  }
}

const previousMonth = (month) => {
  const [y, m] = month.split('-').map(Number)
  return toDateKey(new Date(y, m - 2, 1)).slice(0, 7)
}

// month: 'YYYY-MM', siteId: 비우면 사용 중인 전체 시설. 지난달 합계도 함께 돌려준다(견주기용).
export const downtimeAnalysis = ({ sites, machines, requests, month, siteId = '', hoursPerDay, now }) => {
  const period = periodOf(month, now)
  if (!period || !(hoursPerDay >= 1 && hoursPerDay <= 24)) return null
  const args = { sites, machines, requests, siteId, hoursPerDay, now }
  const current = analyze({ ...args, period })
  const prevPeriod = periodOf(previousMonth(month), now)
  const prev = analyze({ ...args, period: prevPeriod })
  return {
    month,
    days: period.days,
    isCurrent: period.isCurrent,
    hoursPerDay,
    ...current,
    previous: { month: previousMonth(month), totalHours: prev.totalHours, availability: prev.availability },
  }
}
