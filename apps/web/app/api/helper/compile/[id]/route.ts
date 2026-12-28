import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CompileError, MAX_IMAGES, MAX_LOG_CHARS, MAX_TOTAL_BYTES, compileJobFor, finishCompile, pushCompileStatus, readCompile } from "../../../../../lib/firmware-flash";
import { helperSession, helperUnauthorized } from "../../../../../lib/helper-auth";
import { touchHelper } from "../../../../../lib/helper-relay";
import { hit } from "../../../../../lib/rate-limit";
import { getViewer, unauthorized } from "../../../../../lib/viewer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Body = z.object({
  status: z.array(z.string().max(200)).max(20).optional(),
  result: z.object({
    ok: z.boolean(),
    log: z.string().max(MAX_LOG_CHARS * 4).default(""),
    images: z.array(z.object({ name: z.string().max(80), offset: z.number().int(), base64: z.string() }).strict()).max(MAX_IMAGES).default([])
  }).strict().optional()
}).strict();

const status = (e: CompileError) => e.code === "not_found" ? 404 : e.code === "too_large" ? 413 : e.code === "gone" ? 410 : 400;

// 연결 앱이 진행 글과 결과(바이너리)를 올리는 자리.
export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await helperSession(request);
  if (!session) return helperUnauthorized();
  // 바이너리는 base64로 오므로 4/3배쯤 커진다. 그보다 크면 읽기 전에 돌려보낸다.
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_TOTAL_BYTES * 1.4 + 200_000) return NextResponse.json({ error: `결과 파일이 너무 커요(최대 ${MAX_TOTAL_BYTES / 1024 / 1024}MB).`, code: "too_large" }, { status: 413 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  const { id } = await context.params;
  touchHelper(session.user.id);
  try {
    // 서버가 이어받은 일이면 늦게 온 연결 앱의 글과 결과는 버린다
    if (compileJobFor(id, session.user.id).by === "server") return NextResponse.json({ ok: true });
    for (const text of parsed.data.status ?? []) pushCompileStatus(id, session.user.id, text);
    const result = parsed.data.result as { ok: boolean; log: string; images: Array<{ name: string; offset: number; base64: string }> } | undefined;
    if (result) finishCompile(id, session.user.id, result);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof CompileError) return NextResponse.json({ error: error.message, code: error.code }, { status: status(error) });
    throw error;
  }
}

// 화면이 진행과 결과를 읽는 자리(로그인한 본인만). 바이너리 자체는 /binary에서 한 번만 준다.
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  if (!hit("mcp", `compile-read:${viewer.user.id}`).ok) return NextResponse.json({ error: "요청이 너무 많아요." }, { status: 429 });
  const { id } = await context.params;
  const from = Math.max(0, Number(request.nextUrl.searchParams.get("from")) || 0);
  const wait = request.nextUrl.searchParams.get("wait") === "0" ? 0 : undefined;
  try {
    return NextResponse.json(await readCompile(id, viewer.user.id, from, wait), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof CompileError) return NextResponse.json({ error: error.message, code: error.code }, { status: status(error) });
    throw error;
  }
}
