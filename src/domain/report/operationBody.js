import { PRIORITIES } from '../inspection/constants.js'
import { formatTons } from '../ledger/entries.js'

// 월간 위탁운영 보고서의 기본 문장 (AI 초안을 쓰지 않을 때). 숫자는 collectOperation 결과에서만 가져온다.

// 0.5 → '50%', 0.3333 → '33.3%', null → '-'
export const formatPercent = (rate) => (rate === null || rate === undefined ? '-' : `${String(Math.round(rate * 1000) / 10)}%`)

const monthLabel = (month) => `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`
const lines = (items, empty) => (items.length === 0 ? empty : items.map((line) => `- ${line}`).join('\n'))

// 전월 대비 증감 (전월이 0이면 비교하지 않는다)
const change = (current, previous) => {
  if (!previous) return '전월 기록 없음'
  const diff = Math.round(((current - previous) / previous) * 1000) / 10
  return `전월 ${formatTons(previous)}톤, ${diff >= 0 ? '+' : ''}${diff}%`
}

const summaryText = ({ month, volumes: v, uptime: u }) =>
  `${monthLabel(month)} 반입 ${formatTons(v.inKg)}톤, 출하 ${formatTons(v.outKg)}톤(회수 제품 ${formatTons(v.recoveryKg)}톤, 잔재물 ${formatTons(v.residueKg)}톤). ` +
  `회수율 ${formatPercent(v.recoveryRate)}, 감량률 ${formatPercent(v.reductionRate)}, 설비 가동률 ${formatPercent(u.rate)}.`

const findingsText = ({ volumes: v, previous: p }) =>
  lines(
    [
      `반입: ${formatTons(v.inKg)}톤 (${change(v.inKg, p.inKg)})`,
      `출하: ${formatTons(v.outKg)}톤 (${change(v.outKg, p.outKg)})`,
      `회수율: ${formatPercent(v.recoveryRate)} (전월 ${formatPercent(p.recoveryRate)}), 잔재물 비율 ${formatPercent(v.residueRate)}`,
      `감량률: ${formatPercent(v.reductionRate)} (생산량 ${formatTons(v.productionKg)}톤, 야적량 ${formatTons(v.stockStartKg)}톤 → ${formatTons(v.stockEndKg)}톤${v.hasCounts ? '' : ', 실사 기록 없음'})`,
    ],
    '',
  )

const actionsText = ({ uptime }, completed) =>
  lines(
    [
      ...uptime.stops.map((s) => `${s.machineName} · ${s.title} (정지 약 ${s.hours}시간, ${s.reason})`),
      ...completed.filter((c) => c.actions).map((c) => `${c.machineName} · ${c.title}: ${c.actions}`),
    ],
    '설비 정지·정비 사항 없음',
  )

export const operationBody = (operation, { completed, open }) => ({
  summary: summaryText(operation),
  findings: findingsText(operation),
  actions: actionsText(operation, completed),
  nextPlan: lines(
    open.map((o) => `[${PRIORITIES[o.priority] ?? o.priority}] ${o.machineName} · ${o.title} (${o.assignee || '담당 미정'}, ${o.dueDate || '예정일 미정'})`),
    '남은 점검 요청 없음',
  ),
})
