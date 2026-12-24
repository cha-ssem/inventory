import { formatDateTime, toDateKey } from '../../domain/dates.js'
import { REPORT_KINDS, REPORT_PERIODS, reportKindOf } from '../../domain/report/report.js'
import { periodRange } from '../../domain/report/collect.js'
import { monthRange } from '../../domain/report/operation.js'
import { buildReportSnapshot, DEFAULT_HOURS_PER_DAY } from '../../data/reportSnapshot.js'
import { html, qs, qsa, setHtml } from '../dom.js'
import { actorField, formButtons, openFormModal } from '../components/inspectionForms.js'
import { reportStatusBadge } from '../components/reportSheet.js'
import { fillSiteOptions, readReportFilters, reportFiltersForm } from '../components/reportFilters.js'
import { filterReports, hasReportFilters } from '../../domain/report/listFilter.js'
import { option, sectionBanner } from '../inspectionFormat.js'

const KIND_SHORT = Object.freeze({ INSPECTION: '점검', OPERATION: '위탁운영' })
const kindBadge = (report) => {
  const kind = reportKindOf(report)
  return html`<span class="badge badge-kind-${kind}">${KIND_SHORT[kind]}</span>`
}

const NO_REPORTS = html`<div class="empty">아직 만든 보고서가 없습니다. [새 보고서]를 눌러 보세요.</div>`
const NO_MATCH = html`<div class="empty">조건에 맞는 보고서가 없습니다. [필터 지우기]를 눌러 보세요.</div>`

const reportTable = (reports) =>
  reports.length === 0
    ? NO_MATCH
    : html`<div class="table-wrap">
        <table class="report-list-table">
          <thead><tr><th>종류</th><th>보고서</th><th>현장·시설</th><th>상태</th><th class="num">버전</th><th>고친 일시</th></tr></thead>
          <tbody>
            ${reports.map(
              (r) => html`<tr data-report-id="${r.reportId}">
                <td class="nowrap">${kindBadge(r)}</td>
                <td class="wrap"><a href="#/report?id=${encodeURIComponent(r.reportId)}">${r.title}</a></td>
                <td class="wrap">${r.siteNames.length > 2 ? `${r.siteNames.slice(0, 2).join(', ')} 외 ${r.siteNames.length - 2}곳` : r.siteNames.join(', ')}</td>
                <td>${reportStatusBadge(r.status)}</td>
                <td class="num">${r.version}</td>
                <td class="nowrap">${formatDateTime(r.updatedAt)}</td>
              </tr>`,
            )}
          </tbody>
        </table>
      </div>`

const siteChecks = (sites) => html`<fieldset class="site-checks">
  <legend>현장 * <button type="button" class="btn btn-sm" data-check-all>모두 고르기</button></legend>
  ${sites.map((s) => html`<label class="check"><input type="checkbox" name="siteId" value="${s.siteId}" checked /> ${s.name}</label>`)}
</fieldset>`

// 지난달 'YYYY-MM' (월간 위탁운영 보고서는 보통 달이 끝난 뒤 쓴다)
const lastMonth = () => {
  const now = new Date()
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  return toDateKey(prev).slice(0, 7)
}

const inspectionFields = (sites) => html`<div data-kind-fields="INSPECTION">
  <div class="field">
    <label for="nr-period">기간 *</label>
    <select class="input" id="nr-period" name="period">${Object.entries(REPORT_PERIODS).map(([k, v]) => option(k, v, 'DAILY'))}</select>
  </div>
  <div class="field">
    <label for="nr-date">날짜 * <span class="muted">(주간이면 이 날짜가 든 월~일, 월간이면 이 날짜가 든 달)</span></label>
    <input class="input" id="nr-date" type="date" name="date" value="${toDateKey(new Date())}" />
  </div>
  ${siteChecks(sites)}
</div>`

const operationFields = (sites) => html`<div data-kind-fields="OPERATION" hidden>
  <div class="field">
    <label for="nr-site">시설 *</label>
    <select class="input" id="nr-site" name="opSiteId">${sites.map((s) => option(s.siteId, s.name, ''))}</select>
  </div>
  <div class="grid-2 compact">
    <div class="field">
      <label for="nr-month">월 *</label>
      <input class="input" id="nr-month" type="month" name="month" value="${lastMonth()}" placeholder="YYYY-MM" />
    </div>
    <div class="field">
      <label for="nr-hours">하루 가동 시간 *</label>
      <input class="input" id="nr-hours" type="number" name="hoursPerDay" min="1" max="24" step="0.5" value="${DEFAULT_HOURS_PER_DAY}" />
    </div>
  </div>
  <p class="muted">그달 반입·출하 장부와 점검 기록으로 물량 실적·설비 가동률을 계산합니다. 운영 일수·정지 시간은 초안에서 고칠 수 있습니다.</p>
</div>`

const showKindFields = (form) => {
  const kind = form.elements.kind.value
  form.querySelectorAll('[data-kind-fields]').forEach((group) => (group.hidden = group.dataset.kindFields !== kind))
}

const inspectionTarget = ({ period, date }, form, sites) => {
  const range = periodRange(period, date)
  if (!range) return { error: '날짜를 고르세요.' }
  const siteIds = qsa(form, '[name="siteId"]:checked').map((box) => box.value)
  return { value: { kind: 'INSPECTION', period, ...range, siteIds, siteNames: siteIds.map((id) => sites.find((s) => s.siteId === id)?.name ?? id) } }
}

const operationTarget = ({ opSiteId, month, hoursPerDay }, sites) => {
  const range = monthRange(month)
  if (!range) return { error: '월을 고르세요. (예: 2026-11)' }
  const hours = Number(hoursPerDay)
  if (!(hours > 0 && hours <= 24)) return { error: '하루 가동 시간은 0보다 크고 24 이하로 입력하세요.' }
  const site = sites.find((s) => s.siteId === opSiteId)
  if (!site) return { error: '시설을 고르세요.' }
  return { value: { kind: 'OPERATION', period: 'MONTHLY', ...range, siteIds: [site.siteId], siteNames: [site.name] }, hoursPerDay: hours }
}

// 새 보고서: 종류를 고르고, 점검 보고서는 기간·현장, 위탁운영 보고서는 시설·월을 고르면 그 범위의 데이터를 모아 초안을 만든다
const openNewReportForm = ({ reports, inspection, ledger, navigate }) => {
  const { sites } = inspection.getState()
  openFormModal({
    title: '새 보고서',
    content: html`<div class="field">
        <label for="nr-kind">보고서 종류 *</label>
        <select class="input" id="nr-kind" name="kind">${Object.entries(REPORT_KINDS).map(([k, v]) => option(k, v, 'INSPECTION'))}</select>
      </div>
      ${inspectionFields(sites)} ${operationFields(sites)} ${actorField('nr-actor')} ${formButtons('초안 만들기')}`,
    onMount: (form) => {
      qs(form, '[data-check-all]').addEventListener('click', () => qsa(form, '[name="siteId"]').forEach((box) => (box.checked = true)))
      form.elements.kind.addEventListener('change', () => showKindFields(form))
    },
    save: (values, form) => {
      const target = values.kind === 'OPERATION' ? operationTarget(values, sites) : inspectionTarget(values, form, sites)
      if (target.error) return { ok: false, error: target.error }
      const snapshot = buildReportSnapshot({ inspection, ledger, target: target.value, hoursPerDay: target.hoursPerDay })
      return reports.create(target.value, snapshot, values.actor)
    },
    successMessage: '보고서 초안을 만들었습니다.',
    onDone: (result) => navigate(`/report?id=${encodeURIComponent(result.value.reportId)}`),
  })
}

export const renderReports = (container, { reports, inspection, ledger, navigate }) => {
  setHtml(
    container,
    html`${sectionBanner()}<div class="page-head">
        <h1>보고서 관리</h1>
        <div class="actions"><button type="button" class="btn btn-primary" data-action="new">새 보고서</button></div>
      </div>
      <p class="muted">점검 보고서(일간·주간·월간 점검 기록)나 월간 위탁운영 보고서(시설 한 곳의 물량·가동·정비)를 만들고, 확정한 뒤 PDF로 저장합니다. 구글 시트에 연결하면 확정·제출한 보고서는 다른 기기에서도 보입니다(초안은 이 기기에만).</p>
      <section class="panel">${reportFiltersForm()}<p class="muted report-count"></p><div class="table-area"></div></section>`,
  )
  const newButton = qs(container, '[data-action="new"]')
  const filterForm = qs(container, 'form.report-filters')

  const drawTable = () => {
    const all = reports.list()
    const filters = readReportFilters(filterForm)
    const shown = filterReports(all, filters)
    filterForm.hidden = all.length === 0
    qs(container, '.report-count').textContent = all.length === 0 ? '' : hasReportFilters(filters) ? `${all.length}건 중 ${shown.length}건` : `${all.length}건`
    setHtml(qs(container, '.table-area'), all.length === 0 ? NO_REPORTS : reportTable(shown))
  }

  const draw = () => {
    const hasSites = inspection.getState().sites.length > 0
    newButton.disabled = !hasSites
    newButton.title = hasSites ? '' : '먼저 설정에서 현장점검 샘플을 불러오세요.'
    fillSiteOptions(filterForm, reports.list())
    drawTable()
  }

  filterForm.addEventListener('input', drawTable)
  filterForm.addEventListener('change', drawTable)
  container.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="clear-filters"]')) {
      filterForm.reset()
      fillSiteOptions(filterForm, reports.list())
      return drawTable()
    }
    if (event.target.closest('[data-action="new"]')) openNewReportForm({ reports, inspection, ledger, navigate })
    const row = event.target.closest('tr[data-report-id]')
    if (row && !event.target.closest('a')) navigate(`/report?id=${encodeURIComponent(row.dataset.reportId)}`)
  })
  draw()
  const unsubscribeReports = reports.subscribe(draw)
  const unsubscribeInspection = inspection.subscribe(draw)
  return () => {
    unsubscribeReports()
    unsubscribeInspection()
  }
}

