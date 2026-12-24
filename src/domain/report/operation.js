import { addDays, toDateKey } from '../dates.js'
import { STOP_REASONS } from '../inspection/constants.js'
import { clipInterval, intervalHours, stopInterval, unionHoursRaw } from '../inspection/stopIntervals.js'
import { summarize } from '../ledger/summary.js'

// 월간 위탁운영 보고서의 숫자: 반입·출하 장부(물량)와 현장점검 기록(설비 정지)으로 한 시설의 한 달을 모은다.
// 날짜는 현지(한국) 날짜 'YYYY-MM-DD', 무게는 kg 정수.

const MONTH = /^(\d{4})-(\d{2})(-\d{2})?$/
const HOUR_MS = 3_600_000
const LEGACY_REASONS = Object.freeze({ HIGH: '긴급', FAIL: '점검 불가' })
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

// 제품별로 그 날짜까지(before: 그 날짜 전까지)의 가장 최근 실사 기록
const latestCounts = (counts, dateKey, before) =>
  counts
    .filter((c) => (before ? toDateKey(c.at) < dateKey : toDateKey(c.at) <= dateKey))
    .reduce((acc, c) => (acc[c.product] && Date.parse(acc[c.product].at) >= Date.parse(c.at) ? acc : { ...acc, [c.product]: c }), {})

const sumKg = (latest, products) => products.reduce((sum, p) => sum + (latest[p]?.kg ?? 0), 0)

// 월초 값이 있는 제품만 야적량 변화에 넣는다 (그달 처음 실사한 제품의 재고가 그달 생산량으로 잡히지 않게)
const stockChange = (entries, siteId, range) => {
  const counts = entries.filter((e) => e.kind === 'COUNT' && e.siteId === siteId)
  const start = latestCounts(counts, range.from, true)
  const end = latestCounts(counts, range.to, false)
  const products = Object.keys(start)
  return { stockStartKg: sumKg(start, products), stockEndKg: sumKg(end, products), hasCounts: products.length > 0 }
}

const volumesOf = (entries, siteId, range) => {
  const s = summarize(entries, { ...range, siteId })
  const { stockStartKg, stockEndKg, hasCounts } = stockChange(entries, siteId, range)
  // 야적량이 출하보다 많이 줄면(실사 오차) 음수가 되므로 0으로 둔다
  const productionKg = Math.max(0, s.recoveryKg + stockEndKg - stockStartKg)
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
    hasCounts,
    productionKg,
    reductionRate: s.inKg > 0 ? 1 - (productionKg + s.residueKg) / s.inKg : null,
  }
}

const machineName = (masters, id) => masters.machines.find((m) => m.machineId === id)?.name ?? id

// 정지 사유를 적은 완료는 그 사유를, 예전 기록은 긴급·점검 불가로 표시한다
const reasonLabel = (r, interval) =>
  interval.recorded ? STOP_REASONS[interval.reason] : (LEGACY_REASONS[r.priority] ?? LEGACY_REASONS[r.completion?.result] ?? '')

// 정지 구간(domain/inspection/stopIntervals.js) 중 그달에 든 시간
const stopsOf = ({ requests, masters, siteId, range, hoursPerDay, now }) => {
  const [start, end] = [localStartMs(range.from), localStartMs(addDays(range.to, 1))]
  return requests
    .filter((r) => r.siteId === siteId)
    .map((r) => {
      const interval = stopInterval(r, { hoursPerDay, now })
      return { r, clipped: interval ? clipInterval(interval, start, end) : null }
    })
    .filter(({ clipped }) => clipped)
    .sort((a, b) => a.clipped.fromMs - b.clipped.fromMs)
    .map(({ r, clipped }) => ({
      requestId: r.requestId,
      machineName: machineName(masters, r.machineId),
      title: r.title,
      reason: reasonLabel(r, clipped),
      from: new Date(clipped.fromMs).toISOString(),
      to: clipped.open ? '' : new Date(clipped.toMs).toISOString(),
      interval: clipped, // 겹침 계산용 (보고서에는 넣지 않는다)
      hours: intervalHours(clipped),
    }))
}

const uptimeRate = (plannedHours, downHours) => (plannedHours > 0 ? Math.max(0, (plannedHours - downHours) / plannedHours) : null)

const countLoadDays = (entries, siteId, range) => {
  const inRange = (e) => e.kind === 'IN' && e.siteId === siteId && toDateKey(e.at) >= range.from && toDateKey(e.at) <= range.to
  return new Set(entries.filter(inRange).map((e) => toDateKey(e.at))).size
}

const uptimeOf = (args) => {
  const { entries, siteId, range, hoursPerDay } = args
  const loadDays = countLoadDays(entries, siteId, range)
  const calendarDays = daysIn(range)
  const operatingDays = loadDays > 0 ? loadDays : calendarDays
  const timed = stopsOf(args)
  const stops = timed.map(({ interval, ...s }) => s)
  const plannedHours = operatingDays * hoursPerDay
  const downHours = Math.min(plannedHours, round1(unionHoursRaw(timed.map((t) => t.interval))))
  return { operatingDays, calendarDays, hoursPerDay, plannedHours, downHours, rate: uptimeRate(plannedHours, downHours), stops, edited: false }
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
// 하루 가동 시간이 바뀌면 정지 시간(그대로 둔 경우)과 정지 내역도 같은 비율로 바꾼다.
// 운영 일수 상한은 그달 날 수 (그 값이 없는 예전 초안은 31일).
export const applyUptime = (uptime, changes) => {
  const days = toNumber(changes.operatingDays)
  const perDay = toNumber(changes.hoursPerDay)
  const typedDown = toNumber(changes.downHours)
  const maxDays = uptime.calendarDays ?? UPTIME_LIMITS.maxDays
  if (!Number.isInteger(days) || days < 0 || days > maxDays) return { ok: false, error: `운영 일수는 0~${maxDays} 사이 정수로 입력하세요.` }
  if (!(perDay > 0 && perDay <= UPTIME_LIMITS.maxHoursPerDay)) return { ok: false, error: '하루 가동 시간은 0보다 크고 24 이하로 입력하세요.' }
  const scale = perDay / uptime.hoursPerDay
  const down = scale !== 1 && round1(typedDown) === uptime.downHours ? round1(typedDown * scale) : typedDown
  const plannedHours = round1(days * perDay)
  if (!(down >= 0 && down <= plannedHours)) return { ok: false, error: `정지 시간은 0~${plannedHours}시간 사이로 입력하세요.` }
  if (days === uptime.operatingDays && scale === 1 && round1(down) === uptime.downHours) return { ok: true, value: uptime }
  const stops = scale === 1 ? uptime.stops : uptime.stops.map((s) => ({ ...s, hours: round1(s.hours * scale) }))
  return {
    ok: true,
    value: { ...uptime, operatingDays: days, hoursPerDay: perDay, plannedHours, downHours: round1(down), rate: uptimeRate(plannedHours, round1(down)), stops, edited: true },
  }
}

export { operationBody } from './operationBody.js'
