// 수중 로봇 시절(v1)의 현장점검·보고서 데이터와 그 동기화 기록. 폐기물 처리 설비 버전은 v2 키를 쓰므로
// 이 키들은 다시 읽지 않는다. 브라우저 저장 공간만 차지하니 시작할 때 한 번 지운다.
// (이 안에 시트로 못 보낸 예전 점검 기록이 있었더라도 함께 버린다: 예전 형식이라 새 시트가 받지 않는다)
export const LEGACY_KEYS = Object.freeze([
  'samkwang-inventory:inspection:v1',
  'samkwang-inventory:reports:v1',
  'samkwang-inventory:insp-sync-outbox',
  'samkwang-inventory:insp-sync-meta',
  'samkwang-inventory:report-sync-outbox',
  'samkwang-inventory:report-sync-meta',
])

// 지운 키 개수를 돌려준다. 하나를 지우지 못해도(저장소 접근 거부 등) 나머지는 계속 지운다.
export const removeLegacyKeys = (kv) => {
  if (!kv) return 0
  return LEGACY_KEYS.reduce((removed, key) => {
    try {
      if (kv.getItem(key) === null) return removed
      kv.removeItem(key)
      return removed + 1
    } catch {
      return removed
    }
  }, 0)
}
