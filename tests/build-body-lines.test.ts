import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bodyLayout } from "../apps/web/lib/build-guide/body-layout";
import { bodyOrderProblems } from "../apps/web/lib/build-guide/body-order";
import { deriveBuildGuide, ensureBuildGuide, viewBuildGuide } from "../apps/web/lib/build-guide/guide";
import { buildScene } from "../apps/web/lib/build-guide/scene";
import { troubleLine, tryLine, whenIt } from "../apps/web/lib/build-guide/say";
import { usbWithAdapter } from "../apps/web/lib/build-guide/steps";
import type { GuideStep } from "../apps/web/lib/build-guide/types";
import type { LocalProject } from "../apps/web/lib/project-types";

// 처음 하는 사람이 부품을 손에 들고 그대로 따라 할 수 있는가: 몸체 조립의 차례·방향·그림, 재는 단계, 선 단계의 이름.
const load = (): LocalProject => { const raw = JSON.parse(readFileSync(new URL("./desk-robot.fixture.json", import.meta.url), "utf8")); return raw.project ?? raw; };
const project = load(), steps = deriveBuildGuide(project).steps, scene = buildScene(project, steps);
const at = (id: string) => steps.findIndex((s) => s.id === id), get = (id: string) => steps[at(id)];
const stage = (id: string, line = 0) => { const s = scene.steps[id].stage!; return s.lines?.[line] ?? s; };
const body = steps.filter((s) => s.phase === "body" && s.views);

describe("몸체 조립의 차례", () => {
  it("고정 → 선 다시 꽂기 → 닫기 → 부위 잇기", () => {
    const last = Math.max(...steps.map((s, i) => (s.views?.some((v) => v.do === "mount") ? i : -1)));
    const again = steps.findIndex((s) => s.move === "in"), close = steps.findIndex((s) => s.views?.some((v) => v.do === "close")), join = steps.findIndex((s) => s.views?.some((v) => v.do === "join"));
    expect(last).toBeGreaterThan(0); expect(again).toBeGreaterThan(last); expect(close).toBeGreaterThan(again); expect(join).toBeGreaterThan(close);
    expect(bodyOrderProblems(project, steps)).toEqual([]);
  });
  it("차례가 뒤집히면 검사가 잡는다", () => {
    const swap = (a: number, b: number) => { const out = [...steps]; const [x] = out.splice(a, 1); out.splice(b, 0, x); return bodyOrderProblems(project, out).map((p) => p.code); };
    const again = steps.findIndex((s) => s.move === "in"), join = steps.findIndex((s) => s.views?.some((v) => v.do === "join")), close = steps.findIndex((s) => s.views?.some((v) => v.do === "close"));
    expect(swap(again, at("move:out") + 1)).toContain("wire_before_mount");
    expect(swap(join, close)).toContain("join_before_close");
    expect(swap(close, again)).toContain("close_before_wire");
    expect(swap(at("housing:body:mount:part"), close)).toContain("mount_after_close");
    expect(swap(at("housing:arm:joint:7"), at("move:out") + 1)).toContain("attach_before_mount");
    expect(swap(at("check:adapter"), at("plug:dc"))).toContain("adapter_after_wire");
  });
  it("다시 꽂는 줄은 지나갈 구멍과 꽂을 자리·핀을 말한다", () => {
    const lines = get("move:in").lines!;
    const about = (name: string) => lines.filter((l) => l.startsWith(name)).join(" ");
    expect(about("오른 팔꿈치 서보")).toMatch(/몸통 옆 구멍과 몸통 바닥 구멍으로 빼요.*서보 드라이버 3번 자리/);
    expect(about("얼굴 화면")).toMatch(/몸통 바닥 구멍, 몸통 위 구멍, 머리 바닥 구멍 차례로.*빨간 선은 'VCC'.*초록 선은 'SCL'/);
    expect(lines).toHaveLength(get("move:in").views!.length);
  });
});

describe("몸체 조립의 글과 그림", () => {
  it("앞이 -y인 다른 로봇도 같은 규칙으로 차례가 맞는다", () => {
    const raw = JSON.parse(readFileSync(new URL("./robot-breadboard.fixture.json", import.meta.url), "utf8")), p: LocalProject = raw.project ?? raw;
    expect(bodyOrderProblems(p, deriveBuildGuide(p).steps)).toEqual([]);
  });
  it("서보를 넣는 줄은 흰 날개와 선의 쪽을 말하고, 그림의 이름표도 같은 말을 한다", () => {
    const s = get("housing:body:join:1");
    expect(s.lines![1]).toMatch(/흰 날개는 왼팔 쪽, 선이 나오는 쪽은 아래로/);
    expect(s.lines![2]).toMatch(/흰 날개는 오른팔 쪽/);
    expect(stage(s.id, 1).labels.map((l) => l.text).join(" ")).toMatch(/흰 날개: 왼팔 쪽.*선: 아래/);
  });
  it("줄마다 그림이 하나씩 있고, 받는 출력물은 비치지 않는다", () => {
    expect(body.length).toBeGreaterThan(12);
    for (const s of body) {
      if (s.lines) expect(scene.steps[s.id].stage?.lines, s.id).toHaveLength(s.lines.length);
      for (const st of (scene.steps[s.id].stage!.lines ?? [scene.steps[s.id].stage]).map((x) => x!)) { expect(st.items.flatMap((i) => i.prims).every((p) => (p.opacity ?? 1) === 1), s.id).toBe(true); expect(st.near!.every((p) => p.every(Number.isFinite)), s.id).toBe(true); }
    }
  });
  it("같은 단계의 줄끼리 같은 그림이 아니다", () => {
    for (const s of body) { const list = (scene.steps[s.id].stage!.lines ?? []).map((x) => JSON.stringify([x!.items, x!.labels])); expect(new Set(list).size, s.id).toBe(list.length); }
  });
  it("넣는 화살표는 넣는 방향을 따라 부품을 향한다", () => {
    for (const s of body) s.views!.forEach((v, i) => { if (v.do !== "mount" || v.weight) return; const st = stage(s.id, i), item = st.items.find((x) => x.id === `part:${v.refs![0]}`)!, a = st.arrows[0]; const way = [0, 1, 2].map((k) => a.to[k] - a.from[k]), from = [0, 1, 2].map((k) => item.at[k] - item.from![k]); expect(way.reduce((n, x, k) => n + x * from[k], 0) / Math.hypot(...way) / Math.hypot(...from), s.id).toBeGreaterThan(0.99); });
  });
  it("서보의 나사는 귀마다 하나, 부위를 잇는 나사는 파일의 구멍마다 하나", () => {
    expect(stage("housing:body:join:1", 3).items.filter((i) => i.id.startsWith("screw-"))).toHaveLength(4);
    expect(stage("housing:body:join:2", 1).items.filter((i) => i.id.startsWith("bolt-"))).toHaveLength(4);
    expect(get("housing:body:join:2").mistake).not.toContain("막혔어요");
  });
  it("그린 부품은 제 조각의 벽 안에 있다 (서보의 축만 5mm 나온다)", () => {
    const l = bodyLayout(project)!;
    for (const p of l.parts.values()) { const s = project.productForm!.shape[p.shape]; for (const k of [0, 1, 2]) { const out = Math.max(s.position[k] - (k < 2 ? s.size[k] / 2 : 0) - p.box.min[k], p.box.max[k] - s.position[k] - (k < 2 ? s.size[k] / 2 : s.size[k])); expect(out, `${p.ref} ${k}`).toBeLessThanOrEqual(p.shaft?.axis === k ? 5.01 : 0); } }
  });
  it("앞뒤가 없는 말을 쓰지 않는다: '제자리'가 없다", () => { for (const s of body) expect([s.action, ...(s.lines ?? [])].join(" "), s.id).not.toMatch(/제자리/); });
});

describe("재는 단계", () => {
  it("합선 확인: 한 줄에 한 쌍, 그림은 글과 같은 줄만 짚고, 5V와 3.3V도 견준다", () => {
    const s = get("check:short"), lines = s.lines!;
    expect(lines[0]).toMatch(/삐 소리 모드.*소리가 나는 모드/); expect(lines.at(-1)).toMatch(/멀티미터가 없으면/);
    expect(lines.some((l) => l.includes("3.3V 줄") && l.includes("5V 줄"))).toBe(true);
    lines.slice(1, -1).forEach((l, i) => { const rows = [...l.matchAll(/왼쪽 (\d+)번 줄/g)].map((m) => m[1]); expect(rows).toHaveLength(2); const labels = stage(s.id, i + 1).labels.map((x) => x.text); expect(labels).toEqual(expect.arrayContaining([`빨강: 왼쪽 ${rows[0]}번 줄`, `검정: 왼쪽 ${rows[1]}번 줄`, "삐 소리 모드"])); });
  });
  it("어댑터 전압은 회로에 잇기 전에 잰다", () => {
    const wired = steps.findIndex((s) => s.connections.some((c) => [c.from.ref, c.to.ref].includes("J1")));
    expect(at("check:adapter")).toBeGreaterThan(0); expect(at("check:adapter")).toBeLessThan(wired); expect(get("check:adapter").lines!.join(" ")).toMatch(/멀티미터가 없으면/);
    expect(get("plug:dc").tools).not.toContain("멀티미터");
  });
  it("멀티미터는 있으면 좋은 도구라 '없는 도구'로 막지 않는다", () => {
    const p = { ...project, workflow: { ...project.workflow, profile: { ...project.workflow?.profile, tools: [], toolsConfirmed: true } } } as unknown as LocalProject; ensureBuildGuide(p);
    expect(steps[0].optionalTools).toContain("멀티미터"); const view = viewBuildGuide(p); if (view.state !== "ready") throw new Error(view.code); const missing = view.today!.missingTools; expect(missing).not.toContain("멀티미터");
  });
});

describe("선 단계", () => {
  it("판 놓기는 줄마다 말하는 곳만 짚고, 사진 찍는 줄에는 '빼기'가 없다", () => {
    const s = steps.find((x) => x.bread?.beside)!, said = s.lines!.map((_, i) => stage(s.id, i).labels.filter((l) => l.tone === "do").map((l) => l.text).join());
    expect(said).toEqual(["'1' 적기 · 1번 줄", "USB 단자가 위", "다섯 구멍이 한 줄,오른쪽은 다른 줄"]);
    expect(stage("move:out", 0).labels.map((l) => l.text).join()).not.toContain("빼기");
  });
  const wires = steps.filter((s) => s.kind === "wire");
  it("제목이 겹치지 않고 어디로 가는지 말한다", () => { const t = wires.map((s) => s.title); expect(new Set(t).size).toBe(t.length); expect(t.every((x) => x.includes("→"))).toBe(true); });
  it("수-암 점퍼선의 두 끝은 한 번만 말한다", () => expect(steps.filter((s) => (s.lines ?? []).some((l) => l.includes("수-암 점퍼선"))).length).toBe(1));
  it("한 나사에 두 가닥이 들어가면 그렇게 말한다", () => expect(wires.find((s) => s.title === "전원 잭 빨간선 → 5V 줄")!.lines!.join(" ")).toMatch(/두 가닥이 함께/));
  it("옆 핀 이름은 하나 건너까지만", () => { for (const s of wires) expect(scene.steps[s.id].stage!.labels.filter((l) => l.tone === "tick" && !/^\d+$/.test(l.text)).length, s.title).toBeLessThanOrEqual(2); });
  it("전원이 없을 때 볼 수 없는 증상은 선 단계에서 말하지 않는다", () => { for (const s of wires) expect(s.mistake).not.toMatch(/깜깜|숫자가/); });
  it("다이오드 없이 VIN에 닿으면 USB와 어댑터를 함께 꽂지 않는다", () => {
    expect(usbWithAdapter(project)).toBe("unplug"); expect(get("flash").lines![0]).toMatch(/함께 꽂지 않아요/);
    const p = structuredClone(project), bp = p.build!.blueprint, v5 = bp.nets.find((n) => n.members.includes("U1.VIN"))!;
    v5.members = v5.members.filter((m) => m !== "U1.VIN").concat("D1.A"); bp.components.push({ ref: "D1", type: "passive", valueOrModel: "1N5819 쇼트키 다이오드", reason: "" } as never); bp.nets.push({ ...v5, name: "VIN", members: ["D1.K", "U1.VIN"] });
    expect(usbWithAdapter(p)).toBe("ok");
  });
});

describe("말", () => {
  it("증상과 확인을 한 문장으로 잇는다", () => {
    expect(troubleLine("어느 줄인지 헷갈려요", "줄마다 이름표를 붙여요")).toBe("어느 줄인지 헷갈리면 줄마다 이름표를 붙여요.");
    expect(troubleLine("이상한 모습", "선을 봐요")).toBe("이상한 모습. 선을 봐요.");
    for (const [a, b] of [["화면이 깜깜해요", "화면이 깜깜하면"], ["불이 안 켜져요", "불이 안 켜지면"], ["소리가 작아요", "소리가 작으면"], ["손을 흔들어요", "손을 흔들면"], ["선이 짧아요", "선이 짧으면"], ["너무 커요", "너무 크면"], ["값이 0이에요", "값이 0이면"]]) expect(whenIt(a)).toBe(b);
    for (const s of steps) expect(s.mistake, s.id).not.toMatch(/요: /);
  });
  it("동작 확인은 해 볼 일과 나와야 할 반응이다", () => {
    expect(tryLine("40cm 안으로 다가오면 눈을 크게 뜨고 오른손을 흔들어요.")).toBe("40cm 안으로 다가가 봐요. 눈을 크게 뜨고 오른손을 흔들면 잘된 거예요.");
    expect(get("check:together").lines!.length).toBe(3); expect(get("check:together").action).not.toMatch(/하기로 한 일/);
  });
});
