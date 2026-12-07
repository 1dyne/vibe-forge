import type { NextRequest } from "next/server";
import { deviceGate, deviceJson, holdStream, intParam, sseResponse } from "../../../../../../lib/device/http";
import { readNotices } from "../../../../../../lib/device/registry";

// 오래 물고 있는 길(SSE). 리눅스 미니컴퓨터처럼 연결을 오래 둘 수 있는 기기용이다.
// 서버는 저장소를 2초마다 읽어 새 알림을 흘려보내고, 4분 30초 뒤에 닫는다. 다시 붙을 때 Last-Event-ID 뒤부터 이어진다.
export async function GET(request: NextRequest) {
  const session = await deviceGate(request, "deviceStream");
  if (session instanceof Response) return session;
  const release = holdStream(session.device.id);
  if (!release) return deviceJson({ error: "too_many_streams" }, 429, { "retry-after": "30" });
  let after = intParam(request.headers.get("last-event-id")) ?? intParam(request.nextUrl.searchParams.get("after")) ?? session.device.readSeq;
  return sseResponse(request, async () => {
    const page = await readNotices(session, { after, limit: 10, maxBytes: 4096 });
    after = page.next;
    return page.items.map((item) => ({ id: item.seq, event: "notice", data: item }));
  }, { onClose: release });
}
