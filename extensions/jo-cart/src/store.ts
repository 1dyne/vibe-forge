import { IDLE_STATE, CART_PROTOCOL, type CartJob, type CartRunState, type ExtStatus } from "../../../apps/web/lib/cart-protocol";
import { SHOPS } from "../../../apps/web/lib/cart-shops";

// 확장 프로그램이 기억하는 것 전부. chrome.storage.local 에만 두고 밖으로 보내지 않는다.
//   consent  처음 설치할 때의 동의
//   enabled  끄기 스위치
//   run      지금(또는 마지막으로) 담은 목록과 결과
export type RunRecord = { state: CartRunState; job: CartJob | null; tabId: number | null; attempts: number; /** 담을 목록을 보여 주는 확인 창 */ confirmWindowId?: number | null };
export const emptyRun = (): RunRecord => ({ state: { ...IDLE_STATE }, job: null, tabId: null, attempts: 0 });

export async function loadRun(): Promise<RunRecord> { return (await chrome.storage.local.get("run")).run ?? emptyRun(); }
export const saveRun = (run: RunRecord) => chrome.storage.local.set({ run });

export async function loadStatus(): Promise<ExtStatus> {
  const got = await chrome.storage.local.get(["consent", "enabled", "run"]);
  return {
    version: chrome.runtime.getManifest().version, protocol: CART_PROTOCOL,
    consent: got.consent === true, enabled: got.enabled !== false,
    shops: SHOPS.filter((s) => s.mode === "cart").map((s) => s.id),
    state: (got.run as RunRecord | undefined)?.state ?? { ...IDLE_STATE }
  };
}
