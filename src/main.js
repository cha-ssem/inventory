import faviconUrl from './assets/barcode-logo-black.png'
import { INSPECTION_STORAGE_KEY, createInspectionStore } from './data/inspectionStore.js'
import { removeLegacyKeys } from './data/legacyKeys.js'
import { REPORT_STORAGE_KEY, createReportStore, isValidReportState, normalizeReportState } from './data/reportStore.js'
import { STORAGE_KEY, createStorage, getBrowserStorageBackend } from './data/storage.js'
import { createStore } from './data/store.js'
import { isValidInspectionState, normalizeInspectionState } from './domain/inspection/validation.js'
import { createSyncClient } from './sync/client.js'
import { SYNC_KEYS, createSyncEngine } from './sync/engine.js'
import { createInspectionChannel } from './sync/inspectionChannel.js'
import { createReportChannel } from './sync/reportChannel.js'
import { createLedgerChannel } from './sync/ledgerChannel.js'
import { closeActiveModal, toast } from './ui/feedback.js'
import { renderSyncBadge } from './ui/components/syncBadge.js'
import { renderDashboard } from './ui/views/dashboard.js'
import { renderHistory } from './ui/views/historyView.js'
import { renderInspectionDetail } from './ui/views/inspectionDetail.js'
import { renderInspections } from './ui/views/inspectionsView.js'
import { renderFacilities } from './ui/views/facilitiesView.js'
import { renderLedger } from './ui/views/ledgerView.js'
import { createLedgerStore, LEDGER_STORAGE_KEY } from './data/ledgerStore.js'
import { isValidLedgerState, normalizeLedgerState } from './domain/ledger/validation.js'
import { renderLabels } from './ui/views/labelsView.js'
import { renderMonitor } from './ui/views/monitorView.js'
import { renderProcess } from './ui/views/processView.js'
import { PROCESS_TARGET_STORAGE_KEY, createProcessTargetStore, isValidTargetState, normalizeTargetState } from './data/processTargetStore.js'
import { renderReportEditor } from './ui/views/reportEditor.js'
import { renderReports } from './ui/views/reportsView.js'
import { renderOcrInbound } from './ui/views/ocrView.js'
import { renderParts } from './ui/views/partsView.js'
import { createScanView } from './ui/views/scanView.js'
import { renderSettings } from './ui/views/settingsView.js'
import { renderStock } from './ui/views/stockView.js'

// 파비콘은 HTML의 <link>로 두면 빌드 때 별도 파일로 빠지므로, 스크립트로 넣어 index.html 하나에 담는다
document.getElementById('app-icon')?.setAttribute('href', faviconUrl)

const routes = {
  '/': renderDashboard,
  '/inbound': createScanView('IN'),
  '/inbound-ocr': renderOcrInbound,
  '/outbound': createScanView('OUT'),
  '/stock': renderStock,
  '/history': renderHistory,
  '/parts': renderParts,
  '/labels': renderLabels,
  '/inspections': renderInspections,
  '/inspection': renderInspectionDetail,
  '/process': renderProcess,
  '/facilities': renderFacilities,
  '/ledger': renderLedger,
  '/monitor': renderMonitor,
  '/reports': renderReports,
  '/report': renderReportEditor,
  '/settings': renderSettings,
}

const NAV_PARENT = { '/labels': '/parts', '/inbound-ocr': '/inbound', '/inspection': '/inspections', '/report': '/reports' }

// 확장 화면(현장점검·모니터링): 강조 색을 바꿔 기존 입출고 화면과 구별한다 (styles/inspection.css)
const FACILITY_ROUTES = new Set(['/inspections', '/inspection', '/process', '/facilities', '/ledger', '/monitor', '/reports', '/report'])

const parseHash = () => {
  const [path, search = ''] = (window.location.hash.slice(1) || '/').split('?')
  return { path: routes[path] ? path : '/', query: new URLSearchParams(search) }
}

const navigate = (path) => {
  window.location.hash = `#${path}`
}

const highlightNav = (path) => {
  const active = NAV_PARENT[path] || path
  document.querySelectorAll('.app-nav a, .header-tools a[data-route]').forEach((a) => {
    a.classList.toggle('active', a.dataset.route === active)
    if (a.dataset.route === active) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  })
}

const start = () => {
  const backend = getBrowserStorageBackend()
  removeLegacyKeys(backend)
  const engineRef = {}
  const store = createStore({
    storage: createStorage(backend),
    onLocalChange: (change) => engineRef.sync?.recordLocalChange(change),
  })
  const inspection = createInspectionStore({
    storage: createStorage(backend, INSPECTION_STORAGE_KEY, isValidInspectionState, normalizeInspectionState),
    onLocalChange: (change) => engineRef.inspectionChannel?.recordLocalChange(change),
  })
  // 점검 데이터는 입출고와 같은 구글 시트 연결로, 입출고 다음에 동기화한다
  const inspectionChannel = createInspectionChannel({
    store: inspection,
    kv: backend,
    isConnected: () => Boolean(engineRef.sync?.getConfig()),
    requestSync: () => engineRef.sync?.requestSync(),
  })
  // 반입·출하 장부: 시설은 현장점검의 현장을 함께 쓰고, 같은 연결로 점검 다음에 동기화한다
  const ledger = createLedgerStore({
    storage: createStorage(backend, LEDGER_STORAGE_KEY, isValidLedgerState, normalizeLedgerState),
    getSites: () => inspection.getState().sites,
    onLocalChange: (change) => engineRef.ledgerChannel?.recordLocalChange(change),
  })
  const ledgerChannel = createLedgerChannel({
    store: ledger,
    kv: backend,
    isConnected: () => Boolean(engineRef.sync?.getConfig()),
    requestSync: () => engineRef.sync?.requestSync(),
  })
  // 공정 현황의 시설별 월 처리 목표: 시트에 올리지 않고 이 기기에만 저장한다
  const targets = createProcessTargetStore({
    storage: createStorage(backend, PROCESS_TARGET_STORAGE_KEY, isValidTargetState, normalizeTargetState),
  })
  const reports = createReportStore({
    storage: createStorage(backend, REPORT_STORAGE_KEY, isValidReportState, normalizeReportState),
    onLocalChange: (report) => engineRef.reportChannel?.recordLocalChange(report),
  })
  // 확정·제출한 보고서도 같은 연결로, 점검 다음에 동기화한다 (초안은 이 기기에만)
  const reportChannel = createReportChannel({
    store: reports,
    kv: backend,
    isConnected: () => Boolean(engineRef.sync?.getConfig()),
    requestSync: () => engineRef.sync?.requestSync(),
  })
  const sync = createSyncEngine({ store, kv: backend, createClient: (config) => createSyncClient(config), channels: [inspectionChannel, ledgerChannel, reportChannel] })
  Object.assign(engineRef, { sync, inspectionChannel, ledgerChannel, reportChannel })
  const app = document.getElementById('app')
  let cleanup = null

  const render = () => {
    closeActiveModal()
    cleanup?.()
    const { path, query } = parseHash()
    // 화면마다 새 요소를 써서 이전 화면의 이벤트가 남지 않게 한다
    const view = document.createElement('div')
    app.replaceChildren(view)
    highlightNav(path)
    document.body.dataset.section = FACILITY_ROUTES.has(path) ? 'facility' : 'inventory'
    try {
      cleanup = routes[path](view, { store, inspection, ledger, reports, targets, sync, query, navigate }) || null
    } catch (error) {
      console.error('화면을 그리지 못했습니다:', error)
      view.textContent = '화면을 표시하는 중 문제가 생겼습니다. 새로고침해 주세요.'
      cleanup = null
    }
    window.scrollTo(0, 0)
  }

  window.addEventListener('hashchange', render)
  // 다른 탭에서 저장하면 이 탭의 화면도 최신 데이터로 다시 그린다
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) store.reload()
    if (event.key === INSPECTION_STORAGE_KEY || event.key === null) inspection.reload()
    if (event.key === REPORT_STORAGE_KEY || event.key === null) reports.reload()
    if (event.key === LEDGER_STORAGE_KEY || event.key === null) ledger.reload()
    if (event.key === PROCESS_TARGET_STORAGE_KEY || event.key === null) targets.reload()
    if ([...Object.values(SYNC_KEYS), ...sync.channelKeys()].includes(event.key)) renderSyncBadge(sync.getStatus())
  })
  render()
  sync.subscribe(renderSyncBadge)
  renderSyncBadge(sync.getStatus())
  sync.start()
  if (!backend) toast('이 브라우저에서는 데이터를 저장할 수 없습니다. 창을 닫으면 내용이 사라집니다.', 'warning')
}

start()
