import { z } from "zod";
import { compileForAgent, outcomeText, runningText } from "../code-space/compile";
import { MASKED_NOTE, isSecretsFile, maskSecretLiterals } from "../device/secret-slots";
import { CodeError, afterOf, cleanPath, deleteFile, diffStat, diffText, editFile, lastAiBatch, listFiles, readFile, revertBatch, revertChange, searchFiles, writeFile } from "../code-space/ops";
import { previewEntries } from "../code-space/preview";
import { runUnits } from "../code-space/design-link";
import { NOT_RUN_HERE, runGuide } from "../code-space/run-guide";
import { codeBrief, withCodeSpace, type OpenResult, type Opened } from "../code-space/service";
import { CODE_LIMITS } from "../code-space/types";
import type { LocalProject } from "../project-types";
import { writeGate } from "../sw-brief";
import { kit, projectIdSchema, ToolError, type ToolContext, type ToolDefinition, type ToolResult } from "../tool-kit";

// 코드 작업 공간 도구. 커넥터·연결 앱·웹 안의 AI가 같은 도구로 달그락 안의 파일을 읽고 고친다.
// 긴 파일을 통째로 다시 쓰지 않게: 읽기는 줄 범위로, 고치기는 정확한 문자열 치환(code_edit)으로 한다.
// 바꿀 때마다 이전 내용이 남아 사람이 화면에서, AI가 code_revert로 되돌릴 수 있다.

export const GUIDE_SECTION = `## 달그락 안에서 코드 쓰기 (code_list · code_read · code_write · code_edit · code_remove · code_search · code_history · code_revert · code_compile)
프로젝트마다 코드 작업 공간이 있다. 사람은 작업대의 '코드' 화면에서 같은 파일을 보고, 직접 고치고, 네가 바꾼 줄을 확인하고, 되돌린다. 코드를 말로만 보여 주지 말고 이 도구로 파일에 쓴다.
- 시작: code_list로 무엇이 있는지 본다. 작업 공간은 처음 쓸 때 설계에서 채워진다: firmware/dalgrak_pins.h(회로의 핀), firmware/contract.h·web/contract.ts(데이터 약속), SPEC.md, 달그락이 만든 펌웨어. 폴더는 firmware/(보드에 올릴 프로그램)·web/(브라우저 화면)·그 밖(서버·스크립트)로 나눈다.
- 작게 고친다: 고치기 전에 code_read로 그 줄을 읽고(줄 범위 from·to), code_edit로 바꿀 부분만 정확한 문자열로 바꾼다. old는 파일에 있는 글자 그대로(들여쓰기·줄 끝까지) 넣고, 한 곳만 가리키도록 앞뒤 줄을 조금 포함한다. 긴 파일을 code_write로 통째로 다시 쓰지 않는다(${CODE_LIMITS.rewriteLines()}줄이 넘는 파일은 거절된다). 새 파일을 만들 때만 code_write를 쓴다.
- 한 번에 한 가지를 바꾸고, 바꾼 뒤 무엇을 왜 바꿨는지 한두 줄로 말한다. 파일 전체를 답에 다시 붙이지 않는다(화면에 차이가 보인다).
- 핀 번호는 코드에 직접 적지 않고 dalgrak_pins.h의 PIN_ 이름을 쓴다. 이 파일은 서버가 회로에서 만든다. 핀을 바꿔야 하면 코드가 아니라 회로를 바꾼다(변경 제안). 코드의 핀 번호가 사람이 승인한 회로와 다르면 꼭 고칠 문제로 돌아오고 컴파일이 거절된다.
- 장치가 여럿인 설계(회로의 units: 보드가 둘 이상이거나 같은 장치 여러 대)는 코드도 장치마다 따로다. 장치마다 폴더 units/<장치 id>/가 있고(작업대의 장치 파일과 같은 이름), 그 안에 그 보드 기준의 핀 정의(dalgrak_pins.h 또는 .py), 시작 코드, 그 장치가 낀 약속의 약속 코드(contract_<상대 id>.h 또는 .py)가 들어 있다. get_project의 code.units와 code_list의 units에 장치마다 폴더·보드·컴파일 여부가 있다.
  - 한 장치의 코드는 그 장치 폴더의 핀 정의와 약속 코드만 쓴다. 다른 장치의 핀 번호를 가져다 쓰지 않는다(보드가 달라 번호의 뜻이 다르다). 핀 어긋남 검사와 설계 변경 알림(code.units[].pinProblems, designChanged, recheck)도 장치마다 따로 온다.
  - code_compile에는 unitId로 장치를 고른다. 장치가 둘 이상인데 고르지 않으면 컴파일하지 않고 고를 목록이 돌아온다. 고친 장치만 컴파일한다.
  - 리눅스 컴퓨터 장치(라즈베리 파이 등)는 컴파일하지 않는다. 그 폴더에는 설정 묶음(01-OS-준비.md, 02-원격-접속-점검표.md, first-boot-setup.sh, 서비스 파일, 앱 뼈대 dalgeurak_app.py)이 들어 있다. 프로그램은 dalgeurak_app.py에서 이어 쓰고, 사람에게는 만들기 탭의 '설정 넣기' 단계로 안내한다(서버가 이 폴더의 코드로 설정 파일 하나를 만들고 옮기는 명령을 보여 준다). 설치 스크립트·서비스 파일·설치 README를 따로 만들지 않는다. 실행해 보지 않은 것을 돌아간다고 말하지 않는다.
  - 같은 장치 여러 대(count)는 코드가 한 벌이라 폴더도 하나다. 한 대마다 다른 값은 unit_config 파일에 있고 서버가 만든다. 대수마다 파일을 복사하지 않는다.
  - 두 장치 사이의 약속(set_data_contract의 between)을 정하거나 바꾸면 서버가 양쪽 장치 폴더의 약속 코드를 다시 만들고, 바뀐 줄이 기록에 남는다. 양쪽 코드가 바뀐 약속에 맞는지 둘 다 확인한다.
- 설계가 바뀌면 get_project의 code.designChangedText와 code.recheck에 "설계가 바뀌었어요, 이 파일들을 다시 확인하세요"가 뜬다. 핀 정의와 약속 코드는 서버가 다시 만든다. recheck의 파일을 읽고 바뀐 설계에 맞는지 확인한 뒤 고친다.
- 펌웨어를 고쳤으면 code_compile로 컴파일하고, 오류가 나면 돌아온 파일·줄을 읽고 고쳐 다시 컴파일한다. running이면 실패가 아니니 다른 일을 하고 같은 입력으로 다시 부른다. 같은 오류를 세 번 고쳐도 안 되면 멈추고 무엇이 막혔는지 그대로 말한다. 컴파일에는 계정당 횟수 제한이 있다. 제한에 걸리면 이유가 돌아오니 그대로 전하고, 오류를 모아 한 번에 고친다. 서버에 설치된 라이브러리만 쓸 수 있다(없는 라이브러리는 오류로 돌아온다. 그때는 그 기능을 직접 짜거나 다른 라이브러리를 쓴다). 내 컴퓨터의 컴파일이 안 돼도 Arduino IDE를 깔게 하지 않고, code_compile과 '펌웨어'로 간다. 컴파일은 여러 사람이 함께 쓰는 컴파일 서버에서 돈다. 컴파일 서버가 바쁘거나 꺼져 있다는 답이 오면 코드의 잘못이 아니니 코드를 고치지 말고 그 말을 그대로 전한다. 바쁘면 1분쯤 뒤에 한 번만 다시 해 보고, 꺼져 있으면 연결 앱이나 Arduino IDE로 내 컴퓨터에서 컴파일하는 길을 안내한다.
- 비밀 값(Wi-Fi 비밀번호, 기기 열쇠, API 키)은 코드에 적지 않고, 사용자에게 대화에 적어 달라고 하지도 않는다. 대화와 코드는 AI와 컴파일하는 곳이 본다. 사용자가 대화에 비밀 값을 적었으면 코드에 넣지 말고 "그 값은 바꿔 주세요. 값은 보드에 올릴 때 화면의 칸에 넣어요"라고 안내한다.
  - ESP32 펌웨어는 #include "dalgrak_secrets.h"를 넣고 dgkWifiSsid() · dgkWifiPass() · dgkDeviceKey()(모두 String을 돌려준다)로 읽는다. 이 헤더는 달그락이 컴파일할 때 넣어 주므로 파일로 만들지 않는다. 값은 사람이 '펌웨어'의 칸에 넣으면 그 사람의 브라우저에서만 펌웨어에 들어간다. 값이 비어 있으면(Arduino IDE로 올렸거나 칸을 비웠으면) 빈 글이 오니, 비어 있을 때 시리얼 창에 "Wi-Fi 값을 넣지 않았어요"처럼 알리고 연결을 시도하지 않게 쓴다.
  - secrets.h 같은 파일에 값을 직접 적는 방식은 쓰지 않는다. 그런 파일은 읽을 때 값이 가려져 오고, 컴파일에도 값이 들어가지 않는다.
- 컴파일이 됐다는 것은 문법이 맞다는 뜻일 뿐이다. 보드에서 도는지는 사람이 '보드에 올리기'로 올려서 봐야 안다. 하드웨어 확인이 필요하면 사람에게 무엇을 볼지 구체적으로 말한다(어느 LED가 어떻게, 시리얼 창에 어떤 줄이). 보지 않은 것을 됐다고 말하지 않는다.
- 웹 화면(HTML·JS·CSS)은 web/에 쓰면 사람이 '미리보기'로 바로 본다. 미리보기는 가둔 틀이라 바깥 스크립트·CDN·.ts 파일을 불러오지 못한다. 한 폴더 안의 .js·.css로 쓴다. 기기의 값을 받으려면 HTML에 <script src="dalgrak-device.js"></script>를 넣고 dalgrak.serial.onLine(줄 => …)·dalgrak.serial.send("…")를 쓴다(미리보기에서는 달그락 화면이 USB 시리얼을 이어 주고, 내려받은 묶음에서는 그 파일이 같은 일을 한다).
- 서버 프로그램(파이썬·Node 서버 등)은 달그락 서버에서 실행하지 않는다. 파일로 쓰고, 사람에게 "묶음을 내려받아 내 컴퓨터나 리눅스 기기에서 이 명령으로 돌려요"라고 code_list의 runGuide대로 안내한다. 실행해 보지 않은 것을 돌아간다고 말하지 않는다.
- 의미 있는 진행이 있으면 log_dev_progress로 한 일·다음 할 일·막힌 점을 남기고, 사람이 하드웨어에서 확인할 것은 hardwareRequests에 적는다. 펌웨어의 동작이 바뀌었으면 set_firmware_notes도 맞춘다.
- 되돌리기: 잘못 바꿨으면 code_history로 기록을 보고 code_revert로 그 변경 전으로 돌린다. 사람이 화면에서 되돌릴 수도 있다.
`;

const Id = z.string().uuid();
const refuse = (error: unknown): never => { if (error instanceof CodeError) throw new ToolError(error.message); throw error; };

async function open<T>(projectId: string, context: ToolContext, work: (opened: Opened) => T | Promise<T>): Promise<OpenResult<T>> {
  await kit.ownedProject(projectId, context);
  try { return await withCodeSpace(projectId, context.user.id, { create: true }, work); }
  catch (error) { return refuse(error); }
}

/** 모든 결과 끝에 붙이는 알림: 새로 만들었는지, 설계가 바뀌었는지, 핀이 어긋났는지 */
function notices(opened: { project: LocalProject; created: boolean; synced: unknown; specs?: string[] }): { text: string; data: Record<string, unknown> } {
  const brief = codeBrief(opened.project);
  const lines: string[] = [];
  if (opened.created) lines.push("코드 작업 공간을 새로 만들고 설계에서 시작 파일을 채웠어요.");
  if (opened.synced) lines.push("방금 설계 변경을 반영해 서버가 만든 파일(핀 정의·약속 코드)을 다시 만들었어요.");
  if (opened.specs?.length) lines.push(`새 명세서를 넣었어요: ${opened.specs.join(", ")}. SPEC.md를 다시 읽고 코드를 맞춰 주세요.`);
  if (brief.designChangedText) lines.push(brief.designChangedText);
  if (brief.pinProblems) lines.push(`${brief.pinProblems.level === "blocked" ? "[꼭 고칠 문제] 코드의 핀 번호가 사람이 승인한 회로와 달라요." : "[확인] 코드의 핀 번호가 회로와 달라요(회로는 아직 승인 전이에요)."}\n${brief.pinProblems.items.map((i) => `- ${i}`).join("\n")}\n${brief.pinProblems.fix}`);
  return { text: lines.length ? `\n\n${lines.join("\n")}` : "", data: { ...(brief.designChanged.length ? { designChanged: brief.designChanged, recheck: brief.recheck } : {}), ...(brief.pinProblems ? { mustFix: brief.pinProblems.level === "blocked", pinProblems: brief.pinProblems.items } : {}) } };
}
const done = (opened: OpenResult<unknown>, text: string, data: Record<string, unknown> = {}): ToolResult => { const n = notices(opened); return { text: `${text}${n.text}`, data: { ...data, ...n.data } }; };

const pathSchema = { type: "string", description: "작업 공간 안의 경로. 예: firmware/main.ino, web/index.html. 장치가 여럿인 설계는 units/<장치 id>/ 아래 (예: units/motor/motor_firmware.ino)" };

export const tools: ToolDefinition[] = [
  {
    name: "code_list", title: "코드 작업 공간의 파일 목록",
    description: "이 프로젝트의 코드 작업 공간에 있는 파일(경로·줄 수·누가 마지막에 바꿨는지)과, 설계가 바뀌어 다시 볼 파일, 실행 안내를 본다. 장치가 여럿인 설계면 장치마다의 폴더(units/<id>/)·보드·컴파일 여부도 units로 돌아온다. 작업 공간이 없으면 설계에서 시작 파일을 채워 만든다. 코드 작업을 시작할 때 먼저 부른다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema, under: { type: "string", description: "이 폴더 아래만 (예: firmware)" } } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const parsed = z.object({ projectId: Id, under: z.string().max(160).optional() }).strict().parse(input);
      const opened = await open(parsed.projectId, context, ({ space }) => ({ files: listFiles(space, parsed.under), all: space.files.map((f) => f.path) }));
      const { files, all } = opened.result;
      const guide = runGuide(all, opened.project.name, runUnits(opened.project));
      const brief = codeBrief(opened.project);
      const unitLines = brief.units.length ? `\n\n장치별 폴더 (${brief.pickUnit ? "컴파일할 때 unitId로 장치를 골라요" : "장치가 하나라 고르지 않아도 돼요"})\n${brief.units.map((u) => `- ${u.id} · ${u.name}${u.count > 1 ? ` (${u.count}대, 코드는 한 벌)` : ""} · ${u.board} · ${u.dir} · ${u.compilable ? `컴파일해요${u.firmware.main ? ` (${u.firmware.main})` : ""}` : u.compileWhy}`).join("\n")}` : "";
      const text = files.length ? files.map((f) => `- ${f.path} · ${f.lines}줄${f.by === "server" ? " · 달그락이 설계에서 만든 파일" : f.by === "person" ? " · 사람이 고침" : ""}`).join("\n") : "파일이 없어요.";
      return done(opened, `코드 작업 공간 파일 ${files.length}개 (전체 ${opened.meta.files}개, ${Math.round(opened.meta.bytes / 1000)}KB / 상한 ${CODE_LIMITS.maxFiles()}개, ${Math.round(CODE_LIMITS.maxTotalBytes() / 1000)}KB)\n${text}${unitLines}${brief.compiling ? `\n\n${runningText(brief.compiling.seconds)}${brief.compiling.unitId ? ` (${brief.compiling.unitId})` : ""}` : ""}${guide.serverCode ? `\n\n${NOT_RUN_HERE}` : ""}`, { files, firmware: opened.meta.firmware, ...(brief.units.length ? { units: brief.units.map(({ id, name, board, platform, count, dir, pinsFile, compilable, compileWhy, firmware, lastCompile }) => ({ id, name, board, platform, count, dir, pinsFile, compilable, compileWhy, firmware, lastCompile })), pickUnit: brief.pickUnit } : {}), previewPages: previewEntries(all.map((path) => ({ path }))), runGuide: guide.steps, ...(brief.compiling ? { compiling: brief.compiling } : {}), lastCompile: opened.meta.lastCompile ?? null });
    }
  },
  {
    name: "code_read", title: "코드 파일 읽기 (줄 범위)",
    description: "파일을 줄 번호와 함께 읽는다. from·to(1부터, to 포함)로 필요한 줄만 읽는다. 한 번에 400줄까지 돌려준다. 고치기 전에 그 부분을 읽고, 줄 번호 표시(‘12| ’)는 code_edit의 old에 넣지 않는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "path"], properties: { projectId: projectIdSchema, path: pathSchema, from: { type: "integer", minimum: 1 }, to: { type: "integer", minimum: 1 } } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const parsed = z.object({ projectId: Id, path: z.string().max(200), from: z.number().int().min(1).optional(), to: z.number().int().min(1).optional() }).strict().parse(input);
      const opened = await open(parsed.projectId, context, ({ space }) => readFile(space, parsed.path, parsed.from, parsed.to));
      const r = opened.result;
      // 비밀 값을 담는 파일은 값을 가리고 돌려준다(AI와 모델 회사로 가지 않게)
      if (isSecretsFile(r.path)) r.text = `${maskSecretLiterals(r.text)}\n(${MASKED_NOTE})`;
      return done(opened, `${r.path} · ${r.from}~${r.to}번째 줄 (전체 ${r.totalLines}줄)${r.truncated ? ` · 나머지는 from: ${r.to + 1}로 이어서 읽어요` : ""}\n${r.text}`, { path: r.path, from: r.from, to: r.to, totalLines: r.totalLines, truncated: r.truncated });
    }
  },
  {
    name: "code_write", title: "코드 파일 새로 쓰기",
    description: `새 파일을 만든다(폴더는 경로에 /로 적으면 생긴다). 이미 있는 파일은 통째로 바뀌는데, ${CODE_LIMITS.rewriteLines()}줄이 넘는 파일은 거절된다: 그런 파일은 code_edit로 바꿀 부분만 고친다. 정말 전부 바꿔야 하면 overwrite: true와 note(이유)를 함께 보낸다. 글 파일만 된다. 이전 내용은 남아 되돌릴 수 있다.`,
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "path", "content"], properties: { projectId: projectIdSchema, path: pathSchema, content: { type: "string", description: "파일 내용 전체" }, overwrite: { type: "boolean", description: "긴 파일을 통째로 바꿀 때만 true" }, note: { type: "string", description: "무엇을 왜 바꾸는지 한 줄" } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: Id, path: z.string().max(200), content: z.string(), overwrite: z.boolean().optional(), note: z.string().max(200).optional() }).strict().parse(input);
      if (parsed.overwrite && !parsed.note?.trim()) throw new ToolError("overwrite: true로 통째로 바꿀 때는 note에 이유를 한 줄 적어 주세요.");
      const opened = await open(parsed.projectId, context, ({ space, project }) => { const path = cleanPath(parsed.path, { hangul: true }), no = writeGate(project, path, space.files.some((f) => f.path === path)); if (no) throw new ToolError(no); const change = writeFile(space, parsed.path, parsed.content, "ai", { overwrite: parsed.overwrite, note: parsed.note }); return { change, stat: diffStat(change.before, parsed.content) }; });
      const { change, stat } = opened.result;
      return done(opened, `${change.path}을(를) ${change.op === "create" ? "새로 만들었어요" : "통째로 바꿨어요"} (+${stat.added}줄 −${stat.removed}줄). 되돌리려면 code_revert에 changeId ${change.id}.`, { path: change.path, changeId: change.id, created: change.op === "create", added: stat.added, removed: stat.removed });
    }
  },
  {
    name: "code_edit", title: "코드 파일 부분 고치기 (정확한 문자열 치환)",
    description: "파일의 일부만 바꾼다. edits의 old는 파일에 있는 글자 그대로(들여쓰기·줄 끝 포함)여야 하고 파일에 꼭 한 번만 나와야 한다. 여러 번 나오면 앞뒤 줄을 더 넣거나 all: true로 전부 바꾼다. 지우려면 new를 빈 글로 보낸다. 하나라도 맞지 않으면 아무것도 바뀌지 않고 이유가 돌아온다. 바뀐 줄이 결과로 돌아온다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "path", "edits"], properties: { projectId: projectIdSchema, path: pathSchema, edits: { type: "array", minItems: 1, maxItems: 20, items: { type: "object", additionalProperties: false, required: ["old", "new"], properties: { old: { type: "string", description: "바꿀 원래 글(글자 그대로)" }, new: { type: "string", description: "바꾼 글" }, all: { type: "boolean", description: "old가 나오는 모든 곳을 바꾼다" } } } }, note: { type: "string", description: "무엇을 왜 바꾸는지 한 줄" } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: Id, path: z.string().max(200), edits: z.array(z.object({ old: z.string(), new: z.string(), all: z.boolean().optional() }).strict()).min(1).max(20), note: z.string().max(200).optional() }).strict().parse(input);
      const opened = await open(parsed.projectId, context, ({ space }) => { const r = editFile(space, parsed.path, parsed.edits, "ai", { note: parsed.note }); const after = afterOf(space, r.change); return { ...r, diff: diffText(r.change.before, after, 2, 60), stat: diffStat(r.change.before, after) }; });
      const { change, replaced, stat } = opened.result;
      const diff = isSecretsFile(change.path) ? maskSecretLiterals(opened.result.diff) : opened.result.diff;
      return done(opened, `${change.path}에서 ${replaced}곳을 바꿨어요 (+${stat.added}줄 −${stat.removed}줄). 되돌리려면 code_revert에 changeId ${change.id}.\n${diff}`, { path: change.path, changeId: change.id, replaced, added: stat.added, removed: stat.removed });
    }
  },
  {
    name: "code_remove", title: "코드 파일 지우기",
    description: "파일 하나를 지운다. 이전 내용은 남아 code_revert로 되살릴 수 있다. 달그락이 설계에서 만든 파일(핀 정의·약속 코드)은 지워도 설계가 바뀌면 다시 생긴다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "path"], properties: { projectId: projectIdSchema, path: pathSchema, note: { type: "string" } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: Id, path: z.string().max(200), note: z.string().max(200).optional() }).strict().parse(input);
      const opened = await open(parsed.projectId, context, ({ space }) => deleteFile(space, parsed.path, "ai", { note: parsed.note }));
      return done(opened, `${opened.result.path}을(를) 지웠어요. 되살리려면 code_revert에 changeId ${opened.result.id}.`, { path: opened.result.path, changeId: opened.result.id });
    }
  },
  {
    name: "code_search", title: "코드에서 찾기",
    description: "작업 공간의 모든 파일에서 글을 찾아 파일·줄 번호·그 줄을 돌려준다. 기본은 글자 그대로(대소문자 가리지 않음), regex: true면 정규식. 어디를 고칠지 모를 때 파일을 통째로 읽지 말고 먼저 찾는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "query"], properties: { projectId: projectIdSchema, query: { type: "string" }, regex: { type: "boolean" }, caseSensitive: { type: "boolean" }, under: { type: "string", description: "이 폴더 아래만" } } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const parsed = z.object({ projectId: Id, query: z.string().min(1).max(200), regex: z.boolean().optional(), caseSensitive: z.boolean().optional(), under: z.string().max(160).optional() }).strict().parse(input);
      const opened = await open(parsed.projectId, context, ({ space }) => searchFiles(space, parsed.query, parsed));
      const { hits, more, files } = opened.result;
      for (const h of hits) if (isSecretsFile(h.path)) h.text = maskSecretLiterals(h.text);
      return done(opened, hits.length ? `‘${parsed.query}’: ${files}개 파일에서 ${hits.length}줄${more ? " (더 있어요. 찾을 말을 좁혀 주세요)" : ""}\n${hits.map((h) => `${h.path}:${h.line}: ${h.text}`).join("\n")}` : `‘${parsed.query}’를 찾지 못했어요.`, { hits, more });
    }
  },
  {
    name: "code_history", title: "코드 변경 기록",
    description: "최근에 바뀐 기록(누가·어느 파일을·어떻게)과 changeId, 묶음 번호(batch)를 본다. 되돌릴 것을 고를 때 쓴다. path를 주면 그 파일의 기록과 마지막 변경의 차이를 본다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema, path: pathSchema } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const parsed = z.object({ projectId: Id, path: z.string().max(200).optional() }).strict().parse(input);
      const opened = await open(parsed.projectId, context, ({ space }) => {
        const changes = space.changes.filter((c) => !parsed.path || c.path === parsed.path).slice(-25).reverse();
        const last = parsed.path ? changes[0] : undefined;
        return { changes: changes.map((c) => { const s = diffStat(c.before, afterOf(space, c)); return { changeId: c.id, batch: c.batch, at: c.at, by: c.by, path: c.path, op: c.op, note: c.note ?? "", added: s.added, removed: s.removed }; }), lastAiBatch: lastAiBatch(space), diff: last ? diffText(last.before, afterOf(space, last), 2, 60) : null };
      });
      const { changes } = opened.result;
      if (opened.result.diff && parsed.path && isSecretsFile(parsed.path)) opened.result.diff = maskSecretLiterals(opened.result.diff);
      const diff = opened.result.diff;
      const who = { ai: "달그락", person: "사람", server: "서버(설계에서)" } as const;
      return done(opened, changes.length ? `최근 변경 ${changes.length}개\n${changes.map((c) => `- ${c.changeId} · 묶음 ${c.batch} · ${who[c.by]} · ${c.path} · ${c.op} (+${c.added} −${c.removed})${c.note ? ` · ${c.note}` : ""}`).join("\n")}${diff ? `\n\n마지막 변경의 차이:\n${diff}` : ""}` : "변경 기록이 없어요.", opened.result);
    }
  },
  {
    name: "code_revert", title: "코드 변경 되돌리기",
    description: "changeId를 주면 그 변경 전의 내용으로 그 파일을 되돌린다(그 뒤에 그 파일에 한 변경도 함께 사라진다). batch를 주면 그 묶음(한 턴에 이어서 바꾼 것)을 통째로 되돌린다. 되돌린 것도 기록에 남아 다시 되돌릴 수 있다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema, changeId: { type: "string", description: "code_history의 changeId (예: c12)" }, batch: { type: "integer", description: "code_history의 묶음 번호" } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: Id, changeId: z.string().regex(/^c\d+$/).optional(), batch: z.number().int().min(1).optional() }).strict().parse(input);
      if (!parsed.changeId === !parsed.batch) throw new ToolError("changeId와 batch 가운데 하나만 보내 주세요.");
      const opened = await open(parsed.projectId, context, ({ space }) => parsed.changeId ? [revertChange(space, parsed.changeId, "ai")] : revertBatch(space, parsed.batch!, "ai"));
      const paths = opened.result.filter((r) => r.change).map((r) => r.path);
      return done(opened, paths.length ? `되돌렸어요: ${paths.join(", ")}` : "이미 그 내용이라 바뀐 것이 없어요.", { reverted: paths });
    }
  },
  {
    name: "code_compile", title: "펌웨어 컴파일 (서버에서)",
    description: "작업 공간의 Arduino 펌웨어(firmware/의 .ino와 같은 폴더의 소스)를 이 프로젝트의 보드용으로 컴파일한다. 장치가 둘 이상이면 unitId로 고른 장치 폴더(units/<id>/)를 컴파일한다. 고르지 않으면 컴파일하지 않고 목록을 준다. 리눅스 컴퓨터 장치는 빼고. 오류는 파일·줄·그 줄의 내용과 함께 돌아온다. 성공하면 사람이 코드 화면에서 '보드에 올리기'로 브라우저에서 보드에 올릴 수 있다(올리는 것은 사람만 한다). 계정당 한 번에 하나, 한 시간·하루 횟수 제한이 있고 제한에 걸리면 이유가 돌아온다. 코드의 핀이 사람이 승인한 회로와 다르면 컴파일하지 않는다. 40초 안에 안 끝나면 running: true로 돌아온다: 서버에서 계속 도니 다른 일을 하고 같은 입력으로 다시 부르면 그 결과를 받는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema, unitId: { type: "string", description: "컴파일할 장치의 id (get_project의 code.units나 code_list의 units에 있다). 장치가 둘 이상이면 꼭 적는다. 장치를 따로 나누지 않은 프로젝트는 적지 않는다" } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: Id, unitId: z.string().regex(/^[a-z][a-z0-9_]{0,23}$/).optional() }).strict().parse(input);
      // 파일 묶음을 읽어 두고, 컴파일은 줄 밖에서 돌린다(그동안 사람이 화면에서 파일을 볼 수 있게)
      const opened = await open(parsed.projectId, context, ({ space }) => structuredClone(space));
      const outcome = await compileForAgent({ userId: context.user.id, project: opened.project, space: opened.result, unitId: parsed.unitId });
      // 40초 안에 끝나지 않았다: 실패가 아니라 도는 중이다
      if (outcome.status === "running") return { text: outcomeText(outcome), data: { compiled: false, running: true, jobId: outcome.jobId, seconds: outcome.seconds, ...(outcome.unit ? { unitId: outcome.unit.id } : {}), ...(outcome.other ? { waitingFor: "other_unit" } : {}), ...(outcome.changed ? { sourceChanged: true } : {}) } };
      if (outcome.status === "refused") {
        if (outcome.code === "pins") return { text: outcomeText(outcome), data: { compiled: false, mustFix: true, pinProblems: outcome.details ?? [], ...(parsed.unitId ? { unitId: parsed.unitId } : {}) } };
        // 컴파일 대상이 아닌 장치(리눅스 컴퓨터)와 장치를 고르지 않은 경우는 오류가 아니라 안내다: 이유와 고를 장치를 돌려준다
        if (outcome.code === "linux" || outcome.code === "pick_unit") return { text: outcomeText(outcome), data: { compiled: false, reason: outcome.code, ...(outcome.units ? { units: outcome.units } : {}), ...(parsed.unitId ? { unitId: parsed.unitId } : {}) } };
        throw new ToolError(outcomeText(outcome));
      }
      return { text: outcomeText(outcome), data: { compiled: true, ok: outcome.ok, jobId: outcome.jobId, board: outcome.board, version: outcome.version, by: outcome.by, ...(outcome.unit ? { unitId: outcome.unit.id } : {}), problems: outcome.problems.map(({ path, line, column, message, excerpt }) => ({ path, line, column, message, excerpt })), remaining: outcome.remaining, ...(outcome.ok ? { images: outcome.images.map(({ name, size }) => ({ name, size })) } : {}) } };
    }
  }
];
