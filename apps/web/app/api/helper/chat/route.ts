import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RelayError, enqueueJob, helperStatus } from "../../../../lib/helper-relay";
import { getProject, mutateProject } from "../../../../lib/local-project-store";
import { checkPhotos, photoProblemText } from "../../../../lib/photo-rules";
import { gateOpen, startBuild } from "../../../../lib/analysis";
import { pushActivity } from "../../../../lib/mcp-tools";
import { hit } from "../../../../lib/rate-limit";
import { hasValidOrigin, publicUrl } from "../../../../lib/request-security";
import { pathFor } from "../../../../lib/web-ai/path";
import { startServerTurn } from "../../../../lib/web-ai/server-turn";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";
// 웹 안의 AI가 답할 때는 응답을 돌려준 뒤에도 그 턴을 끝까지 돌린다(after). 조립 설명서는 몇 분 걸릴 수 있다.
export const maxDuration = 600;

const Body = z.object({ projectId: z.string().uuid().nullish(), text: z.string().trim().min(1).max(4000), channel: z.enum(["main", "chief", "hwlead", "hw", "sw", "me", "id"]).default("main"), model: z.string().min(1).max(80).nullish(), images: z.array(z.object({ name: z.string().max(300).default("사진"), dataUrl: z.string().max(12_000_000) }).strict()).max(12).optional(), retry: z.boolean().optional(), mode: z.enum(["work", "evaluate"]).default("work"), instruction: z.boolean().optional() }).strict();

// 화면(휴대폰이든 PC든)에서 한 말을 그 사람 컴퓨터의 연결 앱에게 넘긴다.
// AI 호출은 연결 앱이 그 사람의 ChatGPT 요금제로 하므로 여기서는 비용을 세지 않는다.
async function handlePOST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ error: "연결 앱 대화는 참여자 계정에서 쓸 수 있어요." }, { status: 403 });
  if (!hit("mcp", `helper-chat:${viewer.user.id}`).ok) return NextResponse.json({ error: "요청이 너무 많아요. 잠시 후 다시 시도해주세요." }, { status: 429 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const aboutPhotos = parsed.error.issues.some((issue) => issue.path[0] === "images");
    return NextResponse.json({ error: aboutPhotos ? "사진을 받지 못했어요. 사진은 한 번에 3장까지, JPG·PNG·WEBP·GIF로 보내 주세요." : "메시지는 4,000자 이내로 보내 주세요.", ...(aboutPhotos ? { code: "photo_rejected" } : {}) }, { status: 400 });
  }
  const input = parsed.data;
  // 사진은 형식·크기·장수를 하나씩 보고, 못 받는 사진이 있으면 말없이 빼지 않고 어느 사진이 왜 안 되는지 알린다.
  const photos = checkPhotos((input.images ?? []).map((image) => ({ name: image.name ?? "사진", dataUrl: image.dataUrl })));
  if (photos.rejected.length) return NextResponse.json({ error: `사진을 받지 못해서 보내지 않았어요.\n${photoProblemText(photos.rejected)}`, code: "photo_rejected", rejected: photos.rejected }, { status: 400 });
  let project = input.projectId ? await getProject(input.projectId) : null;
  if (input.projectId && (!project || !canAccess(viewer, project))) return notFound();
  // 누가 답하는가: 연결 앱이 켜져 있으면 연결 앱, 아니면 웹 안의 AI(켜져 있을 때), 둘 다 아니면 연결을 안내한다.
  const path = pathFor(viewer.user, helperStatus(viewer.user.id).online);
  if (path === "own") return NextResponse.json({ error: "컴퓨터의 달그락 연결 앱이 꺼져 있어요. 연결 앱을 켜면 여기서 바로 대화할 수 있어요.", code: "offline" }, { status: 409 });
  const images = photos.ok;
  try {
    // 말을 먼저 기록하고 넘긴다. 연결 앱은 일을 받을 때 기록을 함께 읽는다.
    // 다시 보내기: 방금 기록한 같은 말이 끝자락에 있으면 한 번 더 적지 않는다.
    // 맨 끝만 보면 안 된다. 답이 기록된 뒤에 받기만 끊긴 경우에는 그 답이 맨 끝이고, 내 말은 그 앞에 있다.
    const recorded = (text: string) => !!input.retry && project!.messages.filter((m) => (m.channel ?? "main") === input.channel).slice(-4).some((m) => m.role === "user" && m.text === text);
    if (project && !recorded(images.length ? `${input.text}\n\n(사진 ${images.length}장을 함께 보냈어요)` : input.text)) project = await mutateProject(project.id, (p) => { p.messages.push({ id: randomUUID(), role: "user", channel: input.channel, text: images.length ? `${input.text}\n\n(사진 ${images.length}장을 함께 보냈어요)` : input.text, createdAt: new Date().toISOString() }); });
    // '조립 설명서 받기'는 사람이 "묻지 않고 끝까지 만들어 달라"고 누른 단추다. 빌드 시작으로 인정한다(분석은 그 턴이 먼저 저장한다).
    if (project && input.instruction && !gateOpen(project)) project = await mutateProject(project.id, (p) => { if (!startBuild(p, "instruction").already) pushActivity(p, { source: "person", title: "조립 설명서 받기를 눌러 빌드를 시작했어요" }); });
    if (path === "server") {
      const started = await startServerTurn({ user: viewer.user, vault: viewer.vault, project, channel: input.channel, text: input.text, images, mode: input.mode ?? "work", instruction: !!input.instruction, dashboardUrl: publicUrl(request, "/").toString() });
      if ("status" in started) return NextResponse.json({ error: started.error, code: started.code, balanceUsd: started.balanceUsd, project }, { status: started.status });
      return NextResponse.json({ jobId: started.job.id, project, path });
    }
    const job = enqueueJob({ userId: viewer.user.id, projectId: project?.id ?? null, channel: input.channel, text: input.text, model: input.model ?? null, images });
    return NextResponse.json({ jobId: job.id, project });
  } catch (error) {
    if (error instanceof RelayError) return NextResponse.json({ error: error.message, code: error.code }, { status: 409 });
    throw error;
  }
}

export const POST = withViewerVault(handlePOST);
