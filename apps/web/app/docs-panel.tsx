"use client";
import { ITEM_TAB, TAB_NAME, TAB_ORDER, type TabId } from "../lib/forge-tabs";
import type { WorkbenchItem } from "../lib/workbench";
import type { ResultId, ResultRow } from "../lib/results";
import { otherItems } from "../lib/results";
import { ResultsList } from "./results-panel";
import { IconChevron, IconClose } from "./icons";

// 자세히 보기: 사람이 찾는 결과 넷(펌웨어·목업·작업 화면·출력 파일)이 맨 앞이고, 나머지 문서는 '더 보기' 안에 접혀 있다.
// 나머지는 회로를 맨 위에 두고, 네 탭의 이름으로 묶되 지금 탭의 것을 앞에 둔다.
// 팀 안쪽 기록(작업목록·팀기록)과 원본 파일(.ino·.scad)은 여기에 늘어놓지 않는다. 문서 안에서 내려받는다.
const HIDDEN = new Set<WorkbenchItem["kind"]>(["record", "tasks", "file", "cad", "firmware"]);

// 목록에 보이는 이름: 네 탭에서 쓰는 말에 맞춘다 (옛 작업대의 이름은 쓰지 않는다)
const NAME: Partial<Record<WorkbenchItem["kind"], string>> = { scope: "아이디어 정리", design: "설계 정리", product: "완성품 모양", plan: "설계도", circuit: "회로", uploads: "외형 파일", files: "파일", bom: "살 것", housing: "몸통 만들기", assembly: "조립 순서", code: "코드", device: "기기 데이터", tests: "동작 확인", qa: "써 보기 기록" };
export const docName = (item: WorkbenchItem) => NAME[item.kind] ?? item.label;

export default function DocsPanel({ items, tab, onOpen, onClose, results, onResult, auto = null, busy = false, onAuto }: { /** 달그락들이 맡은 일을 사람 없이 이어 하는지. 맡은 일이 없으면 null */ auto?: { on: boolean; text: string } | null; busy?: boolean; onAuto?: (on: boolean) => void; /** 결과 넷과 한 줄 상태 */ results: ResultRow[]; onResult: (id: ResultId) => void; items: WorkbenchItem[]; /** 지금 보고 있는 탭 */ tab: TabId; onOpen: (id: string) => void; onClose: () => void }) {
  const all = otherItems(items).filter((i) => !HIDDEN.has(i.kind)), circuit = all.filter((i) => i.kind === "circuit"), docs = all.filter((i) => i.kind !== "circuit");
  const row = (item: WorkbenchItem) => <li key={item.id}><button type="button" onClick={() => onOpen(item.id)}><span><b>{docName(item)}</b></span><IconChevron /></button></li>;
  const groups = [tab, ...TAB_ORDER.filter((t) => t !== tab)].map((t) => ({ tab: t, items: docs.filter((i) => (ITEM_TAB[i.kind] ?? "imagine") === t) })).filter((g) => g.items.length);
  return <aside className="artifact-panel status-panel docs-panel" id="workbench-panel" data-tour="workbench" aria-label="문서">
    <header className="artifact-header"><div><h2>결과</h2></div><div className="workbench-header-actions"><button className="icon-button" onClick={onClose} aria-label="닫기"><IconClose /></button></div></header>
    <div className="status-scroll">
      <ResultsList rows={results} onOpen={onResult} />
      {auto && onAuto && <label className="docs-auto"><input type="checkbox" checked={auto.on} disabled={busy} onChange={(e) => onAuto(e.target.checked)} /><span><b>자동 진행</b><small>{auto.on ? auto.text : "꺼짐"}</small></span></label>}
      {all.length > 0 && <details className="docs-more"><summary>더 보기 <small>{all.length}</small></summary>
        {circuit.length > 0 && <section className="docs-group" aria-label="회로"><ul className="calls-list">{circuit.map(row)}</ul></section>}
        {groups.map((g) => <section key={g.tab} className="docs-group" aria-label={TAB_NAME[g.tab]}><h3>{TAB_NAME[g.tab]}</h3><ul className="calls-list">{g.items.map(row)}</ul></section>)}
      </details>}
    </div>
  </aside>;
}
