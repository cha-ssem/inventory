import { toDateKey } from '../../domain/dates.js'
import { buildProcessFlow } from '../../domain/process/flowBoard.js'
import { lastMonthInboundKg, planProgress, suggestTargets } from '../../domain/process/plan.js'
import { formValues, html, qs, setHtml, showFieldErrors } from '../dom.js'
import { confirmDialog, notifyResult, openModal } from '../feedback.js'
import { option, sectionBanner } from '../inspectionFormat.js'
import { flowPanel } from '../components/processFlowPanel.js'
import { planPanel, targetForm } from '../components/processPlanPanel.js'
import { mountDowntimePanel } from '../components/processDowntimePanel.js'
import { downtimeAnalysis } from '../../domain/process/downtime.js'
import { DEFAULT_HOURS_PER_DAY } from '../../data/reportSnapshot.js'

// 공정 현황 (확장 기능): 공정 흐름 상태판 + 계획 대비 실적
const DAY_CHECK_MS = 60_000 // 화면을 켜 둔 채 날짜가 바뀌면 다시 그린다

const NO_DATA = html`<section class="panel"><div class="empty">
  등록된 현장이 없습니다. <a href="#/settings">설정 → 폐기물 처리 설비 현장점검 샘플</a>에서 샘플을 불러오세요.
</div></section>`

const NO_LEDGER = html`<p class="muted proc-ledger-hint" data-testid="proc-no-ledger">반입·출하 장부에 기록이 없어 물량과 실적이 0으로 나옵니다. <a href="#/settings">설정</a>에서 현장점검 샘플(장부 샘플 포함)을 불러오거나 <a href="#/ledger">반입·출하</a>에서 기록하세요.</p>`

const activeSites = (inspection) => inspection.getState().sites.filter((s) => s.active !== false)

// 저장하면 목표 저장소가 알려서 화면이 다시 그려진다
const openTargetForm = ({ targets, rows, entries }) => {
  const now = new Date().toISOString()
  openModal({
    title: '월 처리 목표 정하기',
    wide: true,
    content: targetForm(rows, targets.targets(), (siteId) => lastMonthInboundKg(entries, siteId, now)),
    onMount: (dialog, close) => {
      const form = qs(dialog, 'form')
      qs(form, '[data-dismiss]').addEventListener('click', close)
      form.addEventListener('submit', (event) => {
        event.preventDefault()
        const result = targets.saveTargets(formValues(form), rows.map((r) => r.siteId))
        showFieldErrors(form, result.errors ?? {})
        qs(form, '[data-form-error]').textContent = result.ok ? '' : result.error
        if (!result.ok) return
        notifyResult(result, '목표를 저장했습니다.')
        close()
      })
    },
  })
}

// 지난달 실적 +5%로 목표가 없는 시설만 채운다 (이미 정한 목표는 그대로)
const fillSuggestions = async ({ targets, suggestions }) => {
  const missing = suggestions.filter((s) => !targets.targets()[s.siteId])
  if (missing.length === 0) return
  const ok = await confirmDialog({
    title: '목표 채우기',
    message: `목표가 없는 시설 ${missing.length}곳에 지난달 반입 실적보다 5% 많게(100톤 미만은 1톤, 그 이상은 10톤 단위로 올림) 목표를 넣습니다.`,
    confirmLabel: '채우기',
  })
  if (!ok) return
  const input = Object.fromEntries(missing.map((s) => [s.siteId, String(s.monthlyTons)]))
  notifyResult(targets.saveTargets(input, Object.keys(input)), '목표를 채웠습니다.')
}

const filterForm = (sites, selected) => html`<form class="filters proc-filters" onsubmit="return false">
  <div class="field">
    <label for="proc-site">시설</label>
    <select id="proc-site" class="input" name="site">${option('', '전체 시설', selected)}${sites.map((s) => option(s.siteId, s.name, selected))}</select>
  </div>
</form>`

export const renderProcess = (container, { inspection, ledger, targets, query }) => {
  const initialSite = query?.get('site') ?? ''
  setHtml(container, html`${sectionBanner()}<div class="page-head"><h1>공정 현황</h1></div><div class="proc-filter-host"></div><div class="proc-body"></div><div class="proc-downtime-host"></div>`)
  const filterHost = qs(container, '.proc-filter-host')
  const body = qs(container, '.proc-body')
  const downtimeHost = qs(container, '.proc-downtime-host')
  let updateDowntime = null // 비가동 분석 패널: 처음 그릴 때 한 번 붙인다
  let shownDay = toDateKey(new Date())
  let siteKey = null // 시설 목록이 바뀔 때만 고르기 칸을 다시 그려 초점을 잃지 않게 한다

  const selectedSite = (sites) => {
    const value = filterHost.querySelector('select')?.value ?? initialSite
    return sites.some((s) => s.siteId === value) ? value : ''
  }

  const draw = () => {
    const sites = activeSites(inspection)
    if (sites.length === 0) {
      siteKey = null
      setHtml(filterHost, '')
      downtimeHost.hidden = true
      return setHtml(body, NO_DATA)
    }
    const siteId = selectedSite(sites)
    const key = sites.map((s) => `${s.siteId}:${s.name}`).join('|')
    if (key !== siteKey) {
      siteKey = key
      setHtml(filterHost, filterForm(sites, siteId))
    }
    const state = inspection.getState()
    const entries = ledger?.entries() ?? []
    const now = new Date().toISOString()
    shownDay = toDateKey(now)
    const flow = buildProcessFlow({ sites: state.sites, machines: state.machines, requests: inspection.listRequests(), entries, siteId, now })
    const plan = planProgress({ sites: state.sites, targets: targets.targets(), entries, now })
    const suggestions = suggestTargets({ sites: state.sites, entries, now })
    const hasSuggestions = suggestions.some((s) => !targets.targets()[s.siteId])
    setHtml(
      body,
      html`${entries.length === 0 ? NO_LEDGER : ''}${flowPanel(flow, (id) => state.sites.find((s) => s.siteId === id)?.name ?? id)}${planPanel(plan, siteId, { hasSuggestions })}`,
    )
    downtimeHost.hidden = false
    if (updateDowntime) return updateDowntime()
    updateDowntime = mountDowntimePanel(downtimeHost, { month: shownDay.slice(0, 7), hoursPerDay: DEFAULT_HOURS_PER_DAY, maxHours: 24, analyze: analyzeDowntime })
  }

  // 그릴 때마다 지금 시설 선택·점검 기록으로 계산한다
  const analyzeDowntime = ({ month, hoursPerDay }) => {
    const state = inspection.getState()
    const siteId = selectedSite(activeSites(inspection))
    return downtimeAnalysis({ sites: state.sites, machines: state.machines, requests: inspection.listRequests(), month, siteId, hoursPerDay, now: new Date().toISOString() })
  }

  filterHost.addEventListener('change', draw)
  body.addEventListener('click', (event) => {
    const action = event.target.closest('[data-action]')?.dataset.action
    if (action === 'edit-targets') {
      const rows = activeSites(inspection).map(({ siteId, name }) => ({ siteId, name }))
      openTargetForm({ targets, rows, entries: ledger?.entries() ?? [] })
    }
    if (action === 'suggest') {
      fillSuggestions({ targets, suggestions: suggestTargets({ sites: inspection.getState().sites, entries: ledger?.entries() ?? [], now: new Date().toISOString() }) })
    }
  })

  draw()
  const offs = [inspection.subscribe(draw), targets.subscribe(draw), ledger ? ledger.subscribe(draw) : () => {}]
  const timer = setInterval(() => {
    if (toDateKey(new Date()) !== shownDay) draw()
  }, DAY_CHECK_MS)
  return () => {
    offs.forEach((off) => off())
    clearInterval(timer)
  }
}
