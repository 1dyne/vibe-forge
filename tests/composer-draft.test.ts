import { describe, expect, it } from "vitest";
import { draftKey, readDraft, writeDraft } from "../apps/web/lib/composer-draft";

const memory = () => { const m = new Map<string, string>(); return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }; };

describe("입력 초안", () => {
  it("프로젝트와 대장간마다 따로 둔다", () => {
    const s = memory();
    writeDraft(draftKey("a", "main"), "램프 이야기", s);
    writeDraft(draftKey("b", "main"), "저울 이야기", s);
    expect(readDraft(draftKey("a", "main"), s)).toBe("램프 이야기");
    expect(readDraft(draftKey("b", "main"), s)).toBe("저울 이야기");
    expect(readDraft(draftKey("a", "hw"), s)).toBe("");
    expect(readDraft(draftKey(null, "main"), s)).toBe("");
    expect(draftKey("a", "chief")).toBe(draftKey("a", "main"));
  });
  it("비우면 지우고, 저장소가 막혀 있어도 멈추지 않는다", () => {
    const s = memory();
    writeDraft("k", "글", s); writeDraft("k", "  ", s);
    expect(s.m.size).toBe(0);
    const broken = { getItem: () => { throw new Error(); }, setItem: () => { throw new Error(); }, removeItem: () => { throw new Error(); } };
    expect(() => writeDraft("k", "글", broken)).not.toThrow();
    expect(readDraft("k", broken)).toBe("");
  });
});
