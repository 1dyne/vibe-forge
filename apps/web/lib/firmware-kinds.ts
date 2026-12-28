// 코드를 만드는 방식(platform)·핀의 쓰임(role)·올리는 방법(upload)은 정해진 목록이 아니다.
// 아는 이름이면 달그락이 시작 코드와 검사를 붙이고, 모르는 이름(ESP-IDF, CircuitPython, Rust, i2s_bck, OTA)은 적힌 그대로 두고
// 무엇을 하지 않았는지 말한다. node 전용 기능을 쓰지 않는다(화면도 가져다 쓴다).

const key = (raw: string) => raw.toLowerCase().replace(/[^a-z0-9가-힣+]/g, "");

const PLATFORM_ALIAS: Record<string, string> = { arduino: "arduino", arduinoide: "arduino", micropython: "micropython", linux: "linux", raspberrypios: "linux", ubuntu: "linux", debian: "linux", armbian: "linux", jetpack: "linux", 리눅스: "linux" };
export const platformId = (raw: string): string => PLATFORM_ALIAS[key(raw)] ?? raw.trim();
export const knownPlatform = (platform: string): boolean => platform === "arduino" || platform === "micropython" || platform === "linux";
/** 화면과 글에 쓰는 이름 */
export const platformLabel = (platform: string): string => ({ arduino: "Arduino(.ino)", micropython: "MicroPython", linux: "리눅스의 Python" } as Record<string, string>)[platform] ?? platform;

/** 달그락이 모르는 방식의 파일을 어떤 말로 적을까. 모르면 글(text)로 둔다 */
export type CodeLang = "arduino" | "python" | "c" | "text";
export function codeLang(platform: string): CodeLang {
  if (platform === "arduino") return "arduino";
  if (platform === "micropython" || platform === "linux" || /python/i.test(platform)) return "python";
  if (/idf|zephyr|stm32|\bhal\b|pico[- _]?sdk|mbed|freertos|platformio|c\+\+|cpp|^c$|nrf[- _]?connect/i.test(platform)) return "c";
  return "text";
}
/** 시작 코드 파일의 이름(폴더 없이) */
export function codeFilename(platform: string, arduinoName: string): string {
  const lang = codeLang(platform);
  return lang === "arduino" ? arduinoName : lang === "c" ? "main.c" : lang === "text" ? "start.txt" : /circuitpython/i.test(key(platform)) ? "code.py" : "main.py";
}
/** 핀 정의 파일의 확장자 */
export const pinsExt = (platform: string): "h" | "py" | "txt" => ({ arduino: "h", c: "h", python: "py", text: "txt" } as const)[codeLang(platform)];

export const PIN_ROLES: Record<string, string> = { digital_input: "디지털 입력", analog_input: "아날로그 입력", digital_output: "디지털 출력", pwm_output: "PWM 출력", servo: "서보" };
export const pinRole = (raw: string): string => { const id = raw.trim().toLowerCase().replace(/[\s-]+/g, "_"); return PIN_ROLES[id] ? id : raw.trim(); };
export const knownRole = (role: string): boolean => role in PIN_ROLES;
export const roleLabel = (role: string): string => PIN_ROLES[role] ?? role;

export const UPLOAD_LABEL: Record<string, string> = {
  usb_web: "USB로 꽂고 달그락 화면에서 올려요",
  usb_ide: "USB로 꽂고 Arduino IDE로 올려요",
  usb_drive: "USB로 꽂으면 생기는 드라이브에 파일을 옮겨요",
  ssh_copy: "같은 와이파이에서 원격 접속(SSH)으로 파일을 옮기고 실행해요"
};
/** 아는 방법이면 쉬운 말로, 모르는 방법(OTA, ST-LINK, 굽기 도구)은 적힌 그대로 */
export const uploadLabel = (method: string): string => UPLOAD_LABEL[method] ?? method;

export const CONNECTIONS = ["builtin", "socket", "qwiic", "grove", "breadboard", "solder"];
export const connectionId = (raw: string): string => { const id = raw.trim().toLowerCase(); return CONNECTIONS.includes(id) ? id : raw.trim(); };
