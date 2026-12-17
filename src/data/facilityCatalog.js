// 폐기물 처리 설비 시연용 가상 데이터. 시설·지자체·업체·사람 이름은 실제가 아니다.

export const SAMPLE_SITES = [
  { siteId: 'ST-01', name: '한빛군 자원순환센터 선별동', sector: 'OPERATION', region: '경북 북부', contact: '정운영' },
  { siteId: 'ST-02', name: '한빛군 자원순환센터 건조동', sector: 'OPERATION', region: '경북 북부', contact: '정운영' },
  { siteId: 'ST-03', name: '새솔시 생활폐기물 선별장', sector: 'OPERATION', region: '경기 남부', contact: '한선별' },
  { siteId: 'ST-04', name: '바름시 재활용선별센터', sector: 'OPERATION', region: '충남 서부', contact: '오재활' },
  { siteId: 'ST-05', name: '누리 SRF 생산시설', sector: 'SRF', region: '경기 북부', contact: '박연료' },
  { siteId: 'ST-06', name: '가온리 방치폐기물 처리현장', sector: 'CLEANUP', region: '경북 남부', contact: '이처리' },
  { siteId: 'ST-07', name: '다온환경 파쇄선별 라인', sector: 'DELIVERY', region: '전남 동부', contact: '최납품' },
  { siteId: 'ST-08', name: '한결시 매립장 선별현장', sector: 'CLEANUP', region: '충북 중부', contact: '강매립' },
]

// siteId가 null이면 본사 공장에서 정비 중
export const SAMPLE_MACHINES = [
  { machineId: 'EQ-01', model: 'SH', name: '파쇄기 1호기', serial: 'SH-2401', siteId: 'ST-01' },
  { machineId: 'EQ-02', model: 'IS', name: '선별기 1호기', serial: 'IS-2401', siteId: 'ST-01' },
  { machineId: 'EQ-03', model: 'IS', name: '선별기 2호기', serial: 'IS-2402', siteId: 'ST-03' },
  { machineId: 'EQ-04', model: 'DR', name: '건조기 1호기', serial: 'DR-2401', siteId: 'ST-02' },
  { machineId: 'EQ-05', model: 'MS', name: '자력 선별기 1호기', serial: 'MS-2401', siteId: 'ST-05' },
  { machineId: 'EQ-06', model: 'SH', name: '파쇄기 2호기', serial: 'SH-2402', siteId: null },
]

// 기존 입출고 데이터에 더하는 설비 부품 (RC-EQ: 주요 부품, RC-SP: 소모품). 화면에서 이 접두어로 설비 부품을 구별한다.
export const MACHINE_PART_PREFIX = 'RC-'

export const MACHINE_PARTS = [
  { partNo: 'RC-EQ-001', name: '파쇄 칼날 세트', spec: '다축 파쇄기용', unit: 'SET', safetyStock: 4, location: 'E-01-01' },
  { partNo: 'RC-EQ-002', name: '선별 스크린(타공망)', spec: '50mm 타공', unit: 'EA', safetyStock: 4, location: 'E-01-02' },
  { partNo: 'RC-EQ-003', name: '베어링 유닛', spec: '회전축용', unit: 'EA', safetyStock: 6, location: 'E-01-03' },
  { partNo: 'RC-EQ-004', name: '구동 체인', spec: 'RS100', unit: 'EA', safetyStock: 2, location: 'E-01-04' },
  { partNo: 'RC-EQ-005', name: '블로워 임펠러', spec: '송풍기용', unit: 'EA', safetyStock: 1, location: 'E-02-01' },
  { partNo: 'RC-EQ-006', name: '유압 호스', spec: '고압 1m', unit: 'EA', safetyStock: 4, location: 'E-02-02' },
  { partNo: 'RC-EQ-007', name: '컨베이어 벨트', spec: '폭 1200mm', unit: 'EA', safetyStock: 1, location: 'E-02-03' },
  { partNo: 'RC-EQ-008', name: '마그넷 모듈', spec: '자력 선별기용', unit: 'EA', safetyStock: 1, location: 'E-02-04' },
  { partNo: 'RC-EQ-009', name: '건조기 히터', spec: '저온 건조기용', unit: 'EA', safetyStock: 2, location: 'E-03-01' },
  { partNo: 'RC-SP-001', name: '그리스 카트리지', spec: 'EP2 400g', unit: 'EA', safetyStock: 20, location: 'E-04-01' },
  { partNo: 'RC-SP-002', name: 'V벨트 세트', spec: 'B형', unit: 'SET', safetyStock: 6, location: 'E-04-02' },
  { partNo: 'RC-SP-003', name: '타격 해머 팁', spec: '선별기용', unit: 'SET', safetyStock: 4, location: 'E-04-03' },
  { partNo: 'RC-SP-004', name: '집진 필터 백', spec: '폴리에스터', unit: 'EA', safetyStock: 10, location: 'E-04-04' },
]

// 모델별로 점검 때 자주 쓰는 부품 (점검 완료 화면의 추천 목록)
export const MODEL_PARTS = Object.freeze({
  SH: ['RC-SP-001', 'RC-EQ-001', 'RC-EQ-003', 'RC-EQ-004', 'RC-EQ-006', 'RC-SP-002'],
  IS: ['RC-SP-001', 'RC-SP-003', 'RC-EQ-002', 'RC-EQ-003', 'RC-EQ-005', 'RC-SP-002'],
  DR: ['RC-SP-001', 'RC-EQ-009', 'RC-EQ-005', 'RC-SP-004', 'RC-EQ-003'],
  MS: ['RC-SP-001', 'RC-EQ-008', 'RC-EQ-007', 'RC-EQ-003', 'RC-SP-002'],
})

export const SAMPLE_INSPECTORS = ['김설비', '이정비', '박점검', '최현장']
