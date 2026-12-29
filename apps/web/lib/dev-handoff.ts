import { unitsSpecSection } from "./units-linux";
import { knownFormat, transportLabel } from "./contract-kinds";
import type { DevProfile, LocalProject } from "./project-types";

// Shared by the server (MCP tools) and the dashboard, so no Node imports here.

export const emptyDevProfile = (): DevProfile => ({ codingExperience: "unanswered", tool: "undecided", os: "unanswered", installed: [], confirmed: false });
// 편집기(VS Code, Arduino IDE)는 "코드를 만들 때 쓸 도구"에서 묻는다. 여기서 또 묻지 않는다.
export const DEV_INSTALL_OPTIONS = ["Node.js", "Git", "GitHub 계정"];
export const CODING_EXPERIENCE: Record<DevProfile["codingExperience"], string> = {
  unanswered: "아직 답변 안 함",
  none: "처음이에요 · 터미널도 낯설어요",
  guided: "따라 하며 코드를 실행해본 적 있어요",
  independent: "직접 코드를 고치고 실행할 수 있어요"
};
export const DEV_TOOLS: Record<DevProfile["tool"], string> = { undecided: "아직 모르겠어요", claude_code: "Claude Code", codex: "Codex" };

// 코드를 만들 때 쓰는 도구. 여러 개를 고를 수 있다(devProfile.tools). 목록에 없는 것은 직접 적는다.
// 예전 기록은 하나만 골랐다(devProfile.tool). tool은 설치 안내가 고르는 "대표 도구"로 계속 남는다.
export const DEV_TOOL_GROUPS: Array<{ title: string; options: Array<{ id: string; label: string }> }> = [
  { title: "AI 코딩 도구", options: [
    { id: "claude_code", label: "Claude Code" }, { id: "codex", label: "Codex" }, { id: "cursor", label: "Cursor" },
    { id: "github_copilot", label: "GitHub Copilot" }, { id: "antigravity", label: "Antigravity" }, { id: "cline", label: "Cline" }, { id: "replit", label: "Replit" }
  ] },
  { title: "코드 편집기·개발 환경", options: [
    { id: "vscode", label: "VS Code" }, { id: "arduino_ide", label: "Arduino IDE" }, { id: "platformio", label: "PlatformIO" },
    { id: "thonny", label: "Thonny" }, { id: "jetbrains", label: "JetBrains (CLion·PyCharm)" }
  ] }
];
export const DEV_TOOL_OPTIONS = DEV_TOOL_GROUPS.flatMap((g) => g.options);
export const DEV_TOOLS_MAX = 20;
export const devToolLabel = (id: string) => DEV_TOOL_OPTIONS.find((o) => o.id === id)?.label ?? id;
// 예전에는 "컴퓨터에 이미 설치된 것"에서 편집기도 함께 물었다. 그 답은 도구 쪽으로 읽는다.
const LEGACY_INSTALLED_TOOL: Record<string, string> = { "VS Code": "vscode", "Arduino IDE": "arduino_ide" };
const cleanTools = (tools: string[]) => [...new Set(tools.map((t) => {
  const text = String(t).trim().slice(0, 40);
  // 이름으로 적어 보내도 목록의 것이면 같은 항목으로 읽는다
  return DEV_TOOL_OPTIONS.find((o) => o.id === text || o.label.toLowerCase() === text.toLowerCase())?.id ?? text;
}).filter((t) => t && t !== "undecided"))].slice(0, DEV_TOOLS_MAX);

/** 고른 도구 목록. null = 아직 답하지 않음, [] = "아직 모르겠어요". 예전의 한 개짜리 기록은 한 개짜리 목록으로 읽는다 */
export function devToolsOf(profile: DevProfile | undefined): string[] | null {
  if (!profile) return null;
  const legacy = (profile.installed ?? []).map((name) => LEGACY_INSTALLED_TOOL[name]).filter(Boolean);
  if (Array.isArray(profile.tools)) return cleanTools([...profile.tools, ...legacy]);
  const old = profile.tool && profile.tool !== "undecided" ? [profile.tool] : [];
  return old.length || legacy.length ? cleanTools([...old, ...legacy]) : null;
}
/** 사람이 읽는 한 줄. 답이 없으면 빈 글 */
export function devToolsText(profile: DevProfile | undefined): string {
  const tools = devToolsOf(profile);
  return tools == null ? "" : tools.length ? tools.map(devToolLabel).join(", ") : "아직 모르겠어요";
}
/** 도구 목록을 바꾼다. 대표 도구(tool)를 목록에 맞추고, 편집기 이름을 설치된 것에서 뺀다 */
export function withDevTools(profile: DevProfile, tools: string[]): DevProfile {
  const next = cleanTools(tools);
  const tool: DevProfile["tool"] = profile.tool !== "undecided" && next.includes(profile.tool) ? profile.tool : next.includes("claude_code") ? "claude_code" : next.includes("codex") ? "codex" : "undecided";
  return { ...profile, tools: next, tool, installed: (profile.installed ?? []).filter((name) => !LEGACY_INSTALLED_TOOL[name]) };
}
/**
 * 저장하기 전에 한 모양으로 맞춘다. tools를 보내지 않은 예전 방식(tool 하나만)도 받는다:
 * 그때는 전에 저장된 목록을 지우지 않고, 보낸 tool이 목록에 없으면 더한다.
 */
export function normalizeDevProfile(input: DevProfile, previous?: DevProfile): DevProfile {
  if (Array.isArray(input.tools)) {
    const next = withDevTools(input, [...input.tools, ...(devToolsOf({ ...input, tools: [] }) ?? [])]);
    // AI가 tools를 비워 보내면서 tool은 골라 보냈다면 그 하나를 목록으로 본다
    return next.tools!.length || input.tool === "undecided" ? next : withDevTools(input, [input.tool]);
  }
  const kept = devToolsOf(previous) ?? [];
  const now = devToolsOf(input) ?? [];
  const merged = [...now, ...kept.filter((t) => !now.includes(t))];
  if (!merged.length && !Array.isArray(previous?.tools)) { const { tools: _none, ...rest } = input; return rest; }
  return withDevTools(input, merged);
}

export function devProfileMissing(profile: DevProfile | undefined): string[] {
  const p = profile ?? emptyDevProfile();
  return [p.codingExperience === "unanswered" && "코딩 경험", p.os === "unanswered" && "컴퓨터 종류", !p.confirmed && "설치된 도구"].filter(Boolean) as string[];
}

// Text the person pastes into a Claude Project's instructions so every chat in
// that Claude Project keeps writing to this one 달그락 project.
export function projectInstructions(project: Pick<LocalProject, "id" | "name">): string {
  return [
    `이 대화 공간은 달그락 대장간 프로젝트 「${project.name}」와 연결되어 있어요.`,
    `- 달그락 프로젝트 ID: ${project.id}`,
    "- 대화를 시작하면 달그락 대장간 커넥터의 get_project를 이 ID로 호출해 현재 단계와 다음 할 일을 확인해줘.",
    "- 여기서 나눈 모든 기록은 이 ID에만 남겨줘. 내가 직접 요청하지 않으면 새 달그락 프로젝트를 만들지 마.",
    "- 부품·가격·데이터시트를 웹에서 찾았다면 record_part_source로 출처 링크와 확인 날짜를 남겨줘."
  ].join("\n");
}

export type DevSpecInput = {
  title: string;
  goal: string;
  whyCode?: string;
  /** 사용자가 말한 것. 갈래를 정할 때 받은 원문이 있으면 서버가 그것을 싣는다 */
  userWords?: string;
  design?: string;
  /** 사용자가 말하지 않아 AI가 정한 것 */
  decisions?: Array<{ what: string; why?: string }>;
  pieces: Array<{ name: string; kind: string; purpose: string }>;
  features: Array<{ name: string; detail: string }>;
  acceptance: string[];
  outOfScope?: string[];
  dataInterface?: { transport: string; format: string; description?: string };
  stack?: Array<{ name: string; reason: string }>;
  learningSteps?: Array<{ step: string; explain: string }>;
  recommendedTool?: string;
};

const PIECE: Record<string, string> = { firmware: "펌웨어", web: "웹", app: "앱", script: "스크립트", server: "서버" };
const list = (items: string[]) => items.map((item) => `- ${item}`).join("\n");
/** 사용자의 말은 글자 그대로 인용한다. 말 속의 #이나 -가 명세서의 제목과 목록이 되지 않게 */
const quote = (text: string) => text.trim().split("\n").map((line) => `> ${line}`.trimEnd()).join("\n");

function hardwareSection(project: LocalProject): string {
  const build = project.build;
  if (!build) return "";
  const approved = project.workflow?.circuitApprovedAt ? "빌드 시작으로 확정한 회로" : "빌드 시작 전 회로 초안 (바뀔 수 있음)";
  const pins = build.blueprint.firmware.pinAssignments.map((pin) => `| ${pin.symbol} | ${pin.role === "analog_input" ? `A${pin.pin}` : `D${pin.pin}`} | ${pin.role} |`).join("\n");
  return `## 하드웨어 기준 (${approved})

- 보드: ${build.blueprint.board} · 전원 ${build.blueprint.supplyVoltage}V
- 부품: ${build.blueprint.components.map((c) => `${c.ref} ${c.valueOrModel}`).join(", ")}
- 펌웨어 동작: ${build.blueprint.firmware.behavior}

| 신호 | 핀 | 역할 |
|---|---|---|
${pins || "| - | - | - |"}

핀 배치와 전압은 EE 달그락과 사람이 정한 값이에요. 바꿔야 하면 코드에서 먼저 고치지 말고 달그락 대장간에 변경 제안으로 남겨요.`;
}

export function buildDevHandoff(project: LocalProject, spec: DevSpecInput): Array<{ filename: string; content: string }> {
  const profile = project.workflow?.devProfile ?? emptyDevProfile();
  const level = CODING_EXPERIENCE[profile.codingExperience];
  const brief = project.swBrief, dc = project.dataContract, data = spec.dataInterface;
  const words = brief?.words || spec.userWords?.trim() || "", fixes = brief?.fixes ?? [];
  const design = [brief?.design && quote(brief.design), spec.design?.trim()].filter(Boolean).join("\n\n");
  // 내용이 있는 것만 싣는다: 빈 제목이 늘어서면 짧은 앱의 명세서도 길어 보인다
  const part = (title: string, body: string | undefined) => (body?.trim() ? `## ${title}\n${body.trim()}` : "");
  const contractNote = dc ? `- **데이터 약속이 정해져 있어요.** ${knownFormat(dc.format) ? `함께 받은 \`contract.ts\`의 \`${dc.format === "struct" ? "parse_*" : "parseLine"}\`·\`make_*\`만 써서 읽고 보내요.` : "함께 받은 `CONTRACT.md`에 적힌 그대로 읽고 보내요."} 형식을 코드에서 따로 만들지 말아요. 약속을 바꿔야 하면 달그락 대장간에 변경 제안으로 남겨요 (펌웨어의 contract.h와 같이 바뀌어야 해요).` : "";
  const specDoc = `${[
    `# ${spec.title}`,
    `> 달그락 대장간 프로젝트 「${project.name}」의 소프트웨어 명세서 · SW 달그락 작성\n> 달그락 프로젝트 ID: ${project.id}`,
    part("무엇을 만드나요", spec.goal),
    part("사용자가 말한 것", [words && quote(words), fixes.length ? `명세서를 보고 고쳐 달라고 한 것:\n\n${fixes.map((f) => quote(f.text)).join("\n\n")}` : ""].filter(Boolean).join("\n\n")),
    part("디자인", design),
    part("AI가 정한 것", spec.decisions?.map((d) => `- **${d.what}**${d.why ? `: ${d.why}` : ""}`).join("\n")),
    part("기능", spec.features.map((f) => `### ${f.name}\n${f.detail}`).join("\n\n")),
    part("완료 기준", list(spec.acceptance)),
    part("이번에 하지 않는 것", list(spec.outOfScope ?? [])),
    part("만들 코드", spec.pieces.map((p) => `- **${p.name}** (${PIECE[p.kind] ?? p.kind}): ${p.purpose}`).join("\n")),
    part("왜 코드가 필요한가요", spec.whyCode),
    part("하드웨어와 주고받는 데이터", [data ? `- 방식: ${transportLabel(data.transport)}\n- 형식: ${data.format}` : "", data?.description ? `\n${data.description}\n` : "", contractNote].filter(Boolean).join("\n")),
    part("기술 선택", spec.stack?.map((s) => `- **${s.name}**: ${s.reason}`).join("\n")),
    hardwareSection(project), unitsSpecSection(project).trim(),
    part("진행 순서", spec.learningSteps?.map((s, i) => `${i + 1}. **${s.step}**\n   ${s.explain}`).join("\n"))
  ].filter(Boolean).join("\n\n")}\n`;
  const rules = (tool: string) => `# ${tool} 작업 규칙 · ${project.name}

이 폴더는 달그락 대장간 프로젝트의 소프트웨어 작업 공간이에요. 먼저 \`SPEC.md\`를 끝까지 읽고 시작해요.

## 사용자
- 코딩 경험: ${level}
- 컴퓨터: ${{ unanswered: "확인 필요", mac: "Mac", windows: "Windows", linux: "Linux" }[profile.os]}
- 설치된 것: ${profile.installed.join(", ") || "확인 필요"}${devToolsOf(profile)?.length ? `\n- 쓰는 도구: ${devToolsText(profile)}` : ""}
- 경험 수준에 맞춰 설명해요. 명령어를 실행하기 전에 무엇을 하는 명령인지 한 줄로 말하고, 한 번에 한 단계씩 진행해요. 목표를 임의로 줄이지 않아요.

## 진행 방식
- ${spec.learningSteps?.length ? "SPEC.md의 \"진행 순서\"를 따라 작은 단계로" : "작은 단계로"} 나눠 만들고, 단계마다 실행해서 확인해요.${words || design || fixes.length ? "\n- SPEC.md의 \"사용자가 말한 것\"과 \"디자인\"을 먼저 지켜요. AI가 정한 것과 부딪히면 사용자의 말을 따라요." : ""}
- 하드웨어에서 확인해야 하는 것(업로드, 측정, 배선)은 사용자에게 구체적으로 요청하고, 결과를 듣기 전에는 동작한다고 말하지 않아요.
- 핀 배치와 전압은 SPEC.md의 하드웨어 기준을 따라요. 바꿔야 하면 사용자에게 먼저 묻고 달그락 대장간에 변경 제안으로 남겨요.
- API 키나 비밀번호는 코드에 넣지 말고 \`.env\` 파일로 분리해요.

## 달그락 대장간 연결 (커넥터가 연결된 경우)
- 시작할 때 \`get_project\`를 프로젝트 ID \`${project.id}\`로 호출해 최신 회로와 결정 사항을 확인해요.
- 의미 있는 진행이 있을 때마다 \`log_dev_progress\`로 한 일·다음 할 일·막힌 점을 남겨요. EE 달그락과 대시보드가 이 기록을 봐요.
`;
  return [
    { filename: "SPEC.md", content: specDoc },
    { filename: "CLAUDE.md", content: rules("Claude Code") },
    { filename: "AGENTS.md", content: rules("Codex") }
  ];
}

export type SetupStep = { title: string; detail: string; command?: string };

export function devSetupSteps(profile: DevProfile, project: Pick<LocalProject, "id">, connectorUrl: string | null): SetupStep[] {
  const windows = profile.os === "windows";
  const tool = profile.tool === "codex" ? "codex" : "claude_code";
  const has = (name: string) => profile.installed.includes(name);
  const beginner = profile.codingExperience === "none" || profile.codingExperience === "unanswered";
  const steps: SetupStep[] = [];
  steps.push({ title: windows ? "PowerShell 열기" : "터미널 열기", detail: windows ? "시작 메뉴에서 'PowerShell'을 검색해 열어요. 아래 명령어들은 여기에 붙여넣고 Enter를 눌러요." : profile.os === "mac" ? "Spotlight(⌘+Space)에서 '터미널'을 검색해 열어요. 아래 명령어들은 여기에 붙여넣고 Enter를 눌러요." : "터미널을 열어요. 아래 명령어들은 여기에 붙여넣고 Enter를 눌러요." });
  if (tool === "codex" && !has("Node.js")) steps.push({ title: "Node.js 설치", detail: "Codex는 Node.js 위에서 돌아가요. nodejs.org에서 LTS 버전을 내려받아 설치한 뒤 터미널을 다시 열어요." });
  if (tool === "claude_code") steps.push({ title: "Claude Code 설치", detail: "Claude 구독 계정으로 쓰는 코딩 도우미예요. 설치가 끝나면 처음 실행할 때 브라우저로 로그인해요.", command: windows ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash" });
  else steps.push({ title: "Codex 설치", detail: "ChatGPT 계정으로 쓰는 코딩 도우미예요. 처음 실행할 때 로그인해요.", command: "npm install -g @openai/codex" });
  steps.push({ title: "작업 폴더 만들기", detail: beginner ? "코드를 모아둘 폴더를 만들고 그 안으로 들어가요. cd는 '폴더로 이동'이라는 뜻이에요." : "작업 폴더를 만들어요.", command: "mkdir dalgeurak-sw\ncd dalgeurak-sw" });
  steps.push({ title: "명세서 넣기", detail: "작업대에서 SPEC.md, CLAUDE.md, AGENTS.md를 내려받아 방금 만든 dalgeurak-sw 폴더에 넣어요. 아직 없다면 Claude에게 'SW 명세서 만들어줘'라고 말해요." });
  if (connectorUrl) {
    if (tool === "claude_code") steps.push({ title: "달그락 대장간 연결", detail: "Claude Code가 이 프로젝트의 회로와 결정 사항을 읽고, 진행 상황을 대시보드에 남길 수 있게 해요. 추가한 뒤 Claude Code에서 /mcp → dalgeurak → 로그인(Authenticate)을 고르면 브라우저에서 허용 창이 떠요.", command: `claude mcp add --transport http dalgeurak ${connectorUrl}` });
    else steps.push({ title: "달그락 대장간 연결 (선택)", detail: "~/.codex/config.toml 파일 맨 아래에 붙여넣고, 터미널에서 codex mcp login dalgeurak으로 허용해요. 로그인을 지원하지 않는 버전이면 내 계정 → ‘로그인을 못 쓰는 도구용 주소’를 대신 쓰세요. 안 되더라도 AGENTS.md만으로 작업은 진행돼요.", command: `[mcp_servers.dalgeurak]\nurl = "${connectorUrl}"` });
  }
  const prompt = `SPEC.md를 읽고 내 경험 수준에 맞춰 첫 단계부터 같이 진행해줘. 달그락 대장간 프로젝트 ID는 ${project.id}야.${connectorUrl ? " 시작할 때 get_project로 최신 상태를 확인하고, 진행할 때마다 log_dev_progress로 남겨줘." : ""}`;
  steps.push({ title: `${tool === "codex" ? "Codex" : "Claude Code"} 시작`, detail: "아래 명령으로 실행한 뒤, 첫 메시지로 다음 문장을 붙여넣어요.\n" + prompt, command: tool === "codex" ? "codex" : "claude" });
  return steps;
}
