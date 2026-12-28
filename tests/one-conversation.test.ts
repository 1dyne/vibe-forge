import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { goTargets, keyboardView, pinnedPrimary } from "../apps/web/lib/narrow";
import { prefixParts } from "../apps/web/lib/web-ai/prefix-budget";
import type { Primary } from "../apps/web/lib/forge-tabs";

// 대화는 하나다: 휴대폰에서 아래에 붙는 것, 답 아래의 단추, 어느 단계의 말이든 받는 AI 지침
beforeAll(() => { const dir = mkdtempSync(path.join(tmpdir(), "forge-one-talk-")); vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(dir, "projects.json")); vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(dir, "users.json")); vi.stubEnv("SESSION_SECRET", "test-secret-for-one-conversation-0123456789"); });
afterAll(() => { vi.unstubAllEnvs(); });

const start = (disabled: boolean): Primary => ({ label: "빌드 시작", act: "start", disabled });

describe("좁은 화면의 아래: 입력창과, 지금 누를 수 있는 단추 하나", () => {
  it("못 누르는 단추는 고정하지 않는다", () => {
    expect(pinnedPrimary(start(true), { chat: false, busy: false, safety: 0 })).toBeNull();
    expect(pinnedPrimary(start(false), { chat: false, busy: true, safety: 0 })).toBeNull();
    expect(pinnedPrimary(null, { chat: false, busy: false, safety: 0 })).toBeNull();
    expect(pinnedPrimary(start(false), { chat: false, busy: false, safety: 0 })).toBe("primary");
  });
  it("안전 확인이 남았으면 빌드 시작 대신 안전 목록을 여는 단추가 선다. 건너뛰는 길은 아니다", () => {
    expect(pinnedPrimary(start(true), { chat: false, busy: false, safety: 2 })).toBe("safety");
    expect(pinnedPrimary({ label: "다 만들었어요", act: "built", disabled: true }, { chat: false, busy: false, safety: 2 })).toBeNull();
  });
  it("대화를 보는 동안에는 대화에서 이어지는 것만 붙는다", () => {
    expect(pinnedPrimary(start(false), { chat: true, busy: false, safety: 0 })).toBeNull();
    expect(pinnedPrimary(start(true), { chat: true, busy: false, safety: 1 })).toBeNull();
    expect(pinnedPrimary({ label: "설계 받기", act: "confirm", disabled: false }, { chat: true, busy: false, safety: 0 })).toBe("primary");
    expect(pinnedPrimary({ label: "이어서 설계", act: "resume", disabled: false }, { chat: true, busy: false, safety: 0 })).toBe("primary");
  });
});

describe("키보드", () => {
  it("글을 쓰는 중에 화면이 크게 줄었을 때만 키보드로 본다", () => {
    expect(keyboardView({ inner: 844, height: 508.4, top: 12.2, scale: 1, typing: true })).toEqual({ height: 508, top: 12 });
    expect(keyboardView({ inner: 844, height: 508, top: 0, scale: 1, typing: false })).toBeNull();
    expect(keyboardView({ inner: 844, height: 760, top: 0, scale: 1, typing: true })).toBeNull();
    expect(keyboardView({ inner: 844, height: 422, top: 0, scale: 2, typing: true })).toBeNull();
  });
});

describe("답 아래의 단추: 바뀐 것을 볼 자리로", () => {
  it("모양은 상상하기, 조립은 만들기로 간다. 나머지 구역은 단추 하나로 모은다", () => {
    expect(goTargets(["what", "analysis", "form", "circuit", "parts", "plan"], { started: true })).toEqual([
      { key: "form", label: "3D 보기", tab: "imagine" }, { key: "circuit", label: "회로 보기" },
      { key: "parts", label: "살 것 보기", tab: "prepare" }, { key: "plan", label: "만들기 보기", tab: "build" },
      { key: "doc", label: "설계 정리", section: "what" }
    ]);
  });
  it("빌드 시작 전에는 아직 비어 있는 탭으로 보내지 않고 설계 정리의 그 구역을 연다", () => {
    expect(goTargets(["parts", "plan"], { started: false })).toEqual([{ key: "parts", label: "살 것 보기", section: "parts" }, { key: "plan", label: "만들기 보기", section: "plan" }]);
    expect(goTargets([], { started: false })).toEqual([]);
  });
});

describe("AI 지침", () => {
  it("어느 단계의 말이든 그 자리에서 받고, 사람만 누르는 단추는 그대로다", async () => {
    const text = (await prefixParts()).map((p) => typeof p.value === "string" ? p.value : JSON.stringify(p.value)).join("\n");
    expect(text).toContain("다른 탭이나 다른 AI 앱으로 보내지 않고 여기서 바로 한다");
    expect(text).toContain("사람만 화면의 버튼으로 한다");
    expect(text).toContain("대화는 어느 탭에서나 하나");
  });
});
