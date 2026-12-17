// 폐기물 반입·제품 출하 장부 (확장 기능). 무게는 소수점 오차가 없도록 kg 정수로 저장하고 화면에서 톤으로 보여 준다.

export const ENTRY_KINDS = Object.freeze({
  IN: '반입',
  OUT: '출하',
  COUNT: '야적량 실사',
  VOID: '취소',
})

// 제품: recovery = 회수율 분자에 넣는지 (잔재물은 빼고 「잔재물 비율」로 따로 본다)
export const PRODUCTS = Object.freeze({
  SRF: { label: 'SRF(고형연료)', recovery: true },
  PYRO: { label: '열분해유 원료', recovery: true },
  METAL: { label: '재활용 원료(철·비철)', recovery: true },
  PLASTIC: { label: '재활용 원료(플라스틱)', recovery: true },
  RESIDUE: { label: '잔재물(소각·매립)', recovery: false },
})

// 성상은 자유 입력이지만, 입력할 때 아래 목록과 지금까지 쓴 값을 제안한다
export const DEFAULT_WASTE_TYPES = Object.freeze(['생활폐기물 혼합', '폐비닐', '폐플라스틱', '대형폐기물', '방치폐기물'])

export const LEDGER_LIMITS = Object.freeze({
  maxKgPerLoad: 60_000, // 한 번 계근에 60톤 넘게는 받지 않는다 (입력 실수 방지)
  maxKgPerCount: 100_000_000,
  maxTicket: 30,
  maxVehicle: 15,
  maxPartner: 50,
  maxWasteType: 30,
  maxMemo: 200,
  maxName: 50,
  maxReason: 200,
  maxContractTons: 10_000_000,
})

// 차량번호: 예) 12가3456, 123가4567, 경북12가3456 (띄어쓰기는 지우고 확인)
export const VEHICLE_PATTERN = /^([가-힣]{2})?\d{2,3}[가-힣]\d{4}$/

export const KG_PER_TON = 1000
