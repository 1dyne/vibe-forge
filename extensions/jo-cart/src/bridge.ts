import { EXT, PAGE, type ExtMessage, type PageMessage } from "../../../apps/web/lib/cart-protocol";

// 달그락 화면과 확장 프로그램 사이의 다리. 달그락 주소에서만 돈다(manifest 의 content_scripts).
// 페이지의 내용은 읽지 않는다. 화면이 보낸 '조 장바구니' 메시지만 일꾼에게 넘기고, 진행 상황을 돌려준다.

const post = (message: ExtMessage | null | undefined) => { if (message && message.from === EXT) window.postMessage(message, location.origin); };
const send = async (msg: PageMessage) => { try { post(await chrome.runtime.sendMessage({ kind: "page", msg })); } catch { /* 확장 프로그램이 새로 설치돼 이 다리가 끊겼다. 새로 고치면 다시 이어진다 */ } };

window.addEventListener("message", (event) => {
  if (event.source !== window || event.origin !== location.origin) return;
  const msg = event.data as PageMessage | null;
  if (!msg || typeof msg !== "object" || msg.from !== PAGE || typeof msg.type !== "string") return;
  void send(msg);
});

// 진행 상황이 바뀌면 화면에 알린다
chrome.storage.onChanged.addListener((_changes, area) => { if (area === "local") void send({ from: PAGE, type: "hello" }); });
void send({ from: PAGE, type: "hello" });
