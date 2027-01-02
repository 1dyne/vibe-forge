import { setupLeft, type SetupSeen } from "../lib/helper-setup";
import { isHandheld } from "./terminal-parts";

// 설치한 뒤 달그락 화면에 들어온 사람에게 마법사를 남은 자리에서 열어 준다. 주소의 뜻은 lib/helper-setup.ts.
//
// 바탕화면의 '달그락 대장간'(0.9.3 전에는 '달그락')은 0.9.2부터 /?setup=auto를 연다. 옛 연결 앱은 아무 표시 없이 첫 화면("/")을 여니, 표시가 없어도 한 번은 본다:
// 연결 앱은 켜져 있는데 연결된 AI가 하나도 없으면 'AI 고르기'를 연다. 컴퓨터마다 한 번뿐이다(닫은 사람에게 또 띄우지 않는다).

const TRIES = 5, WAIT_MS = 2000, ASKED = "setup-asked";
const asked = (key: string) => { try { if (localStorage.getItem(ASKED) === key) return true; localStorage.setItem(ASKED, key); return false; } catch { return true; } };

type Status = SetupSeen & { computer?: { key: string; online: boolean; ais?: SetupSeen["ais"] } | null };
const look = (): Promise<Status | null> => fetch("/api/helper/status", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

export async function arriveSetup(query: URLSearchParams, open: (how: "new" | "resume") => void): Promise<void> {
  const setup = query.get("setup");
  if (setup && setup !== "auto") { open(setup === "ai" ? "resume" : "new"); return; }
  if (!setup && ([...query.keys()].length > 0 || isHandheld())) return;
  for (let i = 0; i < TRIES; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
    const s = await look();
    if (!s) continue;
    const ais = s.computer?.online ? s.computer.ais ?? null : null;
    const left = setupLeft({ ...s, ais });
    if (left === null) continue; // 막 켜지는 중일 수 있다
    if (setup ? left : left && ais && !asked(s.computer!.key)) open("resume");
    return;
  }
}
