import { formatDateTime } from '../../domain/dates.js'
import { FREQUENT_DAYS, PANEL_LIMIT, blockedRequests, frequentMachines } from '../../domain/inspection/dashboardPanels.js'
import { formatNumber, html } from '../dom.js'
import { priorityBadge } from '../inspectionFormat.js'

// 현장점검 대시보드의 위 카드 아래 두 칸 (입출고 대시보드의 「안전재고 미달 품목」「최근 7일 입출고」 자리)

const nameOf = (list, key, id) => list.find((item) => item[key] === id)?.name ?? id

const lineText = (l) => {
  if (l.state === 'INACTIVE') return '사용 중지된 부품'
  if (l.state === 'UNKNOWN') return '등록되지 않은 부품'
  return l.shared ? `재고 ${formatNumber(l.stock)} · 앞선 요청에 배정됨` : `재고 ${formatNumber(l.stock)}`
}

const partLine = (l) => html`<li data-part-no="${l.partNo}">
  <span>${l.name || l.partNo}</span> ${formatNumber(l.qty)}${l.unit} 필요 · <span class="short">${lineText(l)}</span>
</li>`

const blockedItem = ({ request: r, lines }, { sites, machines }) => html`<li class="blocked-item" data-request-id="${r.requestId}">
  <div class="blocked-head">${priorityBadge(r.priority)} <a href="#/inspection?id=${encodeURIComponent(r.requestId)}">${r.title}</a></div>
  <div class="muted">${nameOf(sites, 'siteId', r.siteId)} · ${nameOf(machines, 'machineId', r.machineId)}</div>
  <ul class="blocked-parts">${lines.map(partLine)}</ul>
</li>`

const blockedPanel = (blocked, masters) => html`<section class="panel" data-testid="blocked-requests">
  <div class="panel-head"><h2>부품 때문에 막힌 요청</h2><a href="#/stock?low=1">재고 현황</a></div>
  ${blocked.length === 0
    ? html`<div class="empty">부품이 모자라 막힌 요청이 없습니다.</div>`
    : html`<ul class="blocked-list">${blocked.slice(0, PANEL_LIMIT).map((b) => blockedItem(b, masters))}</ul>
        ${blocked.length > PANEL_LIMIT ? html`<p class="muted">외 ${blocked.length - PANEL_LIMIT}건</p>` : ''}`}
  <p class="muted note">열린 요청의 부품 출고 요청을 긴급 → 먼저 요청한 순으로 지금 재고에 맞춰 봅니다.</p>
</section>`

const machineRow = (m) => html`<tr data-machine-id="${m.machineId}">
  <td class="wrap"><b class="nowrap">${m.name}</b><div class="muted">${m.siteName}</div></td>
  <td class="num nowrap" title="요청 ${m.requestCount}건 · 재발생 ${m.recurCount}회"><b>${formatNumber(m.count)}회</b>${m.recurCount > 0 ? html`<div class="muted">재발생 ${formatNumber(m.recurCount)}</div>` : ''}</td>
  <td class="wrap">${m.topIssue}<div class="muted">마지막 <span class="when" title="${formatDateTime(m.lastAt)}">${formatDateTime(m.lastAt).slice(5)}</span></div></td>
  <td class="num">${m.openCount > 0 ? html`<span class="badge badge-low">${formatNumber(m.openCount)}</span>` : '-'}</td>
</tr>`

const frequentPanel = (rows) => html`<section class="panel" data-testid="frequent-machines">
  <div class="panel-head"><h2>자주 고장 나는 설비</h2><span class="muted">최근 ${FREQUENT_DAYS}일</span></div>
  ${rows.length === 0
    ? html`<div class="empty">최근 ${FREQUENT_DAYS}일 동안 점검 요청이 없습니다.</div>`
    : html`<div class="table-wrap"><table class="frequent-table">
        <thead><tr><th>설비</th><th class="num">횟수</th><th>주된 이상</th><th class="num">열린</th></tr></thead>
        <tbody>${rows.map(machineRow)}</tbody>
      </table></div>`}
  <p class="muted note">횟수 = 점검 요청(취소 제외) + 같은 이상의 재발생.</p>
</section>`

export const inspectionDashboardPanels = ({ requests, sites, machines, parts, stockMap, now }) => html`<div class="grid-2 insp-panels">
  ${blockedPanel(blockedRequests({ requests, parts, stockMap }), { sites, machines })}
  ${frequentPanel(frequentMachines({ requests, machines, sites, now }))}
</div>`
