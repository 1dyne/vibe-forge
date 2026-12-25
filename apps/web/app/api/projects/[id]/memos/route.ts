import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import { MEMO_TEXT_MAX, MemoError, addMemo, closeMemo, listMemos, memosOf } from "../../../../../lib/memo";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

// 쪽지: 사람이 화면에서 직접 적고, 닫고, 분야별로 걸러 본다. 달그락은 MCP 도구(add_memo 등)로 온다.
export const dynamic = "force-dynamic";
const FIELDS = ["ee", "me", "sw", "id", "all"] as const;
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("add"), kind: z.enum(["idea", "design", "question", "change"]).default("idea"), field: z.enum(FIELDS).optional(), text: z.string().trim().min(1).max(MEMO_TEXT_MAX) }).strict(),
  z.object({ action: z.literal("close"), memoId: z.string().max(60), status: z.enum(["done", "dropped", "open"]), note: z.string().max(120).optional() }).strict()
]);

async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const project = await getProject((await context.params).id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const q = request.nextUrl.searchParams;
  const field = z.enum(FIELDS).safeParse(q.get("field"));
  const status = z.enum(["open", "done", "dropped", "all"]).safeParse(q.get("status"));
  return NextResponse.json({ memos: listMemos(memosOf(project), { ...(field.success ? { field: field.data } : {}), status: status.success ? status.data : "open" }) }, { headers: { "cache-control": "private, no-store" } });
}

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: `쪽지는 ${MEMO_TEXT_MAX}자 이내로 적어 주세요.` }, { status: 400 });
  const input = parsed.data;
  const now = new Date().toISOString();
  try {
    const updated = await mutateProject(id, (p) => {
      p.memos = input.action === "add" ? addMemo(memosOf(p), { kind: input.kind, field: input.field, text: input.text, from: "person" }, randomUUID(), now).list : closeMemo(memosOf(p), input.memoId, input, now);
    });
    return NextResponse.json({ memos: listMemos(memosOf(updated), { status: "all" }) });
  } catch (error) {
    if (error instanceof MemoError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

export const GET = withViewerVault(handleGET);
export const POST = withViewerVault(handlePOST);
