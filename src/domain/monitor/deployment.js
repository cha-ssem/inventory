// 감시·점검 요청 대상: 사용 중인 현장에 나가 있는 사용 중인 설비. 아니면 그 이유를 돌려준다 (대상이면 빈 글자).
export const blockedReason = (machine, sites) => {
  if (machine.active === false) return '사용 중지한 설비'
  if (!machine.siteId) return '본사 공장 정비 중'
  const site = sites.find((s) => s.siteId === machine.siteId)
  return !site || site.active === false ? '사용 중지한 현장' : ''
}

export const deployedMachines = ({ machines, sites }) => machines.filter((r) => !blockedReason(r, sites))
