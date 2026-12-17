import { PRODUCTS } from '../../domain/ledger/constants.js'
import { formatTons } from '../../domain/ledger/entries.js'
import { formatPercent } from '../../domain/report/operationBody.js'
import { formatDateTime } from '../../domain/dates.js'
import { html } from '../dom.js'

// 월간 위탁운영 보고서의 숫자 부분 (물량 실적·제품별 출하·성상별 반입·설비 가동). 문단·점검 표는 reportSheet.js가 그린다.

const t = (kg) => `${formatTons(kg)}톤`

export const operationStats = ({ volumes: v, uptime: u }) => html`<div class="rs-stats rs-stats-op">
  ${[
    ['반입', t(v.inKg), 'op-in'],
    ['출하', t(v.outKg), 'op-out'],
    ['회수율', formatPercent(v.recoveryRate), 'op-recovery'],
    ['감량률', formatPercent(v.reductionRate), 'op-reduction'],
    ['가동률', formatPercent(u.rate), 'op-uptime'],
  ].map(([label, value, id]) => html`<div class="rs-stat"><div class="rs-stat-label">${label}</div><div class="rs-stat-value" data-testid="${id}">${value}</div></div>`)}
</div>`

const volumeRows = ({ volumes: v, previous: p }) => [
  ['반입량 (처리량)', t(v.inKg), t(p.inKg)],
  ['출하량', t(v.outKg), t(p.outKg)],
  ['회수 제품 출하', t(v.recoveryKg), t(p.recoveryKg)],
  ['잔재물 반출 (소각·매립)', t(v.residueKg), t(p.residueKg)],
  ['회수율', formatPercent(v.recoveryRate), formatPercent(p.recoveryRate)],
  ['잔재물 비율', formatPercent(v.residueRate), '-'],
  ['생산량 (회수 제품 출하 + 야적량 변화)', t(v.productionKg), '-'],
  ['제품 야적량 월초 → 월말', `${t(v.stockStartKg)} → ${t(v.stockEndKg)}`, '-'],
  ['감량률', formatPercent(v.reductionRate), '-'],
]

export const volumesSection = (op) => html`<section class="rs-section">
  <h3>물량 실적</h3>
  <table class="rs-table">
    <thead><tr><th>항목</th><th class="num">${op.month}</th><th class="num">${op.previous.month} (전월)</th></tr></thead>
    <tbody>${volumeRows(op).map(([label, now, prev]) => html`<tr><td>${label}</td><td class="num">${now}</td><td class="num">${prev}</td></tr>`)}</tbody>
  </table>
  <p class="rs-note">처리량은 그달 반입량으로 봅니다. 감량률 = 1 − (생산량 + 잔재물) ÷ 반입량${op.volumes.hasCounts ? '' : '. 야적량 실사 기록이 없어 감량률은 출하량만으로 계산한 추정값입니다'}.</p>
</section>`

const tonsTable = (title, label, table, labelOf) => html`<div>
  <h4>${title}</h4>
  ${Object.keys(table).length === 0
    ? html`<p class="rs-empty">기록 없음</p>`
    : html`<table class="rs-table">
        <thead><tr><th>${label}</th><th class="num">톤</th></tr></thead>
        <tbody>${Object.entries(table)
          .sort((a, b) => b[1] - a[1])
          .map(([key, kg]) => html`<tr><td>${labelOf(key)}</td><td class="num">${formatTons(kg)}</td></tr>`)}</tbody>
      </table>`}
</div>`

export const breakdownSection = ({ volumes: v }) => html`<section class="rs-section rs-split">
  ${tonsTable('제품별 출하', '제품', v.byProduct, (key) => PRODUCTS[key]?.label ?? key)}
  ${tonsTable('성상별 반입', '성상', v.byWasteType, (key) => key)}
</section>`

const stopsTable = (stops) =>
  stops.length === 0
    ? html`<p class="rs-empty">긴급·점검 불가로 멈춘 설비가 없습니다.</p>`
    : html`<table class="rs-table">
        <thead><tr><th>설비</th><th>내용</th><th>구분</th><th>요청</th><th>완료</th><th class="num">정지(시간)</th></tr></thead>
        <tbody>${stops.map(
          (s) => html`<tr><td>${s.machineName}</td><td>${s.title}</td><td class="nowrap">${s.reason}</td>
            <td class="nowrap">${formatDateTime(s.from)}</td><td class="nowrap">${s.to ? formatDateTime(s.to) : '진행 중'}</td><td class="num">${s.hours}</td></tr>`,
        )}</tbody>
      </table>`

export const uptimeSection = ({ uptime: u }) => html`<section class="rs-section">
  <h3>설비 가동</h3>
  <table class="rs-table">
    <thead><tr><th class="num">운영 일수</th><th class="num">하루 가동(시간)</th><th class="num">계획 가동(시간)</th><th class="num">정지(시간)</th><th class="num">가동률</th></tr></thead>
    <tbody><tr><td class="num">${u.operatingDays}</td><td class="num">${u.hoursPerDay}</td><td class="num">${u.plannedHours}</td><td class="num">${u.downHours}</td><td class="num">${formatPercent(u.rate)}</td></tr></tbody>
  </table>
  <p class="rs-note">${u.edited ? '운영 일수·가동 시간·정지 시간은 사람이 고친 값입니다. ' : '운영 일수는 반입한 날 수, '}정지 시간은 긴급·점검 불가 요청의 요청~완료 시간을 하루 가동 시간 비율로 환산한 값입니다. 여러 요청이 겹친 시간은 한 번만 세고, 취소된 요청은 뺍니다.</p>
  ${stopsTable(u.stops)}
</section>`
