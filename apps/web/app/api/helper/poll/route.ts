import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { helperSession, helperUnauthorized } from "../../../../lib/helper-auth";
import { keyOf, recallChoice, takeWish } from "../../../../lib/helper-home";
import { type HelperJob, HELPER_FEATURES, claimJob, helperLanes, isLead, leadDevice, pollWait, syncRunning, takeSays, touchHelper, withSays } from "../../../../lib/helper-relay";
import { getProject } from "../../../../lib/local-project-store";
import { withVault } from "../../../../lib/vault";
import { Shape3dHello } from "../../../../lib/shape3d-schema";
import { dispatchForUser, teamNow } from "../../../../lib/dispatcher";
import { saveCutTurns } from "../../../../lib/turn-save";
import { laneFields, talkedHistory } from "../../../../lib/crew";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// 이 컴퓨터의 이름과 상태(lib/helper-home.ts). 이름은 화면에 글자로만 보인다. 줄바꿈과 보이지 않는 글자는 뺀다
const Home = z.object({ id: z.string().regex(/^[0-9a-f-]{36}$/), name: z.string().max(80).transform((s) => s.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim().slice(0, 40) || "이름 없는 컴퓨터"), autostart: z.boolean(), ai: z.enum(["ok", "login", "missing"]), installed: z.boolean(), ais: z.object({ chatgpt: z.enum(["ok", "login"]), claude: z.enum(["ok", "login", "missing", "installing", "failed"]) }).strict().optional(), bye: z.literal(true).optional() }).strict();
const Hello = z.object({ model: z.string().max(80).nullish(), version: z.string().max(40).nullish(), account: z.string().max(120).nullish(), models: z.array(z.object({ slug: z.string().min(1).max(80), name: z.string().max(80) }).strict()).max(40).optional(), coding: z.enum(["on", "off", "ask"]).nullish(), shape3d: Shape3dHello.nullish(), state: z.enum(["ok", "login", "updating"]).nullish(), wait: z.boolean().default(true), device: z.object({ id: z.string().min(8).max(64), startedAt: z.number().int().nonnegative().nullish(), label: z.string().max(60).nullish() }).strict().nullish(), lanes: z.object({ background: z.number().int().min(0).max(4), running: z.array(z.string().max(80)).max(12), say: z.literal(true).optional() }).strict().nullish(), home: Home.nullish() }).strict();
const HISTORY = 24;

// 연결 앱이 "나 켜져 있어요, 할 일 있나요?" 하고 묻는 자리. 할 일이 없으면 25초쯤
// 붙들고 있다가 빈손으로 돌려보내고, 연결 앱은 바로 다시 묻는다.
export async function POST(request: NextRequest) {
  const session = await helperSession(request);
  if (!session) return helperUnauthorized();
  const hello = Hello.safeParse(await request.json().catch(() => ({})));
  if (!hello.success) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  // 연결 앱이 여러 대면 가장 나중에 켠 쪽이 일을 맡는다(lib/helper-relay.ts의 leadDevice). 기기를 알리지 않는 옛 연결 앱은 한 대로 본다.
  const { device: told, wait, lanes, home, ...info } = hello.data;
  const device = told ?? { id: "legacy", startedAt: 0, label: null };
  const behind = lanes?.background ?? 0; // 여러 일을 함께 하는 연결 앱인가. 0이면 옛 연결 앱처럼 한 번에 하나만 준다
  recallChoice(session.user.id, session.user.helperHome);
  touchHelper(session.user.id, { ...info, lanes: behind } as Parameters<typeof touchHelper>[1], { ...device, lanes: behind > 0, say: !!lanes?.say, greeting: !told && !wait, home });
  if (home?.bye) return NextResponse.json({ job: null, account: session.user.name, features: HELPER_FEATURES }); // 끄는 중이다. 일을 건네지 않는다
  // 사람이 화면에서 누른 일. 이름만 건넨다. 부탁을 아는 연결 앱에게만, 맡은 쪽이 아니어도 건넨다(그 컴퓨터를 끄는 것 등)
  const wished = () => { const wish = home ? takeWish(session.user.id, keyOf(device.id, home)) : null; const says = takeSays(session.user.id, device.id); return { ...(wish ? { wish } : {}), ...(says.length ? { says } : {}) }; };
  const hold = wait ? pollWait(session.user.id, device.id) : 0;
  if (lanes) syncRunning(session.user.id, device.id, lanes.running);
  await withVault(session.vault, () => saveCutTurns(session.user.id)).catch(() => null);
  if (!isLead(session.user.id, device.id)) {
    // 이름표 없는 인사는 붙들지 않고 바로 돌려보낸다. 새 연결 앱의 첫 인사가 그렇다(받는 기능을 알아야 이름표를 싣는다).
    // 붙들면, 다시 켜진 연결 앱이 방금 꺼진 자기 옛 프로세스를 '맡은 쪽'으로 보고 25초 동안 일을 받지 못한다.
    const idle = await claimJob(session.user.id, told ? hold : 0, device.id, behind);
    touchHelper(session.user.id, {}, device);
    if (!idle) return NextResponse.json({ job: null, account: session.user.name, features: HELPER_FEATURES, standby: isLead(session.user.id, device.id) ? null : { lead: leadDevice(session.user.id)?.label ?? null }, ...wished() });
    return jobResponse(idle, session, !told && !wait);
  }
  // 연결 앱이 한가하면, 자동 진행을 켠 프로젝트의 다음 일을 대장이 넘긴다.
  await withVault(session.vault, () => dispatchForUser(session.user.id)).catch(() => null);
  const job = await claimJob(session.user.id, hold, device.id, behind);
  touchHelper(session.user.id, {}, device);
  if (!job) return NextResponse.json({ job: null, account: session.user.name, features: HELPER_FEATURES, ...wished() });
  return jobResponse(job, session, !told && !wait);
}

/** greeting: 여러 일을 하는 연결 앱의 첫 인사(이름표도 기다림도 없다)로 받아 가는 일. 켜자마자 물은 말도 '지금 상황'을 싣고 가게 한다. 옛 연결 앱은 늘 기다리는 인사를 한다 */
async function jobResponse(job: HelperJob, session: NonNullable<Awaited<ReturnType<typeof helperSession>>>, greeting = false) {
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
  const said = withSays(job);
  const history = talkedHistory((owned?.messages ?? []).filter((m) => !said.ids.includes(m.id)), job, HISTORY).map((m) => ({ role: m.role, agent: m.agent ?? null, text: m.text.slice(0, 4000) }));
  // 여러 일을 함께 하는 연결 앱에게만: 뒤에서 도는 일인지, 사람의 말이면 지금 상황 한 장(도구 없이 바로 답하게)
  let together = {};
  if (owned && (greeting || helperLanes(session.user.id))) {
    // 이미 이 연결 앱의 몫이 된 말이다. 상황을 추리지 못했다고 요청을 실패시키면 사람의 말이 사라진다: 그때는 상황 없이 넘긴다(get_project로 읽는다)
    try { together = laneFields(owned, job, teamNow(session.user.id, owned.id)); }
    catch (error) { console.error("lane brief failed", error instanceof Error ? error.message : "unknown"); if (job.talk) together = { direct: true }; else if (job.background) together = { background: true, ...(job.card ? { card: job.card } : {}) }; }
  }
  return NextResponse.json({ job: { id: job.id, projectId: owned?.id ?? null, projectName: owned?.name ?? null, channel: job.channel, text: said.text, model: job.model, images: said.images, ...(job.docs?.length ? { docs: job.docs } : {}), history, ...together, ...(owned?.references?.length ? { links: owned.references.map((r) => r.url).slice(0, 12) } : {}), features: HELPER_FEATURES }, features: HELPER_FEATURES });
}
