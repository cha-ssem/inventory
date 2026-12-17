import { fromLocalInput, toLocalInput } from '../../domain/dates.js'
import { DEFAULT_WASTE_TYPES, LEDGER_LIMITS, PRODUCTS } from '../../domain/ledger/constants.js'
import { formatTons } from '../../domain/ledger/entries.js'
import { html } from '../dom.js'
import { confirmDialog, notifyResult } from '../feedback.js'
import { option, rememberedInspector } from '../inspectionFormat.js'
import { openFormModal } from './inspectionForms.js'

// 반입·출하 장부의 입력 창: 반입 / 출하 / 야적량 실사, 기록 취소, 공급계약

const TITLES = { IN: '반입 기록', OUT: '출하 기록', COUNT: '야적량 실사' }

const field = (id, label, input) => html`<div class="field"><label for="${id}">${label}</label>${input}</div>`

const siteSelect = (sites, selected) =>
  field('lg-site', '시설 *', html`<select class="input" id="lg-site" name="siteId">${sites.map((s) => option(s.siteId, s.name, selected))}</select>`)

const productSelect = (selected, { recoveryOnly = false } = {}) =>
  field(
    'lg-product',
    '제품 *',
    html`<select class="input" id="lg-product" name="product">${Object.entries(PRODUCTS)
      .filter(([, p]) => !recoveryOnly || p.recovery)
      .map(([k, p]) => option(k, p.label, selected))}</select>`,
  )

const textInput = (id, name, max, { value = '', placeholder = '', list = '', inputmode = '' } = {}) =>
  html`<input class="input" id="${id}" name="${name}" maxlength="${max}" value="${value}" placeholder="${placeholder}" ${list ? html`list="${list}"` : ''} ${inputmode ? html`inputmode="${inputmode}"` : ''} />`

// 지금까지 쓴 값을 입력 제안으로 (반입처·수요처·성상)
const suggestions = (id, values) => html`<datalist id="${id}">${[...new Set(values)].filter(Boolean).map((v) => html`<option value="${v}"></option>`)}</datalist>`

const loadFields = (kind, entries) => {
  const partnerLabel = kind === 'IN' ? '반입처 *' : '수요처 *'
  const partners = entries.filter((e) => e.kind === kind).map((e) => e.partner)
  return html`${field('lg-partner', partnerLabel, textInput('lg-partner', 'partner', LEDGER_LIMITS.maxPartner, { list: 'lg-partners', placeholder: kind === 'IN' ? '예: 한빛군청' : '예: A시멘트' }))}
    ${suggestions('lg-partners', partners)}
    ${kind === 'IN'
      ? html`${field('lg-waste', '성상 *', textInput('lg-waste', 'wasteType', LEDGER_LIMITS.maxWasteType, { list: 'lg-wastes', placeholder: '예: 폐비닐' }))}
          ${suggestions('lg-wastes', [...DEFAULT_WASTE_TYPES, ...entries.filter((e) => e.kind === 'IN').map((e) => e.wasteType)])}`
      : productSelect('SRF')}
    <div class="grid-2 compact">
      ${field('lg-ticket', '계근표 번호', textInput('lg-ticket', 'ticketNo', LEDGER_LIMITS.maxTicket))}
      ${field('lg-vehicle', '차량번호', textInput('lg-vehicle', 'vehicleNo', LEDGER_LIMITS.maxVehicle, { placeholder: '예: 12가3456' }))}
    </div>`
}

// kind: IN | OUT | COUNT
export const openEntryForm = ({ ledger, sites, kind, onDone }) => {
  const usable = sites.filter((s) => s.active !== false)
  const weightLabel = kind === 'COUNT' ? '야적량(톤) *' : '무게(톤) *'
  openFormModal({
    title: TITLES[kind],
    content: html`<input type="hidden" name="kind" value="${kind}" />
      ${siteSelect(usable, usable[0]?.siteId)}
      <div class="grid-2 compact">
        ${field('lg-at', kind === 'COUNT' ? '실사 일시 *' : '계근 일시 *', html`<input class="input" type="datetime-local" id="lg-at" name="atLocal" value="${toLocalInput(new Date())}" />`)}
        ${field('lg-tons', weightLabel, textInput('lg-tons', 'tons', 12, { inputmode: 'decimal', placeholder: '예: 12.34' }))}
      </div>
      ${kind === 'COUNT' ? productSelect('SRF') : loadFields(kind, ledger.entries())}
      ${field('lg-memo', '메모', textInput('lg-memo', 'memo', LEDGER_LIMITS.maxMemo))}
      ${field('lg-actor', '기록자', textInput('lg-actor', 'actor', LEDGER_LIMITS.maxName, { value: rememberedInspector() }))}
      <div class="form-actions"><button type="button" class="btn" data-dismiss>닫기</button><button type="submit" class="btn btn-primary">저장</button></div>`,
    save: (values) => ledger.addEntry({ ...values, at: fromLocalInput(values.atLocal) }, values.actor),
    successMessage: `${TITLES[kind]}을 저장했습니다.`,
    onDone,
  })
}

export const openVoidForm = ({ ledger, entry, onDone }) =>
  openFormModal({
    title: '기록 취소',
    content: html`<p>${entry.partner ?? ''} ${formatTons(entry.kg)}톤 기록을 취소합니다. 기록은 지우지 않고 취소 표시를 남겨 집계에서만 뺍니다.</p>
      ${field('lg-reason', '취소 사유 *', textInput('lg-reason', 'reason', LEDGER_LIMITS.maxReason, { placeholder: '예: 중복 입력' }))}
      ${field('lg-void-actor', '기록자', textInput('lg-void-actor', 'actor', LEDGER_LIMITS.maxName, { value: rememberedInspector() }))}
      <div class="form-actions"><button type="button" class="btn" data-dismiss>닫기</button><button type="submit" class="btn btn-danger">기록 취소</button></div>`,
    save: (values) => ledger.voidEntry(entry.id, values.reason, values.actor),
    successMessage: '기록을 취소했습니다.',
    onDone,
  })

export const openContractForm = ({ ledger, contract, onDone }) =>
  openFormModal({
    title: contract ? '공급계약 고치기' : '공급계약 추가',
    content: html`${field('lg-c-partner', '수요처 *', textInput('lg-c-partner', 'partner', LEDGER_LIMITS.maxPartner, { value: contract?.partner ?? '', placeholder: '예: A시멘트' }))}
      ${productSelect(contract?.product ?? 'SRF', { recoveryOnly: true })}
      <div class="grid-2 compact">
        ${field('lg-c-year', '연도 *', textInput('lg-c-year', 'year', 4, { value: String(contract?.year ?? new Date().getFullYear()), inputmode: 'numeric' }))}
        ${field('lg-c-target', '계약 물량(톤) *', textInput('lg-c-target', 'targetTons', 9, { value: contract ? String(contract.targetTons) : '', inputmode: 'numeric', placeholder: '예: 100000' }))}
      </div>
      <div class="form-actions"><button type="button" class="btn" data-dismiss>닫기</button><button type="submit" class="btn btn-primary">저장</button></div>`,
    save: (values) => ledger.saveContract(values, contract?.contractId),
    successMessage: '공급계약을 저장했습니다.',
    onDone,
  })

export const confirmDeleteContract = async ({ ledger, contract }) => {
  const ok = await confirmDialog({ title: '공급계약 삭제', message: `${contract.partner} ${contract.year}년 계약을 삭제할까요?`, confirmLabel: '삭제', danger: true })
  if (ok) notifyResult(ledger.deleteContract(contract.contractId), '공급계약을 삭제했습니다.')
}
