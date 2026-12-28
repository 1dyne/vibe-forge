import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";

// In-memory fixed-window limiter. Enough for one web replica; with more
// replicas, move the counters to a shared store (Redis/Postgres).
type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

// A talk venue puts many people behind one IP, so per-IP limits count only
// what an attacker needs many of: failed links, failed logins, sign-ups.
export const RATE_LIMITS = {
  login: { limit: 8, windowMs: 15 * 60_000 },
  signup: { limit: Number(process.env.RATE_SIGNUP_PER_IP_HOUR ?? 40), windowMs: 60 * 60_000 },
  linkFailure: { limit: 20, windowMs: 15 * 60_000 },
  mcp: { limit: 180, windowMs: 60_000 },
  oauthRegister: { limit: 30, windowMs: 60 * 60_000 },
  passwordIp: { limit: 30, windowMs: 15 * 60_000 },
  passwordEmail: { limit: 8, windowMs: 15 * 60_000 },
  mailIp: { limit: 20, windowMs: 60 * 60_000 },
  mailEmail: { limit: 4, windowMs: 60 * 60_000 },
  account: { limit: 10, windowMs: 60 * 60_000 },
  // 가진 필라멘트를 한 줄씩 적고 고친다(계정마다)
  filament: { limit: 200, windowMs: 10 * 60_000 },
  // 요금 화면: 한도 막대를 움직이거나 관심을 누를 때마다 온다. 계정마다 센다(같은 곳에서 여럿이 쓸 수 있다)
  plan: { limit: 60, windowMs: 10 * 60_000 },
  // 연결 앱: 컴퓨터 고르기, 화면에서 누르는 켜기·끄기·로그인(사람당)
  helperControl: { limit: 60, windowMs: 10 * 60_000 },
  // 그림으로 외형 만들기 시작(사람당), 건의 보내기(사람당)
  shape3d: { limit: 12, windowMs: 60 * 60_000 },
  suggest: { limit: 6, windowMs: 60 * 60_000 },
  // 기기 API (docs/DEVICE-API.md). 기기 하나당. 열쇠가 틀린 요청은 IP당.
  deviceRead: { limit: 60, windowMs: 60_000 },
  deviceStream: { limit: 12, windowMs: 60_000 },
  deviceData: { limit: 600, windowMs: 60_000 },
  deviceAuthFail: { limit: 20, windowMs: 15 * 60_000 },
  deviceManage: { limit: 30, windowMs: 60 * 60_000 }
} as const;

export function hit(kind: keyof typeof RATE_LIMITS, key: string, now = Date.now()): { ok: boolean; retryAfterSec: number } {
  const { limit, windowMs } = RATE_LIMITS[kind];
  const id = `${kind}:${key}`;
  let bucket = buckets.get(id);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + windowMs };
    buckets.set(id, bucket);
  }
  bucket.count += 1;
  if (buckets.size > 50_000) for (const [name, item] of buckets) if (item.resetAt <= now) buckets.delete(name);
  return { ok: bucket.count <= limit, retryAfterSec: Math.ceil((bucket.resetAt - now) / 1000) };
}

// True when this key already used up its window (does not count a hit).
export function exhausted(kind: keyof typeof RATE_LIMITS, key: string, now = Date.now()): boolean {
  const bucket = buckets.get(`${kind}:${key}`);
  return Boolean(bucket && bucket.resetAt > now && bucket.count >= RATE_LIMITS[kind].limit);
}

export function resetRateLimits() {
  buckets.clear();
}

// Railway's edge sets X-Real-IP; the first X-Forwarded-For entry can be
// supplied by the client, so the last one (added by the nearest proxy) is used.
export function clientIp(request: NextRequest): string {
  const real = request.headers.get("x-real-ip")?.trim();
  if (real) return real;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").map((part) => part.trim()).filter(Boolean);
  return forwarded?.at(-1) ?? "local";
}

export function tooMany(retryAfterSec: number, message = "요청이 너무 많아요. 잠시 후 다시 시도해주세요.") {
  return NextResponse.json({ error: message }, { status: 429, headers: { "retry-after": String(retryAfterSec) } });
}
