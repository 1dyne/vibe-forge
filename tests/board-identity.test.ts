import { afterEach, describe, expect, it, vi } from "vitest";
import { runOf, startUpload } from "../apps/web/app/upload-run";
import { boardWho, otherBoard } from "../apps/web/lib/board-identity";
import { podProject } from "./pod-fixture";

// 같은 칩의 보드는 칩으로 가릴 수 없다. 켜질 때의 줄로 가려, 다른 장치면 쓰기 전에 멈춘다.
const p = podProject(), names = (line: string) => boardWho(p, [line])?.found.map((f) => f.label) ?? null;
describe("꽂힌 보드가 무엇인지", () => {
  it("장치 이름과 번호를 읽는다", () => {
    expect(names("fw=0.1.0 receiver radio=ok")).toEqual(["수신기"]); expect(names("fw=0.1.0 pod unit=1")).toEqual(["포드 1번"]); expect(names("fw=0.1.0 shin node=2")).toEqual(["정강이 포드 2번"]);
  });
  it("번호만 있으면 가려지지 않은 대로 모두 말하고, 모르는 줄에서는 말하지 않는다", () => {
    expect(names("fw=0.1.0 node=1")).toEqual(["포드 1번", "정강이 포드 1번"]); expect(names("fw=0.1.0 node=6")).toEqual(["포드 6번"]);
    expect(names("hello")).toBeNull(); expect(names("got packet from pod")).toBeNull(); expect(names("ESP-ROM:esp32c3")).toBeNull();
  });
  it("올리려는 한 대와 다를 때만 다르다고 한다", () => {
    const pod1 = boardWho(p, ["fw=0.1.0 pod unit=1"]);
    expect(otherBoard(pod1, { unitId: "shin", instance: "1" })).toBe("포드 1번"); expect(otherBoard(pod1, { unitId: "pod", instance: "2" })).toBe("포드 1번"); expect(otherBoard(pod1, { unitId: "pod", instance: "1" })).toBeNull();
    expect(otherBoard(boardWho(p, ["fw=0.1.0 node=1"]), { unitId: "shin", instance: "1" })).toBeNull(); expect(otherBoard(null, { unitId: "shin", instance: "1" })).toBeNull();
  });
});

describe("포드 1번을 꽂아 둔 채 정강이 포드 1번의 '올리기'를 누른다", () => {
  afterEach(() => vi.unstubAllGlobals());
  const setup = (id: string, says: string[]) => {
    const wrote: string[] = [], asked: string[] = [];
    const port = { readable: null as ReadableStream | null, async open() { this.readable = new ReadableStream({ start(c) { for (const l of says) c.enqueue(new TextEncoder().encode(`${l}\r\n`)); } }); }, async close() { this.readable = null; }, async setSignals() {}, getInfo: () => ({ usbVendorId: 1, usbProductId: 1 }) };
    vi.stubGlobal("navigator", { serial: { requestPort: async () => port, getPorts: async () => [port] } });
    vi.stubGlobal("window", { __dalgrakFlasher: async () => { wrote.push("쓰기"); return { chip: "ESP32-C3" }; } });
    vi.stubGlobal("fetch", async (url: string) => { asked.push(String(url)); return new Response(JSON.stringify({ error: "여기까지" }), { status: 500 }); });
    return { project: podProject({ id }), wrote, asked, shin: { unitId: "shin", instance: "1", label: "정강이 포드 1번" } };
  };
  it("컴파일도 쓰기도 하기 전에 멈추고 '지금 이 보드'를 말한다", async () => {
    const { project, wrote, asked, shin } = setup("silent-move", ["fw=0.1.0 pod unit=1"]);
    await startUpload({ project, device: shin, onProject: () => {} });
    expect(runOf("silent-move", shin)).toMatchObject({ phase: "same", other: "포드 1번", by: "board" }); expect(wrote).toEqual([]); expect(asked).toEqual([]);
    // 이 보드를 정강이 포드로 바꾸려는 것이면 사람이 고른 뒤에만 이어 간다
    await startUpload({ project, device: shin, onProject: () => {}, sure: true }); expect(asked).toEqual(["/api/helper/compile"]);
  });
  it("보드가 제 이름을 말하면 묻지 않고 이어 간다", async () => {
    const { project, asked, shin } = setup("right-board", ["fw=0.1.0 shin unit=1"]);
    await startUpload({ project, device: shin, onProject: () => {} }); expect(asked).toEqual(["/api/helper/compile"]);
  });
});
