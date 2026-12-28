import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { CREW_ROOMS, sayToCrew, type CrewRoomId } from "../../../../lib/crew-say";
import { RelayError, helperSeesPhotos, helperStatus, type HelperImage } from "../../../../lib/helper-relay";
import { getProject } from "../../../../lib/local-project-store";
import { checkPhotos, photoProblemText } from "../../../../lib/photo-rules";
import { hit } from "../../../../lib/rate-limit";
import { hasValidOrigin } from "../../../../lib/request-security";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../lib/viewer";
import { pathFor } from "../../../../lib/web-ai/path";

export const dynamic = "force-dynamic";
const Photo = z.object({ name: z.string().max(300), dataUrl: z.string().max(12_000_000) }).strict();
const Body = z.object({ projectId: z.string().uuid(), agent: z.enum(CREW_ROOMS), text: z.string().trim().max(4000), image: Photo.optional(), thumb: z.object({ name: z.string().max(300), dataUrl: z.string().max(90_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/) }).strict().optional().catch(undefined) }).strict();

// 하위 달그락의 채팅에서 사람이 직접 하는 말 (lib/crew-say.ts)
async function handlePOST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ error: "참여자 계정에서 쓸 수 있어요." }, { status: 403 });
  if (!hit("mcp", `helper-chat:${viewer.user.id}`).ok) return NextResponse.json({ error: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요." }, { status: 429 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.text && !parsed.data.image)) return NextResponse.json({ error: "메시지는 4,000자 이내로 보내 주세요." }, { status: 400 });
  const input = parsed.data, project = await getProject(input.projectId);
  if (!project || !canAccess(viewer, project)) return notFound();
  const helper = helperStatus(viewer.user.id);
  if (pathFor(viewer.user, helper.online) !== "helper") return NextResponse.json({ error: helper.online ? "지금은 달그락 AI를 골라 두었어요. 내 AI로 바꾸면 여기서 말할 수 있어요." : "컴퓨터의 달그락 연결 앱이 꺼져 있어요. 켜면 여기서 바로 말할 수 있어요.", code: "offline" }, { status: 409 });
  const photos = checkPhotos(input.image ? [{ name: input.image.name ?? "사진", dataUrl: input.image.dataUrl ?? "" }] : []);
  if (photos.rejected.length) return NextResponse.json({ error: photoProblemText(photos.rejected), code: "photo_rejected" }, { status: 400 });
  if (photos.ok.length && !helperSeesPhotos(helper.version)) return NextResponse.json({ error: "연결 앱이 옛 버전이라 사진을 넘기지 못해요. 연결 앱을 새로 켜 주세요.", code: "helper_outdated" }, { status: 409 });
  try {
    const sent = await sayToCrew({ userId: viewer.user.id, project, agent: input.agent as CrewRoomId, text: input.text ?? "", images: photos.ok as HelperImage[], thumbs: photos.ok.length && input.thumb ? [input.thumb as { name: string; dataUrl: string }] : [] });
    return NextResponse.json({ jobId: sent.jobId, id: sent.id, read: sent.read, project: sent.project });
  } catch (error) {
    if (error instanceof RelayError) return NextResponse.json({ error: error.message, code: error.code }, { status: 409 });
    throw error;
  }
}
export const POST = withViewerVault(handlePOST);
