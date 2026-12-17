import { formatDateTime } from '../../domain/dates.js'
import { FREQUENT_DAYS, PANEL_LIMIT, formatElapsed, frequentMachines, overdueRequests } from '../../domain/inspection/dashboardPanels.js'
import { formatNumber, html } from '../dom.js'
import { priorityBadge } from '../inspectionFormat.js'

// 현장점검 대시보드의 위 카드 아래 두 칸: 조치가 늦은 요청 · 자주 고장 나는 설비
// (입출고 대시보드의 「안전재고 미달 품목」「최근 7일 입출고」 자리)

const nameOf = (list, key, id) => list.find((item) => item[key] === id)?.name ?? id

const overdueItem = ({ request: r, elapsedMs }, { sites, machines }) => html`<li class="overdue-item pr-${r.priority}" data-request-id="${r.requestId}">
  <div class="overdue-head">${priorityBadge(r.priority)} <a href="#/inspection?id=${encodeURIComponent(r.requestId)}">${r.title}</a></div>
  <div class="overdue-meta">
    <span class="muted">${nameOf(sites, 'siteId', r.siteId)} · ${nameOf(machines, 'machineId', r.machineId)}</span>
    <span class="overdue-side"><b class="elapsed" title="요청 ${formatDateTime(r.requestedAt)}">${formatElapsed(elapsedMs)}</b> · ${r.assignee ? html`<span>${r.assignee}</span>` : html`<span class="unassigned">미배정</span>`}</span>
  </div>
</li>`

const overduePanel = (overdue, masters) => html`<section class="panel" data-testid="overdue-requests">
  <div class="panel-head"><h2>조치가 늦은 요청</h2><span class="muted">긴급 → 오래 기다린 순</span></div>
  ${overdue.length === 0
    ? html`<div class="empty">열린 점검 요청이 없습니다.</div>`
    : html`<ul class="overdue-list">${overdue.slice(0, PANEL_LIMIT).map((o) => overdueItem(o, masters))}</ul>
        ${overdue.length > PANEL_LIMIT ? html`<p class="muted">외 ${overdue.length - PANEL_LIMIT}건 · 아래 목록에서 모두 볼 수 있습니다</p>` : ''}`}
  <p class="muted note">시간은 요청한 때부터 지금까지입니다.</p>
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

export const inspectionDashboardPanels = ({ requests, sites, machines, now }) => html`<div class="grid-2 insp-panels">
  ${overduePanel(overdueRequests({ requests, now }), { sites, machines })}
  ${frequentPanel(frequentMachines({ requests, machines, sites, now }))}
</div>`
