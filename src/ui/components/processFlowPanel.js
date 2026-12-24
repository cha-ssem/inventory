import { MACHINE_RUN_STATES, PROCESS_STAGES, STAGE_LEVELS } from '../../domain/process/constants.js'
import { formatTons } from '../../domain/ledger/entries.js'
import { formatNumber, html } from '../dom.js'
import { formatRate } from './ledgerPanels.js'

// 공정 흐름 상태판 그리기 (계산은 domain/process/flowBoard.js)

const stageLabel = (key) => PROCESS_STAGES.find((s) => s.key === key)?.label ?? key

const HEADLINES = {
  OK: () => html`모든 공정이 정상 가동 중입니다.`,
  NONE: () => html`공정 설비가 배치돼 있지 않습니다.`,
  BLOCKED: (h) => html`<strong>${stageLabel(h.stageKey)}</strong> 공정의 설비가 모두 점검 중(정지)입니다.${
    h.after.length > 0 ? html` 뒤 공정(${h.after.join(' · ')})이 막힐 수 있습니다.` : ''
  }`,
  WARN: (h) => html`<strong>${stageLabel(h.stageKey)}</strong> 공정에 확인할 설비가 있습니다. 아직 가동은 됩니다.`,
}

export const flowHeadline = (headline) =>
  html`<p class="proc-headline level-${headline.level}" data-testid="proc-headline">${HEADLINES[headline.level](headline)}</p>`

const machineItem = (m, siteName) => {
  const link = m.request
    ? html`<a href="#/inspection?id=${encodeURIComponent(m.request.requestId)}">${m.request.title}</a>${m.open > 1 ? html` <span class="muted">외 ${formatNumber(m.open - 1)}건</span>` : ''}`
    : ''
  return html`<li class="proc-machine run-${m.state}" data-machine-id="${m.machineId}">
    <span class="proc-machine-name">${m.name}</span>
    <span class="proc-chip">${MACHINE_RUN_STATES[m.state].label}</span>
    <span class="proc-machine-site muted">${siteName(m.siteId)}</span>
    ${link ? html`<span class="proc-machine-req">${link}</span>` : ''}
  </li>`
}

const machineBody = (stage, siteName) =>
  stage.machines.length === 0
    ? html`<p class="muted proc-none">배치된 설비 없음</p>`
    : html`<p class="proc-count">가동 ${formatNumber(stage.running)} / ${formatNumber(stage.machines.length)}대</p>
        <ul class="proc-machines">${stage.machines.map((m) => machineItem(m, siteName))}</ul>`

const ledgerBody = (stage) => html`<dl class="proc-figures">
  <div><dt>오늘</dt><dd>${formatTons(stage.todayKg, 1)}톤</dd></div>
  <div><dt>이번 달</dt><dd>${formatTons(stage.monthKg, 1)}톤</dd></div>
  ${stage.key === 'OUT'
    ? html`<div><dt>회수율</dt><dd>${formatRate(stage.recoveryRate)}</dd></div>
        <div><dt>야적량</dt><dd>${formatTons(stage.stockKg, 1)}톤</dd></div>`
    : ''}
</dl>`

const stageNode = (stage, siteName, focusKey) => html`<li class="proc-stage kind-${stage.kind} level-${stage.level}${stage.key === focusKey ? ' is-focus' : ''}" data-stage="${stage.key}">
  <header class="proc-stage-head">
    <h3>${stage.label}</h3>
    ${stage.kind === 'machine' ? html`<span class="proc-level">${STAGE_LEVELS[stage.level]}</span>` : html`<span class="proc-level is-ledger">장부</span>`}
  </header>
  ${stage.kind === 'machine' ? machineBody(stage, siteName) : ledgerBody(stage)}
</li>`

export const flowPanel = (flow, siteName) => html`<section class="panel" data-testid="proc-flow">
  <div class="panel-head"><h2>공정 흐름</h2><span class="muted">시설 ${formatNumber(flow.siteCount)}곳 · 설비 ${formatNumber(flow.machineCount)}대</span></div>
  ${flowHeadline(flow.headline)}
  <ol class="proc-flow" aria-label="공정 순서">${flow.stages.map((s) => stageNode(s, siteName, flow.headline.stageKey))}</ol>
  <p class="muted proc-note">설비 상태는 열린 점검 요청으로 봅니다. 점검을 시작한 설비는 멈춘 것으로, 센서·로그가 감지한 요청은 이상 감지로 표시합니다. 반입·출하는 반입·출하 장부의 계근 기록입니다.</p>
</section>`
