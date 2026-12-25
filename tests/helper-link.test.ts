import { execFileSync } from "node:child_process";
import { mkdtempSync, statSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { GRANT_RECENT_MS, LINK_VIEW, RECONNECT_WINDOW_MS, UPDATING_WINDOW_MS, helperLink, type HelperLink } from "../apps/web/lib/helper-link";
import { HELPER_FEATURES, ONLINE_WINDOW_MS, helperSeen, helperStatus, resetHelperRelay, touchHelper } from "../apps/web/lib/helper-relay";
import { HELPER_INSTALL, SETUP_MAC_NAME, advance } from "../apps/web/lib/helper-setup";
import { setupCommand, setupCommandZip } from "../apps/web/lib/helper-setup-file";
import { GET } from "../apps/web/app/api/helper/setup-file/route";

// 달그락 터미널의 상태 한 가지: 연결됨 · 다시 연결 중 · 업데이트 중 · 로그인 필요 · 꺼짐 (lib/helper-link.ts)

const T = 1_700_000_000_000;
const base = { online: false, state: null, seenAt: null, linkedAt: null, grantUsedAt: null, now: T } as const;

describe("상태 한 가지", () => {
  it("켜져 있으면 연결됨, AI 로그인이 풀렸으면 로그인 필요", () => {
    expect(helperLink({ ...base, online: true, state: "ok", seenAt: T })).toBe("connected");
    expect(helperLink({ ...base, online: true, state: null, seenAt: T })).toBe("connected");
    expect(helperLink({ ...base, online: true, state: "login", seenAt: T })).toBe("login");
    // 다시 켜진 직후 첫 인사는 상태를 싣지 않는다. 옛 '업데이트 중'이 남아 있어도 켜져 있으면 연결됨이다
    expect(helperLink({ ...base, online: true, state: "updating", seenAt: T })).toBe("connected");
  });
  it("소식이 잠깐 끊기면 다시 연결 중, 오래 끊기면 꺼짐", () => {
    const linked = { ...base, linkedAt: "2026-01-01T00:00:00Z" };
    expect(helperLink({ ...linked, state: "ok", seenAt: T - 60_000 })).toBe("reconnecting");
    expect(helperLink({ ...linked, state: "ok", seenAt: T - RECONNECT_WINDOW_MS - 1 })).toBe("off");
  });
  it("새 버전으로 바꾸는 동안은 업데이트 중, 너무 오래 걸리면 다시 연결 중을 거쳐 꺼짐", () => {
    const linked = { ...base, linkedAt: "2026-01-01T00:00:00Z", state: "updating" as const };
    expect(helperLink({ ...linked, seenAt: T - 50_000 })).toBe("updating");
    expect(helperLink({ ...linked, seenAt: T - UPDATING_WINDOW_MS - 1 })).toBe("reconnecting");
    expect(helperLink({ ...linked, seenAt: T - RECONNECT_WINDOW_MS - 1 })).toBe("off");
  });
  it("서버가 막 다시 켜져 기억이 없을 때: 열쇠가 방금 쓰였으면 다시 연결 중", () => {
    const linked = { ...base, linkedAt: "2026-01-01T00:00:00Z" };
    expect(helperLink({ ...linked, grantUsedAt: new Date(T - 5 * 60_000).toISOString() })).toBe("reconnecting");
    expect(helperLink({ ...linked, grantUsedAt: new Date(T - GRANT_RECENT_MS - 1000).toISOString() })).toBe("off");
  });
  it("한 번도 붙인 적이 없으면 표시하지 않는다", () => {
    expect(helperLink(base)).toBe("none");
  });
  it("저절로 풀리는 상태에는 단추가 없고, 이름은 짧다", () => {
    expect(LINK_VIEW.reconnecting.action).toBeNull(); expect(LINK_VIEW.updating.action).toBeNull(); expect(LINK_VIEW.connected.action).toBeNull();
    expect(LINK_VIEW.off.action?.do).toBe("setup"); expect(LINK_VIEW.login.fix).toBeTruthy();
    for (const key of Object.keys(LINK_VIEW) as HelperLink[]) expect(LINK_VIEW[key].label.length).toBeLessThanOrEqual(7);
  });
});

describe("연결 앱의 인사에서 상태를 받는다", () => {
  beforeEach(() => resetHelperRelay());
  it("서버가 state를 받는다고 알린다", () => { expect(HELPER_FEATURES).toContain("state"); });
  it("인사에 실린 상태와 마지막 소식 시각을 기억한다", () => {
    expect(helperSeen("u")).toEqual({ state: null, seenAt: null });
    const device = { id: "device-1234", startedAt: Date.now(), label: "macOS arm64" };
    touchHelper("u", { model: "m", state: "login" }, device);
    const seen = helperSeen("u");
    expect(seen.state).toBe("login");
    expect(helperLink({ online: helperStatus("u").online, ...seen, linkedAt: "x", grantUsedAt: null })).toBe("login");
    touchHelper("u", { state: "updating" }, device);
    const later = Date.now() + ONLINE_WINDOW_MS + 5000;
    expect(helperLink({ online: helperStatus("u", later).online, ...helperSeen("u"), linkedAt: "x", grantUsedAt: null, now: later })).toBe("updating");
    // 상태를 싣지 않은 인사(다시 켜진 직후)는 앞의 상태를 지우지 않지만, 켜져 있으니 연결됨이다
    touchHelper("u", { model: "m" }, device);
    expect(helperLink({ online: helperStatus("u").online, ...helperSeen("u"), linkedAt: "x", grantUsedAt: null })).toBe("connected");
  });
});

describe("설치 마법사: AI 로그인이 남았으면 거기서 기다린다", () => {
  it("연결 앱이 켜졌어도 로그인 필요면 끝으로 가지 않는다", () => {
    expect(advance("run", { online: true, linkedAt: "t1", link: "login" }, null)).toBe("ai");
    expect(advance("ai", { online: true, linkedAt: "t1", link: "connected" }, null)).toBe("done");
    expect(advance("run", { online: true, linkedAt: "t1" }, "t1")).toBe("done");
  });
});

describe("맥 설치 파일", () => {
  it("한 줄 설치를 그대로 돌리고, 안의 글은 영어뿐이다", () => {
    const text = setupCommand();
    expect(text.startsWith("#!/bin/bash\n")).toBe(true);
    expect(text).toContain(`\n${HELPER_INSTALL.mac}\n`);
    expect(text).toMatch(/^[\x00-\x7f]*$/);
    execFileSync("bash", ["-n"], { input: text });
  });
  it("ZIP을 풀면 실행 권한이 살아 있다 (진짜 unzip으로 푼다)", () => {
    const dir = mkdtempSync(join(tmpdir(), "setup-zip-"));
    writeFileSync(join(dir, "s.zip"), setupCommandZip());
    execFileSync("unzip", ["-q", join(dir, "s.zip"), "-d", dir]);
    expect(readFileSync(join(dir, SETUP_MAC_NAME), "utf8")).toBe(setupCommand());
    expect(statSync(join(dir, SETUP_MAC_NAME)).mode & 0o111).toBe(0o111);
  });
  it("?os=mac이면 ZIP, 아니면 윈도우 .bat", async () => {
    const mac = GET(new Request("http://x/api/helper/setup-file?os=mac"));
    expect(mac.headers.get("content-disposition")).toBe('attachment; filename="dalgrak-setup.zip"');
    expect(Buffer.from(await mac.arrayBuffer()).subarray(0, 4).toString("latin1")).toBe("PK\u0003\u0004");
    expect(GET(new Request("http://x/api/helper/setup-file")).headers.get("content-disposition")).toBe('attachment; filename="dalgrak-setup.bat"');
  });
});
