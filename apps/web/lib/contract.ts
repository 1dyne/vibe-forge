import type { ContractField, ContractMessage, DataContract, LocalProject } from "./project-types";
import { codeName, codeNames, constantOf, decodeStruct, FORMAT_LABEL, formatOf, hexBytes, isLineFormat, isStructFormat, knownFormat, knownTransport, lineType, structClashes, structLayout, structType, transportLabel, transportOf, type StructLayout } from "./contract-kinds";

// 펌웨어 ↔ 앱 데이터 약속 검사. 같은 함수가 서버(MCP·저장 검사)와 브라우저(로그 붙여넣기 검사기)에서 돈다.
//
// 통신 방식과 형식은 무엇이든 적을 수 있다. 줄 형식(kv·csv·json)은 줄마다, struct는 16진수로 찍은 바이트를 검사한다.
// 그 밖의 형식은 저장하고 '검사하지 않았어요'라고 말한다(unchecked). 틀렸다고도 맞다고도 하지 않는다.

/** unchecked: 형식을 몰라 판정하지 않은 줄 */
export type LineResult = { line: string; ok: boolean; messageId: string | null; direction: ContractMessage["direction"] | null; values: Record<string, string>; errors: string[]; unchecked?: boolean };
export const UNCHECKED_FORMAT = "모르는 형식이라 검사하지 않았어요";
/** 이 약속의 실제 줄을 검사할 수 있나 */
export const canCheckLines = (c: Pick<DataContract, "format" | "messages">): boolean => c.messages.length > 0 && (isLineFormat(c.format) || (isStructFormat(c.format) && c.messages.some((m) => structLayout(m))));

function matchMessage(c: Pick<DataContract, "format" | "messages">, line: string, dir?: ContractMessage["direction"]) {
  const cands = c.messages.filter((m) => (!dir || m.direction === dir) && line.startsWith(m.prefix));
  return cands.sort((a, b) => b.prefix.length - a.prefix.length)[0] ?? null;
}

function parseValues(format: DataContract["format"], m: ContractMessage, line: string): { values: Record<string, string>; errors: string[] } {
  const values: Record<string, string> = {}, errors: string[] = [];
  if (format === "json") {
    try { const o = JSON.parse(line) as Record<string, unknown>; for (const f of m.fields) if (o[f.name] !== undefined) values[f.name] = typeof o[f.name] === "string" ? String(o[f.name]) : JSON.stringify(o[f.name]); }
    catch { errors.push("JSON으로 읽을 수 없어요 (따옴표·중괄호 확인)"); }
  } else if (format === "csv") {
    const rest = line.slice(m.prefix.length).replace(/^,/, "").split(",");
    if (rest.length !== m.fields.length) errors.push(`값이 ${m.fields.length}개여야 하는데 ${rest.length}개예요`);
    m.fields.forEach((f, i) => { if (rest[i] !== undefined) values[f.name] = rest[i].trim(); });
  } else {
    for (const part of line.split(";")) { const k = part.indexOf("="); if (k > 0) values[part.slice(0, k).trim()] = part.slice(k + 1).trim(); else if (part.trim()) errors.push(`"${part}"에 = 가 없어요`); }
    const extra = Object.keys(values).filter((k) => !m.fields.some((f) => f.name === k));
    if (extra.length) errors.push(`약속에 없는 이름: ${extra.join(", ")}`);
  }
  return { values, errors };
}

function checkField(f: ContractField, raw: string | undefined): string | null {
  if (raw === undefined || raw === "") return `${f.name} 값이 없어요`;
  const type = lineType(f.type);
  if (type === "int") { if (!/^-?\d+$/.test(raw)) return `${f.name}=${raw}는 정수가 아니에요`; }
  if (type === "float") { if (!/^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(raw)) return `${f.name}=${raw}는 숫자가 아니에요`; }
  if (type === "bool") { if (!["0", "1", "true", "false"].includes(raw)) return `${f.name}=${raw}는 0/1(또는 true/false)이어야 해요`; }
  if (f.values?.length && !f.values.includes(raw)) return `${f.name}=${raw}는 ${f.values.join("/")} 중 하나여야 해요`;
  if (type === "int" || type === "float") { const n = Number(raw); if (f.min != null && n < f.min) return `${f.name}=${raw}가 최소 ${f.min}보다 작아요`; if (f.max != null && n > f.max) return `${f.name}=${raw}가 최대 ${f.max}보다 커요`; }
  return null;
}

/** struct: 16진수로 찍은 바이트 한 묶음을 크기와 늘 같은 값으로 가려 읽는다 */
function validateStruct(c: Pick<DataContract, "format" | "messages">, line: string, dir?: ContractMessage["direction"]): LineResult {
  const none = (errors: string[], unchecked?: boolean): LineResult => ({ line, ok: false, messageId: null, direction: null, values: {}, errors, ...(unchecked ? { unchecked: true } : {}) });
  const bytes = hexBytes(line);
  if (!bytes) return none(["받은 바이트를 16진수로 찍은 줄(예: 01 2A FF)만 검사해요"]);
  const rows = c.messages.filter((m) => !dir || m.direction === dir).flatMap((m) => { const layout = structLayout(m); return layout ? [{ m, layout }] : []; });
  if (!rows.length) return none(["크기를 모르는 값이 있어 검사하지 않았어요"], true);
  const same = rows.filter((r) => r.layout.bytes === bytes.length);
  if (!same.length) return none([`${bytes.length}바이트인 메시지가 약속에 없어요 (${rows.map((r) => `${r.m.id} ${r.layout.bytes}바이트`).join(", ")})`]);
  const read = same.map(({ m, layout }) => {
    const values = decodeStruct(layout, bytes);
    const own = layout.fields.every(({ field }) => { const fixed = constantOf(field); return fixed === null || Number(values[field.name]) === fixed; });
    return { m, values, own };
  });
  const hit = read.find((r) => r.own) ?? read[0];
  const errors = hit.m.fields.flatMap((f) => { const e = hit.values[f.name] === "" ? null : checkField(f, hit.values[f.name]); return e ? [e] : []; });
  return { line, ok: errors.length === 0, messageId: hit.m.id, direction: hit.m.direction, values: hit.values, errors };
}

export function validateLine(c: Pick<DataContract, "format" | "messages">, raw: string, dir?: ContractMessage["direction"]): LineResult {
  const line = raw.replace(/\r?\n$/, "").trim();
  if (isStructFormat(c.format)) return validateStruct(c, line, dir);
  if (!isLineFormat(c.format)) return { line, ok: false, messageId: null, direction: null, values: {}, errors: [UNCHECKED_FORMAT], unchecked: true };
  const m = matchMessage(c, line, dir);
  if (!m) return { line, ok: false, messageId: null, direction: null, values: {}, errors: [`어느 약속 메시지에도 안 맞아요 (시작: ${c.messages.filter((x) => !dir || x.direction === dir).map((x) => `"${x.prefix}"`).join(", ")})`] };
  const { values, errors } = parseValues(c.format, m, line);
  for (const f of m.fields) { const e = checkField(f, values[f.name]); if (e) errors.push(e); }
  return { line, ok: errors.length === 0, messageId: m.id, direction: m.direction, values, errors };
}

/** 로그 여러 줄 검사. 빈 줄·'#'로 시작하는 줄·부팅 잡음(약속 prefix가 없는 줄)은 ignoreNoise면 건너뛴다 */
export function validateLog(c: Pick<DataContract, "format" | "messages">, text: string, opts: { dir?: ContractMessage["direction"]; ignoreNoise?: boolean } = {}) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  const results = lines.map((l) => validateLine(c, l, opts.dir)).filter((r) => !(opts.ignoreNoise && !r.messageId));
  const seen = new Set(results.filter((r) => r.ok).map((r) => r.messageId));
  const missing = c.messages.filter((m) => (!opts.dir || m.direction === opts.dir) && !seen.has(m.id)).map((m) => m.id);
  // 형식을 모르면 줄을 세지 않는다: 안 맞는 줄도, 빠진 메시지도 아니다
  if (!canCheckLines(c)) return { results: lines.map((l) => validateLine(c, l, opts.dir)), ok: 0, total: 0, missing: [] as string[], unchecked: true };
  return { results, ok: results.filter((r) => r.ok).length, total: results.length, missing, unchecked: false };
}

/** 줄 형식의 메시지에서 비운 시작 글자를 채운다. 예시가 있으면 예시의 시작을, 없으면 kv는 첫 이름=, csv는 id, json은 {"t":"id" */
export function defaultPrefix(format: string, m: Pick<ContractMessage, "id" | "fields" | "example">): string {
  const seen = m.example && { kv: /^[^=;]+=/, csv: /^[^,]+/, json: /^\{\s*"[^"]+"\s*:\s*"[^"]*"|^\{\s*"[^"]+"/ }[format]?.exec(m.example.trim())?.[0];
  if (seen) return seen;
  if (format === "kv") return m.fields.length ? `${m.fields[0].name}=` : "";
  if (format === "csv") return m.id;
  return format === "json" ? `{"t":"${m.id}"` : "";
}

/** 약속을 저장하기 전 자기 검사: 예시 줄이 자기 규칙에 맞아야 한다 */
export function selfCheck(c: Pick<DataContract, "format" | "messages" | "transport" | "baud">): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const m of c.messages) {
    if (ids.has(m.id)) problems.push(`메시지 id ${m.id}가 중복돼요`); ids.add(m.id);
    if (!isLineFormat(c.format)) continue;
    if (!m.example) continue;
    const r = validateLine(c, m.example, m.direction);
    if (!r.ok || r.messageId !== m.id) problems.push(`${m.id}의 예시 "${m.example}"가 약속과 안 맞아요: ${r.errors.join(" / ") || `${r.messageId} 메시지로 읽혀요`}`);
    if (m.fields.some((f) => f.type === "enum" && !f.values?.length)) problems.push(`${m.id}: enum 필드는 values가 필요해요`);
  }
  if (!isLineFormat(c.format)) return problems;
  for (const a of c.messages) for (const b of c.messages) if (a !== b && a.direction === b.direction && b.prefix.startsWith(a.prefix) && a.prefix === b.prefix) problems.push(`${a.id}와 ${b.id}의 시작 글자가 같아 구분할 수 없어요`);
  if (c.transport === "serial" && !c.baud) problems.push("시리얼이면 통신 속도(baud, 예: 115200)를 정해요");
  return problems;
}

export type ContractFinding = { side: "contract" | "firmware" | "sw" | "tests"; level: "ok" | "warn" | "fail" | "unknown"; text: string };

const bytesOf = (text: string) => new TextEncoder().encode(text).length;
/** 저장은 하되 사람과 AI에게 알릴 것: 몰라서 검사하지 않은 것과, 그 통신 방식의 크기 한도 */
export function contractNotes(c: Pick<DataContract, "transport" | "format" | "baud" | "messages" | "description">): ContractFinding[] {
  const out: ContractFinding[] = [];
  const add = (level: ContractFinding["level"], text: string) => out.push({ side: "contract", level, text });
  if (!knownTransport(c.transport)) add("unknown", `통신 방식 '${c.transport}'은 달그락이 모르는 값이라 적은 그대로 저장하고 검사하지 않았어요`);
  if (!knownFormat(c.format)) add("unknown", `형식 '${c.format}'은 달그락이 모르는 값이라 적은 그대로 저장했어요. 실제로 오간 값과 예시는 검사하지 않았어요`);
  if (!c.messages.length) add("unknown", `메시지 목록이 없어 검사하지 않았어요${c.description ? ". 설명 글만 저장했어요" : ""}`);
  if (isLineFormat(c.format)) {
    const bare = c.messages.filter((m) => !m.example).map((m) => m.id);
    if (bare.length) add("unknown", `예시가 없어 검사하지 않은 메시지: ${bare.join(", ")}`);
    const odd = c.messages.flatMap((m) => m.fields.filter((f) => !lineType(f.type)).map((f) => `${m.id}.${f.name}(${f.type})`));
    if (odd.length) add("unknown", `값의 종류를 몰라 값은 검사하지 않은 곳: ${odd.join(", ")}`);
  }
  if (isStructFormat(c.format)) {
    const odd = c.messages.flatMap((m) => m.fields.filter((f) => !structType(f.type)).map((f) => `${m.id}.${f.name}(${f.type})`));
    if (odd.length) add("unknown", `크기를 몰라 검사하지 않고 코드도 만들지 않은 곳: ${odd.join(", ")}. 글자는 char[16]처럼 길이를 적으면 돼요`);
    for (const [a, b] of structClashes(c)) add("warn", `${a}와 ${b}의 크기가 같아 받는 쪽이 구분할 수 없어요. 맨 앞에 늘 같은 값인 칸(예: kind uint8_t, values ["1"])을 하나씩 두면 구분돼요`);
  }
  const transport = transportOf(c.transport);
  for (const m of c.messages) {
    const size = isStructFormat(c.format) ? structLayout(m)?.bytes ?? null : isLineFormat(c.format) && m.example ? bytesOf(m.example) + 1 : null;
    if (size === null) continue;
    if (transport === "espnow" && size > 1470) add("warn", `${m.id}가 ${size}바이트예요. ESP-NOW는 한 번에 1470바이트까지라 나눠 보내야 해요`);
    else if (transport === "espnow" && size > 250) add("warn", `${m.id}가 ${size}바이트예요. 예전 판의 ESP-NOW는 한 번에 250바이트까지라, 두 보드의 판을 확인하거나 나눠 보내요`);
    if (transport === "ble" && isStructFormat(c.format) && size > 20) add("warn", `${m.id}가 ${size}바이트예요. 블루투스는 따로 맞추지 않으면 한 번에 20바이트까지라, 이을 때 크기를 늘리거나 나눠 보내요`);
  }
  if (transport === "serial" && !c.baud && !isLineFormat(c.format)) add("warn", "통신 속도(baud)가 비어 있어요. 선(UART)으로 이으면 양쪽을 같은 속도로 맞춰요");
  return out;
}

/** 설계물끼리 대조: 펌웨어 코드, SW 명세, 테스트 계획 */
export function crossCheck(project: LocalProject): ContractFinding[] {
  const c = project.dataContract; if (!c) return [];
  const out: ContractFinding[] = contractNotes(c);
  const fw = (project.build?.artifacts ?? []).find((a) => a.kind === "firmware")?.content ?? (project.workspaceFiles ?? []).find((f) => /\.ino$/i.test(f.filename))?.content;
  if (!fw) out.push({ side: "firmware", level: "unknown", text: "펌웨어 코드가 아직 없어 대조하지 못했어요" });
  else {
    if (c.transport === "serial") {
      const baud = /Serial\.begin\(\s*(\d+)\s*\)/.exec(fw)?.[1];
      out.push(!baud ? { side: "firmware", level: "fail", text: "펌웨어에 Serial.begin(…)이 없어요" } : Number(baud) !== c.baud ? { side: "firmware", level: "fail", text: `통신 속도가 달라요: 펌웨어 ${baud}, 약속 ${c.baud}` } : { side: "firmware", level: "ok", text: `통신 속도 ${baud} 일치` });
    }
    if (isStructFormat(c.format)) {
      for (const m of c.messages) {
        const has = new RegExp(`\\b(${typeName(m)}|parse_${m.id}|send_${m.id})\\b`).test(fw);
        out.push(has ? { side: "firmware", level: "ok", text: `${m.id}: 펌웨어가 약속의 묶음을 써요` } : { side: "firmware", level: "warn", text: `${m.id}: 펌웨어에서 약속의 묶음(${typeName(m)})을 쓰는 코드가 안 보여요` });
      }
    } else if (!isLineFormat(c.format)) {
      if (c.messages.length) out.push({ side: "firmware", level: "unknown", text: `${UNCHECKED_FORMAT}. 펌웨어가 약속대로 보내고 받는지는 사람이 확인해요` });
    } else for (const m of c.messages) {
      const lit = m.prefix.replace(/[{"]/g, "").slice(0, 24);
      const has = lit.length > 0 && fw.includes(lit);
      out.push(has ? { side: "firmware", level: "ok", text: `${m.id}: 펌웨어에 "${m.prefix}" 처리 코드가 있어요` } : { side: "firmware", level: m.direction === "device_to_app" ? "fail" : "warn", text: `${m.id}: 펌웨어에서 "${m.prefix}"로 ${m.direction === "device_to_app" ? "보내는" : "받는"} 코드가 안 보여요` });
    }
  }
  const sw = project.swInterface;
  if (!sw) out.push({ side: "sw", level: "unknown", text: "SW 명세서가 아직 없어요" });
  else {
    // 둘 다 아는 이름일 때만 다르다고 말한다. 'ESP-NOW + USB'처럼 여럿을 적은 글은 같은지 판정하지 못한다
    out.push(transportOf(sw.transport) === transportOf(c.transport) ? { side: "sw", level: "ok", text: `통신 방식 ${c.transport} 일치` }
      : knownTransport(sw.transport) && knownTransport(c.transport) ? { side: "sw", level: "fail", text: `통신 방식이 달라요: SW ${sw.transport}, 약속 ${c.transport}` }
      : { side: "sw", level: "unknown", text: `통신 방식이 같은지 검사하지 않았어요: SW ${sw.transport}, 약속 ${c.transport}` });
    if (!isLineFormat(c.format)) { out.push({ side: "sw", level: "unknown", text: `줄 형식이 아니라 SW 명세의 예시는 검사하지 않았어요` }); return out; }
    const candidates = sw.format.split(/\n|\\n|`|'|"(?=\s)/).map((x) => x.trim()).filter((x) => c.messages.some((m) => x.startsWith(m.prefix)));
    for (const l of candidates) { const r = validateLine(c, l); out.push(r.ok ? { side: "sw", level: "ok", text: `SW 명세 예시 "${l}" 일치` } : { side: "sw", level: "fail", text: `SW 명세 예시 "${l}": ${r.errors.join(" / ")}` }); }
    if (!candidates.length) out.push({ side: "sw", level: "warn", text: `SW 명세의 형식(${sw.format.slice(0, 60)})에서 약속 메시지 예시를 찾지 못했어요. 명세를 약속 기준으로 다시 써 주세요` });
  }
  if (!isLineFormat(c.format)) return out;
  const serial = (project.testPlan?.cases ?? []).flatMap((t) => (t.expect.serial ?? []).map((l) => ({ t, l })));
  const relevant = serial.filter(({ l }) => c.messages.some((m) => l.startsWith(m.prefix.slice(0, 1))));
  for (const { t, l } of relevant) { const r = validateLine(c, l, "device_to_app"); out.push(r.ok ? { side: "tests", level: "ok", text: `테스트 ${t.id}의 기대 "${l}" 일치` } : { side: "tests", level: "warn", text: `테스트 ${t.id}의 기대 "${l}": ${r.errors.join(" / ")}` }); }
  return out;
}

// 생성 코드에 들어가는 사용자 글: 주석은 한 줄로·주석 닫기 기호 제거, 문자열은 이스케이프
const note = (t: string | undefined) => (t ?? "").replace(/[\r\n]+/g, " ").replace(/\*\//g, "* /").slice(0, 200);
const cstr = (t: string) => t.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]/g, "");
const cType = (f: ContractField) => { if (["float", "int", "bool", "string", "enum"].includes(f.type)) return f.type === "float" ? "float" : f.type === "int" || f.type === "bool" ? "int" : "const char*"; const s = structType(f.type); return s && s.count === 1 && s.kind !== "char" ? s.c : "const char*"; };
/** JSON에서 따옴표로 싸는 값. 모르는 종류(object, array)는 부르는 쪽이 만든 JSON을 그대로 넣는다 */
const quoted = (f: ContractField) => f.type === "string" || f.type === "enum" || lineType(f.type) === "string";
const tsType = (f: ContractField, format = "") => {
  const s = isStructFormat(format) ? structType(f.type) : null;
  if (s) { const one = s.kind === "bigint" ? "bigint" : s.kind === "bool" ? "boolean" : "number"; return s.kind === "char" ? "string" : s.count > 1 ? `${one}[]` : one; }
  const t = lineType(f.type);
  return t === "int" || t === "float" ? "number" : t === "bool" ? "boolean" : t === "enum" ? (f.values ?? []).map((v) => JSON.stringify(v)).join(" | ") || "string" : t === null && format === "json" ? "unknown" : "string";
};
const typeName = (m: Pick<ContractMessage, "id">) => `${m.id[0].toUpperCase()}${m.id.slice(1)}Msg`;
const jsKey = (name: string) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : JSON.stringify(name));
/** 설명 글을 주석 여러 줄로. 긴 글도 자르지 않는다 */
const prose = (mark: string, text: string | undefined) => (text ?? "").split(/\r?\n/).filter((l) => l.trim()).map((l) => `${mark} ${l.replace(/\*\//g, "* /")}`);
const headLine = (c: DataContract) => `방식: ${note(c.transport)}${c.baud ? ` · ${c.baud}bps` : ""} · 형식: ${note(c.format)}${isLineFormat(c.format) ? " · 한 줄 = 메시지 하나" : ""}`;
/** 메시지가 오가는 자리(블루투스 특성 번호, MQTT 주제, 주소)의 상수 */
const channels = (c: DataContract) => c.messages.filter((m) => m.channel).map((m) => `static const char* const CH_${codeName(m.id).toUpperCase()} = "${cstr(m.channel!)}"; // ${note(m.description)}`);

/** struct 한 묶음의 모양과 읽기 함수. ESP-NOW면 보내기 함수도 */
function structCode(m: ContractMessage, layout: StructLayout, espnow: boolean): string {
  const name = typeName(m), names = codeNames(m.fields);
  const fixed = layout.fields.flatMap(({ field }, i) => { const v = constantOf(field); return v === null ? [] : [{ name: names[i], v }]; });
  const rows = layout.fields.map(({ field, type }, i) => { const v = constantOf(field); return `  ${type.c} ${names[i]}${type.count > 1 || type.kind === "char" ? `[${type.count}]` : ""}${v === null ? "" : ` = ${v}`};${field.unit || field.min != null || field.max != null || (field.values?.length ?? 0) > 1 ? ` // ${note([field.unit, field.min != null || field.max != null ? `${field.min ?? ""}~${field.max ?? ""}` : "", field.values?.join("/")].filter(Boolean).join(" · "))}` : ""}`; });
  return `// ${note(m.description)}${m.every ? ` (${note(m.every)})` : ""}${m.example ? `\n// 예: ${note(m.example)}` : ""}
struct __attribute__((packed)) ${name} {
${rows.join("\n")}
};
static_assert(sizeof(${name}) == ${layout.bytes}, "${m.id} size");
/** 받은 바이트가 ${m.id}이면 out에 담고 true */
inline bool parse_${m.id}(const uint8_t* data, int len, ${name}& out) {
  if (len != (int)sizeof(${name})) return false;
  memcpy(&out, data, sizeof(${name}));
  return ${fixed.map((f) => `out.${f.name} == ${f.v}`).join(" && ") || "true"};
}${espnow ? `
#if defined(ESP32) || defined(ESP_PLATFORM)
/** mac의 보드로 보내요. 모두에게 보내려면 FF:FF:FF:FF:FF:FF. 먼저 esp_now_init()과 esp_now_add_peer()를 불러요 */
inline esp_err_t send_${m.id}(const uint8_t* mac, const ${name}& msg) { return esp_now_send(mac, (const uint8_t*)&msg, sizeof(msg)); }
#endif` : ""}`;
}

/** 펌웨어에 넣을 헤더: 속도·시작 글자 상수와 보내는 함수. space: 한 장치에 약속이 여럿일 때 이름이 겹치지 않게 묶는 이름(줄 형식의 시리얼에는 쓰지 않는다) */
export function contractHeader(c: DataContract, project: Pick<LocalProject, "name">, space?: string): string {
  if (transportOf(c.transport) !== "serial" || !isLineFormat(c.format)) return otherHeader(c, project, space);
  const send = c.messages.filter((m) => m.direction === "device_to_app").map((m) => {
    const names = codeNames(m.fields);
    const args = m.fields.map((f, i) => `${cType(f)} ${names[i]}`).join(", ");
    const body = c.format === "json"
      ? `  Serial.print("${cstr(jsonStart(m).start)}");\n${m.fields.map((f, i) => `  Serial.print("${i || jsonStart(m).tag ? "," : ""}${cstr(JSON.stringify(f.name))}:"); ${quoted(f) ? `Serial.print("\\""); Serial.print(${names[i]}); Serial.print("\\"");` : `Serial.print(${names[i]});`}`).join("\n")}\n  Serial.println("}");`
      : c.format === "csv"
        ? `  Serial.print("${cstr(m.prefix)}");\n${m.fields.map((_, i) => `  Serial.print(","); Serial.print(${names[i]});`).join("\n")}\n  Serial.println();`
        : `${m.fields.map((f, i) => `  Serial.print("${i ? ";" : ""}${cstr(f.name)}="); Serial.print(${names[i]});`).join("\n")}\n  Serial.println();`;
    return `// ${note(m.description)}${m.every ? ` (${note(m.every)})` : ""}\n// 예: ${note(m.example)}\ninline void send_${m.id}(${args}) {\n${body}\n}`;
  }).join("\n\n");
  const recv = c.messages.filter((m) => m.direction === "app_to_device").map((m) => `// 받기: ${note(m.description)} · 예: ${note(m.example)}\nconst char* MSG_${m.id.toUpperCase()} = "${cstr(m.prefix)}";`).join("\n");
  return `// ${note(project.name)} · 데이터 약속 (달그락 대장간이 만든 파일, 손으로 고치지 말고 약속을 고쳐 다시 받기)
// 방식: ${c.transport}${c.baud ? ` · ${c.baud}bps` : ""} · 형식: ${c.format} · 한 줄 = 메시지 하나
#pragma once
#include <Arduino.h>
${prose("//", c.description).map((l) => `${l}\n`).join("")}${channels(c).map((l) => `${l}\n`).join("")}${c.baud ? `const long CONTRACT_BAUD = ${c.baud}; // setup()에서 Serial.begin(CONTRACT_BAUD);` : ""}

${send}

${recv}
`;
}

/** JSON 줄의 시작. 시작 글자가 {"이름":"값" 모양이면 그대로 쓴다(이름표가 t가 아니어도 된다) */
export function jsonStart(m: ContractMessage): { start: string; tag: { key: string; value: string } | null } {
  const hit = /^\{\s*"([^"\\]+)"\s*:\s*"([^"\\]*)"\s*,?$/.exec(m.prefix);
  if (hit) return { start: `{"${hit[1]}":"${hit[2]}"`, tag: { key: hit[1], value: hit[2] } };
  // 시작 글자가 첫 값의 이름이면(예: {"id") 이름표를 따로 넣지 않는다
  const first = /^\{\s*"([^"\\]+)"?\s*:?$/.exec(m.prefix)?.[1];
  if (first && m.fields[0]?.name === first) return { start: "{", tag: null };
  return { start: `{"t":"${m.id}"`, tag: { key: "t", value: m.id } };
}

/** 시리얼 줄이 아닌 약속의 헤더: 통신 방식에 매이지 않는 묶음·글 만들기. 시리얼로 찍는 코드는 넣지 않는다 */
function otherHeader(c: DataContract, project: Pick<LocalProject, "name">, space?: string): string {
  const espnow = transportOf(c.transport) === "espnow";
  const blocks: string[] = [];
  if (isStructFormat(c.format)) {
    for (const m of c.messages) {
      const layout = structLayout(m);
      blocks.push(layout ? structCode(m, layout, espnow) : `// ${m.id}: ${note(m.description)}\n// 크기를 모르는 값이 있어 코드를 만들지 않았어요: ${note(m.fields.map((f) => `${f.name}(${f.type})`).join(", "))}`);
    }
  } else if (isLineFormat(c.format)) {
    for (const m of c.messages) {
      const names = codeNames(m.fields);
      const add = (text: string) => `  s += "${cstr(text)}";`;
      const tag = jsonStart(m);
      const body = c.format === "json"
        ? [`  String s = "${cstr(tag.start)}";`, ...m.fields.map((f, i) => `${add(`${i || tag.tag ? "," : ""}${JSON.stringify(f.name)}:${quoted(f) ? '"' : ""}`)} s += String(${names[i]});${quoted(f) ? add('"') : ""}`), add("}")]
        : c.format === "csv" ? [`  String s = "${cstr(m.prefix)}";`, ...names.map((n) => `  s += ","; s += String(${n});`)]
        : ["  String s;", ...m.fields.map((f, i) => `${add(`${i ? ";" : ""}${f.name}=`)} s += String(${names[i]});`)];
      blocks.push(`// ${note(m.description)}${m.every ? ` (${note(m.every)})` : ""}${m.example ? `\n// 예: ${note(m.example)}` : ""}\nstatic const char* const MSG_${m.id.toUpperCase()} = "${cstr(m.prefix)}"; // 받은 글의 시작\ninline String make_${m.id}(${m.fields.map((f, i) => `${cType(f)} ${names[i]}`).join(", ")}) {\n${body.join("\n")}\n  return s;\n}`);
    }
  } else {
    blocks.push(`// 달그락이 모르는 형식이라 읽고 보내는 코드는 만들지 않았어요. 아래 약속대로 직접 써요.`, ...c.messages.map((m) => [`// ${m.id} (${m.direction === "device_to_app" ? "보내기" : "받기"}): ${note(m.description)}${m.every ? ` (${note(m.every)})` : ""}`, ...m.fields.map((f) => `//   ${note(f.name)}: ${note(f.type)}${f.unit ? ` ${note(f.unit)}` : ""}${f.min != null || f.max != null ? ` ${f.min ?? ""}~${f.max ?? ""}` : ""}${f.values?.length ? ` ${note(f.values.join("/"))}` : ""}`), ...(m.example ? [`//   예: ${note(m.example)}`] : [])].join("\n")));
  }
  const code = [...channels(c), ...blocks].join("\n\n");
  return `// ${note(project.name)} · 데이터 약속 (달그락 대장간이 만든 파일, 손으로 고치지 말고 약속을 고쳐 다시 받기)
// ${headLine(c)}
${prose("//", c.description).map((l) => `${l}\n`).join("")}#pragma once
#include <Arduino.h>
${espnow && isStructFormat(c.format) ? "#if defined(ESP32) || defined(ESP_PLATFORM)\n#include <esp_now.h>\n#endif\n" : ""}${c.baud ? `const long CONTRACT_BAUD = ${c.baud};\n` : ""}
${space ? `// 약속이 여럿인 장치에서 이름이 겹치지 않게 묶었어요. 예: ${space}::${isStructFormat(c.format) && c.messages[0] ? typeName(c.messages[0]) : "이름"}\nnamespace ${space} {\n\n${code}\n\n}  // namespace ${space}` : code}
`;
}

/** struct 약속의 앱 코드: 바이트 읽기와 만들기(작은 바이트가 앞) */
function structTs(m: ContractMessage, layout: StructLayout): string {
  const fixed = (f: ContractField) => constantOf(f);
  const args = m.fields.filter((f) => fixed(f) === null);
  const local = codeNames(args);
  const get = ({ field, type, offset }: StructLayout["fields"][number]) => type.kind === "char" ? `new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + ${offset}, ${type.count})).split("\\0")[0]`
    : ((one: (at: string) => string) => type.count > 1 ? `Array.from({ length: ${type.count} }, (_, i) => ${one(`${offset} + i * ${type.size}`)})` : one(String(offset)))((at) => type.kind === "bool" ? `view.getUint8(${at}) !== 0` : `view.get${type.view}(${at}${type.size > 1 ? ", true" : ""})`);
  const put = ({ field, type, offset }: StructLayout["fields"][number]) => {
    const v = fixed(field); const value = v !== null ? String(v) : local[args.indexOf(field)];
    if (type.kind === "char") return `  bytes.set(new TextEncoder().encode(${value}).slice(0, ${type.count}), ${offset});`;
    const one = (at: string, x: string) => `view.set${type.view}(${at}, ${type.kind === "bool" && v === null ? `${x} ? 1 : 0` : x}${type.size > 1 ? ", true" : ""});`;
    return type.count > 1 ? `  for (let i = 0; i < ${type.count}; i++) ${one(`${offset} + i * ${type.size}`, `${value}[i]`)}` : `  ${one(String(offset), value)}`;
  };
  const guards = layout.fields.flatMap(({ field, type, offset }) => { const v = fixed(field); return v === null ? [] : [`view.get${type.view}(${offset}${type.size > 1 ? ", true" : ""}) !== ${v}`]; });
  return `/** 바이트를 읽어 ${m.id}로. 크기나 늘 같은 값이 다르면 null */
export function parse_${m.id}(data: ArrayBuffer | ArrayBufferView): ${typeName(m)} | null {
  const view = ArrayBuffer.isView(data) ? new DataView(data.buffer, data.byteOffset, data.byteLength) : new DataView(data);
  if (view.byteLength !== ${layout.bytes}${guards.length ? ` || ${guards.join(" || ")}` : ""}) return null;
  return { id: "${m.id}", ${layout.fields.map((f) => `${jsKey(f.field.name)}: ${get(f)}`).join(", ")} };
}
/** ${m.id}의 바이트 ${layout.bytes}개 만들기 */
export function make_${m.id}(${args.map((f, i) => `${local[i]}: ${tsType(f, "struct")}`).join(", ")}): Uint8Array {
  const bytes = new Uint8Array(${layout.bytes});
  const view = new DataView(bytes.buffer);
${layout.fields.map(put).join("\n")}
  return bytes;
}`;
}

/** 앱(웹)에 넣을 TypeScript: 타입과 한 줄 읽기 함수 */
export function contractTs(c: DataContract): string {
  const types = c.messages.map((m) => `/** ${note(m.description)}${m.example ? ` · 예: ${note(m.example)}` : ""} */\nexport type ${typeName(m)} = { ${[`id: "${m.id}"`, ...m.fields.map((f) => `${jsKey(f.name)}: ${tsType(f, c.format)}`)].join("; ")} };`).join("\n\n");
  const union = c.messages.map(typeName).join(" | ") || "never";
  const numbers = [...new Set(["int", "float", ...c.messages.flatMap((m) => m.fields.map((f) => f.type)).filter((t) => ["int", "float"].includes(lineType(t) ?? ""))])];
  const isNumber = numbers.length > 2 ? `${JSON.stringify(numbers)}.includes(f.type)` : `f.type === "int" || f.type === "float"`;
  const head = `// 데이터 약속 (달그락 대장간이 만든 파일). 펌웨어의 contract.h와 같은 약속이에요.
// 방식: ${note(c.transport)}${c.baud ? ` · ${c.baud}bps` : ""} · 형식: ${note(c.format)}
${prose("//", c.description).map((l) => `${l}\n`).join("")}
${types}

export type Msg = ${union};
export const CONTRACT = ${JSON.stringify({ transport: c.transport, format: c.format, baud: c.baud, messages: c.messages.map(({ id, direction, prefix, channel, fields }) => ({ id, direction, prefix, ...(channel ? { channel } : {}), fields })) }, null, 2)} as const;
`;
  if (isStructFormat(c.format)) return `${head}\n${c.messages.map((m) => { const layout = structLayout(m); return layout ? structTs(m, layout) : `// ${m.id}: 크기를 모르는 값이 있어 읽고 만드는 코드를 만들지 않았어요`; }).join("\n\n")}\n`;
  if (!isLineFormat(c.format)) return `${head}\n// 달그락이 모르는 형식이라 읽고 만드는 코드는 만들지 않았어요. 위의 약속대로 직접 써요.\n`;
  return `${head}
/** 한 줄을 읽어 메시지로. 약속과 안 맞으면 null (잡음·부팅 메시지는 null) */
export function parseLine(raw: string): Msg | null {
  const line = raw.trim();
  const m = [...CONTRACT.messages].filter((x) => line.startsWith(x.prefix)).sort((a, b) => b.prefix.length - a.prefix.length)[0];
  if (!m) return null;
  const v: Record<string, ${c.format === "json" && c.messages.some((m) => m.fields.some((f) => !lineType(f.type))) ? "any" : "string"}> = {};
  ${c.format === "json" ? `try { const o = JSON.parse(line); for (const f of m.fields) if (o[f.name] !== undefined) v[f.name] = ${c.messages.some((m) => m.fields.some((f) => !lineType(f.type))) ? `typeof o[f.name] === "object" ? o[f.name] : String(o[f.name])` : "String(o[f.name])"}; } catch { return null; }` : c.format === "csv" ? `line.slice(m.prefix.length).replace(/^,/, "").split(",").forEach((x, i) => { if (m.fields[i]) v[m.fields[i].name] = x.trim(); });` : `for (const p of line.split(";")) { const k = p.indexOf("="); if (k > 0) v[p.slice(0, k).trim()] = p.slice(k + 1).trim(); }`}
  const out: Record<string, unknown> = { id: m.id };
  for (const f of m.fields as ReadonlyArray<{ name: string; type: string }>) {
    const x = v[f.name]; if (x === undefined) return null;
    out[f.name] = ${isNumber} ? Number(x) : f.type === "bool" ? x === "1" || x === "true" : x;
  }
  return out as Msg;
}
${c.messages.filter((m) => m.direction === "app_to_device").map((m) => {
    const names = codeNames(m.fields), tag = jsonStart(m).tag;
    const args = m.fields.map((f, i) => `${names[i]}: ${tsType(f, c.format)}`).join(", ");
    const value = (f: ContractField, i: number) => (lineType(f.type) === "bool" ? `${names[i]} ? 1 : 0` : names[i]);
    const made = c.format === "json" ? `JSON.stringify({ ${[...(tag ? [`${jsKey(tag.key)}: ${JSON.stringify(tag.value)}`] : []), ...m.fields.map((f, i) => (f.name === names[i] ? f.name : `${jsKey(f.name)}: ${names[i]}`))].join(", ")} }) + "\\n"`
      : c.format === "csv" ? `[${[JSON.stringify(m.prefix.replace(/,$/, "")), ...m.fields.map(value)].join(", ")}].join(",") + "\\n"`
      : `[${m.fields.map((f, i) => `\`${f.name.replace(/[`\\$]/g, "\\$&")}=\${${value(f, i)}}\``).join(", ")}].join(";") + "\\n"`;
    return `\n/** 보내기: ${note(m.description)}${m.example ? ` · 예: ${note(m.example)}` : ""} */\nexport function make_${m.id}(${args}): string {\n  return ${made};\n}`;
  }).join("\n")}
`;
}

/** 약속 하나를 글로: 방식·형식·설명과 메시지 표 */
function contractBody(c: DataContract, ends: [string, string]): string {
  const cell = (t: string) => t.replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  const code = (t: string) => (t ? `\`${cell(t)}\`` : "-");
  const rows = c.messages.map((m) => `| ${m.id}${m.channel ? ` (${cell(m.channel)})` : ""} | ${m.direction === "device_to_app" ? `${ends[0]} → ${ends[1]}` : `${ends[1]} → ${ends[0]}`} | ${code(m.prefix)} | ${cell(m.fields.map((f) => `${f.name}(${f.type}${f.unit ? ` ${f.unit}` : ""}${f.min != null || f.max != null ? ` ${f.min ?? ""}~${f.max ?? ""}` : ""}${f.values ? ` ${f.values.join("/")}` : ""})`).join(", ")) || "-"} | ${code(m.example)} |`);
  return `- 방식: ${transportLabel(c.transport)}${c.baud ? ` · ${c.baud}bps` : ""} · 형식: ${FORMAT_LABEL[c.format] ?? c.format}${isLineFormat(c.format) ? " · 한 줄 = 메시지 하나" : ""}
${c.description ? `\n${c.description}\n` : ""}${rows.length ? `\n| 메시지 | 방향 | 시작 | 값 | 예시 |\n|---|---|---|---|---|\n${rows.join("\n")}\n` : ""}`;
}
/** 장치끼리의 약속을 글로 */
export function pairContractMarkdown(c: DataContract, ends: [string, string]): string {
  const notes = contractNotes(c);
  return `## ${ends[0] === ends[1] ? `${ends[0]}끼리` : `${ends[0]} ↔ ${ends[1]}`}\n\n${contractBody(c, ends)}${notes.length ? `\n${notes.map((n) => `- ${n.level === "warn" ? "⚠️" : "❔"} ${n.text}`).join("\n")}\n` : ""}`;
}

export function contractMarkdown(c: DataContract, project: LocalProject): string {
  const findings = crossCheck(project);
  const icon = { ok: "✅", warn: "⚠️", fail: "❌", unknown: "❔" };
  return `# ${project.name} · 데이터 약속 (펌웨어 ↔ 앱)

${contractBody(c, ["보드", "앱"])}
## 맞춰 보기
${findings.map((f) => `- ${icon[f.level]} [${{ contract: "약속", firmware: "펌웨어", sw: "SW", tests: "테스트" }[f.side]}] ${f.text}`).join("\n") || "- 대조할 것이 아직 없어요"}

## 실제 로그 검사 기록
${c.runs.length ? c.runs.slice(-5).map((r) => `- ${r.at} · ${{ device_log: "보드 로그", app_sample: "앱 출력", claude: "Claude 검사" }[r.source]} · ${r.ok}/${r.total} 일치${r.problems.length ? ` · ${r.problems.slice(0, 3).join(" / ")}` : ""}`).join("\n") : "- 아직 없어요. 보드를 연결하고 시리얼 모니터의 줄을 붙여 넣어 검사해 보세요."}
`;
}
