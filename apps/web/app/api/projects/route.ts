import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { creditOf } from "../../../lib/web-ai/credit-core";
import { usdKrwRate, usdToKrw } from "../../../lib/web-ai/pricing";
import { prefersWeb, webAiAllowed } from "../../../lib/web-ai/path";
import { ensureStartCredit } from "../../../lib/web-ai/credit";
import { accountById } from "../../../lib/users";
import { annotateProject, limits, listProjects, reorderProjects } from "../../../lib/local-project-store";
import { POWER_CARD, ensurePowerCard, powerUndecided } from "../../../lib/power-switch";
import { WAY_CARD, ensureSwCard, wayWanted } from "../../../lib/sw-brief";
import { saveCutTurns } from "../../../lib/turn-save";
import { hasValidOrigin } from "../../../lib/request-security";
import { getViewer, ownerIdOf, unauthorized, withViewerVault } from "../../../lib/viewer";

async function handleGET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  // 끊겨 끝난 턴이 하던 말을 먼저 대화에 남긴다. 새로 연 화면에서도 거기까지는 보인다 (lib/turn-save.ts)
  if (viewer.kind === "user") await saveCutTurns(viewer.user.id);
  // 이 규칙이 생기기 전에 조립을 시작한 프로젝트에도 전원 끄는 법을 묻는다. 한 번 물으면 카드가 남아 다시 적지 않는다 (lib/power-switch.ts)
  for (const p of await listProjects(ownerIdOf(viewer))) if (!p.board?.cards.some((c) => c.id === POWER_CARD) && powerUndecided(p)) await annotateProject(p.id, (x) => { ensurePowerCard(x); }).catch(() => null);
  // 앱 카드가 기다리는 프로젝트에도 어떻게 맡길지 묻는다 (lib/sw-brief.ts)
  for (const p of await listProjects(ownerIdOf(viewer))) if (wayWanted(p) && p.board?.cards.find((c) => c.id === WAY_CARD)?.turn !== "person") await annotateProject(p.id, (x) => { ensureSwCard(x); }).catch(() => null);
  let account = viewer.kind === "user" ? await accountById(viewer.user.id) : null;
  // 운영자가 나중에 웹 안의 AI를 켜 준 계정도 시작 한도를 한 번 받는다
  if (account && prefersWeb(account) && !account.credit?.startGrantedAt) { await ensureStartCredit(account.id); account = await accountById(account.id); }
  return NextResponse.json({
    projects: await listProjects(ownerIdOf(viewer)),
    viewer: viewer.kind === "operator" ? { kind: "operator" } : {
      kind: "user", name: viewer.user.name, webAi: webAiAllowed(viewer.user), projectLimit: limits.projectsPerUser(),
      // 둘러보기를 이미 본 계정인가(한 번만 보인다)
      tourSeen: !!account?.tourSeenAt,
      // 웹 안의 AI 잔액. 웹 안의 AI로 대화할 때만 줄어든다(커넥터·연결 앱으로 쓰면 줄지 않는다).
      credit: account ? { balanceUsd: creditOf(account).balanceUsd, balanceKrw: usdToKrw(creditOf(account).balanceUsd), usdKrw: usdKrwRate(), web: prefersWeb(account) } : null
    }
  });
}

// 프로젝트는 대화에서 만든다(create_project 도구: /api/helper/chat의 연결 앱·웹 안의 AI, 커넥터) 또는 온보딩(/api/me/seed).
// 여기에는 만드는 길이 없다.

// 끌어놓아 정한 목록 순서를 저장한다. 보낸 순서대로 0..n-1을 매긴다.
async function handlePATCH(request: NextRequest) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  const parsed = z.object({ order: z.array(z.string().max(60)).max(200) }).strict().safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "순서를 확인해주세요." }, { status: 400 });
  return NextResponse.json({ projects: await reorderProjects(ownerIdOf(viewer), parsed.data.order) });
}

export const GET = withViewerVault(handleGET);
export const PATCH = withViewerVault(handlePATCH);
