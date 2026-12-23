import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { IdeaSchema } from "../../../../lib/find/api-schema";
import { allow, clientKey } from "../../../../lib/find/rate-limit";
import { findSimilar } from "../../../../lib/find/search";
import { hasValidOrigin } from "../../../../lib/request-security";

const Body = z.object({ idea: IdeaSchema }).strict();

// 비슷한 작품 찾기. 적은 글은 찾는 데만 쓰고 저장하지 않는다. AI를 부르지 않아 비용이 없다.
export async function POST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  if (!allow("find-search", clientKey(request), 120)) return NextResponse.json({ error: "잠깐 쉬었다가 다시 눌러 주세요." }, { status: 429 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "두 글자 이상 적어 주세요." }, { status: 400 });
  return NextResponse.json(findSimilar(parsed.data.idea as string));
}
