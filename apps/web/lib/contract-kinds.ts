import type { ContractField, ContractMessage, DataContract } from "./project-types";

// 데이터 약속의 통신 방식·형식·값 종류.
//
// 무엇이든 글로 적어 저장할 수 있다. 여기 있는 이름은 '아는 것'의 목록이고, 아는 것이면 검사와 코드 만들기가 붙는다.
// 모르는 것은 거절하지 않고 그대로 두며, 검사하지 않았다고 말한다(contract.ts의 contractNotes).
// Node 모듈 없음: 화면도 같은 함수를 쓴다.

const squash = (t: string) => t.toLowerCase().replace(/[^a-z0-9가-힣]/g, "");

export const TRANSPORT_LABEL: Record<string, string> = {
  serial: "USB·시리얼", ble: "블루투스 LE", wifi_http: "Wi-Fi · HTTP", wifi_mqtt: "Wi-Fi · MQTT",
  espnow: "ESP-NOW 무선", websocket: "WebSocket", usb_hid: "USB 입력 장치(HID)", lora: "LoRa 무선",
  udp: "UDP", tcp: "TCP", i2c: "I2C 선", spi: "SPI 선", can: "CAN 선", none: "하드웨어 통신 없음"
};
const TRANSPORT_ALIAS: Record<string, string> = {
  serial: "serial", uart: "serial", usbserial: "serial", usbcdc: "serial", webserial: "serial",
  ble: "ble", blegatt: "ble", gatt: "ble", bluetoothle: "ble", bluetoothlowenergy: "ble", webbluetooth: "ble",
  wifihttp: "wifi_http", wifimqtt: "wifi_mqtt", mqtt: "wifi_mqtt",
  espnow: "espnow", websocket: "websocket", websockets: "websocket", ws: "websocket", wifiwebsocket: "websocket",
  usbhid: "usb_hid", hid: "usb_hid", lora: "lora", udp: "udp", tcp: "tcp", i2c: "i2c", spi: "spi", can: "can", canbus: "can", none: "none"
};
/** 아는 통신 방식이면 정해진 이름으로(ESP-NOW → espnow), 모르면 적은 그대로 */
export const transportOf = (raw: string): string => TRANSPORT_ALIAS[squash(raw)] ?? raw.trim();
export const knownTransport = (t: string): boolean => transportOf(t) in TRANSPORT_LABEL;
export const transportLabel = (t: string): string => TRANSPORT_LABEL[transportOf(t)] ?? t;
const RADIO = new Set(["ble", "wifi_http", "wifi_mqtt", "espnow", "websocket", "lora"]);
/** 선 없이 잇는 방식인가. 모르는 이름은 글에서 읽는다 */
export const isRadio = (t: string | undefined): boolean => !!t && (RADIO.has(transportOf(t)) || (!knownTransport(t) && /무선|블루투스|와이파이|esp-?now|ble|bluetooth|wi-?fi|lora|zigbee|thread|nrf24|radio/i.test(t)));

export const LINE_FORMATS = ["kv", "csv", "json"] as const;
const FORMAT_ALIAS: Record<string, string> = {
  kv: "kv", keyvalue: "kv", csv: "csv", json: "json", jsonl: "json", ndjson: "json",
  struct: "struct", cstruct: "struct", packedstruct: "struct", packedcstruct: "struct", binarystruct: "struct"
};
export const formatOf = (raw: string): string => FORMAT_ALIAS[squash(raw)] ?? raw.trim();
/** 한 줄 = 메시지 하나인 형식. 이 형식만 줄을 읽어 검사한다 */
export const isLineFormat = (f: string): f is (typeof LINE_FORMATS)[number] => (LINE_FORMATS as readonly string[]).includes(f);
export const isStructFormat = (f: string): boolean => f === "struct";
export const knownFormat = (f: string): boolean => isLineFormat(f) || isStructFormat(f);
export const FORMAT_LABEL: Record<string, string> = { kv: "이름=값", csv: "쉼표로 나눈 값", json: "JSON", struct: "정해진 크기의 묶음(struct)" };

// ─── 값의 종류 ────────────────────────────────────────────────────────

export type StructType = { c: string; size: number; count: number; kind: "int" | "bigint" | "float" | "bool" | "char"; view: string; py: string; signed: boolean };
const SCALAR: Record<string, Omit<StructType, "count">> = {
  int8: { c: "int8_t", size: 1, kind: "int", view: "Int8", py: "b", signed: true }, uint8: { c: "uint8_t", size: 1, kind: "int", view: "Uint8", py: "B", signed: false },
  int16: { c: "int16_t", size: 2, kind: "int", view: "Int16", py: "h", signed: true }, uint16: { c: "uint16_t", size: 2, kind: "int", view: "Uint16", py: "H", signed: false },
  int32: { c: "int32_t", size: 4, kind: "int", view: "Int32", py: "i", signed: true }, uint32: { c: "uint32_t", size: 4, kind: "int", view: "Uint32", py: "I", signed: false },
  int64: { c: "int64_t", size: 8, kind: "bigint", view: "BigInt64", py: "q", signed: true }, uint64: { c: "uint64_t", size: 8, kind: "bigint", view: "BigUint64", py: "Q", signed: false },
  float: { c: "float", size: 4, kind: "float", view: "Float32", py: "f", signed: true }, double: { c: "double", size: 8, kind: "float", view: "Float64", py: "d", signed: true },
  bool: { c: "bool", size: 1, kind: "bool", view: "Uint8", py: "?", signed: false }, char: { c: "char", size: 1, kind: "char", view: "Uint8", py: "s", signed: false }
};
const TYPE_ALIAS: Record<string, string> = { int: "int32", byte: "uint8", u8: "uint8", i8: "int8", u16: "uint16", i16: "int16", u32: "uint32", i32: "int32", u64: "uint64", i64: "int64", float32: "float", f32: "float", float64: "double", f64: "double", boolean: "bool", string: "char" };

/** struct에 넣을 수 있는 값 종류인가: uint8_t, int16, float, bool, char[16], uint8_t[6]. 크기를 모르면 null */
export function structType(type: string): StructType | null {
  const m = /^\s*([a-zA-Z0-9]+?)(?:_t)?\s*(?:\[\s*(\d{1,4})\s*\])?\s*$/.exec(type);
  if (!m) return null;
  const name = m[1].toLowerCase();
  const scalar = SCALAR[TYPE_ALIAS[name] ?? name];
  if (!scalar) return null;
  // 글자는 길이를 적어야 크기를 안다(char[16])
  if (scalar.kind === "char" && !m[2]) return null;
  const count = m[2] ? Number(m[2]) : 1;
  return count >= 1 ? { ...scalar, count } : null;
}
const LINE_TYPES = ["int", "float", "bool", "string", "enum"];
/** 줄 검사에서 값을 어떻게 읽을지. 모르는 종류면 null(값을 검사하지 않는다) */
export function lineType(type: string): "int" | "float" | "bool" | "string" | "enum" | null {
  if (LINE_TYPES.includes(type)) return type as "int";
  const s = structType(type);
  if (!s) return null;
  if (s.kind === "char") return "string";
  if (s.count > 1) return null;
  return s.kind === "bigint" ? "int" : s.kind;
}
export const isNumberField = (f: Pick<ContractField, "type">): boolean => { const t = lineType(f.type); return t === "int" || t === "float"; };

// ─── 정해진 크기의 묶음(struct) ───────────────────────────────────────

export type StructField = { field: ContractField; type: StructType; offset: number };
export type StructLayout = { fields: StructField[]; bytes: number };
/** 앞에서부터 빈칸 없이 붙인 자리와 전체 크기(작은 바이트가 앞). 크기를 모르는 값이 하나라도 있으면 null */
export function structLayout(m: Pick<ContractMessage, "fields">): StructLayout | null {
  if (!m.fields.length) return null;
  const fields: StructField[] = [];
  let offset = 0;
  for (const field of m.fields) {
    const type = structType(field.type);
    if (!type) return null;
    fields.push({ field, type, offset });
    offset += type.size * type.count;
  }
  return { fields, bytes: offset };
}
/** 늘 같은 값인 칸(값이 하나뿐인 칸). 크기가 같은 메시지를 받는 쪽이 이것으로 가른다 */
export function constantOf(f: ContractField): number | null {
  const type = structType(f.type);
  if (!type || type.count > 1 || type.kind === "char" || type.kind === "bigint") return null;
  const raw = f.values?.length === 1 ? Number(f.values[0]) : f.min != null && f.min === f.max ? f.min : NaN;
  return Number.isFinite(raw) ? raw : null;
}
/** 크기가 같고 늘 같은 값으로도 갈리지 않는, 같은 방향의 두 메시지 */
export function structClashes(c: Pick<DataContract, "messages">): Array<[string, string]> {
  const rows = c.messages.map((m) => ({ m, layout: structLayout(m) }));
  const out: Array<[string, string]> = [];
  rows.forEach((a, i) => rows.slice(i + 1).forEach((b) => {
    if (a.m.direction !== b.m.direction || !a.layout || !b.layout || a.layout.bytes !== b.layout.bytes) return;
    const split = a.layout.fields.some((f) => { const x = constantOf(f.field); const peer = b.layout!.fields.find((g) => g.offset === f.offset && g.type.c === f.type.c); const y = peer ? constantOf(peer.field) : null; return x !== null && y !== null && x !== y; });
    if (!split) out.push([a.m.id, b.m.id]);
  }));
  return out;
}

/** 16진수로 찍힌 바이트("01 2A ff", "0x01,0x2A"). 아니면 null */
export function hexBytes(text: string): Uint8Array | null {
  const clean = text.trim().replace(/0x/gi, "").replace(/[\s,:-]+/g, " ").trim();
  if (!clean) return null;
  const parts = clean.includes(" ") ? clean.split(" ") : clean.match(/../g) ?? [];
  if (!parts.length || (!clean.includes(" ") && clean.length % 2)) return null;
  return parts.every((p) => /^[0-9a-f]{1,2}$/i.test(p)) ? Uint8Array.from(parts, (p) => parseInt(p, 16)) : null;
}
/** 바이트를 이름마다의 값으로. 크기가 맞을 때만 부른다 */
export function decodeStruct(layout: StructLayout, bytes: Uint8Array): Record<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const read = (t: StructType, at: number): string => {
    if (t.kind === "bigint") return String(t.signed ? view.getBigInt64(at, true) : view.getBigUint64(at, true));
    const n = (view as unknown as Record<string, (at: number, little: boolean) => number>)[`get${t.view}`](at, true);
    return t.c === "float" ? String(Number(n.toPrecision(7))) : String(n);
  };
  return Object.fromEntries(layout.fields.map(({ field, type, offset }) => {
    if (type.kind === "char") { const raw = bytes.subarray(offset, offset + type.count); const end = raw.indexOf(0); return [field.name, new TextDecoder().decode(end < 0 ? raw : raw.subarray(0, end))]; }
    return [field.name, Array.from({ length: type.count }, (_, i) => read(type, offset + i * type.size)).join(",")];
  }));
}

/** 코드에 쓰는 이름으로(영문·숫자·밑줄) */
export const codeName = (t: string): string => t.replace(/[^A-Za-z0-9_]/g, "_").replace(/^([0-9])/, "_$1") || "value";
/** 다른 칸과 겹치지 않는 코드 이름들 */
export function codeNames(fields: ContractField[]): string[] {
  const seen = new Map<string, number>();
  return fields.map((f) => { const name = codeName(f.name); const n = (seen.get(name) ?? 0) + 1; seen.set(name, n); return n > 1 ? `${name}_${n}` : name; });
}
