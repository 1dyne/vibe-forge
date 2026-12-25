import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { helperSession, helperUnauthorized } from "../../../../lib/helper-auth";
import { type HelperJob, HELPER_FEATURES, claimJob, isLead, leadDevice, touchHelper } from "../../../../lib/helper-relay";
import { getProject } from "../../../../lib/local-project-store";
import { withVault } from "../../../../lib/vault";
import { Shape3dHello } from "../../../../lib/shape3d-schema";
import { dispatchForUser } from "../../../../lib/dispatcher";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Hello = z.object({ model: z.string().max(80).nullish(), version: z.string().max(40).nullish(), account: z.string().max(120).nullish(), models: z.array(z.object({ slug: z.string().min(1).max(80), name: z.string().max(80) }).strict()).max(40).optional(), coding: z.enum(["on", "off", "ask"]).nullish(), shape3d: Shape3dHello.nullish(), state: z.enum(["ok", "login", "updating"]).nullish(), wait: z.boolean().default(true), device: z.object({ id: z.string().min(8).max(64), startedAt: z.number().int().nonnegative().nullish(), label: z.string().max(60).nullish() }).strict().nullish() }).strict();
const HISTORY = 24;

// 연결 앱이 "나 켜져 있어요, 할 일 있나요?" 하고 묻는 자리. 할 일이 없으면 25초쯤
// 붙들고 있다가 빈손으로 돌려보내고, 연결 앱은 바로 다시 묻는다.
export async function POST(request: NextRequest) {
  const session = await helperSession(request);
  if (!session) return helperUnauthorized();
  const hello = Hello.safeParse(await request.json().catch(() => ({})));
  if (!hello.success) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  // 연결 앱이 여러 대면 가장 나중에 켠 쪽이 일을 맡는다(lib/helper-relay.ts의 leadDevice). 기기를 알리지 않는 옛 연결 앱은 한 대로 본다.
  const { device: told, wait, ...info } = hello.data;
  const device = told ?? { id: "legacy", startedAt: 0, label: null };
  touchHelper(session.user.id, info as Parameters<typeof touchHelper>[1], device);
  if (!isLead(session.user.id, device.id)) {
    // 이름표 없는 인사는 붙들지 않고 바로 돌려보낸다. 새 연결 앱의 첫 인사가 그렇다(받는 기능을 알아야 이름표를 싣는다).
    // 붙들면, 다시 켜진 연결 앱이 방금 꺼진 자기 옛 프로세스를 '맡은 쪽'으로 보고 25초 동안 일을 받지 못한다.
    const idle = await claimJob(session.user.id, wait && told ? undefined : 0, device.id);
    touchHelper(session.user.id, {}, device);
    if (!idle) return NextResponse.json({ job: null, account: session.user.name, features: HELPER_FEATURES, standby: isLead(session.user.id, device.id) ? null : { lead: leadDevice(session.user.id)?.label ?? null } });
    return jobResponse(idle, session);
  }
  // 연결 앱이 한가하면, 자동 진행을 켠 프로젝트의 다음 일을 대장이 넘긴다.
  await withVault(session.vault, () => dispatchForUser(session.user.id)).catch(() => null);
  const job = await claimJob(session.user.id, wait ? undefined : 0, device.id);
  touchHelper(session.user.id, {}, device);
  if (!job) return NextResponse.json({ job: null, account: session.user.name, features: HELPER_FEATURES });
  return jobResponse(job, session);
}

async function jobResponse(job: HelperJob, session: NonNullable<Awaited<ReturnType<typeof helperSession>>>) {
  const project = job.projectId ? await withVault(session.vault, () => getProject(job.projectId!)) : null;
  const owned = project && project.ownerId === session.user.id ? project : null;
  // 그림으로 외형 만들기 일(docs/SHAPE3D.md). 그림은 여기서 한 번 건네고 서버 메모리에서 지운다. 저장하지 않는다.
  if (job.shape3d) {
    const { image, options } = job.shape3d;
    const body = { job: { kind: "shape3d", id: job.id, jobId: job.id, projectId: owned?.id ?? null, projectName: owned?.name ?? null, image: { ...image }, options, features: HELPER_FEATURES }, features: HELPER_FEATURES };
    job.shape3d.image = { ...image, base64: "" };
    return NextResponse.json(body, { headers: { "cache-control": "no-store" } });
  }
  // 지금 넘기는 말은 job.text로 따로 가므로 기록에서는 뺀다. 맨 끝만 보면 안 된다:
  // 다시 보내기라 그 말을 새로 적지 않았다면, 끊긴 턴의 답이 그 뒤에 적혀 있을 수 있다.
  // 그 답도 이번 턴의 것이므로 같이 뺀다. 그보다 앞에 있는 같은 말은 지난 대화이니 남긴다.
  const said = (owned?.messages ?? []).filter((m) => (m.channel ?? "main") === job.channel);
  const asked = said.findLastIndex((m) => m.role === "user" && (m.text === job.text || (job.redoOf != null && m.text === job.redoOf)));
  const past = asked >= 0 && asked >= said.length - 2 ? said.slice(0, asked) : said;
  const history = past.slice(-HISTORY).map((m) => ({ role: m.role, agent: m.agent ?? null, text: m.text.slice(0, 4000) }));
  return NextResponse.json({ job: { id: job.id, projectId: owned?.id ?? null, projectName: owned?.name ?? null, channel: job.channel, text: job.text, model: job.model, images: job.images, ...(job.docs?.length ? { docs: job.docs } : {}), history, ...(owned?.references?.length ? { links: owned.references.map((r) => r.url).slice(0, 12) } : {}), features: HELPER_FEATURES }, features: HELPER_FEATURES });
}
