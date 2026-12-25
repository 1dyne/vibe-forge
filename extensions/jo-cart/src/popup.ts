import { CART_OUTCOME_LABEL, type CartOutcome, type ExtStatus } from "../../../apps/web/lib/cart-protocol";

// 팝업: 진행 상황과 결과, 끄기 스위치.
const $ = (id: string) => document.getElementById(id)!;
const ui = (message: object): Promise<ExtStatus> => chrome.runtime.sendMessage({ kind: "ui", ...message });
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, children: Array<Node | string> = []) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
const CHIP: Record<CartOutcome, string> = { added: "chip", opened: "chip", needs_option: "chip ask", sold_out: "chip bad", failed: "chip bad" };
const PHASE = { idle: "대기", confirm: "확인 대기", running: "담는 중", paused: "멈춤", done: "완료", stopped: "중단" } as const;

let names: Record<string, string> = {};

function render(status: ExtStatus): void {
  ($("enabled") as HTMLInputElement).checked = status.enabled;
  const body = $("body");
  body.replaceChildren();
  if (!status.consent) {
    const go = el("button", { className: "main", textContent: "동의하기" });
    go.addEventListener("click", () => void chrome.runtime.openOptionsPage());
    body.append(el("p", { className: "mute", textContent: "처음 한 번 동의가 필요해요." }), el("div", { className: "acts" }, [go]));
    return;
  }
  const s = status.state;
  if (s.phase === "idle") { body.append(el("p", { className: "mute", textContent: status.enabled ? "달그락에서 담기를 눌러 주세요." : "꺼짐" })); return; }
  if (s.phase === "confirm") {
    // 목록은 확인 창에서 보고 누른다
    const open = el("button", { className: "main", textContent: "목록 보기" });
    open.addEventListener("click", () => void ui({ type: "show_confirm" }));
    const no = el("button", { textContent: "취소" });
    no.addEventListener("click", async () => render(await ui({ type: "reject" })));
    body.append(el("div", { className: "line" }, [el("span", { textContent: `${s.shopName} · ${PHASE.confirm}` }), el("span", { className: "mute", textContent: `${s.total}` })]), el("div", { className: "acts" }, [no, open]));
    return;
  }
  const done = s.results.length;
  const bar = el("i"); bar.style.width = `${s.total ? Math.round((done / s.total) * 100) : 0}%`;
  body.append(
    el("div", { className: "bar" }, [bar]),
    el("div", { className: "line" }, [el("span", { textContent: `${s.shopName} · ${PHASE[s.phase]}` }), el("span", { className: "mute", textContent: `${done}/${s.total}` })])
  );
  if (s.phase === "running" && s.current) body.append(el("div", { className: "line mute", textContent: s.current }));
  if (s.pause) body.append(el("div", { className: "alert", textContent: s.pause.message }));
  const rows = el("ul", { className: "rows" });
  for (const r of s.results) rows.append(el("li", {}, [el("span", { className: "name", textContent: names[r.key] ?? r.key, title: r.reason ?? "" }), el("span", { className: CHIP[r.outcome], textContent: r.reason && r.outcome === "failed" ? r.reason : CART_OUTCOME_LABEL[r.outcome] })]));
  if (s.results.length) body.append(rows);
  const acts = el("div", { className: "acts" });
  const act = (label: string, type: string, main = false) => { const b = el("button", { textContent: label, className: main ? "main" : "" }); b.addEventListener("click", async () => render(await ui({ type }))); acts.append(b); };
  if (s.phase === "paused") act("이어서", "resume", true);
  if (s.phase === "running" || s.phase === "paused") act("그만", "stop");
  else act("지우기", "clear");
  body.append(acts);
}

async function refresh(): Promise<void> {
  const run = (await chrome.storage.local.get("run")).run as { job?: { items: Array<{ key: string; name: string }> } } | undefined;
  names = Object.fromEntries((run?.job?.items ?? []).map((i) => [i.key, i.name]));
  render(await ui({ type: "status" }));
}
$("enabled").addEventListener("change", async (event) => render(await ui({ type: "enable", value: (event.target as HTMLInputElement).checked })));
$("guide").addEventListener("click", (event) => { event.preventDefault(); void chrome.runtime.openOptionsPage(); });
chrome.storage.onChanged.addListener((_c, area) => { if (area === "local") void refresh(); });
void refresh();
