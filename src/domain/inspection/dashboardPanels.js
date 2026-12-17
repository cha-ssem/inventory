import { SENSOR_RULES } from '../monitor/rules.js'
import { isOpenStatus } from './flow.js'

// 현장점검 대시보드 왼쪽 칸: 이상 종류별 건수 (오른쪽 「최근 7일」은 weeklyFlow.js)

const DAY_MS = 86_400_000
export const FAULT_DAYS = 30

const inPeriod = (requests, now, days) => {
  const since = Date.parse(now) - days * DAY_MS
  return requests.filter((r) => r.status !== 'CANCELLED' && Date.parse(r.requestedAt) >= since)
}

// 센서 기준 제목에서 괄호 설명을 뺀 짧은 이름 (「모터 과전류 (이물질 걸림 의심)」 → 「모터 과전류」)
const shortTitle = (title) => title.replace(/\s*\([^()]*\)$/, '')

// 그 이상이 난 설비: 설비마다 요청 + 재발생, 많은 순 · 같으면 이름순
const machinesOf = (list, machines) => {
  const counts = list.reduce((acc, r) => ({ ...acc, [r.machineId]: (acc[r.machineId] ?? 0) + 1 + (r.recurCount ?? 0) }), {})
  return Object.entries(counts)
    .map(([machineId, count]) => ({ machineId, name: machines.find((m) => m.machineId === machineId)?.name ?? machineId, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'))
}

// 이상 종류 이름: 센서 기준 제목을 짧게, 지금 없는 기준이면 그 요청 제목
const ruleLabel = (ruleId, fallbackTitle) => {
  const rule = SENSOR_RULES.find((r) => r.id === ruleId)
  return rule ? shortTitle(rule.title) : fallbackTitle
}

// 목록의 「이상 종류」 필터 항목: 요청에 나온 센서 기준 전부(기간 제한 없음), 이름 가나다순
export const faultTypeOptions = (requests) => {
  const firstById = requests.filter((r) => r.ruleId).reduce((acc, r) => (acc[r.ruleId] ? acc : { ...acc, [r.ruleId]: r }), {})
  return Object.entries(firstById)
    .map(([ruleId, r]) => ({ ruleId, label: ruleLabel(ruleId, r.title) }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ko'))
}

const faultRow = (ruleId, list, machines) => {
  const rule = SENSOR_RULES.find((r) => r.id === ruleId)
  const recurCount = list.reduce((sum, r) => sum + (r.recurCount ?? 0), 0)
  return {
    ruleId,
    label: ruleLabel(ruleId, list[0].title),
    priority: rule?.priority ?? list[0].priority,
    requestCount: list.length,
    recurCount,
    count: list.length + recurCount,
    openCount: list.filter((r) => isOpenStatus(r.status)).length,
    machines: machinesOf(list, machines),
  }
}

// 최근 days일 센서·로그가 만든 요청(취소 제외)을 이상 종류(센서 기준)별로 요청 + 재발생 횟수로 센다.
// 직접 등록한 요청은 이상 종류가 없어 manualCount로만 돌려준다.
export const faultCounts = ({ requests, machines = [], now, days = FAULT_DAYS }) => {
  const recent = inPeriod(requests, now, days)
  const auto = recent.filter((r) => r.ruleId)
  const grouped = auto.reduce((acc, r) => ({ ...acc, [r.ruleId]: [...(acc[r.ruleId] ?? []), r] }), {})
  const rows = Object.entries(grouped)
    .map(([ruleId, list]) => faultRow(ruleId, list, machines))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ko'))
  return { rows, manualCount: recent.length - auto.length }
}
