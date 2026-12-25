// 올릴 때만 채우는 비밀 값 (ESP32).
//
// Wi-Fi 비밀번호나 기기 열쇠를 소스에 적으면 코드 작업 공간에 남고, AI와 컴파일하는 곳이 본다.
// 그래서 소스에는 길이가 정해진 빈자리(자리표시)만 둔다. 컴파일된 펌웨어에는 그 자리표시가 그대로 들어 있고,
// 사람의 브라우저가 보드에 올리기 직전에 그 자리에 값을 써 넣는다. 값은 서버로도, AI에게도, 컴파일하는 곳으로도 가지 않는다.
//
// 이 파일은 브라우저와 서버가 함께 쓴다(노드 전용 모듈을 부르지 않는다).
//   - secretsHeader(): 펌웨어가 포함하는 dalgrak_secrets.h. 컴파일할 때 서버가 넣어 준다.
//   - findSlots() / fillSlots(): 브라우저가 펌웨어 묶음에서 빈자리를 찾고 채운다. ESP32 이미지의 검사 값도 다시 맞춘다.
//   - maskSecretLiterals(): 사람이 secrets.h에 직접 적은 값이 AI나 컴파일하는 곳으로 가지 않게 가린다.

export const SECRETS_HEADER = "dalgrak_secrets.h";

export type SecretSlot = { id: "wifi_ssid" | "wifi_pass" | "device_key"; label: string; hint: string; size: number; secret: boolean };
/** size는 끝의 0을 포함한 바이트 수. Wi-Fi 이름은 32바이트, 비밀번호는 63바이트까지다 */
export const SECRET_SLOTS: SecretSlot[] = [
  { id: "wifi_ssid", label: "Wi-Fi 이름", hint: "공유기 이름", size: 48, secret: false },
  { id: "wifi_pass", label: "Wi-Fi 비밀번호", hint: "공유기 비밀번호", size: 80, secret: true },
  { id: "device_key", label: "기기 열쇠", hint: "dgk_ 로 시작", size: 128, secret: true }
];
export type SecretValues = Partial<Record<SecretSlot["id"], string>>;

const MARK = "@@DGK_SLOT:";
const FILL = "#";
const markerOf = (slot: SecretSlot) => `${MARK}${slot.id}:`;
/** 빈자리에 처음 들어 있는 글: 표시 + 채움 글자. 끝의 0까지 합쳐 size 바이트 */
const blankOf = (slot: SecretSlot) => markerOf(slot) + FILL.repeat(slot.size - 1 - markerOf(slot).length);

/**
 * 펌웨어가 포함하는 헤더. 값은 없다.
 * const volatile로 두어 컴파일러가 자리표시의 글자를 미리 계산해 버리지 않게 한다(올린 뒤의 값으로 읽어야 한다).
 */
export function secretsHeader(): string {
  const slots = SECRET_SLOTS.map((s) => `static const volatile char dgk_slot_${s.id}[${s.size}] __attribute__((used)) = "${blankOf(s)}";`).join("\n");
  const reads = SECRET_SLOTS.map((s) => `inline String dgk${s.id.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join("")}() { return dgkSlot(dgk_slot_${s.id}, sizeof(dgk_slot_${s.id})); }`).join("\n");
  return `// 달그락 대장간: 올릴 때만 채우는 비밀 값. 이 파일은 달그락이 컴파일할 때 넣어 줘요. 고치지 마세요.
// Wi-Fi 이름·비밀번호·기기 열쇠는 코드에 적지 않아요. 달그락 화면에서 보드에 올릴 때 칸에 넣으면
// 그 값이 내 브라우저에서 이 자리에 들어가요. 달그락 서버와 AI는 그 값을 보지 못해요.
// Arduino IDE로 올리면 이 자리는 비어 있어요(dgkWifiSsid() 등이 빈 글을 돌려줘요).
#pragma once
#include <Arduino.h>

${slots}

inline String dgkSlot(const volatile char* slot, size_t size) {
  char text[${Math.max(...SECRET_SLOTS.map((s) => s.size))}];
  size_t i = 0;
  for (; i + 1 < size && i + 1 < sizeof(text); i++) { char c = slot[i]; if (!c) break; text[i] = c; }
  text[i] = 0;
  if (strncmp(text, "${MARK}", ${MARK.length}) == 0) return String("");   // 아직 채우지 않았어요
  return String(text);
}
${reads}
`;
}

const encode = (text: string) => new TextEncoder().encode(text);

function indexOfBytes(hay: Uint8Array, needle: Uint8Array, from = 0): number {
  outer: for (let i = from; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/** 묶음 안의 빈자리 위치. 같은 자리가 여러 번 나올 수 있다(헤더를 여러 파일이 포함하면) */
function slotOffsets(image: Uint8Array, slot: SecretSlot): number[] {
  const blank = encode(blankOf(slot));
  const found: number[] = [];
  for (let at = indexOfBytes(image, blank); at >= 0; at = indexOfBytes(image, blank, at + blank.length)) {
    if (image[at + blank.length] === 0) found.push(at);
  }
  return found;
}

/** 이 펌웨어 묶음에 있는 빈자리의 종류 */
export function findSlots(image: Uint8Array): SecretSlot[] {
  return SECRET_SLOTS.filter((slot) => slotOffsets(image, slot).length > 0);
}

export class SlotError extends Error {}

/** 넣기 전에 값을 본다. 문제가 있으면 사람에게 보일 말을 돌려준다 */
export function checkSecret(slot: SecretSlot, value: string): string | null {
  const bytes = encode(value);
  if (bytes.includes(0)) return `${slot.label}에 쓸 수 없는 글자가 있어요.`;
  if (bytes.length > slot.size - 1) return `${slot.label}이(가) 너무 길어요. ${slot.size - 1}바이트까지 넣을 수 있어요.`;
  if (value.startsWith(MARK)) return `${slot.label}을(를) 다시 적어 주세요.`;
  if (slot.id === "wifi_ssid" && bytes.length > 32) return "Wi-Fi 이름은 32바이트까지예요.";
  if (slot.id === "wifi_pass" && bytes.length > 63) return "Wi-Fi 비밀번호는 63자까지예요.";
  if (slot.id === "device_key" && value && !value.startsWith("dgk_")) return "기기 열쇠는 dgk_ 로 시작해요. '기기 데이터' 화면에서 본 열쇠를 넣어 주세요.";
  return null;
}

// ── ESP32 앱 이미지 ─────────────────────────────────────────────────
// 머리 24바이트(0xE9, 조각 수, …, 마지막 바이트 = 뒤에 SHA-256이 붙었는지) → 조각마다 [주소 4][길이 4][내용]
// → 16바이트 경계까지 0으로 채우고 마지막 바이트가 검사 값(0xEF에 모든 조각 내용을 XOR) → (있으면) 앞 전체의 SHA-256 32바이트.
// 부트로더는 켤 때 검사 값과 SHA-256을 확인한다. 내용을 바꾸면 둘 다 다시 맞춰야 켜진다.

const ESP_MAGIC = 0xe9;
const u32 = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;

export type EspImage = { segments: Array<{ start: number; end: number }>; checksumAt: number; hashAt: number | null; end: number };
/** ESP32 앱 이미지의 뼈대를 읽는다. 이미지가 아니거나 잘렸으면 null */
export function parseEspImage(image: Uint8Array): EspImage | null {
  if (image.length < 24 || image[0] !== ESP_MAGIC) return null;
  const count = image[1];
  if (count < 1 || count > 16) return null;
  let at = 24;
  const segments: EspImage["segments"] = [];
  for (let i = 0; i < count; i++) {
    if (at + 8 > image.length) return null;
    const length = u32(image, at + 4);
    const start = at + 8, end = start + length;
    if (end > image.length) return null;
    segments.push({ start, end });
    at = end;
  }
  const checksumAt = (Math.floor(at / 16) + 1) * 16 - 1;
  if (checksumAt >= image.length) return null;
  const hashed = image[23] === 1;
  const hashAt = hashed ? checksumAt + 1 : null;
  const end = hashed ? checksumAt + 1 + 32 : checksumAt + 1;
  if (end > image.length) return null;
  return { segments, checksumAt, hashAt, end };
}

export function espChecksum(image: Uint8Array, parsed: EspImage): number {
  let sum = 0xef;
  for (const s of parsed.segments) for (let i = s.start; i < s.end; i++) sum ^= image[i];
  return sum;
}

/**
 * 빈자리에 값을 써 넣은 사본을 돌려준다. 원본은 바꾸지 않는다.
 * 값을 주지 않은 자리는 0으로 비운다(펌웨어는 빈 글로 읽는다).
 * 빈자리가 조각 밖에 있거나 이미지가 깨져 있으면 넣지 않고 SlotError를 던진다(반쯤 고친 펌웨어를 올리지 않는다).
 */
export async function fillSlots(image: Uint8Array, values: SecretValues): Promise<{ image: Uint8Array; filled: SecretSlot["id"][] }> {
  const parsed = parseEspImage(image);
  if (!parsed) throw new SlotError("이 펌웨어는 값을 넣을 수 있는 모양이 아니에요.");
  if (espChecksum(image, parsed) !== image[parsed.checksumAt]) throw new SlotError("펌웨어 파일이 깨져 있어요. 펌웨어를 다시 만들어 주세요.");
  const out = image.slice();
  const filled: SecretSlot["id"][] = [];
  for (const slot of SECRET_SLOTS) {
    const offsets = slotOffsets(image, slot);
    if (!offsets.length) continue;
    const value = values[slot.id] ?? "";
    const problem = checkSecret(slot, value);
    if (problem) throw new SlotError(problem);
    const bytes = encode(value);
    for (const at of offsets) {
      if (!parsed.segments.some((s) => at >= s.start && at + slot.size <= s.end)) throw new SlotError("값을 넣을 자리가 펌웨어의 알 수 없는 곳에 있어요. 펌웨어를 다시 만들어 주세요.");
      out.fill(0, at, at + slot.size);
      out.set(bytes, at);
    }
    if (value) filled.push(slot.id);
  }
  out[parsed.checksumAt] = espChecksum(out, parsed);
  if (parsed.hashAt !== null) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", out.slice(0, parsed.hashAt) as unknown as ArrayBuffer));
    out.set(digest, parsed.hashAt);
  }
  return { image: out, filled };
}

// ── 사람이 secrets.h에 직접 적은 값 ─────────────────────────────────

/** 비밀 값을 담는 관례의 파일인가 (secrets.h, arduino_secrets.h, secrets.hpp. 예시 파일은 아니다) */
export const isSecretsFile = (path: string) => /(^|\/)(arduino_)?secrets\.(h|hpp)$/i.test(path);

/** 문자열 값의 내용을 지운다. #include 줄은 그대로 둔다. 줄 수와 이름은 같아서 컴파일은 된다 */
export function maskSecretLiterals(content: string): string {
  return content.split("\n").map((line) => /^[\s+\-]*(\d+\|\s)?\s*#\s*include\b/.test(line) ? line : line.replace(/"(?:[^"\\\n]|\\.)*"/g, '""').replace(/'(?:[^'\\\n]|\\.){2,}'/g, "''")).join("\n");
}
export const MASKED_NOTE = "이 파일의 값은 가렸어요. 비밀 값은 AI와 컴파일하는 곳으로 보내지 않아요.";

/**
 * 컴파일하는 곳으로 보낼 파일 묶음에서 비밀 값을 뺀다(묶음을 그 자리에서 고친다). 가린 파일 이름을 돌려준다.
 * - dalgrak_secrets.h를 포함하는 코드면 서버가 만든 헤더(값 없는 빈자리)를 넣는다.
 * - secrets.h는 예시 파일(secrets.example.h)이 있으면 그 내용으로, 없으면 값을 지운 것으로 바꾼다.
 */
export function stripSketchSecrets(files: Array<{ name: string; content: string }>): string[] {
  if (files.some((f) => /#\s*include\s*[<"]dalgrak_secrets\.h[>"]/.test(f.content))) {
    const at = files.findIndex((f) => f.name === SECRETS_HEADER);
    if (at >= 0) files[at] = { name: SECRETS_HEADER, content: secretsHeader() }; else files.push({ name: SECRETS_HEADER, content: secretsHeader() });
  }
  const example = files.find((f) => f.name === "secrets.example.h");
  const masked: string[] = [];
  for (const file of files) {
    if (!isSecretsFile(file.name)) continue;
    const safe = example && file.name === "secrets.h" ? example.content : maskSecretLiterals(file.content);
    if (safe !== file.content) masked.push(file.name);
    file.content = safe;
  }
  // secrets.h는 저장소에 올리지 않고 예시만 두는 것이 관례다. 소스가 찾는데 없으면 예시를 그 이름으로 넣는다
  if (example && !files.some((f) => f.name === "secrets.h") && files.some((f) => /#\s*include\s*"secrets\.h"/.test(f.content))) files.push({ name: "secrets.h", content: example.content });
  return masked;
}
export const MASKED_COMPILE_NOTE = (names: string[]) => `${names.join(", ")}에 적힌 값은 컴파일에 넣지 않았어요(비밀 값은 서버와 AI로 보내지 않아요). Wi-Fi 비밀번호와 기기 열쇠는 보드에 올릴 때 화면의 칸에 넣어요.`;
