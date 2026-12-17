import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

// 시트 한 장: 2차원 배열. 1행은 머리글. getRange(row, col, rows, cols)는 1부터 센다.
// 실제 새 탭처럼 열은 26개(A~Z)이고, 그 밖을 가리키면 Apps Script처럼 오류를 낸다.
export const DEFAULT_MAX_COLUMNS = 26
const createSheet = () => {
  const cells = []
  const formats = []
  let maxRows = 1000
  let maxColumns = DEFAULT_MAX_COLUMNS
  const ensure = (r) => {
    while (cells.length < r) cells.push([])
  }
  const range = (row, col, rows = 1, cols = 1) => {
    if (col + cols - 1 > maxColumns) throw new Error('범위 좌표가 시트 크기를 벗어납니다.')
    return rangeOf(row, col, rows, cols)
  }
  const rangeOf = (row, col, rows, cols) => ({
    setValues: (values) => {
      values.forEach((line, i) => {
        ensure(row + i)
        line.forEach((v, j) => {
          cells[row - 1 + i][col - 1 + j] = v
        })
      })
      return range(row, col, rows, cols)
    },
    getValues: () =>
      Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => cells[row - 1 + i]?.[col - 1 + j] ?? '')),
    getValue: () => cells[row - 1]?.[col - 1] ?? '',
    setFontWeight: () => range(row, col, rows, cols),
    setNumberFormats: (values) => {
      values.forEach((line, i) => {
        formats[row - 1 + i] = line
      })
      return range(row, col, rows, cols)
    },
    setNumberFormat: () => range(row, col, rows, cols),
    clearContent: () => {
      for (let i = 0; i < rows; i += 1) cells[row - 1 + i] = []
    },
  })
  return {
    formats,
    getMaxColumns: () => maxColumns,
    insertColumnsAfter: (_after, count) => {
      maxColumns += count
    },
    cells,
    getRange: range,
    getLastRow: () => {
      for (let i = cells.length; i > 0; i -= 1) if ((cells[i - 1] || []).some((v) => v !== '' && v !== undefined)) return i
      return 0
    },
    getMaxRows: () => maxRows,
    insertRowsAfter: (_after, count) => {
      maxRows += count
    },
    setFrozenRows: () => {},
  }
}

// Apps Script 서버 파일(Code·Logic·Ocr·OcrLogic)을 가짜 Google 서비스 위에서 실행한다
// mail: { quota, throws, user } 메일 발송 흉내. 보낸 메일은 mails에 쌓인다.
// tryLock: (waitMs) => boolean 잠금 흉내 (기본: 늘 잡음). 호출한 대기 시간은 lockWaits에 쌓인다.
export const loadAppsScript = ({ properties = {}, fetchResponse, mail = {}, tryLock = () => true } = {}) => {
  const lockWaits = []
  const mails = []
  const sheets = {}
  const props = { ...properties }
  const fetches = []
  const logs = []
  const context = vm.createContext({
    console: { log: (...args) => logs.push(args.join(' ')), error: (...args) => logs.push(args.join(' ')) },
    JSON,
    Date,
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => props[key] ?? null,
        setProperty: (key, value) => {
          props[key] = String(value)
        },
      }),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: (waitMs) => {
          lockWaits.push(waitMs)
          return tryLock(waitMs)
        },
        releaseLock: () => {},
      }),
    },
    Utilities: {
      getUuid: () => 'uuid-1',
      formatDate: (date) => date.toISOString().slice(0, 10),
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      // Apps Script처럼 -128~127 바이트 배열을 돌려준다
      computeDigest: (algorithm, text) => [...createHash(algorithm).update(text, 'utf8').digest()].map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (content, type, name) => ({
        getAs: (as) => {
          const blob = { content, type: as, name, setName: (n) => ({ ...blob, name: n }) }
          return blob
        },
      }),
    },
    MailApp: {
      getRemainingDailyQuota: () => mail.quota ?? 100,
      sendEmail: (message) => {
        if (mail.throws) throw new Error(mail.throws)
        mails.push(message)
      },
    },
    Session: { getEffectiveUser: () => ({ getEmail: () => mail.user ?? 'owner@example.com' }) },
    SpreadsheetApp: {
      flush: () => {},
      getActiveSpreadsheet: () => ({
        getName: () => '시험 시트',
        getSheetByName: (name) => sheets[name] ?? null,
        insertSheet: (name) => {
          sheets[name] = createSheet()
          return sheets[name]
        },
      }),
    },
    UrlFetchApp: {
      fetch: (url, options) => {
        fetches.push({ url, options })
        const { status, body, throws } = fetchResponse(JSON.parse(options.payload))
        if (throws) throw new Error(throws)
        return { getResponseCode: () => status, getContentText: () => (typeof body === 'string' ? body : JSON.stringify(body)) }
      },
    },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (text) => ({ setMimeType: () => ({ text }) }),
    },
  })
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), '../../apps-script')
  for (const file of ['Logic.gs', 'OcrLogic.gs', 'InspectionLogic.gs', 'LedgerLogic.gs', 'ReportLogic.gs', 'ReportSubmitLogic.gs', 'ReportSyncLogic.gs', 'Code.gs', 'Ocr.gs', 'Inspection.gs', 'Ledger.gs', 'Report.gs', 'ReportSync.gs']) {
    vm.runInContext(readFileSync(resolve(dir, file), 'utf-8'), context)
  }
  const post = (body) => JSON.parse(context.doPost({ postData: { contents: JSON.stringify(body) } }).text)
  return { context, sheets, props, fetches, logs, post, mails, lockWaits }
}
