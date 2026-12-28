import { describe, expect, it } from "vitest";
import { checkBoot, judgeBoot, type BootPort } from "../apps/web/lib/boot-check";
import type { FirmwareNotes } from "../apps/web/lib/firmware-notes";
import { uploadResult } from "../apps/web/lib/upload-result";
import { chipFamily } from "../apps/web/lib/esp-flasher";
import { oneFile } from "../apps/web/lib/firmware-download";
import { notes as raw } from "./pod-fixture";

// 올린 뒤 "정말 켜졌나". 가짜 포트로 돌린다. 진짜 보드의 리셋은 여기서 확인하지 않는다.
const notes = raw as unknown as FirmwareNotes, timing = { total: 900, settle: 120, retry: 20 };
type Fake = BootPort & { opened: number; signals: number };
const usb = { usbVendorId: 0x303a, usbProductId: 0x1001 };
function port(chunks: string[], more: { info?: typeof usb; dies?: boolean; refuse?: () => boolean } = {}): Fake {
  const p: Fake = { opened: 0, signals: 0, readable: null, getInfo: () => more.info ?? usb,
    async open() { if (more.refuse?.()) throw new Error("gone"); p.opened++; p.readable = new ReadableStream<Uint8Array>({ start(c) { for (const x of chunks) c.enqueue(new TextEncoder().encode(x)); if (more.dies) setTimeout(() => { try { c.error(new Error("The device has been lost.")); } catch { /* 이미 닫혔다 */ } }, 30); } }); },
    async close() { p.readable = null; }, async setSignals() { p.signals++; } };
  return p;
}
const listen = (p: Fake, over: Record<string, unknown> = {}) => checkBoot(p, { notes, version: "0.1.0", baud: 115200, ports: async () => [p], timing, ...over });

describe("켜질 때 찍은 줄로 판정", () => {
  it("칩이 스스로 찍는 줄만으로는 켜졌다고 하지 않는다", () => {
    expect(judgeBoot(["ESP-ROM:esp32c3-api1-20210207", "rst:0x1 (POWERON),boot:0xc", "entry 0x403cc710"], { notes, version: "0.1.0" })).toBeNull();
  });
  it("버전이 맞으면 확인, 다르면 다른 버전, 번호가 다르면 다른 한 대", () => {
    expect(judgeBoot(["fw=0.1.0 receiver radio=ok"], { notes, version: "0.1.0" })).toMatchObject({ state: "seen", version: "0.1.0" });
    expect(judgeBoot(["fw=0.0.9 receiver"], { notes, version: "0.1.0" })).toMatchObject({ state: "old", version: "0.0.9" });
    expect(judgeBoot(["fw=0.1.0 unit=2"], { notes, version: "0.1.0", instance: "3", instances: ["1", "2", "3"] })?.state).toBe("other");
  });
  it("버전이 맞아도 고장 신호가 먼저다", () => {
    expect(judgeBoot(["[ERR] imu", "fw=0.1.0"], { notes, version: "0.1.0" })).toMatchObject({ state: "fault", note: expect.stringContaining("센서의 선을 봐요") });
  });
});

describe("포트를 다시 열어 듣기", () => {
  it("한 번 리셋하고 설명서와 맞는 줄을 찾으면 '보드에서 확인됐어요'", async () => {
    const p = port(["ESP-ROM:esp32s3\r\n", "fw=0.1.0 rec", "eiver radio=ok\r\n"]), v = await listen(p);
    expect(v).toMatchObject({ state: "seen", version: "0.1.0", line: "fw=0.1.0 receiver radio=ok" }); expect(p.signals).toBe(2);
    expect(uploadResult(v, notes)).toMatchObject({ tone: "ok", title: "보드에서 확인됐어요 · 0.1.0" });
  });
  it("줄이 없으면 못 받았다고 그대로 말하고, 눈으로 볼 것을 준다", async () => {
    const v = await listen(port([])); expect(v.state).toBe("silent");
    expect(uploadResult(v, notes)).toMatchObject({ tone: "look", title: "올렸지만 보드의 답은 못 받았어요", sign: "초록 불이 1초에 한 번 깜빡여요" });
  });
  it("리셋하며 USB가 새로 잡히면 같은 보드를 다시 찾아 읽고, 다시 리셋하지 않는다", async () => {
    let gone = false; const old = port([], { dies: true, refuse: () => gone }), fresh = port(["fw=0.1.0 ok\n"]), stranger = port(["fw=9.9.9\n"], { info: { usbVendorId: 0x2341, usbProductId: 0x43 } });
    setTimeout(() => { gone = true; }, 25);
    const v = await listen(old, { ports: async () => gone ? [stranger, fresh] : [old] });
    expect(v).toMatchObject({ state: "seen", version: "0.1.0" }); expect(v.port).toBe(fresh); expect(fresh.signals).toBe(0); expect(stranger.opened).toBe(0);
  });
  it("같은 보드가 둘이라 가릴 수 없으면 아무거나 고르지 않는다", async () => {
    const old = port([], { refuse: () => true }), a = port(["fw=0.1.0\n"]), b = port(["fw=0.1.0\n"]);
    expect(await listen(old, { ports: async () => [a, b] })).toMatchObject({ state: "port", port: null }); expect(a.opened + b.opened).toBe(0);
  });
});

describe("칩과 내려받는 파일", () => {
  it("칩 이름을 계열로 읽는다", () => {
    expect(chipFamily("ESP32-S3 (QFN56) (revision v0.2)")).toBe("esp32s3"); expect(chipFamily("ESP32-C3 (QFN32)")).toBe("esp32c3"); expect(chipFamily("ESP32-D0WD-V3")).toBe("esp32");
  });
  it("ESP32의 조각은 제자리에 이어 붙여 한 파일로 준다", () => {
    const f = oneFile([{ name: "a.bootloader.bin", offset: 2, data: new Uint8Array([1, 2]) }, { name: "a.bin", offset: 6, data: new Uint8Array([9]) }] as never, { chip: "esp32c3" }, "pod_1")!;
    expect([...f.data]).toEqual([255, 255, 1, 2, 255, 255, 9]); expect(f.name).toBe("pod_1.bin");
    expect(oneFile([{ name: "r.uf2", offset: 0, data: new Uint8Array([5]) }] as never, { chip: "rp2040" }, "remote")!.name).toBe("remote.uf2");
  });
});
