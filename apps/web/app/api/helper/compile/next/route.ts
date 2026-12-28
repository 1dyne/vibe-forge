import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { claimCompile, compileJobPayload, portWanted } from "../../../../../lib/firmware-flash";
import { helperSession, helperUnauthorized } from "../../../../../lib/helper-auth";
import { touchHelper } from "../../../../../lib/helper-relay";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Hello = z.object({ wait: z.boolean().default(true), arduinoCli: z.string().max(40).nullish(), /** 이 연결 앱의 이름표(대화 인사의 device와 같다). 두 대가 켜져 있으면 맡은 컴퓨터만 일을 받는다 */ device: z.object({ id: z.string().min(8).max(64), startedAt: z.number().int().nonnegative().nullish(), label: z.string().max(60).nullish() }).strict().nullish() }).strict();

// 연결 앱이 "컴파일할 것 있나요?" 하고 묻는 자리. 대화 우체통(/api/helper/poll)과 따로 둔다:
// 대화 답을 만드는 동안에도 컴파일은 따로 돌 수 있어야 한다.
export async function POST(request: NextRequest) {
  const session = await helperSession(request);
  if (!session) return helperUnauthorized();
  const hello = Hello.safeParse(await request.json().catch(() => ({})));
  if (!hello.success) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  // 이름표를 함께 적어 둔다: 대화 턴을 하느라 인사를 못 하는 동안에도 맡은 컴퓨터가 바뀌지 않는다
  const device = hello.data.device ?? undefined;
  touchHelper(session.user.id, {}, device);
  const job = await claimCompile(session.user.id, hello.data.wait ? undefined : 0, device?.id ?? null);
  touchHelper(session.user.id, {}, device);
  // 화면이 보드를 쓰려고 하면 그동안 연결 앱이 시리얼 포트를 놓게 한다(이름표를 보내는 새 연결 앱에게만)
  const portBusyMs = device ? portWanted(session.user.id) : 0;
  return NextResponse.json({ job: job ? compileJobPayload(job) : null, ...(portBusyMs ? { portBusyMs } : {}) });
}
