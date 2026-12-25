import { NextRequest, NextResponse } from "next/server";
import { activeTurns, helperReadsDocs, helperStatus, latestHelperVersion, versionAtLeast } from "../../../../lib/helper-relay";
import { probeCompiler } from "../../../../lib/code-space/compiler";
import { getViewer, unauthorized } from "../../../../lib/viewer";
import { webAiStatus } from "../../../../lib/web-ai/status";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ online: false, model: null, version: null, account: null, models: [], coding: null, shape3d: null, path: "own", webAi: null, active: [], serverCompile: { available: false, cores: [] } });
  const helper = helperStatus(viewer.user.id);
  // path: 지금 말하면 누가 답하는가(helper·server·own). webAi: 웹 안의 AI의 켜짐과 남은 잔액.
  // serverCompile: 연결 앱 없이도 서버가 컴파일해 줄 수 있는가(올리기 카드가 길을 고를 때 본다). cores는 서버에 있는 보드 지원 파일
  const compiler = await probeCompiler().catch(() => null);
  const serverCompile = { available: !!compiler?.available, cores: compiler?.available ? (compiler.isolation === "test" ? ["*"] : compiler.cores) : [] };
  return NextResponse.json({ ...helper, serverCompile, ...(await webAiStatus(viewer.user.id, helper.online)), active: activeTurns(viewer.user.id), helperDocs: helperReadsDocs(helper.version), helperLatest: latestHelperVersion(), helperOutdated: helper.online && !versionAtLeast(helper.version, latestHelperVersion()) }, { headers: { "cache-control": "no-store" } });
}
