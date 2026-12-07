import type { NextRequest } from "next/server";
import { INGEST_LIMITS, splitLines } from "../../../../../lib/device/data";
import { deviceGate, deviceJson } from "../../../../../lib/device/http";
import { ingest } from "../../../../../lib/device/registry";

// 기기가 프로젝트의 데이터 약속에 맞는 줄을 보내는 자리.
// 본문은 줄바꿈으로 나눈 글(text/plain) 또는 {"lines":["…"]}. 맞는 줄만 받고, 틀린 줄은 이유와 함께 돌려준다.
export async function POST(request: NextRequest) {
  const session = await deviceGate(request, "deviceData");
  if (session instanceof Response) return session;
  if (Number(request.headers.get("content-length") ?? 0) > INGEST_LIMITS.bytesPerPost) return deviceJson({ error: "too_large", maxBytes: INGEST_LIMITS.bytesPerPost }, 413);
  const text = await request.text();
  if (Buffer.byteLength(text) > INGEST_LIMITS.bytesPerPost) return deviceJson({ error: "too_large", maxBytes: INGEST_LIMITS.bytesPerPost }, 413);
  let lines: string[];
  if ((request.headers.get("content-type") ?? "").includes("application/json")) {
    try {
      const body = JSON.parse(text) as { lines?: unknown };
      if (!Array.isArray(body.lines) || body.lines.some((line) => typeof line !== "string")) throw new Error("lines");
      lines = (body.lines as string[]).map((line) => line.trim()).filter(Boolean);
    } catch { return deviceJson({ error: "bad_json", hint: "{\"lines\":[\"…\"]} 모양으로 보내 주세요" }, 400); }
  } else lines = splitLines(text);
  if (!lines.length) return deviceJson({ error: "empty" }, 400);
  if (lines.length > INGEST_LIMITS.linesPerPost) return deviceJson({ error: "too_many_lines", maxLines: INGEST_LIMITS.linesPerPost }, 413);
  const outcome = await ingest(session, lines);
  if (outcome.status === "no_project") return deviceJson({ error: "no_project", hint: "프로젝트에 묶인 기기만 데이터를 보낼 수 있어요" }, 409);
  if (outcome.status !== "ok") return deviceJson({ error: "no_contract", hint: "프로젝트에 데이터 약속이 아직 없어요" }, 409);
  const { accepted, rejected, rejectedCount } = outcome.result;
  // 한 줄도 안 맞으면 422: 기기 코드가 약속과 어긋난 것을 바로 알 수 있게
  return deviceJson({ accepted, rejected: rejectedCount, problems: rejected }, accepted ? 200 : 422);
}
