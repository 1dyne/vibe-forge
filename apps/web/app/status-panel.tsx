"use client";
import { IconGear } from "./icons";
import { useState } from "react";
import type { BoardView, CardTurn, autoStatus } from "../lib/board";
import type { AgentId, LocalProject } from "../lib/project-types";
import { groupItems, type WorkbenchItem } from "../lib/workbench";
import { myTodos, type MyTodo } from "../lib/my-todos";
import PartsView from "./parts-view";
import { agentName } from "../lib/workflow";
import ProgressPanel from "./progress-panel";
import ForgeScene from "./forge-scene";
import FilesView from "./files-view";
import { ResultsList } from "./results-panel";
import type { ResultId, ResultRow } from "../lib/results";
import RevisionView from "./revision-view";
import VerifyView from "./verify-view";
import { revisionOf } from "../lib/revision";
import { QaStatusBlock } from "./qa-view";

// 오른쪽 패널: 이 프로젝트가 지금 어디에 있는지. Claude Code의 오른쪽 패널(환경·결과물)
// 자리다. 대화는 방마다 따로지만 여기는 하나라서, 어느 방에 있든 같은 것을 본다.
// 결과물을 누르면 같은 자리에 그 파일이 열린다.

const TURN: Record<CardTurn, string> = { agent: "달그락이 맡은 일", person: "내 차례", waiting: "기다리는 중", blocked: "막힘", done: "완료" };
const DELIVERY = { ordered: "주문함", delayed: "지연", arrived: "도착", problem: "문제" } as const;
const day = (iso: string) => iso.slice(5, 10).replace("-", "/");

export default function StatusPanel({ mode, project, board, items, newMarks, shortNames, busy, onRoom, onOpenItem, onAction, auto, onBoard, onProjectSettings, onDevConnect, activeRoom, liveRooms, onMarkFile, onDecide, onVerify, onClose, results = [], onResult }: {
  /** 결과 넷: 파일 목록보다 먼저 보인다 */ results?: ResultRow[]; onResult?: (id: ResultId) => void;
  /** status = 작업대, files = 파일 모아보기 */
  mode: "status" | "files";
  project: LocalProject; board: BoardView; items: WorkbenchItem[]; newMarks: string[]; shortNames: boolean; busy: boolean;
  onRoom: (room: AgentId) => void;
  onOpenItem: (id: string) => void;
  onAction: (input: Record<string, unknown>) => void;
  /** 작업대에서 사람이 직접 하는 일(지금 하는 일 적기 등) */
  /** 대장의 자동 진행 상태 */
  auto: ReturnType<typeof autoStatus>;
  onBoard: (body: Record<string, unknown>) => Promise<void>;
  onProjectSettings: () => void;
  onDevConnect: () => void;
  /** 지금 대화 중인 대장간과, 지금 답하고 있는 달그락 */
  activeRoom: AgentId | null;
  liveRooms: AgentId[];
  onMarkFile: (itemId: string, action: "final" | "unfinal") => void;
  onDecide: (proposalId: string, decision: "approve" | "reject") => void;
  onVerify: (body: Record<string, unknown>) => Promise<unknown> | void;
  onClose: () => void;
}) {
  const [now, setNow] = useState(board.real.now?.text ?? "");
  const [editingNow, setEditingNow] = useState(false);
  const open = board.cards.filter((card) => card.turn !== "done");
  const pending = board.real.deliveries.filter((d) => d.status !== "arrived");
  // 파일은 '무엇을 하려고 여는가'로 묶는다 (lib/workbench.ts groupItems)
  const files = groupItems(items).map((g) => <div key={g.group} className={"file-group file-group-" + g.group}><h4>{g.label}</h4><ul className="status-list">{g.items.map((item) => <li key={item.id}><button onClick={() => onOpenItem(item.id)}>{item.label}{newMarks.includes(item.id) && <em className="new-dot" role="img" aria-label="새로 온 것" />}<small>{item.filename.split(".").pop()}</small></button></li>)}</ul></div>);
  const todos = myTodos(project);
  const go = (todo: MyTodo) => {
    if (todo.go.kind === "room") onRoom(todo.go.room);
    else if (todo.go.kind === "item") { if (items.some((item) => item.id === (todo.go as { itemId: string }).itemId)) onOpenItem(todo.go.itemId); }
    else document.getElementById("status-" + todo.go.section)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const where = (todo: MyTodo) => todo.go.kind === "room" ? `${agentName(todo.go.room, shortNames)}에게 가기` : todo.go.kind === "item" ? "열기" : "보기";

  if (mode === "files") return <aside className="artifact-panel status-panel" id="workbench-panel" aria-label="파일">
    <header className="artifact-header"><div><h2>파일 <span className="artifact-count">{items.length}</span></h2></div><div className="workbench-header-actions"><button className="icon-button" onClick={onClose} aria-label="닫기">×</button></div></header>
    <div className="status-scroll">{onResult && <ResultsList rows={results} onOpen={onResult} />}<FilesView project={project} newMarks={newMarks} shortNames={shortNames} busy={busy} onOpen={onOpenItem} onMark={onMarkFile} /></div>
  </aside>;

  // 글을 줄인다: 비어 있는 칸은 아예 보이지 않고, 자세한 목록은 접어 둔다.
  return <aside className="artifact-panel status-panel" id="workbench-panel" data-tour="workbench" aria-label="작업대">
    <header className="artifact-header"><div><h2>작업대</h2></div><div className="workbench-header-actions"><details className="gear-menu"><summary aria-label="이 프로젝트의 설정" title="이 프로젝트의 설정"><IconGear/></summary><div><button onClick={onProjectSettings}>프로젝트 설정<small>목적 · 기한 · 예산</small></button><button onClick={onDevConnect}>앱·코드 만들기 연결<small>쓰는 도구와 명세서</small></button></div></details><button className="icon-button" onClick={onClose} aria-label="작업대 접기">×</button></div></header>
    <div className="status-scroll">
      <section className="status-block todo-block" aria-label="내가 할 일">
        <h3>내가 할 일 <small>{todos.length || ""}</small></h3>
        {todos.length
          ? <ul className="todo-list">{todos.map((todo) => <li key={todo.id} className={"todo-" + todo.kind}><button onClick={() => go(todo)}>
              {todo.from && <span className={"agent-dot dot-" + todo.from} title={agentName(todo.from, shortNames)} />}
              <span><b>{todo.title}</b><small>{todo.detail}</small></span><em>{where(todo)} →</em>
            </button></li>)}</ul>
          : <p className="muted">지금 내가 할 일은 없어요.{open.some((card) => card.turn === "agent") ? (auto.on ? " 달그락들이 맡은 일을 차례로 하고 있어요." : " 달그락이 맡은 일은 그 대장간에서 말을 걸거나 아래 ‘달그락들에게 맡기기’를 켜면 시작돼요.") : ""}</p>}
      </section>
      <PartsView compact project={project} busy={busy} onAction={onAction} onOpen={items.some((item) => item.id === "document:bom") ? () => onOpenItem("document:bom") : undefined} />
      {board.cards.length > 0 && <div className="auto-line"><button className={auto.on ? "on" : ""} disabled={busy} aria-pressed={auto.on} onClick={() => void onBoard({ action: "auto", on: !auto.on })}>{auto.on ? "잠시 멈추기" : "달그락들에게 맡기기"}</button><span className="auto-state">{auto.on ? auto.text : "켜면 대장이 다음 일을 달그락들에게 차례로 넘겨요. 나는 내 공방에 온 것에만 답하면 돼요."}</span></div>}
      <ForgeScene compact board={board} shortNames={shortNames} activeRoom={activeRoom} liveRooms={liveRooms} onRoom={onRoom} />
      {revisionOf(project).proposals.length > 0 && <section className="status-block" id="status-revision"><details className="status-details" open={revisionOf(project).proposals.some((p) => p.status === "proposed")}><summary>수정안 {revisionOf(project).proposals.filter((p) => p.status === "proposed").length || ""}</summary><RevisionView project={project} busy={busy} shortNames={shortNames} onDecide={onDecide} /></details></section>}
      {board.rooms.length > 0 && <section className="status-block">
        <h3>달그락들 <small>{board.progress.done}/{board.progress.total}</small></h3>
        <ul className="status-list rooms-list">{board.rooms.map((room) => { const state = room.myTurn ? "내 차례" : room.blocked ? "막힘" : liveRooms.includes(room.room) ? "작업 중" : room.working ? `맡은 일 ${room.working}개` : room.waiting ? "기다리는 중" : "끝남"; return <li key={room.room}><button onClick={() => onRoom(room.room)}>
          <span className={"agent-dot dot-" + room.room} />{agentName(room.room, shortNames)}<small>{state}</small>
          {room.myTurn > 0 && <em className="turn-badge" aria-label={`내 차례 ${room.myTurn}개`}>{room.myTurn}</em>}
        </button></li>; })}</ul>
        {open.length > 0 && <details className="status-details"><summary>일 목록 {open.length}</summary><ul className="card-list">{open.map((card) => <li key={card.id} className={"turn-" + card.turn + (card.active ? "" : " held")}>
          <span className={"agent-dot dot-" + card.owner} /><b>{card.title}</b>
          <small>{card.heldBy.length ? "앞 일을 기다림" : card.turn === "waiting" ? `${card.waiting?.what ?? "기다림"}${card.waiting?.expectedAt ? ` · ${day(card.waiting.expectedAt)}` : ""}${card.overdue ? " · 예정일 지남" : ""}` : card.turn === "blocked" ? `막힘 · ${card.note ?? ""}` : TURN[card.turn]}</small>
        </li>)}</ul></details>}
      </section>}

      {(pending.length > 0 || board.real.now || board.real.availability || board.cards.length > 0) && <section className="status-block" id="status-waiting">
        <h3>기다리는 것</h3>
        {pending.length > 0 && <ul className="card-list">{pending.map((d) => { const late = board.overdue.some((o) => o.kind === "delivery" && o.label === d.label); return <li key={d.label} className={late ? "turn-blocked" : "turn-waiting"}><b>{d.label}</b>
          <button className="mini" disabled={busy} onClick={() => void onBoard({ action: "delivery", label: d.label, ...(d.ref ? { ref: d.ref } : {}), status: "arrived" })}>도착했어요</button>
          <small>{DELIVERY[d.status]}{d.expectedAt ? ` · ${day(d.expectedAt)}` : ""}{late ? " · 예정일 지남" : ""}</small></li>; })}</ul>}
        {editingNow
          ? <form className="now-form" onSubmit={(e) => { e.preventDefault(); void onBoard({ action: "now", text: now.trim() || null }).then(() => setEditingNow(false)); }}><input autoFocus value={now} maxLength={200} placeholder="예: 납땜 3단계 하는 중" onChange={(e) => setNow(e.target.value)} /><button disabled={busy}>저장</button></form>
          : <button className="now-line" onClick={() => { setNow(board.real.now?.text ?? ""); setEditingNow(true); }}>{board.real.now ? <>지금 <b>{board.real.now.text}</b></> : "지금 하는 일 적기"}</button>}
      </section>}

      <QaStatusBlock project={project} onOpen={() => onOpenItem("document:qa")} />
      {project.build && <section className="status-block"><details className="status-details"><summary>회로 확인 사다리</summary><VerifyView project={project} busy={busy} onSubmit={onVerify as never} /></details></section>}
      <section className="status-block"><details className="status-details" open={!board.cards.length}><summary>진행 단계</summary><div className="status-progress"><ProgressPanel project={project} onAction={onAction} busy={busy} /></div></details></section>

      {items.length > 0 && <section className="status-block"><h3>결과</h3>{onResult && <ResultsList rows={results} onOpen={onResult} />}<details className="docs-more"><summary>더 보기 <small>{items.length}</small></summary>{files}</details></section>}
    </div>
  </aside>;
}
