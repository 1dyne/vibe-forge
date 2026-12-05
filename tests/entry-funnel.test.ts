import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { entryFunnelFrom } from "../apps/web/lib/find/entry-funnel";
import { inAppBrowserName, openOutsideUrl } from "../apps/web/lib/in-app-browser";
import { resetRateLimits } from "../apps/web/lib/find/rate-limit";
import { entryFunnel, eventCounts } from "../apps/web/lib/find/store";
import { POST as eventsRoute } from "../apps/web/app/api/find/events/route";

describe("두 입구 비교 (설명 먼저 / 온보딩 먼저)", () => {
  it("단계마다 입구별로 세션을 한 번씩만 센다", () => {
    const e = (name: string, session: string, props: Record<string, unknown> = {}) => ({ name, session, props });
    const f = entryFunnelFrom([
      e("entry_view", "a", { entry: "main" }), e("entry_view", "a", { entry: "main" }), e("entry_view", "b", { entry: "main" }),
      e("entry_view", "c", { entry: "find" }),
      e("onboard_done", "a", { entry: "main" }), e("onboard_done", "c", { entry: "find" }),
      e("join_view", "x", { entry: "find" }),
      e("signup_done", "y", { entry: "find" }), e("first_project", "y", { entry: "find" }),
      e("join_inapp", "k1", { entry: "find", app: "카카오톡" }), e("join_inapp", "k2", { entry: "main", app: "카카오톡" }), e("join_inapp_google", "k1", { entry: "find", app: "카카오톡" }),
      e("entry_view", "z"), // 입구를 모르는 것
      e("chip_pick", "a", { entry: "main" }) // 흐름 밖의 이벤트는 세지 않는다
    ]);
    const step = (name: string) => f.steps.find((s) => s.name === name)!.byEntry;
    expect(step("entry_view")).toEqual({ main: 2, find: 1, unknown: 1 });
    expect(step("onboard_done")).toEqual({ main: 1, find: 1, unknown: 0 });
    expect(step("join_view").find).toBe(1);
    expect(step("signup_done").find).toBe(1);
    expect(step("first_project").find).toBe(1);
    expect(f.inApp.find((s) => s.name === "join_inapp")!.byEntry).toEqual({ main: 1, find: 1, unknown: 0 });
    expect(f.inApp.find((s) => s.name === "join_inapp_google")!.byEntry.find).toBe(1);
    expect(f.inAppApps).toEqual([{ app: "카카오톡", sessions: 2 }]);
  });

  it("앱 속 브라우저를 알아보고, 다른 브라우저로 여는 주소를 만든다", () => {
    expect(inAppBrowserName("Mozilla/5.0 (iPhone) KAKAOTALK 10.4.5")).toBe("카카오톡");
    expect(inAppBrowserName("Mozilla/5.0 (Macintosh) Chrome/120")).toBeNull();
    expect(openOutsideUrl("카카오톡", "iPhone", "https://dalgrak.app/join?seed=a.b")).toBe("kakaotalk://web/openExternal?url=https%3A%2F%2Fdalgrak.app%2Fjoin%3Fseed%3Da.b");
    expect(openOutsideUrl("인스타그램", "Linux; Android 14", "https://dalgrak.app/join?x=1")).toBe("intent://dalgrak.app/join?x=1#Intent;scheme=https;package=com.android.chrome;end");
    expect(openOutsideUrl("인스타그램", "iPhone", "https://dalgrak.app/join")).toBeNull();
  });
});

describe("이벤트 받기", () => {
  let dir = "";
  beforeEach(async () => {
    resetRateLimits();
    dir = await mkdtemp(path.join(os.tmpdir(), "entry-"));
    vi.stubEnv("DATABASE_URL", ""); vi.stubEnv("DATABASE_URL_WEB", "");
    vi.stubEnv("FIND_TEST_DATA_FILE", path.join(dir, "find.json"));
  });
  afterEach(async () => { vi.unstubAllEnvs(); await rm(dir, { recursive: true, force: true }); });

  it("모르는 이름이 섞여도 같은 묶음의 아는 이벤트는 남기고, 입구별 흐름에 잡힌다", async () => {
    const body = { session: "sess123abc", events: [{ name: "not_a_real_event" }, { name: "entry_view", props: { entry: "find" } }, { name: "onboard_done", props: { entry: "find", matches: 3 } }] };
    const response = await eventsRoute(new NextRequest("http://localhost:3000/api/find/events", { method: "POST", headers: { origin: "http://localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) }));
    expect(response.status).toBe(204);
    const counts = await eventCounts();
    expect(counts.not_a_real_event).toBeUndefined();
    expect(counts.entry_view).toBe(1);
    const funnel = await entryFunnel();
    expect(funnel.steps.find((s) => s.name === "onboard_done")!.byEntry.find).toBe(1);
  });
});
