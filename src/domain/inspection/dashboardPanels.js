import { isOpenStatus } from './flow.js'
import { partRequestRows, safeRequestedParts } from './partRequest.js'

// 현장점검 대시보드 아래 두 칸: 부품 때문에 막힌 요청, 자주 고장 나는 설비

const PRIORITY_RANK = { HIGH: 0, MID: 1, LOW: 2 }
const DAY_MS = 86_400_000
export const FREQUENT_DAYS = 30
export const PANEL_LIMIT = 5
const NO_SITE = '본사 정비 중'

const byUrgency = (a, b) =>
  (PRIORITY_RANK[a.priority] ?? 3) - (PRIORITY_RANK[b.priority] ?? 3) || a.requestedAt.localeCompare(b.requestedAt)

// 같은 품번은 수량을 합쳐 한 줄로
const mergedParts = (requestedParts) =>
  Object.entries(safeRequestedParts(requestedParts).reduce((acc, p) => ({ ...acc, [p.partNo]: (acc[p.partNo] ?? 0) + p.qty }), {})).map(
    ([partNo, qty]) => ({ partNo, qty }),
  )

// 남은 재고로 이 요청의 부품을 확인한다. shared: 재고 자체는 충분하지만 먼저 온 요청에 배정돼 모자람
const checkLines = (rows, remaining) =>
  rows.map((row) => {
    if (row.state === 'INACTIVE' || row.state === 'UNKNOWN') return { ...row, shared: false }
    const available = remaining.get(row.partNo) ?? 0
    const state = available >= row.qty ? 'OK' : 'SHORT'
    return { ...row, state, shared: state === 'SHORT' && row.stock >= row.qty }
  })

const takeStock = (remaining, lines) =>
  new Map([...remaining, ...lines.map((l) => [l.partNo, Math.max(0, (remaining.get(l.partNo) ?? 0) - l.qty)])])

// 열린 요청을 긴급 → 먼저 요청한 순으로 재고를 나눠 갖게 하고, 부품이 모자란 요청만 돌려준다
export const blockedRequests = ({ requests, parts, stockMap }) => {
  const queue = requests.filter((r) => isOpenStatus(r.status) && safeRequestedParts(r.requestedParts).length > 0).sort(byUrgency)
  const { blocked } = queue.reduce(
    ({ remaining, blocked: acc }, request) => {
      const lines = checkLines(partRequestRows(mergedParts(request.requestedParts), parts, stockMap), remaining)
      const short = lines.filter((l) => l.state !== 'OK')
      return { remaining: takeStock(remaining, lines), blocked: short.length > 0 ? [...acc, { request, lines: short }] : acc }
    },
    { remaining: new Map(stockMap), blocked: [] },
  )
  return blocked
}

const mostCommon = (titles) => {
  const counts = titles.reduce((acc, t) => ({ ...acc, [t]: (acc[t] ?? 0) + 1 }), {})
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
}

const siteNameOf = (machine, latest, sites) => {
  const siteId = machine ? machine.siteId : latest.siteId
  if (!siteId) return NO_SITE
  return sites.find((s) => s.siteId === siteId)?.name ?? siteId
}

const summarizeMachine = (machineId, list, { machines, sites }) => {
  const newestFirst = [...list].sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))
  const machine = machines.find((m) => m.machineId === machineId)
  const recurCount = list.reduce((sum, r) => sum + (r.recurCount ?? 0), 0)
  const lastAt = list.map((r) => (r.lastRecurAt && r.lastRecurAt > r.requestedAt ? r.lastRecurAt : r.requestedAt)).sort().at(-1)
  return {
    machineId,
    name: machine?.name ?? machineId,
    siteName: siteNameOf(machine, newestFirst[0], sites),
    requestCount: list.length,
    recurCount,
    count: list.length + recurCount,
    openCount: list.filter((r) => isOpenStatus(r.status)).length,
    topIssue: mostCommon(newestFirst.map((r) => r.title)),
    lastAt,
  }
}

// 최근 days일 점검 요청(취소 제외) + 재발생 횟수가 많은 설비부터 limit개
export const frequentMachines = ({ requests, machines, sites, now, days = FREQUENT_DAYS, limit = PANEL_LIMIT }) => {
  const since = Date.parse(now) - days * DAY_MS
  const recent = requests.filter((r) => r.status !== 'CANCELLED' && Date.parse(r.requestedAt) >= since)
  const grouped = recent.reduce((acc, r) => ({ ...acc, [r.machineId]: [...(acc[r.machineId] ?? []), r] }), {})
  return Object.entries(grouped)
    .map(([machineId, list]) => summarizeMachine(machineId, list, { machines, sites }))
    .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt))
    .slice(0, limit)
}
