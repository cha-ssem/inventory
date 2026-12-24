import { generateMachineStock } from '../../data/inspectionSample.js'
import { formatNumber, html, qs, setHtml } from '../dom.js'
import { confirmDialog, notifyResult } from '../feedback.js'
import { sectionTag } from '../inspectionFormat.js'

const summary = ({ sites, machines, events }) => {
  const requests = new Set(events.map((e) => e.requestId)).size
  return `현장 ${formatNumber(sites.length)}곳 · 설비 ${formatNumber(machines.length)}대 · 점검 요청 ${formatNumber(requests)}건`
}

// 설정 화면의 "폐기물 처리 설비 현장점검 샘플" 칸. 입출고 데이터는 바꾸지 않고 설비 부품만 더한다.
export const mountInspectionSamplePanel = (slot, { store, inspection, ledger, targets, connected }) => {
  setHtml(
    slot,
    html`<div class="panel-head"><h2>폐기물 처리 설비 현장점검 샘플</h2>${sectionTag()}</div>
      <p>
        폐기물 처리 시설·현장 8곳, 설비 6대(파쇄기·선별기·건조기·자력 선별기), 최근 2주 점검 기록과 최근 60일 반입·출하 장부(구글 시트에 연결되지 않았을 때만)를 불러옵니다. 설비 부품 13종과 그 재고는 지금 입출고 데이터에
        <strong>더하기만</strong> 합니다 (이미 있는 부품은 그대로).
      </p>
      <p data-testid="inspection-summary"></p>
      <div class="form-actions" style="justify-content:flex-start">
        <button type="button" class="btn btn-primary" data-action="inspection-sample">현장점검 샘플 불러오기</button>
        <button type="button" class="btn btn-danger" data-action="inspection-reset">점검 데이터 지우기</button>
        <button type="button" class="btn btn-danger" data-action="ledger-reset">장부 데이터 지우기</button>
      </div>`,
  )

  const draw = () => {
    qs(slot, '[data-testid="inspection-summary"]').textContent = `지금 점검 데이터: ${summary(inspection.getState())}`
  }

  const CONNECTED_NOTE = '\n구글 시트와 연결되어 있어서, 시트에 있는 점검 기록은 지우지 않고 다음 동기화 때 다시 받아 합칩니다.'
  // 연결된 기기에서는 장부 샘플을 불러오지 않는다 (가짜 반입·출하 기록이 시트와 모든 기기에 퍼지고, 추가만 하는 기록이라 지울 수 없음)
  const ledgerNote = () =>
    !ledger
      ? ''
      : connected()
        ? '\n반입·출하 장부 샘플은 불러오지 않습니다 (시트에 연결된 기기).'
        : `\n반입·출하 장부(${formatNumber(ledger.entries().length)}건)도 샘플로 바뀝니다.`

  const confirmReplace = (title, confirmLabel, extra = '') =>
    confirmDialog({
      title,
      message: `이 기기의 점검 데이터(${summary(inspection.getState())})가 바뀝니다. 입출고 기록은 지우지 않습니다.${connected() ? CONNECTED_NOTE : ''}${extra}`,
      confirmLabel,
      danger: true,
    })

  const loadSample = async () => {
    if (!(await confirmReplace('현장점검 샘플 불러오기', '불러오기', ledgerNote()))) return
    const now = new Date().toISOString()
    const loaded = inspection.loadSample()
    const ledgerLoaded = ledger && !connected() ? ledger.loadSample() : {}
    // 샘플은 같은 시설 번호를 다시 쓰므로, 예전 시설에 정한 공정 현황 목표는 비운다
    targets?.resetAll()
    const added = store.addCatalog(generateMachineStock({ now }))
    const warning = loaded.warning || ledgerLoaded.warning || added.warning
    notifyResult({ ok: true, warning }, `현장점검 샘플을 불러왔습니다. 설비 부품 ${added.added}종을 더했습니다.`)
  }

  const reset = async () => {
    if (await confirmReplace('점검 데이터 지우기', '지우기')) notifyResult(inspection.resetAll(), '점검 데이터를 지웠습니다.')
  }

  const resetLedger = async () => {
    const ok = await confirmDialog({
      title: '장부 데이터 지우기',
      message: `이 기기의 반입·출하 장부(${formatNumber(ledger.entries().length)}건)를 지웁니다. 입출고·점검 기록은 지우지 않습니다.${
        connected() ? '\n구글 시트와 연결되어 있어서, 시트에 있는 장부 기록은 지워지지 않고 다음 동기화 때 다시 받습니다.' : ''
      }`,
      confirmLabel: '지우기',
      danger: true,
    })
    if (ok) notifyResult(ledger.resetAll(), '장부 데이터를 지웠습니다.')
  }

  const onClick = (event) => {
    const action = event.target.closest('button[data-action]')?.dataset.action
    if (action === 'inspection-sample') loadSample()
    if (action === 'inspection-reset') reset()
    if (action === 'ledger-reset' && ledger) resetLedger()
  }

  slot.addEventListener('click', onClick)
  draw()
  const unsubscribe = inspection.subscribe(draw)
  return () => {
    unsubscribe()
    slot.removeEventListener('click', onClick)
  }
}
