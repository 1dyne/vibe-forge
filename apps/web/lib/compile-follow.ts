import { fromBase64 } from "./base64";

// 컴파일 일 하나를 끝까지 따라가는 화면 쪽 코드. 올리기 카드가 쓴다.
// 처음 한 번은 보드 도구를 내려받느라 10분이 넘을 수 있어서, 물어본 횟수가 아니라 시간으로 끊는다
// (예전에는 80번만 물어서, 소식이 자주 오면 설치가 끝나기도 전에 '시간 초과'가 됐다). 서버가 먼저 멈추면 그 말을 보인다.
export const FOLLOW_LIMIT_MS = 65 * 60_000;
export type CompiledImage = { name: string; offset: number; data: Uint8Array };
export type Followed = { ok: true; images: CompiledImage[]; version: string | null } | { ok: false; error: string };

export async function followCompile(jobId: string, onStatus: (text: string) => void, get: (url: string) => Promise<{ ok: boolean; body: any }> = async (url) => { const r = await fetch(url, { cache: "no-store" }).catch(() => null); return { ok: !!r?.ok, body: await r?.json().catch(() => null) }; }): Promise<Followed> {
  let from = 0, missed = 0;
  const until = Date.now() + FOLLOW_LIMIT_MS;
  while (Date.now() < until) {
    const s = await get(`/api/helper/compile/${jobId}?from=${from}`);
    if (!s.ok || !s.body) {
      // 잠깐 끊긴 것이면 다시 묻는다(컴파일은 서버에서 계속 돈다)
      if (s.body?.error || ++missed > 5) return { ok: false, error: s.body?.error ?? "진행을 읽지 못했어요." };
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    missed = 0; from = s.body.next;
    const text = s.body.events.at(-1)?.text; if (text) onStatus(text);
    if (!s.body.result) continue;
    if (!s.body.result.ok) { const p = s.body.result.problems?.[0]; return { ok: false, error: [p?.plain ?? "코드에 고칠 곳이 있어요.", p?.line ? "" : p?.next].filter(Boolean).join(" ") }; }
    const b = await get(`/api/helper/compile/${jobId}/binary`);
    if (!b.ok || !b.body) return { ok: false, error: b.body?.error ?? "파일을 받지 못했어요." };
    return { ok: true, version: s.body.result.version ?? null, images: b.body.images.map((im: { name: string; offset: number; base64: string }) => ({ name: im.name, offset: im.offset, data: fromBase64(im.base64) })) };
  }
  return { ok: false, error: "시간 초과. 다시 눌러 주세요." };
}
