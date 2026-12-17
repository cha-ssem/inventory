/**
 * 반입·출하 장부 동기화: 반입·출하·야적량 실사·취소 기록과 공급계약을 시트에 저장한다.
 * 입출고·현장점검과 같은 연결 토큰·잠금·서식 규칙을 쓰고, 다른 탭은 건드리지 않는다. 판단은 LedgerLogic.gs.
 */

var SHEET_LEDGER = 'ledger_v1'
var SHEET_CONTRACTS = 'contracts_v1'

function readLedgerContracts() {
  return readRows(getSheet(SHEET_CONTRACTS, CONTRACT_COLUMNS), CONTRACT_COLUMNS, 0).rows.map(rowToLedgerContract)
}

function handleLedgerPush(req) {
  var ledgerSheet = getSheet(SHEET_LEDGER, LEDGER_COLUMNS)
  var contractSheet = getSheet(SHEET_CONTRACTS, CONTRACT_COLUMNS)
  var existing = { eventIds: readEventIds(ledgerSheet), contracts: readLedgerContracts() }
  var plan = planLedgerPush(existing, { events: req.events, contracts: req.contracts })
  var receivedAt = new Date().toISOString()

  upsertRows(contractSheet, CONTRACT_COLUMNS, plan.contractUpserts, ledgerContractToRow)
  writeRows(ledgerSheet, LEDGER_COLUMNS, ledgerSheet.getLastRow() + 1, plan.appendEvents.map(function (e) {
    return ledgerEventToRow(e, receivedAt)
  }))
  return {
    ok: true, schema: LEDGER_SCHEMA, acceptedIds: plan.acceptedIds, duplicateIds: plan.duplicateIds, rejected: plan.rejected,
    rejectedContracts: plan.rejectedContracts, total: Math.max(0, ledgerSheet.getLastRow() - 1),
  }
}

// 기기가 가진 기록 수(offset) 이후의 행만 돌려준다. 계약은 작아서 늘 전부 보낸다(지운 표시 포함).
function handleLedgerPull(req) {
  var ledgerSheet = getSheet(SHEET_LEDGER, LEDGER_COLUMNS)
  var offset = Number(req.offset) || 0
  var full = needsFullEventPull(offset, req.lastRowId, readEventIdAt(ledgerSheet, offset))
  var rows = readRows(ledgerSheet, LEDGER_COLUMNS, full ? 0 : offset)
  var valid = filterValidLedgerEvents(rows.rows.map(rowToLedgerEvent))
  var lastRowId = rows.rows.length > 0 ? fromTextCell(rows.rows[rows.rows.length - 1][0]) : readEventIdAt(ledgerSheet, rows.total)
  return {
    ok: true, schema: LEDGER_SCHEMA, full: full,
    contracts: readLedgerContracts().filter(function (c) {
      return validateLedgerContract(c, true).ok
    }),
    events: valid.events, invalidCount: valid.invalidCount, total: rows.total, lastRowId: lastRowId,
  }
}

function setupLedgerSheets() {
  getSheet(SHEET_LEDGER, LEDGER_COLUMNS)
  getSheet(SHEET_CONTRACTS, CONTRACT_COLUMNS)
}
