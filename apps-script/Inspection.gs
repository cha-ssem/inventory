/**
 * 현장점검(폐기물 처리 설비) 데이터 동기화: 현장·설비·점검 이벤트를 시트에 저장한다.
 * 입출고 동기화(push·pull)와 같은 연결 토큰·잠금·서식 규칙을 쓰고, 입출고 시트와 리비전은 건드리지 않는다.
 */

// _v2: 수중 로봇 시절 탭(sites·robots·insp_events)과 섞이지 않게 새 이름을 쓴다
var SHEET_SITES = 'sites_v2'
var SHEET_MACHINES = 'machines'
var SHEET_INSP_EVENTS = 'insp_events_v2'

function readSites() {
  return readRows(getSheet(SHEET_SITES, SITE_COLUMNS), SITE_COLUMNS, 0).rows.map(rowToSite)
}

function readMachines() {
  return readRows(getSheet(SHEET_MACHINES, MACHINE_COLUMNS), MACHINE_COLUMNS, 0).rows.map(rowToMachine)
}

// 중복 확인에는 ID 열만 필요하다
function readEventIds(sheet) {
  var total = Math.max(0, sheet.getLastRow() - 1)
  if (total === 0) return []
  return sheet.getRange(2, 1, total, 1).getValues().map(function (row) {
    return fromTextCell(row[0])
  })
}

function readEventIdAt(sheet, offset) {
  if (offset <= 0 || offset > sheet.getLastRow() - 1) return null
  return fromTextCell(sheet.getRange(1 + offset, 1).getValue())
}

// 새 행은 한 번에 덧붙이고(시트 API 호출을 줄임), 기존 행 고치기는 한 행씩 쓴다 (드물게 일어남)
function upsertRows(sheet, columns, upserts, toRowFn) {
  upserts.filter(function (u) { return u.rowIndex !== null }).forEach(function (u) {
    writeRows(sheet, columns, u.rowIndex + 2, [toRowFn(u.item)])
  })
  var added = upserts.filter(function (u) { return u.rowIndex === null }).map(function (u) { return toRowFn(u.item) })
  writeRows(sheet, columns, sheet.getLastRow() + 1, added)
}

function handleInspPush(req) {
  var siteSheet = getSheet(SHEET_SITES, SITE_COLUMNS)
  var machineSheet = getSheet(SHEET_MACHINES, MACHINE_COLUMNS)
  var eventSheet = getSheet(SHEET_INSP_EVENTS, EVENT_COLUMNS)
  var existing = { sites: readSites(), machines: readMachines(), eventIds: readEventIds(eventSheet) }
  var plan = planInspectionPush(existing, { sites: req.sites, machines: req.machines, events: req.events })
  var receivedAt = new Date().toISOString()

  upsertRows(siteSheet, SITE_COLUMNS, plan.siteUpserts, siteToRow)
  upsertRows(machineSheet, MACHINE_COLUMNS, plan.machineUpserts, machineToRow)
  writeRows(eventSheet, EVENT_COLUMNS, eventSheet.getLastRow() + 1, plan.appendEvents.map(function (e) {
    return eventToRow(e, receivedAt)
  }))
  return {
    ok: true, schema: INSP_SCHEMA, acceptedIds: plan.acceptedIds, duplicateIds: plan.duplicateIds, rejected: plan.rejected,
    rejectedMasters: plan.rejectedMasters, total: Math.max(0, eventSheet.getLastRow() - 1),
  }
}

// 클라이언트가 가진 이벤트 수(offset) 이후의 행만 돌려준다. 현장·설비는 작아서 늘 전부 보낸다.
function handleInspPull(req) {
  var eventSheet = getSheet(SHEET_INSP_EVENTS, EVENT_COLUMNS)
  var offset = Number(req.offset) || 0
  var full = needsFullEventPull(offset, req.lastRowId, readEventIdAt(eventSheet, offset))
  var rows = readRows(eventSheet, EVENT_COLUMNS, full ? 0 : offset)
  var valid = filterValidEvents(rows.rows.map(rowToEvent))
  var lastRowId = rows.rows.length > 0 ? fromTextCell(rows.rows[rows.rows.length - 1][0]) : readEventIdAt(eventSheet, rows.total)
  return {
    ok: true, schema: INSP_SCHEMA, full: full,
    sites: filterValidMasters(readSites(), validateIncomingSite),
    machines: filterValidMasters(readMachines(), validateIncomingMachine),
    events: valid.events, invalidCount: valid.invalidCount, total: rows.total, lastRowId: lastRowId,
  }
}

function setupInspectionSheets() {
  getSheet(SHEET_SITES, SITE_COLUMNS)
  getSheet(SHEET_MACHINES, MACHINE_COLUMNS)
  getSheet(SHEET_INSP_EVENTS, EVENT_COLUMNS)
}
