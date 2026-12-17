import { FAULT_DAYS, faultCounts } from '../../domain/inspection/dashboardPanels.js'
import { weeklyFlow } from '../../domain/inspection/weeklyFlow.js'
import { weeklyPanel } from './inspectionWeeklyPanel.js'
import { formatNumber, html } from '../dom.js'

// 현장점검 대시보드의 위 카드 아래 두 칸: 이상 종류별 건수 · 최근 7일 점검 요청·완료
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
  <div class="panel-head"><h2>이상 종류별 건수</h2><span class="muted">최근 ${FAULT_DAYS}일</span></div>
  ${rows.length === 0
    ? html`<div class="empty">최근 ${FAULT_DAYS}일 동안 센서·로그 분석이 감지한 이상이 없습니다.</div>`
    : html`<ul class="fault-list">${rows.map((row) => faultBar(row, rows[0].count))}</ul>`}
  <p class="muted note">횟수 = 센서·로그 분석이 만든 점검 요청(취소 제외) + 재발생.${manualCount > 0 ? ` 직접 등록한 요청 ${formatNumber(manualCount)}건은 이상 종류가 없어 빼고 셉니다.` : ''}</p>
</section>`

export const inspectionDashboardPanels = ({ requests, now }) => html`<div class="grid-2 insp-panels">
  ${faultPanel(faultCounts({ requests, now }))}
  ${weeklyPanel(weeklyFlow({ requests, now }))}
</div>`
