import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CodeError } from "../../../../../lib/code-space/ops";
import { ownerOf } from "../../../../../lib/device/registry";
import { getProject } from "../../../../../lib/local-project-store";
import { hit } from "../../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, ownerIdOf, unauthorized, withViewerVault } from "../../../../../lib/viewer";
import { PublishError } from "../../../../../lib/web-publish/bundle";
import { connect, disconnect, publish, publishView, unpublish } from "../../../../../lib/web-publish/service";

export const dynamic = "force-dynamic";

// 웹 화면을 사용자의 Cloudflare에 올리는 자리(사람 화면). 연결·처음 올리기·내리기는 여기서만 된다. 열쇠는 응답에 나가지 않는다.
const Entry = z.string().max(200);
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("connect"), token: z.string().trim().regex(/^[\w-]{20,200}$/), accountId: z.string().regex(/^[0-9a-f]{32}$/).optional() }).strict(),
  z.object({ action: z.literal("disconnect") }).strict(),
  z.object({ action: z.literal("publish"), entry: Entry, name: z.string().max(60).optional() }).strict(),
  z.object({ action: z.literal("remove"), entry: Entry }).strict()
]);
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "cache-control": "private, no-store" } });

async function run(request: NextRequest, context: { params: Promise<{ projectId: string }> }) {
  if (request.method === "POST" && !hasValidOrigin(request)) return json({ error: "invalid origin" }, 403);
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const vault = ownerOf(viewer);
  if (!vault) return json({ error: "이 설정에서는 올릴 수 없어요." }, 503);
  if (!hit("mcp", `publish:${vault.ownerId}`).ok) return json({ error: "요청이 너무 많아요. 잠시 후 다시 해 주세요." }, 429);
  const { projectId } = await context.params;
  const project = await getProject(projectId);
  if (!project || !canAccess(viewer, project) || !project.codeSpace) return notFound();
  const who = { projectId, ownerId: ownerIdOf(viewer), vault };
  try {
    if (request.method === "GET") return json(await publishView(who));
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ error: "붙여 넣은 열쇠나 입력을 확인해 주세요." }, 400);
    const input = parsed.data;
    let extra: Record<string, unknown> = {};
    if (input.action === "connect") extra = await connect(vault, input.token, input.accountId);
    else if (input.action === "disconnect") await disconnect(vault);
    else if (input.action === "remove") await unpublish(who, input.entry);
    else extra = { live: (await publish(who, { entry: input.entry, name: input.name, by: "person" })).live };
    return json({ ...(await publishView(who)), ...extra });
  } catch (error) { if (error instanceof PublishError || error instanceof CodeError) return json({ error: error.message }, 409); throw error; }
}
export const GET = withViewerVault(run);
export const POST = withViewerVault(run);
