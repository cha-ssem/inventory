import { raiseAlerts } from '../../data/inspectionActions.js'
import { formatDateTime } from '../../domain/dates.js'
import { advance, clearAnomaly, createSimulation, injectAnomaly } from '../../domain/monitor/generator.js'
import { deployedMachines } from '../../domain/monitor/deployment.js'
import { findViolations } from '../../domain/monitor/rules.js'
import { html, qs, setHtml } from '../dom.js'
import { toast } from '../feedback.js'
import { machineCard, updateMachineCard } from '../components/monitorCards.js'
import { mountLogUpload } from '../components/logUpload.js'
import { priorityBadge, sectionBanner } from '../inspectionFormat.js'
import { facilityTabs } from '../components/facilityTabs.js'

const TICK_MS = 1000
const FEED_LIMIT = 8
const RETRY_AFTER_MS = 10 * 60_000 // 만들지 못한 자동 요청은 이 시간 동안 다시 시도하지 않는다

const feedItem = (f) => html`<li>
  <span class="when">${formatDateTime(f.at)}</span> ${priorityBadge(f.priority)}
  ${f.requestId ? html`<a href="#/inspection?id=${encodeURIComponent(f.requestId)}">${f.title}</a>` : f.title}
  <span class="muted">· ${f.kind === 'RECUR' ? '재발생' : '점검 요청 생성'}${f.partCount > 0 ? ` · 부품 출고 요청 ${f.partCount}종` : ''}</span>
</li>`

const feedView = (feed) =>
  feed.length === 0
    ? html`<p class="muted">아직 감지된 이상이 없습니다. 설비 카드에서 [이상 넣기]를 눌러 보세요.</p>`
    : html`<ul class="alert-feed">${feed.map(feedItem)}</ul>`

const noMachinesView = html`<div class="empty">
  현장에서 가동 중인 설비가 없습니다. <a href="#/settings">설정 → 폐기물 처리 설비 현장점검 샘플</a>에서 샘플을 불러오세요.
</div>`

// 시설 현황 카드에서 넘어오면(?site=) 그 시설의 설비만 본다. 가상 센서도 보이는 설비만 돌린다.
// requested: URL에 현장이 있었는지, site: 그중 사용 중인 현장 (없거나 사용 중지면 null → 전체 표시)
const siteFilterNote = (requested, site) => {
  if (site) return html`<p class="filter-note" data-testid="monitor-site-filter"><strong>${site.name}</strong> 설비만 보고 있습니다. <a href="#/monitor">전체 설비 보기</a></p>`
  if (requested) return html`<p class="filter-note" data-testid="monitor-site-filter">알 수 없거나 사용 중지된 현장입니다. 전체 설비를 표시합니다.</p>`
  return ''
}

const emptyView = (filterSite) =>
  filterSite ? html`<div class="empty">${filterSite.name}에 가동 중인 설비가 없습니다. <a href="#/monitor">전체 설비 보기</a></div>` : noMachinesView

// 로그 파일은 여러 현장의 설비가 섞여 있을 수 있어, 걸러 보는 중에도 파일의 모든 설비에 적용한다
const logScopeNote = (filterSite) =>
  filterSite ? html`<p class="muted" data-testid="log-scope-note">아래 로그 파일 분석은 걸러 보기와 상관없이 파일에 있는 모든 현장 설비에 적용됩니다.</p>` : ''

const layout = (deployed, siteOf, autoRequest, { requested, filterSite }) => html`${sectionBanner()}${facilityTabs('/monitor')}<div class="page-head">
    <h1>센서 모니터링</h1>
    <div class="actions">
      <label class="check"><input type="checkbox" data-auto ${autoRequest ? 'checked' : ''} /> 기준을 넘으면 점검 요청 자동 생성</label>
      <button type="button" class="btn" data-toggle>일시정지</button>
    </div>
  </div>
  ${siteFilterNote(requested, filterSite)}
  <p class="muted">시연용 가상 센서입니다. 이 화면을 보고 있는 동안 1초마다 새 값이 들어오고, 기준을 연속으로 넘으면 현장점검 대시보드에 점검 요청이 생깁니다. (브라우저에서 다른 탭이나 창을 보면 멈춥니다)</p>
  <section class="panel">
    <div class="panel-head"><h2>최근 감지</h2></div>
    <div class="feed-slot" data-testid="alert-feed"></div>
  </section>
  <div class="machine-grid">${deployed.length === 0 ? emptyView(filterSite) : deployed.map((r) => machineCard(r, siteOf(r.siteId)))}</div>
  ${logScopeNote(filterSite)}
  <section class="panel log-slot"></section>`

// 위반을 점검 요청으로 기록하고 결과를 "최근 감지"에 보여 준다.
// 저장 경고가 나면 자동 생성을 끄고, 만들지 못한 것은 한 번만 알리고 한동안 다시 시도하지 않는다.
// suppressed는 화면을 다시 그려도 이어지도록 renderMonitor가 넘겨준다.
const createAlertRecorder = ({ inspection, suppressed, onFeed, onStorageWarning }) => {
  const isSuppressed = (v) => (suppressed.get(`${v.machine.machineId}|${v.rule.id}`) ?? 0) > Date.now()

  return (violations, source) => {
    const allowed = violations.filter((v) => !isSuppressed(v))
    const result = { ...raiseAlerts(inspection, allowed, { source }), suppressed: violations.length - allowed.length }
    result.failed.forEach(({ key, error }) => {
      suppressed.set(key, Date.now() + RETRY_AFTER_MS)
      toast(`점검 요청을 만들지 못했습니다 (${key.split('|')[0]}): ${error}`, 'error')
    })
    if (result.warnings.length > 0) onStorageWarning(result.warnings[0])
    const items = result.created.map((e) => ({ kind: 'REQUEST', at: e.at, requestId: e.requestId, title: e.payload.title, priority: e.payload.priority, partCount: e.payload.requestedParts?.length ?? 0 }))
    if (result.created.length > 0) toast(`점검 요청 ${result.created.length}건을 만들었습니다: ${result.created.map((e) => e.payload.title).join(', ')}`, 'warning')
    if (result.recurred > 0) items.push({ kind: 'RECUR', at: new Date().toISOString(), requestId: '', title: `열린 요청 ${result.recurred}건에 재발생 기록`, priority: 'MID' })
    if (items.length > 0) onFeed(items)
    return result
  }
}

// 화면 한 벌을 새 요소(view)에 그린다. 다시 그릴 때는 새 요소를 써서 이전 이벤트가 남지 않게 한다.
// session: 다시 그려도 이어지는 값 { autoRequest, feed, suppressed }와 지금 화면의 피드를 그리는 drawFeed
const mountMonitor = (view, { inspection, query }, session) => {
  const state = inspection.getState()
  const siteOf = (siteId) => state.sites.find((s) => s.siteId === siteId) ?? null
  const requested = query?.get('site') ?? ''
  const found = siteOf(requested)
  const filterSite = found && found.active !== false ? found : null
  const deployed = deployedMachines(state).filter((m) => !filterSite || m.siteId === filterSite.siteId)
  let sim = createSimulation(deployed)
  let running = true

  setHtml(view, layout(deployed, siteOf, session.autoRequest, { requested, filterSite }))
  const autoBox = qs(view, '[data-auto]')
  session.drawFeed = () => setHtml(qs(view, '.feed-slot'), feedView(session.feed))
  const record = createAlertRecorder({
    inspection,
    suppressed: session.suppressed,
    // 기록하는 도중 화면이 다시 그려질 수 있으니, 그 시점의 화면(session.drawFeed)에 그린다
    onFeed: (items) => {
      session.feed = [...items, ...session.feed].slice(0, FEED_LIMIT)
      session.drawFeed()
    },
    onStorageWarning: (warning) => {
      session.autoRequest = false
      session.syncAutoBox()
      toast(`${warning} 자동 생성을 껐습니다.`, 'error')
    },
  })
  session.syncAutoBox = () => {
    autoBox.checked = session.autoRequest
  }

  const tick = () => {
    if (!running || document.hidden) return
    sim = advance(sim)
    const violations = deployed.flatMap((machine) => {
      const found = findViolations(machine.model, sim.history[machine.machineId])
      const card = qs(view, `[data-machine-id="${machine.machineId}"]`)
      if (card) updateMachineCard(card, { history: sim.history[machine.machineId], violations: found, anomaly: sim.anomalies[machine.machineId] })
      return found.map((v) => ({ ...v, machine }))
    })
    if (session.autoRequest) record(violations, 'SENSOR')
  }

  view.addEventListener('click', (event) => {
    const inject = event.target.closest('[data-inject]')?.dataset.inject
    const clear = event.target.closest('[data-clear]')?.dataset.clear
    if (inject) sim = injectAnomaly(sim, inject, qs(event.target.closest('.machine-card'), '[data-anomaly-select]').value)
    if (clear) sim = clearAnomaly(sim, clear)
    const toggle = event.target.closest('[data-toggle]')
    if (toggle) {
      running = !running
      toggle.textContent = running ? '일시정지' : '다시 시작'
    }
  })
  autoBox.addEventListener('change', () => (session.autoRequest = autoBox.checked))

  session.drawFeed()
  tick()
  const timer = setInterval(tick, TICK_MS)
  const unmountLog = mountLogUpload(qs(view, '.log-slot'), { inspection, onViolations: (v) => record(v, 'LOG') })
  return () => {
    clearInterval(timer)
    unmountLog()
  }
}

// 설비·현장 목록이 바뀌면(동기화, 다른 탭) 화면을 새로 그린다. 그래야 옮겨진 설비의 예전 현장으로 요청이 생기지 않는다.
// 다른 탭이 저장하면 같은 내용이어도 새 객체로 읽히므로, 감시에 쓰는 값으로 비교한다
const deploymentKey = ({ machines, sites }) =>
  JSON.stringify([machines.map((r) => [r.machineId, r.model, r.siteId, r.active, r.name]), sites.map((s) => [s.siteId, s.active, s.name])])

export const renderMonitor = (container, deps) => {
  const { inspection } = deps
  let shown = deploymentKey(inspection.getState())
  let unmount = () => {}
  // 설비·현장이 바뀌어 다시 그려도 자동 생성 설정·최근 감지·재시도 대기는 이어진다
  const session = { autoRequest: true, feed: [], suppressed: new Map(), drawFeed: () => {}, syncAutoBox: () => {} }
  const mount = () => {
    unmount()
    const view = document.createElement('div')
    container.replaceChildren(view)
    unmount = mountMonitor(view, deps, session)
  }
  mount()
  const unsubscribe = inspection.subscribe((next) => {
    const key = deploymentKey(next)
    if (key === shown) return
    shown = key
    mount()
  })
  return () => {
    unsubscribe()
    unmount()
  }
}
