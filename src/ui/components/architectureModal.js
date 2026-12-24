import { html } from '../dom.js'
import { openModal } from '../feedback.js'

// 시스템 아키텍처 문서(public/architecture.html)를 화면 위 모달 안에서 보여 준다.
// 문서 안에 초점이 있을 때 누른 Esc는 앱까지 오지 않으므로, 문서가 postMessage로 닫기를 알려 준다.
const ARCHITECTURE_URL = './architecture.html'
const CLOSE_MESSAGE = 'architecture:close'

export const openArchitectureModal = () => {
  const onMessage = (event) => event.origin === location.origin && event.data?.type === CLOSE_MESSAGE && close()
  const close = openModal({
    title: '시스템 아키텍처',
    size: 'full',
    content: html`<iframe class="modal-doc-frame" src="${ARCHITECTURE_URL}" title="시스템 아키텍처 문서" data-testid="architecture-frame"></iframe>`,
    onClose: () => window.removeEventListener('message', onMessage),
  })
  window.addEventListener('message', onMessage)
  return close
}
