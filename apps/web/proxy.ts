import { NextRequest, NextResponse } from "next/server";
import { sessionSecretFrom, userTokenFrom, verifySession } from "./lib/session";
import { publicUrl } from "./lib/request-security";
import { DOWNLOAD_PATH, setupLogin } from "./lib/helper-setup";
import { villageClosedPath } from "./lib/find/village-open";

const publicPaths = new Set([DOWNLOAD_PATH, "/login", "/landing", "/hi", "/find", "/join", "/terms", "/privacy", "/api/link", "/u", "/auth/verify", "/auth/reset", "/api/mcp", "/oauth/authorize", "/api/session", "/api/health", "/characters/idle.png", "/characters/thinking_1.png", "/characters/thinking_2.png", "/manifest.webmanifest", "/llms.txt", "/robots.txt", "/sitemap.xml", "/icon.png", "/apple-icon.png"]);
// The install prompt fetches the manifest and icons before anyone logs in.
// /api/mcp/ authenticates with the participant token in its path; /u/<token>
// is the older dashboard link form (new links use /u#<token>).
// /api/helper/ 는 도우미가 OAuth 토큰으로 오는 자리다. 쿠키 관문 대신 각 라우트가 직접 확인한다
// (도우미 자리는 Bearer 토큰, 화면 자리는 로그인 세션).
// /api/device/v1/ 는 만든 기기가 기기 열쇠(Bearer dgk_…)로 오는 자리다. 각 라우트가 직접 확인한다(lib/device/http.ts).
// 달그락 그림은 가입 전 소개 화면에서도 보여야 한다.
// /vendor/three/ 는 작동 목업의 격리된 틀이 읽는 three.js다. 틀은 출처가 없어 로그인 쿠키를 보내지 못한다(공개 라이브러리 파일뿐이다).
const publicPrefixes = ["/vendor/three/", "/assets/human/", "/hi/", "/api/hi/", "/characters/", "/landing/", "/api/helper/", "/api/device/v1/", "/icons/", "/demo/", "/api/mcp/", "/u/", "/.well-known/", "/api/oauth/", "/api/auth/", "/find/", "/f/", "/api/find/"];
// 온보딩 전용 도메인(쉼표로 여러 개). 이 도메인의 첫 화면은 바로 도깨비불 찾기(/find)다.
const landingHosts = () => (process.env.FIND_HOSTS ?? "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  // www.<대표 도메인>은 대표 도메인으로 보낸다. 로그인 쿠키와 요청 출처 검사(APP_BASE_URL)가 한 주소여야 해서.
  const base = process.env.APP_BASE_URL ? new URL(process.env.APP_BASE_URL) : null;
  if (base && host === `www.${base.hostname}`) return NextResponse.redirect(new URL(`${pathname}${request.nextUrl.search}`, base.origin), 308);
  // 로그인한 사람에게는 온보딩을 다시 보여 주지 않는다: 첫 화면은 자기 대장간이다.
  const signedIn = (value: string | undefined) => userTokenFrom(value) !== null || sessionSecretFrom(value) !== null;
  if (pathname === "/" && landingHosts().includes(host) && !signedIn(request.cookies.get("dalgeurak_session")?.value)) {
    const url = request.nextUrl.clone();
    url.pathname = "/find";
    return NextResponse.rewrite(url);
  }
  if (pathname === "/start") return NextResponse.redirect(publicUrl(request, "/find"), 308);
  // 달그락 마을은 준비 중: 마을 주소는 안내 화면을 보여 준다(운영자는 그대로 들어가 손볼 수 있다).
  if (villageClosedPath(pathname) && !(await verifySession(request.cookies.get("dalgeurak_session")?.value, process.env.SESSION_SECRET))) {
    const url = request.nextUrl.clone(); url.pathname = "/find/soon"; url.search = "";
    return NextResponse.rewrite(url);
  }
  if (publicPaths.has(pathname) || publicPrefixes.some((prefix) => pathname.startsWith(prefix))) return NextResponse.next();
  // 설치한 뒤에 여는 주소(/?setup=…)는 로그인하지 않았으면 소개 화면이 아니라 로그인으로 간다. 로그인하면 마법사가 이어진다.
  const setup = pathname === "/" ? request.nextUrl.searchParams.get("setup") : null;
  if (!process.env.APP_PASSWORD || !process.env.SESSION_SECRET) {
    if (setup) return NextResponse.redirect(publicUrl(request, setupLogin(setup)));
    if (pathname === "/") { const url = request.nextUrl.clone(); url.pathname = "/landing"; return NextResponse.rewrite(url); }
    if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "로그인 설정이 필요합니다." }, { status: 503 });
    return NextResponse.redirect(publicUrl(request, "/login?setup=required"));
  }
  // Participant cookies are checked against the stored token hash by each route.
  const cookie = request.cookies.get("dalgeurak_session")?.value;
  const valid = userTokenFrom(cookie) !== null || sessionSecretFrom(cookie) !== null || await verifySession(cookie, process.env.SESSION_SECRET);
  if (valid) return NextResponse.next();
  if (setup) return NextResponse.redirect(publicUrl(request, setupLogin(setup)));
  // 로그인하지 않은 사람의 대표 주소 첫 화면은 설명형 소개(무엇을 넣으면 무엇이 나오는지)다.
  if (pathname === "/") { const url = request.nextUrl.clone(); url.pathname = "/landing"; return NextResponse.rewrite(url); }
  if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "다시 로그인해주세요." }, { status: 401 });
  return NextResponse.redirect(publicUrl(request, "/login"));
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
