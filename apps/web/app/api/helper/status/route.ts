import { NextRequest, NextResponse } from "next/server";
import { activeTurns, helperReadsDocs, helperStatus, latestHelperVersion, versionAtLeast } from "../../../../lib/helper-relay";
import { helperLinkedAt } from "../../../../lib/oauth";
import { getViewer, unauthorized } from "../../../../lib/viewer";
import { webAiStatus } from "../../../../lib/web-ai/status";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const viewer = await getViewer(request);
  if (!viewer) return unauthorized();
  if (viewer.kind !== "user") return NextResponse.json({ online: false, model: null, version: null, account: null, models: [], coding: null, shape3d: null, path: "own", webAi: null, active: [] });
  const helper = helperStatus(viewer.user.id);
  // path: 지금 말하면 누가 답하는가(helper·server·own). webAi: 웹 안의 AI의 켜짐과 남은 잔액.
  return NextResponse.json({ ...helper, ...(await webAiStatus(viewer.user.id, helper.online)), linkedAt: await helperLinkedAt(viewer.user.id), active: activeTurns(viewer.user.id), helperDocs: helperReadsDocs(helper.version), helperLatest: latestHelperVersion(), helperOutdated: helper.online && !versionAtLeast(helper.version, latestHelperVersion()) }, { headers: { "cache-control": "no-store" } });
}
