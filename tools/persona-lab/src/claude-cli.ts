import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import type { ToolCall, Usage } from "./types";

// 화면 없는 Claude(claude -p)를 한 번 부른다. 이 컴퓨터에 이미 되어 있는 로그인을 그대로 쓰고,
// 로그인 정보를 읽거나 다른 인증 길을 찾지 않는다. 안 되면 오류 글을 그대로 돌려준다.

export type ClaudeCall = {
  bin: string;
  prompt: string;
  system: string;
  cwd: string;
  model?: string;
  /** MCP 설정 파일 경로. 없으면 MCP 없이 */
  mcpConfigPath?: string;
  /** 켜 둘 기본 도구(예: ["WebSearch"]). 비우면 기본 도구 없음 */
  tools?: string[];
  /** 묻지 않고 허락할 도구 */
  allowed?: string[];
  resume?: string | null;
  jsonSchema?: object;
  addDirs?: string[];
  timeoutMs?: number;
};

export type ClaudeResult = {
  ok: boolean;
  text: string;
  structured: unknown;
  usage: Usage | null;
  toolCalls: ToolCall[];
  sessionId: string | null;
  ms: number;
  error: string | null;
};

export function buildArgs(call: ClaudeCall): string[] {
  const args = ["-p", "--output-format", "stream-json", "--verbose", "--system-prompt", call.system, "--strict-mcp-config", "--setting-sources", "", "--disable-slash-commands"];
  args.push("--mcp-config", call.mcpConfigPath ?? '{"mcpServers":{}}');
  args.push("--tools", (call.tools ?? []).join(","));
  if (call.allowed?.length) args.push("--allowedTools", call.allowed.join(","));
  if (call.model) args.push("--model", call.model);
  if (call.resume) args.push("--resume", call.resume);
  if (call.jsonSchema) args.push("--json-schema", JSON.stringify(call.jsonSchema));
  for (const dir of call.addDirs ?? []) args.push("--add-dir", dir);
  return args;
}

const n = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);

/** claude의 result 줄에서 토큰을 읽는다. usage가 없으면 null(측정 못 함) */
export function usageOf(result: Record<string, unknown> | null): Usage | null {
  const u = result?.usage as Record<string, unknown> | undefined;
  if (!u || typeof u !== "object") return null;
  const input = n(u.input_tokens); const output = n(u.output_tokens); const cacheRead = n(u.cache_read_input_tokens); const cacheWrite = n(u.cache_creation_input_tokens);
  return {
    input, output, cacheRead, cacheWrite, total: input + output + cacheRead + cacheWrite,
    costUsd: typeof result?.total_cost_usd === "number" ? result.total_cost_usd : null,
    models: Object.keys((result?.modelUsage as Record<string, unknown> | undefined) ?? {})
  };
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…(잘림, 전체 ${text.length}자)` : text);

/** stream-json 줄들을 읽어 답·도구 호출·사용량으로 정리한다 */
export function parseStream(lines: string[]): Omit<ClaudeResult, "ms" | "ok" | "error"> & { result: Record<string, unknown> | null } {
  const calls = new Map<string, ToolCall>();
  const order: ToolCall[] = [];
  let result: Record<string, unknown> | null = null;
  let lastText = "";
  for (const line of lines) {
    if (!line.trim().startsWith("{")) continue;
    let message: Record<string, unknown>;
    try { message = JSON.parse(line); } catch { continue; }
    const content = ((message.message as Record<string, unknown> | undefined)?.content ?? []) as Array<Record<string, unknown>>;
    if (message.type === "assistant" && Array.isArray(content)) {
      for (const block of content) {
        if (block.type === "text" && typeof block.text === "string" && block.text.trim()) lastText = block.text;
        if (block.type === "tool_use" && typeof block.name === "string") {
          const call: ToolCall = { name: block.name.replace(/^mcp__dalgrak__/, ""), input: block.input ?? null, isError: null, result: null };
          calls.set(String(block.id), call); order.push(call);
        }
      }
    } else if (message.type === "user" && Array.isArray(content)) {
      for (const block of content) {
        if (block.type !== "tool_result") continue;
        const call = calls.get(String(block.tool_use_id));
        if (!call) continue;
        const body = block.content;
        const text = typeof body === "string" ? body : Array.isArray(body) ? body.map((part) => (part && typeof part === "object" && typeof (part as Record<string, unknown>).text === "string" ? (part as Record<string, unknown>).text : "")).join("\n") : "";
        call.isError = block.is_error === true;
        call.result = clip(text, 1500);
      }
    } else if (message.type === "result") result = message;
  }
  const text = typeof result?.result === "string" && result.result.trim() ? result.result : lastText;
  return { text, structured: result?.structured_output ?? null, usage: usageOf(result), toolCalls: order, sessionId: typeof result?.session_id === "string" ? result.session_id : null, result };
}

export async function runClaude(call: ClaudeCall): Promise<ClaudeResult> {
  mkdirSync(call.cwd, { recursive: true });
  const started = Date.now();
  return await new Promise((resolve) => {
    let stdout = ""; let stderr = ""; let settled = false;
    const child = spawn(call.bin, buildArgs(call), { cwd: call.cwd, env: process.env, stdio: ["pipe", "pipe", "pipe"] });
    const finish = (error: string | null) => {
      if (settled) return; settled = true; clearTimeout(timer);
      const parsed = parseStream(stdout.split("\n"));
      const failed = error ?? (!parsed.result ? `claude가 결과 없이 끝났어요: ${clip(stderr.trim() || stdout.trim(), 600)}` : parsed.result.is_error === true || parsed.result.subtype !== "success" ? `claude 오류(${String(parsed.result.subtype)}): ${clip(String(parsed.result.result ?? stderr), 600)}` : null);
      resolve({ ok: !failed, text: parsed.text, structured: parsed.structured, usage: parsed.usage, toolCalls: parsed.toolCalls, sessionId: parsed.sessionId, ms: Date.now() - started, error: failed });
    };
    const timer = setTimeout(() => { child.kill("SIGKILL"); finish(`시간 초과(${Math.round((call.timeoutMs ?? 600_000) / 1000)}초)`); }, call.timeoutMs ?? 600_000);
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => finish(`claude를 실행하지 못했어요: ${error.message}`));
    child.on("close", () => finish(null));
    child.stdin.end(call.prompt);
  });
}
