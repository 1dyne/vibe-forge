import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ts from "typescript";
import { NextRequest } from "next/server";
import { callTool } from "../apps/web/lib/mcp-tools";
import { POST as workflowPost } from "../apps/web/app/api/projects/[id]/workflow/route";
import { contractHeader, contractMarkdown, contractNotes, contractTs, crossCheck, defaultPrefix, validateLine, validateLog } from "../apps/web/lib/contract";
import { hexBytes, isRadio, structLayout, structType, transportOf } from "../apps/web/lib/contract-kinds";
import { checkLines } from "../apps/web/lib/device/data";
import { contractPy, unitFiles } from "../apps/web/lib/units-linux";
import { workbenchItems } from "../apps/web/lib/workbench";
import { getProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { sampleScope } from "./build-gate";
import type { DataContract, LocalProject } from "../apps/web/lib/project-types";

// 데이터 약속은 정해진 목록에 갇히지 않는다: ESP-NOW 묶음, 블루투스 특성, WebSocket, USB 입력 장치, LoRa, 자체 프레임.
// 모르는 값은 저장하고 '검사하지 않았어요'라고 말한다.

type J = Record<string, any>;
const has = (bin: string) => { try { execFileSync(bin, ["--version"], { stdio: "ignore" }); return true; } catch { return false; } };

const node: DataContract = {
  between: ["node", "hub"], transport: "espnow", format: "struct", baud: null, runs: [], updatedAt: "",
  description: "켜지면 짝짓기 요청을 모두에게 보내고, 받는 보드가 답하면 그 주소로만 보내요.\n답이 3초 없으면 다시 짝짓기해요.",
  messages: [
    { id: "sample", direction: "device_to_app", prefix: "", description: "센서 값", every: "50ms마다", example: "", fields: [
      { name: "kind", type: "uint8_t", values: ["1"] }, { name: "node_id", type: "uint8_t" }, { name: "seq", type: "uint32_t" }, { name: "accel", type: "int16_t[3]" }, { name: "battery", type: "float", unit: "V", min: 0, max: 5 }, { name: "label", type: "char[8]" }, { name: "touched", type: "bool" }] },
    { id: "command", direction: "app_to_device", prefix: "", description: "불빛 바꾸기", example: "", fields: [{ name: "kind", type: "uint8_t", values: ["2"] }, { name: "color", type: "uint8_t[3]" }] }
  ]
};
const HEX = "01 07 2a 00 00 00 01 00 fe ff 00 01 9a 99 79 40 6c 65 66 74 00 00 00 00 01";

/** 만든 contract.ts를 돌려 본다 */
function load(source: string): J {
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} as J };
  new Function("module", "exports", js)(module, module.exports);
  return module.exports;
}
/** 타입까지 맞는 코드인가(엄격) */
function typeErrors(source: string): string[] {
  const options: ts.CompilerOptions = { strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, lib: ["lib.es2022.d.ts", "lib.dom.d.ts"], types: [] };
  const host = ts.createCompilerHost(options); const read = host.getSourceFile.bind(host);
  host.getSourceFile = (name, version) => (name === "contract.ts" ? ts.createSourceFile(name, source, version) : read(name, version));
  return ts.getPreEmitDiagnostics(ts.createProgram(["contract.ts"], options, host)).map((d) => ts.flattenDiagnosticMessageText(d.messageText, " "));
}

const STUB = `#pragma once
#include <stdint.h>
#include <string.h>
#include <string>
struct String { std::string v; String(const char* t = "") : v(t) {} String(int n) : v(std::to_string(n)) {} String(unsigned n) : v(std::to_string(n)) {} String(float n) : v(std::to_string(n)) {} String& operator+=(const String& o) { v += o.v; return *this; } };
`;
const ESPNOW = `#pragma once
#include <stdint.h>
#include <stddef.h>
typedef int esp_err_t;
esp_err_t esp_now_send(const uint8_t* mac, const uint8_t* data, size_t len);
`;

// 타입 검사기와 컴파일러를 실제로 돌려서 오래 걸린다
vi.setConfig({ testTimeout: 60_000 });

describe("ESP-NOW 묶음(struct)", () => {
  it("크기와 자리를 알고, 보내기·읽기 코드를 만든다. 시리얼로 찍는 코드는 넣지 않는다", () => {
    expect(structLayout(node.messages[0])!.bytes).toBe(25);
    const h = contractHeader(node, { name: "움직임 센서" }, "contract_node");
    expect(h).toContain("struct __attribute__((packed)) SampleMsg");
    expect(h).toContain("uint8_t kind = 1;");
    expect(h).toContain("int16_t accel[3];");
    expect(h).toContain("static_assert(sizeof(SampleMsg) == 25");
    expect(h).toContain("send_sample(const uint8_t* mac, const SampleMsg& msg)");
    expect(h).toContain("parse_command");
    expect(h).toContain("답이 3초 없으면 다시 짝짓기해요");
    expect(h).toContain("namespace contract_node");
    expect(h).not.toContain("Serial");
    expect(contractNotes(node)).toEqual([]);
  });

  it.skipIf(!has("g++"))("만든 헤더가 컴파일되고, 바이트가 약속과 같다", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "forge-contract-"));
    try {
      await writeFile(path.join(dir, "Arduino.h"), STUB); await writeFile(path.join(dir, "esp_now.h"), ESPNOW);
      // 받는 보드는 상대가 여럿이다: 같은 이름의 메시지가 있는 약속 둘을 함께 넣어도 겹치지 않아야 한다
      await writeFile(path.join(dir, "a.h"), contractHeader(node, { name: "가" }, "contract_node"));
      await writeFile(path.join(dir, "b.h"), contractHeader({ ...node, between: ["pad", "hub"] }, { name: "나" }, "contract_pad"));
      const line: DataContract = { ...node, transport: "websocket", format: "json", messages: [{ id: "state", direction: "device_to_app", prefix: '{"type":"state"', description: "상태", example: "", fields: [{ name: "on", type: "bool" }, { name: "mode", type: "string" }] }] };
      await writeFile(path.join(dir, "c.h"), contractHeader(line, { name: "다" }));
      await writeFile(path.join(dir, "main.cpp"), `#include "a.h"
#include "b.h"
#include "c.h"
#include <stdio.h>
esp_err_t esp_now_send(const uint8_t*, const uint8_t* d, size_t n) { for (size_t i = 0; i < n; i++) printf("%02x ", d[i]); printf("\\n"); return 0; }
int main() {
  contract_node::SampleMsg m; m.node_id = 7; m.seq = 42; m.accel[0] = 1; m.accel[1] = -2; m.accel[2] = 256; m.battery = 3.9f; memset(m.label, 0, 8); strcpy(m.label, "left"); m.touched = true;
  const uint8_t mac[6] = {0xff,0xff,0xff,0xff,0xff,0xff};
  contract_node::send_sample(mac, m);
  contract_pad::CommandMsg c; contract_node::SampleMsg back;
  printf("%d %d\\n", contract_node::parse_sample((const uint8_t*)&m, sizeof m, back) && back.seq == 42, contract_pad::parse_command((const uint8_t*)&m, sizeof m, c));
  printf("%s\\n", make_state(1, "slow").v.c_str());
}`);
      execFileSync("g++", ["-std=gnu++11", "-Wall", "-Werror", "-Wno-unused-variable", "-DESP32", "-I", dir, path.join(dir, "main.cpp"), "-o", path.join(dir, "main")], { stdio: "pipe" });
      const out = execFileSync(path.join(dir, "main")).toString().split("\n").map((l) => l.trim());
      expect(out[0]).toBe(HEX);
      expect(out[1]).toBe("1 0");
      expect(JSON.parse(out[2])).toEqual({ type: "state", on: 1, mode: "slow" });
    } finally { await rm(dir, { recursive: true, force: true }); }
  }, 60_000);

  it("앱 코드(contract.ts)도 같은 바이트를 읽고 만든다", () => {
    const source = contractTs(node);
    expect(typeErrors(source)).toEqual([]);
    const m = load(source);
    const bytes = m.make_sample(7, 42, [1, -2, 256], 3.9, "left", true) as Uint8Array;
    expect(Buffer.from(bytes).toString("hex")).toBe(HEX.replace(/ /g, ""));
    expect(m.parse_sample(bytes)).toMatchObject({ id: "sample", kind: 1, node_id: 7, seq: 42, accel: [1, -2, 256], label: "left", touched: true });
    expect(m.parse_command(bytes)).toBeNull();
  });

  it.skipIf(!has("python3"))("리눅스 장치의 파이썬도 같은 바이트를 읽고 만든다", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "forge-contract-py-"));
    try {
      await writeFile(path.join(dir, "c.py"), `${contractPy(node, null)}\nd = make_sample(7, 42, [1, -2, 256], 3.9, "left", True)\nprint(d.hex())\nv = parse_sample(d)\nprint(v["accel"], v["label"], v["touched"], parse_command(d), parse_command(make_command([1, 2, 3])))\n`);
      const out = execFileSync("python3", ["-I", path.join(dir, "c.py")]).toString().split("\n");
      expect(out[0]).toBe(HEX.replace(/ /g, ""));
      expect(out[1]).toBe("[1, -2, 256] left True None {'kind': 2, 'color': [1, 2, 3]}");
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("받은 바이트를 16진수로 찍은 줄을 검사한다", () => {
    expect(validateLine(node, HEX, "device_to_app")).toMatchObject({ ok: true, messageId: "sample", values: { seq: "42", accel: "1,-2,256", battery: "3.9", label: "left" } });
    expect(validateLine(node, HEX.replace("9a 99 79 40", "00 00 c0 40")).errors.join()).toContain("최대 5");
    expect(validateLine(node, "01 02").errors.join()).toContain("2바이트인 메시지가 약속에 없어요");
    expect(validateLog(node, `boot\n${HEX}`, { dir: "device_to_app", ignoreNoise: true })).toMatchObject({ total: 1, ok: 1, unchecked: false });
    expect([...hexBytes("0x01,0xFF")!]).toEqual([1, 255]);
    expect(hexBytes("hello")).toBeNull();
  });

  it("크기 한도, 구분할 수 없는 메시지, 모르는 값 종류를 알려 준다", () => {
    const big = contractNotes({ ...node, messages: [{ ...node.messages[0], fields: [{ name: "audio", type: "uint8_t[300]" }] }] });
    expect(big.map((n) => n.text).join()).toContain("250바이트까지");
    const twins = contractNotes({ ...node, messages: [{ ...node.messages[1], id: "a", fields: [{ name: "x", type: "int32_t" }] }, { ...node.messages[1], id: "b", fields: [{ name: "y", type: "float" }] }] });
    expect(twins.map((n) => n.text).join()).toContain("구분할 수 없어요");
    const odd: DataContract = { ...node, messages: [{ ...node.messages[1], fields: [{ name: "pose", type: "quaternion" }] }] };
    expect(contractNotes(odd).map((n) => n.text).join()).toContain("command.pose(quaternion)");
    expect(contractHeader(odd, { name: "x" })).toContain("코드를 만들지 않았어요");
    expect(contractTs(odd)).toContain("코드를 만들지 않았어요");
    expect(structType("string")).toBeNull();
    expect(structType("unsigned char")).toBeNull();
  });
});

describe("모르는 방식과 형식", () => {
  const hid: DataContract = { transport: "USB-HID", format: "HID 리포트 (키보드 + 다이얼)", baud: null, runs: [], updatedAt: "", description: "리포트 1은 표준 키보드, 리포트 2는 다이얼 1바이트예요.", messages: [] };
  const ble: DataContract = { transport: "ble", format: "protobuf", baud: null, runs: [], updatedAt: "", messages: [{ id: "level", direction: "device_to_app", prefix: "", channel: "6e400003-b5a3-f393-e0a9-e50e24dcca9e", description: "소리 크기", example: "0a 02 08 01", fields: [{ name: "level", type: "sint32" }] }] };

  it("저장할 수 있는 모양으로 코드와 글을 만들고, 검사하지 않았다고 말한다", () => {
    for (const c of [hid, ble]) {
      expect(contractHeader(c, { name: "x" })).not.toContain("Serial");
      expect(contractHeader(c, { name: "x" })).toContain("모르는 형식이라");
      expect(typeErrors(contractTs(c))).toEqual([]);
      expect(contractNotes(c).some((n) => n.level === "unknown")).toBe(true);
      expect(contractMarkdown(c, { name: "x", dataContract: c } as unknown as LocalProject)).toContain(c.format);
      expect(contractPy(c, null)).toContain("직접 써요");
    }
    expect(contractHeader(ble, { name: "x" })).toContain('CH_LEVEL = "6e400003');
    expect(contractHeader(hid, { name: "x" })).toContain("리포트 2는 다이얼 1바이트예요");
    const r = validateLog(ble, "0a 02 08 01\nff", {});
    expect(r).toMatchObject({ unchecked: true, total: 0, ok: 0, missing: [] });
    const f = crossCheck({ dataContract: ble, build: { artifacts: [{ kind: "firmware", content: "void setup(){}" }] }, swInterface: { transport: "블루투스와 USB", format: "protobuf", at: "" } } as unknown as LocalProject);
    expect(f.filter((x) => x.level === "fail")).toEqual([]);
    expect(f.some((x) => x.side === "firmware" && x.level === "unknown")).toBe(true);
    expect(f.some((x) => x.side === "sw" && x.text.includes("검사하지 않았어요"))).toBe(true);
  });

  it("기기가 보낸 줄은 버리지 않고 받은 그대로 둔다", () => {
    expect(checkLines(ble, ["0a 02 08 01"])).toMatchObject({ accepted: 1, rejectedCount: 0, lines: [{ l: "0a 02 08 01", ok: true, m: null }] });
  });

  it("아는 이름은 어떻게 적어도 같은 방식으로 읽는다", () => {
    expect(["ESP-NOW", "WebSocket", "USB HID", "UART", "Thread 메시"].map(transportOf)).toEqual(["espnow", "websocket", "usb_hid", "serial", "Thread 메시"]);
    expect([isRadio("espnow"), isRadio("Zigbee"), isRadio("serial"), isRadio(undefined)]).toEqual([true, true, false, false]);
    expect(defaultPrefix("json", { id: "a", fields: [], example: '{"type":"a","v":1}' })).toBe('{"type":"a"');
  });

  it("줄 형식이면 시리얼이 아니어도 글을 만드는 코드를 준다", () => {
    const ws: DataContract = { transport: "websocket", format: "json", baud: null, runs: [], updatedAt: "", messages: [{ id: "pose", direction: "app_to_device", prefix: '{"type":"pose"', description: "자세", example: '{"type":"pose","at":{"x":1},"n-id":3}', fields: [{ name: "at", type: "object" }, { name: "n-id", type: "uint8_t" }] }] };
    expect(validateLine(ws, ws.messages[0].example)).toMatchObject({ ok: true });
    expect(contractHeader(ws, { name: "x" })).not.toContain("Serial");
    expect(contractHeader(ws, { name: "x" })).toContain("inline String make_pose(const char* at, uint8_t n_id)");
    const source = contractTs(ws);
    expect(typeErrors(source)).toEqual([]);
    const m = load(source);
    expect(JSON.parse(m.make_pose({ x: 1 }, 3))).toEqual({ type: "pose", at: { x: 1 }, "n-id": 3 });
    expect(m.parseLine(ws.messages[0].example)).toEqual({ id: "pose", at: { x: 1 }, "n-id": 3 });
  });
});

// ─── 도구로 끝까지: 센서 여러 대 → (ESP-NOW) → 받는 보드 → (USB 시리얼) → 웹앱 ──────────────

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-contract-free-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-contract-free-0123456789");
  vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

async function session() {
  const { user, token } = await createUser("장치 약속", false);
  const context = { user, dashboardUrl: "https://forge.example/" };
  const vault = vaultFor(token, user.id);
  const call = async (tool: string, args: J) => { const r = await withVault(vault, () => callTool(tool, args, context)); const text = r.content?.[0]?.text ?? ""; expect(r.isError, `${tool}: ${text.slice(0, 800)}`).toBeFalsy(); return { text, data: (r.structuredContent ?? {}) as J }; };
  const created = await call("create_project", { idea: "움직임을 읽는 장치 여러 개와 받는 보드", plan: { projectName: "움직임 세트", oneLiner: "움직임 세트", reply: "정리해 볼게요.", slotUpdates: [], tasks: [] } });
  const projectId = created.data.id as string;
  await call("set_project_scope", { projectId, scope: sampleScope() });
  const res = await workflowPost(new NextRequest(`http://localhost:3000/api/projects/${projectId}/workflow`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie: "dalgeurak_session=" + userSessionValue(token) }, body: JSON.stringify({ action: "build_start" }) }), { params: Promise.resolve({ id: projectId }) });
  expect(res.status).toBe(200);
  return { projectId, call, read: async () => (await withVault(vault, () => getProject(projectId)))! };
}

describe("도구: ESP-NOW + USB 시리얼 + 웹앱", () => {
  it("회로보다 먼저 약속을 정해도 저장하고, 두 약속이 함께 남는다", async () => {
    const s = await session();
    const { runs: _r, updatedAt: _u, baud: _b, ...espnow } = node;
    const messages = espnow.messages.map(({ prefix: _p, example: _e, ...m }) => m);
    const first = await s.call("set_data_contract", { projectId: s.projectId, contract: { ...espnow, transport: "ESP-NOW", messages } });
    expect(first.text).toContain("회로에 장치(units)가 아직 없어");
    await s.call("set_data_contract", { projectId: s.projectId, contract: { transport: "serial", format: "kv", baud: 115200, messages: [{ id: "sample", direction: "device_to_app", description: "센서 값", fields: [{ name: "node", type: "int" }, { name: "seq", type: "int" }], example: "node=7;seq=42" }] } });
    const p = await s.read();
    expect(p.unitContracts![0]).toMatchObject({ between: ["node", "hub"], transport: "espnow", format: "struct", messages: [{ id: "sample", prefix: "", example: "" }, { id: "command" }] });
    expect(p.dataContract).toMatchObject({ transport: "serial", messages: [{ prefix: "node=" }] });
    const doc = workbenchItems(p).find((i) => i.kind === "contract")!.content;
    expect(doc).toContain("## node ↔ hub");
    expect(doc).toContain("ESP-NOW 무선");
    const checked = await s.call("check_data_contract", { projectId: s.projectId, between: ["node", "hub"], source: "device_log", lines: HEX });
    expect(checked.text).toContain("1줄 중 1줄");

    // SW 명세: 여럿을 함께 적은 글과 모르는 조각 종류, 권하는 도구 없음
    const spec = await s.call("write_dev_spec", { projectId: s.projectId, title: "웹앱", goal: "움직임 보기", whyCode: "값을 그려요", pieces: [{ name: "받는 화면", kind: "PWA", purpose: "USB로 읽어요" }], features: [{ name: "보기", detail: "그래프" }], acceptance: ["보여요"], outOfScope: [], dataInterface: { transport: "앱과는 USB 시리얼, 장치끼리는 ESP-NOW", format: "node=7;seq=42", description: "장치끼리는 25바이트 묶음이에요." }, stack: [{ name: "Web Serial", reason: "설치가 없어요" }], learningSteps: [{ step: "열기", explain: "브라우저로" }] });
    expect(spec.text).toContain("같은지는 검사하지 않았어요");
    const file = (await s.read()).workspaceFiles!.find((f) => f.filename === "SPEC.md")!.content;
    expect(file).toContain("(PWA)");
    expect(file).toContain("장치끼리는 25바이트 묶음이에요");
    // 그대로 다시 읽힌다
    const again = await s.call("get_project", { projectId: s.projectId });
    expect(again.data.unitContracts[0].findings.join()).toContain("회로에 장치(units)가 아직 없어");
  });

  it("설명만 있는 약속(USB 입력 장치)도 저장한다", async () => {
    const s = await session();
    const r = await s.call("set_data_contract", { projectId: s.projectId, contract: { transport: "USB-HID", format: "HID 리포트", description: "키보드 리포트 하나와 다이얼 1바이트" } });
    expect(r.text).toContain("형식 'HID 리포트'은 달그락이 모르는 값이라");
    expect((await s.read()).dataContract).toMatchObject({ transport: "usb_hid", format: "HID 리포트", messages: [], description: "키보드 리포트 하나와 다이얼 1바이트" });
    expect((await s.call("check_data_contract", { projectId: s.projectId, source: "device_log", lines: "01 02" })).text).toContain("모르는 형식이라 검사하지 않았어요");
  });

  it("장치가 있는 회로에서는 장치마다 약속 코드가 생기고, 같은 장치끼리의 약속도 된다", () => {
    const u = (id: string, count: number) => ({ id, name: id, role: "일", boardRef: id.toUpperCase(), board: "XIAO", platform: "arduino", count, instances: [], refs: [id.toUpperCase()], firmware: { behavior: "", pinAssignments: [], loopSteps: [] }, upload: { method: "usb_ide", note: "" } });
    const p = { name: "세트", build: { blueprint: { components: [], nets: [], units: [u("node", 4), u("hub", 1)], links: [] }, artifacts: [] }, unitContracts: [node, { ...node, between: ["node", "node"] }] } as unknown as LocalProject;
    const files = unitFiles(p);
    expect(files.map((f) => f.filename)).toEqual(["units/node/contract_hub.h", "units/node/contract_peer.h", "units/hub/contract_node.h"]);
    expect(files[0].content).toContain("namespace contract_hub");
    expect(files[2].content).toContain("struct __attribute__((packed)) SampleMsg");
  });
});
