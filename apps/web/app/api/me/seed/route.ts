import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { claimSeed } from "../../../../lib/find/claim-seed";
import { hasValidOrigin } from "../../../../lib/request-security";
import { getViewer, unauthorized, withViewerVault } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";
const Body = z.object({ seed: z.string().min(10).max(4000) }).strict();

// 가입한 사람이 온보딩에서 스케치한 아이디어를 자기 대장간으로 가져온다(lib/find/claim-seed.ts).
// 이메일 가입은 가입할 때 이미 옮겨 두므로, 여기로는 구글 가입처럼 가입 뒤에 쪽지를 들고 오는 길이 온다.
async function handlePOST(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ error: "참여자 계정에서만 쓸 수 있어요." }, { status: 403 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  const claimed = parsed.success ? await claimSeed(viewer.user.id, parsed.data.seed) : null;
  if (!claimed) return NextResponse.json({ error: "가져올 아이디어를 찾지 못했어요. 대화창에 다시 적어 주세요." }, { status: 400 });
  return NextResponse.json(claimed);
}

export const POST = withViewerVault(handlePOST);
