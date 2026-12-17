import { addDays, formatDateTime, toDateKey } from '../../domain/dates.js'
import { ENTRY_KINDS, PRODUCTS } from '../../domain/ledger/constants.js'
import { formatTons } from '../../domain/ledger/entries.js'
import { ledgerCsv } from '../../domain/ledger/ledgerCsv.js'
import { contractProgress, duplicateTicketIds, stockpiles, summarize } from '../../domain/ledger/summary.js'
import { downloadFile, formValues, formatNumber, html, qs, setHtml } from '../dom.js'
import { toast } from '../feedback.js'
import { option, sectionBanner } from '../inspectionFormat.js'
import { confirmDeleteContract, openContractForm, openEntryForm, openVoidForm } from '../components/ledgerForms.js'
import { contractsPanel, ledgerKpis, stockpilePanel, totalsPanel } from '../components/ledgerPanels.js'

// 폐기물 반입·제품 출하 장부 (확장 기능)
const LIST_LIMIT = 200 // 화면에는 최근 200건까지, 전체는 CSV로

const NO_DATA = html`<section class="panel"><div class="empty">
  등록된 시설이 없습니다. <a href="#/settings">설정 → 폐기물 처리 설비 현장점검 샘플</a>에서 샘플을 불러오세요.
</div></section>`

const monthStart = (dateKey) => `${dateKey.slice(0, 8)}01`
const DAY_CHECK_MS = 60_000 // 화면을 켜 둔 채 날짜가 바뀌었는지 1분마다 본다

// 날짜가 바뀌면 기본값 그대로인 기간(이번 달 1일 ~ 오늘)을 새 날짜로 옮긴다. 사람이 고친 기간은 그대로 둔다.
const rollDefaultPeriod = (form, shownDay, today) => {
  if (form.elements.to.value === shownDay) form.elements.to.value = today
  if (form.elements.from.value === monthStart(shownDay)) form.elements.from.value = monthStart(today)
}

const filtersForm = (sites, today) => html`<form class="filters ledger-filters" onsubmit="return false">
  <div class="field"><label for="lf-from">시작일</label><input class="input" type="date" id="lf-from" name="from" value="${monthStart(today)}" /></div>
  <div class="field"><label for="lf-to">종료일</label><input class="input" type="date" id="lf-to" name="to" value="${today}" /></div>
  <div class="field"><label for="lf-site">시설</label><select class="input" id="lf-site" name="siteId">${option('', '전체 시설', '')}${sites.map((s) => option(s.siteId, s.name, ''))}</select></div>
  <div class="field"><label for="lf-kind">구분</label><select class="input" id="lf-kind" name="kind">${option('', '전체', '')}${['IN', 'OUT', 'COUNT'].map((k) => option(k, ENTRY_KINDS[k], ''))}</select></div>
</form>`

const detailOf = (e) => (e.kind === 'IN' ? e.wasteType : PRODUCTS[e.product]?.label ?? e.product)

const entryRow = (e, siteName, duplicates) => html`<tr data-entry-id="${e.id}">
  <td class="kind" data-label="구분"><span class="badge badge-${e.kind === 'IN' ? 'IN' : e.kind === 'OUT' ? 'OUT' : 'CANCEL'}">${ENTRY_KINDS[e.kind]}</span></td>
  <td class="nowrap" data-label="계근 일시">${formatDateTime(e.at)}</td>
  <td class="card-title" data-label="시설">${siteName(e.siteId)}</td>
  <td class="num" data-label="톤">${formatTons(e.kg)}</td>
  <td data-label="반입처/수요처">${e.partner ?? '-'}</td>
  <td data-label="성상/제품">${detailOf(e)}</td>
  <td class="mono ticket" data-label="계근표">${e.ticketNo || '-'}${duplicates.has(e.id) ? html` <span class="badge badge-low">계근표 중복</span>` : ''}</td>
  <td class="mono nowrap" data-label="차량">${e.vehicleNo || '-'}</td>
  <td class="act"><button type="button" class="btn btn-sm" data-action="void" data-id="${e.id}" aria-label="${formatDateTime(e.at)} ${formatTons(e.kg)}톤 기록 취소">취소</button></td>
</tr>`

const entriesTable = (list, siteName, duplicates) =>
  list.length === 0
    ? html`<div class="empty">조건에 맞는 기록이 없습니다.</div>`
    : html`<div class="table-wrap"><table class="ledger-table ledger-wrap table-cards">
        <thead><tr><th>구분</th><th>계근 일시</th><th>시설</th><th class="num">톤</th><th>반입처/수요처</th><th>성상/제품</th><th>계근표</th><th>차량</th><th><span class="sr-only">작업</span></th></tr></thead>
        <tbody>${list.slice(0, LIST_LIMIT).map((e) => entryRow(e, siteName, duplicates))}</tbody>
      </table></div>${list.length > LIST_LIMIT ? html`<p class="muted">최근 ${LIST_LIMIT}건만 보여 줍니다. 전체는 CSV로 내려받으세요.</p>` : ''}`

const filtered = (entries, f) =>
  entries
    .filter((e) => (!f.kind || e.kind === f.kind) && (!f.siteId || e.siteId === f.siteId))
    .filter((e) => {
      const day = toDateKey(e.at)
      return (!f.from || day >= f.from) && (!f.to || day <= f.to)
    })
    .sort((a, b) => b.at.localeCompare(a.at))

const layout = (sites, today) => html`${sectionBanner()}<div class="page-head">
    <h1>반입·출하 장부</h1>
    <div class="actions ledger-actions">
      <button type="button" class="btn btn-primary" data-action="new-IN">반입 기록</button>
      <button type="button" class="btn btn-primary" data-action="new-OUT">출하 기록</button>
      <button type="button" class="btn" data-action="csv">CSV 내려받기</button>
    </div>
  </div>
  <div class="ledger-empty"></div>
  <div class="ledger-main">
    <div class="kpi-slot"></div>
    <div class="ledger-panels panels-slot"></div>
    <section class="panel">
      <div class="panel-head"><h2>장부</h2><span class="muted list-count"></span></div>
      ${filtersForm(sites, today)}
      <div class="list-slot"></div>
    </section>
    <div class="totals-slot"></div>
  </div>`

// 거르기 칸은 그대로 두고 결과 칸만 다시 그린다 (입력 중 초점이 사라지지 않게)
const drawBody = (root, { sites, entries, contracts, filters, today }) => {
  const siteName = (id) => sites.find((s) => s.siteId === id)?.name ?? id
  const piles = stockpiles(entries)
  const list = filtered(entries, filters)
  setHtml(
    qs(root, '.kpi-slot'),
    ledgerKpis({
      today: summarize(entries, { from: today, to: today }),
      month: summarize(entries, { from: monthStart(today), to: today }),
      stockKg: piles.reduce((sum, p) => sum + p.kg, 0),
    }),
  )
  setHtml(qs(root, '.panels-slot'), html`${contractsPanel(contractProgress(contracts, entries))}${stockpilePanel(piles, siteName)}`)
  qs(root, '.list-count').textContent = `${formatNumber(list.length)}건`
  setHtml(qs(root, '.list-slot'), entriesTable(list, siteName, duplicateTicketIds(entries)))
  setHtml(qs(root, '.totals-slot'), totalsPanel(summarize(entries, filters)))
}

export const renderLedger = (container, { ledger, inspection }) => {
  const sites = () => inspection.getState().sites
  let shownDay = toDateKey(new Date())
  setHtml(container, layout(sites(), shownDay))
  const form = qs(container, '.ledger-filters')
  const filters = (today) => ({ ...formValues(form), from: form.elements.from.value || addDays(today, -3650) })

  const draw = () => {
    const today = toDateKey(new Date())
    if (today !== shownDay) rollDefaultPeriod(form, shownDay, today)
    shownDay = today
    const hasSites = sites().length > 0
    qs(container, '.ledger-actions').hidden = !hasSites
    qs(container, '.ledger-main').hidden = !hasSites
    setHtml(qs(container, '.ledger-empty'), hasSites ? '' : NO_DATA)
    if (hasSites) drawBody(container, { sites: sites(), entries: ledger.entries(), contracts: ledger.contracts(), filters: filters(today), today })
  }

  const actions = {
    'new-IN': () => openEntryForm({ ledger, sites: sites(), kind: 'IN' }),
    'new-OUT': () => openEntryForm({ ledger, sites: sites(), kind: 'OUT' }),
    'new-COUNT': () => openEntryForm({ ledger, sites: sites(), kind: 'COUNT' }),
    void: (id) => {
      const entry = ledger.entries().find((e) => e.id === id)
      if (entry) openVoidForm({ ledger, entry })
    },
    'contract-add': () => openContractForm({ ledger }),
    'contract-edit': (id) => openContractForm({ ledger, contract: ledger.contracts().find((c) => c.contractId === id) }),
    'contract-delete': (id) => {
      const contract = ledger.contracts().find((c) => c.contractId === id)
      if (contract) confirmDeleteContract({ ledger, contract })
    },
    csv: () => {
      const today = toDateKey(new Date())
      const list = filtered(ledger.entries(), filters(today))
      downloadFile(`반입출하장부_${today}.csv`, ledgerCsv(list, sites()), 'text/csv;charset=utf-8')
      toast(`${formatNumber(list.length)}건을 CSV로 내려받았습니다.`, 'success')
    },
  }

  container.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-action]')
    if (button) actions[button.dataset.action]?.(button.dataset.id)
  })
  form.addEventListener('input', draw)
  draw()
  const offLedger = ledger.subscribe(draw)
  const offInspection = inspection.subscribe(draw)
  const dayTimer = setInterval(() => {
    if (toDateKey(new Date()) !== shownDay) draw()
  }, DAY_CHECK_MS)
  return () => {
    clearInterval(dayTimer)
    offLedger()
    offInspection()
  }
}
