import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { RelayError, carriedNote, enqueueJob, helperReadsDocs, helperSeesPhotos, helperStatus, photosForTurn } from "../../../../lib/helper-relay";
import { getProject, mutateProject } from "../../../../lib/local-project-store";
import { MAX_PHOTOS, checkPhotos, photoProblemText } from "../../../../lib/photo-rules";
import { attachText, attachTotalProblem, checkDocs, checkTextFiles, fileProblemText, sentNote } from "../../../../lib/attach-rules";
import { LIVE_NOTE, VOICE_NOTE } from "../../../../lib/voice-talk";
import { holdDesign } from "../../../../lib/web-ai/design-queue";
import { ideaBuildingDone } from "../../../../lib/analysis";
import { pushActivity } from "../../../../lib/mcp-tools";
import { notePersonText } from "../../../../lib/known";
import { hit } from "../../../../lib/rate-limit";
import { hasValidOrigin, publicUrl } from "../../../../lib/request-security";
import { pathFor } from "../../../../lib/web-ai/path";
import { startServerTurn } from "../../../../lib/web-ai/server-turn";
import { canAccess, getViewer, notFound, unauthorized, withViewerVault } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";
// 웹 안의 AI가 답할 때는 응답을 돌려준 뒤에도 그 턴을 끝까지 돌린다(after). 조립 설명서는 몇 분 걸릴 수 있다.
export const maxDuration = 600;

const Body = z.object({ projectId: z.string().uuid().nullish(), text: z.string().trim().min(1).max(4000), button: z.boolean().optional(), /** 음성 대화로 한 말. 소리로 듣기 좋게 답하라는 안내를 AI에게만 붙인다 */ voice: z.boolean().optional(), /** 만들기 화면의 실시간 대화에서 한 말 */ live: z.boolean().optional(), channel: z.enum(["main", "chief", "hwlead", "hw", "sw", "me", "id"]).default("main"), model: z.string().min(1).max(80).nullish(), thumbs: z.array(z.object({ name: z.string().max(300).default("사진"), dataUrl: z.string().max(90_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/) }).strict()).max(24).optional().catch(undefined), images: z.array(z.object({ name: z.string().max(300).default("사진"), dataUrl: z.string().max(12_000_000) }).strict()).max(24).optional(), files: z.array(z.object({ name: z.string().max(300).default("파일"), text: z.string().max(200_000) }).strict()).max(16).optional(), docs: z.array(z.object({ name: z.string().max(300).default("문서"), dataUrl: z.string().max(15_000_000) }).strict()).max(8).optional(), retry: z.boolean().optional(), regenerate: z.boolean().optional(), mode: z.enum(["work", "evaluate"]).default("work"), instruction: z.boolean().optional(), research: z.boolean().optional() }).strict();

const REFUSED_KEEPS_DRAFT = new Set(["credit_short", "credit_exhausted", "user_limit", "spend_cap", "spend_wait", "web_ai_unavailable"]);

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
    if (parsed.error.issues.some((issue) => issue.path[0] === "files" || issue.path[0] === "docs")) return NextResponse.json({ error: "붙인 파일을 받지 못했어요. 파일이 너무 크거나 많아요. 필요한 부분만 붙여 주세요.", code: "file_rejected" }, { status: 400 });
    const aboutPhotos = parsed.error.issues.some((issue) => issue.path[0] === "images");
    return NextResponse.json({ error: aboutPhotos ? `사진을 받지 못했어요. 사진은 한 번에 ${MAX_PHOTOS}장까지, JPG·PNG·WEBP·GIF로 보내 주세요.` : "메시지는 4,000자 이내로 보내 주세요.", ...(aboutPhotos ? { code: "photo_rejected" } : {}) }, { status: 400 });
  }
  const input = parsed.data;
  // 다시 응답 받기는 붙인 것 없이, 기록에 있는 마지막 내 말로 한다
  if (input.regenerate && ((input.images?.length ?? 0) || (input.files?.length ?? 0) || (input.docs?.length ?? 0))) return NextResponse.json({ error: "다시 응답 받기에는 파일을 붙일 수 없어요." }, { status: 400 });
  // 사진은 형식·크기·장수를 하나씩 보고, 못 받는 사진이 있으면 말없이 빼지 않고 어느 사진이 왜 안 되는지 알린다.
  const photos = checkPhotos((input.images ?? []).map((image) => ({ name: image.name ?? "사진", dataUrl: image.dataUrl })));
  if (photos.rejected.length) return NextResponse.json({ error: `사진을 받지 못해서 보내지 않았어요.\n${photoProblemText(photos.rejected)}`, code: "photo_rejected", rejected: photos.rejected }, { status: 400 });
  // 붙인 파일도 같다: 못 받는 파일이 있으면 보내지 않고 어느 파일이 왜 안 되는지 알린다.
  const files = checkTextFiles(input.files ?? []);
  const docs = checkDocs(input.docs ?? []);
  if (files.rejected.length || docs.rejected.length) return NextResponse.json({ error: `붙인 파일을 받지 못해서 보내지 않았어요.\n${fileProblemText([...files.rejected, ...docs.rejected])}`, code: "file_rejected" }, { status: 400 });
  const tooBig = attachTotalProblem([...photos.ok, ...docs.ok]);
  if (tooBig) return NextResponse.json({ error: tooBig, code: "file_rejected" }, { status: 400 });
  let project = input.projectId ? await getProject(input.projectId) : null;
  if (input.projectId && (!project || !canAccess(viewer, project))) return notFound();
  // 누가 답하는가: 사람이 달그락 AI를 골라 두었으면 웹 안의 AI, 아니면 연결 앱이 켜져 있으면 연결 앱, 아니면 웹 안의 AI(켜져 있을 때), 둘 다 아니면 연결을 안내한다.
  const path = pathFor(viewer.user, helperStatus(viewer.user.id).online);
  if (path === "own") return NextResponse.json({ error: "컴퓨터의 달그락 연결 앱이 꺼져 있어요. 연결 앱을 켜면 여기서 바로 대화할 수 있어요.", code: "offline" }, { status: 409 });
  // 옛 연결 앱(0.6.1 전)은 사진을 AI에 넘기지 않고 버린다. 보낸 줄 알았는데 달그락이 못 보는 일이 없게, 보내기 전에 막고 고치는 법을 알린다.
  if (path !== "server" && photos.ok.length && !helperSeesPhotos(helperStatus(viewer.user.id).version)) return NextResponse.json({ error: `컴퓨터에 켜져 있는 연결 앱이 옛 버전(${helperStatus(viewer.user.id).version ?? "알 수 없음"})이라 사진을 달그락에게 넘기지 못해요. 보내지 않았어요.\n컴퓨터에서 연결 앱 창을 닫고 다시 켜 주세요. 다시 켜도 옛 버전이면 npx github:1dyne/dalgrak-helper#main 으로 켜 주세요.`, code: "helper_outdated" }, { status: 409 });
  // PDF는 웹 안의 AI와, PDF를 받을 줄 아는 연결 앱(0.6.1부터)이 읽는다. 그보다 옛 연결 앱은 문서 자리를 몰라 말없이 버리므로 막는다.
  if (path !== "server" && docs.ok.length && !helperReadsDocs(helperStatus(viewer.user.id).version)) return NextResponse.json({ error: `붙인 파일을 받지 못해서 보내지 않았어요.\n${fileProblemText(docs.ok.map((d) => ({ name: d.name, problem: "pdf_path" as const })))}`, code: "file_rejected" }, { status: 400 });
  // 이번 말에 사진이 없으면, 같은 대장간에서 방금(한 시간 안) 붙인 사진을 함께 보낸다 (lib/helper-relay.ts photosForTurn)
  const turnPhotos = photosForTurn(viewer.user.id, project?.id ?? null, input.channel, photos.ok);
  const images = turnPhotos.images;
  const aloud = `${input.voice ? VOICE_NOTE : ""}${input.live ? LIVE_NOTE : ""}`;
  const again = turnPhotos.carriedOver ? carriedNote(images.length) : "";
  // 다시 응답 받기: 이 대장간에서 내가 마지막으로 한 말을 다시 보낸다. 새로 적지 않고, 그 말의 답을 새 답으로 바꾼다.
  if (input.regenerate) {
    const mine = project?.messages.filter((m) => (m.channel ?? "main") === input.channel && m.role === "user").at(-1);
    if (!mine) return NextResponse.json({ error: "다시 답을 받을 말이 없어요.", code: "nothing_to_redo" }, { status: 400 });
    input.text = mine.text;
    input.retry = true;
  }
  const saidText = input.regenerate ? input.text : `${input.text}${sentNote(photos.ok.length, [...files.ok, ...docs.ok].map((f) => f.name))}`;
  // 보낸 사진은 작은 그림으로 대화에 남긴다(화면이 줄여 보낸 것. 원본은 저장하지 않는다). 받은 사진 장수를 넘기지 않는다.
  const shown = input.regenerate ? [] : (input.thumbs ?? []).slice(0, photos.ok.length);
  try {
    // 말을 먼저 기록하고 넘긴다. 연결 앱은 일을 받을 때 기록을 함께 읽는다.
    // 다시 보내기: 방금 기록한 같은 말이 끝자락에 있으면 한 번 더 적지 않는다.
    // 맨 끝만 보면 안 된다. 답이 기록된 뒤에 받기만 끊긴 경우에는 그 답이 맨 끝이고, 내 말은 그 앞에 있다.
    const recorded = (text: string) => !!input.retry && project!.messages.filter((m) => (m.channel ?? "main") === input.channel).slice(-4).some((m) => m.role === "user" && m.text === text);
    const saidId = randomUUID();
    const wrote = !!project && !recorded(saidText);
    if (project && wrote) project = await mutateProject(project.id, (p) => { p.messages.push({ id: saidId, role: "user", channel: input.channel, text: saidText, createdAt: new Date().toISOString(), ...(input.button ? { button: true } : {}), ...(shown.length ? { attachments: shown } : {}) });
      // 되묻지 않기: 사람의 말에서 맡긴 것("어림으로", "알아서 정해 주세요")과 링크를 읽어 적고, 그걸로 답이 된 질문 카드를 닫는다 (lib/known.ts)
      notePersonText(p, input.text, randomUUID, new Date().toISOString());
    });
    // '조립 설명서 받기'도 분석을 먼저 보여 준다. 아직 사람이 '설계 받기'를 누르지 않았으면 이 턴은 아이디어 분석만 만들고,
    // 사람이 분석을 보고 설계 받기를 누른 뒤에 다시 눌러야 조립 설명서를 만든다. 이 단추가 설계 받기를 대신하지 않는다.
    // 화면은 아이디어 정리가 끝난 뒤에만 이 단추를 보인다(lib/suggest.ts wantsInstruction). 서버도 같은 규칙으로 본다:
    // 분석이 없거나 설계 받기 전이면, 단추로 온 요청이라도 조립 설명서를 만들지 않는다.
    const analysisFirst = !!(project && input.instruction && !ideaBuildingDone(project));
    const instruction = !!input.instruction && !analysisFirst;
    // 답이 놓일 자리: 방금 적은 그 말, 다시 보내기면 기록에 있는 같은 말
    const askId = wrote ? saidId : project?.messages.filter((m) => (m.channel ?? "main") === input.channel && m.role === "user" && m.text === saidText).at(-1)?.id ?? null;
    if (path === "server") {
      const started = await startServerTurn({ askId, user: viewer.user, vault: viewer.vault, project, channel: input.channel, text: input.text, attach: `${attachText(files.ok)}${again}${aloud}`, docs: docs.ok, images, redoOf: input.retry ? saidText : null, mode: input.mode ?? "work", instruction, analysisFirst, researchConsent: !!input.research && !!input.button, dashboardUrl: publicUrl(request, "/").toString() });
      if ("status" in started) {
        // 설계 받기가 줄을 섰다: 누른 것은 대화에 남기고(누른 것 한 줄), 서버가 자리가 나면 스스로 시작한다. 화면은 프로젝트의 줄 선 상태를 보인다.
        if (started.queued && project) {
          holdDesign(project.id, { user: viewer.user, vault: viewer.vault, dashboardUrl: publicUrl(request, "/").toString() });
          return NextResponse.json({ queued: true, project: (await getProject(project.id)) ?? project, ahead: started.ahead ?? 0 }, { status: 202 });
        }
        // 잔액·한도 때문에 시작하지 못한 말은 대화에 남기지 않는다. 화면이 입력창에 초안으로 돌려 둔다(같은 말이 답 없이 쌓이지 않게).
        if (project && wrote && REFUSED_KEEPS_DRAFT.has(started.code)) project = await mutateProject(project.id, (p) => { p.messages = p.messages.filter((m) => m.id !== saidId); });
        // 설계 받기가 시작하지 못하면 서버가 '이어서 설계'로 남긴다. 화면이 그 상태를 바로 받게 다시 읽어 준다.
        if (project && instruction) project = (await getProject(project.id)) ?? project;
        return NextResponse.json({ error: started.error, code: started.code, balanceUsd: started.balanceUsd, project, ...(started.retryAfterSec ? { retryAfterSec: started.retryAfterSec, ahead: started.ahead ?? 0 } : {}) }, { status: started.status });
      }
      return NextResponse.json({ jobId: started.job.id, askId, project, path, analysisFirst });
    }
    const job = enqueueJob({ userId: viewer.user.id, projectId: project?.id ?? null, channel: input.channel, text: `${input.text}${attachText(files.ok)}${again}${aloud}`, model: input.model ?? null, images, docs: docs.ok, redoOf: input.retry ? saidText : null, askId });
    return NextResponse.json({ jobId: job.id, askId, project });
  } catch (error) {
    if (error instanceof RelayError) return NextResponse.json({ error: error.message, code: error.code }, { status: 409 });
    throw error;
  }
}

export const POST = withViewerVault(handlePOST);
