import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { MAX_ASSEMBLY_STEPS } from "../../../../../lib/limits";
import { getProject, mutateProject } from "../../../../../lib/local-project-store";
import { QA_AREAS, QaError, addPersonItem, qaOf, qaProgress, recordQaResult, removePersonItem, reportIssue, resolveIssue, toggleQa } from "../../../../../lib/qa";
import { releaseOf } from "../../../../../lib/release";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

// 제작 후 QA에서 사람이 직접 하는 자리: 체크리스트 켜고 끄기, 항목 더하기, 결과 적기, 문제 적기.
// 달그락은 MCP 도구(lib/tools/qa-tools.ts)로, 사람은 여기로 온다.
const Area = z.enum(QA_AREAS as [string, ...string[]]);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("toggle"), enabled: z.boolean() }).strict(),
  z.object({ action: z.literal("add_item"), area: Area, title: z.string().trim().min(1).max(60), how: z.string().trim().min(1).max(300), expect: z.string().trim().min(1).max(300) }).strict(),
  z.object({ action: z.literal("remove_item"), itemId: z.string().min(1).max(60) }).strict(),
  z.object({ action: z.literal("result"), itemId: z.string().min(1).max(60), status: z.enum(["pass", "fail", "skipped"]).optional(), value: z.number().finite().nullable().optional(), note: z.string().max(600).nullable().optional() }).strict(),
  z.object({ action: z.literal("issue"), itemId: z.string().max(60).nullable().optional(), step: z.number().int().min(1).max(MAX_ASSEMBLY_STEPS).nullable().optional(), owner: z.enum(["chief", "hwlead", "hw", "sw", "me", "id"]).optional(), kind: z.enum(["design", "guide", "part", "firmware", "software", "usability"]), severity: z.enum(["must", "should", "nice"]), title: z.string().trim().min(1).max(100), detail: z.string().trim().min(1).max(800) }).strict(),
  z.object({ action: z.literal("resolve"), issueId: z.string().min(1).max(40), status: z.enum(["fixed", "wontfix", "open"]), resolution: z.string().max(600).optional() }).strict()
]);

async function handleGET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const project = await getProject((await context.params).id);
  if (!project || !canAccess(viewer, project)) return notFound();
  return NextResponse.json({ qa: qaOf(project), progress: qaProgress(qaOf(project)), version: releaseOf(project).current }, { headers: { "cache-control": "private, no-store" } });
}

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params;
  const project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해주세요." }, { status: 400 });
  const input = parsed.data;
  try {
    const updated = await mutateProject(id, (p) => {
      const now = new Date().toISOString();
      const state = qaOf(p);
      const version = releaseOf(p).current;
      if (input.action === "toggle") p.qa = toggleQa(state, p, input.enabled, now);
      else if (input.action === "add_item") p.qa = addPersonItem(state, { id: randomUUID().slice(0, 8), area: input.area as (typeof QA_AREAS)[number], title: input.title, how: input.how, expect: input.expect }, now);
      else if (input.action === "remove_item") p.qa = removePersonItem(state, input.itemId, now);
      else if (input.action === "result") p.qa = recordQaResult(state, input.itemId, input, "person", version, { issue: randomUUID().slice(0, 8) }, now).state;
      else if (input.action === "issue") p.qa = reportIssue(state, input, "person", version, randomUUID().slice(0, 8), now);
      else p.qa = resolveIssue(state, input.issueId, input, version, now);
    });
    return NextResponse.json({ project: updated, qa: qaOf(updated), progress: qaProgress(qaOf(updated)) });
  } catch (error) {
    if (error instanceof QaError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  }
}

export const GET = withViewerVault(handleGET);
export const POST = withViewerVault(handlePOST);
