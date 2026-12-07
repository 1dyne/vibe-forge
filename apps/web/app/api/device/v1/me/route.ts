import type { NextRequest } from "next/server";
import { INGEST_LIMITS } from "../../../../../lib/device/data";
import { deviceGate, deviceJson } from "../../../../../lib/device/http";
import { DEVICE_SCOPES, publicDevice, READ_LIMITS } from "../../../../../lib/device/registry";
import { eventHead } from "../../../../../lib/device/store";

// 열쇠가 맞는지, 이 열쇠로 무엇을 할 수 있는지 확인하는 자리. 프로젝트 내용·계정 정보는 주지 않는다.
export async function GET(request: NextRequest) {
  const session = await deviceGate(request, "deviceRead");
  if (session instanceof Response) return session;
  const device = publicDevice(session.device);
  const head = await eventHead(session.device.id, session.device.readSeq);
  return deviceJson({
    name: device.name, scopes: device.projectId ? DEVICE_SCOPES : [DEVICE_SCOPES[0]], canSendData: !!device.projectId && device.hasContract,
    read: session.device.readSeq, last: head.last, unread: head.unread, kinds: device.kinds,
    limits: { items: READ_LIMITS.maxItems, bytes: READ_LIMITS.maxBytes, linesPerPost: INGEST_LIMITS.linesPerPost, bytesPerPost: INGEST_LIMITS.bytesPerPost }
  });
}
