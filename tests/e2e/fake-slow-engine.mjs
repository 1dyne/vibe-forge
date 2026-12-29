#!/usr/bin/env node
// 시험용 느린 AI: 진짜 연결 앱이 띄우고, 달그락 도구(MCP)를 실제로 부른다. 받은 지침을 따르는 흉내만 낸다.
//   - 뒤에서 하는 일: 진행을 적으며 FAKE_WORK_MS 동안 일한다
//   - 사람의 말: 지금 상황이 붙어 왔으면 바로 답하고, 없으면 지침대로 get_project를 먼저 읽는다
// 언제 무엇을 했는지는 FAKE_ENGINE_LOG에 한 줄씩 남긴다.
import { appendFileSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("9.9.9 (Claude Code)"); process.exit(0); }
if (args[0] === "--help") { console.log("  --permission-prompts <target>\n  --settings <file-or-json>\n  --setting-sources <sources>\n  -r, --resume [value]\n  --session-id <uuid>\n  --input-format <format>\n  --replay-user-messages"); process.exit(0); }
const at = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
// 일하는 도중에도 말을 받는 턴: 한 줄에 말 하나. 입력이 닫혀야 끝난다. 아니면 예전처럼 한 번에 읽는다
const live = args.includes("--replay-user-messages"); const inbox = []; let shut = false; let woke = () => {};
if (live) createInterface({ input: process.stdin }).on("line", (l) => { inbox.push(JSON.parse(l)); woke(); }).on("close", () => { shut = true; woke(); });
const nextLine = async () => { while (!inbox.length && !shut) await new Promise((r) => { woke = r; }); return inbox.shift(); };
const replay = (m) => console.log(JSON.stringify({ type: "user", isReplay: true, uuid: m.uuid, message: m.message }));
const said = live ? (await nextLine()).message.content[0].text : readFileSync(0, "utf8"); const system = readFileSync(at("--append-system-prompt-file"), "utf8");
const server = JSON.parse(readFileSync(at("--mcp-config"), "utf8")).mcpServers.dalgrak;
const projectId = process.env.FAKE_PROJECT; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const background = system.includes("뒤에서 하는 일이다"); const brief = said.includes("# 지금 상황"); const text = said.split("# 사용자의 이번 말\n").at(-1);
const log = (what, more = {}) => appendFileSync(process.env.FAKE_ENGINE_LOG, `${JSON.stringify({ at: Date.now(), pid: process.pid, what, background, brief, coding: args.includes("--settings"), ...more })}\n`);
log("start", { text: text.slice(0, 80), fed: said.length, aloud: said.includes("음성 대화로 왔어요") });
const out = (o) => console.log(JSON.stringify(o));
const delta = (t) => out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } } });
const tool = async (name, input) => {
  out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_start", index: 1, content_block: { type: "tool_use", name: `mcp__dalgrak__${name}` } } });
  const r = await (await fetch(server.url, { method: "POST", headers: { ...server.headers, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { projectId, ...input } } }) })).text();
  log("tool", { name, size: r.length }); return r;
};
let answer = ""; const say = async (words, gap = 60) => { for (const w of words.split(/(?<= )/)) { if (!answer) log("first"); answer += w; delta(w); await sleep(gap); } };
const work = Number(process.env.FAKE_WORK_MS ?? 20_000);
out({ type: "system", subtype: "init", session_id: at("--session-id") ?? "s" }); out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start" } });

const slowWork = async (card) => {
  await tool("report_progress", { now: "모터 코드를 쓰는 중", plan: [{ label: "모터", status: "doing" }, { label: "확인", status: "todo" }] }).catch(() => {});
  const end = Date.now() + (card === "fw" ? work : Math.min(work, 6000)); let n = 0; const notes = ["코드를 채웠어요. ", "컴파일이 되는지 볼게요. ", "기다리는 동안 설명을 남길게요. "];
  while (Date.now() < end) { while (inbox.length) { const m = inbox.shift(); replay(m); log("told", { text: m.message.content[0].text }); await say(`알겠어요, 바꿀게요: ${m.message.content[0].text.split("\n")[1]}. `, 10); } await say(notes[n++ % 3], 10); await sleep(Math.min(3000, Math.max(0, end - Date.now()))); }
  if (card) await tool("update_work_card", { cardId: card, by: card === "case" ? "me" : "hw", turn: "done", note: "다 했어요" });
  answer = ""; out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start" } });
  await say(card === "fw" ? "로봇 펌웨어를 다 썼어요. 보드를 USB로 연결하면 올릴 수 있어요." : card.startsWith("do-") ? "컴파일이 돼요. 보드 패키지를 새로 받았어요." : "바퀴 덮개를 손봤어요. 이제 출력할 수 있어요.", 5);
};
if (system.includes("대장을 거치지 않고")) await say("왼쪽 모터부터 돌게 해 뒀어요. 핀은 그대로예요.");
else if (background) await slowWork((system + said).includes("cardId: fw") ? "fw" : (said + system).match(/do-[0-9a-f]{8}/)?.[0] ?? "case");
else {
  if (!brief) await tool("get_project", {});
  if (/펌웨어.*써/.test(text)) { if (brief) { await tool("update_work_card", { cardId: "fw", by: "chief", turn: "agent", start: true }); await say("HW 달그락에게 펌웨어를 맡겼어요. 그동안 다음 단계를 조립해 주세요."); } else await slowWork(null); }
  // 대장이 사람의 턴에서 컴파일을 부르는 버릇: 서버가 담당에게 넘기고 바로 돌려준다
  else if (text.includes("컴파일이 안")) { const r = await tool("code_compile", {}); await say(r.includes("넘겼어요") ? "컴파일은 HW 달그락에게 맡겼어요. 그동안 모터 선을 이어 주세요." : "제가 직접 컴파일했어요."); }
  // 음성 대화: 찾아봐야 하는 말이면 먼저 말하고, 도구를 쓰고, 돌아와서 답한다
  else if (text.includes("서보 전류")) { await say("잠시만요, 서보 전류를 알아보고 올게요."); await tool("get_project", {}); await sleep(3000); out({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start" } }); await say("서보는 움직일 때 700mA까지 써요. 전원 선은 굵은 것으로 이어 주세요."); }
  else if (text.includes("전원은")) await say("전원 스위치를 설계에 넣을게요.");
  else if (text.includes("멈춰")) { await say("먼저 전원을 끄고 "); await sleep(500); out({ type: "result", subtype: "error_during_execution", is_error: true, result: "usage limit reached" }); log("end"); process.exit(1); }
  else { await sleep(Number(process.env.FAKE_THINK_MS ?? 300)); await say(process.env.FAKE_ANSWER ?? "모터 선은 12cm로 잘라 주세요. 양 끝 피복은 5mm씩 벗겨요. 서보가 끝까지 돌 때 당기지 않게 2cm 여유를 둔 길이예요.", Number(process.env.FAKE_WORD_MS ?? 60)); }
}
log("end"); out({ type: "result", subtype: "success", is_error: false, result: answer, session_id: at("--session-id") ?? "s", permission_denials: [] });
if (live) { while (!shut) await nextLine(); process.exit(0); }
