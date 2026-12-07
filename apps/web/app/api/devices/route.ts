import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { audit } from "../../../lib/audit";
import { KIND_INFO, NOTICE_KINDS } from "../../../lib/device/notify";
import { createDevice, DEVICE_SCOPES, kindsFor, listDevices, ownerOf } from "../../../lib/device/registry";
import { DEVICE_LIMITS, DeviceLimitError } from "../../../lib/device/store";
import { getProject } from "../../../lib/local-project-store";
import { hit, tooMany } from "../../../lib/rate-limit";
import { hasValidOrigin } from "../../../lib/request-security";
import { canAccess, getViewer, unauthorized, withViewerVault } from "../../../lib/viewer";

// 기기 등록(사람 화면). 열쇠는 만들 때 이 응답에서 한 번만 나가고 서버에는 해시만 남는다.
// AI 도구에는 이 자리가 없다: 기기를 만들고 열쇠를 보는 것은 사람만 한다.
const Create = z.object({
  name: z.string().trim().min(1).max(30),
  projectId: z.string().uuid().nullable(),
  muted: z.array(z.enum(NOTICE_KINDS)).max(NOTICE_KINDS.length).optional()
}).strict();

async function handleGET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const owner = ownerOf(viewer);
  if (!owner) return NextResponse.json({ error: "기기 기능을 쓸 수 없는 설정이에요." }, { status: 503 });
  const kinds = kindsFor(owner.ownerId).map((kind) => ({ kind, label: KIND_INFO[kind].label, help: KIND_INFO[kind].help, color: KIND_INFO[kind].color, icon: KIND_INFO[kind].icon }));
  return NextResponse.json({ devices: await listDevices(owner.ownerId), kinds, scopes: DEVICE_SCOPES, limits: DEVICE_LIMITS }, { headers: { "cache-control": "private, no-store" } });
}

async function handlePOST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const owner = ownerOf(viewer);
  if (!owner) return NextResponse.json({ error: "기기 기능을 쓸 수 없는 설정이에요." }, { status: 503 });
  const limited = hit("deviceManage", owner.ownerId);
  if (!limited.ok) return tooMany(limited.retryAfterSec);
  const parsed = Create.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "기기 이름을 1~30자로 적어 주세요." }, { status: 400 });
  const project = parsed.data.projectId ? await getProject(parsed.data.projectId) : null;
  if (parsed.data.projectId && (!project || !canAccess(viewer, project))) return NextResponse.json({ error: "프로젝트를 찾을 수 없습니다." }, { status: 404 });
  try {
    const made = await createDevice(owner, { name: parsed.data.name, projectId: project?.id ?? null, mutedKinds: parsed.data.muted, contract: project?.dataContract ?? null });
    await audit("device_created", viewer.kind === "user" ? { userId: viewer.user.id } : { note: "operator" });
    // token은 여기서만 나간다. 다시 볼 길은 없다(잃어버리면 끊고 새로 만든다).
    return NextResponse.json({ device: made.device, token: made.token }, { status: 201, headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    if (error instanceof DeviceLimitError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  }
}

export const GET = withViewerVault(handleGET);
export const POST = withViewerVault(handlePOST);
