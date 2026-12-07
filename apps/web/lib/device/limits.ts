// 기기 저장소의 상한과 보관 기간. 화면(브라우저)도 같은 숫자를 읽으려고 Node 모듈 없이 따로 둔다.
export const DEVICE_LIMITS = {
  /** 한 사람이 만들 수 있는 기기 수 */
  devicesPerOwner: 10,
  /** 기기마다 쌓아 두는 알림 수. 넘으면 오래된 것부터 지운다 */
  eventsPerDevice: 100,
  /** 알림 보관 기간 */
  eventDays: 14,
  /** 기기가 보낸 값 보관 기간 */
  dataDays: 7,
  /** 기기마다 보관하는 값의 크기 상한(잠근 글의 바이트). 넘으면 오래된 묶음부터 지운다 */
  dataBytesPerDevice: 2_000_000
} as const;

