import { afterEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import UploadCard, { FlashResult } from "../apps/web/app/upload-card";
import { chipMatches, pickPort, wrongChip } from "../apps/web/lib/esp-flasher";
import { uploadTrouble } from "../apps/web/lib/upload-trouble";
import { freshFlash } from "../apps/web/lib/build-guide/devices";
import { instanceConfig, withUnitNumber, type DesignUnit } from "../apps/web/lib/units";
import type { FlashRecord } from "../apps/web/lib/firmware-notes";
import type { LocalProject } from "../apps/web/lib/project-types";

// 무엇을 어디에 올리는지 보이고, 다른 보드면 쓰기 전에 멈추고, 올린 결과가 남는다.
afterEach(() => vi.unstubAllGlobals());
const now = Date.parse("2026-12-28T09:20:00Z");
const rec = (over: Partial<FlashRecord> = {}): FlashRecord => ({ id: "f1", at: "2026-12-28T09:15:34Z", method: "web", ok: true, version: "0.1.0", unitId: "receiver", ...over }) as FlashRecord;
const withFlash = (r: FlashRecord) => ({ firmware: { flashes: [r] } }) as unknown as LocalProject;

describe("다른 보드에 올리지 않는다", () => {
  it("칩이 같으면 지나가고, 다르면 멈춘다. ESP32와 ESP32-S3도 다른 칩이다", () => {
    expect(chipMatches("esp32s3", "ESP32-S3")).toBe(true);
    expect(chipMatches("esp32c3", "ESP32-C3")).toBe(true);
    expect(chipMatches("esp32s3", "ESP32-C3")).toBe(false);
    expect(chipMatches("esp32", "ESP32-S3")).toBe(false);
    expect(chipMatches(undefined, "ESP32-C3")).toBe(true);
  });
  it("멈춘 까닭은 '다른 보드'로 보이고, 아무것도 안 올렸다고 말한다", () => {
    const t = uploadTrouble(wrongChip("esp32s3", "ESP32-C3"), { boardName: "M5Stack ATOMS3 Lite", bootButton: null as never });
    expect(t.kind).toBe("wrong_board");
    expect(t.title).toContain("아무것도 안 올렸어요");
    expect(t.steps[0]).toBe("M5Stack ATOMS3 Lite만 꽂아요.");
  });
  it("장치가 여럿이면 허락해 둔 보드가 하나여도 고르게 한다", async () => {
    const known = { id: "앞서 쓴 보드" }, picked = { id: "고른 보드" };
    const requestPort = vi.fn(async () => picked);
    vi.stubGlobal("navigator", { serial: { getPorts: async () => [known], requestPort } });
    expect(await pickPort()).toBe(known);
    expect(await pickPort({ ask: true })).toBe(picked);
    expect(requestPort).toHaveBeenCalledTimes(1);
  });
});

describe("올린 결과", () => {
  it("이 화면에서 방금 올린 것만 묻고, 답했거나 하루가 지났거나 실패한 것은 묻지 않는다", () => {
    expect(freshFlash(withFlash(rec()), null, now)?.id).toBe("f1");
    expect(freshFlash(withFlash(rec()), "f1", now)).toBeNull();
    expect(freshFlash(withFlash(rec({ at: "2026-12-26T09:15:34Z" })), null, now)).toBeNull();
    expect(freshFlash(withFlash(rec({ ok: false })), null, now)).toBeNull();
    expect(freshFlash(withFlash(rec({ method: "ide" })), null, now)).toBeNull();
  });
  it("무엇이 어느 보드에 올라갔는지와 정상일 때 보이는 것을 보인다", () => {
    const project = { id: "p", name: "움직임 기록", firmware: { flashes: [], units: { receiver: { notes: { summary: "", version: "0.1.0", baud: 115200, onBoot: [], serialLines: [], normal: ["불이 파랑"], faults: [{ sign: "불이 빨강", meaning: "무선 실패", next: "다시 꽂아요" }], updatedAt: "" } } } } } as unknown as LocalProject;
    const html = renderToStaticMarkup(createElement(FlashResult, { project, flash: rec({ board: "M5Stack ATOMS3 Lite" }), label: "수신기", onOk: () => {}, onAsk: () => {} }));
    for (const x of ["올렸어요", "수신기", "0.1.0", "M5Stack ATOMS3 Lite", "불이 파랑", "불이 빨강", "됐어요", "아직이에요"]) expect(html).toContain(x);
  });
  it("올리기 카드는 펌웨어 이름과 꽂을 보드를 보인다", () => {
    const project = { id: "p", name: "움직임 기록", firmware: { flashes: [] }, workspaceFiles: [], build: { blueprint: { board: "", components: [{ ref: "N1", type: "board", valueOrModel: "Seeed XIAO ESP32C3", catalogId: "xiao-esp32c3" }], nets: [], units: [{ id: "pod", name: "포드", board: "Seeed XIAO ESP32C3", boardRef: "N1", count: 7 }] } } } as unknown as LocalProject;
    const html = renderToStaticMarkup(createElement(UploadCard, { project, device: { unitId: "pod", instance: "pod-1", label: "포드 1번" }, onProject: () => {}, onAsk: () => {}, onDetail: () => {}, onCode: () => {} }));
    expect(html).toContain("포드 1번"); expect(html).toContain("XIAO ESP32C3"); expect(html).toContain("꽂을 보드");
  });
});

describe("같은 장치 여러 대의 번호", () => {
  const unit = { id: "pod", name: "포드", count: 3, platform: "arduino", instances: [1, 2, 3].map((n) => ({ id: `pod-${n}`, label: `${n}번`, settings: { UNIT_ID: String(n) } })) } as unknown as DesignUnit;
  const files = [{ name: "pod.ino", content: "#include \"unit_config.h\"\nvoid setup(){}" }, { name: "unit_config.h", content: instanceConfig(unit)!.content }];
  it("고른 한 대의 번호를 사본에만 넣는다", () => {
    const at = (id: string) => /#define UNIT_INDEX (\d+)$/m.exec(withUnitNumber(files, unit, id).files[1].content)?.[1];
    expect(["pod-1", "pod-2", "pod-3"].map(at)).toEqual(["0", "1", "2"]);
    expect(files[1].content).toContain("#define UNIT_INDEX 0  //");
    expect(withUnitNumber(files, unit, "pod-3").files[1].content).toContain("#define UNIT (UNIT_TABLE[UNIT_INDEX])");
  });
  it("한 대를 고르지 않았거나 한 대뿐이면 그대로 두고, 번호 자리가 없으면 그렇다고 말한다", () => {
    expect(withUnitNumber(files, unit, null)).toEqual({ files, numbered: null });
    expect(withUnitNumber(files, { ...unit, count: 1 }, "pod-1").numbered).toBeNull();
    expect(withUnitNumber(files.slice(0, 1), unit, "pod-2").numbered).toBe(false);
  });
});
