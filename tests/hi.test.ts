import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { listBeta, removeBeta } from "../apps/web/lib/find/hi-store";
import { resetRateLimits } from "../apps/web/lib/find/rate-limit";
import { POST as betaRoute } from "../apps/web/app/api/hi/beta/route";
import { GET as pokeRead, POST as pokeRoute } from "../apps/web/app/api/hi/poke/route";
import { proxy } from "../apps/web/proxy";

const origin = "https://web.example.app";
const post = (url: string, body: unknown, from = origin) => new NextRequest(`${origin}${url}`, { method: "POST", headers: { origin: from, "content-type": "application/json" }, body: JSON.stringify(body) });

describe("현장 소개 화면(/hi)", () => {
  let dir = "";
  beforeEach(async () => {
    resetRateLimits();
    dir = await mkdtemp(path.join(os.tmpdir(), "hi-"));
    vi.stubEnv("FIND_TEST_DATA_FILE", path.join(dir, "find.json"));
    vi.stubEnv("DATABASE_URL", ""); vi.stubEnv("DATABASE_URL_WEB", "");
    vi.stubEnv("APP_PASSWORD", "test-password"); vi.stubEnv("SESSION_SECRET", "test-secret-used-only-for-tests");
  });
  afterEach(async () => { vi.unstubAllEnvs(); await rm(dir, { recursive: true, force: true }); });

  it("로그인 없이 열린다", async () => {
    for (const p of ["/hi", "/hi/contact", "/hi/dain.jpg", "/api/hi/poke", "/api/hi/beta"]) {
      const res = await proxy(new NextRequest(`${origin}${p}`));
      expect([res.status, res.headers.get("location")], p).toEqual([200, null]);
    }
    expect((await proxy(new NextRequest(`${origin}/api/admin/find/beta`))).status).toBe(401);
  });

  it("베타 신청: 동의와 메일을 확인하고, 같은 메일은 한 줄로 둔다", async () => {
    const join = (email: string, idea = "", more = {}) => betaRoute(post("/api/hi/beta", { email, idea, privacyConsent: true, ...more }));
    expect((await join("a@example.com", "", { privacyConsent: false })).status).toBe(400);
    expect((await join("메일아님")).status).toBe(400);
    expect((await join("bot@example.com", "", { website: "x" })).status).toBe(400);
    expect((await betaRoute(post("/api/hi/beta", { email: "a@example.com", idea: "", privacyConsent: true }, "https://evil.example"))).status).toBe(403);
    const first = await join("A@example.com", "고양이 급식기"), again = await join("a@example.com");
    expect(await again.json()).toEqual(await first.json());
    await join("b@example.com");
    const list = await listBeta();
    expect(list.map((b) => [b.email, b.idea])).toEqual([["b@example.com", null], ["a@example.com", "고양이 급식기"]]);
    expect(await removeBeta(list[0].id)).toBe(true);
    expect(await removeBeta(list[0].id)).toBe(false);
    expect(await listBeta()).toHaveLength(1);
  });

  it("콕 찌르기: 한꺼번에 눌러도 빠짐없이 센다", async () => {
    expect(await (await pokeRead()).json()).toEqual({ count: 0 });
    await Promise.all(Array.from({ length: 10 }, () => pokeRoute(post("/api/hi/poke", { n: 3 }))));
    expect(await (await pokeRead()).json()).toEqual({ count: 30 });
    for (const n of [0, -1, 21, 1.5]) expect((await pokeRoute(post("/api/hi/poke", { n }))).status).toBe(400);
  });
});
