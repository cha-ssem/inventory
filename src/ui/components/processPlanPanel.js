import { PACE_LEVELS } from '../../domain/process/constants.js'
import { formatTons } from '../../domain/ledger/entries.js'
import { formatNumber, html } from '../dom.js'
import { formatRate } from './ledgerPanels.js'

// 계획 대비 실적 그리기 (계산은 domain/process/plan.js)

const pct = (rate) => Math.round(Math.min(1, rate ?? 0) * 100)

// 막대: 실적, 세로 눈금: 오늘까지 기대 진도
const paceMeter = (r) => html`<div class="proc-meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(r.rate)}" aria-valuetext="${formatRate(r.rate)}, 기대 ${formatRate(r.expectedRate)}" aria-label="${r.name} 달성률">
  <span class="proc-meter-bar pace-${r.pace}" style="width:${pct(r.rate)}%"></span>
  <span class="proc-meter-mark" style="left:${pct(r.expectedRate)}%" title="오늘까지 기대 진도 ${pct(r.expectedRate)}%"></span>
</div>`

const paceBadge = (pace) => html`<span class="proc-pace pace-${pace}">${PACE_LEVELS[pace]}</span>`

const rateCell = (r) =>
  r.targetKg === 0
    ? html`<td class="muted">-</td>`
    : html`<td class="proc-rate-cell">${paceMeter(r)}<span class="proc-rate">${formatRate(r.rate)}</span> <span class="muted">기대 ${formatRate(r.expectedRate)}</span></td>`

const neededCell = (r) => {
  if (r.targetKg === 0) return html`<td class="num muted">-</td>`
  if (r.pace === 'DONE') return html`<td class="num">달성</td>`
  return html`<td class="num">${formatTons(r.neededPerDayKg, 1)}<span class="muted"> (${formatNumber(r.remainingDays)}일)</span></td>`
}

const forecastCell = (r) =>
  r.forecastKg === null
    ? html`<td class="num muted">-</td>`
    : html`<td class="num">${formatTons(r.forecastKg, 1)}${r.targetKg > 0 ? html`<span class="muted"> (${formatRate(r.forecastKg / r.targetKg)})</span>` : ''}</td>`

const todayCell = (r) =>
  html`<td class="num">${formatTons(r.todayKg, 1)}${r.targetKg > 0 ? html`<span class="muted"> / ${formatTons(r.dailyTargetKg, 1)}</span>` : ''}</td>`

const row = (r, focusId) => html`<tr data-site-id="${r.siteId}" class="${r.siteId && r.siteId === focusId ? 'is-focus' : ''}">
  <th scope="row">${r.name}</th>
  <td>${paceBadge(r.pace)}</td>
  <td class="num">${formatTons(r.actualKg, 1)}<span class="muted"> / ${r.targetKg > 0 ? formatTons(r.targetKg, 1) : '-'}</span></td>
  ${rateCell(r)}
  ${forecastCell(r)}
  ${neededCell(r)}
  ${todayCell(r)}
</tr>`

const totalRow = (t) => (t ? html`<tfoot>${row(t, '')}</tfoot>` : '')

export const planTable = (plan, focusId) => html`<div class="table-wrap"><table class="proc-plan-table" data-testid="proc-plan-table">
  <thead><tr>
    <th scope="col">시설</th><th scope="col">판정</th><th scope="col" class="num">반입 / 월 목표(톤)</th>
    <th scope="col">달성률</th><th scope="col" class="num">월말 예상(톤)</th><th scope="col" class="num">하루 필요(톤)</th><th scope="col" class="num">오늘 / 일 목표(톤)</th>
  </tr></thead>
  <tbody>${plan.rows.map((r) => row(r, focusId))}</tbody>
  ${totalRow(plan.total)}
</table></div>`

const summaryLine = (plan) => {
  if (!plan.total) return html`<p class="muted" data-testid="proc-plan-summary">아직 정한 목표가 없습니다. [목표 정하기]로 시설별 월 처리 목표(반입 톤)를 넣으세요.</p>`
  const t = plan.total
  const need = t.pace === 'DONE' ? '목표를 이미 채웠습니다.' : `남은 ${formatNumber(t.remainingDays)}일(오늘 포함) 동안 하루 ${formatTons(t.neededPerDayKg, 1)}톤이 필요합니다.`
  return html`<p data-testid="proc-plan-summary">이번 달 목표 대비 <strong>${formatRate(t.rate)}</strong> (기대 진도 ${formatRate(t.expectedRate)}) · ${need}</p>`
}

export const planPanel = (plan, focusId, { hasSuggestions }) => html`<section class="panel" data-testid="proc-plan">
  <div class="panel-head">
    <h2>계획 대비 실적 <span class="muted proc-month">${plan.month} · ${formatNumber(plan.day)}/${formatNumber(plan.days)}일</span></h2>
    <span class="proc-plan-actions">
      ${hasSuggestions ? html`<button type="button" class="btn btn-sm" data-action="suggest">지난달 실적으로 목표 채우기</button>` : ''}
      <button type="button" class="btn btn-sm btn-primary" data-action="edit-targets">목표 정하기</button>
    </span>
  </div>
  ${summaryLine(plan)}
  ${planTable(plan, focusId)}
  <p class="muted proc-note">실적은 반입·출하 장부의 반입 계근량입니다. 기대 진도 = 어제까지 지난 날 ÷ 그달 날 수 (막대의 세로 눈금), 월말 예상 = 어제까지 하루 평균 × 그달 날 수. 기대 진도의 90% 이상이면 「조금 늦음」, 그보다 적으면 「늦음」. 목표는 이 기기에만 저장됩니다.</p>
</section>`

// 목표 입력 칸: 시설마다 한 줄. placeholder로 지난달 실적을 보여 준다.
export const targetForm = (rows, targets, lastMonthKg) => html`<form class="proc-target-form" novalidate>
  <p class="muted">시설별 한 달 처리 목표(반입 톤)를 넣으세요. 빈칸으로 두면 목표를 지웁니다.</p>
  <div class="proc-target-grid">
    ${rows.map(
      (r) => html`<div class="field">
        <label for="pt-${r.siteId}">${r.name}</label>
        <input class="input num" id="pt-${r.siteId}" name="${r.siteId}" inputmode="decimal" autocomplete="off"
          value="${targets[r.siteId]?.monthlyTons ?? ''}" placeholder="${lastMonthKg(r.siteId) > 0 ? `지난달 ${formatTons(lastMonthKg(r.siteId), 0)}` : '예: 300'}" />
        <span class="field-error" data-error-for="${r.siteId}"></span>
      </div>`,
    )}
  </div>
  <p class="field-error" data-form-error role="alert"></p>
  <div class="form-actions">
    <button type="button" class="btn" data-dismiss>취소</button>
    <button type="submit" class="btn btn-primary">저장</button>
  </div>
</form>`
