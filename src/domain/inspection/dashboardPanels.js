import { isOpenStatus } from './flow.js'

// 현장점검 대시보드 아래 두 칸: 조치가 늦은 요청, 자주 고장 나는 설비

const PRIORITY_RANK = { HIGH: 0, MID: 1, LOW: 2 }
const DAY_MS = 86_400_000
export const FREQUENT_DAYS = 30
export const PANEL_LIMIT = 5
const NO_SITE = '본사 정비 중'

const HOUR_MS = 3_600_000
const MINUTE_MS = 60_000

const byUrgency = (a, b) =>
  (PRIORITY_RANK[a.priority] ?? 3) - (PRIORITY_RANK[b.priority] ?? 3) || a.requestedAt.localeCompare(b.requestedAt)

// 열린 요청을 긴급 → 보통 → 낮음, 같은 우선순위는 오래 기다린 순으로. elapsedMs: 요청부터 지금까지
export const overdueRequests = ({ requests, now }) => {
  const nowMs = Date.parse(now)
  return requests
    .filter((r) => isOpenStatus(r.status))
    .sort(byUrgency)
    .map((request) => ({ request, elapsedMs: Math.max(0, nowMs - Date.parse(request.requestedAt)) }))
}

// 경과 시간: 하루 넘으면 「N일 N시간」, 한 시간 넘으면 「N시간 N분」, 그 밑은 「N분」, 1분 안은 「방금」
export const formatElapsed = (ms) => {
  const days = Math.floor(ms / DAY_MS)
  const hours = Math.floor((ms % DAY_MS) / HOUR_MS)
  const minutes = Math.floor((ms % HOUR_MS) / MINUTE_MS)
  if (days > 0) return hours > 0 ? `${days}일 ${hours}시간` : `${days}일`
  if (hours > 0) return minutes > 0 ? `${hours}시간 ${minutes}분` : `${hours}시간`
  return minutes > 0 ? `${minutes}분` : '방금'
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
