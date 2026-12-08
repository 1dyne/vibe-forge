import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FOLD_NARROW_PX, foldKey, foldOpen, readFold, writeFold } from "../apps/web/lib/fold-card";

// 폰에서 "체크리스트 작성해달라는 팝업이 계속 떠 있어서 대화에 방해 됨" 피드백의 규칙.
describe("안내 카드 접기", () => {
  it("좁은 화면에서 대화가 한 줄이라도 있으면 접어 둔다", () => {
    expect(foldOpen({ choice: null, narrow: true, hasMessages: true })).toBe(false);
  });

  it("좁은 화면이어도 대화가 아직 없으면 펴 둔다", () => {
    expect(foldOpen({ choice: null, narrow: true, hasMessages: false })).toBe(true);
  });

  it("넓은 화면에서는 기본으로 펴 둔다", () => {
    expect(foldOpen({ choice: null, narrow: false, hasMessages: true })).toBe(true);
    expect(foldOpen({ choice: null, narrow: false, hasMessages: false })).toBe(true);
  });

  it("사람이 접거나 편 선택이 화면 폭보다 앞선다", () => {
    expect(foldOpen({ choice: "closed", narrow: false, hasMessages: false })).toBe(false);
    expect(foldOpen({ choice: "open", narrow: true, hasMessages: true })).toBe(true);
  });

  it("선택은 프로젝트와 카드 종류마다 따로 기억한다", () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
    writeFold(foldKey("p1", "checklist"), "closed", store);
    expect(readFold(foldKey("p1", "checklist"), store)).toBe("closed");
    expect(readFold(foldKey("p1", "instruction"), store)).toBeNull();
    expect(readFold(foldKey("p2", "checklist"), store)).toBeNull();
    writeFold(foldKey("p1", "checklist"), "open", store);
    expect(readFold(foldKey("p1", "checklist"), store)).toBe("open");
  });

  it("저장소가 없거나 던져도 깨지지 않고, 모르는 값은 고른 적 없음으로 읽는다", () => {
    const broken = { getItem: () => { throw new Error("막힘"); }, setItem: () => { throw new Error("막힘"); } };
    expect(readFold("k", broken)).toBeNull();
    expect(() => writeFold("k", "closed", broken)).not.toThrow();
    expect(readFold("k", null)).toBeNull();
    expect(() => writeFold("k", "closed", null)).not.toThrow();
    expect(readFold("k", { getItem: () => "1", setItem: () => {} })).toBeNull();
  });

  it("대화 화면의 두 안내 카드가 모두 접는 틀 안에 있고, 접는 버튼과 다시 펴는 줄이 있다", () => {
    const workspace = readFileSync(new URL("../apps/web/app/project-workspace.tsx", import.meta.url), "utf8");
    expect(workspace).toMatch(/<FoldCard projectId=\{project\.id\} kind="checklist"[^<]*<div className="intake-card">/);
    expect(workspace).toMatch(/<FoldCard projectId=\{project\.id\} kind="instruction"[^<]*<InstructionCard/);
    const card = readFileSync(new URL("../apps/web/app/fold-card.tsx", import.meta.url), "utf8");
    expect(card).toContain("fold-close");
    expect(card).toContain("fold-chip");
    expect(card).toContain("펼치기");
    const css = readFileSync(new URL("../apps/web/app/styles.css", import.meta.url), "utf8");
    expect(css).toContain(`@media(max-width:${FOLD_NARROW_PX}px){\n  .composer-area .fold-card .intake-card{max-height:38dvh`);
  });
});
