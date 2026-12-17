import { cleanText } from '../validation.js'
import { PRIORITIES } from '../inspection/constants.js'
import { applyUptime, operationBody } from './operation.js'

// 보고서: 초안(DRAFT) → 확정(FINALIZED, 내용 고정) → 제출(7단계). 확정본을 고치려면 다음 버전 초안을 새로 만든다.
// 종류: 점검 보고서(현장 여러 곳의 점검 기록), 위탁운영 보고서(시설 한 곳의 한 달 물량·가동·정비, 지자체 제출용)
export const REPORT_KINDS = Object.freeze({ INSPECTION: '점검 보고서', OPERATION: '위탁운영 보고서' })
export const REPORT_PERIODS = Object.freeze({ DAILY: '일간', WEEKLY: '주간', MONTHLY: '월간' })
export const REPORT_STATUSES = Object.freeze({ DRAFT: '초안', FINALIZED: '확정', SUBMITTED: '제출 완료' })
export const REPORT_SECTIONS = Object.freeze({ summary: '요약', findings: '주요 발견 사항', actions: '조치 사항', nextPlan: '다음 계획' })
export const REPORT_LIMITS = Object.freeze({ maxSection: 2000 })
// 네 문단의 저장 키는 같고 이름만 다르다 (시트·AI 응답 형식을 함께 쓰기 위해)
const OPERATION_SECTIONS = Object.freeze({ summary: '운영 개요', findings: '물량 실적 분석', actions: '설비 운영·정비', nextPlan: '특이 사항·다음 달 계획' })

// 종류가 없는 예전 보고서는 점검 보고서
export const reportKindOf = (report) => (report?.kind === 'OPERATION' ? 'OPERATION' : 'INSPECTION')
export const sectionLabels = (kind) => (kind === 'OPERATION' ? OPERATION_SECTIONS : REPORT_SECTIONS)

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/
const fail = (error) => ({ ok: false, error })
const lines = (items, empty) => (items.length === 0 ? empty : items.map((line) => `- ${line}`).join('\n'))

// AI 없이 스냅숏으로 만드는 기본 문장 (6단계 AI 초안이 없거나 쓰지 않을 때). 위탁운영 보고서는 물량·가동 문장.
export const defaultBody = (snapshot) => (snapshot.operation ? operationBody(snapshot.operation, snapshot) : inspectionBody(snapshot))

const inspectionBody = ({ stats, completed, open }) => ({
  summary:
    `점검 ${stats.completed}건 완료(이상 없음 ${stats.ok}건, 조치 필요 ${stats.issue}건, 점검 불가 ${stats.fail}건). ` +
    `새 요청 ${stats.newRequests}건, 남은 요청 ${stats.open}건(긴급 ${stats.urgentOpen}건). 사용 부품 ${stats.partsUsed}개.`,
  findings: lines(
    completed.filter((c) => c.result !== 'OK').map((c) => `${c.siteName} · ${c.title}: ${c.findings || '내용 없음'}`),
    '특이 사항 없음',
  ),
  actions: lines(
    completed.filter((c) => c.actions).map((c) => `${c.siteName} · ${c.title}: ${c.actions}`),
    '조치 사항 없음',
  ),
  nextPlan: lines(
    open.map((o) => `[${PRIORITIES[o.priority] ?? o.priority}] ${o.siteName} · ${o.title} (${o.assignee || '담당 미정'}, ${o.dueDate || '예정일 미정'})`),
    '남은 점검 요청 없음',
  ),
})

const titleOf = ({ kind, period, from, to, siteNames }) =>
  kind === 'OPERATION'
    ? `${from.slice(0, 4)}년 ${Number(from.slice(5, 7))}월 ${siteNames?.[0] ?? ''} 위탁운영 보고서`
    : `${REPORT_PERIODS[period]} 점검 보고서 (${from === to ? from : `${from} ~ ${to}`})`

const checkOperation = (input, snapshot) => {
  if (input.period !== 'MONTHLY') return '위탁운영 보고서는 월간으로만 만듭니다.'
  if (input.siteIds.length !== 1) return '위탁운영 보고서는 시설 한 곳을 고르세요.'
  if (!snapshot.operation) return '물량·가동 데이터를 모으지 못했습니다.'
  return ''
}

const checkDraftInput = (input, snapshot) => {
  const kind = input.kind ?? 'INSPECTION'
  if (!Object.hasOwn(REPORT_KINDS, kind)) return '보고서 종류를 고르세요.'
  if (!Object.hasOwn(REPORT_PERIODS, input.period)) return '보고서 기간(일간·주간·월간)을 고르세요.'
  if (!DATE_KEY.test(input.from ?? '') || !DATE_KEY.test(input.to ?? '')) return '날짜를 고르세요.'
  if (!Array.isArray(input.siteIds) || input.siteIds.length === 0) return '현장을 하나 이상 고르세요.'
  return kind === 'OPERATION' ? checkOperation(input, snapshot) : ''
}

export const createDraft = (input, snapshot, { now, makeId, author = '' }) => {
  const error = checkDraftInput(input, snapshot)
  if (error) return fail(error)
  const kind = input.kind ?? 'INSPECTION'
  return {
    ok: true,
    value: {
      reportId: makeId(),
      kind,
      title: titleOf({ ...input, kind }),
      period: input.period,
      from: input.from,
      to: input.to,
      siteIds: [...input.siteIds],
      siteNames: [...(input.siteNames ?? [])],
      snapshot,
      body: defaultBody(snapshot),
      status: 'DRAFT',
      version: 1,
      supersedes: null,
      author: cleanText(author),
      aiUsed: false,
      createdAt: now,
      updatedAt: now,
    },
  }
}

const checkSections = (changes, labels) => {
  const body = {}
  for (const key of Object.keys(labels)) {
    if (changes[key] === undefined) continue
    const text = cleanText(changes[key])
    if (text.length > REPORT_LIMITS.maxSection) return { error: `${labels[key]}은(는) ${REPORT_LIMITS.maxSection}자 이하로 입력하세요.` }
    body[key] = text
  }
  return { body }
}

export const updateDraft = (report, changes, now, extra = {}) => {
  if (report.status !== 'DRAFT') return fail('확정한 보고서는 고칠 수 없습니다. 수정본을 만드세요.')
  const checked = checkSections(changes, sectionLabels(reportKindOf(report)))
  if (checked.error) return fail(checked.error)
  const next = { ...report, ...extra, body: { ...report.body, ...checked.body }, updatedAt: now }
  return hasUptimeChange(next, changes) ? withUptime(next, changes) : { ok: true, value: next }
}

// 위탁운영 보고서 초안의 가동 시간 칸 (점검 보고서는 무시)
const hasUptimeChange = (report, changes) => reportKindOf(report) === 'OPERATION' && changes.operatingDays !== undefined && Boolean(report.snapshot.operation)

const withUptime = (report, changes) => {
  const { operation } = report.snapshot
  const uptime = applyUptime(operation.uptime, changes)
  if (!uptime.ok) return uptime
  if (uptime.value === operation.uptime) return { ok: true, value: report }
  return { ok: true, value: { ...report, snapshot: { ...report.snapshot, operation: { ...operation, uptime: uptime.value } } } }
}

export const finalizeReport = (report, now) => {
  if (report.status !== 'DRAFT') return fail('이미 확정한 보고서입니다.')
  if (!report.body.summary) return fail(`${sectionLabels(reportKindOf(report)).summary}을(를) 입력한 뒤 확정하세요.`)
  return { ok: true, value: { ...report, status: 'FINALIZED', finalizedAt: now, updatedAt: now } }
}

export const reviseReport = (report, { now, makeId, author = '' }) => {
  if (report.status === 'DRAFT') return fail('초안은 그대로 고치면 됩니다.')
  const { finalizedAt, submission, ...rest } = report
  return {
    ok: true,
    value: { ...rest, reportId: makeId(), version: report.version + 1, supersedes: report.reportId, status: 'DRAFT', author: cleanText(author), createdAt: now, updatedAt: now },
  }
}

// 7단계 제출 결과를 남긴다. 제출 완료 보고서는 메일 상태만 다시 고칠 수 있다 (메일 다시 보내기).
export const markSubmitted = (report, { submittedAt, mailStatus, recipients = 0 }, now) => {
  if (report.status !== 'FINALIZED' && report.status !== 'SUBMITTED') return fail('확정한 보고서만 제출할 수 있습니다.')
  return { ok: true, value: { ...report, status: 'SUBMITTED', submission: { submittedAt, mailStatus, recipients }, updatedAt: now } }
}
