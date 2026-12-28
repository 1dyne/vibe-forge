import { NextRequest, NextResponse } from "next/server";
import { activeTurns, helperLanes, helperPlaces, openTurns, helperReadsDocs, helperSeen, helperStatus, latestHelperVersion, versionAtLeast } from "../../../../lib/helper-relay";
import { recallChoice } from "../../../../lib/helper-home";
import { helperLink } from "../../../../lib/helper-link";
import { helperLinkedAt, helperUsedAt } from "../../../../lib/oauth";
import { probeCompiler } from "../../../../lib/code-space/compiler";
import { getViewer, unauthorized } from "../../../../lib/viewer";
import { webAiStatus } from "../../../../lib/web-ai/status";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ online: false, model: null, version: null, account: null, models: [], coding: null, shape3d: null, path: "own", webAi: null, active: [], link: "none", linkedAt: null, serverCompile: { available: false, cores: [] } });
  recallChoice(viewer.user.id, viewer.user.helperHome);
  const helper = helperStatus(viewer.user.id);
  // path: 지금 말하면 누가 답하는가(helper·server·own). webAi: 웹 안의 AI의 켜짐과 남은 잔액.
  // serverCompile: 연결 앱 없이도 서버가 컴파일해 줄 수 있는가(올리기 카드가 길을 고를 때 본다). cores는 서버에 있는 보드 지원 파일
  const compiler = await probeCompiler().catch(() => null);
  const serverCompile = { available: !!compiler?.available, cores: compiler?.available ? (compiler.isolation === "test" ? ["*"] : compiler.cores) : [] };
  // link: 연결 앱의 상태 한 가지(연결됨·다시 연결 중·업데이트 중·로그인 필요·꺼짐). linkedAt: 연결 앱이 이 계정에 마지막으로 로그인한 때(설치 마법사가 본다)
  const [linkedAt, grantUsedAt] = await Promise.all([helperLinkedAt(viewer.user.id), helperUsedAt(viewer.user.id)]).catch(() => [null, null]);
  const link = helperLink({ online: helper.online, ...helperSeen(viewer.user.id), linkedAt, grantUsedAt });
  return NextResponse.json({ ...helper, ...helperPlaces(viewer.user.id), link, linkedAt, serverCompile, ...(await webAiStatus(viewer.user.id, helper.online)), active: activeTurns(viewer.user.id), ...openTurns(viewer.user.id), lanes: helperLanes(viewer.user.id), helperDocs: helperReadsDocs(helper.version), helperLatest: latestHelperVersion(), helperOutdated: helper.online && !versionAtLeast(helper.version, latestHelperVersion()) }, { headers: { "cache-control": "no-store" } });
}
