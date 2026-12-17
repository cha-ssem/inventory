/**
 * 반입·출하 장부의 판단 로직 (시트를 만지지 않아 단위 테스트로 확인한다).
 * 기기에서 받을 때(저장)는 엄격하게, 시트에서 기기로 돌려줄 때(forRead)는 길이·무게 한도를 보지 않는다.
 * Logic.gs의 cleanText·toCell·fromTextCell·fromNumberCell·LIMITS, InspectionLogic.gs의 SITE_ID·ISO_TIME·isValidEventId·planMasters를 함께 쓴다.
 * 한도와 제품 목록은 src/domain/ledger/constants.js와 같게 맞춘다.
 */

// 앱(src/sync/ledgerChannel.js의 LEDGER_SCHEMA)과 같은 데이터 형식 번호
var LEDGER_SCHEMA = 1
var LEDGER_LIMITS = {
  maxKgPerLoad: 60000, maxKgPerCount: 100000000, maxTicket: 30, maxVehicle: 15, maxPartner: 50,
  maxWasteType: 30, maxMemo: 200, maxName: 50, maxReason: 200, maxContractTons: 10000000,
}
var LEDGER_PRODUCTS = { SRF: true, PYRO: true, METAL: true, PLASTIC: true, RESIDUE: false } // true: 계약할 수 있는 회수 제품
var LEDGER_KIND_FIELDS = {
  IN: ['siteId', 'kg', 'ticketNo', 'vehicleNo', 'partner', 'wasteType', 'memo'],
  OUT: ['siteId', 'kg', 'ticketNo', 'vehicleNo', 'partner', 'product', 'memo'],
  COUNT: ['siteId', 'product', 'kg', 'memo'],
  VOID: ['targetId', 'reason'],
}
var LEDGER_TEXT_FIELDS = ['ticketNo', 'vehicleNo', 'partner', 'wasteType', 'product', 'memo', 'targetId', 'reason']
var LEDGER_TEXT_MAX = {
  ticketNo: LEDGER_LIMITS.maxTicket, vehicleNo: LEDGER_LIMITS.maxVehicle, partner: LEDGER_LIMITS.maxPartner,
  wasteType: LEDGER_LIMITS.maxWasteType, memo: LEDGER_LIMITS.maxMemo, reason: LEDGER_LIMITS.maxReason,
}
// 시트 열 (사람이 읽을 수 있게 칸을 나눈다). 구분마다 쓰지 않는 칸은 비워 둔다.
var LEDGER_COLUMNS = ['id', 'kind', 'at', 'siteId', 'kg', 'product', 'partner', 'wasteType', 'ticketNo', 'vehicleNo', 'memo', 'targetId', 'reason', 'actor', 'recordedAt', 'receivedAt']
var CONTRACT_COLUMNS = ['contractId', 'partner', 'product', 'year', 'targetTons', 'deleted', 'updatedAt']

// 'toString'·'constructor' 같은 객체 기본 속성 이름이 구분·제품·ID로 통과하지 않게 자기 속성만 본다
function ledgerHas(map, key) {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(map, key)
}

// ID는 중복 확인에 객체 키로 쓰므로 객체 기본 속성 이름은 받지 않는다
function isLedgerId(value) {
  return isValidEventId(value) && !(value in Object.prototype)
}

function isLedgerKg(kind, kg, forRead) {
  if (typeof kg !== 'number' || isNaN(kg) || kg % 1 !== 0 || kg < 0) return false
  if (forRead) return true
  if (kind === 'COUNT') return kg <= LEDGER_LIMITS.maxKgPerCount
  return kg > 0 && kg <= LEDGER_LIMITS.maxKgPerLoad
}

// 구분마다 꼭 있어야 하는 값 (돌려줄 때도 확인한다: 앱의 isValidLedgerEvent와 같은 기준)
function ledgerRequiredCheck(v) {
  if (v.kind === 'VOID') return isLedgerId(v.targetId) || '취소할 기록이 없습니다.'
  if (!SITE_ID.test(v.siteId)) return '시설 ID 형식이 올바르지 않습니다.'
  if (v.kind !== 'IN' && !ledgerHas(LEDGER_PRODUCTS, v.product)) return '알 수 없는 제품입니다.'
  return true
}

// 저장할 때만 보는 값: 입력 칸 필수 항목과 길이
function ledgerWriteCheck(v) {
  if (v.kind === 'VOID' && !v.reason) return '취소 사유가 없습니다.'
  if ((v.kind === 'IN' || v.kind === 'OUT') && !v.partner) return '반입처·수요처가 없습니다.'
  if (v.kind === 'IN' && !v.wasteType) return '성상이 없습니다.'
  var tooLong = Object.keys(LEDGER_TEXT_MAX).filter(function (f) {
    return typeof v[f] === 'string' && v[f].length > LEDGER_TEXT_MAX[f]
  })
  if (tooLong.length > 0 || v.actor.length > LEDGER_LIMITS.maxName) return '글자 수가 너무 깁니다.'
  return true
}

function validateLedgerEvent(e, forRead) {
  if (!e || typeof e !== 'object') return { ok: false, reason: '기록이 없습니다.' }
  if (!isLedgerId(e.id)) return { ok: false, reason: 'ID 형식이 올바르지 않습니다.' }
  if (!ledgerHas(LEDGER_KIND_FIELDS, e.kind)) return { ok: false, reason: '알 수 없는 구분입니다.' }
  var fields = LEDGER_KIND_FIELDS[e.kind]
  if (typeof e.at !== 'string' || !ISO_TIME.test(e.at)) return { ok: false, reason: '일시가 올바르지 않습니다.' }
  var value = { id: e.id, kind: e.kind, at: e.at, recordedAt: ISO_TIME.test(String(e.recordedAt)) ? e.recordedAt : e.at, actor: cleanText(e.actor) }
  fields.forEach(function (f) {
    value[f] = f === 'kg' ? e.kg : cleanText(e[f])
  })
  if (fields.indexOf('kg') >= 0 && !isLedgerKg(e.kind, e.kg, forRead)) return { ok: false, reason: '무게가 올바르지 않습니다.' }
  var required = ledgerRequiredCheck(value)
  if (required !== true) return { ok: false, reason: required }
  var written = forRead ? true : ledgerWriteCheck(value)
  if (written !== true) return { ok: false, reason: written }
  return { ok: true, value: value }
}

// forRead: 시트에서 기기로 돌려줄 때(true)는 길이·물량 상한을 보지 않는다 (손으로 고친 행 때문에 계약이 사라지지 않게)
function validateLedgerContract(c, forRead) {
  if (!c || typeof c !== 'object') return { ok: false, reason: '계약이 없습니다.' }
  var value = {
    contractId: cleanText(c.contractId), partner: cleanText(c.partner), product: cleanText(c.product),
    year: c.year, targetTons: c.targetTons, updatedAt: c.updatedAt, deleted: c.deleted === true,
  }
  if (!isLedgerId(value.contractId)) return { ok: false, reason: '계약 ID 형식이 올바르지 않습니다.' }
  if (!value.partner || (!forRead && value.partner.length > LEDGER_LIMITS.maxPartner)) return { ok: false, reason: '수요처가 없거나 너무 깁니다.' }
  if (!ledgerHas(LEDGER_PRODUCTS, value.product) || LEDGER_PRODUCTS[value.product] !== true) return { ok: false, reason: '계약할 수 없는 제품입니다.' }
  if (typeof value.year !== 'number' || value.year % 1 !== 0 || value.year < 2000 || value.year > 2100) return { ok: false, reason: '연도가 올바르지 않습니다.' }
  var tons = value.targetTons
  if (typeof tons !== 'number' || tons % 1 !== 0 || tons <= 0 || (!forRead && tons > LEDGER_LIMITS.maxContractTons)) return { ok: false, reason: '계약 물량이 올바르지 않습니다.' }
  if (typeof value.updatedAt !== 'string' || !ISO_TIME.test(value.updatedAt)) return { ok: false, reason: '수정 일시가 올바르지 않습니다.' }
  return { ok: true, value: value }
}

// 기록은 지우지 않고 추가만 하므로, 처음 보는 ID만 덧붙인다
function planLedgerEvents(existingIds, incoming) {
  var seen = {}
  existingIds.forEach(function (id) {
    seen[id] = true
  })
  var plan = { append: [], acceptedIds: [], duplicateIds: [], rejected: [] }
  incoming.forEach(function (raw) {
    var result = validateLedgerEvent(raw)
    if (!result.ok) return plan.rejected.push({ id: raw && raw.id, reason: result.reason })
    if (seen[result.value.id]) return plan.duplicateIds.push(result.value.id)
    seen[result.value.id] = true
    plan.append.push(result.value)
    plan.acceptedIds.push(result.value.id)
  })
  return plan
}

function planLedgerPush(existing, incoming) {
  var events = incoming.events || []
  var contracts = incoming.contracts || []
  if (!Array.isArray(events) || !Array.isArray(contracts)) throw new Error('보낸 목록의 형식이 올바르지 않습니다.')
  if (events.length > LIMITS.maxBatch || contracts.length > LIMITS.maxBatch) throw new Error('한 번에 ' + LIMITS.maxBatch + '건까지만 보낼 수 있습니다.')
  var eventPlan = planLedgerEvents(existing.eventIds, events)
  var contractPlan = planMasters(existing.contracts, contracts, 'contractId', validateLedgerContract)
  return {
    appendEvents: eventPlan.append, acceptedIds: eventPlan.acceptedIds, duplicateIds: eventPlan.duplicateIds, rejected: eventPlan.rejected,
    contractUpserts: contractPlan.upserts, rejectedContracts: contractPlan.rejected,
  }
}

function ledgerEventToRow(event, receivedAt) {
  return LEDGER_COLUMNS.map(function (col) {
    if (col === 'receivedAt') return receivedAt
    return toCell(event[col])
  })
}

function rowToLedgerEvent(row) {
  var get = function (col) {
    return row[LEDGER_COLUMNS.indexOf(col)]
  }
  var kind = fromTextCell(get('kind'))
  var event = { id: fromTextCell(get('id')), kind: kind, at: fromTextCell(get('at')), recordedAt: fromTextCell(get('recordedAt')), actor: fromTextCell(get('actor')) }
  var fields = ledgerHas(LEDGER_KIND_FIELDS, kind) ? LEDGER_KIND_FIELDS[kind] : []
  fields.forEach(function (f) {
    event[f] = f === 'kg' ? readLedgerKg(get('kg')) : fromTextCell(get(f))
  })
  return event
}

// 빈 칸은 0kg이 아니라 형식 오류(NaN)로 읽는다
function readLedgerKg(cell) {
  return cell === '' || cell === null || cell === undefined ? NaN : fromNumberCell(cell)
}

function ledgerContractToRow(contract) {
  return CONTRACT_COLUMNS.map(function (col) {
    return col === 'deleted' ? (contract.deleted ? 'TRUE' : 'FALSE') : toCell(contract[col])
  })
}

function rowToLedgerContract(row) {
  var get = function (col) {
    return row[CONTRACT_COLUMNS.indexOf(col)]
  }
  return {
    contractId: fromTextCell(get('contractId')), partner: fromTextCell(get('partner')), product: fromTextCell(get('product')),
    year: fromNumberCell(get('year')), targetTons: fromNumberCell(get('targetTons')), updatedAt: fromTextCell(get('updatedAt')),
    deleted: get('deleted') === true || String(get('deleted')).toUpperCase() === 'TRUE',
  }
}

// 사람이 시트를 고쳐 형식이 깨진 행이나, 복사해서 ID가 겹친 행은 보내지 않고 개수만 알린다
function filterValidLedgerEvents(events) {
  var valid = []
  var seen = {}
  var invalidCount = 0
  events.forEach(function (event) {
    var result = validateLedgerEvent(event, true)
    if (result.ok && !seen[result.value.id]) {
      seen[result.value.id] = true
      valid.push(result.value)
    } else {
      invalidCount += 1
    }
  })
  return { events: valid, invalidCount: invalidCount }
}
