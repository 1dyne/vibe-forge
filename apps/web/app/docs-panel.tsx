"use client";
import { ITEM_TAB, TAB_NAME, TAB_ORDER, type TabId } from "../lib/forge-tabs";
import type { WorkbenchItem } from "../lib/workbench";
import { IconChevron, IconClose } from "./icons";

// 자세히 보기: 달그락이 만든 문서의 목록만 보인다. 네 탭의 이름으로 묶고, 지금 탭의 것을 맨 위에 둔다.
// 팀 안쪽 기록(작업목록·팀기록)과 원본 파일(.ino·.scad)은 여기에 늘어놓지 않는다. 문서 안에서 내려받는다.
const HIDDEN = new Set<WorkbenchItem["kind"]>(["record", "tasks", "file", "cad", "firmware"]);

// 목록에 보이는 이름: 네 탭에서 쓰는 말에 맞춘다 (옛 작업대의 이름은 쓰지 않는다)
const NAME: Partial<Record<WorkbenchItem["kind"], string>> = { scope: "아이디어 정리", design: "설계 정리", product: "완성품 모양", plan: "설계도", circuit: "회로", uploads: "외형 파일", files: "파일", bom: "살 것", housing: "몸통 만들기", assembly: "조립 순서", code: "코드", device: "기기 데이터", tests: "동작 확인", qa: "써 보기 기록" };
export const docName = (item: WorkbenchItem) => NAME[item.kind] ?? item.label;

export default function DocsPanel({ items, tab, onOpen, onClose }: { items: WorkbenchItem[]; /** 지금 보고 있는 탭 */ tab: TabId; onOpen: (id: string) => void; onClose: () => void }) {
  const docs = items.filter((i) => !HIDDEN.has(i.kind));
  const groups = [tab, ...TAB_ORDER.filter((t) => t !== tab)].map((t) => ({ tab: t, items: docs.filter((i) => (ITEM_TAB[i.kind] ?? "imagine") === t) })).filter((g) => g.items.length);
  return <aside className="artifact-panel status-panel docs-panel" id="workbench-panel" data-tour="workbench" aria-label="문서">
    <header className="artifact-header"><div><h2>문서 <span className="artifact-count">{docs.length}</span></h2></div><div className="workbench-header-actions"><button className="icon-button" onClick={onClose} aria-label="닫기"><IconClose /></button></div></header>
    <div className="status-scroll">
      {!docs.length && <p className="muted docs-empty">문서 없음</p>}
      {groups.map((g) => <section key={g.tab} className="docs-group" aria-label={TAB_NAME[g.tab]}>
        <h3>{TAB_NAME[g.tab]}</h3>
        <ul className="calls-list">{g.items.map((item) => <li key={item.id}><button type="button" onClick={() => onOpen(item.id)}><span><b>{docName(item)}</b></span><IconChevron /></button></li>)}</ul>
      </section>)}
    </div>
  </aside>;
}
