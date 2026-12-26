// 바깥 사람이 설계한 책상 로봇(ESP32 DevKit 30핀 + PCA9685 서보 드라이버 + 170홀 미니 브레드보드)을 끝까지 걸어 보고 적은 것에서 나왔다:
// 줄 번호 없이 판 밖의 한 점으로 모이던 선, 서보로 그려진 드라이버, 두 전원을 잇는 문장, 빠진 고정 단계, 화면마다 다른 수와 시간.
import { describe, expect, it } from "vitest";
import { innersOf } from "../apps/web/lib/build-guide/mounts";
import { breadFit } from "../apps/web/lib/build-guide/breadboard";
import { detailLine, generateSteps, supplyProblems } from "../apps/web/lib/build-guide/steps";
import { layoutItems, wireStages } from "../apps/web/lib/build-guide/wire-stage";
import type { GuideStep } from "../apps/web/lib/build-guide/types";
import { designDoc } from "../apps/web/lib/design-doc";
import { costLine, shopGroups } from "../apps/web/lib/forge-tabs";
import { optionTimeText, plannedPrintHours } from "../apps/web/lib/print-time";
import type { LocalProject } from "../apps/web/lib/project-types";
import { projectShape } from "../apps/web/lib/shape/print-service";
import { fixTypos, fixTyposDeep } from "../apps/web/lib/typos";
import { workflowFor } from "../apps/web/lib/workflow";
import band from "./forearm-band.fixture.json";
import deskFixture from "./desk-robot.fixture.json";
import robotFixture from "./robot-breadboard.fixture.json";

const load = (f: unknown) => structuredClone(f) as LocalProject;
const desk = () => load(deskFixture);
const steps = generateSteps(desk(), [], "service").steps;
const stages = wireStages(desk(), steps, { wearable: false });
const texts = (list: GuideStep[]) => list.flatMap((s) => [s.title, s.action, ...(s.lines ?? []), s.doneLook ?? "", s.mistake ?? ""].filter(Boolean));
const ALL = [["책상 로봇", desk(), steps], ["로봇", load(robotFixture), generateSteps(load(robotFixture), [], "service").steps], ["팔뚝 밴드", load(band), generateSteps(load(band), [], "none").steps]] as Array<[string, LocalProject, GuideStep[]]>;
const wires = steps.filter((s) => s.kind === "wire");

describe("선의 두 끝", () => {
  it("모든 선 끝은 그려진 부품이나 브레드보드 위에 있다", () => {
    let ends = 0;
    for (const [name, project, list] of ALL) {
      const all = wireStages(project, list, { wearable: name === "팔뚝 밴드" });
      for (const s of list.filter((x) => x.kind === "wire")) {
        const st = all[s.id]; expect(st, `${name} ${s.title}`).toBeTruthy(); if (!st || st.view !== "wire") continue;
        const solids = st.items.flatMap((it) => it.prims.map((p) => ({ lo: [0, 1, 2].map((k) => it.at[k] + p.at[k] - p.size[k] / 2), hi: [0, 1, 2].map((k) => it.at[k] + p.at[k] + p.size[k] / 2) })));
        for (const r of st.ropes ?? []) for (const e of [r.pts[0], r.pts[r.pts.length - 1]]) { ends++; expect(solids.some((b) => [0, 1, 2].every((k) => e[k] >= b.lo[k] - 6 && e[k] <= b.hi[k] + 6)), `${name} ${s.title} ${r.id} ${e.map(Math.round)}`).toBe(true); }
      }
    }
    expect(ends).toBeGreaterThan(80);
  });
  it("줄이 모자라면 줄을 지어내지 않고 핀에서 핀으로 잇는다", () => {
    const p = desk(), b = p.build!.blueprint;
    // 신호 갈래를 여럿 더해 양쪽 34줄에 다 놓을 수 없게 한다
    for (let i = 0; i < 40; i++) { b.components.push({ ...b.components.find((c) => c.ref === "TOF1")!, ref: `X${i}` }); b.nets.push({ name: `X${i}`, kind: "signal", members: [`X${i}.A`, `X${i}.B`, "BB1.X" + i, `TOF1.X${i}`] } as never); }
    p.assembly = undefined;
    const list = generateSteps(p, [], "service").steps, all = wireStages(p, list, { wearable: false }), w = list.filter((s) => s.kind === "wire");
    expect(w.length).toBeGreaterThan(10); expect(w.some((s) => s.bread)).toBe(false);
    for (const s of w) { expect(s.action).not.toMatch(/번 줄|브레드보드/); expect(s.connections.length, s.title).toBeGreaterThan(0); expect(all[s.id]?.marks.length ?? 0, s.title).toBeGreaterThanOrEqual(2); }
    expect(w.filter((s) => /'V\+'/.test(s.action)).map((s) => s.connections[0].from.ref + s.connections[0].to.ref).join()).toMatch(/J1/);
    expect(supplyProblems(p, list)).toEqual([]);
  });
  it("글은 핀 이름과 번호가 있는 줄(또는 양쪽 나사 단자)을 말한다", () => {
    expect(wires.length).toBeGreaterThan(18);
    for (const s of wires) { expect(s.action, s.title).toMatch(/\d+번 줄|나사 단자.*나사 단자/); expect(s.action).not.toMatch(/브레드보드의 '/); }
  });
  it("폭이 넓은 보드는 판에 꽂지 않고 옆에 둔다. 설계할 때도 맞지 않는다고 말한다", () => {
    expect(steps.flatMap((s) => s.bread?.seats ?? []).some((x) => x.ref === "U1")).toBe(false);
    expect(breadFit(desk())?.message).toMatch(/170홀.*빈 구멍/);
    expect(breadFit(load(robotFixture))).toBeNull();
  });
});

describe("전원과 서보", () => {
  it("두 전원을 잇는 단계가 없다", () => { for (const [name, p, list] of ALL) expect(supplyProblems(p, list), name).toEqual([]); });
  it("두 전원을 잇는 단계를 넣으면 잡아낸다", () => {
    const bad = structuredClone(steps), s = bad.find((x) => x.kind === "wire" && x.action.includes("'VCC'") && x.action.includes("서보 드라이버"))!;
    const w = s.bread!.wires![0], end = w.from.pin ? w.from : w.to; end.pin = "J1.+";
    expect(supplyProblems(desk(), bad).length).toBeGreaterThan(0);
  });
  it("글이 부르는 줄도 그 핀의 전원과 같다", () => {
    const nets = desk().build!.blueprint.nets, of = (pin: string) => nets.find((n) => n.members.includes(pin))?.name ?? "";
    for (const s of wires) for (const c of s.connections) for (const e of [c.from, c.to]) {
      const net = of(`${e.ref}.${e.pin}`); if (!/3V3|5V|GND/.test(net)) continue;
      const said = [...s.action.matchAll(/(3\.3V|5V|−) (?:모음 )?줄/g)].map((m) => m[1]);
      for (const x of said) expect(x, s.action).toBe(/3V3/.test(net) ? "3.3V" : /GND/.test(net) ? "−" : "5V");
    }
  });
  it("VCC는 3.3V 줄로, V+는 전원 잭으로 간다", () => {
    const vcc = wires.filter((s) => /서보 드라이버의 'VCC'/.test(s.action)), vp = wires.filter((s) => /'V\+'/.test(s.action));
    expect(vcc).toHaveLength(1); expect(vcc[0].action).toContain("3.3V 줄"); expect(vcc[0].action).not.toContain("5V 줄");
    expect(vp).toHaveLength(1); expect(vp[0].action).toMatch(/전원 잭의 \+/);
  });
  it("서보 넷은 설계가 정한 드라이버 자리에 통째로 꽂는다", () => {
    const plug = steps.filter((s) => s.plug?.kind === "servo");
    expect(plug.map((s) => /(.+?)의 플러그를 서보 드라이버 (\d+)번 자리/.exec([s.action, ...(s.lines ?? [])].join(" "))?.slice(1, 3).join(":").replace(/^.*요\. ?/, ""))).toEqual(["고개 서보:0", "왼 어깨 서보:1", "오른 어깨 서보:2", "오른 팔꿈치 서보:3"].map((x) => expect.stringContaining(x)));
    for (const s of plug) expect(stages[s.id].labels.some((l) => /\d+번 자리/.test(l.text))).toBe(true);
    expect(wires.some((s) => /서보의|주황/.test(s.action))).toBe(false);
  });
});

describe("늘어놓기와 살 것", () => {
  it("산 것과 도구를 산 수만큼 놓는다", () => {
    const items = layoutItems(desk(), steps), label = items.map((x) => x.label);
    expect(label).toEqual(expect.arrayContaining(["서보 4개", "서보 드라이버", "멀티미터", "브레드보드"]));
    expect(label.some((x) => /드라이버/.test(x) && !/서보/.test(x))).toBe(true);
    expect(items.filter((x) => x.kind === "servo").map((x) => x.count)).toEqual([4]);
  });
  it("서보 넷은 한 줄 4개이고, 주문한 뒤에도 종 수가 같다", () => {
    const before = costLine(desk())!, line = shopGroups(desk()).flatMap((g) => g.lines).filter((l) => /SG90/.test(l.name));
    expect(line).toHaveLength(1); expect(line[0].refs).toHaveLength(4); expect(line[0].qty).toBe(4);
    const p = desk(); p.workflow = { ...workflowFor(p), purchases: Object.fromEntries(p.build!.blueprint.components.map((c) => [c.ref, { status: "ordered" }])) } as never;
    expect(costLine(p)!.buying).toBe(before.buying);
    expect(shopGroups(p).flatMap((g) => g.lines)).toHaveLength(shopGroups(desk()).flatMap((g) => g.lines).length);
  });
});

describe("몸체", () => {
  const body = steps.filter((s) => s.phase === "body"), say = body.flatMap((s) => [s.action, ...(s.lines ?? [])]).join(" ");
  it("몸 안의 부품마다 고정하는 단계가 있고, 책상 회로를 옮기는 단계가 있다", () => {
    const fix = body.filter((s) => s.kind !== "check" && !s.move).flatMap((s) => [s.action, ...(s.lines ?? [])]).join(" ");
    for (const n of innersOf(desk())) if (!/콘덴서|다이오드/.test(n.name)) expect(fix, n.name).toContain(n.name);
    expect(say).toContain("오른팔 아래쪽"); expect(say).toContain("왼팔을");
    expect(steps.filter((s) => s.move === "out")).toHaveLength(1); expect(steps.filter((s) => s.move === "in")).toHaveLength(1);
    expect(steps.findIndex((s) => s.move === "out")).toBeLessThan(steps.findIndex((s) => s.kind === "housing"));
  });
  it("끝 그림은 앞(+y)에서 본다", () => { expect(stages[steps.at(-1)!.id].look.dir[1]).toBeGreaterThan(0); });
});

describe("단계의 말", () => {
  it("같은 말이 겹치거나, 자기를 자기에 꽂거나, 잘못 쓴 낱말이 없다", () => {
    for (const [name, , list] of ALL) for (const t of texts(list)) {
      expect(t, name).not.toMatch(/(^|\s)([가-힣A-Za-z0-9]{2,})[을를] \2(에|의|로|과|와)(\s|$)/);
      expect(t, name).not.toMatch(/(^|\s)([가-힣A-Za-z]{2,}) \2(\s|$)/);
      expect(t, name).not.toMatch(/([0-9]*V\d*)\1|3V3V3|납딘|꼽|암을|수를 암|고정 써요|\(을\)|undefined|\[object/);
    }
    expect(detailLine("M2×8 태핑 나사 4개로 고정")).not.toMatch(/고정 써요/);
  });
  it("USB 단자는 보드의 것을 부른다", () => {
    const flash = steps.find((s) => s.kind === "flash")!;
    expect(stages[flash.id].labels.map((l) => l.text).join(" ")).toContain("마이크로 USB"); expect(JSON.stringify(stages[flash.id].labels)).not.toMatch(/USB-C|C타입/);
  });
  it("설계 글의 잘못 쓴 낱말을 보여 줄 때와 저장할 때 고친다", () => {
    expect(fixTypos("납딘 없이 드라이버에 꼽아요")).toBe("납땜 없이 드라이버에 꽂아요");
    expect(fixTyposDeep({ a: ["납딘"], url: "https://x.y/납딘", n: 1 })).toEqual({ a: ["납땜"], url: "https://x.y/납딘", n: 1 });
    const p = desk(); p.buildPlan!.summary = "납딘 없이 꼽아요"; expect(JSON.stringify(designDoc({ ...p, messages: [] } as LocalProject))).not.toMatch(/납딘|꼽/);
  });
});

describe("출력 시간", () => {
  it("준비하기·상상하기의 출력 정보와 비교표가 하우징 계획의 시간을 말한다", async () => {
    const p = desk(), hours = plannedPrintHours(p.housing)!;
    expect(hours).toBe(24);
    const t = (await projectShape(p)).totals!;
    expect(t.minutes.low).toBeCloseTo(hours * 60, 0); expect(t.minutes.high).toBeCloseTo(hours * 60, 0);
    expect(optionTimeText(p, { path: "print_cast", timeHours: 72 })).toBe("출력 24시간");
    expect(optionTimeText(p, { path: "hand_made", timeHours: 8 })).toBe("기다림 포함 8시간");
  });
});
