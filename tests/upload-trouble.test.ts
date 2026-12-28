import { afterEach, describe, expect, it, vi } from "vitest";
import { flasher, readLines, type WebSerialPort } from "../apps/web/lib/esp-flasher";
import { followCompile } from "../apps/web/lib/compile-follow";
import { BOARD_FLASH, runningFor } from "../apps/web/lib/firmware-shared";
import { serialTrouble, uploadTrouble } from "../apps/web/lib/upload-trouble";

const OPEN = new Error("Failed to execute 'open' on 'SerialPort': Failed to open serial port.");
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("올리기 오류를 할 일로 바꾼다", () => {
  it("포트를 못 열면 닫을 것·다시 꽂기·다시 누르기를 말하고, 영어 글은 화면 글에 없다", () => {
    const t = uploadTrouble(OPEN, BOARD_FLASH["xiao-esp32c3"]);
    expect(t.kind).toBe("port_busy");
    expect(t.steps).toEqual(["보드를 연 다른 탭이나 프로그램을 닫아요.", "케이블을 뽑았다 다시 꽂아요.", "'다시 올리기'를 눌러요."]);
    expect([t.title, ...t.steps, serialTrouble(OPEN)].join(" ")).not.toMatch(/[A-Za-z]{4,}/);
    expect(t.raw).toContain("Failed to open serial port");
  });
  it("보드가 대답하지 않으면 그 보드의 BOOT 버튼을 말한다", () => {
    expect(uploadTrouble(new Error("Failed to connect with the device"), BOARD_FLASH["xiao-esp32c3"]).steps[0]).toBe("보드의 B 버튼을 누른 채로 USB를 꽂고, 꽂은 뒤 손을 떼요.");
    expect(uploadTrouble(new Error("The device has been lost.")).kind).toBe("port_gone");
    expect(uploadTrouble(new Error("???")).kind).toBe("unknown");
  });
  it("컴파일 상태는 지난 시간과, 내려받는 중일 때만 그 말을 보인다", () => {
    expect(runningFor(20)).toBe("컴파일 중");
    expect(runningFor(150, "코드를 바꾸고 있어요.")).toBe("컴파일 중 · 2분째");
    expect(runningFor(150, "ESP32 도구 설치 중 · 약 300MB")).toBe("컴파일 중 · 2분째 · ESP32 도구 설치 중 · 약 300MB");
  });
});

/** 한 번에 한 곳만 열 수 있는 포트 */
function fakePort() {
  let open = false; let stop: (() => void) | null = null;
  const port = {
    opens: 0,
    async open() { if (open) throw OPEN; open = true; port.opens++; port.readable = new ReadableStream({ start(c) { stop = () => { try { c.close(); } catch { /* 이미 닫혔다 */ } }; } }); },
    async close() { stop?.(); open = false; }, readable: null as ReadableStream<Uint8Array> | null, isOpen: () => open
  };
  return port as typeof port & WebSerialPort;
}

describe("포트는 한 번에 한 곳만", () => {
  it("이 화면의 시리얼 창이 쥐고 있어도 올리기가 스스로 닫고 연다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ helper: false }))));
    const flash = vi.fn(async (p: WebSerialPort) => { await p.open({ baudRate: 1 }); await p.close(); return { chip: "c3" }; });
    vi.stubGlobal("window", { __dalgrakFlasher: flash });
    const port = fakePort(), ended = vi.fn();
    await readLines(port, 115200, () => {}, ended);
    expect(port.isOpen()).toBe(true);
    await expect(flasher()(port, [], { progress: () => {}, log: () => {} })).resolves.toEqual({ chip: "c3" });
    expect(flash).toHaveBeenCalledTimes(1);
    expect(ended).toHaveBeenCalledWith(null);
  });
  it("다른 곳이 막 놓은 포트는 한 번 더 열어 본다. 다른 오류는 다시 하지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ helper: false }))));
    let n = 0;
    vi.stubGlobal("window", { __dalgrakFlasher: async () => { if (n++ === 0) throw OPEN; return { chip: "c3" }; } });
    await expect(flasher()(fakePort(), [], { progress: () => {}, log: () => {} })).resolves.toEqual({ chip: "c3" });
    const other = vi.fn(async () => { throw new Error("Failed to connect"); });
    vi.stubGlobal("window", { __dalgrakFlasher: other });
    await expect(flasher()(fakePort(), [], { progress: () => {}, log: () => {} })).rejects.toThrow("Failed to connect");
    expect(other).toHaveBeenCalledTimes(1);
  });
});

describe("컴파일 따라가기", () => {
  it("소식이 아무리 자주 와도(도구 설치) 끝날 때까지 기다린다", async () => {
    let n = 0; const seen: string[] = [];
    const get = async (url: string) => {
      if (url.endsWith("/binary")) return { ok: true, body: { images: [{ name: "app.bin", offset: 0x10000, base64: "AQI=" }] } };
      n++; return { ok: true, body: n < 200 ? { next: n, events: [{ text: `설치 ${n}` }], result: null } : { next: n, events: [], result: { ok: true, version: "1" } } };
    };
    const r = await followCompile("j", (t) => seen.push(t), get);
    expect(r).toMatchObject({ ok: true, version: "1" });
    expect(seen).toHaveLength(199);
  });
});
