// 만들기의 도형 장면(빵판·케이블·전원·코드·확인·착용)과 빵판 계획. 바깥 사람이 두 설계를 끝까지 걸어 보고 적은 것에서 나왔다:
// 어디에 꽂는지 없는 판, 케이블 하나를 선 셋으로, 빈 회색 칸, 다 같은 반투명 상자, 설계에 없는 "마이크" 단계.
import { describe, expect, it } from "vitest";
import { breadCapacity, breadPlan } from "../apps/web/lib/build-guide/breadboard";
import { buildScene, pickRenderer } from "../apps/web/lib/build-guide/scene";
import { generateSteps } from "../apps/web/lib/build-guide/steps";
import { layoutItems, wireStages } from "../apps/web/lib/build-guide/wire-stage";
import { starterCodeOnly } from "../apps/web/lib/firmware-shared";
import type { LocalProject } from "../apps/web/lib/project-types";
import band from "./forearm-band.fixture.json";
import robotFixture from "./robot-breadboard.fixture.json";

const robot = () => structuredClone(robotFixture) as unknown as LocalProject;
const wear = () => structuredClone(band) as unknown as LocalProject;
const made = generateSteps(robot(), [], "service").steps, worn = generateSteps(wear(), [], "none").steps;
const env = { webgl: true } as Parameters<typeof pickRenderer>[1];

describe("빵판 계획", () => {
  const plan = breadPlan(robot())!;
  it("보드는 1번 줄부터 홈을 가로지르고, 레일이 없으면 모음 줄을 만든다", () => {
    const seat = plan.seats.find((s) => s.board)!;
    expect(seat.legs.map((l) => l.hole.row)).toEqual(expect.arrayContaining([1, 7]));
    expect(new Set(seat.legs.map((l) => l.hole.side))).toEqual(new Set(["L", "R"]));
    expect(plan.short).toBeUndefined();
    expect(plan.buses.map((b) => b.name)).toEqual(["+ 모음 줄", "− 모음 줄"]);
  });
  it("한 줄에 다섯 구멍을 넘기지 않고, 같은 구멍을 두 번 쓰지 않는다", () => {
    const used = made.flatMap((s) => [...(s.bread?.seats ?? []).flatMap((x) => x.legs.map((l) => l.hole)), ...(s.bread?.wires ?? []).flatMap((w) => [w.from.hole, w.to.hole])]).filter((h) => h && !h.rail).map((h) => `${h!.side}${h!.row}:${h!.col}`);
    expect(used.length).toBeGreaterThan(50);
    expect(new Set(used).size).toBe(used.length);
  });
  it("모든 연결이 실제로 이어진다: 구멍 줄과 선을 따라가면 회로의 갈래와 같다", () => {
    const parent = new Map<string, string>(), find = (x: string): string => { const p = parent.get(x) ?? x; return p === x ? x : find(p); }, join = (a: string, b: string) => parent.set(find(a), find(b));
    const row = (h: { side?: string; row?: number; rail?: string }) => h.rail ?? `${h.side}${h.row}`;
    for (const s of made) {
      for (const x of s.bread?.seats ?? []) for (const l of x.legs) join(`${x.ref}.${l.pin}`, row(l.hole));
      for (const w of s.bread?.wires ?? []) join(w.from.pin ?? row(w.from.hole!), w.to.pin ?? row(w.to.hole!));
    }
    const nets = robot().build!.blueprint.nets;
    for (const n of nets) expect(`${n.name} ${new Set(n.members.map(find)).size}`).toBe(`${n.name} 1`);
    expect(new Set(nets.map((n) => find(n.members[0]))).size).toBe(nets.length);
  });
  it("레일 없는 170구멍 판에 여섯 곳 넘게 모이면 설계 때 말한다. 레일이 있으면 말하지 않는다", () => {
    expect(breadCapacity(robot())?.message).toMatch(/레일/);
    const p = robot(); const swap = (t: string) => t.replace(/미니 브레드보드 170홀|170홀/g, "브레드보드 400구멍");
    p.build!.blueprint.components.forEach((c) => { c.valueOrModel = swap(c.valueOrModel); }); p.buildPlan!.modules!.forEach((m) => { m.part = swap(m.part); });
    expect(breadCapacity(p)).toBeNull();
  });
});

describe("로봇의 단계", () => {
  const titles = made.map((s) => s.title), at = (re: RegExp) => titles.findIndex((t) => re.test(t));
  it("설계에 없는 부품을 부르지 않고, 'DC'·코드 이름(U1)이 보이지 않는다", () => {
    expect(titles.join(" ")).not.toMatch(/마이크|(^| )DC (놓기|빨간|검은)|\b(U|J|D|C|SRV)\d\b/);
    expect(made.map((s) => s.action).join(" ")).not.toMatch(/\b(U1|J1|SRV\d|PSU\d)\b/);
  });
  it("보드 → 모음 줄 → 선 → 합선 확인 → 전원 → 코드 한 번 → 몸체 → 써 보기", () => {
    const order = [at(/^XIAO 꽂기/), at(/모음 줄/), at(/화면 빨간선/), at(/합선/), at(/전원 넣기/), at(/코드 올리기/), at(/^받침/), at(/^머리/), at(/써 보기/)];
    expect(order.every((x) => x >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(made.filter((s) => s.kind === "flash")).toHaveLength(1);
  });
  it("극성이 있는 부품은 띠와 줄 번호로 말하고, 같은 서보 넷은 하는 일로 부른다", () => {
    expect(made.find((s) => /콘덴서 꽂기/.test(s.title))!.lines!.join(" ")).toMatch(/띠 쪽.*번 줄/);
    expect(titles.filter((t) => /서보 빨간선/.test(t)).length).toBe(4);
    expect(new Set(titles.filter((t) => /서보 빨간선/.test(t))).size).toBe(4);
  });
});

describe("도형 장면", () => {
  it.each([["로봇", robot, made], ["팔뚝 밴드", wear, worn]] as Array<[string, () => LocalProject, typeof made]>)("%s: 빈 칸으로 남는 단계가 없고 3D 렌더러가 그린다", (_n, project, steps) => {
    const scene = buildScene(project(), steps) as unknown as { steps?: Record<string, never> } & Record<string, never>;
    const of = (id: string) => ((scene as { steps?: Record<string, unknown> }).steps ?? scene)[id] as Parameters<typeof pickRenderer>[0];
    for (const s of steps) { expect(of(s.id), s.title).toBeTruthy(); expect(pickRenderer(of(s.id), env), s.title).toBe("computer"); }
  });
  it("이어지는 두 단계의 그림이 같지 않다", () => {
    for (const [p, steps, wearable] of [[robot(), made, false], [wear(), worn, true]] as const) {
      const s = wireStages(p, steps, { wearable }), shots = steps.map((x) => s[x.id]).filter(Boolean).map((x) => JSON.stringify(x));
      shots.slice(1).forEach((x, i) => expect(x).not.toBe(shots[i]));
    }
  });
  it("꺼내 놓기는 회로에 없는 살 것까지 놓고, 같은 것을 두 번 놓지 않는다", () => {
    const names = layoutItems(robot(), made).map((x) => x.label), w = layoutItems(wear(), worn).map((x) => x.label);
    expect(names).toEqual(expect.arrayContaining(["서보 4개", "브레드보드", "콘덴서", "다이오드", "양면테이프"]));
    expect(new Set(names).size).toBe(names.length);
    expect(w).toEqual(expect.arrayContaining(["벨크로 밴드", "벨크로 패드", "연결 케이블"]));
    expect(w.join(" ")).not.toMatch(/움직임 센서/);
  });
  it("케이블 하나로 잇는 유닛은 양쪽 단자를 이름으로 짚고, 밴드는 팔뚝에 찬 모습으로 보인다", () => {
    const s = wireStages(wear(), worn, { wearable: true }), plug = s[worn.find((x) => /케이블 잇기/.test(x.title))!.id];
    expect(plug.view).toBe("plug");
    expect(plug.labels.filter((l) => /단자/.test(l.text))).toHaveLength(2);
    expect(s[worn.find((x) => /밴드 차고/.test(x.title))!.id].view).toBe("worn");
  });
});

describe("코드 만들기 카드", () => {
  it("서버가 만든 기본 골격뿐이면 코드가 없는 것으로 본다", () => {
    expect(starterCodeOnly(robot())).toBe(true);
    expect(starterCodeOnly({ ...robot(), workspaceFiles: [{ filename: "robot.ino" }] } as never)).toBe(false);
  });
});
