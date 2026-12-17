import { formatDateTime } from '../../domain/dates.js'
import { FREQUENT_DAYS, faultCounts, frequentMachines } from '../../domain/inspection/dashboardPanels.js'
import { formatNumber, html } from '../dom.js'

// 현장점검 대시보드의 위 카드 아래 두 칸: 이상 종류별 건수 · 자주 고장 나는 설비
// (입출고 대시보드의 「안전재고 미달 품목」「최근 7일 입출고」 자리)

const barWidth = (count, max) => `${Math.max(4, Math.round((count / max) * 100))}%`

const openBadge = (openCount) =>
  openCount > 0 ? html` <span class="badge badge-low" title="열린 요청">열린 ${formatNumber(openCount)}</span>` : ''

const faultBar = (row, max) => html`<li class="fault-row" data-rule-id="${row.ruleId}">
  <div class="fault-label"><span class="fault-dot pr-${row.priority}" aria-hidden="true"></span>${row.label}</div>
  <div class="fault-track" title="요청 ${row.requestCount}건 · 재발생 ${row.recurCount}회"><div class="fault-bar pr-${row.priority}" style="width:${barWidth(row.count, max)}"></div></div>
  <div class="fault-count"><b>${formatNumber(row.count)}회</b>${openBadge(row.openCount)}</div>
</li>`

const faultPanel = ({ rows, manualCount }) => html`<section class="panel" data-testid="fault-counts">
  <div class="panel-head"><h2>이상 종류별 건수</h2><span class="muted">최근 ${FREQUENT_DAYS}일</span></div>
  ${rows.length === 0
    ? html`<div class="empty">최근 ${FREQUENT_DAYS}일 동안 센서·로그 분석이 감지한 이상이 없습니다.</div>`
    : html`<ul class="fault-list">${rows.map((row) => faultBar(row, rows[0].count))}</ul>`}
  <p class="muted note">횟수 = 센서·로그 분석이 만든 점검 요청(취소 제외) + 재발생.${manualCount > 0 ? ` 직접 등록한 요청 ${formatNumber(manualCount)}건은 이상 종류가 없어 빼고 셉니다.` : ''}</p>
</section>`

// 설비 이름·현장, 막대, 횟수만. 주된 이상·마지막 일시·재발생은 마우스를 올리면 보인다
const machineTip = (m) =>
  `주된 이상: ${m.topIssue} · 마지막 ${formatDateTime(m.lastAt)} · 요청 ${m.requestCount}건 · 재발생 ${m.recurCount}회`

const machineBar = (m, max) => html`<li class="fault-row machine-row" data-machine-id="${m.machineId}" title="${machineTip(m)}">
  <div class="machine-label"><b>${m.name}</b><span class="muted">${m.siteName}</span></div>
  <div class="fault-track"><div class="fault-bar machine-bar" style="width:${barWidth(m.count, max)}"></div></div>
  <div class="fault-count"><b>${formatNumber(m.count)}회</b>${openBadge(m.openCount)}</div>
</li>`

const frequentPanel = (rows) => html`<section class="panel" data-testid="frequent-machines">
  <div class="panel-head"><h2>자주 고장 나는 설비</h2><span class="muted">최근 ${FREQUENT_DAYS}일</span></div>
  ${rows.length === 0
    ? html`<div class="empty">최근 ${FREQUENT_DAYS}일 동안 점검 요청이 없습니다.</div>`
    : html`<ul class="fault-list">${rows.map((m) => machineBar(m, rows[0].count))}</ul>`}
  <p class="muted note">횟수 = 점검 요청(취소 제외) + 같은 이상의 재발생. 줄에 마우스를 올리면 주된 이상이 보입니다.</p>
</section>`

export const inspectionDashboardPanels = ({ requests, sites, machines, now }) => html`<div class="grid-2 insp-panels">
  ${faultPanel(faultCounts({ requests, now }))}
  ${frequentPanel(frequentMachines({ requests, machines, sites, now }))}
</div>`
