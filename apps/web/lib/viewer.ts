import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { openSession } from "./auth-store";
import { readSession, sessionSecretFrom, userTokenFrom } from "./session";
import { findUserByToken, getActiveUser, type PublicUser } from "./users";
import { vaultFor, withVault, type Vault } from "./vault";
import type { LocalProject } from "./project-types";

// Who is looking: the operator (password login) sees only the projects made
// with that login, never a participant's; a participant sees only their own.
// A participant arrives with either their old secret link ("link") or an
// email/Google session ("session"); both carry the key to their records.
export type Viewer =
  | { kind: "operator" }
  | { kind: "user"; user: PublicUser; vault: Vault; via: "link"; token: string }
  | { kind: "user"; user: PublicUser; vault: Vault; via: "session"; sessionSecret: string };

export const SESSION_COOKIE = "dalgeurak_session";

export async function viewerFromCookie(cookie: string | undefined): Promise<Viewer | null> {
  const token = userTokenFrom(cookie);
  if (token) {
    const user = await findUserByToken(token);
    return user ? { kind: "user", user, vault: vaultFor(token, user.id), via: "link", token } : null;
  }
  const secret = sessionSecretFrom(cookie);
  if (secret) {
    const session = await openSession(secret);
    const user = session ? await getActiveUser(session.userId) : null;
    return session && user ? { kind: "user", user, vault: { ownerId: user.id, key: session.dataKey }, via: "session", sessionSecret: secret } : null;
  }
  return (await readSession(cookie, process.env.SESSION_SECRET)) ? { kind: "operator" } : null;
}

export async function getViewer(request: NextRequest): Promise<Viewer | null> {
  return viewerFromCookie(request.cookies.get(SESSION_COOKIE)?.value);
}

// Wraps a route handler so the store can open the signed-in participant's
// sealed records for this request, and only theirs. Operator requests and
// anonymous requests run with no key.
export function withViewerVault<A extends unknown[]>(handler: (request: NextRequest, ...rest: A) => Promise<Response>) {
  return async (request: NextRequest, ...rest: A): Promise<Response> => {
    const viewer = await getViewer(request);
    return withVault(viewer?.kind === "user" ? viewer.vault : null, () => handler(request, ...rest));
  };
}

export function ownerIdOf(viewer: Viewer): string | null {
  return viewer.kind === "user" ? viewer.user.id : null;
}

export function canAccess(viewer: Viewer, project: Pick<LocalProject, "ownerId"> | null | undefined): boolean {
  if (!project) return false;
  return viewer.kind === "operator" ? !project.ownerId : project.ownerId === viewer.user.id;
}

// 예전 "웹 안의 AI" 경로(정해진 형식의 답 한 번: /api/projects POST, messages, workflow plan, build·evaluate·repair).
// 참여자의 웹 안의 AI는 이제 도구 고리(lib/web-ai, /api/helper/chat)로만 가고 잔액에서 빠진다.
// 예전 경로는 잔액을 거치지 않으므로 운영자(자기 키)에게만 남긴다.
export function canUseWebAi(viewer: Viewer): boolean {
  return viewer.kind === "operator";
}

export const unauthorized = () => NextResponse.json({ error: "다시 로그인해주세요." }, { status: 401 });
export const notFound = () => NextResponse.json({ error: "프로젝트를 찾을 수 없습니다." }, { status: 404 });
export const webAiDenied = () => NextResponse.json({ error: "이 요청은 이제 쓰지 않는 길이에요. 대화는 화면 아래의 입력칸에서 해 주세요. 달그락 AI나 내 AI가 같은 도구로 설계를 이어 가요." }, { status: 403 });
