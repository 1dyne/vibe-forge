// 스케치 단계의 큰 자리는 완성품의 전체 모습이 맨 앞이다: 나중에 온 기본 도형·연결도가 밀어내지 않고, 모습이 없으면 도구가 대장에게 알린다.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ConceptInput, MAX_CONCEPTS, buildConcept, conceptTag, wholeLook, withConcept, type ConceptSketch } from "../apps/web/lib/concept";
import { liveHtmlProblems } from "../apps/web/lib/live-concept";
import { ANALYSIS_FIRST_NOTE, INSTRUCTION_NOTE, rulesText } from "../apps/web/lib/web-ai/prompt";
import { GUIDE_SECTION } from "../apps/web/lib/tools/concept-tools";

const make = (title: string, extra: object) => buildConcept(ConceptInput.parse({ title, ...extra }), "chief", title, "2027-01-02T00:00:00.000Z").concept!;
const box = { name: "몸통", primitive: "box", size: [10, 10, 10], position: [0, 0, 0] };
const svg = "<svg viewBox='0 0 1 1'></svg>", html = "<p>모습</p>";

describe("완성품의 전체 모습", () => {
  it("작동 목업과, 모습이라고 적은 그림만 모습으로 센다", () => {
    expect(wholeLook([make("도형", { parts: [box], shows: "product" }), make("연결도", { svg })])).toBeNull();
    expect(wholeLook([make("모습", { html })])?.title).toBe("모습");
    expect(wholeLook([make("그림", { svg, shows: "product" })])?.title).toBe("그림");
    expect(wholeLook([make("원리", { html, shows: "diagram" })])).toBeNull();
  });
  it("나중에 온 도형과 연결도가 모습을 밀어내지 않고, 새 모습은 예전 모습을 바꾼다", () => {
    const list = [make("모습", { html }), make("도형", { parts: [box] }), make("연결도", { svg, shows: "diagram" })];
    expect(wholeLook(list)?.title).toBe("모습");
    expect(wholeLook([...list, make("새 모습", { html })])?.title).toBe("새 모습");
  });
  it("스케치가 넘쳐도 지금의 모습은 지우지 않는다", () => {
    let list: ConceptSketch[] = [make("모습", { html })];
    for (let i = 0; i < 9; i++) list = withConcept(list, make(`도형 ${i}`, { parts: [box] }));
    expect(list).toHaveLength(MAX_CONCEPTS);
    expect(list.map((c) => c.title)).toEqual(["모습", "도형 4", "도형 5", "도형 6", "도형 7", "도형 8"]);
    expect(withConcept(list, make("도형 8", { svg }))).toHaveLength(MAX_CONCEPTS);
  });
  it("화면의 이름표가 모습과 설명 그림을 가른다", () => {
    expect([conceptTag(make("a", { html })), conceptTag(make("b", { svg, shows: "diagram" })), conceptTag(make("c", { parts: [box] }))]).toEqual(["완성 모습", "설명 그림", "스케치 · 어림 그림"]);
  });
  it("설계 받기와 분석 턴, 늘 읽는 규칙이 모두 모습을 먼저 띄우게 한다", () => {
    for (const text of [INSTRUCTION_NOTE, ANALYSIS_FIRST_NOTE, rulesText(), GUIDE_SECTION]) expect(text).toMatch(/전체 모습과 디자인/);
    expect(GUIDE_SECTION).not.toContain("기본 도형 몇 개로 충분하다");
  });
  it("예시 모습은 안내한 길이 안이고 그대로 받아진다", () => {
    const sample = readFileSync(new URL("./fixtures/pedal-look.html", import.meta.url), "utf8");
    expect(sample.length).toBeLessThan(15_000);
    expect(liveHtmlProblems(sample)).toEqual([]);
  });
});
