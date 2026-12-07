import type { NextRequest } from "next/server";
import { clientIp, exhausted, hit, RATE_LIMITS } from "../rate-limit";
import { authDevice, touchDevice, type DeviceSession } from "./registry";

// 기기 API가 함께 쓰는 관문과 스트림(SSE).
// 기기 요청은 쿠키 관문(proxy.ts)을 거치지 않고 여기서 열쇠를 확인한다. 응답은 작은 기기가 읽을 수 있게 짧게 쓴다.

export const deviceJson = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers } });

const tooMany = (retryAfterSec: number) => deviceJson({ error: "too_many_requests", retryAfterSec }, 429, { "retry-after": String(retryAfterSec) });

/** 열쇠 확인 → 횟수 제한 → 마지막 접속 시각. 통과하지 못하면 그 응답을 돌려준다 */
export async function deviceGate(request: NextRequest, kind: "deviceRead" | "deviceStream" | "deviceData"): Promise<DeviceSession | Response> {
  const ip = clientIp(request);
  if (exhausted("deviceAuthFail", ip)) return tooMany(Math.ceil(RATE_LIMITS.deviceAuthFail.windowMs / 1000));
  const session = await authDevice(request.headers.get("authorization"));
  if (!session) {
    hit("deviceAuthFail", ip);
    return deviceJson({ error: "unauthorized" }, 401, { "www-authenticate": "Bearer" });
  }
  const limited = hit(kind, session.device.id);
  if (!limited.ok) return tooMany(limited.retryAfterSec);
  await touchDevice(session.device);
  return session;
}

export const intParam = (value: string | null): number | undefined => (value !== null && /^\d{1,15}$/.test(value) ? Number(value) : undefined);

export const SSE = { pollMs: 2000, heartbeatMs: 15_000, maxMs: 270_000 } as const;

/**
 * 저장소를 주기적으로 읽어 흘려보내는 SSE. 서버가 여러 대여도 저장소가 기준이라 어느 서버에 붙어도 같은 것을 받는다.
 * 연결은 maxMs 뒤에 서버가 닫는다(클라이언트는 Last-Event-ID로 다시 붙는다). 프록시가 끊지 않게 주석 줄을 보낸다.
 */
export function sseResponse(request: NextRequest, poll: () => Promise<Array<{ id: number; event: string; data: unknown }>>, options: { pollMs?: number; maxMs?: number; onClose?: () => void } = {}): Response {
  const encoder = new TextEncoder();
  const pollMs = options.pollMs ?? SSE.pollMs, maxMs = options.maxMs ?? SSE.maxMs;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  let release = () => { options.onClose?.(); release = () => {}; };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const started = Date.now();
      let beat = started;
      const finish = () => { if (closed) return; closed = true; if (timer) clearTimeout(timer); release(); try { controller.close(); } catch { /* 이미 닫힘 */ } };
      const send = (text: string) => { if (closed) return; try { controller.enqueue(encoder.encode(text)); } catch { finish(); } };
      request.signal.addEventListener("abort", finish);
      send("retry: 3000\n\n");
      const tick = async () => {
        if (closed) return;
        try {
          for (const item of await poll()) send(`id: ${item.id}\nevent: ${item.event}\ndata: ${JSON.stringify(item.data)}\n\n`);
        } catch { send("event: error\ndata: {}\n\n"); finish(); return; }
        const now = Date.now();
        if (now - beat >= SSE.heartbeatMs) { send(": hb\n\n"); beat = now; }
        if (now - started >= maxMs) { send("event: bye\ndata: {}\n\n"); finish(); return; }
        timer = setTimeout(() => void tick(), pollMs);
      };
      void tick();
    },
    cancel() { closed = true; if (timer) clearTimeout(timer); release(); }
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", "x-accel-buffering": "no" } });
}

// 기기 하나가 스트림을 여러 개 물고 있지 못하게 한다(이 서버 안에서만 센다)
const held = new Map<string, number>();
export function holdStream(key: string, max = 2): (() => void) | null {
  const count = held.get(key) ?? 0;
  if (count >= max) return null;
  held.set(key, count + 1);
  let released = false;
  return () => { if (released) return; released = true; const left = (held.get(key) ?? 1) - 1; if (left <= 0) held.delete(key); else held.set(key, left); };
}
