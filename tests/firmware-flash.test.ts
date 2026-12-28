import { beforeEach, describe, expect, it } from "vitest";
import { compileRunning, joinableCompile, BOARD_FLASH, CompileError, MAX_IMAGE_BYTES, MAX_TOTAL_BYTES, claimCompile, decideFlashPath, detectVersion, enqueueCompile, explainCompileLog, failCompile, finishCompile, matchSerial, pushCompileStatus, readCompile, resetCompileRelay, serialEvidence, serverCompiles, sketchFor, takeBinary, unsupportedBoardName, type CompileRequest } from "../apps/web/lib/firmware-flash";
import { resetHelperRelay, touchHelper } from "../apps/web/lib/helper-relay";
import { addFlash, classifyLine, lastFlash, NotesError, toNotes, MAX_FLASH_RECORDS } from "../apps/web/lib/firmware-notes";
import { expectPattern } from "../apps/web/lib/firmware-flash";
import { ideSteps, symptoms, webSteps } from "../apps/web/lib/firmware-steps";

const esp = BOARD_FLASH["esp32-devkit-v1"];
const request: CompileRequest = { fqbn: esp.fqbn, core: esp.core, coreUrl: esp.coreUrl, chip: esp.chip, layout: esp.layout, sketchName: "lamp", files: [{ name: "lamp.ino", content: "void setup(){} void loop(){}" }] };
const b64 = (n: number, fill = 1) => Buffer.alloc(n, fill).toString("base64");

describe("컴파일 우체통", () => {
  beforeEach(() => resetCompileRelay());

  it("화면 → 연결 앱 → 화면으로 한 번 돌고, 바이너리는 한 번만 받을 수 있다", async () => {
    const job = enqueueCompile({ userId: "u1", projectId: "p1", request, version: "0.1.0" });
    expect(await claimCompile("u2", 0)).toBeNull(); // 남의 연결 앱은 가져가지 못한다
    const claimed = await claimCompile("u1", 0);
    expect(claimed?.id).toBe(job.id);
    pushCompileStatus(job.id, "u1", "arduino-cli를 설치하고 있어요");
    const mid = await readCompile(job.id, "u1", 0, 0);
    expect(mid).toMatchObject({ next: 1, result: null, binaryReady: false });
    finishCompile(job.id, "u1", { ok: true, log: "Sketch uses 1000 bytes", images: [{ name: "lamp.ino.bootloader.bin", offset: 0x1000, base64: b64(100) }, { name: "lamp.ino.bin", offset: 0x10000, base64: b64(2000) }] });
    const done = await readCompile(job.id, "u1", 1, 0);
    expect(done.result).toMatchObject({ ok: true, version: "0.1.0" });
    expect(done.result!.images.map((i) => [i.offset, i.size])).toEqual([[0x1000, 100], [0x10000, 2000]]);
    expect(done.result!.images[0].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(done.binaryReady).toBe(true);
    expect(() => takeBinary(job.id, "u2")).toThrow(CompileError);
    expect(takeBinary(job.id, "u1").map((i) => i.data.byteLength)).toEqual([100, 2000]);
    expect(() => takeBinary(job.id, "u1")).toThrow(/한 번만/);
  });

  it("한 사람에 한 번에 하나만 돈다", () => {
    enqueueCompile({ userId: "u1", projectId: "p1", request, version: null });
    expect(() => enqueueCompile({ userId: "u1", projectId: "p1", request, version: null })).toThrow(/진행 중/);
  });

  it("크기·개수·주소 제한을 넘으면 받지 않는다", async () => {
    const job = enqueueCompile({ userId: "u1", projectId: "p1", request, version: null });
    expect(() => finishCompile(job.id, "u1", { ok: true, log: "", images: [{ name: "a.bin", offset: 0, base64: b64(MAX_IMAGE_BYTES + 10) }] })).toThrow(/MB/);
    const big = Math.floor(MAX_TOTAL_BYTES / 2) + 10;
    expect(() => finishCompile(job.id, "u1", { ok: true, log: "", images: [{ name: "a.bin", offset: 0, base64: b64(big) }, { name: "b.bin", offset: 0x200000, base64: b64(big) }] })).toThrow(/합쳐/);
    expect(() => finishCompile(job.id, "u1", { ok: true, log: "", images: [{ name: "../evil.bin", offset: 0, base64: b64(4) }] })).toThrow(/이름/);
    expect(() => finishCompile(job.id, "u1", { ok: true, log: "", images: [{ name: "a.bin", offset: 0x8000, base64: b64(4) }, { name: "b.bin", offset: 0x8000, base64: b64(4) }] })).toThrow(/겹쳐/);
    expect(() => finishCompile(job.id, "u1", { ok: true, log: "", images: [] })).toThrow(/1~/);
    // 실패는 실패로 끝나고 쉬운 설명이 붙는다
    finishCompile(job.id, "u1", { ok: false, log: "lamp.ino:3:10: fatal error: HX711.h: No such file or directory\ncompilation terminated.", images: [] });
    const r = await readCompile(job.id, "u1", 0, 0);
    expect(r.result?.ok).toBe(false);
    expect(r.result?.problems[0]).toMatchObject({ file: "lamp.ino", line: 3 });
    expect(r.result?.problems[0].plain).toContain("HX711.h");
    expect(r.binaryReady).toBe(false);
  });
});

describe("컴파일 오류를 쉬운 말로", () => {
  it("흔한 오류를 고르고 같은 뜻은 한 번만 적는다", () => {
    const log = [
      "/tmp/x/lamp/lamp.ino:12:3: error: 'ledPin' was not declared in this scope",
      "/tmp/x/lamp/lamp.ino:14:3: error: 'ledPin' was not declared in this scope",
      "lamp.ino:20:1: error: expected ';' before '}' token",
      "warning: unused variable",
      "Sketch too big; see https://support.arduino.cc/",
      "exit status 1"
    ].join("\n");
    const p = explainCompileLog(log);
    expect(p.map((x) => x.line)).toEqual([12, 20, null]);
    expect(p[0].plain).toContain("ledPin");
    expect(p[2].plain).toContain("저장 공간");
    expect(p.every((x) => x.next.length > 0)).toBe(true);
  });
});

describe("기대 줄 대조", () => {
  it("숫자 자리는 아무 숫자, <무엇>은 아무 글자로 맞춘다. 대소문자·공백은 따지지 않는다", () => {
    const lines = ["ets Jun  8 2016", "SAM scale 0.2.4 READY", "weight=12.37 g stable=1", "tare done"];
    const m = matchSerial(["ready", "weight=0.0 g", "TARE <결과>", "calibration saved"], lines);
    expect(m.map((x) => x.seen)).toEqual([true, true, true, false]);
    expect(m[1].line).toBe("weight=12.37 g stable=1");
    expect(m[3]).toMatchObject({ line: null, index: null });
    expect(expectPattern("t=-3.5C").test("t=12c")).toBe(true);
    expect(expectPattern("a.b").test("axb")).toBe(false); // 점은 글자 그대로
  });
  it("근거 글에는 ✓/✗와 마지막 줄들이 들어가고 1000자를 넘지 않는다", () => {
    const lines = Array.from({ length: 50 }, (_, i) => `line ${i} ${"x".repeat(80)}`);
    const text = serialEvidence(matchSerial(["line 3", "nope"], lines), lines);
    expect(text).toContain("✓ 기대 “line 3”");
    expect(text).toContain("✗ 기대 “nope” → 아직 안 나옴");
    expect(text.length).toBeLessThanOrEqual(1000);
  });
});

describe("오류 글이 낯설어도 빈손으로 끝나지 않는다", () => {
  const request = { fqbn: "esp32:esp32:esp32", core: "esp32:esp32", coreUrl: null, chip: "esp32", layout: null, sketchName: "a", files: [{ name: "a.ino", content: "" }] } as unknown as CompileRequest;
  it("링커 오류(undefined reference)를 쉬운 말로 바꾼다", () => {
    const [p] = explainCompileLog("/tmp/x/a.ino.cpp.o: in function `loop()':\na.ino:7: undefined reference to `readWeight()'\ncollect2: error: ld returned 1 exit status");
    expect(p).toMatchObject({ file: "a.ino", line: 7 });
    expect(p.plain).toContain("readWeight()");
  });
  it("아는 모양의 오류 줄이 없으면 원래 글을 보라고 안내한다", async () => {
    resetCompileRelay();
    const job = enqueueCompile({ userId: "u-x", projectId: "p", version: null, request });
    finishCompile(job.id, "u-x", { ok: false, log: "뭔가 이상한 글\nexit status 1", images: [] });
    const { result } = await readCompile(job.id, "u-x", 0, 0);
    expect(result!.problems).toHaveLength(1);
    expect(result!.problems[0].next).toContain("원래 오류 글 보기");
    expect(result!.log).toContain("뭔가 이상한 글");
  });
  it("연결 앱의 도구 실패와 코드 오류를 가른다", async () => {
    for (const log of ["error: 결과 파일을 만들지 못해요(Invalid argument)", "error: 이 컴퓨터의 컴파일 도구가 결과 파일을 만들지 못했어요. 코드 문제가 아니에요.\nx.cpp:1: fatal error: opening output file x.o: Invalid argument", "error: 보드 지원 파일을 설치하지 못했어요"]) {
      resetCompileRelay(); const job = enqueueCompile({ userId: "u-t", projectId: "p", version: null, request });
      finishCompile(job.id, "u-t", { ok: false, log, images: [] }); const { result } = await readCompile(job.id, "u-t", 0, 0);
      expect(result!.fault, log).toBe("tool"); expect(result!.problems[0].plain, log).not.toContain("고칠 곳"); expect(result!.problems[0].plain).toMatch(/못/);
    }
    resetCompileRelay(); const job = enqueueCompile({ userId: "u-t", projectId: "p", version: null, request });
    finishCompile(job.id, "u-t", { ok: false, log: "pod.ino:31:3: error: 'esp_deep_sleep_enable_gpio_wakeup' was not declared in this scope", images: [] });
    const { result } = await readCompile(job.id, "u-t", 0, 0); expect(result!.fault).toBeUndefined(); expect(result!.problems[0]).toMatchObject({ file: "pod.ino", line: 31 });
  });
  it("컴파일을 해 보지도 못했으면 이유와 할 일을 그대로 남긴다", async () => {
    resetCompileRelay();
    const job = enqueueCompile({ userId: "u-y", projectId: "p", version: "1.0", request });
    failCompile(job.id, "u-y", "지금은 컴파일 서버가 바빠요.", "1분쯤 뒤에 다시 눌러 주세요.");
    const { result, binaryReady } = await readCompile(job.id, "u-y", 0, 0);
    expect(result).toMatchObject({ ok: false, version: "1.0", problems: [{ plain: "지금은 컴파일 서버가 바빠요.", next: "1분쯤 뒤에 다시 눌러 주세요.", file: null, line: null }] });
    expect(binaryReady).toBe(false);
  });
});

describe("어느 길로 갈지", () => {
  const base = { webSerial: true, mobile: false, helperOnline: true, board: esp, hasSketch: true };
  it("크롬·엣지 PC + 연결 앱 + ESP32 + 펌웨어면 이 화면에서", () => {
    expect(decideFlashPath(base)).toMatchObject({ path: "web", reasons: [] });
  });
  it("안 되는 이유를 모두 쉬운 말로 알려 주고 IDE 길로 보낸다", () => {
    expect(decideFlashPath({ ...base, webSerial: false })).toMatchObject({ path: "ide", fix: expect.stringContaining("크롬") });
    expect(decideFlashPath({ ...base, mobile: true, webSerial: false }).reasons[0]).toContain("휴대폰");
    // 올릴 수 있는 보드인데 코드를 바꿔 줄 곳만 없으면: IDE 길이 아니라 기다렸다 다시 시도
    expect(decideFlashPath({ ...base, helperOnline: false })).toMatchObject({ path: "wait", title: "지금은 올릴 수 없어요" });
    expect(decideFlashPath({ ...base, helperOnline: false }).reasons.join()).not.toMatch(/Arduino|IDE|컴파일/);
    expect(decideFlashPath({ ...base, helperOnline: false, webSerial: false }).reasons.join()).toContain("연결 앱");
    // 연결 앱이 꺼져 있어도 서버가 그 보드를 컴파일해 줄 수 있으면 이 화면에서 한다
    expect(decideFlashPath({ ...base, helperOnline: false, serverCompile: true })).toMatchObject({ path: "web", reasons: [] });
    expect(serverCompiles({ available: true, cores: ["esp32:esp32"] }, esp)).toBe(true);
    expect(serverCompiles({ available: true, cores: ["arduino:avr"] }, esp)).toBe(false);
    expect(serverCompiles({ available: false, cores: ["esp32:esp32"] }, esp)).toBe(false);
    expect(serverCompiles({ available: true, cores: ["*"] }, esp)).toBe(true);
    expect(serverCompiles(null, esp)).toBe(false);
    expect(serverCompiles({ available: true, cores: ["esp32:esp32"] }, null)).toBe(false);
    // 회로에 보드는 있는데 아직 지원하지 않는 보드(예: NU40)면 "보드를 모른다"가 아니라 그 보드가 아직 안 된다고 말한다
    const nu40 = { build: { blueprint: { components: [{ catalogId: "nucode-nu40-dk" }] } } } as never;
    expect(unsupportedBoardName(nu40)).toContain("NU40");
    expect(unsupportedBoardName({ build: { blueprint: { components: [{ catalogId: "esp32-devkit-v1" }] } } } as never)).toBeNull();
    expect(unsupportedBoardName({ build: { blueprint: { components: [] } } } as never)).toBeNull();
    const unsupported = decideFlashPath({ ...base, board: null, unsupportedBoard: unsupportedBoardName(nu40) });
    expect(unsupported.path).toBe("ide");
    expect(unsupported.reasons[0]).toContain("아직 서버에서 컴파일해 올리지 못해요");
    expect(unsupported.reasons[0]).toContain("ESP32 DevKit V1");
    expect(decideFlashPath({ ...base, board: null }).reasons[0]).toContain("보드를 아직 몰라요");
    const uno = decideFlashPath({ ...base, board: BOARD_FLASH["arduino-uno-r3"] });
    expect(uno.path).toBe("ide");
    expect(uno.reasons[0]).toContain("ESP32 계열");
    expect(decideFlashPath({ ...base, board: null, hasSketch: false }).reasons).toHaveLength(2);
  });
  it("ESP32 계열 보드는 배치가 있고, 아닌 보드는 브라우저로 올리지 않는다", () => {
    for (const b of Object.values(BOARD_FLASH)) expect(!!b.layout).toBe(b.browserFlash);
    expect(BOARD_FLASH["xiao-esp32s3-sense"].layout!.bootloader).toBe(0);
    expect(esp.layout!.bootloader).toBe(0x1000);
  });
});

describe("펌웨어 소스 고르기", () => {
  const at = (n: number) => `2026-11-2${n}T00:00:00.000Z`;
  it("가장 새 .ino와 함께 쓸 헤더를 고르고, 이름을 스케치 폴더에 맞춘다", () => {
    const s = sketchFor({ build: null, workspaceFiles: [
      { id: "1", agent: "sw", filename: "sam-scale.ino", content: "old", createdAt: at(1) },
      { id: "2", agent: "sw", filename: "sam-scale.ino", content: '#define FW_VERSION "0.2.4"\nvoid setup(){}', createdAt: at(3) },
      { id: "3", agent: "sw", filename: "config.h", content: "#pragma once", createdAt: at(2) },
      { id: "4", agent: "sw", filename: "README.md", content: "x", createdAt: at(2) }
    ] });
    expect(s).toMatchObject({ sketchName: "sam_scale", version: "0.2.4", source: "workspace" });
    expect(s!.files.map((f) => f.name).sort()).toEqual(["config.h", "sam_scale.ino"]);
  });
  it("작업 파일이 없으면 회로 제출 때의 시작 코드를 쓰고, 없으면 null", () => {
    expect(sketchFor({ workspaceFiles: [], build: { artifacts: [{ id: "a", kind: "firmware", filename: "dalgeurak_firmware.ino", mimeType: "text/plain", content: "void setup(){}", createdAt: at(1) }] } as never })?.source).toBe("build");
    expect(sketchFor({ workspaceFiles: [], build: null })).toBeNull();
  });
  it("버전을 소스에서 읽는다", () => {
    expect(detectVersion('const char FIRMWARE_VERSION[] = "1.0.3";')).toBe("1.0.3");
    expect(detectVersion("#define VERSION \"2\"")).toBe("2");
    expect(detectVersion("void loop(){}")).toBeNull();
  });
});

describe("펌웨어 설명과 올린 기록", () => {
  const input = { summary: "무게를 재서 보내요.", version: "0.2.4", baud: 115200, onBoot: ["LED가 한 번 깜빡여요"], serialLines: [{ pattern: "READY", meaning: "준비됐어요", kind: "normal" }, { pattern: "HX711 not found", meaning: "로드셀 보드와 말이 안 통해요", kind: "fault", next: "DT·SCK 선을 확인해요" }], normal: ["1초마다 weight= 줄이 나와요"], faults: [{ sign: "weight가 계속 0", meaning: "로드셀 선이 빠졌어요", next: "로드셀 네 선을 다시 꽂아요" }] };
  it("고장 신호 줄에 다음 동작이 없으면 받지 않는다", () => {
    expect(toNotes(input).serialLines).toHaveLength(2);
    expect(() => toNotes({ ...input, serialLines: [{ pattern: "ERR", meaning: "오류", kind: "fault" }] })).toThrow(NotesError);
  });
  it("받은 줄에 설명서의 뜻을 붙인다", () => {
    const notes = toNotes(input);
    expect(classifyLine(notes, "[12] HX711 NOT FOUND!", expectPattern)?.kind).toBe("fault");
    expect(classifyLine(notes, "hello", expectPattern)).toBeNull();
  });
  it("올린 기록은 최근 것만 남기고, 마지막 성공을 안다", () => {
    const p: { firmware?: import("../apps/web/lib/firmware-notes").FirmwareState } = {};
    for (let i = 0; i < MAX_FLASH_RECORDS + 5; i++) addFlash(p, { id: String(i), version: `0.${i}`, at: "", board: "b", method: "web", by: "person", ok: i % 2 === 0 });
    addFlash(p, { id: "x", version: "9", at: "", board: "b", method: "ide", by: "person", ok: false });
    expect(p.firmware!.flashes).toHaveLength(MAX_FLASH_RECORDS);
    expect(lastFlash(p)?.version).toBe(`0.${MAX_FLASH_RECORDS + 4}`);
  });
});

describe("아주 쉬운 안내", () => {
  it("모든 단계는 동작 하나 + 보이는 것 + 그림 자리를 가진다", () => {
    for (const steps of [webSteps(esp), ideSteps("esp32-devkit-v1", esp), ideSteps("arduino-uno-r3", BOARD_FLASH["arduino-uno-r3"]), ideSteps(undefined, null)]) {
      for (const s of steps) { expect(s.do.length).toBeGreaterThan(5); expect(s.see.length).toBeGreaterThan(5); expect(s.picture).toMatch(/^그림 자리:/); }
    }
    expect(webSteps(esp).map((s) => s.id)).toEqual(["cable", "plug", "compile", "port", "flash", "boot", "serial", "confirm"]);
    expect(webSteps(esp)[0].tip).toContain("충전");
    expect(ideSteps("esp32-devkit-v1", esp).some((s) => s.do.includes("package_esp32_index.json"))).toBe(true);
  });
  it("증상별 다음 행동이 있고 보드 안내의 오류도 들어간다", () => {
    const list = symptoms("m5stack-atoms3-lite", BOARD_FLASH["m5stack-atoms3-lite"]);
    expect(list.every((s) => s.next.length > 0)).toBe(true);
    expect(list.some((s) => s.symptom.includes("내장 LED"))).toBe(true);
  });
});

describe("컴파일 우체통: 서버의 일과 두 대의 연결 앱", () => {
  const request = { fqbn: "esp32:esp32:m5stack_atoms3", core: "esp32:esp32", coreUrl: null, chip: "esp32s3" as const, layout: null, sketchName: "s", files: [{ name: "s.ino", content: "void setup(){}" }] };
  const add = (by: "server" | "helper", userId = "u") => enqueueCompile({ userId, projectId: "p", version: null, request, by });
  beforeEach(() => { resetCompileRelay(); resetHelperRelay(); });

  it("서버가 할 일은 기다리던 연결 앱이 가져가지 않는다", async () => {
    const waiting = claimCompile("u", 60);
    const job = add("server");
    expect(await waiting).toBeNull();
    expect(await claimCompile("u", 0)).toBeNull();
    expect(job.claimedAt).not.toBeNull();
    expect(compileRunning("p")).toMatchObject({ jobId: job.id, by: "server" });
  });

  it("두 대가 켜져 있으면 나중에 켠(맡은) 컴퓨터만 컴파일 일을 받는다", async () => {
    const old = { id: "computer-old", startedAt: 1_000 }, lead = { id: "computer-new", startedAt: 2_000 };
    touchHelper("u", {}, old); touchHelper("u", {}, lead);
    const a = claimCompile("u", 60, old.id), b = claimCompile("u", 60, lead.id);
    const job = add("helper");
    expect(await a).toBeNull();
    expect((await b)?.id).toBe(job.id);
  });

  it("같은 장치의 같은 코드만 이어서 본다", () => {
    const job = add("helper");
    expect(joinableCompile({ userId: "u", projectId: "p", request })?.id).toBe(job.id);
    expect(joinableCompile({ userId: "u", projectId: "p", unitId: "pod", request })).toBeNull();
    expect(joinableCompile({ userId: "u", projectId: "p", request: { ...request, files: [{ name: "s.ino", content: "void loop(){}" }] } })).toBeNull();
    expect(joinableCompile({ userId: "other", projectId: "p", request })).toBeNull();
  });
});
