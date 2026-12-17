import { collectReport } from '../domain/report/collect.js'
import { collectOperation } from '../domain/report/operation.js'

export const DEFAULT_HOURS_PER_DAY = 8

// 보고서에 넣을 스냅숏을 모은다. 위탁운영 보고서는 점검 기록에 장부 물량·설비 가동을 더한다.
// target: { kind, from, to, siteIds }, hoursPerDay: 위탁운영 보고서의 하루 가동 시간
export const buildReportSnapshot = ({ inspection, ledger, target, hoursPerDay = DEFAULT_HOURS_PER_DAY, now = new Date().toISOString() }) => {
  const requests = inspection.listRequests()
  const masters = inspection.getState()
  const base = collectReport(requests, masters, target)
  if (target.kind !== 'OPERATION') return base
  const operation = collectOperation({
    entries: ledger?.entries() ?? [],
    requests,
    masters,
    siteId: target.siteIds[0],
    from: target.from,
    to: target.to,
    hoursPerDay,
    now,
  })
  return { ...base, operation }
}
