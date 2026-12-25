import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import "../apps/web/lib/mcp-tools";
import { createUser } from "../apps/web/lib/users";
import { balanceOf } from "../apps/web/lib/web-ai/credit";
import { IMAGE_MAX_TOKENS, PDF_TOKENS_PER_PAGE, approxTokens, imageSize, imageTokens, pdfPages } from "../apps/web/lib/web-ai/estimate";
import { runToolLoop } from "../apps/web/lib/web-ai/loop";
import { scriptedModel } from "../apps/web/lib/web-ai/model";
import { turnBudget } from "../apps/web/lib/web-ai/plan";
import { settleOrphans } from "../apps/web/lib/web-ai/recover";
import { noteSpent, recordShared, reserve, resetSpendMemory, settle, spendSummary, takeOrphans } from "../apps/web/lib/web-ai/spend-guard";

let folder = "";
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-hold-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("FORGE_TEST_SPEND_FILE", path.join(folder, "spend.json"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-spend-hold-0123456789abcdef");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => resetSpendMemory());

const ledger = async () => JSON.parse(await readFile(path.join(folder, "spend.json"), "utf8")) as { holds?: Record<string, { usd: number; spentUsd: number }>; days: Record<string, number> };

describe("공용 캐시 쓰기는 운영자 장부에만 적힌다", () => {
  it("끝난 턴: 하루·한 달 지출에는 사용자 몫 + 운영자 몫이, 공용 캐시 쓰기에는 운영자 몫만 들어간다", async () => {
    const at = new Date("2026-11-03T03:00:00Z");
    const before = await spendSummary(at);
    const ticket = await reserve("u-shared", 2.5, at, { sharedMaxUsd: 1.5 });
    expect(await spendSummary(at)).toMatchObject({ reserved: before.reserved + 2.5, reservedShared: 1.5 });
    await settle(ticket, 0.097, at, 1.404);
    const after = await spendSummary(at);
    expect(after.today).toBeCloseTo(before.today + 1.501, 6);
    expect(after.month).toBeCloseTo(before.month + 1.501, 6);
    expect(after.sharedToday).toBeCloseTo(before.sharedToday + 1.404, 6);
    expect(after.sharedMonth).toBeCloseTo(before.sharedMonth + 1.404, 6);
    expect(after.turnsToday).toBe(before.turnsToday + 1);
    expect(after).toMatchObject({ reserved: before.reserved, reservedShared: 0 });
    expect(after.days.find((d) => d.day === "2026-11-03")).toMatchObject({ sharedUsd: after.sharedToday });
  });

  it("끊긴 턴: 사용자의 잔액에서는 사용자 몫만 빼고, 운영자 몫은 장부에만 더한다", async () => {
    const { user } = await createUser("끊긴 공용", true);
    await turnBudget(user.id, null);
    const at = new Date("2026-11-04T03:00:00Z");
    const ticket = await reserve(user.id, 2.5, at, { maxMs: 60_000 });
    await noteSpent(ticket, 0.1, 1.4);
    resetSpendMemory();
    const later = new Date(at.getTime() + 60_000 * 1.5 + 61_000);
    expect(await settleOrphans(later)).toBe(1);
    expect((await balanceOf(user.id)).balanceUsd).toBe(0.9);
    expect(await spendSummary(later)).toMatchObject({ today: 1.5, sharedToday: 1.4 });
  });

  it("턴 없이 든 운영자 비용(캐시 데워 두기)은 턴 수를 올리지 않고, 상한에 닿아 있으면 적지 않는다", async () => {
    const at = new Date("2026-11-05T03:00:00Z");
    expect(await recordShared(0.009, at)).toBe(true);
    expect(await spendSummary(at)).toMatchObject({ today: 0.009, sharedToday: 0.009, turnsToday: 0 });
    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", "0.01");
    expect(await recordShared(0.009, at, true)).toBe(false);
    expect(await recordShared(0.009, at)).toBe(false);
    expect((await spendSummary(at)).today).toBe(0.009);
    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", "");
  });
});

describe("예약은 서버가 다시 켜져도 남는다", () => {
  it("턴이 도는 중에 서버가 다시 켜지면, 그때까지 쓴 금액을 장부와 그 사람의 잔액에서 뺀다", async () => {
    const { user } = await createUser("끊긴 턴", true);
    await turnBudget(user.id, null);
    expect((await balanceOf(user.id)).balanceUsd).toBe(1);
    const at = new Date("2026-12-25T03:00:00Z");
    const ticket = await reserve(user.id, 0.5, at, { maxMs: 180_000, what: "웹 안의 AI · 대화" });
    await noteSpent(ticket, 0.12);
    await noteSpent(ticket, 0.31);
    expect((await ledger()).holds![ticket]).toMatchObject({ usd: 0.5, spentUsd: 0.31 });
    const before = (await spendSummary(at)).today;

    // 서버가 다시 켜졌다: 메모리의 예약은 사라지고 장부의 것은 남는다
    resetSpendMemory();
    expect((await spendSummary(at)).reserved).toBe(0.5);
    // 아직 그 턴의 시간이 지나지 않았으면 건드리지 않는다(다른 서버가 돌리는 턴일 수 있다). 그동안 전체 상한에는 계속 잡혀 있다
    expect(await settleOrphans(new Date(at.getTime() + 60_000))).toBe(0);
    expect((await balanceOf(user.id)).balanceUsd).toBe(1);
    // 시간 상한의 1.5배 + 1분이 지나면 끊긴 턴으로 보고 정산한다
    const later = new Date(at.getTime() + 180_000 * 1.5 + 61_000);
    expect(await settleOrphans(later)).toBe(1);
    const credit = await balanceOf(user.id);
    expect(credit.balanceUsd).toBe(0.69);
    expect(credit.lines.at(-1)).toMatchObject({ kind: "turn" });
    expect(credit.lines.at(-1)!.what).toContain("서버가 다시 켜져 끊김");
    expect((await spendSummary(later)).today).toBeCloseTo(before + 0.31, 6);
    expect((await spendSummary(later)).reserved).toBe(0);
    expect((await ledger()).holds).toEqual({});
    // 두 번 빼지 않는다
    expect(await settleOrphans(new Date(later.getTime() + 3_600_000))).toBe(0);
    expect((await balanceOf(user.id)).balanceUsd).toBe(0.69);
  });

  it("끝난 턴의 예약은 지워지고, 돌고 있는 턴은 시간이 지나도 끊긴 것으로 보지 않는다", async () => {
    const at = new Date("2026-12-25T05:00:00Z");
    const ticket = await reserve("u-live", 0.4, at, { maxMs: 60_000 });
    expect(await takeOrphans(new Date(at.getTime() + 3_600_000))).toEqual([]);
    await settle(ticket, 0.2, at);
    expect((await ledger()).holds).toEqual({});
    expect(await takeOrphans(new Date(at.getTime() + 3_600_000))).toEqual([]);
    // 돈이 걸리지 않은 예약(연습 모드)은 장부에 적지 않는다
    const free = await reserve("u-free", 0, at);
    expect(Object.keys((await ledger()).holds ?? {})).toEqual([]);
    await settle(free, 0);
  });
});

// ── 사진·PDF의 토큰 어림 ─────────────────────────────────────────────
function png(width: number, height: number, bytes: number): string {
  const b = Buffer.alloc(bytes, 7);
  b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(13, 8); b.write("IHDR", 12, "latin1"); b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20);
  return b.toString("base64");
}
function jpeg(width: number, height: number, bytes: number): string {
  const exif = Buffer.alloc(4 + 3000, 1); exif[0] = 0xff; exif[1] = 0xe1; exif.writeUInt16BE(3002, 2);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 3]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), exif, sof, Buffer.alloc(bytes, 9)]).toString("base64");
}
const pdf = (pages: number, bytes = 0) => Buffer.from(`%PDF-1.4\n1 0 obj << /Type /Pages /Count ${pages} >> endobj\n${Array.from({ length: pages }, (_, i) => `${i + 2} 0 obj << /Type /Page /Parent 1 0 R >> endobj`).join("\n")}\n${"x".repeat(bytes)}%%EOF`).toString("base64");

describe("사진과 PDF는 글자 수가 아니라 문서의 식으로 어림한다", () => {
  it("사진: ceil(가로/28) × ceil(세로/28), 한 장의 상한을 넘지 않는다", () => {
    expect(imageSize(png(1024, 768, 300_000))).toEqual({ width: 1024, height: 768 });
    expect(imageSize(jpeg(4032, 3024, 300_000))).toEqual({ width: 4032, height: 3024 });
    expect(imageTokens(png(1024, 768, 300_000))).toBe(Math.ceil(1024 / 28) * Math.ceil(768 / 28));
    expect(imageTokens(png(280, 280, 5_000))).toBe(100);
    expect(imageTokens(jpeg(4032, 3024, 1_000_000))).toBeLessThanOrEqual(IMAGE_MAX_TOKENS);
    expect(imageTokens(jpeg(4032, 3024, 1_000_000))).toBeGreaterThan(3000);
    // 크기를 읽지 못하면 상한으로 센다(모자라게 세지 않는다)
    expect(imageTokens(Buffer.alloc(50_000, 3).toString("base64"))).toBe(IMAGE_MAX_TOKENS);
    // 300KB 사진: 글자 수로 세면 20만 토큰이었다
    const block = { type: "image", source: { type: "base64", media_type: "image/png", data: png(1024, 768, 300_000) } };
    expect(JSON.stringify(block).length / 2).toBeGreaterThan(190_000);
    expect(approxTokens([block, { type: "text", text: "이 사진 봐 주세요" }])).toBeLessThan(1100);
  });

  it("PDF: 크기가 작아도 쪽수만큼 센다", () => {
    expect(pdfPages(pdf(40))).toBe(40);
    expect(pdfPages(pdf(700))).toBe(600);
    // 쪽 표시를 읽지 못하면(압축된 구조) 크기로 어림한다
    expect(pdfPages(Buffer.from("%PDF-1.7\n" + "z".repeat(200_000)).toString("base64"))).toBe(11);
    const doc = { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf(40) } };
    expect(JSON.stringify(doc).length / 2).toBeLessThan(2000);   // 글자 수로는 2천 토큰도 안 됐다
    expect(approxTokens([doc])).toBeGreaterThanOrEqual(40 * PDF_TOKENS_PER_PAGE);
  });

  it("300KB 사진과 1MB 사진을 붙여도 호출 전에 비용 상한에 걸리지 않고, 쪽 많은 PDF는 호출 전에 걸린다", async () => {
    const { user } = await createUser("사진 붙이기", true);
    const context = { user, dashboardUrl: "https://forge.example/" };
    // 비싼 값표(입력 100만 토큰에 4달러, 캐시 쓰기 5달러)와 턴 상한 0.5달러
    const price = { input: 4, output: 20, cacheRead: 0.4, cacheWrite: 5, source: "env" as const, webSearchPer1k: 0 };
    const limits = { maxToolCalls: 4, maxUsd: 0.5, maxMs: 60_000, maxTokensPerCall: 4000 };
    const run = (content: unknown[]) => {
      let calls = 0;
      const model = scriptedModel([{ text: "봤어요." }]);
      return runToolLoop({ model: { ...model, call: (...args: Parameters<typeof model.call>) => { calls += 1; return model.call(...args); } }, price, system: [{ type: "text", text: "x" }], tools: [], history: [], user: content as never, context, limits, onDelta: () => {}, onStatus: () => {} }).then((r) => ({ r, calls }));
    };
    for (const bytes of [300_000, 1_000_000]) {
      const { r, calls } = await run([{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg(4032, 3024, bytes) } }, { type: "text", text: "이 사진 봐 주세요" }]);
      expect(calls, `${bytes}`).toBe(1);
      expect(r.stopped).toBeNull();
      expect(r.text).toBe("봤어요.");
    }
    const heavy = await run([{ type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf(300) } }, { type: "text", text: "읽어 주세요" }]);
    expect(heavy.calls).toBe(0);
    expect(heavy.r.stopped).toBe("budget");
  });
});
