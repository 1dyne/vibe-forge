import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../apps/web/app/api/helper/setup-file/route";
import { HELPER_INSTALL, advance, nextAi, setupBat } from "../apps/web/lib/helper-setup";
import { WORKING_WINDOW_MS, claimJob, enqueueJob, helperStatus, pushJobEvent, resetHelperRelay, touchHelper } from "../apps/web/lib/helper-relay";
import { authenticateAccess, createCode, exchangeCode, familiarRedirect, helperLinkedAt, refreshGrant, registerClient, revokeUserGrants } from "../apps/web/lib/oauth";

describe("설치 마법사", () => {
  it("연결 앱이 로그인하면 AI 연결로, 켜지면 끝으로 저절로 간다", () => {
    expect(advance("get", { online: false, linkedAt: null }, null)).toBe("get");
    expect(advance("run", { online: false, linkedAt: "t1" }, null)).toBe("ai");
    expect(advance("login", { online: false, linkedAt: "t2" }, "t1")).toBe("ai");
    expect(advance("run", { online: true, linkedAt: "t1" }, "t1")).toBe("done");
  });
  it("AI마다의 상태를 알리는 연결 앱이면, 이미 연결됐어도 AI 고르기에서 사람이 끝낸다", () => {
    const seen = { online: true, linkedAt: "t1", link: "connected", ais: { chatgpt: "ok", claude: "missing" } as const };
    expect(advance("run", seen, "t1")).toBe("ai"); expect(advance("ai", seen, "t1")).toBe("ai"); expect(advance("done", seen, "t1")).toBe("done");
    expect(advance("run", { ...seen, online: false }, "t1")).toBe("run");
  });
  it("고른 것만, 차례대로, 안 된 것부터 로그인한다", () => {
    const none = { chatgpt: "login", claude: "missing" } as const;
    expect(nextAi(["chatgpt", "claude"], none)).toBe("chatgpt"); expect(nextAi(["claude"], none)).toBe("claude");
    expect(nextAi(["chatgpt", "claude"], { ...none, chatgpt: "ok" })).toBe("claude"); expect(nextAi(["chatgpt", "claude"], none, ["chatgpt"])).toBe("claude");
    expect(nextAi(["chatgpt"], { ...none, chatgpt: "ok" })).toBeNull(); expect(nextAi([], none)).toBeNull();
  });
  it("예전 로그인은 방금 한 것으로 보지 않는다", () => {
    expect(advance("run", { online: false, linkedAt: "t1" }, "t1")).toBe("run");
  });
  it("윈도우 설치 파일은 한 줄 설치를 그대로 돌리고, 창이 바로 닫히지 않는다", async () => {
    const response = GET();
    expect(response.headers.get("content-disposition")).toBe('attachment; filename="dalgrak-setup.bat"');
    const text = await response.text();
    expect(text).toBe(setupBat());
    expect(text).toContain(`\r\n${HELPER_INSTALL.windows}\r\n`);
    expect(text).toMatch(/set DALGRAK_SETUP=1\r\n[^\r]+\r\nif not errorlevel 1 exit \/b 0\r\n/); // 잘되면 저절로 닫힌다
    expect(text).toMatch(/pause >nul\r\n$/);
    expect(text).toMatch(/^[\x00-\x7f]*$/); // 명령 프롬프트가 잘못 읽을 글자가 없다
  });
});

describe("연결이 이유 없이 끊기지 않는다", () => {
  beforeEach(() => resetHelperRelay());
  it("연결 앱이 일하는 동안에는 몇 분 조용해도 꺼진 것으로 보지 않는다", async () => {
    const device = { id: "device-1234", startedAt: Date.now(), label: "Windows x64" };
    touchHelper("u", { model: "m" }, device);
    const job = enqueueJob({ userId: "u", projectId: null, channel: "main", text: "안녕" });
    await claimJob("u", 0, device.id);
    expect(helperStatus("u", Date.now() + 4 * 60_000).online).toBe(true);
    expect(helperStatus("u", Date.now() + WORKING_WINDOW_MS + 1000).online).toBe(false);
    pushJobEvent(job.id, "u", { type: "done", text: "네" });
    expect(helperStatus("u", Date.now() + 60_000).online).toBe(false);
  });

  const signIn = async () => {
    process.env.FORGE_TEST_OAUTH_FILE = join(mkdtempSync(join(tmpdir(), "oauth-")), "oauth.json");
    const uri = "http://127.0.0.1:1466/callback"; const verifier = randomBytes(32).toString("base64url");
    const client = await registerClient("달그락 연결 앱", [uri]);
    const code = await createCode({ clientId: client.id, userId: "u", redirectUri: uri, challenge: createHash("sha256").update(verifier).digest("base64url"), dataKey: randomBytes(32) });
    return { clientId: client.id, tokens: await exchangeCode({ code, clientId: client.id, redirectUri: uri, verifier }) };
  };
  it("갱신 응답을 놓쳐도 옛 열쇠로 다시 갱신할 수 있다", async () => {
    const { clientId, tokens } = await signIn();
    expect(await helperLinkedAt("u")).toBeTruthy();
    expect(await helperLinkedAt("other")).toBeNull();
    const lost = await refreshGrant({ refreshToken: tokens.refresh_token, clientId });
    const again = await refreshGrant({ refreshToken: tokens.refresh_token, clientId });
    expect((await authenticateAccess(again.access_token))?.userId).toBe("u");
    expect(await authenticateAccess(lost.access_token)).toBeNull();
  });
  it("새 열쇠가 한 번 쓰이면 옛 열쇠는 더 통하지 않는다", async () => {
    const { clientId, tokens } = await signIn();
    const next = await refreshGrant({ refreshToken: tokens.refresh_token, clientId });
    await authenticateAccess(next.access_token);
    await expect(refreshGrant({ refreshToken: tokens.refresh_token, clientId })).rejects.toThrow();
    await expect(refreshGrant({ refreshToken: next.refresh_token, clientId })).resolves.toBeTruthy();
  });
  it("열쇠를 갱신해도, 옛 열쇠로 일하던 턴은 끊기지 않는다", async () => {
    const { clientId, tokens } = await signIn(), busy = () => true, idle = () => false;
    const next = await refreshGrant({ refreshToken: tokens.refresh_token, clientId });
    expect((await authenticateAccess(next.access_token))?.userId).toBe("u");
    expect(await authenticateAccess(tokens.access_token)).toBeNull();
    expect((await authenticateAccess(tokens.access_token, busy))?.dataKey).toEqual((await authenticateAccess(next.access_token))?.dataKey);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      // 한 시간이 지나도 일하는 중인 턴에서는 받고, 그것도 끝이 있다
      vi.setSystemTime(Date.now() + 61 * 60_000);
      expect(await authenticateAccess(tokens.access_token)).toBeNull(); expect(await authenticateAccess(tokens.access_token, idle)).toBeNull();
      expect((await authenticateAccess(tokens.access_token, busy))?.userId).toBe("u");
      vi.setSystemTime(Date.now() + 90 * 60_000);
      expect(await authenticateAccess(tokens.access_token, busy)).toBeNull();
    } finally { vi.useRealTimers(); }
    // 연결을 끊으면 옛 열쇠도 함께 끝난다
    await revokeUserGrants("u"); expect(await authenticateAccess(tokens.access_token, busy)).toBeNull();
  });
});

describe("허용 창: 처음 보는 돌아갈 주소", () => {
  it("Claude의 사이트와 내 컴퓨터만 아는 주소로 본다", () => {
    for (const ok of ["https://claude.ai/api/mcp/auth_callback", "https://www.claude.com/cb", "http://localhost:3456/callback", "http://127.0.0.1:8080/cb"]) expect(familiarRedirect(ok), ok).toBe(true);
    for (const bad of ["https://claude.ai.evil.example/cb", "https://evil.example/claude.ai", "http://claude.ai/cb", "https://notclaude.ai/cb", "https://localhost.evil.example/cb", "not a url"]) expect(familiarRedirect(bad), bad).toBe(false);
  });
});

describe("Node.js 없는 컴퓨터", () => {
  it("설정 화면은 Node.js가 있어야 되는 줄(npx)을 보여 주지 않고, 알아서 받는 한 줄을 보여 준다", async () => {
    const { readFile } = await import("node:fs/promises"), hub = await readFile("apps/web/app/account-hub.tsx", "utf8");
    expect(hub).not.toMatch(/<code>\{command\}|Node\.js와 Git이 있는/);
    expect(hub).toContain("<code>{HELPER_INSTALL.windows}</code>"); expect(hub).toContain("<code>{HELPER_INSTALL.mac}</code>");
  });
});
