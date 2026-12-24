import { toDateKey } from '../dates.js'
import { isOpenStatus } from '../inspection/flow.js'
import { stockpiles, summarize } from '../ledger/summary.js'
import { MACHINE_RUN_STATES, PROCESS_STAGES } from './constants.js'

// 공정 흐름 상태판: 공정마다 설비 상태를 모아 어디가 막혔는지 보여 준다.
// 설비 상태는 열린 점검 요청으로 본다 (센서 값은 모니터링 화면을 연 동안만 흐르는 가상 데이터라서).

const activeSiteIds = (sites, siteId) =>
  new Set(sites.filter((s) => s.active !== false && (!siteId || s.siteId === siteId)).map((s) => s.siteId))

const runStateOf = (open) => {
  if (open.some((r) => r.status === 'IN_PROGRESS')) return 'STOPPED'
  if (open.some((r) => r.source !== 'MANUAL')) return 'ALERT'
  return open.length > 0 ? 'REQUESTED' : 'RUNNING'
}

// 가장 급한 요청 하나 (긴급 → 점검 중 → 오래된 순)를 설비 줄에 걸어 둔다
const PRIORITY_RANK = { HIGH: 0, MID: 1, LOW: 2 }
const topRequest = (open) =>
  [...open].sort(
    (a, b) =>
      (PRIORITY_RANK[a.priority] ?? 3) - (PRIORITY_RANK[b.priority] ?? 3) ||
      Number(b.status === 'IN_PROGRESS') - Number(a.status === 'IN_PROGRESS') ||
      String(a.requestedAt).localeCompare(String(b.requestedAt)),
  )[0] ?? null

const machineOf = (machine, openRequests) => {
  const open = openRequests.filter((r) => r.machineId === machine.machineId)
  const top = topRequest(open)
  return {
    machineId: machine.machineId,
    name: machine.name,
    siteId: machine.siteId,
    state: runStateOf(open),
    open: open.length,
    request: top ? { requestId: top.requestId, title: top.title, priority: top.priority } : null,
  }
}

const worstState = (machines) =>
  machines.reduce((worst, m) => (MACHINE_RUN_STATES[m.state].rank > MACHINE_RUN_STATES[worst].rank ? m.state : worst), 'RUNNING')

const levelOf = (machines) => {
  if (machines.length === 0) return 'NONE'
  if (machines.every((m) => m.state === 'STOPPED')) return 'BLOCKED'
  return machines.some((m) => m.state !== 'RUNNING') ? 'WARN' : 'OK'
}

const machineStage = (stage, machines) => ({
  key: stage.key,
  label: stage.label,
  kind: 'machine',
  level: levelOf(machines),
  state: machines.length === 0 ? null : worstState(machines),
  running: machines.filter((m) => m.state !== 'STOPPED').length,
  machines,
})

const ledgerStage = (stage, { today, month, stockKg }) => ({
  key: stage.key,
  label: stage.label,
  kind: 'ledger',
  level: 'OK',
  todayKg: stage.ledger === 'IN' ? today.inKg : today.outKg,
  monthKg: stage.ledger === 'IN' ? month.inKg : month.outKg,
  ...(stage.ledger === 'OUT' ? { recoveryRate: month.recoveryRate, stockKg } : {}),
})

const ledgerFigures = (entries, siteIds, now) => {
  const mine = entries.filter((e) => siteIds.has(e.siteId))
  const day = toDateKey(now)
  return {
    today: summarize(mine, { from: day, to: day }),
    month: summarize(mine, { from: `${day.slice(0, 8)}01`, to: day }),
    stockKg: stockpiles(mine).reduce((total, p) => total + p.kg, 0),
  }
}

// 앞 공정부터 보아 처음 막힌 곳, 없으면 처음 주의인 곳을 알린다
const headlineOf = (stages) => {
  const machineStages = stages.filter((s) => s.kind === 'machine')
  if (machineStages.every((s) => s.level === 'NONE')) return { level: 'NONE', stageKey: null, after: [] }
  const blocked = machineStages.find((s) => s.level === 'BLOCKED')
  const warn = machineStages.find((s) => s.level === 'WARN')
  const target = blocked ?? warn
  if (!target) return { level: 'OK', stageKey: null, after: [] }
  const index = stages.findIndex((s) => s.key === target.key)
  return { level: target.level, stageKey: target.key, after: stages.slice(index + 1).map((s) => s.label) }
}

// siteId: 비우면 사용 중인 전체 시설. 본사 정비 중(현장 없음)인 설비는 공정에 넣지 않는다.
export const buildProcessFlow = ({ sites, machines, requests, entries = [], siteId = '', now }) => {
  const siteIds = activeSiteIds(sites, siteId)
  const placed = machines.filter((m) => m.siteId && siteIds.has(m.siteId))
  const openRequests = requests.filter((r) => isOpenStatus(r.status))
  const figures = ledgerFigures(entries, siteIds, now)
  const stages = PROCESS_STAGES.map((stage) =>
    stage.model
      ? machineStage(stage, placed.filter((m) => m.model === stage.model).map((m) => machineOf(m, openRequests)))
      : ledgerStage(stage, figures),
  )
  return { stages, headline: headlineOf(stages), siteCount: siteIds.size, machineCount: placed.length }
}
