import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import BuildPanel from "../apps/web/app/build-guide/build-panel";
import DocsPanel from "../apps/web/app/docs-panel";
import MessageText from "../apps/web/app/message-text";
import { BoardAnswer } from "../apps/web/app/upload-card";
import UploadCard from "../apps/web/app/upload-card";
import { runOf, startUpload } from "../apps/web/app/upload-run";
import { ensureBuildGuide, viewBuildGuide, recordStep, tickStep } from "../apps/web/lib/build-guide";
import { firmwareRows, firmwareSummary, rowNamed } from "../apps/web/lib/firmware-devices";
import { addFlash, type FlashRecord } from "../apps/web/lib/firmware-notes";
import type { LocalProject } from "../apps/web/lib/project-types";
import { otherItems, placesFor, resultOf, resultRows, splitPlaces } from "../apps/web/lib/results";
import { sketchFolder } from "../apps/web/lib/sketch-folder";
import { workbenchItems } from "../apps/web/lib/workbench";
import { podProject } from "./pod-fixture";

const at = "2026-01-03T00:00:00.000Z";
const flash = (over: Partial<FlashRecord> = {}): FlashRecord => ({ id: Math.random().toString(36), version: "0.1.0", at, board: "b", method: "web", by: "person", ok: true, ...over } as FlashRecord);
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);

describe("펌웨어 자리", () => {
  it("보드 열한 개에 한 줄씩, 브라우저로 못 올리는 보드는 받기다", () => {
    const rows = firmwareRows(podProject());
    expect(rows.map((r) => r.label)).toEqual(["수신기", ...[1, 2, 3, 4, 5, 6, 7].map((n) => `포드 ${n}번`), "정강이 포드 1번", "정강이 포드 2번", "리모컨"]);
    expect(rows.every((r) => r.state === "ready")).toBe(true); expect(rows.map((r) => r.way)).toEqual([...Array(10).fill("web"), "file"]);
    expect(rowNamed(rows, "포드 3번")).toMatchObject({ unitId: "pod", instance: "3" }); expect(rowNamed(rows, "정강이 포드 2번")).toMatchObject({ unitId: "shin", instance: "2" });
  });
  it("올림·안 됨·새 버전을 가린다", () => {
    const p = podProject(); addFlash(p, flash({ unitId: "receiver", check: { state: "seen", at } })); addFlash(p, flash({ unitId: "pod", instance: "1", ok: false })); addFlash(p, flash({ unitId: "pod", instance: "2", version: "0.0.9" }));
    const [r, one, two] = firmwareRows(p); expect([r.state, one.state, two.state]).toEqual(["sent", "failed", "ready"]); expect(r.seen).toBe(true); expect(two.newer).toBe("0.1.0");
    expect(firmwareSummary(firmwareRows(p))).toBe("올림 1/11 · 안 됨 1");
  });
  it("코드가 없으면 없다고, 만드는 중이면 만드는 중이라고 한 줄로 말한다", () => {
    const p = podProject({ codeSpace: undefined });
    expect(firmwareSummary(firmwareRows(p))).toBe("아직 없음"); expect(firmwareSummary(firmwareRows(p, true))).toBe("아직 없음 · 대장이 만드는 중");
  });
  it("기록이 서른을 넘어도 한 대마다 마지막 성공은 남는다", () => {
    const p = podProject(); addFlash(p, flash({ unitId: "receiver" })); for (let i = 0; i < 40; i++) addFlash(p, flash({ unitId: "pod", instance: "1" }));
    expect(firmwareRows(p)[0].state).toBe("sent"); expect(p.firmware!.flashes.length).toBeLessThanOrEqual(31);
  });
  it("소스는 폴더 이름과 .ino 이름이 같은 폴더 하나로 준다", () => {
    const { name, zip } = sketchFolder([{ name: "pod.ino", content: "void setup(){}" }, { name: "unit_config.h", content: "x" }], "pod.ino", "pod_3");
    expect(zip.toString("latin1")).toContain(`${name}/${name}.ino`); expect(zip.toString("latin1")).toContain(`${name}/unit_config.h`);
  });
});

describe("올린 뒤 순서가 저절로 넘어가지 않는다", () => {
  /** 수신기의 '코드 올리기'에 와 있는 사람 */
  const there = () => {
    const p = podProject(); ensureBuildGuide(p); const list = p.buildGuide!.guide.steps, i = list.findIndex((s) => s.id === "flash@receiver"); expect(i).toBeGreaterThan(-1);
    for (const s of list.slice(0, i)) { for (const u of s.repeat?.units ?? []) p.buildGuide!.state = tickStep(p.buildGuide!, s.id, `${s.repeat!.battery ? "made" : "safe"}:${u.key}`, true); p.buildGuide!.state = recordStep(p.buildGuide!, s.id, "done", "person"); }
    return { p, now: () => viewBuildGuide(p)!.current?.step.id };
  };
  it("올린 기록이 생겨도, 보드가 답해도 '됐어요'를 누를 때까지 지금 단계다", () => {
    const { p, now } = there(); expect(now()).toBe("flash@receiver");
    addFlash(p, flash({ unitId: "receiver", check: { state: "wait", at } })); expect(now()).toBe("flash@receiver");
    p.firmware!.flashes.at(-1)!.check = { state: "seen", at, version: "0.1.0" }; expect(now()).toBe("flash@receiver");
    p.firmware!.flashes.at(-1)!.check!.answer = "ok"; expect(now()).not.toBe("flash@receiver");
  });
  it("동작 확인 단계는 볼 것을 글로 먼저 보이고 그림은 접는다", () => {
    const { p } = there(); addFlash(p, flash({ unitId: "receiver", check: { state: "seen", at, version: "0.1.0", answer: "ok" } }));
    const view = viewBuildGuide(p), out = html(createElement(BuildPanel, { view, project: p, onNext: () => {}, onStuck: () => {}, watch: (d: { unitId?: string }) => createElement(BoardAnswer, { watch: true, device: d, project: p, onProject: () => {} }) } as never));
    expect(view.current!.step.kind).toBe("check"); expect(out.indexOf("초록 불이 1초에 한 번 깜빡여요")).toBeGreaterThan(-1); expect(out.indexOf("초록 불이")).toBeLessThan(out.indexOf("<summary>그림"));
  });
  it("미뤄 둔 올리기도 올리자마자 다음 장치로 넘어가지 않는다", () => {
    const { p, now } = there(); p.buildGuide!.state = recordStep(p.buildGuide!, "flash@receiver", "skipped", "person");
    addFlash(p, flash({ unitId: "receiver", check: { state: "silent", at } })); expect(now()).toBe("flash@receiver");
  });
  it("확인 칸이 없는 예전 기록은 예전처럼 끝난 것으로 본다", () => {
    const { p, now } = there(); p.buildGuide!.state = recordStep(p.buildGuide!, "flash@receiver", "skipped", "person"); addFlash(p, flash({ unitId: "receiver" }));
    expect(now()).not.toBe("flash@receiver");
  });
  const answer = (check: FlashRecord["check"]) => { const p = podProject(); addFlash(p, flash({ unitId: "receiver", check })); return html(createElement(BoardAnswer, { project: p, device: { unitId: "receiver", label: "수신기" }, onProject: () => {} })); };
  it("보드가 답했으면 확인됐다고, 답이 없으면 없다고 하고 볼 것과 다시 확인을 준다", () => {
    expect(answer({ state: "seen", at, version: "0.1.0" })).toContain("보드에서 확인됐어요 · 0.1.0");
    const quiet = answer({ state: "silent", at }); expect(quiet).toContain("올렸지만 보드의 답은 못 받았어요"); expect(quiet).toContain("초록 불이 1초에 한 번 깜빡여요"); expect(quiet).toContain("다시 확인"); expect(quiet).not.toContain("확인됐어요");
  });
});

describe("올리기 실패는 남는다", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("다시 그려도 실패와 까닭이 그대로고, 그 한 대의 이름이 보인다", async () => {
    const p = podProject({ id: "stay" }), device = { unitId: "receiver", label: "수신기" }, port = { getInfo: () => ({}) };
    vi.stubGlobal("navigator", { serial: { requestPort: async () => port, getPorts: async () => [port] } });
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "컴파일하지 못했어요." }), { status: 500 }));
    await startUpload({ project: p, device, onProject: () => {} });
    expect(runOf("stay", device)).toMatchObject({ phase: "failed", at: "compile", line: "컴파일하지 못했어요." });
    const draw = () => html(createElement(UploadCard, { project: { ...p }, device, unitId: "receiver", onProject: () => {}, onAsk: () => {}, onCode: () => {} } as never));
    expect(draw()).toContain("컴파일하지 못했어요."); expect(draw()).toBe(draw()); expect(draw()).toContain("수신기"); expect(draw()).toContain('data-state="bad"');
    expect(runOf("stay", { unitId: "pod", instance: "1" }).phase).toBe("idle"); // 다른 한 대의 카드에는 번지지 않는다
  });
});

describe("결과 넷이 먼저다", () => {
  const p = podProject(), items = workbenchItems(p as LocalProject);
  it("문서 목록은 넷으로 시작하고, 나머지는 접힌 '더 보기'에 모두 남는다", () => {
    const out = html(createElement(DocsPanel, { items, tab: "build", results: resultRows(p, items), onResult: () => {}, onOpen: () => {}, onClose: () => {} } as never));
    expect([...out.matchAll(/data-result="(\w+)"/g)].map((m) => m[1])).toEqual(["firmware", "mockup", "screen", "print"]);
    expect(out.indexOf("data-result=\"print\"")).toBeLessThan(out.indexOf("더 보기")); expect(out).toMatch(/<details class="docs-more">/);
    expect(resultRows(p, items)[0].line).toBe("올림 0/11");
  });
  it("넷에 들지 않는 문서는 하나도 빠지지 않고 회로가 맨 앞이다", () => {
    const fake = ["plan", "mockup", "qa", "circuit", "firmware", "document"].map((kind, i) => ({ id: `${kind}${i}`, kind })) as never as Parameters<typeof otherItems>[0];
    expect(otherItems(fake).map((i) => i.kind)).toEqual(["circuit", "plan", "qa", "document"]);
  });
});

describe("대장의 말 속의 자리", () => {
  it("따옴표로 쓴 자리는 단추가 되고 한 대까지 가리킨다", () => {
    expect(splitPlaces("'펌웨어 · 포드 3번'에서 올려 주세요.")).toEqual([{ kind: "place", text: "펌웨어 · 포드 3번", want: "result:firmware/포드 3번" }, { kind: "text", text: "에서 올려 주세요." }]);
    expect(resultOf("result:firmware/포드 3번")).toEqual({ id: "firmware", focus: "포드 3번" }); expect(resultOf("circuit")).toBeNull();
    const out = html(createElement(MessageText, { text: "**'출력 파일'**에서 받아요.", onPlace: () => {} })); expect(out).toContain('class="place-link">출력 파일');
    expect(html(createElement(MessageText, { text: "'출력 파일'에서 받아요." }))).not.toContain("place-link");
  });
  it("자리를 말하지 않고 올리라거나 뽑으라고 하면 단추 하나를 붙이고, 지난 일을 말할 때는 붙이지 않는다", () => {
    expect(placesFor("수신기 펌웨어를 컴파일해서 올려 주세요.")).toEqual(["firmware"]); expect(placesFor("STL을 뽑아 주세요.")).toEqual(["print"]);
    expect(placesFor("'펌웨어'에서 코드를 올려 주세요.")).toEqual([]); expect(placesFor("펌웨어를 다 썼어요. 이제 선을 이어요.")).toEqual([]);
  });
});
