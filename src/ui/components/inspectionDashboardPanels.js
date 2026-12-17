import { FAULT_DAYS, faultCounts } from '../../domain/inspection/dashboardPanels.js'
import { weeklyFlow } from '../../domain/inspection/weeklyFlow.js'
import { weeklyPanel } from './inspectionWeeklyPanel.js'
import { formatNumber, html } from '../dom.js'

// 현장점검 대시보드의 위 카드 아래 두 칸: 이상 종류별 건수 · 최근 7일 점검 요청·완료
// (입출고 대시보드의 「안전재고 미달 품목」「최근 7일 입출고」 자리)

const MACHINE_SHOWN = 2

const pctOf = (n, max) => `${Math.round((n / max) * 100)}%`

const openBadge = (openCount) =>
  openCount > 0 ? html` <span class="badge badge-low" title="열린 요청">열린 ${formatNumber(openCount)}</span>` : ''

// 많이 난 설비 2대까지 「건조기 1호기 ×3 · 파쇄기 1호기 ×1」, 나머지는 「외 N대」
const machineLine = (machines) => {
  const shown = machines.slice(0, MACHINE_SHOWN).map((m) => `${m.name} ×${m.count}`).join(' · ')
  const rest = machines.length - MACHINE_SHOWN
  return rest > 0 ? `${shown} 외 ${rest}대` : shown
}

// 줄 전체가 단추: 누르면 아래 목록을 이 이상으로 거른다 (다시 누르면 풂)
const faultBar = (row, max, selected) => html`<li><button type="button" class="fault-row" data-rule-id="${row.ruleId}" aria-pressed="${selected ? 'true' : 'false'}" title="요청 ${row.requestCount}건 · 재발생 ${row.recurCount}회 · 누르면 아래 목록을 이 이상으로 거릅니다">
  <span class="fault-label">
    <span class="fault-name"><span class="fault-dot pr-${row.priority}" aria-hidden="true"></span>${row.label}</span>
    <span class="fault-machines">${machineLine(row.machines)}</span>
  </span>
  <span class="fault-track"><span class="fault-bar req${row.recurCount === 0 ? ' only' : ''} pr-${row.priority}" style="width:${pctOf(row.requestCount, max)}"></span>${row.recurCount > 0 ? html`<span class="fault-bar recur pr-${row.priority}" style="width:${pctOf(row.recurCount, max)}"></span>` : ''}</span>
  <span class="fault-count"><b>${formatNumber(row.count)}회</b>${openBadge(row.openCount)}</span>
</button></li>`

const faultPanel = ({ rows, manualCount }, selectedRuleId) => html`<section class="panel" data-testid="fault-counts">
  <div class="panel-head"><h2>이상 종류별 건수</h2><span class="muted">최근 ${FAULT_DAYS}일</span></div>
  ${rows.length === 0
    ? html`<div class="empty">최근 ${FAULT_DAYS}일 동안 센서·로그 분석이 감지한 이상이 없습니다.</div>`
    : html`<ul class="fault-list">${rows.map((row) => faultBar(row, rows[0].count, row.ruleId === selectedRuleId))}</ul>
      <div class="legend"><span><i class="lg-fault"></i>요청</span><span><i class="lg-fault recur"></i>재발생(같은 이상이 다시 감지됨)</span><span class="lg-open-badge"><span class="badge badge-low">열린 N</span> 아직 완료·취소되지 않은 요청 N건</span></div>`}
  <p class="muted note">줄을 누르면 아래 목록에 그 이상의 요청만 보입니다. 횟수 = 센서·로그 분석이 만든 점검 요청(취소 제외) + 재발생.${manualCount > 0 ? ` 직접 등록한 요청 ${formatNumber(manualCount)}건은 이상 종류가 없어 빼고 셉니다.` : ''}</p>
</section>`

export const inspectionDashboardPanels = ({ requests, machines, now, selectedRuleId = '' }) => html`<div class="grid-2 insp-panels">
  ${faultPanel(faultCounts({ requests, machines, now }), selectedRuleId)}
  ${weeklyPanel(weeklyFlow({ requests, now }))}
</div>`
