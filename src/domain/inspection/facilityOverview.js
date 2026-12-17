import { isSameLocalMonth } from '../dates.js'
import { isOpenStatus } from './flow.js'
import { partRequestRows, safeRequestedParts } from './partRequest.js'

// 시설(현장)별 통합 현황: 설비 상태, 열린 점검, 부품 출고 요청, 이번 달 실적을 한 장에 모은다.
// 모니터링 센서 값은 화면이 열린 동안만 흐르는 가상 데이터라, 설비 상태는 "감지돼 아직 처리되지 않은 이상"(열린 자동 요청)으로 본다.
export const FACILITY_LEVELS = Object.freeze({ DANGER: '긴급 요청 있음', WARN: '열린 요청 있음', OK: '정상' })

const LEVEL_RANK = { DANGER: 0, WARN: 1, OK: 2 }

const levelOf = (open) => {
  if (open.some((r) => r.priority === 'HIGH')) return 'DANGER'
  return open.length > 0 ? 'WARN' : 'OK'
}

// 설비 상태는 요청 당시 현장이 아니라 설비 기준으로 본다 (설비를 다른 현장으로 옮겨도 열린 이상이 따라가게)
const machineStatus = (machine, openByMachine) => {
  const mine = openByMachine.get(machine.machineId) ?? []
  const alerts = mine.filter((r) => r.source !== 'MANUAL').map((r) => r.title)
  const state = alerts.length > 0 ? 'ALERT' : mine.length > 0 ? 'OPEN' : 'OK'
  return { machineId: machine.machineId, name: machine.name, model: machine.model, state, alerts }
}

const lastCompletedOf = (requests) => {
  const done = requests.filter((r) => r.status === 'COMPLETED' && r.completedAt)
  if (done.length === 0) return null
  const latest = done.reduce((a, b) => (b.completedAt > a.completedAt ? b : a))
  return { requestId: latest.requestId, title: latest.title, completedAt: latest.completedAt, result: latest.completion?.result ?? '' }
}

// 열린 요청들의 부품 출고 요청을 품번별로 합쳐, 지금 재고로 감당하지 못하는 종류를 센다
const partRequestOf = (open, parts, stockMap) => {
  const totals = open
    .flatMap((r) => safeRequestedParts(r.requestedParts))
    .reduce((acc, p) => ({ ...acc, [p.partNo]: (acc[p.partNo] ?? 0) + p.qty }), {})
  const rows = partRequestRows(Object.entries(totals).map(([partNo, qty]) => ({ partNo, qty })), parts, stockMap)
  return { kinds: rows.length, needsCheck: rows.filter((r) => r.state !== 'OK').length }
}

// 부품마다 단위(SET·EA·L 등)가 달라 수량은 합치지 않고 종류 수만 센다
const monthOf = (requests, now) => {
  const done = requests.filter((r) => r.status === 'COMPLETED' && isSameLocalMonth(r.completedAt, now))
  const partKinds = new Set(done.flatMap((r) => safeRequestedParts(r.completion?.usedParts)).map((p) => p.partNo)).size
  return { completed: done.length, partKinds }
}

const groupBy = (list, key) =>
  new Map([...new Set(list.map((item) => item[key]))].map((k) => [k, list.filter((item) => item[key] === k)]))

const cardOf = (site, { machines, bySite, openByMachine, parts, stockMap, now }) => {
  const mine = bySite.get(site.siteId) ?? []
  const open = mine.filter((r) => isOpenStatus(r.status))
  return {
    siteId: site.siteId,
    name: site.name,
    sector: site.sector,
    region: site.region ?? '',
    level: levelOf(open),
    machines: machines.filter((m) => m.siteId === site.siteId).map((m) => machineStatus(m, openByMachine)),
    open: open.length,
    high: open.filter((r) => r.priority === 'HIGH').length,
    inProgress: open.filter((r) => r.status === 'IN_PROGRESS').length,
    lastCompleted: lastCompletedOf(mine),
    partRequest: partRequestOf(open, parts, stockMap),
    month: monthOf(mine, now),
  }
}

const byUrgency = (a, b) =>
  LEVEL_RANK[a.level] - LEVEL_RANK[b.level] || b.high - a.high || b.open - a.open || a.siteId.localeCompare(b.siteId)

const visibleSites = (sites) => sites.filter((s) => s.active !== false)

export const buildFacilityOverview = ({ sites, machines, requests, parts, stockMap, now }) => {
  const context = {
    machines,
    bySite: groupBy(requests, 'siteId'),
    openByMachine: groupBy(requests.filter((r) => isOpenStatus(r.status)), 'machineId'),
    parts,
    stockMap,
    now,
  }
  return visibleSites(sites).map((site) => cardOf(site, context)).sort(byUrgency)
}

// 카드에 나오지 않는 설비: 현장에 없거나(본사 정비 중), 사용 중지·삭제된 현장에 있는 설비
export const unplacedMachines = (machines, sites) => {
  const shown = new Set(visibleSites(sites).map((s) => s.siteId))
  return machines.filter((m) => !m.siteId || !shown.has(m.siteId))
}
