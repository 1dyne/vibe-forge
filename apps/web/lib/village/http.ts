import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { hasValidOrigin } from "../request-security";
import type { PublicUser } from "../users";
import type { Vault } from "../vault";
import { getViewer, unauthorized } from "../viewer";
import { VillageError } from "./errors";

// 마을 라우트의 공통 틀: 로그인한 참여자만(운영자 비밀번호 로그인은 마을에 이름이 없다), 바꾸는 요청은 같은 사이트에서 온 것만.
// 규칙에 걸린 요청(VillageError)과 모양이 틀린 입력은 사람이 읽을 말로 돌려준다.

export type Ctx<P> = { request: NextRequest; user: PublicUser; vault: Vault; params: P };
const noStore = { "cache-control": "no-store" };

export function villageRoute<P = Record<string, never>>(handler: (ctx: Ctx<P>) => Promise<unknown>) {
  return async (request: NextRequest, context: { params: Promise<P> }): Promise<Response> => {
    if (request.method !== "GET" && !hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
    const viewer = await getViewer(request);
    if (!viewer) return unauthorized();
    if (viewer.kind !== "user") return NextResponse.json({ error: "달그락 마을은 참여자 계정으로 들어와 주세요." }, { status: 403 });
    try {
      const out = await handler({ request, user: viewer.user, vault: viewer.vault, params: await context.params });
      if (out instanceof Response) return out;
      if (out === null) return NextResponse.json({ error: "찾을 수 없어요." }, { status: 404, headers: noStore });
      return NextResponse.json(out ?? { ok: true }, { headers: noStore });
    } catch (error) {
      if (error instanceof VillageError) return NextResponse.json({ error: error.message }, { status: error.status, headers: noStore });
      if (error instanceof ZodError) return NextResponse.json({ error: error.issues[0]?.message && /[가-힣]/.test(error.issues[0].message) ? error.issues[0].message : "적은 내용을 다시 확인해 주세요. 너무 길거나 빈 칸이 있어요." }, { status: 400, headers: noStore });
      throw error;
    }
  };
}
export const bodyOf = (request: NextRequest) => request.json().catch(() => null);
