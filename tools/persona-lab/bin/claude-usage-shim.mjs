#!/usr/bin/env node
// 연결 앱이 Claude Code로 답할 때(모델 선택에서 Claude를 고른 경우) 토큰을 재기 위한 끼움쇠.
//
// 연결 앱은 `claude -p … --output-format stream-json`을 실행하고 마지막 result 줄의 글만 읽는다. 그 줄에는 사용량(usage)도
// 들어 있지만 연결 앱은 버린다. 이 파일을 연결 앱의 DALGRAK_CLAUDE_BIN으로 지정하면, 진짜 claude를 그대로 실행하면서
// result 줄만 LAB_USAGE_LOG 파일에 한 줄씩 덧붙인다. 출력은 한 글자도 바꾸지 않는다.
//
//   LAB_USAGE_LOG=~/dalgrak-lab/usage-1.jsonl LAB_REAL_CLAUDE=claude DALGRAK_CLAUDE_BIN=/…/tools/persona-lab/bin/claude-usage-shim.mjs npx github:1dyne/dalgrak-helper
//
// 대화 글이나 로그인 정보는 적지 않는다. 적는 것: 시각, usage, total_cost_usd, modelUsage, 턴 수, 걸린 시간.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";

const real = process.env.LAB_REAL_CLAUDE || "claude";
const log = process.env.LAB_USAGE_LOG;
const child = spawn(real, process.argv.slice(2), { stdio: ["inherit", "pipe", "inherit"] });
let tail = "";
child.stdout.on("data", (chunk) => {
  process.stdout.write(chunk);
  if (!log) return;
  tail += chunk.toString("utf8");
  const lines = tail.split("\n"); tail = lines.pop() ?? "";
  for (const line of lines) note(line);
});
function note(line) {
  if (!line.includes('"type":"result"')) return;
  try {
    const r = JSON.parse(line);
    if (r.type !== "result") return;
    appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), usage: r.usage ?? null, total_cost_usd: r.total_cost_usd ?? null, modelUsage: r.modelUsage ?? null, num_turns: r.num_turns ?? null, duration_ms: r.duration_ms ?? null })}\n`, { mode: 0o600 });
  } catch { /* 읽지 못한 줄은 넘어간다 */ }
}
child.on("error", (error) => { console.error(`claude를 실행하지 못했어요: ${error.message}`); process.exit(127); });
child.on("close", (code, signal) => { if (tail) note(tail); if (signal) process.kill(process.pid, signal); else process.exit(code ?? 1); });
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => child.kill(sig));
