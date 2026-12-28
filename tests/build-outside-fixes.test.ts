// 바깥의 처음 만드는 사람 둘(라즈베리 파이 11단계, 팔뚝 밴드 10단계)이 막힌 곳. 고친 뒤 다시 생기지 않게 적어 둔다.
import { describe, expect, it } from "vitest";
import { blankCode } from "../apps/web/lib/code-space/service";
import { viewBuildGuide, deriveBuildGuide, emptyState } from "../apps/web/lib/build-guide";
import { waitOf } from "../apps/web/lib/build-guide/finish";
import { buildScene } from "../apps/web/lib/build-guide/scene";
import { generateSteps } from "../apps/web/lib/build-guide/steps";
import { buildProgress } from "../apps/web/lib/forge-tabs";
import { guideIdByName } from "../apps/web/lib/firmware-guide";
import { ideSteps } from "../apps/web/lib/firmware-steps";
import { HELPER_NAME } from "../apps/web/lib/linux-device";
import { OWN_PLAN_LINE } from "../apps/web/lib/turn-cost";
import { projectNeeds } from "../apps/web/lib/needs";
import { polite, rename } from "../apps/web/lib/polite";
import type { LocalProject } from "../apps/web/lib/project-types";
import band from "./forearm-band.fixture.json";
import pi5 from "./computer-pi5.fixture.json";

const wear = (over: object = {}) => ({ ...structuredClone(band), ...over }) as unknown as LocalProject;
const pi = (over: object = {}) => ({ ...structuredClone(pi5), ...over }) as unknown as LocalProject;
const all = (x: unknown) => JSON.stringify(x);
/** 앞에서부터 이 단계들을 끝냈다고 적은 프로젝트 */
const withResults = (results: Record<string, "done" | "skipped">, more: object = {}) => {
  const p = wear(more), guide = deriveBuildGuide(p), state = emptyState();
  for (const [id, status] of Object.entries(results)) state.results[id] = { status } as (typeof state.results)[string];
  return { ...p, buildGuide: { guide, state } } as unknown as LocalProject;
};
const ready = (p: LocalProject) => { const v = viewBuildGuide(p); if (v.state !== "ready") throw new Error(v.state); return v; };

describe("말투와 이름", () => {
  it("평서형 끝맺음을 해요체로 바꾼다", () => { expect(polite("한두 시간 둡니다.")).toBe("한두 시간 둬요."); expect(polite("손을 놓고 기다려요.")).toBe("손을 놓고 기다려요."); });
  it("이름을 바꾸면 조사도 맞춘다", () => expect(rename("터미널 도우미를 켜요", /터미널 도우미/g, HELPER_NAME)).toBe("달그락 연결 앱을 켜요"));
});

describe("팔뚝 밴드", () => {
  const steps = generateSteps(wear(), [], "none").steps, by = (re: RegExp) => steps.find((s) => re.test(s.title))!;
  const shown = steps.map((s) => ({ t: s.title, a: s.action, l: s.lines, d: s.doneLook, m: s.mistake, tools: s.tools, parts: s.parts.map((p) => p.name) }));
  it("부품 하나에 이름 하나", () => {
    expect(all(shown)).not.toMatch(/진동 유닛|·유닛|전용 케이블|케이블 하나|둡니다/);
    expect(all(shown)).not.toMatch(/(?<!데이터 )USB(-C)? 케이블/);
  });
  it("걸음은 한 번씩만 나온다: 책상 시험 → 몸체 조립 → 써 보기", () => {
    const phases = steps.map((s) => s.phase).filter((p, i, a) => p && p !== a[i - 1]);
    expect(new Set(phases).size).toBe(phases.length); expect(phases).toEqual(["bench", "body", "try"]);
  });
  it("흔한 실수는 그 단계의 것이다. 코드를 올리기 전에는 떨림을 기대하지 않는다", () => {
    expect(all(steps.filter((s) => s.phase === "body").map((s) => s.mistake))).not.toMatch(/억지로/);
    expect(by(/케이블 잇기/).mistake).not.toMatch(/떨/);
  });
  it("기다리는 시간은 조립 시간과 따로다", () => {
    expect(waitOf("한두 시간 둬요.")).toMatchObject({ minutes: 120, label: "1~2시간" }); expect(waitOf("패드를 붙여 30초 눌러요.")).toBeNull();
    const s = by(/패드 붙이기/); expect(s.waitMinutes).toBe(120); expect(s.minutes).toBeLessThan(60);
    const v = ready(withResults({})); expect(v.today!.waitLeft).toBe(120);
  });
  it("쓰는 도구는 꺼내 놓기에 다 있다", () => { const need = new Set(steps.flatMap((s) => s.tools)), first = new Set(steps[0].tools); for (const t of need) expect(first.has(t), t).toBe(true); expect([...first]).toEqual(expect.arrayContaining(["가위", "마른 천", "USB 충전기", "컴퓨터", "USB 데이터 케이블"])); });
  it("코드 올리기: 화면에 없는 단추를 말하지 않고, 바로 올리지 못하는 보드라고 말한다", () => { const s = by(/코드 올리기/); expect(all([s.action, s.lines])).toContain("아직 달그락 화면에서 바로 올리지 못해요"); expect(all([s.action, s.lines])).not.toMatch(/만들기 탭/); });
  it("단추 A를 쓰는 단계는 코드가 있어야 한다고 말하고, 그림이 단추를 짚는다", () => {
    const s = by(/기준 잡고/); expect(s.button!.note).toContain("코드를 올린 뒤에만"); expect(s.needsCode).toBe(true);
    const scene = buildScene(wear(), steps).steps[s.id]; expect(all([scene.stage, scene.stages])).toContain("단추 A");
  });
  it("차고 붙이기: 첫 줄에는 진동 모터가 케이블에 매달려 있고(아직 안 붙임), 둘째 줄에는 붙이는 자리와 연결 케이블까지 있다", () => {
    const scene = buildScene(wear(), steps).steps[by(/밴드 차고 붙이기/).id], [a, b] = scene.stages!.map((x) => x!);
    expect(a.labels.some((l) => /아직 안 붙여요/.test(l.text))).toBe(true); expect(a.items.some((i) => i.id === "unit")).toBe(true); expect((a.ropes ?? []).some((r) => r.id.startsWith("worn-cable"))).toBe(true); expect(b.items.some((i) => i.id === "unit")).toBe(true);
    expect((b.ropes ?? []).some((r) => r.id.startsWith("worn-cable"))).toBe(true); expect(b.labels.map((l) => l.text)).toContain("연결 케이블");
  });
  it("필요한 것: 컴퓨터와 돈이 드는 코드 만들기를 미리 말한다", () => {
    // 연결 앱이 켜져 있으면 돈이 든다고 하지 않는다
    const own = projectNeeds(wear(), OWN_PLAN_LINE).find((n) => n.id === "code")!; expect(own.note).toBe(OWN_PLAN_LINE); expect(own.why).not.toContain("돈이");
    expect(projectNeeds(wear()).find((n) => n.id === "code")!.why).toContain("돈이 드는 단계");
    const needs = projectNeeds(wear(), "예상 약 600원~1,400원"); expect(needs.map((n) => n.name)).toEqual(["연결 케이블", "컴퓨터", "Arduino IDE", "코드 만들기"]); expect(all(needs)).toContain("600원");
  });
});

describe("코드 올리기를 미루면", () => {
  const steps = generateSteps(wear(), [], "none").steps, upTo = steps.findIndex((s) => s.id === "flash");
  const before = Object.fromEntries(steps.slice(0, upTo).map((s) => [s.id, "done" as const]));
  const waitingIds = steps.filter((s) => s.needsCode).map((s) => s.id), free = steps.slice(upTo + 1).filter((s) => !s.needsCode);
  it("코드가 필요한 단계는 끝난 것이 아니라 기다린다", () => {
    expect(waitingIds.length).toBeGreaterThanOrEqual(3);
    const p = withResults({ ...before, flash: "skipped" }), v = ready(p), list = v.sessions.flatMap((s) => s.steps);
    expect(v.postponed).toBe(true); expect(list.filter((s) => s.waiting).map((s) => s.id)).toEqual(waitingIds);
    expect(v.sessions.reduce((n, s) => n + s.done, 0)).toBe(upTo); expect(buildProgress(p)!.done).toBe(upTo);
    expect(v.current!.step.id).toBe(free[0].id);
  });
  it("몸체까지 다 하면 코드 올리기로 돌아온다. 조립 완료가 아니다", () => {
    const v = ready(withResults({ ...before, flash: "skipped", ...Object.fromEntries(free.map((s) => [s.id, "done" as const])) }));
    expect(v.finished).toBe(false); expect(v.current!.step.id).toBe("flash");
  });
  it("올리고 나면 확인 단계가 이어진다", () => {
    const v = ready(withResults({ ...before, flash: "skipped", ...Object.fromEntries(free.map((s) => [s.id, "done" as const])) }, { firmware: { flashes: [{ id: "x", at: "2026-12-26T00:00:00Z", ok: true, method: "ide" }] } }));
    expect(v.postponed).toBeFalsy(); expect(v.current!.step.id).toBe(waitingIds[0]);
  });
});

describe("라즈베리 파이", () => {
  const steps = generateSteps(pi(), [], "none").steps, role = (r: string) => steps.find((s) => s.role === r)!;
  it("이름은 '달그락 연결 앱' 하나다", () => { const { name: _n, ...rest } = { name: "", steps }; expect(all(rest).replace(/dalgrak-helper/g, "")).not.toMatch(/도우미/); });
  it("계정 셋과 까닭, 없을 때를 맨 위에서 말한다", () => {
    const needs = [...role("desktop").howto!.needs!, ...role("signin").howto!.needs!]; expect(needs.map((n) => n.name)).toEqual(["Raspberry Pi 계정", "달그락 계정", "ChatGPT 계정"]); expect(needs[2].note).toMatch(/없으면/);
    expect(projectNeeds(pi()).map((n) => n.name)).toEqual(["노트북이나 컴퓨터", ...needs.map((n) => n.name), "만일을 위해: 모니터·키보드·마우스"]);
  });
  it("'연결됨'을 말하는 단계에는 그 표시가 카드에 있다", () => { for (const s of steps) if (/연결됨/.test(all([s.doneLook, s.howto]))) expect(s.live, s.title).toBe("helper"); });
  it("막힐 수 있는 길마다 다른 길이 있다: 이름을 못 찾을 때, 바탕 화면이 안 보일 때, 저절로 안 켜질 때", () => {
    expect(all(role("login").howto!.fallback)).toMatch(/공유기/); expect(all(role("desktop").howto!.fallback)).toMatch(/모니터/); expect(all(role("verify").howto!.fallback)).toContain("do_boot_behaviour B4");
  });
  it("글과 그림이 같은 자리를 말한다: 뒤쪽·왼쪽이라고 하지 않고, 카드의 금색 면은 보드 쪽", () => {
    expect(all(["seat_board", "insert_card", "fan_cable", "power"].map((r) => [role(r).action, role(r).lines]))).not.toMatch(/뒤쪽|왼쪽|오른쪽|\(아래\)/);
    expect(all([role("fan_cable").action, role("fan_cable").lines])).toContain("보호 덮개");
  });
  it("Imager에서 고르는 셋에는 그림이 있다", () => expect(role("os_image").howto!.items.map((i) => i.pic).filter(Boolean)).toEqual(["imager_device", "imager_os", "imager_storage"]));
  it("마이크로컨트롤러의 말이 없다", () => expect(all(steps)).not.toMatch(/코드 올리기|'올리기'/));
});

describe("줄마다 다른 그림", () => {
  it("동작 확인은 그 줄에서 볼 것 하나만 짚는다", () => {
    const steps = generateSteps(wear(), [], "none").steps, s = steps.find((x) => x.title === "동작 확인")!;
    const stages = buildScene(wear(), steps).steps[s.id].stages!.map((x) => x!);
    expect(stages.map((x) => x.labels.filter((l) => l.tone === "do").map((l) => l.text.replace(/^.*: /, "")))).toEqual([["전원 단추 2초"], ["화면 보기"], ["떨림"]]);
    expect(stages.map((x) => x.marks.length)).toEqual([1, 1, 1]); expect(stages[1].marks[0]).not.toEqual(stages[2].marks[0]);
  });
});

describe("M5StickC Plus2에 직접 올리는 법", () => {
  it("보드 주소·보드 이름·라이브러리·폴더째 열기까지 순서에 있다", () => {
    const text = ideSteps(guideIdByName("M5Stack M5StickC Plus2"), null, { folder: true }).map((s) => s.do).join("\n");
    for (const word of ["package_m5stack_index.json", "M5StickCPlus2", "라이브러리 관리자", "‘펌웨어’에서 ‘받기’", "스케치 폴더"]) expect(text).toContain(word);
    expect(guideIdByName("M5StickC")).toBeUndefined();
  });
});

describe("빈 코드", () => {
  it("빈 줄뿐인 main.py와 서버가 만든 핀 파일만 있으면 코드가 없는 것이다", () => {
    expect(blankCode([{ path: "firmware/main.py", content: "\n".repeat(103) }, { path: "firmware/dalgrak_pins.py", content: "PIN_A = 3\n" }])).toBe(true);
    expect(blankCode([{ path: "firmware/main.py", content: "print('hi')\n" }])).toBe(false);
    expect(blankCode([{ path: "firmware/a.ino", content: "#include <Wire.h>\n" }])).toBe(false);
  });
});
