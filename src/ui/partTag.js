import { MACHINE_PART_PREFIX } from '../data/facilityCatalog.js'
import { html } from './dom.js'

// 입출고 화면에서 확장 기능으로 더한 설비 부품(RC-)에 표시를 붙인다
export const partNoLabel = (partNo) =>
  String(partNo).startsWith(MACHINE_PART_PREFIX) ? html`${partNo} <span class="section-tag section-tag-sm" title="폐기물 처리 설비 부품">설비</span>` : partNo
