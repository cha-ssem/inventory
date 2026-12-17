import { formatDateTime } from '../../domain/dates.js'
import { FREQUENT_DAYS, faultCounts, frequentMachines } from '../../domain/inspection/dashboardPanels.js'
import { formatNumber, html } from '../dom.js'

// 현장점검 대시보드의 위 카드 아래 두 칸: 이상 종류별 건수 · 자주 고장 나는 설비
// (입출고 대시보드의 「안전재고 미달 품목」「최근 7일 입출고」 자리)

const faultBar = (row, max) => html`<li class="fault-row" data-rule-id="${row.ruleId}">
  <div class="fault-label"><span class="fault-dot pr-${row.priority}" aria-hidden="true"></span>${row.label}</div>
  <div class="fault-track" title="요청 ${row.requestCount}건 · 재발생 ${row.recurCount}회"><div class="fault-bar pr-${row.priority}" style="width:${Math.max(4, Math.round((row.count / max) * 100))}%"></div></div>
  <div class="fault-count"><b>${formatNumber(row.count)}회</b>${row.openCount > 0 ? html` <span class="badge badge-low" title="열린 요청">열린 ${formatNumber(row.openCount)}</span>` : ''}</div>
</li>`

const faultPanel = ({ rows, manualCount }) => html`<section class="panel" data-testid="fault-counts">
  <div class="panel-head"><h2>이상 종류별 건수</h2><span class="muted">최근 ${FREQUENT_DAYS}일</span></div>
  ${rows.length === 0
    ? html`<div class="empty">최근 ${FREQUENT_DAYS}일 동안 센서·로그 분석이 감지한 이상이 없습니다.</div>`
    : html`<ul class="fault-list">${rows.map((row) => faultBar(row, rows[0].count))}</ul>`}
  <p class="muted note">횟수 = 센서·로그 분석이 만든 점검 요청(취소 제외) + 재발생.${manualCount > 0 ? ` 직접 등록한 요청 ${formatNumber(manualCount)}건은 이상 종류가 없어 빼고 셉니다.` : ''}</p>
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
  ${faultPanel(faultCounts({ requests, now }))}
  ${frequentPanel(frequentMachines({ requests, machines, sites, now }))}
</div>`
