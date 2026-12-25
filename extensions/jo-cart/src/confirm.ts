import type { CartJob, ExtStatus } from "../../../apps/web/lib/cart-protocol";
import { shopOf } from "../../../apps/web/lib/cart-shops";

// 확인 창: 달그락이 보낸 담을 목록을 먼저 보여 주고, 사람이 여기서 '담기'를 눌러야 조가 움직인다.
// 이 페이지는 확장 프로그램의 것이라 달그락 화면이나 가게 페이지의 스크립트가 누를 수 없다.
const $ = (id: string) => document.getElementById(id)!;
const ui = (message: object): Promise<ExtStatus> => chrome.runtime.sendMessage({ kind: "ui", ...message });
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: Array<Node | string> = []) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };

async function show(): Promise<void> {
  const run = (await chrome.storage.local.get("run")).run as { job?: CartJob | null; state?: { phase: string; jobId: string | null } } | undefined;
  const job = run?.state?.phase === "confirm" ? run.job : null;
  document.body.dataset.ready = "1";
  if (!job) { window.close(); return; }
  $("title").textContent = `${job.shopName}에 ${job.items.length}개 담을까요?`;
  const rows = $("rows");
  rows.replaceChildren();
  for (const item of job.items) {
    const match = shopOf(item.url);
    // 누구에게서 사는지(판매자)와 어느 주소인지를 이름 아래에 보인다
    const where = [match?.seller, match?.host].filter(Boolean).join(" · ");
    rows.append(el("li", {}, [
      el("span", { className: "name", title: item.url }, [el("b", { textContent: item.name }), el("small", { textContent: item.title && item.title !== item.name ? ` ${item.title}` : "" }), el("em", { textContent: where })]),
      el("span", { className: "chip", textContent: `${item.qty}개` })
    ]));
  }
  ($("go") as HTMLButtonElement).onclick = async () => { await ui({ type: "approve", jobId: job.id }); window.close(); };
  ($("no") as HTMLButtonElement).onclick = async () => { await ui({ type: "reject" }); window.close(); };
}
chrome.storage.onChanged.addListener((_c, area) => { if (area === "local") void show(); });
void show();
