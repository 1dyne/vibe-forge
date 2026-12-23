import { describe, expect, it } from "vitest";
import { ACTS, SENSES, quickDesign, readIdea, type ActId, type SenseId } from "../apps/web/lib/find/quick-design";
import { evaluateRules } from "../apps/web/lib/parts/rules";

const all = (Object.keys(SENSES) as SenseId[]).flatMap((s) => (Object.keys(ACTS) as ActId[]).map((a) => [s, a] as const));

describe("첫 설계도", () => {
  it.each(all)("%s → %s: 회로 검사에 막히지 않고, 모든 선이 있는 핀에 닿는다", (sense, act) => {
    const d = quickDesign(sense, act);
    expect(evaluateRules(d.blueprint.components, d.blueprint.nets, 5).filter((f) => f.severity === "blocked")).toEqual([]);
    const pins = new Set(d.kit.parts.flatMap((p) => (p.spec?.pinXY ?? []).map((x) => `${p.ref}.${x.name}`)));
    const ends = d.kit.steps.flatMap((s) => s.ops).flatMap((o) => (o.op === "jumper" ? [o.from, o.to] : []));
    expect(ends.length).toBeGreaterThan(3);
    expect(ends.filter((e) => !pins.has(e))).toEqual([]);
    // 회로의 선은 3D 조립에도 있다(모터용 전원은 3D에 그리지 않고 글로 알린다)
    const drawn = new Set(ends);
    expect(d.blueprint.nets.filter((n) => n.name !== "모터 5V").flatMap((n) => n.members).filter((m) => !m.startsWith("PS1.") && !drawn.has(m))).toEqual([]);
    // 부품이 서로 겹치거나 책상 밖으로 나가지 않는다
    const parts = d.guide.parts;
    for (const p of parts) { expect(p.x + p.width).toBeLessThanOrEqual(165); expect(p.y + p.height).toBeLessThanOrEqual(55); }
    for (const [i, p] of parts.entries()) for (const q of parts.slice(i + 1)) expect(p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height, `${p.ref}·${q.ref}`).toBe(false);
  });

  it("한 줄에서 알아챌 것과 할 일을 고르고, 모르면 묻는다", () => {
    expect(readIdea("화분에 물 주는 걸 자꾸 까먹어")).toMatchObject({ kind: "design", sense: "soil", act: "light" });
    expect(readIdea("나한테 인사하는 로봇")).toMatchObject({ kind: "design", sense: "near", act: "motion" });
    expect(readIdea("냉장고 문 열어두면 혼내줘")).toMatchObject({ kind: "design", sense: "door" });
    expect(readIdea("휴지가 얼마나 남았는지 보고 싶어")).toMatchObject({ kind: "design", sense: "weight", act: "screen" });
    expect(readIdea("드론")).toMatchObject({ kind: "ask", beyond: "날거나 굴러가기" });
    expect(readIdea("주문 받는 웹사이트")).toEqual({ kind: "software" });
    expect(readIdea("총을 만들고 싶어")).toEqual({ kind: "unsafe" });
  });
});
