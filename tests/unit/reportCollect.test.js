import { describe, it, expect } from 'vitest'
import { collectReport, periodRange } from '../../src/domain/report/collect.js'
import { generateInspectionSample } from '../../src/data/inspectionSample.js'
import { foldRequests } from '../../src/domain/inspection/flow.js'

// 2026-10-19(월) 18:00 KST
const NOW = '2026-10-19T09:00:00.000Z'
const sample = generateInspectionSample({ now: NOW })
const requests = [...foldRequests(sample.events).values()]
const masters = { sites: sample.sites, machines: sample.machines }
const allSites = sample.sites.map((s) => s.siteId)

describe('periodRange', () => {
  it('일간은 그날 하루', () => {
    expect(periodRange('DAILY', '2026-10-15')).toEqual({ from: '2026-10-15', to: '2026-10-15' })
  })

  it('주간은 그날이 들어 있는 월요일~일요일', () => {
    expect(periodRange('WEEKLY', '2026-10-15')).toEqual({ from: '2026-10-12', to: '2026-10-18' })
    expect(periodRange('WEEKLY', '2026-10-19')).toEqual({ from: '2026-10-19', to: '2026-10-25' })
    expect(periodRange('WEEKLY', '2026-10-18')).toEqual({ from: '2026-10-12', to: '2026-10-18' })
  })

  it('월간은 그날이 들어 있는 달의 1일~말일', () => {
    expect(periodRange('MONTHLY', '2026-10-15')).toEqual({ from: '2026-10-01', to: '2026-10-31' })
    expect(periodRange('MONTHLY', '2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })

  it('알 수 없는 기간이나 날짜는 null', () => {
    expect(periodRange('YEARLY', '2026-10-15')).toBe(null)
    expect(periodRange('DAILY', '10/15')).toBe(null)
  })
})

describe('collectReport', () => {
  it('기간 안에 완료한 점검을 결과·내용·사용 부품과 함께 모은다 (현장·설비 이름 포함)', () => {
    const report = collectReport(requests, masters, { from: '2026-10-12', to: '2026-10-18', siteIds: allSites })
    const titles = report.completed.map((c) => c.title)
    expect(titles).toEqual(['건조기 히터·덕트 점검', '자력 선별기 벨트 상태 기록', '로그 분석: 베어링 온도 상승 추세'])
    const bearing = report.completed.find((c) => c.requestId === 'RC-R-006')
    expect(bearing).toMatchObject({ siteName: '한빛군 자원순환센터 선별동', machineName: '선별기 1호기', result: 'ISSUE', usedParts: [{ partNo: 'RC-EQ-003', qty: 1 }] })
  })

  it('완료 순서는 완료 시각 순서다', () => {
    const report = collectReport(requests, masters, { from: '2026-10-01', to: '2026-10-19', siteIds: allSites })
    const times = report.completed.map((c) => c.completedAt)
    expect([...times].sort()).toEqual(times)
  })

  it('고른 현장만 담는다', () => {
    const report = collectReport(requests, masters, { from: '2026-10-01', to: '2026-10-19', siteIds: ['ST-01'] })
    expect(report.completed.every((c) => c.siteId === 'ST-01')).toBe(true)
    // 정기 점검·모터 과전류·로그 베어링 + 10-03 송풍 풍량 저하(센서)
    expect(report.completed).toHaveLength(4)
  })

  it('기간 안에 들어온 새 요청과, 기간 끝에 아직 열려 있던 요청을 따로 모은다', () => {
    const report = collectReport(requests, masters, { from: '2026-10-19', to: '2026-10-19', siteIds: allSites })
    expect(report.newRequests.map((r) => r.requestId)).toEqual(expect.arrayContaining(['RC-R-009']))
    expect(report.open.map((r) => r.requestId).sort()).toEqual(['RC-R-008', 'RC-R-009', 'RC-R-010'])
    expect(report.open.find((r) => r.requestId === 'RC-R-010')).toMatchObject({ status: 'IN_PROGRESS', assignee: '최현장' })
  })

  it('지난 기간의 보고서에는 그 뒤에 완료된 요청도 "그때는 열려 있던" 것으로 넣는다', () => {
    const report = collectReport(requests, masters, { from: '2026-10-07', to: '2026-10-07', siteIds: allSites })
    // RC-R-001은 10-07에 요청·배정되고 10-08에 완료됐다 → 10-07 보고서에서는 "배정" 상태의 열린 요청
    expect(report.open).toHaveLength(1)
    expect(report.open[0]).toMatchObject({ requestId: 'RC-R-001', status: 'ASSIGNED', assignee: '김설비' })
    expect(report.completed).toEqual([])
  })

  it('요약 숫자: 완료(결과별)·새 요청·열린 요청·긴급 열린 요청·사용 부품 수량', () => {
    const report = collectReport(requests, masters, { from: '2026-10-01', to: '2026-10-19', siteIds: allSites })
    expect(report.stats).toEqual({
      completed: 10, ok: 3, issue: 7, fail: 0, newRequests: 14, open: 3, urgentOpen: 1, partsUsed: 7,
    })
  })

  it('취소된 요청은 완료·열린 요청 어디에도 넣지 않는다', () => {
    const report = collectReport(requests, masters, { from: '2026-10-01', to: '2026-10-19', siteIds: allSites })
    const ids = [...report.completed, ...report.open].map((r) => r.requestId)
    expect(ids).not.toContain('RC-R-011')
  })
})

describe('날짜 경계 (한국 시간 기준)', () => {
  const masters2 = { sites: [{ siteId: 'ST-01', name: 'A' }], machines: [{ machineId: 'EQ-01', name: 'R' }] }
  const done = (id, completedAt) => ({
    requestId: id, siteId: 'ST-01', machineId: 'EQ-01', title: id, priority: 'MID', source: 'MANUAL', status: 'COMPLETED',
    requestedAt: '2026-10-12T00:00:00.000Z', completedAt, completion: { result: 'OK', findings: '', actions: '', usedParts: [] },
    history: [{ type: 'REQUEST', at: '2026-10-12T00:00:00.000Z', payload: {} }, { type: 'COMPLETE', at: completedAt, actor: '', payload: {} }],
  })

  it('일요일 23:59(KST)에 끝난 점검은 그 주에, 월요일 00:00(KST)에 끝난 점검은 다음 주에 들어간다', () => {
    const list = [done('sun-2359', '2026-10-18T14:59:00.000Z'), done('mon-0000', '2026-10-18T15:00:00.000Z')]
    const thisWeek = collectReport(list, masters2, { ...periodRange('WEEKLY', '2026-10-15'), siteIds: ['ST-01'] })
    const nextWeek = collectReport(list, masters2, { ...periodRange('WEEKLY', '2026-10-19'), siteIds: ['ST-01'] })
    expect(thisWeek.completed.map((c) => c.requestId)).toEqual(['sun-2359'])
    expect(nextWeek.completed.map((c) => c.requestId)).toEqual(['mon-0000'])
  })
})
