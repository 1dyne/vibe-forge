import type { NextRequest } from "next/server";
import { deviceGate, deviceJson, intParam } from "../../../../../lib/device/http";
import { readNotices } from "../../../../../lib/device/registry";
import { eventHead } from "../../../../../lib/device/store";

// 기기가 주기적으로 묻는 자리 (docs/DEVICE-API.md).
// 새 알림이 없으면 If-None-Match로 304를 받는다(본문 없음). 건수·크기는 작은 기기 메모리에 맞게 자른다.
export async function GET(request: NextRequest) {
  const session = await deviceGate(request, "deviceRead");
  if (session instanceof Response) return session;
  const query = request.nextUrl.searchParams;
  const after = intParam(query.get("after"));
  const head = await eventHead(session.device.id, session.device.readSeq);
  const etag = `"n${head.last}-r${session.device.readSeq}-a${after ?? "r"}-${query.get("limit") ?? ""}-${query.get("max_bytes") ?? ""}-${query.get("fmt") ?? ""}"`;
  const cache = { etag, "cache-control": "private, no-cache" };
  if (request.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers: cache });
  const page = await readNotices(session, { after, limit: intParam(query.get("limit")), maxBytes: intParam(query.get("max_bytes")) });
  if (query.get("fmt") === "text") {
    // JSON을 읽기 버거운 보드용: 탭으로 나눈 한 줄에 알림 하나
    const flat = (text: string) => text.replace(/[\t\r\n]/g, " ");
    const lines = [`#next=${page.next} unread=${page.unread} more=${page.more ? 1 : 0}`, ...page.items.map((n) => [n.seq, n.k, n.lv, n.c, n.i, n.at, flat(n.t), flat(n.p)].join("\t"))];
    return new Response(`${lines.join("\n")}\n`, { headers: { "content-type": "text/plain; charset=utf-8", ...cache } });
  }
  return deviceJson(page, 200, cache);
}
