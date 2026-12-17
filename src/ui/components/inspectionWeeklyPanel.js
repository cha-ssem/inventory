import { WEEK_DAYS } from '../../domain/inspection/weeklyFlow.js'
import { formatNumber, html } from '../dom.js'

// 현장점검 대시보드 오른쪽 칸 「최근 7일 점검 요청·완료」
// 위: 요약 숫자 4개(지난 7일과 비교) · 열린 요청 꺾은선 띠 · 날마다 요청/완료 막대(숫자) · 날짜와 요일

const BAR_ROOM = 82 // 막대가 쓰는 높이(%) — 위쪽은 숫자 자리
const LINE_FLOOR = 18 // 열린 요청 띠에서 점이 놓이는 높이(%) 범위: 18 ~ 82
const LINE_ROOM = 64

const fmtDays = (n) => (n === null ? '-' : `${n.toFixed(1)}일`)

// better: 'up'(늘면 좋음) · 'down'(줄면 좋음) · null(좋고 나쁨 없음)
const deltaNote = (cur, prev, better, unit = '건') => {
  const before = html`<span class="kpi-prev">지난 7일 ${prev === null ? '없음' : `${prev}${unit}`}</span>`
  if (cur === null || prev === null) return before
  const diff = Math.round((cur - prev) * 10) / 10
  if (diff === 0) return html`<span class="kpi-delta">지난 7일과 같음</span>`
  const tone = better === null ? '' : (diff > 0) === (better === 'up') ? 'good' : 'bad'
  return html`<span class="kpi-delta ${tone}">${diff > 0 ? '▲' : '▼'} ${Math.abs(diff)}${unit}</span>${before}`
}

// 열린 요청은 늘면 밀리는 것이라 나쁨
const openNote = ({ openStart, openChange }) => {
  const before = html`<span class="kpi-prev">7일 전 ${openStart}건</span>`
  if (openChange === 0) return html`<span class="kpi-delta">7일 전과 같음</span>`
  return html`<span class="kpi-delta ${openChange > 0 ? 'bad' : 'good'}">${openChange > 0 ? '▲' : '▼'} ${Math.abs(openChange)}건</span>${before}`
}

const kpi = (label, value, note, testId) => html`<div class="kpi" data-testid="${testId}">
  <span class="kpi-label">${label}</span><b class="kpi-value">${value}</b>${note}
</div>`

const summary = ({ current: c, previous: p }) => html`<div class="weekly-kpis">
  ${kpi('요청', `${formatNumber(c.requested)}건`, deltaNote(c.requested, p.requested, null), 'kpi-requested')}
  ${kpi('완료', `${formatNumber(c.completed)}건`, deltaNote(c.completed, p.completed, 'up'), 'kpi-completed')}
  ${kpi('열린 요청', `${formatNumber(c.openEnd)}건`, openNote(c), 'kpi-open')}
  ${kpi('평균 처리', fmtDays(c.avgLeadDays), deltaNote(c.avgLeadDays, p.avgLeadDays, 'down', '일'), 'kpi-lead')}
</div>`

const bar = (kind, n, max) =>
  html`<div class="fbar ${kind}" style="height:${(n / max) * BAR_ROOM}%">${n > 0 ? html`<span class="fbar-num">${n}</span>` : ''}</div>`

const column = (d, max) => html`<div class="flow-col${d.today ? ' today' : ''}" data-day="${d.day}" title="${d.day} (${d.weekday}) 요청 ${d.requested}건 · 완료 ${d.completed}건 · 그날 끝 열린 요청 ${d.open}건">
  <div class="flow-bars">${bar('req', d.requested, max)}${bar('done', d.completed, max)}</div>
</div>`

const dotHeight = (open, maxOpen) => LINE_FLOOR + (open / maxOpen) * LINE_ROOM

// 열린 요청은 막대 위 별도 띠에 자기 눈금으로 (막대 숫자와 겹치지 않게). 꺾은선은 칸 가운데를 잇는다
const openStrip = (series) => {
  const maxOpen = Math.max(1, ...series.map((d) => d.open))
  const points = series.map((d, i) => `${(i + 0.5) * (700 / series.length)},${100 - dotHeight(d.open, maxOpen)}`).join(' ')
  return html`<div class="flow-open">
    <svg class="flow-line" viewBox="0 0 700 100" preserveAspectRatio="none" aria-hidden="true"><polyline points="${points}"/></svg>
    ${series.map((d) => html`<div class="flow-open-col${d.today ? ' today' : ''}"><span class="flow-dot" data-day="${d.day}" style="bottom:${dotHeight(d.open, maxOpen)}%">${d.open}</span></div>`)}
  </div>`
}

const dayLabel = (d) =>
  html`<span class="${d.today ? 'today' : ''}${['토', '일'].includes(d.weekday) ? ' weekend' : ''}">${d.today ? '오늘' : d.day.slice(5)}<small>${d.weekday}</small></span>`

const chart = (series) => {
  const max = Math.max(1, ...series.flatMap((d) => [d.requested, d.completed]))
  return html`<div class="flow-chart" role="img" aria-label="최근 ${WEEK_DAYS}일 날마다 점검 요청·완료 건수와 열린 요청 수">
    <div class="flow-strip-label">열린 요청(그날 끝)</div>
    ${openStrip(series)}
    <div class="flow-plot">${series.map((d) => column(d, max))}</div>
    <div class="flow-labels">${series.map(dayLabel)}</div>
  </div>`
}

export const weeklyPanel = (flow) => html`<section class="panel" data-testid="weekly-requests">
  <div class="panel-head"><h2>최근 ${WEEK_DAYS}일 점검 요청·완료</h2></div>
  ${summary(flow)}
  ${chart(flow.series)}
  <div class="legend">
    <span><i class="lg-req"></i>요청</span><span><i class="lg-done"></i>완료</span><span><i class="lg-open"></i>열린 요청</span>
  </div>
  <p class="muted note">요청은 들어온 날(취소 제외), 완료는 완료한 날 기준. 열린 요청은 그날 끝에 아직 완료·취소되지 않은 요청, 평균 처리는 요청부터 완료까지 걸린 시간입니다.</p>
</section>`
