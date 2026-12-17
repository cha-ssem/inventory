import { SENSOR_RULES } from '../monitor/rules.js'
import { isOpenStatus } from './flow.js'

// 현장점검 대시보드 아래 두 칸: 이상 종류별 건수, 자주 고장 나는 설비

const DAY_MS = 86_400_000
export const FREQUENT_DAYS = 30
export const PANEL_LIMIT = 5
const NO_SITE = '본사 정비 중'

const inPeriod = (requests, now, days) => {
  const since = Date.parse(now) - days * DAY_MS
  return requests.filter((r) => r.status !== 'CANCELLED' && Date.parse(r.requestedAt) >= since)
}

// 센서 기준 제목에서 괄호 설명을 뺀 짧은 이름 (「모터 과전류 (이물질 걸림 의심)」 → 「모터 과전류」)
const shortTitle = (title) => title.replace(/\s*\([^()]*\)$/, '')

const faultRow = (ruleId, list) => {
  const rule = SENSOR_RULES.find((r) => r.id === ruleId)
  const recurCount = list.reduce((sum, r) => sum + (r.recurCount ?? 0), 0)
  return {
    ruleId,
    label: rule ? shortTitle(rule.title) : list[0].title,
    priority: rule?.priority ?? list[0].priority,
    requestCount: list.length,
    recurCount,
    count: list.length + recurCount,
    openCount: list.filter((r) => isOpenStatus(r.status)).length,
  }
}

// 최근 days일 센서·로그가 만든 요청(취소 제외)을 이상 종류(센서 기준)별로 요청 + 재발생 횟수로 센다.
// 직접 등록한 요청은 이상 종류가 없어 manualCount로만 돌려준다.
export const faultCounts = ({ requests, now, days = FREQUENT_DAYS }) => {
  const recent = inPeriod(requests, now, days)
  const auto = recent.filter((r) => r.ruleId)
  const grouped = auto.reduce((acc, r) => ({ ...acc, [r.ruleId]: [...(acc[r.ruleId] ?? []), r] }), {})
  const rows = Object.entries(grouped)
    .map(([ruleId, list]) => faultRow(ruleId, list))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ko'))
  return { rows, manualCount: recent.length - auto.length }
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
  const recent = inPeriod(requests, now, days)
  const grouped = recent.reduce((acc, r) => ({ ...acc, [r.machineId]: [...(acc[r.machineId] ?? []), r] }), {})
  return Object.entries(grouped)
    .map(([machineId, list]) => summarizeMachine(machineId, list, { machines, sites }))
    .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt))
    .slice(0, limit)
}
