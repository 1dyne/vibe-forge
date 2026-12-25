import type { ExtStatus } from "../../../apps/web/lib/cart-protocol";

// 처음 설치하면 열리는 안내. 동의해야 조가 담기 시작한다. 확장 프로그램의 '옵션' 페이지이기도 하다.
const $ = (id: string) => document.getElementById(id)!;
const ui = (message: object): Promise<ExtStatus> => chrome.runtime.sendMessage({ kind: "ui", ...message });

function show(status: ExtStatus): void {
  document.body.dataset.ready = "1";
  $("done").hidden = !status.consent;
  ($("agree") as HTMLButtonElement).textContent = status.consent ? "동의함" : "동의";
  ($("agree") as HTMLButtonElement).disabled = status.consent;
  ($("later") as HTMLButtonElement).textContent = status.consent ? "동의 취소" : "나중에";
}
$("agree").addEventListener("click", async () => show(await ui({ type: "consent", value: true })));
$("later").addEventListener("click", async () => { const status = await ui({ type: "consent", value: false }); show(status); if (!status.consent) window.close(); });
void ui({ type: "status" }).then(show);
