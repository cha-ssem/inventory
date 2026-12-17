import { toDateKey } from '../../domain/dates.js'
import { PRODUCTS } from '../../domain/ledger/constants.js'
import { formatTons } from '../../domain/ledger/entries.js'
import { html } from '../dom.js'

// 반입·출하 장부 화면의 숫자 카드와 패널들 (그리기만, 계산은 domain/ledger/summary.js)

export const formatRate = (rate) => (rate === null || rate === undefined ? '-' : `${(rate * 100).toFixed(1)}%`)

const stat = (label, value, testId, sub = '', kind = '') => html`<div class="stat-card ${kind}" data-testid="${testId}-card">
  <div class="label">${label}</div>
  <div class="value" data-testid="${testId}">${value}</div>
  ${sub ? html`<div class="muted stat-sub">${sub}</div>` : ''}
</div>`

// today, month: summarize() 결과, stockKg: 최근 실사 합계
export const ledgerKpis = ({ today, month, stockKg }) => html`<div class="stat-grid ledger-kpis">
  ${stat('오늘 반입', `${formatTons(today.inKg, 1)}톤`, 'ledger-today-in', '', 'is-in')}
  ${stat('오늘 출하', `${formatTons(today.outKg, 1)}톤`, 'ledger-today-out', '', 'is-out')}
  ${stat('이번 달 회수율', formatRate(month.recoveryRate), 'ledger-month-rate', `잔재물 ${formatRate(month.residueRate)} · 반입 ${formatTons(month.inKg, 1)}톤`)}
  ${stat('제품 야적량', `${formatTons(stockKg, 1)}톤`, 'ledger-stock', '최근 실사 기준')}
</div>`

const breakdownRows = (map, labelOf) =>
  Object.entries(map)
    .sort(([, a], [, b]) => b - a)
    .map(([key, kg]) => html`<tr><td>${labelOf(key)}</td><td class="num">${formatTons(kg)}</td></tr>`)

// 걸러 본 기간의 합계: 성상별 반입, 제품별 출하
export const totalsPanel = (s) => html`<section class="panel" data-testid="ledger-totals">
  <div class="panel-head"><h2>기간 합계</h2><span class="muted">반입 ${formatTons(s.inKg)}톤 · 출하 ${formatTons(s.outKg)}톤 · 회수율 ${formatRate(s.recoveryRate)} · 잔재물 ${formatRate(s.residueRate)}</span></div>
  <div class="grid-2">
    <div class="table-wrap"><table class="ledger-wrap"><thead><tr><th>성상별 반입</th><th class="num">톤</th></tr></thead>
      <tbody>${Object.keys(s.byWasteType).length === 0 ? html`<tr><td colspan="2" class="muted">기록 없음</td></tr>` : breakdownRows(s.byWasteType, (k) => k)}</tbody></table></div>
    <div class="table-wrap"><table class="ledger-wrap"><thead><tr><th>제품별 출하</th><th class="num">톤</th></tr></thead>
      <tbody>${Object.keys(s.byProduct).length === 0 ? html`<tr><td colspan="2" class="muted">기록 없음</td></tr>` : breakdownRows(s.byProduct, (k) => PRODUCTS[k]?.label ?? k)}</tbody></table></div>
  </div>
  <p class="muted ledger-note">회수율 = 회수 제품(SRF·열분해유 원료·재활용 원료) 출하 ÷ 반입. 잔재물은 빼고 따로 비율로 봅니다. 건조 감량 때문에 100%가 되지 않습니다.</p>
</section>`

const meter = (rate, label) => {
  const pct = Math.min(100, Math.round(rate * 100))
  return html`<div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${label} 달성률"><span style="width:${pct}%"></span></div>`
}

export const contractsPanel = (progress) => html`<section class="panel" data-testid="ledger-contracts">
  <div class="panel-head"><h2>공급계약 달성률</h2><button type="button" class="btn btn-sm" data-action="contract-add">계약 추가</button></div>
  ${progress.length === 0
    ? html`<p class="muted">등록된 공급계약이 없습니다.</p>`
    : html`<ul class="contract-list">${progress.map(
        (c) => html`<li data-contract-id="${c.contractId}">
          <div class="contract-head">
            <strong>${c.partner}</strong> <span class="muted">${PRODUCTS[c.product]?.label ?? c.product} · ${c.year}년</span>
            <span class="contract-rate">${formatRate(c.rate).replace('.0%', '%')}</span>
          </div>
          ${meter(c.rate, `${c.partner} ${PRODUCTS[c.product]?.label ?? c.product} ${c.year}년`)}
          <div class="contract-foot muted">
            <span>${formatTons(c.achievedKg)} / ${formatTons(c.targetKg)}톤</span>
            <span><button type="button" class="btn-link" data-action="contract-edit" data-id="${c.contractId}" aria-label="${c.partner} ${c.year}년 계약 고치기">고치기</button>
            <button type="button" class="btn-link danger" data-action="contract-delete" data-id="${c.contractId}" aria-label="${c.partner} ${c.year}년 계약 삭제">삭제</button></span>
          </div>
        </li>`,
      )}</ul>`}
</section>`

export const stockpilePanel = (piles, siteName) => html`<section class="panel" data-testid="ledger-stockpile">
  <div class="panel-head"><h2>제품 야적량</h2><button type="button" class="btn btn-sm" data-action="new-COUNT">야적량 실사</button></div>
  ${piles.length === 0
    ? html`<p class="muted">야적량 실사 기록이 없습니다.</p>`
    : html`<div class="table-wrap"><table class="ledger-wrap table-cards">
        <thead><tr><th>시설</th><th>제품</th><th class="num">야적량(톤)</th><th>실사일</th><th class="num">실사 뒤 출하(톤)</th></tr></thead>
        <tbody>${piles.map(
          (p) => html`<tr><td class="card-title" data-label="시설">${siteName(p.siteId)}</td><td data-label="제품">${PRODUCTS[p.product]?.label ?? p.product}</td>
            <td class="num" data-label="야적량(톤)">${formatTons(p.kg, 1)}</td><td class="nowrap" data-label="실사일">${toDateKey(p.countedAt)}</td>
            <td class="num" data-label="실사 뒤 출하(톤)">${formatTons(p.outSinceKg, 1)}</td></tr>`,
        )}</tbody></table></div>`}
</section>`
