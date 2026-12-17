import { describe, it, expect } from 'vitest'
import { buildReportSnapshot } from '../../src/data/reportSnapshot.js'

const masters = { sites: [{ siteId: 'ST-01', name: '선별동' }], machines: [] }
const inspection = { listRequests: () => [], getState: () => masters }
const ledger = { entries: () => [{ id: 'i1', kind: 'IN', at: '2026-12-10T01:00:00.000Z', siteId: 'ST-01', kg: 5_000, partner: '군청', wasteType: '폐비닐' }] }
const target = { from: '2026-12-01', to: '2026-12-31', siteIds: ['ST-01'] }

describe('buildReportSnapshot', () => {
  it('점검 보고서는 점검 기록만 모은다', () => {
    const snapshot = buildReportSnapshot({ inspection, ledger, target: { ...target, kind: 'INSPECTION' } })
    expect(snapshot.operation).toBeUndefined()
    expect(snapshot.stats.completed).toBe(0)
  })

  it('위탁운영 보고서는 장부 물량과 가동을 더한다 (하루 가동 시간 기본 8시간)', () => {
    const snapshot = buildReportSnapshot({ inspection, ledger, target: { ...target, kind: 'OPERATION' } })
    expect(snapshot.operation.volumes.inKg).toBe(5_000)
    expect(snapshot.operation.uptime).toMatchObject({ operatingDays: 1, hoursPerDay: 8 })
    expect(buildReportSnapshot({ inspection, ledger, target: { ...target, kind: 'OPERATION' }, hoursPerDay: 16 }).operation.uptime.hoursPerDay).toBe(16)
  })

  it('장부가 없어도 만든다 (물량 0)', () => {
    expect(buildReportSnapshot({ inspection, ledger: null, target: { ...target, kind: 'OPERATION' } }).operation.volumes.inKg).toBe(0)
  })
})
