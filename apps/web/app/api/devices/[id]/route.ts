import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "../../../../lib/audit";
import { NOTICE_KINDS } from "../../../../lib/device/notify";
import { ownerOf, revokeDevice, updateDevice } from "../../../../lib/device/registry";
import { hasValidOrigin } from "../../../../lib/request-security";
import { getViewer, unauthorized, withViewerVault } from "../../../../lib/viewer";

const Patch = z.object({ name: z.string().trim().min(1).max(30).optional(), kinds: z.record(z.enum(NOTICE_KINDS), z.boolean()).optional() }).strict();
const gone = () => NextResponse.json({ error: "기기를 찾을 수 없어요." }, { status: 404 });

// 이름·알림 종류 바꾸기
async function handlePATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  const owner = viewer ? ownerOf(viewer) : null;
  if (!viewer || !owner) return unauthorized();
  const parsed = Patch.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "입력을 확인해 주세요." }, { status: 400 });
  const device = await updateDevice((await context.params).id, owner.ownerId, parsed.data);
  return device ? NextResponse.json({ device }) : gone();
}

// 끊기(폐기): 그 열쇠는 바로 쓸 수 없게 된다. 되돌릴 수 없다.
async function handleDELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  const owner = viewer ? ownerOf(viewer) : null;
  if (!viewer || !owner) return unauthorized();
  const device = await revokeDevice((await context.params).id, owner.ownerId);
  if (!device) return gone();
  await audit("device_revoked", viewer.kind === "user" ? { userId: viewer.user.id } : { note: "operator" });
  return NextResponse.json({ device });
}

export const PATCH = withViewerVault(handlePATCH);
export const DELETE = withViewerVault(handleDELETE);
