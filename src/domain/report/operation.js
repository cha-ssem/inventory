import { addDays, toDateKey } from '../dates.js'
import { summarize } from '../ledger/summary.js'

// 월간 위탁운영 보고서의 숫자: 반입·출하 장부(물량)와 현장점검 기록(설비 정지)으로 한 시설의 한 달을 모은다.
// 날짜는 현지(한국) 날짜 'YYYY-MM-DD', 무게는 kg 정수.

const MONTH = /^(\d{4})-(\d{2})(-\d{2})?$/
const HOUR_MS = 3_600_000
const STOP_REASONS = Object.freeze({ HIGH: '긴급', FAIL: '점검 불가' })
export const UPTIME_LIMITS = Object.freeze({ maxDays: 31, maxHoursPerDay: 24 })

const pad = (n) => String(n).padStart(2, '0')
const round1 = (n) => Math.round(n * 10) / 10

// 'YYYY-MM' 또는 그달의 날짜 → 1일~말일
export const monthRange = (value) => {
  const match = MONTH.exec(value ?? '')
  if (!match) return null
  const [year, month] = [Number(match[1]), Number(match[2])]
  if (month < 1 || month > 12) return null
  const last = new Date(year, month, 0).getDate()
  return { from: `${match[1]}-${match[2]}-01`, to: `${match[1]}-${match[2]}-${pad(last)}` }
}

const previousMonth = (from) => toDateKey(new Date(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 2, 1)).slice(0, 7)
const localStartMs = (dateKey) => {
  const [y, m, d] = dateKey.split('-').map(Number)
  return new Date(y, m - 1, d).getTime()
}
const daysIn = ({ from, to }) => Math.round((localStartMs(addDays(to, 1)) - localStartMs(from)) / (24 * HOUR_MS))

// 제품별로 그 날짜까지(before: 그 날짜 전까지)의 가장 최근 실사값을 더한다
const stockAt = (counts, dateKey, before) => {
  const latest = counts
    .filter((c) => (before ? toDateKey(c.at) < dateKey : toDateKey(c.at) <= dateKey))
    .reduce((acc, c) => (acc[c.product] && Date.parse(acc[c.product].at) >= Date.parse(c.at) ? acc : { ...acc, [c.product]: c }), {})
  return Object.values(latest).reduce((sum, c) => sum + c.kg, 0)
}

const volumesOf = (entries, siteId, range) => {
  const s = summarize(entries, { ...range, siteId })
  const counts = entries.filter((e) => e.kind === 'COUNT' && e.siteId === siteId)
  const stockStartKg = stockAt(counts, range.from, true)
  const stockEndKg = stockAt(counts, range.to, false)
  const productionKg = s.recoveryKg + stockEndKg - stockStartKg
  return {
    inKg: s.inKg,
    processedKg: s.inKg, // 그달 반입한 폐기물은 그달 처리한 것으로 본다
    outKg: s.outKg,
    recoveryKg: s.recoveryKg,
    residueKg: s.residueKg,
    recoveryRate: s.recoveryRate,
    residueRate: s.residueRate,
    byProduct: s.byProduct,
    byWasteType: s.byWasteType,
    stockStartKg,
    stockEndKg,
    hasCounts: counts.some((c) => toDateKey(c.at) <= range.to),
    productionKg,
    reductionRate: s.inKg > 0 ? 1 - (productionKg + s.residueKg) / s.inKg : null,
  }
}

const isStop = (r) => r.status !== 'CANCELLED' && (r.priority === 'HIGH' || r.completion?.result === 'FAIL')
const machineName = (masters, id) => masters.machines.find((m) => m.machineId === id)?.name ?? id

// 긴급·점검 불가 요청의 요청~완료(끝나지 않았으면 지금) 중 그달에 든 시간 × 하루 가동 시간 비율
const stopsOf = ({ requests, masters, siteId, range, hoursPerDay, now }) => {
  const [start, end] = [localStartMs(range.from), localStartMs(addDays(range.to, 1))]
  return requests
    .filter((r) => r.siteId === siteId && isStop(r))
    .map((r) => {
      const from = Math.max(Date.parse(r.requestedAt), start)
      const to = Math.min(r.completedAt ? Date.parse(r.completedAt) : Date.parse(now), end)
      return { r, from, to }
    })
    .filter(({ from, to }) => to > from)
    .sort((a, b) => a.from - b.from)
    .map(({ r, from, to }) => ({
      requestId: r.requestId,
      machineName: machineName(masters, r.machineId),
      title: r.title,
      reason: STOP_REASONS[r.priority] ?? STOP_REASONS[r.completion?.result] ?? '',
      from: new Date(from).toISOString(),
      to: r.completedAt ? new Date(to).toISOString() : '',
      hours: round1(((to - from) / HOUR_MS) * (hoursPerDay / 24)),
    }))
}

const uptimeRate = (plannedHours, downHours) => (plannedHours > 0 ? Math.max(0, (plannedHours - downHours) / plannedHours) : null)

const uptimeOf = (args) => {
  const { entries, siteId, range, hoursPerDay } = args
  const loadDays = new Set(entries.filter((e) => e.kind === 'IN' && e.siteId === siteId && toDateKey(e.at) >= range.from && toDateKey(e.at) <= range.to).map((e) => toDateKey(e.at))).size
  const operatingDays = loadDays > 0 ? loadDays : daysIn(range)
  const stops = stopsOf(args)
  const plannedHours = operatingDays * hoursPerDay
  const downHours = Math.min(plannedHours, round1(stops.reduce((sum, s) => sum + s.hours, 0)))
  return { operatingDays, hoursPerDay, plannedHours, downHours, rate: uptimeRate(plannedHours, downHours), stops, edited: false }
}

// entries: 취소를 뺀 장부 기록(activeEntries), requests: 점검 요청(foldRequests), masters: { sites, machines }
export const collectOperation = ({ entries, requests, masters, siteId, from, to, hoursPerDay, now }) => {
  const range = { from, to }
  const prevMonth = previousMonth(from)
  const prev = volumesOf(entries, siteId, monthRange(prevMonth))
  return {
    month: from.slice(0, 7),
    siteId,
    siteName: masters.sites.find((s) => s.siteId === siteId)?.name ?? siteId,
    volumes: volumesOf(entries, siteId, range),
    previous: { month: prevMonth, inKg: prev.inKg, outKg: prev.outKg, recoveryKg: prev.recoveryKg, residueKg: prev.residueKg, recoveryRate: prev.recoveryRate },
    uptime: uptimeOf({ entries, requests, masters, siteId, range, hoursPerDay, now }),
  }
}

const NUMBER = /^\d+(\.\d+)?$/
const toNumber = (value) => (NUMBER.test(String(value ?? '').trim()) ? Number(String(value).trim()) : NaN)

// 보고서 초안에서 사람이 고친 운영 일수·하루 가동 시간·정지 시간으로 가동률을 다시 계산한다
export const applyUptime = (uptime, changes) => {
  const days = toNumber(changes.operatingDays)
  const perDay = toNumber(changes.hoursPerDay)
  const down = toNumber(changes.downHours)
  if (!Number.isInteger(days) || days < 0 || days > UPTIME_LIMITS.maxDays) return { ok: false, error: `운영 일수는 0~${UPTIME_LIMITS.maxDays} 사이 정수로 입력하세요.` }
  if (!(perDay > 0 && perDay <= UPTIME_LIMITS.maxHoursPerDay)) return { ok: false, error: '하루 가동 시간은 0보다 크고 24 이하로 입력하세요.' }
  const plannedHours = round1(days * perDay)
  if (!(down >= 0 && down <= plannedHours)) return { ok: false, error: `정지 시간은 0~${plannedHours}시간 사이로 입력하세요.` }
  if (days === uptime.operatingDays && perDay === uptime.hoursPerDay && round1(down) === uptime.downHours) return { ok: true, value: uptime }
  return {
    ok: true,
    value: { ...uptime, operatingDays: days, hoursPerDay: perDay, plannedHours, downHours: round1(down), rate: uptimeRate(plannedHours, round1(down)), edited: true },
  }
}

export { operationBody } from './operationBody.js'
