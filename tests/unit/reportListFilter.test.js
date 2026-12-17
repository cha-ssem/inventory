import { describe, it, expect } from 'vitest'
import { filterReports, hasReportFilters, reportSiteNames, EMPTY_REPORT_FILTERS } from '../../src/domain/report/listFilter.js'

// 한국 시간 기준 (updatedAt은 UTC ISO)
const r = (id, over) => ({
  reportId: id, kind: 'INSPECTION', title: `주간 점검 보고서 ${id}`, siteNames: ['선별동'], status: 'DRAFT', version: 1,
  updatedAt: '2026-12-10T01:00:00.000Z', ...over,
})
const reports = [
  r('a', { kind: undefined, status: 'SUBMITTED', siteNames: ['선별동', '건조동'], updatedAt: '2026-12-01T00:30:00.000Z' }), // 예전 보고서(종류 없음) = 점검
  r('b', { kind: 'OPERATION', title: '2026년 11월 누리 SRF 생산시설 위탁운영 보고서', siteNames: ['누리 SRF 생산시설'], status: 'FINALIZED' }),
  r('c', { version: 2, supersedes: 'a', updatedAt: '2026-12-15T16:00:00.000Z' }), // 한국 시간 12-16 01:00
]
const ids = (list) => list.map((x) => x.reportId)
const run = (over) => ids(filterReports(reports, { ...EMPTY_REPORT_FILTERS, ...over }))

describe('filterReports (보고서 목록 필터)', () => {
  it('필터가 비어 있으면 모두 돌려준다 (순서 유지)', () => {
    expect(run({})).toEqual(['a', 'b', 'c'])
    expect(ids(filterReports(reports))).toEqual(['a', 'b', 'c'])
  })

  it('종류: 종류가 없는 예전 보고서는 점검으로 본다', () => {
    expect(run({ kind: 'INSPECTION' })).toEqual(['a', 'c'])
    expect(run({ kind: 'OPERATION' })).toEqual(['b'])
  })

  it('보고서 제목: 앞뒤 공백을 빼고 대소문자 구별 없이 포함 여부로 찾는다', () => {
    expect(run({ title: '  srf ' })).toEqual(['b'])
    expect(run({ title: '주간' })).toEqual(['a', 'c'])
  })

  it('현장·시설: 그 현장이 든 보고서', () => {
    expect(run({ site: '건조동' })).toEqual(['a'])
    expect(run({ site: '선별동' })).toEqual(['a', 'c'])
  })

  it('상태', () => {
    expect(run({ status: 'FINALIZED' })).toEqual(['b'])
    expect(run({ status: 'SUBMITTED' })).toEqual(['a'])
  })

  it('버전: 최신 판만 고르면 수정본이 나온 예전 판은 뺀다', () => {
    expect(run({ version: 'latest' })).toEqual(['b', 'c'])
  })

  it('고친 일시: 한국 날짜로 시작일~끝일 (양 끝 포함, 한쪽만 있어도 됨)', () => {
    expect(run({ from: '2026-12-01', to: '2026-12-01' })).toEqual(['a'])
    expect(run({ from: '2026-12-16' })).toEqual(['c'])
    expect(run({ to: '2026-12-10' })).toEqual(['a', 'b'])
  })

  it('여러 필터는 모두 맞아야 한다', () => {
    expect(run({ kind: 'INSPECTION', status: 'DRAFT', site: '선별동' })).toEqual(['c'])
  })

  it('알 수 없는 값은 무시하지 않고 아무것도 고르지 않는다 (종류·상태)', () => {
    expect(run({ kind: 'X' })).toEqual([])
    expect(run({ status: 'X' })).toEqual([])
  })
})

describe('reportSiteNames', () => {
  it('보고서에 나온 현장 이름을 한 번씩, 가나다순으로', () => {
    expect(reportSiteNames(reports)).toEqual(['건조동', '누리 SRF 생산시설', '선별동'])
  })
})

describe('hasReportFilters', () => {
  it('하나라도 고른 필터가 있으면 true', () => {
    expect(hasReportFilters(EMPTY_REPORT_FILTERS)).toBe(false)
    expect(hasReportFilters({ ...EMPTY_REPORT_FILTERS, version: 'latest' })).toBe(true)
  })
})
