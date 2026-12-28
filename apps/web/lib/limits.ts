// 한 번에 받는 설계 입력의 개수 한도. 입력 크기를 묶어 두는 값이고 전기적·기구적인 뜻은 없다.
// 글자 수 한도(이름 60자, 이유 200자 등)는 각 스키마에 그대로 있어서, 개수를 올려도 한 요청의 크기는 묶여 있다.
//
// 2026-12-25에 올린 까닭: 서보가 많은 로봇(팔 둘 + 머리 팬·틸트 + 바퀴 = 서보 12~16개에 드라이버·전원·센서)이
// 회로 부품 24개, 형태의 안 부품 16개, 도형 16개 한도에 걸려 통째로 들어가지 못했다.
//   회로 부품 48: PCA9685 두 장(서보 32개)에 보드 둘·전원·센서를 더한 크기.
//   연결 줄 64: 서보 신호 32줄 + 40핀 헤더를 다 쓴 줄 수.
//   한 줄의 단자 48: GND 줄에 회로의 모든 부품이 닿을 수 있다.
//   도형·안 부품 40: 팔다리 마디마다 도형 하나, 서보마다 안 부품 하나.
// AI에게 보이는 입력 설명(mcp-tools.ts의 maxItems)도 이 값을 쓴다.
export const MAX_COMPONENTS = 48;
export const MAX_NETS = 64;
export const MAX_NET_MEMBERS = 48;
export const MAX_SHAPES = 40;
export const MAX_FEATURES = 24;
/** 조립 가이드의 단계. 부품마다 놓는 단계 하나씩에 준비·확인·닫기를 더해도 들어간다. 부품과 전선의 수는 회로와 같은 한도를 쓴다 */
export const MAX_ASSEMBLY_STEPS = 80;
export const MAX_INTERNALS = 40;
/** 도형 한 변과 자리의 한도 mm. 서버의 계산을 묶어 두는 값이고, 뽑을 수 있는 크기가 아니다(출력 크기는 설계 검사가 프린터 값으로 본다) */
export const MAX_SPAN_MM = 5000;
/** 장치 하나(보드 하나)에 딸린 부품과 코드가 쓰는 핀 */
export const MAX_UNIT_PARTS = 32;
export const MAX_UNIT_PINS = 48;
/** 코드의 반복 단계 수(장치 하나) */
export const MAX_LOOP_STEPS = 24;
/** 한 설계에 적는 장치의 가짓수와, 같은 장치의 대수 */
export const MAX_UNITS = 24;
export const MAX_UNIT_COUNT = 99;
/** 가정·사람 확인처럼 글로 적는 목록 */
export const MAX_NOTES = 24;
/** 크기를 정하지 않은 설계의 자리 채움 값. 회로 기록에 자리가 필요해서 넣고, 화면과 문서에는 크기로 보이지 않는다(sizeUnknown) */
export const UNKNOWN_SIZE = { widthMm: 100, depthMm: 100, heightMm: 40, wallMm: 2 } as const;
/** 전원 계산의 갈래와 모드 수(부하는 회로 부품 수만큼), 테스트 계획의 수 */
export const MAX_RAILS = 16;
export const MAX_POWER_MODES = 24;
export const MAX_TEST_CASES = 200;
/** 참고 링크·들여온 원작의 목록(사진·조립 순서·주의점·설정 값) */
export const MAX_REF_ITEMS = 40;
/** 장치 사이 연결의 수. 장치 여덟 가지가 서로 다 이어져도 들어간다 */
export const MAX_LINKS = 48;
/** 데이터 약속 하나의 메시지 수와, 메시지 하나의 값 수 */
export const MAX_CONTRACT_MESSAGES = 48;
export const MAX_CONTRACT_FIELDS = 64;
/** 소프트웨어 명세의 목록(만들 코드·기능·완료 기준·기술·순서) */
export const MAX_SPEC_ITEMS = 40;
