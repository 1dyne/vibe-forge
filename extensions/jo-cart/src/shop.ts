import type { CartItem } from "../../../apps/web/lib/cart-protocol";
import { adapterFor } from "./adapters";
import type { PageTools, StepResult } from "./adapters/types";

// 가게 페이지에서 도는 손. 일꾼이 시킬 때만 움직이고, 그 전에는 페이지를 읽지 않는다.
// 무엇을 찾아 누르는지는 adapters/<가게>.ts 에 있다.

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const page: PageTools = {
  doc: document, wait,
  until: async (probe, timeoutMs, everyMs = 400) => {
    for (const end = Date.now() + timeoutMs; ; await wait(everyMs)) {
      const found = probe();
      if (found) return found;
      if (Date.now() >= end) return null;
    }
  }
};

let working = false;
chrome.runtime.onMessage.addListener((message: { kind?: string; item?: CartItem }, sender, reply) => {
  if (sender.id !== chrome.runtime.id || sender.tab) return;
  if (message.kind === "ping") { reply({ ok: true, url: location.href }); return; }
  if (message.kind !== "add" || !message.item) return;
  const adapter = adapterFor(location.href);
  if (!adapter) { reply({ outcome: "failed", reason: "상품 페이지 아님" } satisfies StepResult); return; }
  if (working) { reply({ outcome: "failed", reason: "이미 담는 중" } satisfies StepResult); return; }
  working = true;
  adapter.addToCart(page, message.item)
    .catch((): StepResult => ({ outcome: "failed", reason: "페이지 오류" }))
    .then((result) => { working = false; reply(result); });
  return true;
});
