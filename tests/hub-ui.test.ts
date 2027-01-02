// 휴대폰 확인에서 나온 네 가지: 로그인 화면의 이메일 버튼, 코드를 만들 때 쓸 도구(여러 개),
// 저장 확인을 짧게, 3D 프린터 답에서 "다니는 곳이 있어요"와 "알아보고 싶어요"를 가르기.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ParticipantLogin from "../apps/web/app/login/participant-login";
import { callTool, TOOLS } from "../apps/web/lib/mcp-tools";
import { tools as placeTools, GUIDE_SECTION as PLACE_GUIDE } from "../apps/web/lib/tools/place-tools";
import { getMakerProfile, getProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { workflowFor } from "../apps/web/lib/workflow";
import { CHECKLIST } from "../apps/web/lib/checklist";
import { feasibility } from "../apps/web/lib/housing";
import { PersonProfileSchema } from "../apps/web/lib/profile-schema";
import { buildDevHandoff, DEV_INSTALL_OPTIONS, DEV_TOOL_GROUPS, DEV_TOOL_OPTIONS, devSetupSteps, devToolsOf, devToolsText, normalizeDevProfile, withDevTools } from "../apps/web/lib/dev-handoff";
import type { DevProfile, LocalProject, MakerProfile } from "../apps/web/lib/project-types";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-hub-ui-test-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-hub-ui-0123456789abcdef");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
const plan = { projectName: "상자", oneLiner: "상자", reply: "좋아요", slotUpdates: [], tasks: [] };
const old = (patch: Partial<DevProfile> = {}): DevProfile => ({ codingExperience: "guided", tool: "undecided", os: "mac", installed: [], confirmed: true, ...patch });
const source = (file: string) => readFile(path.join(__dirname, "..", file), "utf8");

describe("로그인 화면: 이메일 가입이 닫혀 있으면 큰 버튼을 없앤다", () => {
  const render = (props: { google: boolean; emailOpen: boolean; startByEmail?: boolean; noAccount?: boolean; googleHint?: string }) => renderToStaticMarkup(createElement(ParticipantLogin, { next: "/", unlock: false, canJoin: true, ...props }));

  it("닫혀 있으면 '이메일로 로그인' 버튼 대신 작은 글 링크만 있다", () => {
    const html = render({ google: true, emailOpen: false });
    expect(html).toContain("구글로 로그인");
    expect(html).not.toContain("이메일로 로그인");
    expect(html).toContain("이메일로 가입했다면 여기로");
    expect(html).toMatch(/class="link-button login-email-link"/);
    // 이메일·비밀번호 칸은 링크를 눌러야 나온다
    expect(html).not.toContain("login-password");
  });

  it("열려 있으면 지금처럼 같은 크기의 버튼 두 개다", () => {
    const html = render({ google: true, emailOpen: true });
    expect(html).toContain("이메일로 로그인");
    expect(html).toContain("join-methods two");
    expect(html).not.toContain("이메일로 가입했다면");
  });

  it("예전에 이메일로 가입한 사람은 막히지 않는다: 링크를 누른 상태면 로그인 칸이 그대로 나온다", () => {
    const html = render({ google: true, emailOpen: false, startByEmail: true });
    expect(html).toContain("login-email");
    expect(html).toContain("login-password");
    expect(html).toContain("비밀번호를 잊었어요");
  });

  it("구글이 없으면 이메일 칸이 바로 보인다(가입이 닫혀 있어도)", () => {
    const html = render({ google: false, emailOpen: false });
    expect(html).toContain("login-password");
    expect(html).not.toContain("이메일로 가입했다면");
  });

  it("가입 기록이 없는 구글 계정으로 돌아오면 방금 고른 계정을 보여 주고, 다시 로그인하는 길과 가입하는 길을 둘 다 둔다", () => {
    const html = render({ google: true, emailOpen: false, noAccount: true, googleHint: "maker@example.com" });
    expect(html).toContain("방금 고른 계정은 <b>maker@example.com</b>이에요.");
    expect(html).toContain("구글로 로그인");
    expect(html).toContain('href="/join?google=consent"');
    // 주소를 모르면(쪽지가 사라졌으면) 그 줄만 빠진다
    const without = render({ google: true, emailOpen: false, noAccount: true });
    expect(without).not.toContain("방금 고른 계정은");
    expect(without).toContain("그 계정으로 다시 로그인해 주세요");
    // 평소 로그인 화면에는 나오지 않는다
    expect(render({ google: true, emailOpen: false })).not.toContain("다른 구글 계정");
  });

  it("로그인 화면은 가입 화면과 같은 조건(EMAIL_SIGNUP=on 이고 메일 발송 설정)을 쓴다", async () => {
    const cond = "emailSignupOpen() && mailConfigured()";
    expect(await source("apps/web/app/login/page.tsx")).toContain(cond);
    expect(await source("apps/web/app/join/page.tsx")).toContain(cond);
  });
});

describe("코드를 만들 때 쓸 도구: 여러 개 고르기", () => {
  it("두 묶음으로 나뉘고, 확인하지 못한 이름은 넣지 않았다", () => {
    expect(DEV_TOOL_GROUPS.map((g) => g.title)).toEqual(["AI 코딩 도구", "코드 편집기·개발 환경"]);
    const labels = DEV_TOOL_OPTIONS.map((o) => o.label);
    for (const name of ["Claude Code", "Codex", "Cursor", "GitHub Copilot", "Antigravity", "Cline", "Replit", "VS Code", "Arduino IDE", "PlatformIO", "Thonny"]) expect(labels).toContain(name);
    expect(labels.some((l) => l.startsWith("JetBrains"))).toBe(true);
    // 2026년에 이름이 바뀌었거나 다른 제품으로 넘어간 것은 뺐다(직접 적기로 넣을 수 있다)
    expect(labels).not.toContain("Windsurf");
    expect(labels).not.toContain("Gemini CLI");
    expect(new Set(DEV_TOOL_OPTIONS.map((o) => o.id)).size).toBe(DEV_TOOL_OPTIONS.length);
  });

  it("예전의 한 개짜리 기록은 한 개짜리 목록으로 읽는다", () => {
    expect(devToolsOf(old({ tool: "claude_code" }))).toEqual(["claude_code"]);
    expect(devToolsOf(old({ tool: "codex" }))).toEqual(["codex"]);
    // 예전의 undecided는 기본값이기도 했다. 답하지 않은 것으로 읽는다
    expect(devToolsOf(old())).toBeNull();
    expect(devToolsOf(undefined)).toBeNull();
    expect(devToolsText(old({ tool: "codex" }))).toBe("Codex");
    expect(devToolsText(old())).toBe("");
  });

  it("'아직 모르겠어요'는 빈 목록이고, 다른 것을 고르면 풀린다", () => {
    const unsure = withDevTools(old({ tool: "codex" }), []);
    expect(unsure.tools).toEqual([]);
    expect(unsure.tool).toBe("undecided");
    expect(devToolsText(unsure)).toBe("아직 모르겠어요");
    expect(withDevTools(unsure, ["cursor"]).tools).toEqual(["cursor"]);
  });

  it("여러 개와 직접 적은 것을 함께 담고, 대표 도구(tool)는 예전 읽는 쪽이 그대로 쓰게 맞춘다", () => {
    const many = withDevTools(old(), ["cursor", "codex", "vscode", "  Zed  ", "cursor", "undecided"]);
    expect(many.tools).toEqual(["cursor", "codex", "vscode", "Zed"]);
    expect(many.tool).toBe("codex");
    expect(devToolsText(many)).toBe("Cursor, Codex, VS Code, Zed");
    expect(withDevTools(old(), ["claude_code", "codex"]).tool).toBe("claude_code");
    // 이미 고른 대표 도구가 목록에 남아 있으면 바꾸지 않는다
    expect(withDevTools(old({ tool: "codex" }), ["claude_code", "codex"]).tool).toBe("codex");
    expect(withDevTools(old({ tool: "codex" }), ["cursor"]).tool).toBe("undecided");
    // 이름으로 적어도 목록의 것이면 같은 항목이다
    expect(withDevTools(old(), ["arduino ide", "Claude Code"]).tools).toEqual(["arduino_ide", "claude_code"]);
    // 설치 안내는 대표 도구로 고른다
    const steps = devSetupSteps(many, { id: "p" }, null).map((s) => s.title);
    expect(steps).toContain("Codex 설치");
  });

  it("같은 것을 두 번 묻지 않는다: 편집기는 '설치된 것'에서 빠지고, 예전 답은 도구 쪽으로 옮겨 읽는다", () => {
    expect(DEV_INSTALL_OPTIONS).toEqual(["Node.js", "Git", "GitHub 계정"]);
    const legacy = old({ tool: "claude_code", installed: ["Node.js", "VS Code", "Arduino IDE"] });
    expect(devToolsOf(legacy)).toEqual(["claude_code", "vscode", "arduino_ide"]);
    const moved = withDevTools(legacy, devToolsOf(legacy)!);
    expect(moved.installed).toEqual(["Node.js"]);
    expect(moved.tools).toEqual(["claude_code", "vscode", "arduino_ide"]);
  });

  it("저장 형식: 예전 기록(tools 없음)과 새 기록이 모두 통과한다", () => {
    const base = { tools: [], toolsConfirmed: true, firmwareExperience: "none" };
    expect(PersonProfileSchema.safeParse({ ...base, devProfile: old({ tool: "claude_code" }) }).success).toBe(true);
    expect(PersonProfileSchema.safeParse({ ...base, devProfile: withDevTools(old(), ["cursor", "직접 적은 도구"]) }).success).toBe(true);
    expect(PersonProfileSchema.safeParse({ ...base, devProfile: { ...old(), tools: [""] } }).success).toBe(false);
  });

  it("tool 하나만 보내는 예전 방식은 저장된 목록을 지우지 않는다", () => {
    const saved = withDevTools(old(), ["cursor", "vscode"]);
    const next = normalizeDevProfile(old({ tool: "claude_code" }), saved);
    expect(next.tools).toEqual(["claude_code", "cursor", "vscode"]);
    expect(next.tool).toBe("claude_code");
    // 아무것도 고른 적이 없으면 답하지 않은 채로 둔다
    expect(normalizeDevProfile(old(), undefined).tools).toBeUndefined();
    // tools를 보내면 그 목록이 전체를 바꾼다
    expect(normalizeDevProfile({ ...old(), tools: ["thonny"] }, saved).tools).toEqual(["thonny"]);
    expect(normalizeDevProfile({ ...old({ installed: ["Git", "VS Code"] }), tools: ["thonny"] }, saved)).toMatchObject({ tools: ["thonny", "vscode"], installed: ["Git"] });
  });

  it("AI까지 간다: set_dev_profile로 여러 개를 저장하면 get_project의 devProfile과 계정에 남고, 명세서 규칙 파일에도 적힌다", async () => {
    const schema = TOOLS.find((t) => t.name === "set_dev_profile")!.inputSchema as { required: string[]; properties: Record<string, { description?: string }> };
    expect(schema.properties.tools.description).toContain("cursor(Cursor)");
    expect(schema.required).not.toContain("tools");
    const { user, token } = await createUser("도구 여러 개", false);
    const context = { user, dashboardUrl: "https://forge.example/" };
    await withVault(vaultFor(token, user.id), async () => {
      const id = ((await callTool("create_project", { idea: "버튼 램프", plan }, context)).structuredContent as { id: string }).id;
      const saved = await callTool("set_dev_profile", { projectId: id, codingExperience: "guided", tool: "undecided", tools: ["cursor", "platformio", "Zed"], os: "mac", installed: ["Git"], confirmed: true }, context);
      expect(saved.isError ?? false).toBe(false);
      const got = (await callTool("get_project", { projectId: id }, context)).structuredContent as { devProfile: DevProfile };
      expect(got.devProfile.tools).toEqual(["cursor", "platformio", "Zed"]);
      expect(got.devProfile.tool).toBe("undecided");
      expect((await getMakerProfile(user.id))?.devProfile?.tools).toEqual(["cursor", "platformio", "Zed"]);
      // 예전 방식(tool만)으로 다시 보내도 목록이 남는다
      await callTool("set_dev_profile", { projectId: id, codingExperience: "guided", tool: "codex", os: "mac", installed: ["Git"], confirmed: true }, context);
      const project = (await getProject(id))!;
      expect(workflowFor(project).devProfile).toMatchObject({ tool: "codex", tools: ["codex", "cursor", "platformio", "Zed"] });
      const rules = buildDevHandoff(project as LocalProject, { title: "t", goal: "g", whyCode: "w", pieces: [], features: [], acceptance: [], outOfScope: [], dataInterface: { transport: "none", format: "-" }, stack: [], learningSteps: [], recommendedTool: "codex" }).find((f) => f.filename === "AGENTS.md")!.content;
      expect(rules).toContain("쓰는 도구: Codex, Cursor, PlatformIO, Zed");
    });
  });

  it("프로젝트 화면에서 저장하는 길(workflow의 dev_profile)도 같은 모양으로 맞춘다", async () => {
    const route = await source("apps/web/app/api/projects/[id]/workflow/route.ts");
    expect(route).toContain("w.devProfile = normalizeDevProfile(input.devProfile as DevProfile, w.devProfile);");
    expect(route).toContain("tools: z.array(z.string().trim().min(1).max(40)).max(20).optional()");
  });

  it("화면: 계정 화면은 여러 개 고르기와 직접 적기, '아직 모르겠어요'를 쓴다", async () => {
    const hub = await source("apps/web/app/account-hub.tsx");
    expect(hub).toContain("DEV_TOOL_GROUPS.map");
    expect(hub).toContain("직접 적기");
    expect(hub).toContain("아직 모르겠어요");
    expect(hub).not.toContain('name="hub-devtool"');
  });
});

describe("계정 화면의 저장 확인을 짧게", () => {
  it("긴 안내 글과 노란 상자가 없고, 버튼 글자로만 2초 알려 준다", async () => {
    const hub = await source("apps/web/app/account-hub.tsx");
    expect(hub).not.toContain("여기 값은 계정에 저장돼");
    expect(hub).not.toContain("모든 프로젝트에 함께 반영돼요");
    expect(hub).not.toMatch(/className="notice" role="status"/);
    expect(hub).toContain('justSaved ? "저장했어요" : "저장됨"');
    expect(hub).toMatch(/setTimeout\(\(\) => setJustSaved\(false\), 2000\)/);
    // 탭마다 붙던 설명 글도 뺐다
    expect(hub).not.toContain("hub-hint");
  });
});

describe("3D 프린터: 다니는 곳이 있어요 / 알아보고 싶어요", () => {
  const options = CHECKLIST.find((q) => q.key === "printerAccess")!.options!;

  it("선택지가 둘로 나뉘었다", () => {
    expect(options.map((o) => o.label)).toEqual(["내 프린터가 있어요", "다니는 메이커스페이스가 있어요", "메이커스페이스를 알아보고 싶어요", "출력 대행 서비스를 쓸게요", "아직 모르겠어요"]);
    expect(options.map((o) => o.value)).toEqual(["own", "makerspace_have", "makerspace", "service", "none"]);
  });

  it("예전에 저장된 값(makerspace)은 '알아보고 싶어요'로 읽는다", () => {
    expect(options.find((o) => o.value === "makerspace")!.label).toBe("메이커스페이스를 알아보고 싶어요");
    const base = { tools: [], toolsConfirmed: true, firmwareExperience: "none" };
    for (const value of ["makerspace", "makerspace_have"]) expect(PersonProfileSchema.safeParse({ ...base, printerAccess: value }).success).toBe(true);
  });

  it("둘 다 3D 출력을 직접 할 수 있는 것으로 본다", () => {
    for (const printerAccess of ["makerspace", "makerspace_have"] as const) expect(feasibility("print_fdm", { printerAccess } as MakerProfile)).toBe("yes");
    expect(feasibility("print_fdm", { printerAccess: "service" } as MakerProfile)).toBe("needs_service");
  });

  it("AI 지침: 다니는 곳이 있으면 찾기·예약을 권하지 않고, 알아보고 싶으면 찾아 준다", async () => {
    expect(PLACE_GUIDE).toMatch(/makerspace_have.*새로 찾아 주거나, 예약하라고 권하지 않는다/);
    expect(PLACE_GUIDE).toMatch(/makerspace\("알아보고 싶어요"\)이거나 none이고, 등록된 곳이 없고 3D 출력이 필요하면/);
    const { user, token } = await createUser("지침 읽는 사람", false);
    const context = { user, dashboardUrl: "https://forge.example/" };
    await withVault(vaultFor(token, user.id), async () => {
      const guide = JSON.stringify(await callTool("dalgeurak_guide", {}, context));
      expect(guide).toContain("makerspace_have(\\\"다니는 메이커스페이스가 있어요\\\")면 이 안내를 하지 않는다");
    });
    const schema = TOOLS.find((t) => t.name === "set_maker_profile")!.inputSchema as { properties: Record<string, { enum?: string[]; description?: string }> };
    expect(schema.properties.printerAccess.enum).toEqual(["unanswered", "own", "makerspace_have", "makerspace", "service", "none"]);
    expect(schema.properties.printerAccess.description).toContain("찾기·예약을 권하지 않는다");
  });

  it("set_maker_profile이 두 값을 받고 요약에 구분해 적는다. 메이커스페이스를 등록하면 '다니는 곳이 있어요'가 된다", async () => {
    const { user, token } = await createUser("메이커스페이스 다니는 사람", false);
    const context = { user, dashboardUrl: "https://forge.example/" };
    await withVault(vaultFor(token, user.id), async () => {
      const id = ((await callTool("create_project", { idea: "라즈베리파이 케이스", plan }, context)).structuredContent as { id: string }).id;
      const args = { projectId: id, coreBehavior: "케이스", tools: [], toolsConfirmed: true, firmwareExperience: "none" };
      expect((await callTool("set_maker_profile", { ...args, printerAccess: "makerspace_have" }, context)).isError ?? false).toBe(false);
      let project = (await getProject(id))!;
      expect(workflowFor(project).profile.printerAccess).toBe("makerspace_have");
      expect(project.messages.at(-1)!.text).toContain("3D 프린터: 다니는 메이커스페이스가 있음");
      await callTool("set_maker_profile", { ...args, printerAccess: "makerspace" }, context);
      project = (await getProject(id))!;
      expect(project.messages.at(-1)!.text).toContain("3D 프린터: 메이커스페이스를 알아보고 싶음");
      await placeTools.find((t) => t.name === "add_makerspace")!.run({ projectId: id, name: "성수 메이커스페이스", source: "said" }, context);
      expect((await getMakerProfile(user.id))?.printerAccess).toBe("makerspace_have");
    });
  });

  it("화면: 다니는 곳이 있으면 '만드는 곳' 탭이 찾는 법을 내밀지 않는다", async () => {
    const hub = await source("apps/web/app/account-hub.tsx");
    expect(hub).toContain('const offerFinder = printer === "makerspace" || printer === "none" || printer === "unanswered";');
    expect(hub).toContain("{offerFinder && <details");
    expect(hub).toContain("<MakerspaceList finder={offerFinder} />");
    // 프로필을 처음 저장한 뒤 '만드는 곳'을 자동으로 여는 조건은 '알아보고 싶어요'(makerspace)와 '아직 모르겠어요'뿐이다
    expect(await source("apps/web/app/project-workspace.tsx")).toContain('profile.printerAccess==="makerspace"||profile.printerAccess==="none"');
  });
});
