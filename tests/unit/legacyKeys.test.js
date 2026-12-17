import { describe, it, expect } from 'vitest'
import { LEGACY_KEYS, removeLegacyKeys } from '../../src/data/legacyKeys.js'

const memoryKv = (entries = {}) => {
  const map = new Map(Object.entries(entries))
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    keys: () => [...map.keys()],
  }
}

describe('removeLegacyKeys (수중 로봇 시절 저장 데이터 정리)', () => {
  it('예전 현장점검·보고서·점검 동기화 키만 지우고 입출고 데이터와 연결 설정은 남긴다', () => {
    const kv = memoryKv({
      'samkwang-inventory:v1': '{"parts":[]}',
      'samkwang-inventory:sync-config': '{}',
      'samkwang-inventory:inspection:v2': '{}',
      ...Object.fromEntries(LEGACY_KEYS.map((k) => [k, 'old'])),
    })
    expect(removeLegacyKeys(kv)).toBe(LEGACY_KEYS.length)
    expect(kv.keys().sort()).toEqual(['samkwang-inventory:inspection:v2', 'samkwang-inventory:sync-config', 'samkwang-inventory:v1'])
  })

  it('지울 것이 없으면 0, 저장소가 없으면 아무것도 하지 않는다', () => {
    expect(removeLegacyKeys(memoryKv())).toBe(0)
    expect(removeLegacyKeys(null)).toBe(0)
  })

  it('지우다 오류가 나도 멈추지 않고 나머지를 지운다', () => {
    const kv = memoryKv(Object.fromEntries(LEGACY_KEYS.map((k) => [k, 'old'])))
    const failing = { ...kv, removeItem: (k) => { if (k === LEGACY_KEYS[0]) throw new Error('denied'); kv.removeItem(k) } }
    expect(removeLegacyKeys(failing)).toBe(LEGACY_KEYS.length - 1)
  })

  it('지금 쓰는 키는 목록에 없다', () => {
    expect(LEGACY_KEYS).not.toContain('samkwang-inventory:v1')
    LEGACY_KEYS.forEach((k) => expect(k).not.toMatch(/:v2$/))
  })
})
