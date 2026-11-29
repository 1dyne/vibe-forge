import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { claimCompile, compileJobPayload } from "../../../../../lib/firmware-flash";
import { helperSession, helperUnauthorized } from "../../../../../lib/helper-auth";
import { touchHelper } from "../../../../../lib/helper-relay";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Hello = z.object({ wait: z.boolean().default(true), arduinoCli: z.string().max(40).nullish() }).strict();

// 연결 앱이 "컴파일할 것 있나요?" 하고 묻는 자리. 대화 우체통(/api/helper/poll)과 따로 둔다:
// 대화 답을 만드는 동안에도 컴파일은 따로 돌 수 있어야 한다.
export async function POST(request: NextRequest) {
  const session = await helperSession(request);
  if (!session) return helperUnauthorized();
  const hello = Hello.safeParse(await request.json().catch(() => ({})));
  if (!hello.success) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  touchHelper(session.user.id);
  const job = await claimCompile(session.user.id, hello.data.wait ? undefined : 0);
  touchHelper(session.user.id);
  return NextResponse.json({ job: job ? compileJobPayload(job) : null });
}
