import { formatDateTime, toDateKey } from '../../domain/dates.js'
import { formatTons } from '../../domain/ledger/entries.js'
import { summarize } from '../../domain/ledger/summary.js'
import { formatRate } from '../components/ledgerPanels.js'
import { FACILITY_LEVELS, buildFacilityOverview, unplacedMachines } from '../../domain/inspection/facilityOverview.js'
import { MACHINE_MODELS, SECTORS } from '../../domain/inspection/constants.js'
import { formatNumber, html, qs, setHtml } from '../dom.js'
import { option, resultBadge, sectionBanner } from '../inspectionFormat.js'

// 시설(현장)별 통합 현황: 시설 하나를 카드 한 장으로, 문제가 있는 시설이 위로 온다
const MACHINE_STATE = {
  ALERT: { label: '이상 감지', cls: 'is-alert' },
  OPEN: { label: '점검 요청 있음', cls: 'is-open' },
  OK: { label: '정상', cls: 'is-ok' },
}

const NO_DATA = html`<section class="panel"><div class="empty">
  등록된 현장이 없습니다. <a href="#/settings">설정 → 폐기물 처리 설비 현장점검 샘플</a>에서 샘플을 불러오세요.
</div></section>`

const machineRow = (m) => {
  const st = MACHINE_STATE[m.state]
  const detail = m.alerts.length > 0 ? m.alerts.join(', ') : st.label
  return html`<li class="fac-machine ${st.cls}" data-machine-id="${m.machineId}">
    <span class="fac-machine-name">${m.name} <span class="muted">${MACHINE_MODELS[m.model] ?? m.model}</span></span>
    <span class="fac-machine-state">${m.state === 'ALERT' ? '이상: ' : ''}${detail}</span>
  </li>`
}

const machinesBlock = (machines) =>
  machines.length === 0
    ? html`<p class="muted fac-none">배치된 설비 없음</p>`
    : html`<ul class="fac-machines">${machines.map(machineRow)}</ul>`

const openLine = (c) =>
  html`<span data-testid="fac-open">열린 요청 <strong>${formatNumber(c.open)}</strong></span>${c.high > 0 ? html` <span class="badge badge-pr-HIGH">긴급 ${formatNumber(c.high)}</span>` : ''}${
    c.inProgress > 0 ? html` <span class="muted">· 점검 중 ${formatNumber(c.inProgress)}</span>` : ''
  }`

const lastLine = (last) =>
  last
    ? html`<a href="#/inspection?id=${encodeURIComponent(last.requestId)}">${last.title}</a> <span class="muted nowrap">${formatDateTime(last.completedAt)}</span> ${last.result ? resultBadge(last.result) : ''}`
    : html`<span class="muted">완료한 점검 없음</span>`

const partLine = ({ kinds, needsCheck }) => {
  if (kinds === 0) return html`<span class="muted">부품 출고 요청 없음</span>`
  return html`부품 출고 요청 ${formatNumber(kinds)}종${needsCheck > 0 ? html` <span class="badge badge-low">재고 확인 ${formatNumber(needsCheck)}종</span>` : ''}`
}

// 반입·출하 장부의 이번 달 물량 (장부가 없으면 줄을 감춘다)
const ledgerLine = (month) =>
  month
    ? html`<div><dt>물량</dt><dd data-testid="fac-ledger">${month.count === 0 ? html`<span class="muted">이번 달 반입·출하 기록 없음</span>` : html`이번 달 반입 ${formatTons(month.inKg)}톤 · 출하 ${formatTons(month.outKg)}톤 · 회수율 ${formatRate(month.recoveryRate)}`}</dd></div>`
    : ''

const card = (c, focusId, ledgerMonth) => html`<article class="fac-card level-${c.level}${c.siteId === focusId ? ' is-focus' : ''}" data-site-id="${c.siteId}" ${c.siteId === focusId ? html`tabindex="-1"` : ''}>
  <header class="fac-card-head">
    <div>
      <h2>${c.name}</h2>
      <p class="muted">${SECTORS[c.sector] ?? c.sector}${c.region ? html` · ${c.region}` : ''}</p>
    </div>
    <span class="fac-level">${FACILITY_LEVELS[c.level]}</span>
  </header>
  ${machinesBlock(c.machines)}
  <dl class="fac-lines">
    <div><dt>점검</dt><dd>${openLine(c)}</dd></div>
    <div><dt>최근 완료</dt><dd>${lastLine(c.lastCompleted)}</dd></div>
    <div><dt>부품</dt><dd>${partLine(c.partRequest)}</dd></div>
    ${ledgerLine(ledgerMonth(c.siteId))}
    <div><dt>이번 달</dt><dd>점검 완료 ${formatNumber(c.month.completed)}건 · 사용 부품 ${formatNumber(c.month.partKinds)}종</dd></div>
  </dl>
  <footer class="fac-actions">
    <a class="btn btn-sm" href="#/inspections?site=${encodeURIComponent(c.siteId)}" aria-label="${c.name} 점검 목록">점검 목록</a>
    <a class="btn btn-sm" href="#/monitor?site=${encodeURIComponent(c.siteId)}" aria-label="${c.name} 모니터링">모니터링</a>
  </footer>
</article>`

const summary = (cards) => {
  const count = (level) => cards.filter((c) => c.level === level).length
  return html`<p class="muted" data-testid="fac-summary">시설 ${formatNumber(cards.length)}곳 · 긴급 요청 있음 ${formatNumber(count('DANGER'))}곳 · 열린 요청 있음 ${formatNumber(count('WARN'))}곳 · 정상 ${formatNumber(count('OK'))}곳</p>`
}

// 카드에 나오지 않는 설비 (본사 정비 중이거나, 사용 중지·삭제된 현장에 있는 설비)
const unassigned = (machines, sites) => {
  const idle = unplacedMachines(machines, sites)
  if (idle.length === 0) return ''
  return html`<p class="muted fac-unassigned" data-testid="fac-unassigned">현장 카드에 없는 설비 ${formatNumber(idle.length)}대 (본사 정비 중 또는 사용 중지 현장): ${idle.map((m) => m.name).join(', ')}</p>`
}

const NO_ACTIVE = html`<section class="panel"><div class="empty">사용 중인 현장이 없습니다. 현장을 다시 사용하도록 바꾸거나 샘플을 불러오세요.</div></section>`

const overviewOf = (inspection, store) => {
  const state = inspection.getState()
  const cards = buildFacilityOverview({
    sites: state.sites,
    machines: state.machines,
    requests: inspection.listRequests(),
    parts: store.getState().parts,
    stockMap: store.getStockMap(),
    now: new Date().toISOString(),
  })
  return { state, cards }
}

export const renderFacilities = (container, { inspection, store, ledger, query }) => {
  // 모니터링의 현장 이름에서 넘어오면 그 시설 카드를 강조하고 보이게 한다 (처음 한 번만 스크롤)
  const focusId = query?.get('site') ?? ''
  let scrolled = false
  setHtml(
    container,
    html`${sectionBanner()}<div class="page-head"><h1>시설 현황</h1></div>
      <form class="filters fac-filters" onsubmit="return false">
        <div class="field">
          <label for="fac-sector">분야</label>
          <select id="fac-sector" class="input" name="sector">
            ${option('', '전체 분야', '')}${Object.entries(SECTORS).map(([k, v]) => option(k, v, ''))}
          </select>
        </div>
      </form>
      <div class="fac-body"></div>`,
  )
  const form = qs(container, '.fac-filters')
  const body = qs(container, '.fac-body')

  const draw = () => {
    const { state, cards } = overviewOf(inspection, store)
    form.hidden = cards.length === 0
    if (cards.length === 0) return setHtml(body, state.sites.length === 0 ? NO_DATA : NO_ACTIVE)
    const today = toDateKey(new Date())
    const ledgerEntries = ledger?.entries() ?? []
    const ledgerMonth = (siteId) => (ledgerEntries.length === 0 ? null : summarize(ledgerEntries, { from: `${today.slice(0, 8)}01`, to: today, siteId }))
    const sector = form.elements.sector.value
    const shown = sector ? cards.filter((c) => c.sector === sector) : cards
    setHtml(
      body,
      html`${summary(cards)}
        ${shown.length === 0 ? html`<section class="panel"><div class="empty">이 분야의 시설이 없습니다.</div></section>` : html`<div class="fac-grid">${shown.map((c) => card(c, focusId, ledgerMonth))}</div>`}
        ${unassigned(state.machines, state.sites)}`,
    )
    const focused = focusId && !scrolled ? qs(body, '.fac-card.is-focus') : null
    if (focused) {
      scrolled = true
      // 라우터가 화면을 그린 직후 맨 위로 스크롤하므로, 그다음 프레임에 옮기고 키보드·스크린리더 초점도 준다
      requestAnimationFrame(() => {
        if (!focused.isConnected) return
        focused.scrollIntoView({ block: 'center' })
        focused.focus({ preventScroll: true })
      })
    }
  }

  form.addEventListener('input', draw)
  draw()
  const offInspection = inspection.subscribe(draw)
  const offStore = store.subscribe(draw)
  const offLedger = ledger ? ledger.subscribe(draw) : () => {}
  return () => {
    offInspection()
    offStore()
    offLedger()
  }
}
