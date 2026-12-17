import { html } from '../dom.js'

// 시설 현황과 센서 모니터링은 주 메뉴 하나(시설 현황) 아래의 두 탭이다.
// 탭을 더하면 src/main.js의 NAV_PARENT에도 '<경로>': '/facilities'를 더해 주 메뉴가 켜지게 한다
const TABS = [
  { path: '/facilities', label: '현황' },
  { path: '/monitor', label: '센서 모니터링' },
]

export const facilityTabs = (active) => html`<nav class="sub-tabs" aria-label="시설 화면">
  ${TABS.map((t) => html`<a href="#${t.path}" ${t.path === active ? html`aria-current="page" class="active"` : ''}>${t.label}</a>`)}
</nav>`
