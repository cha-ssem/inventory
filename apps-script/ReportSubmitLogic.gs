/**
 * 점검 보고서 제출(시트 기록·메일)의 순수 로직 (Google API를 쓰지 않음). 단위 테스트: tests/unit/reportSubmitServer.test.js
 * ReportLogic.gs의 sanitizeReportInput·sanitizeReportBody, Logic.gs의 cleanText·toCell을 함께 쓴다.
 */

var SHEET_REPORTS = 'reports'
var REPORT_COLUMNS = [
  'reportKey', 'reportId', 'version', 'title', 'period', 'from', 'to', 'sites', 'author', 'aiUsed',
  'completed', 'issue', 'open', 'urgentOpen', 'summary', 'findings', 'actions', 'nextPlan',
  'finalizedAt', 'submittedAt', 'mailTo', 'mailStatus', 'mailAt', 'contentHash',
  // 위탁운영 보고서용 (예전 탭에는 setup()이 머리글을 채운다). 점검 보고서는 kind만 쓴다.
  'kind', 'inTons', 'outTons', 'recoveryPercent', 'reductionPercent', 'uptimePercent',
]
var REPORT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
var EMAIL = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/
var MAX_RECIPIENTS = 5
var MAIL_STATUS = { SENDING: 'SENDING', SENT: 'SENT', FAILED: 'FAILED', QUOTA: 'QUOTA' }
// 다른 요청이 메일을 보내는 중이면 기다린다. 이 시간이 지나도 SENDING이면 멈춘 것으로 보고 다시 보낸다.
var SENDING_STALE_MS = 5 * 60000
var DEFAULT_SUBMIT_DAILY_LIMIT = 10
var REPORT_ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/
var BODY_KEYS = ['summary', 'findings', 'actions', 'nextPlan']

// 확정한 보고서만 받는다. 보고서 데이터는 AI 초안과 같은 규칙으로 정리하고, 문장·확정 정보를 더한다.
function sanitizeSubmission(raw) {
  var data = raw || {}
  if (typeof data.reportId !== 'string' || !REPORT_ID.test(data.reportId)) return reportFail('BAD_REQUEST', '보고서 ID가 올바르지 않습니다.')
  var version = Number(data.version)
  if (!(version >= 1 && version % 1 === 0)) return reportFail('BAD_REQUEST', '보고서 버전이 올바르지 않습니다.')
  if (typeof data.finalizedAt !== 'string' || !REPORT_ISO_TIME.test(data.finalizedAt)) return reportFail('BAD_REQUEST', '확정한 보고서만 제출할 수 있습니다.')
  var input = sanitizeReportInput(data)
  if (!input.ok) return input
  var body = sanitizeReportBody(data.body)
  if (!body.summary) return reportFail('BAD_REQUEST', '요약이 없는 보고서는 제출할 수 없습니다.')
  var value = {}
  Object.keys(input.value).forEach(function (k) {
    value[k] = input.value[k]
  })
  ;[
    ['key', data.reportId + '|' + version], ['reportId', data.reportId], ['version', version], ['author', clipText(data.author, 50)],
    ['aiUsed', data.aiUsed === true], ['finalizedAt', data.finalizedAt], ['body', body],
  ].forEach(function (pair) {
    value[pair[0]] = pair[1]
  })
  return { ok: true, value: value }
}

// 스크립트 속성 REPORT_RECIPIENTS(쉼표·줄바꿈으로 구분). 비었으면 배포한 본인 주소로만 보낸다.
// 앱이 받는 사람을 정하지 못하게 해서, 토큰이 새도 다른 사람에게 메일을 보내는 데 쓰이지 않도록 한다.
function parseRecipients(raw, fallback) {
  var list = String(raw || '').split(/[,\n;]/).map(function (s) {
    return s.trim()
  }).filter(function (s) {
    return EMAIL.test(s)
  })
  if (list.length === 0 && EMAIL.test(fallback || '')) list = [fallback]
  return list.slice(0, MAX_RECIPIENTS)
}

function reportToRow(sub, submittedAt, mailTo, mailStatus, mailAt) {
  var values = {
    reportKey: sub.key, reportId: sub.reportId, version: sub.version, title: sub.title, period: sub.period, from: sub.from, to: sub.to,
    sites: sub.siteNames.join(', '), author: sub.author, aiUsed: sub.aiUsed ? 'Y' : '',
    completed: sub.stats.completed, issue: sub.stats.issue, open: sub.stats.open, urgentOpen: sub.stats.urgentOpen,
    summary: sub.body.summary, findings: sub.body.findings, actions: sub.body.actions, nextPlan: sub.body.nextPlan,
    finalizedAt: sub.finalizedAt, submittedAt: submittedAt, mailTo: mailTo.join(', '), mailStatus: mailStatus, mailAt: mailAt || '',
    contentHash: sub.contentHash || '',
    kind: sub.kind,
  }
  if (sub.operation) {
    values.inTons = sub.operation.volumes.inTons
    values.outTons = sub.operation.volumes.outTons
    values.recoveryPercent = sub.operation.volumes.recoveryPercent
    values.reductionPercent = sub.operation.volumes.reductionPercent
    values.uptimePercent = sub.operation.uptime.uptimePercent
  }
  return REPORT_COLUMNS.map(function (col) {
    return toCell(values[col])
  })
}

function isSendingNow(row, nowMs) {
  return row.mailStatus === MAIL_STATUS.SENDING && nowMs - Date.parse(row.mailAt || '') < SENDING_STALE_MS
}

// 같은 보고서(ID·버전)를 다시 제출하면 줄을 늘리지 않는다. 메일은 아직 보내지 못했고, 다른 요청이 보내는 중이 아닐 때만 다시 보낸다.
// rows: [{ reportKey, mailStatus, mailAt }]
function planSubmission(rows, key, nowMs) {
  for (var i = 0; i < rows.length; i += 1) {
    if (rows[i].reportKey !== key) continue
    var send = rows[i].mailStatus !== MAIL_STATUS.SENT && !isSendingNow(rows[i], nowMs)
    return { append: false, rowIndex: i, sendMail: send }
  }
  return { append: true, rowIndex: null, sendMail: true }
}

// 제출 내용에 해시를 더한 새 객체 (해시는 Report.gs가 Utilities로 계산)
function withContentHash(sub, hash) {
  var value = {}
  Object.keys(sub).forEach(function (k) {
    value[k] = sub[k]
  })
  value.contentHash = hash
  return value
}

// 이미 기록한 줄과 제목·문장이 같은지 (확정 후 내용이 바뀐 채 다시 오면 메일과 시트가 달라지지 않도록 거부)
// stored: 시트 줄을 { 열 이름: 셀 값 }으로 바꾼 것. 해시가 있으면 해시로, 해시 열이 생기기 전 줄은 글자로 비교한다.
function sameSubmission(stored, sub) {
  var storedHash = fromTextCell(stored.contentHash)
  if (storedHash && sub.contentHash) return storedHash === sub.contentHash
  var same = function (col, value) {
    return fromTextCell(stored[col]) === String(value)
  }
  return same('title', sub.title) && BODY_KEYS.every(function (k) {
    return same(k, sub.body[k])
  })
}

function parseSubmitLimit(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return DEFAULT_SUBMIT_DAILY_LIMIT
  var n = Number(raw)
  if (isNaN(n)) return DEFAULT_SUBMIT_DAILY_LIMIT
  return n > 0 ? Math.floor(n) : 0
}

// 연결 토큰이 새도 메일을 대량으로 보내지 못하게 하루 제출(새 줄) 수를 제한한다
function checkSubmitQuota(usage, today, limit) {
  if (limit <= 0) return reportFail('SUBMIT_DISABLED', '관리자가 보고서 제출을 꺼 두었습니다.')
  var count = usage && usage.date === today ? Number(usage.count) || 0 : 0
  if (count >= limit) return reportFail('SUBMIT_QUOTA', '오늘 보고서 제출 한도(' + limit + '건)를 다 썼습니다. 내일 다시 하거나 관리자에게 문의하세요.')
  return { ok: true, next: { date: today, count: count + 1 } }
}

var HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

function escapeHtml(value) {
  return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (ch) {
    return HTML_ESCAPES[ch]
  })
}

function htmlText(value) {
  return escapeHtml(value).replace(/\n/g, '<br>')
}

var RESULT_LABELS = { OK: '이상 없음', ISSUE: '조치 필요', FAIL: '점검 불가' }
var PRIORITY_LABELS = { HIGH: '긴급', MID: '보통', LOW: '낮음' }
var STATUS_LABELS = { REQUESTED: '요청', ASSIGNED: '배정', IN_PROGRESS: '점검 중' }
var CELL = 'border:1px solid #ccd;padding:4px 6px;text-align:left;vertical-align:top;'

function htmlTable(headers, rows) {
  if (rows.length === 0) return '<p style="color:#666">없음</p>'
  var head = headers.map(function (h) {
    return '<th style="' + CELL + 'background:#eef4f5">' + escapeHtml(h) + '</th>'
  }).join('')
  var body = rows.map(function (cells) {
    return '<tr>' + cells.map(function (c) {
      return '<td style="' + CELL + '">' + escapeHtml(c) + '</td>'
    }).join('') + '</tr>'
  }).join('')
  return '<table style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>' + head + '</tr></thead><tbody>' + body + '</tbody></table>'
}

function htmlSection(title, inner) {
  return '<h3 style="font-size:14px;border-left:3px solid #0e7c86;padding-left:6px;margin:16px 0 6px">' + escapeHtml(title) + '</h3>' + inner
}

function reportMetaHtml(sub, submittedAt) {
  return [
    '기간: ' + sub.from + (sub.from === sub.to ? '' : ' ~ ' + sub.to),
    (sub.kind === 'OPERATION' ? '시설: ' : '현장: ') + sub.siteNames.join(', '),
    '작성: ' + (sub.author || '-') + ' · 버전 ' + sub.version + (sub.aiUsed ? ' · AI 초안 사용' : ''),
    '확정: ' + sub.finalizedAt + ' · 제출: ' + submittedAt,
  ].map(function (line) {
    return '<div>' + escapeHtml(line) + '</div>'
  }).join('')
}

function completedHtml(sub) {
  return htmlTable(['현장', '설비', '점검', '결과', '사용 부품'], sub.completed.map(function (c) {
    var parts = c.usedParts.map(function (u) {
      return u.partNo + ' ×' + u.qty
    }).join(', ')
    return [c.siteName, c.machineName, c.title, RESULT_LABELS[c.result] || c.result, parts || '-']
  }))
}

function openHtml(sub) {
  return htmlTable(['우선', '현장', '점검', '상태', '담당', '예정일'], sub.open.map(function (o) {
    return [PRIORITY_LABELS[o.priority] || o.priority, o.siteName, o.title, STATUS_LABELS[o.status] || o.status, o.assignee || '-', o.dueDate || '-']
  }))
}

function reportDocument(title, meta, sections) {
  return '<div style="font-family:sans-serif;font-size:13px;line-height:1.55;color:#111">' +
    '<h2 style="font-size:18px;border-bottom:2px solid #0e7c86;padding-bottom:6px">' + escapeHtml(title) + '</h2>' + meta + sections.join('') + '</div>'
}

function textHtml(text) {
  return '<p>' + htmlText(text) + '</p>'
}

function tons(value) {
  return value === null || value === undefined ? '-' : String(value)
}

function percentText(value) {
  return value === null || value === undefined ? '-' : value + '%'
}

function tonsTableHtml(label, table) {
  return htmlTable([label, '톤'], Object.keys(table).map(function (key) {
    return [key, tons(table[key])]
  }))
}

// 위탁운영 보고서의 물량 실적 표 (이번 달·전월)
function volumesHtml(op) {
  var v = op.volumes
  var p = op.previous
  var rows = [
    ['반입량(처리량, 톤)', tons(v.inTons), tons(p.inTons)],
    ['출하량(톤)', tons(v.outTons), tons(p.outTons)],
    ['회수 제품 출하(톤)', tons(v.recoveryTons), '-'],
    ['잔재물 반출(톤)', tons(v.residueTons), '-'],
    ['회수율', percentText(v.recoveryPercent), percentText(p.recoveryPercent)],
    ['잔재물 비율', percentText(v.residuePercent), '-'],
    ['생산량(톤)', tons(v.productionTons), '-'],
    ['제품 야적량 월초 → 월말(톤)', tons(v.stockStartTons) + ' → ' + tons(v.stockEndTons), '-'],
    ['감량률', percentText(v.reductionPercent), '-'],
  ]
  var note = v.hasCounts ? '' : '<p style="color:#666">야적량 실사 기록이 없어 감량률은 출하량만으로 계산한 추정값입니다.</p>'
  return htmlTable(['항목', op.month, op.previous.month + ' (전월)'], rows) + note
}

function uptimeHtml(op) {
  var u = op.uptime
  var summary = htmlTable(['운영 일수', '하루 가동(시간)', '계획 가동(시간)', '정지(시간)', '가동률'], [
    [String(u.operatingDays), String(u.hoursPerDay), String(u.plannedHours), String(u.downHours), percentText(u.uptimePercent)],
  ])
  var stops = htmlTable(['설비', '내용', '구분', '정지(시간)'], u.stops.map(function (s) {
    return [s.machineName, s.title, s.reason, String(s.hours)]
  }))
  return summary + '<p style="color:#666">정지 시간은 긴급·점검 불가 요청의 요청~완료 시간을 하루 가동 시간 비율로 환산했습니다.</p>' + stops
}

var OPERATION_SECTION_LABELS = { summary: '운영 개요', findings: '물량 실적 분석', actions: '설비 운영·정비', nextPlan: '특이 사항·다음 달 계획' }

function buildOperationHtml(sub, submittedAt) {
  var op = sub.operation
  var labels = OPERATION_SECTION_LABELS
  return reportDocument(sub.title, reportMetaHtml(sub, submittedAt), [
    htmlSection(labels.summary, textHtml(sub.body.summary)),
    htmlSection('물량 실적', volumesHtml(op)),
    htmlSection('제품별 출하', tonsTableHtml('제품', op.volumes.byProductTons)),
    htmlSection('성상별 반입', tonsTableHtml('성상', op.volumes.byWasteTypeTons)),
    htmlSection(labels.findings, textHtml(sub.body.findings)),
    htmlSection('설비 가동', uptimeHtml(op)),
    htmlSection('고장·정비 이력 (완료한 점검)', completedHtml(sub)),
    htmlSection(labels.actions, textHtml(sub.body.actions)),
    htmlSection('남은 점검 요청', openHtml(sub)),
    htmlSection(labels.nextPlan, textHtml(sub.body.nextPlan)),
  ])
}

// 메일 본문이자 PDF 첨부의 내용. 모든 글은 escapeHtml을 거친다.
function buildReportHtml(sub, submittedAt) {
  if (sub.kind === 'OPERATION' && sub.operation) return buildOperationHtml(sub, submittedAt)
  var s = sub.stats
  var meta = reportMetaHtml(sub, submittedAt)
  var stats = '완료 ' + s.completed + '건(이상 없음 ' + s.ok + ', 조치 필요 ' + s.issue + ', 점검 불가 ' + s.fail + ') · 새 요청 ' + s.newRequests +
    '건 · 남은 요청 ' + s.open + '건(긴급 ' + s.urgentOpen + ') · 사용 부품 ' + s.partsUsed + '개'
  return reportDocument(sub.title, meta, [
    htmlSection('요약 숫자', '<p>' + escapeHtml(stats) + '</p>'),
    htmlSection('요약', textHtml(sub.body.summary)),
    htmlSection('완료한 점검', completedHtml(sub)),
    htmlSection('주요 발견 사항', textHtml(sub.body.findings)),
    htmlSection('조치 사항', textHtml(sub.body.actions)),
    htmlSection('남은 점검 요청', openHtml(sub)),
    htmlSection('다음 계획', textHtml(sub.body.nextPlan)),
  ])
}

// 줄바꿈 같은 제어 문자는 공백으로 (메일 머리글이 깨지지 않도록)
function reportMailSubject(sub) {
  var label = sub.kind === 'OPERATION' ? REPORT_KIND_LABELS.OPERATION : REPORT_KIND_LABELS.INSPECTION
  return ('[' + label + '] ' + sub.title + ' v' + sub.version).replace(/[\u0000-\u001f\u007f]/g, ' ')
}

function reportFileName(sub) {
  return (sub.title + ' v' + sub.version).replace(/[\\/:*?"<>|]/g, '_') + '.pdf'
}
