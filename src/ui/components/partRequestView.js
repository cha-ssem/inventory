import { PART_REQUEST_STATES, partRequestRows, safeRequestedParts } from '../../domain/inspection/partRequest.js'
import { isOpenStatus } from '../../domain/inspection/flow.js'
import { formatNumber, html } from '../dom.js'

const STATE_CLASS = { OK: 'badge-ok', SHORT: 'badge-low', INACTIVE: 'badge-CANCEL', UNKNOWN: 'badge-CANCEL' }

// 센서가 감지한 이상에 맞춰 담은 부품 출고 요청. 실제 출고는 점검 완료 때 "사용 부품"으로 한다.
export const partRequestView = (request, store) => {
  if (!isOpenStatus(request.status) || safeRequestedParts(request.requestedParts).length === 0) return ''
  const rows = partRequestRows(request.requestedParts, store.getState().parts, store.getStockMap())
  const needsCheck = rows.filter((r) => r.state !== 'OK').length
  return html`<section class="panel" data-testid="part-request">
    <div class="panel-head"><h2>부품 출고 요청</h2>${needsCheck > 0 ? html`<span class="badge badge-low">확인 필요 ${needsCheck}종</span>` : ''}</div>
    <p class="muted">감지된 이상에 맞춰 필요한 부품입니다. 점검을 완료할 때 사용 부품으로 미리 채워지고(사용 중인 부품만), 완료하면 재고에서 출고됩니다. 쓰지 않은 부품은 완료 화면에서 빼세요.</p>
    <div class="table-wrap">
      <table>
        <thead><tr><th>품번</th><th>품명</th><th class="num">요청</th><th class="num">현재고</th><th>상태</th></tr></thead>
        <tbody>
          ${rows.map(
            (r) => html`<tr data-part-no="${r.partNo}" class="${r.state === 'OK' ? '' : 'is-low'}">
              <td class="mono">${r.partNo}</td>
              <td>${r.name || '-'}</td>
              <td class="num">${formatNumber(r.qty)} ${r.unit}</td>
              <td class="num stock">${formatNumber(r.stock)}</td>
              <td><span class="badge part-state ${STATE_CLASS[r.state]}">${PART_REQUEST_STATES[r.state]}</span></td>
            </tr>`,
          )}
        </tbody>
      </table>
    </div>
  </section>`
}
