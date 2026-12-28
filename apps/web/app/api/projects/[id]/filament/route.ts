import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { applyUse, putOwned, setAsked, setFast, setPrinter, setSlot } from "../../../../../lib/filament/service";
import { getMakerProfile, getProject, mutateProject } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../../lib/viewer";

// 화면에서 조각의 필라멘트를 고르고, 가진 것을 확인하고, 예약 시간을 적는다. 가진 목록은 /api/me/filaments에서 고친다.
const Body = z.object({
  asked: z.enum(["known", "unknown"]).nullable().optional(),
  use: z.array(z.object({ piece: z.string().trim().min(1).max(120), filament: z.string().max(80).nullable() }).strict()).max(60).optional(),
  slotMinutes: z.number().min(10).max(10_080).nullable().optional(),
  fast: z.boolean().optional(),
  printer: z.string().trim().max(80).nullable().optional()
}).strict();

async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const { id } = await context.params, project = await getProject(id);
  if (!project || !canAccess(viewer, project)) return notFound();
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "적은 값을 확인해 주세요. 예약 시간은 10분부터 적을 수 있어요." }, { status: 400 });
  const { asked, use, slotMinutes, fast, printer } = parsed.data, owned = (await getMakerProfile(project.ownerId ?? null))?.ownedFilaments;
  const updated = await mutateProject(id, (p) => {
    if (owned) putOwned(p, owned);
    if (asked !== undefined) setAsked(p, asked);
    if (slotMinutes !== undefined) setSlot(p, slotMinutes);
    if (fast !== undefined) setFast(p, fast);
    if (printer !== undefined) setPrinter(p, printer);
    if (use?.length) applyUse(p, use as Array<{ piece: string; filament: string | null }>, "person");
  });
  return NextResponse.json({ filaments: updated.filaments ?? null, updatedAt: updated.updatedAt }, { headers: { "cache-control": "private, no-store" } });
}
export const POST = withViewerVault(handlePOST);
