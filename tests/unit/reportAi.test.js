import { describe, it, expect } from 'vitest'
import { buildAiInput, buildSubmission, isAiInputTooLarge, AI_DRAFT_TIMEOUT_MS, AI_INPUT_MAX_CHARS } from '../../src/domain/report/aiInput.js'

const report = {
  reportId: 'rp-1', title: '일간 점검 보고서 (2026-10-19)', period: 'DAILY', from: '2026-10-19', to: '2026-10-19',
  siteIds: ['ST-01'], siteNames: ['한빛군 자원순환센터 선별동'], author: '김설비', body: { summary: '기존' },
  snapshot: {
    stats: { completed: 1, ok: 1, issue: 0, fail: 0, newRequests: 1, open: 1, urgentOpen: 0, partsUsed: 0 },
    completed: [{ requestId: 'R-1', siteId: 'ST-01', siteName: '한빛군 자원순환센터 선별동', machineId: 'EQ-01', machineName: '파쇄기 1호기', title: '정기 점검', priority: 'MID', source: 'MANUAL', completedAt: '2026-10-19T01:00:00.000Z', completedBy: '이설비', result: 'OK', findings: '이상 없음', actions: '', usedParts: [] }],
    newRequests: [{ requestId: 'R-2', siteName: '한빛군 자원순환센터 선별동', title: '새 요청' }],
    open: [{ requestId: 'R-2', siteId: 'ST-01', siteName: '한빛군 자원순환센터 선별동', machineName: '파쇄기 1호기', title: '새 요청', priority: 'LOW', status: 'REQUESTED', assignee: '', dueDate: '', requestedAt: '2026-10-19T02:00:00.000Z' }],
  },
}

describe('buildAiInput', () => {
  it('보고서 문장을 쓰는 데 필요한 글만 고른다 (ID·작성자·기존 문장은 보내지 않음)', () => {
    const input = buildAiInput(report)
    expect(input).toEqual({
      kind: 'INSPECTION', title: report.title, period: 'DAILY', from: '2026-10-19', to: '2026-10-19', siteNames: ['한빛군 자원순환센터 선별동'], stats: report.snapshot.stats,
      completed: [{ siteName: '한빛군 자원순환센터 선별동', machineName: '파쇄기 1호기', title: '정기 점검', result: 'OK', findings: '이상 없음', actions: '', usedParts: [], completedAt: '2026-10-19T01:00:00.000Z' }],
      open: [{ siteName: '한빛군 자원순환센터 선별동', title: '새 요청', priority: 'LOW', status: 'REQUESTED', assignee: '', dueDate: '' }],
    })
    expect(JSON.stringify(input)).not.toContain('김설비')
    expect(JSON.stringify(input)).not.toContain('이설비')
  })

  it('AI 요청은 오래 걸릴 수 있어 시간 제한을 넉넉히 둔다', () => {
    expect(AI_DRAFT_TIMEOUT_MS).toBeGreaterThanOrEqual(60_000)
  })
})

describe('buildSubmission', () => {
  it('AI 입력 내용에 보고서 ID·버전·작성자·문장·확정 일시를 더한다', () => {
    const finalized = { ...report, version: 2, aiUsed: true, status: 'FINALIZED', finalizedAt: '2026-10-19T03:00:00.000Z', body: { summary: '요약', findings: 'f', actions: 'a', nextPlan: 'n' } }
    expect(buildSubmission(finalized)).toEqual({
      ...buildAiInput(finalized), reportId: 'rp-1', version: 2, author: '김설비', aiUsed: true, finalizedAt: '2026-10-19T03:00:00.000Z', body: finalized.body,
    })
  })
})

describe('isAiInputTooLarge', () => {
  it('서버와 같은 4만 자 상한으로 미리 막는다', () => {
    expect(isAiInputTooLarge(buildAiInput(report))).toBe(false)
    const big = { ...report, snapshot: { ...report.snapshot, completed: Array.from({ length: 60 }, () => ({ ...report.snapshot.completed[0], findings: '가'.repeat(1000) })) } }
    expect(isAiInputTooLarge(buildAiInput(big))).toBe(true)
    expect(AI_INPUT_MAX_CHARS).toBe(40_000)
  })
})

describe('buildAiInput (위탁운영 보고서)', () => {
  const operation = {
    month: '2026-12', siteId: 'ST-01', siteName: '선별동',
    volumes: { inKg: 30_500, processedKg: 30_500, outKg: 18_000, recoveryKg: 15_000, residueKg: 3_000, recoveryRate: 0.49180, residueRate: 0.0984, byProduct: { SRF: 15_000, RESIDUE: 3_000 }, byWasteType: { 폐비닐: 30_500 }, stockStartKg: 5_000, stockEndKg: 7_000, hasCounts: true, productionKg: 17_000, reductionRate: 0.344 },
    previous: { month: '2026-11', inKg: 20_000, outKg: 10_000, recoveryKg: 10_000, residueKg: 0, recoveryRate: 0.5 },
    uptime: { operatingDays: 20, hoursPerDay: 8, plannedHours: 160, downHours: 4, rate: 0.975, edited: true, stops: [{ requestId: 'R-1', machineName: '파쇄기 1호기', title: '파쇄날 교체', reason: '긴급', from: '2026-12-15T00:00:00.000Z', to: '', hours: 4 }] },
  }
  const opReport = { ...report, kind: 'OPERATION', period: 'MONTHLY', from: '2026-12-01', to: '2026-12-31', snapshot: { ...report.snapshot, operation } }

  it('물량은 톤, 비율은 %로 바꿔 보낸다 (내부 ID는 빼고)', () => {
    const input = buildAiInput(opReport)
    expect(input.kind).toBe('OPERATION')
    expect(input.operation).toEqual({
      month: '2026-12',
      volumes: {
        inTons: 30.5, processedTons: 30.5, outTons: 18, recoveryTons: 15, residueTons: 3, stockStartTons: 5, stockEndTons: 7, productionTons: 17,
        recoveryPercent: 49.2, residuePercent: 9.8, reductionPercent: 34.4, hasCounts: true,
        byProductTons: { 'SRF(고형연료)': 15, '잔재물(소각·매립)': 3 }, byWasteTypeTons: { 폐비닐: 30.5 },
      },
      previous: { month: '2026-11', inTons: 20, outTons: 10, recoveryPercent: 50 },
      uptime: { operatingDays: 20, hoursPerDay: 8, plannedHours: 160, downHours: 4, uptimePercent: 97.5, stops: [{ machineName: '파쇄기 1호기', title: '파쇄날 교체', reason: '긴급', hours: 4 }] },
    })
    expect(JSON.stringify(input)).not.toContain('R-1')
  })

  it('비율이 없으면 null로 보낸다', () => {
    const empty = { ...opReport, snapshot: { ...opReport.snapshot, operation: { ...operation, volumes: { ...operation.volumes, recoveryRate: null } } } }
    expect(buildAiInput(empty).operation.volumes.recoveryPercent).toBeNull()
  })
})
