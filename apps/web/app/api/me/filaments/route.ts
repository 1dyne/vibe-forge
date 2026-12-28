import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { saveOwned, type FilamentInput } from "../../../../lib/filament/service";
import { getMakerProfile } from "../../../../lib/local-project-store";
import { FilamentSchema } from "../../../../lib/profile-schema";
import { clientIp, hit, tooMany } from "../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";
import { getViewer, ownerIdOf, unauthorized, withViewerVault } from "../../../../lib/viewer";

// 가진 필라멘트. 계정에 붙어 모든 프로젝트가 함께 쓴다. 한 줄씩 고쳐서, 다른 창에서 적은 줄을 덮지 않는다.
const noStore = { "cache-control": "private, no-store" };
const Body = z.object({ save: FilamentSchema.partial().strict().optional(), remove: z.string().max(40).optional() }).strict();

async function handleGET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  return NextResponse.json({ filaments: (await getMakerProfile(ownerIdOf(viewer)))?.ownedFilaments ?? [] }, { headers: noStore });
}
async function handlePOST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const limited = hit("filament", ownerIdOf(viewer) ?? clientIp(request));
  if (!limited.ok) return tooMany(limited.retryAfterSec);
  const parsed = Body.safeParse(await request.json().catch(() => null)), save = parsed.success ? parsed.data.save : undefined;
  if (!parsed.success || (save && !save.id && !save.material?.trim() && !save.colorName?.trim())) return NextResponse.json({ error: "재질이나 색 이름을 적어 주세요." }, { status: 400 });
  return NextResponse.json({ filaments: await saveOwned(ownerIdOf(viewer), save ? [save as FilamentInput] : [], parsed.data.remove ? [parsed.data.remove] : []) }, { headers: noStore });
}
export const GET = withViewerVault(handleGET);
export const POST = withViewerVault(handlePOST);
