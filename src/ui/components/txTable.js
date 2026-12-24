import { formatDateTime } from '../../domain/dates.js'
import { TX_LABELS } from '../../domain/transactions.js'
import { formatNumber, html } from '../dom.js'
import { partNoLabel } from '../partTag.js'

// 입출고 기록 표 (이력·대시보드). 메모 칸은 남는 폭만 쓰고 넘치면 「…」로 줄인다. 메모를 누르면 펼쳐 전체를 보여 준다.
// 휴대폰(720px 이하)에서는 기록마다 카드 (components.css의 table-cards)

export const typeBadge = (type) => html`<span class="badge badge-${type}">${TX_LABELS[type] || type}</span>`

const statusCell = (row, showCancel) => {
  if (row.type === 'CANCEL') return html`<span class="muted">원 기록 취소</span>`
  if (row.cancelled) return html`<span class="badge badge-CANCEL">취소됨</span>`
  return showCancel ? html`<button type="button" class="btn btn-sm" data-cancel="${row.id}">취소</button>` : ''
}

const memoCell = (memo) =>
  memo
    ? html`<button type="button" class="tx-memo" data-memo-toggle aria-expanded="false" title="눌러서 메모 전체 보기">${memo}</button>`
    : ''

const rowHtml = (row, showCancel) => html`
  <tr class="${row.cancelled ? 'is-cancelled' : ''}">
    <td data-label="일시">${formatDateTime(row.createdAt)}</td>
    <td data-label="구분">${typeBadge(row.type)}</td>
    <td data-label="품번" class="mono">${partNoLabel(row.partNo)}</td>
    <td data-label="품명" class="card-title">${row.partName}</td>
    <td data-label="수량" class="num qty">${formatNumber(row.qty)}</td>
    <td data-label="거래처·사용처">${row.partner}</td>
    <td data-label="작업자">${row.worker}</td>
    <td data-label="메모" class="tx-memo-cell">${memoCell(row.memo)}</td>
    <td data-label="상태">${statusCell(row, showCancel)}</td>
  </tr>
`

export const txTable = (rows, { showCancel = false, emptyText = '기록이 없습니다.' } = {}) =>
  rows.length === 0
    ? html`<div class="empty">${emptyText}</div>`
    : html`<div class="table-wrap">
        <table class="tx-table table-cards">
          <thead>
            <tr>
              <th>일시</th>
              <th>구분</th>
              <th>품번</th>
              <th>품명</th>
              <th class="num">수량</th>
              <th>거래처·사용처</th>
              <th>작업자</th>
              <th class="tx-memo-cell">메모</th>
              <th>상태</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((row) => rowHtml(row, showCancel))}
          </tbody>
        </table>
      </div>`

// 메모 펼치기·접기. 표를 다시 그려도 되도록 표를 담는 요소(container)에 한 번만 붙인다.
export const bindMemoToggle = (container) => {
  const onClick = (event) => {
    const button = event.target.closest('[data-memo-toggle]')
    if (!button || !container.contains(button)) return
    const open = button.getAttribute('aria-expanded') !== 'true'
    button.setAttribute('aria-expanded', String(open))
    button.title = open ? '눌러서 메모 접기' : '눌러서 메모 전체 보기'
  }
  container.addEventListener('click', onClick)
  return () => container.removeEventListener('click', onClick)
}

