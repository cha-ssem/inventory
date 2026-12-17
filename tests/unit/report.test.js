import { describe, it, expect } from 'vitest'
import { createDraft, defaultBody, finalizeReport, markSubmitted, reviseReport, updateDraft, REPORT_LIMITS, reportKindOf, sectionLabels } from '../../src/domain/report/report.js'

const NOW = '2026-10-19T09:00:00.000Z'
const LATER = '2026-10-19T10:00:00.000Z'
const snapshot = {
  stats: { completed: 2, ok: 1, issue: 1, fail: 0, newRequests: 3, open: 1, urgentOpen: 1, partsUsed: 2 },
  completed: [
    { requestId: 'R-1', siteName: '한빛군 자원순환센터 선별동', machineName: '파쇄기 1호기', title: '정기 점검', result: 'OK', findings: '이상 없음', actions: '', usedParts: [] },
    { requestId: 'R-2', siteName: '새솔시 생활폐기물 선별장', machineName: '파쇄기 1호기', title: '균열', result: 'ISSUE', findings: '균열 0.3mm', actions: '정밀진단 요청', usedParts: [{ partNo: 'RC-SP-001', qty: 2 }] },
  ],
  newRequests: [],
  open: [{ requestId: 'R-3', siteName: '한빛군 자원순환센터 건조동', title: '건조기 과열', priority: 'HIGH', status: 'ASSIGNED', assignee: '박점검', dueDate: '2026-10-20' }],
}
const input = { period: 'WEEKLY', from: '2026-10-12', to: '2026-10-18', siteIds: ['ST-01', 'ST-07'], siteNames: ['한빛군 자원순환센터 선별동', '새솔시 생활폐기물 선별장'] }
let n = 0
const ctx = { now: NOW, makeId: () => `id-${++n}`, author: '김설비' }

describe('defaultBody (AI 없이 만드는 기본 문장)', () => {
  it('요약에 숫자를, 주요 발견·조치에 조치가 필요했던 점검을, 다음 계획에 열린 요청을 넣는다', () => {
    const body = defaultBody(snapshot)
    expect(body.summary).toMatch(/점검 2건 완료.*이상 없음 1건.*조치 필요 1건/)
    expect(body.findings).toContain('새솔시 생활폐기물 선별장')
    expect(body.findings).toContain('균열 0.3mm')
    expect(body.findings).not.toContain('한빛군')
    expect(body.actions).toContain('정밀진단 요청')
    expect(body.nextPlan).toMatch(/\[긴급\] 한빛군 자원순환센터 건조동 · 건조기 과열 \(박점검, 2026-10-20\)/)
  })

  it('완료·열린 요청이 없으면 그렇다고 쓴다', () => {
    const body = defaultBody({ ...snapshot, stats: { ...snapshot.stats, completed: 0, ok: 0, issue: 0 }, completed: [], open: [] })
    expect(body.findings).toBe('특이 사항 없음')
    expect(body.nextPlan).toBe('남은 점검 요청 없음')
  })
})

describe('createDraft', () => {
  it('기간·현장·스냅숏과 기본 문장으로 초안(버전 1)을 만든다', () => {
    const result = createDraft(input, snapshot, ctx)
    expect(result.ok).toBe(true)
    expect(result.value).toMatchObject({
      period: 'WEEKLY', from: '2026-10-12', to: '2026-10-18', siteIds: ['ST-01', 'ST-07'], status: 'DRAFT', version: 1,
      supersedes: null, author: '김설비', createdAt: NOW, updatedAt: NOW, aiUsed: false,
      title: '주간 점검 보고서 (2026-10-12 ~ 2026-10-18)',
    })
    expect(result.value.snapshot).toEqual(snapshot)
    expect(result.value.body.summary).toMatch(/점검 2건 완료/)
  })

  it('일간 제목은 날짜 하나', () => {
    expect(createDraft({ ...input, period: 'DAILY', from: '2026-10-15', to: '2026-10-15' }, snapshot, ctx).value.title).toBe('일간 점검 보고서 (2026-10-15)')
  })

  it.each([
    ['기간', { period: 'YEARLY' }],
    ['현장 없음', { siteIds: [] }],
    ['날짜', { from: 'x' }],
  ])('%s가 틀리면 거부한다', (_, change) => {
    expect(createDraft({ ...input, ...change }, snapshot, ctx).ok).toBe(false)
  })
})

describe('updateDraft · finalizeReport · reviseReport', () => {
  const draft = () => createDraft(input, snapshot, ctx).value

  it('초안의 문장을 고치면 수정 시각이 바뀐다 (원래 보고서는 그대로)', () => {
    const original = draft()
    const result = updateDraft(original, { summary: ' 새 요약 ', findings: 'a', actions: 'b', nextPlan: 'c' }, LATER)
    expect(result.value.body).toEqual({ summary: '새 요약', findings: 'a', actions: 'b', nextPlan: 'c' })
    expect(result.value.updatedAt).toBe(LATER)
    expect(original.body.summary).not.toBe('새 요약')
  })

  it('문장이 너무 길면 거부한다', () => {
    expect(updateDraft(draft(), { summary: '가'.repeat(REPORT_LIMITS.maxSection + 1) }, LATER)).toMatchObject({ ok: false, error: expect.stringMatching(/자 이하/) })
  })

  it('확정하면 더 고칠 수 없다', () => {
    const final = finalizeReport(draft(), LATER).value
    expect(final).toMatchObject({ status: 'FINALIZED', finalizedAt: LATER })
    expect(updateDraft(final, { summary: 'x' }, LATER)).toMatchObject({ ok: false, error: expect.stringMatching(/확정/) })
    expect(finalizeReport(final, LATER).ok).toBe(false)
  })

  it('요약이 비어 있으면 확정하지 않는다', () => {
    const empty = updateDraft(draft(), { summary: '' }, LATER).value
    expect(finalizeReport(empty, LATER)).toMatchObject({ ok: false, error: expect.stringMatching(/요약/) })
  })

  it('확정본을 고치려면 같은 내용으로 다음 버전 초안을 새로 만든다', () => {
    const final = finalizeReport(draft(), LATER).value
    const revised = reviseReport(final, { now: LATER, makeId: () => 'new-id', author: '이설비' })
    expect(revised.value).toMatchObject({ reportId: 'new-id', version: 2, supersedes: final.reportId, status: 'DRAFT', body: final.body, snapshot: final.snapshot, author: '이설비' })
    expect(revised.value.finalizedAt).toBeUndefined()
    expect(reviseReport(draft(), ctx).ok).toBe(false)
  })
})

describe('markSubmitted', () => {
  const finalized = () => finalizeReport(createDraft(input, snapshot, ctx).value, LATER).value

  it('확정본을 제출 완료로 바꾸고 제출 결과(시각·메일 상태)를 남긴다', () => {
    const result = markSubmitted(finalized(), { submittedAt: LATER, mailStatus: 'SENT', recipients: 1 }, LATER)
    expect(result.value).toMatchObject({ status: 'SUBMITTED', submission: { submittedAt: LATER, mailStatus: 'SENT', recipients: 1 } })
  })

  it('제출 완료 보고서는 메일 상태만 다시 고칠 수 있다 (메일 다시 보내기)', () => {
    const failed = markSubmitted(finalized(), { submittedAt: LATER, mailStatus: 'FAILED', recipients: 1 }, LATER).value
    expect(markSubmitted(failed, { submittedAt: LATER, mailStatus: 'SENT', recipients: 1 }, LATER).value.submission.mailStatus).toBe('SENT')
  })

  it('초안은 제출할 수 없다', () => {
    expect(markSubmitted(createDraft(input, snapshot, ctx).value, { submittedAt: LATER, mailStatus: 'SENT' }, LATER)).toMatchObject({ ok: false, error: expect.stringMatching(/확정/) })
  })

  it('수정본을 만들면 제출 정보는 따라가지 않는다', () => {
    const submitted = markSubmitted(finalized(), { submittedAt: LATER, mailStatus: 'SENT', recipients: 1 }, LATER).value
    const revised = reviseReport(submitted, { now: LATER, makeId: () => 'v2', author: '' }).value
    expect(revised.submission).toBeUndefined()
    expect(revised.status).toBe('DRAFT')
  })
})

describe('위탁운영 보고서 (kind: OPERATION)', () => {
  const uptime = { operatingDays: 20, hoursPerDay: 8, plannedHours: 160, downHours: 8, rate: 0.95, stops: [], edited: false }
  const operation = {
    month: '2026-12', siteId: 'ST-01', siteName: '선별동',
    volumes: { inKg: 30_000, processedKg: 30_000, outKg: 18_000, recoveryKg: 15_000, residueKg: 3_000, recoveryRate: 0.5, residueRate: 0.1, byProduct: {}, byWasteType: {}, stockStartKg: 0, stockEndKg: 0, hasCounts: false, productionKg: 15_000, reductionRate: 0.4 },
    previous: { month: '2026-11', inKg: 0, outKg: 0, recoveryKg: 0, residueKg: 0, recoveryRate: null },
    uptime,
  }
  const opSnapshot = { ...snapshot, operation }
  const opInput = { kind: 'OPERATION', period: 'MONTHLY', from: '2026-12-01', to: '2026-12-31', siteIds: ['ST-01'], siteNames: ['선별동'] }

  it('제목은 「2026년 12월 시설 위탁운영 보고서」, 문장은 물량·가동 중심 기본 문장', () => {
    const { value } = createDraft(opInput, opSnapshot, ctx)
    expect(value).toMatchObject({ kind: 'OPERATION', period: 'MONTHLY', title: '2026년 12월 선별동 위탁운영 보고서' })
    expect(value.body.summary).toContain('반입 30톤')
    expect(defaultBody(opSnapshot).summary).toContain('가동률 95%')
  })

  it('시설은 한 곳, 기간은 월간, 물량 데이터가 있어야 한다', () => {
    expect(createDraft({ ...opInput, siteIds: ['ST-01', 'ST-02'] }, opSnapshot, ctx).error).toContain('시설 한 곳')
    expect(createDraft({ ...opInput, period: 'WEEKLY', from: '2026-12-14', to: '2026-12-20' }, opSnapshot, ctx).error).toContain('월간')
    expect(createDraft(opInput, snapshot, ctx).ok).toBe(false)
    expect(createDraft({ ...opInput, kind: 'toString' }, opSnapshot, ctx).ok).toBe(false)
  })

  it('종류가 없는 예전 보고서는 점검 보고서로 본다, 점검 보고서도 월간을 만들 수 있다', () => {
    expect(reportKindOf({})).toBe('INSPECTION')
    const monthly = createDraft({ period: 'MONTHLY', from: '2026-12-01', to: '2026-12-31', siteIds: ['ST-01'] }, snapshot, ctx).value
    expect(monthly).toMatchObject({ kind: 'INSPECTION', title: '월간 점검 보고서 (2026-12-01 ~ 2026-12-31)' })
  })

  it('문단 이름은 종류마다 다르다 (저장 키는 같음)', () => {
    expect(sectionLabels('OPERATION')).toEqual({ summary: '운영 개요', findings: '물량 실적 분석', actions: '설비 운영·정비', nextPlan: '특이 사항·다음 달 계획' })
    expect(sectionLabels('INSPECTION').summary).toBe('요약')
    expect(sectionLabels(undefined).summary).toBe('요약')
  })

  it('초안에서 운영 일수·가동 시간을 고치면 가동률을 다시 계산해 저장한다', () => {
    const draft = createDraft(opInput, opSnapshot, ctx).value
    const result = updateDraft(draft, { summary: '고침', operatingDays: '22', hoursPerDay: '8', downHours: '0' }, LATER)
    expect(result.ok).toBe(true)
    expect(result.value.body.summary).toBe('고침')
    expect(result.value.snapshot.operation.uptime).toMatchObject({ operatingDays: 22, plannedHours: 176, rate: 1, edited: true })
    expect(draft.snapshot.operation.uptime.operatingDays).toBe(20)
    expect(updateDraft(draft, { operatingDays: '40', hoursPerDay: '8', downHours: '0' }, LATER).error).toContain('운영 일수')
  })

  it('점검 보고서에는 가동 시간 값이 와도 무시한다', () => {
    const draft = createDraft(input, snapshot, ctx).value
    expect(updateDraft(draft, { operatingDays: 'x' }, LATER).ok).toBe(true)
  })

  it('확정 문구 검사는 종류별 문단 이름을 쓴다', () => {
    const draft = createDraft(opInput, opSnapshot, ctx).value
    expect(finalizeReport({ ...draft, body: { ...draft.body, summary: '' } }, LATER).error).toContain('운영 개요')
  })
})
