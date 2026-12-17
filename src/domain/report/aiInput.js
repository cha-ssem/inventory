import { KG_PER_TON, PRODUCTS } from '../ledger/constants.js'
import { reportKindOf } from './report.js'

// AI 보고서 초안(6단계)에 보낼 내용: 문장을 쓰는 데 필요한 글만 고른다.
// 내부 ID, 작성자·완료자 이름, 기존 문장은 보내지 않는다 (서버 ReportLogic.gs가 한 번 더 걸러 자른다).
export const AI_DRAFT_TIMEOUT_MS = 90_000
export const SUBMIT_TIMEOUT_MS = 90_000 // 잠금 대기 + 시트 기록 + PDF 변환 + 메일 + 결과 기록
// 서버 ReportLogic.gs의 REPORT_LIMITS.maxInputChars와 같게 (비용·요청 시간 보호)
export const AI_INPUT_MAX_CHARS = 40_000

export const isAiInputTooLarge = (input) => JSON.stringify(input).length > AI_INPUT_MAX_CHARS

const tons = (kg) => Math.round(kg) / KG_PER_TON
const percent = (rate) => (rate === null || rate === undefined ? null : Math.round(rate * 1000) / 10)
const tonsTable = (table, labelOf) => Object.fromEntries(Object.entries(table).map(([key, kg]) => [labelOf(key), tons(kg)]))

// 위탁운영 보고서의 숫자: AI가 단위를 잘못 바꾸지 않도록 톤·%로 바꿔 보낸다 (요청 ID 같은 내부 값은 빼고)
const operationForAi = ({ month, volumes: v, previous: p, uptime: u }) => ({
  month,
  volumes: {
    inTons: tons(v.inKg), processedTons: tons(v.processedKg), outTons: tons(v.outKg), recoveryTons: tons(v.recoveryKg), residueTons: tons(v.residueKg),
    stockStartTons: tons(v.stockStartKg), stockEndTons: tons(v.stockEndKg), productionTons: tons(v.productionKg),
    recoveryPercent: percent(v.recoveryRate), residuePercent: percent(v.residueRate), reductionPercent: percent(v.reductionRate), hasCounts: v.hasCounts,
    byProductTons: tonsTable(v.byProduct, (key) => PRODUCTS[key]?.label ?? key),
    byWasteTypeTons: tonsTable(v.byWasteType, (key) => key),
  },
  previous: { month: p.month, inTons: tons(p.inKg), outTons: tons(p.outKg), recoveryPercent: percent(p.recoveryRate) },
  uptime: {
    operatingDays: u.operatingDays, hoursPerDay: u.hoursPerDay, plannedHours: u.plannedHours, downHours: u.downHours, uptimePercent: percent(u.rate),
    stops: u.stops.map(({ machineName, title, reason, hours }) => ({ machineName, title, reason, hours })),
  },
})

export const buildAiInput = ({ kind, title, period, from, to, siteNames, snapshot }) => ({
  kind: reportKindOf({ kind }),
  ...(snapshot.operation ? { operation: operationForAi(snapshot.operation) } : {}),
  title,
  period,
  from,
  to,
  siteNames,
  stats: snapshot.stats,
  completed: snapshot.completed.map(({ siteName, machineName, title: t, result, findings, actions, usedParts, completedAt }) => ({
    siteName, machineName, title: t, result, findings, actions, usedParts, completedAt,
  })),
  open: snapshot.open.map(({ siteName, title: t, priority, status, assignee, dueDate }) => ({ siteName, title: t, priority, status, assignee, dueDate })),
})

// 7단계 제출에 보낼 내용: AI 입력 내용 + 보고서 ID·버전·작성자·문장·확정 일시 (시트 기록과 메일·PDF에 쓰임)
export const buildSubmission = (report) => ({
  ...buildAiInput(report),
  reportId: report.reportId,
  version: report.version,
  author: report.author,
  aiUsed: report.aiUsed,
  finalizedAt: report.finalizedAt,
  body: report.body,
})
