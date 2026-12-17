import { REPORT_STATUSES } from '../../domain/report/report.js'
import { EMPTY_REPORT_FILTERS, reportSiteNames } from '../../domain/report/listFilter.js'
import { formValues, html, setHtml } from '../dom.js'
import { option } from '../inspectionFormat.js'

// 보고서 목록 위의 항목별 필터 (목록의 칸 순서와 같게: 종류·보고서·현장·시설·상태·버전·고친 일시)
const KIND_OPTIONS = Object.freeze({ INSPECTION: '점검', OPERATION: '위탁운영' })

export const reportFiltersForm = () => html`<form class="filters report-filters" onsubmit="return false" hidden>
  <div class="field">
    <label for="rf-kind">종류</label>
    <select id="rf-kind" class="input" name="kind">${option('', '전체', '')}${Object.entries(KIND_OPTIONS).map(([k, v]) => option(k, v, ''))}</select>
  </div>
  <div class="field grow">
    <label for="rf-title">보고서</label>
    <input id="rf-title" class="input" type="search" name="title" placeholder="제목에 든 글자" maxlength="100" autocomplete="off" />
  </div>
  <div class="field">
    <label for="rf-site">현장·시설</label>
    <select id="rf-site" class="input" name="site"></select>
  </div>
  <div class="field">
    <label for="rf-status">상태</label>
    <select id="rf-status" class="input" name="status">${option('', '전체', '')}${Object.entries(REPORT_STATUSES).map(([k, v]) => option(k, v, ''))}</select>
  </div>
  <div class="field">
    <label for="rf-version">버전</label>
    <select id="rf-version" class="input" name="version">${option('', '전체', '')}${option('latest', '최신 판만', '')}</select>
  </div>
  <fieldset class="field date-range">
    <legend>고친 일시</legend>
    <div class="date-range-inputs">
      <input id="rf-from" class="input" type="date" name="from" aria-label="고친 일시 시작" />
      <span aria-hidden="true">~</span>
      <input id="rf-to" class="input" type="date" name="to" aria-label="고친 일시 끝" />
    </div>
  </fieldset>
  <div class="field filter-reset"><button type="button" class="btn" data-action="clear-filters">필터 지우기</button></div>
</form>`

// 현장 목록은 보고서가 바뀔 때마다 다시 채운다. 고른 현장이 목록에서 사라져도 그대로 보여 준다(결과는 0건).
export const fillSiteOptions = (form, reports) => {
  const selected = form.elements.site.value
  const names = reportSiteNames(reports)
  const all = selected && !names.includes(selected) ? [...names, selected] : names
  setHtml(form.elements.site, html`${option('', '전체', selected)}${all.map((name) => option(name, name, selected))}`)
}

export const readReportFilters = (form) => ({ ...EMPTY_REPORT_FILTERS, ...formValues(form) })
