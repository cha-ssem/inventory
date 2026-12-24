import { formatDateTime } from '../../domain/dates.js'
import { formatNumber, html, qs, setHtml } from '../dom.js'
import { formatRate } from './ledgerPanels.js'

// 비가동 분석 그리기 (계산은 domain/process/downtime.js).
// 막대는 한 가지 색: 사유·설비 이름과 시간을 글자로 함께 적어 색으로 구별할 필요가 없게 한다. 「사유 미기록」만 빗금.
const RECORD_LIMIT = 20

const hoursText = (h) => `${formatNumber(h)}시간`

const delta = (now, before) => {
  if (before === 0 && now === 0) return '지난달과 같음'
  const diff = Math.round((now - before) * 10) / 10
  if (diff === 0) return '지난달과 같음'
  return `지난달보다 ${hoursText(Math.abs(diff))} ${diff > 0 ? '늘어남' : '줄어듦'}`
}

const stat = (label, value, testId, sub = '') => html`<div class="stat-card" data-testid="${testId}-card">
  <div class="label">${label}</div>
  <div class="value" data-testid="${testId}">${value}</div>
  ${sub ? html`<div class="muted stat-sub">${sub}</div>` : ''}
</div>`

const kpis = (a) => html`<div class="stat-grid dt-kpis">
  ${stat('정지 시간', hoursText(a.totalHours), 'dt-total', delta(a.totalHours, a.previous.totalHours))}
  ${stat('가용률', formatRate(a.availability), 'dt-availability', `계획 ${formatNumber(a.plannedHours)}시간 (${formatNumber(a.days)}일 × ${formatNumber(a.hoursPerDay)}시간 × 설비 ${formatNumber(a.byMachine.length)}대)`)}
  ${stat('정지 건수', `${formatNumber(a.count)}건`, 'dt-count', a.unknownCount > 0 ? `사유 미기록 ${formatNumber(a.unknownCount)}건` : '')}
</div>`

// 가로 막대 한 줄: 이름 | 막대 | 값. title로 마우스를 올리면 자세한 값을 보여 준다
const barRow = ({ name, sub, hours, max, detail, unknown = false, testId = '' }) => {
  const pct = max > 0 ? Math.max(hours > 0 ? 1.5 : 0, (hours / max) * 100) : 0
  return html`<li class="dt-row" ${testId ? html`data-testid="${testId}"` : ''} title="${detail}">
    <span class="dt-name">${name}${sub ? html` <span class="muted">${sub}</span>` : ''}</span>
    <span class="dt-track"><span class="dt-bar${unknown ? ' is-unknown' : ''}" style="width:${pct}%"></span></span>
    <span class="dt-value">${hoursText(hours)}</span>
  </li>`
}

const reasonsBlock = (a) => {
  if (a.byReason.length === 0) return html`<p class="muted">이 기간에 기록된 정지가 없습니다.</p>`
  const max = Math.max(...a.byReason.map((r) => r.hours))
  return html`<ul class="dt-bars" aria-label="사유별 정지 시간">${a.byReason.map((r) =>
    barRow({
      name: r.label,
      sub: `${formatNumber(r.count)}건`,
      hours: r.hours,
      max,
      unknown: r.reason === 'UNKNOWN',
      detail: `${r.label}: ${r.hours}시간, ${r.count}건, 전체의 ${formatRate(a.totalHours > 0 ? r.hours / a.totalHours : null)}`,
      testId: `dt-reason-${r.reason}`,
    }),
  )}</ul>`
}

const machinesBlock = (a) => {
  if (a.byMachine.length === 0) return html`<p class="muted">이 범위에 설비가 없습니다.</p>`
  const max = Math.max(1, ...a.byMachine.map((m) => m.hours))
  return html`<ul class="dt-bars" aria-label="설비별 정지 시간">${a.byMachine.map((m) =>
    barRow({
      name: m.name,
      sub: `${m.stage} · 가용률 ${formatRate(m.availability)}${m.topReason ? ` · 주 사유 ${m.topReason.label}` : ''}`,
      hours: m.hours,
      max,
      detail: `${m.name}: ${m.hours}시간, ${m.count}건`,
      testId: `dt-machine-${m.machineId}`,
    }),
  )}</ul>`
}

const recordsTable = (records) => {
  if (records.length === 0) return ''
  const shown = records.slice(0, RECORD_LIMIT)
  return html`<details class="dt-records">
    <summary>정지 기록 ${formatNumber(records.length)}건 (표로 보기)</summary>
    <div class="table-wrap"><table data-testid="dt-records">
      <thead><tr><th scope="col">끝난 때</th><th scope="col">설비</th><th scope="col">요청</th><th scope="col">사유</th><th scope="col" class="num">정지(시간)</th></tr></thead>
      <tbody>${shown.map(
        (r) => html`<tr>
          <td class="nowrap">${r.open ? '진행 중' : formatDateTime(r.at)}</td>
          <td>${r.machineName}</td>
          <td><a href="#/inspection?id=${encodeURIComponent(r.requestId)}">${r.title}</a></td>
          <td>${r.label}</td>
          <td class="num">${formatNumber(r.hours)}</td>
        </tr>`,
      )}</tbody>
    </table></div>
    ${records.length > shown.length ? html`<p class="muted">최근 ${formatNumber(RECORD_LIMIT)}건만 보여 줍니다.</p>` : ''}
  </details>`
}

export const downtimeControls = ({ month, hoursPerDay, maxHours }) => html`<form class="filters dt-filters" onsubmit="return false">
  <div class="field"><label for="dt-month">분석 달</label><input class="input" type="month" id="dt-month" name="month" value="${month}" /></div>
  <div class="field"><label for="dt-hours">하루 가동 시간</label><input class="input" type="number" id="dt-hours" name="hoursPerDay" min="1" max="${maxHours}" step="0.5" value="${hoursPerDay}" /></div>
</form>`

export const downtimeBody = (a) =>
  a === null
    ? html`<p class="field-error" role="alert">분석 달과 하루 가동 시간(1~24시간)을 확인하세요.</p>`
    : html`${kpis(a)}
      <div class="grid-2 dt-grid">
        <div><h3 class="dt-sub">사유별</h3>${reasonsBlock(a)}</div>
        <div><h3 class="dt-sub">설비별</h3>${machinesBlock(a)}</div>
      </div>
      ${recordsTable(a.records)}`

export const downtimeNote = () =>
  html`<p class="muted proc-note">점검을 완료할 때 적은 「설비 정지」 사유·시간으로 계산합니다. 정지는 완료 시각에서 적은 시간만큼 거슬러 올라간 구간으로 보고, 그달에 든 부분만 셉니다. 사유를 적기 전의 예전 기록은 긴급 요청·점검 불가만 넣고(요청~완료 시간 × 하루 가동 시간 ÷ 24) 「사유 미기록」(빗금)으로 보여 줍니다. 같은 설비에서 겹친 정지는 한 번만 셉니다. 가용률 = 1 − 정지 시간 ÷ (지난 날 수 × 하루 가동 시간 × 설비 수), 이번 달은 오늘도 하루로 셉니다.</p>`

// 패널 뼈대(분석 달·하루 가동 시간 칸)는 한 번만 그리고, 숫자 부분만 다시 그린다 (입력 중 초점을 잃지 않게).
// analyze({ month, hoursPerDay }): downtimeAnalysis 결과를 돌려주는 함수
export const mountDowntimePanel = (host, { month, hoursPerDay, maxHours, analyze }) => {
  setHtml(
    host,
    html`<section class="panel" data-testid="proc-downtime">
    <div class="panel-head"><h2>비가동 분석</h2></div>
    ${downtimeControls({ month, hoursPerDay, maxHours })}
    <div class="dt-body"></div>
    ${downtimeNote()}
  </section>`,
  )
  const form = qs(host, '.dt-filters')
  const body = qs(host, '.dt-body')
  const update = () => {
    setHtml(body, downtimeBody(analyze({ month: form.elements.month.value, hoursPerDay: Number(form.elements.hoursPerDay.value) })))
  }
  form.addEventListener('input', update)
  update()
  return update
}
