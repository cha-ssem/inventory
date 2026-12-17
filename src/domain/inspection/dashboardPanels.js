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
export const faultCounts = ({ requests, now, days = FAULT_DAYS }) => {
  const recent = inPeriod(requests, now, days)
  const auto = recent.filter((r) => r.ruleId)
  const grouped = auto.reduce((acc, r) => ({ ...acc, [r.ruleId]: [...(acc[r.ruleId] ?? []), r] }), {})
  const rows = Object.entries(grouped)
    .map(([ruleId, list]) => faultRow(ruleId, list))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ko'))
  return { rows, manualCount: recent.length - auto.length }
}
