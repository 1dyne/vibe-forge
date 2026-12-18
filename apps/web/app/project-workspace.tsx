"use client";
import { VILLAGE_OPEN } from "../lib/find/village-open";
import {Fragment, useMemo, useEffect, useRef, useState } from "react";
import type { AgentId, ChatChannel, LocalProject, MakerProfile } from "../lib/project-types";
import { TEAM_ORDER, withHardwareLead, AGENTS, agentName, emptyProfile, personPart, TOOL_OPTIONS, workflowFor } from "../lib/workflow";
import { CODING_EXPERIENCE, DEV_TOOLS, emptyDevProfile } from "../lib/dev-handoff";
import { workbenchItems } from "../lib/workbench";
import { liveRooms, type ActiveTurn } from "../lib/live-rooms";
import WorkbenchPanel from "./workbench-panel";
import ConnectPanel from "./connect-panel";
import AccountHub, { type HubTab } from "./account-hub";
import InstructionCard, { INSTRUCTION_TEXT, wantsInstruction } from "./instruction-card";
import LiveCharacter from "./live-character";
import { TurnSteps } from "./turn-progress";
import { DOC_ITEM_ID, chipCarriers, latestChangeMark, latestChanges } from "../lib/design-doc";
import type { DocFocus } from "./design-doc-view";
import { BUILD_CONTINUE_TEXT, gateState } from "../lib/analysis";
import type { TurnStep } from "../lib/turn-progress";
import FoldCard from "./fold-card";
import ApprovalBar, { ApprovalReason } from "./approval-bar";
import { waitingApproval } from "../lib/approval-gate";
import ProjectSettings from "./project-settings";
import StatusPanel from "./status-panel";
import JoBriefing from "./jo-briefing";
import { draftKey, readDraft, writeDraft } from "../lib/composer-draft";
import { autoStatus, boardOf, viewBoard } from "../lib/board";
import CardPrompt from "./card-prompt";
import MessageActions from "./message-actions";
import ReferenceGallery from "./reference-gallery";
import { referenceAnchor } from "../lib/scope";
import { RoomIntro, RoomNow } from "./room-guide-view";
import { roomGuide, startText } from "../lib/room-guide";
import { fileNameIndex } from "../lib/file-tree";
import { pendingProposals } from "../lib/revision";
import { stageCardFor } from "../lib/project-kind";
import { LearnModeContext } from "./info-dot";
import ForgeScene from "./forge-scene";
import MakerspaceList from "./makerspace-list";
import OwnedPartsField from "./owned-parts-field";
import Tour, { type Station } from "./tour";
import StartChecklist from "./start-checklist";
import DeleteProjectDialog from "./delete-project-dialog";
import ProgressPanel, { ProgressRing } from "./progress-panel";
import { projectProgress } from "../lib/progress";
import { CHECKLIST } from "../lib/checklist";
import { ResizeHandle, useWorkspaceLayout, layoutLimits } from "./workspace-layout";
import { useWorkspacePreferences } from "./workspace-preferences";
import { IconBook, IconChevron, IconClose, IconDesk, IconHammer, IconMenu, IconPlus, IconLaptop, IconLink, IconPencil, IconPeople, IconPerson, IconPrinter, IconTrash, IconUndo } from "./icons";
import MessageText from "./message-text";
import HelperComposer, { type HelperLive, type HelperTurn } from "./helper-composer";
import { HelperWorkPanel, LiveStatus } from "./helper-work";
import type { HelperActivity } from "../lib/helper-activity";
import { ideaBuilding, suggestNext } from "../lib/suggest";
import IssueDialog, { IssueButton } from "./issue-dialog";
import { ReleaseBadge, ReleaseBar } from "./release-bar";
import { OPEN_QA_EVENT } from "./person-post";
import { COMMAND_EVENT, type CommandRun } from "../lib/composer-commands";
import JoRecords, { JoMark } from "./jo-records";
import { chatRows } from "../lib/jo";
import { CONCEPT_ITEM_ID, conceptAnchors } from "../lib/concept";
import { ConceptInChat } from "./concept-view";
import { SECTION_ORDER, SECTION_LABEL } from "../lib/design-doc";

type ViewerInfo = { kind: "operator" } | { kind: "user"; name: string; webAi: boolean; projectLimit?: number; credit?: { balanceUsd: number; web: boolean } | null };
const phaseNames = {brainstorm:"아이디어",circuit:"계획 · 회로",mockup:"계획 · 3D",handoff:"계획 · 작업 준비",workshop:"대장간"};
// 달그락은 팀마다 색이 다르다(대장 민트, 하드웨어 붉은색, 소프트웨어 파란색, 기구설계 노란색, 제품 디자인 보라색).
const characterSrc=(agent:AgentId,frame:"idle"|"thinking_1"|"thinking_2")=>"/characters/"+(agent==="chief"?"":agent+"/")+frame+".png";
// 프로젝트 이름 아래의 달그락 점. 참여하는 달그락을 모두 늘어놓고, 지금 일하는 달그락만 자기 색으로 켠다.
// 캐릭터 그림을 쓰지 않는 까닭: 목록에서 그림이 계속 바뀌면 프로젝트가 바뀐 것처럼 읽힌다.
function TeamDots({ project, live, shortNames }: {project:LocalProject;live:AgentId[];shortNames:boolean}) {
  const w=workflowFor(project);const b=viewBoard(boardOf(project));
  const on=w.phase==="workshop"||b.rooms.some(r=>r.room!=="chief");
  const team:AgentId[]=["chief",...(on?withHardwareLead(Array.from(new Set<AgentId>([...w.activeAgents,...b.rooms.map(r=>r.room).filter(r=>r!=="chief")]))):[]).sort((x,y)=>TEAM_ORDER.indexOf(x)-TEAM_ORDER.indexOf(y))];
  // 맡은 일이 있다는 것만으로 켜지 않는다. 지금 실제로 답하고 있는 달그락만 켠다(lib/live-rooms.ts)
  const working=new Set<AgentId>(live);
  const queued=b.rooms.reduce((n,r)=>n+r.working,0);
  const mine=b.rooms.reduce((n,r)=>n+r.myTurn,0);const first=team.find(a=>working.has(a));
  const label=mine>0?"내 차례":first?agentName(first,shortNames).replace(" 달그락","")+" 작업 중":queued>0?"대기 "+queued+"개":"쉬는 중";
  return <span className="team-dots" aria-label={label} title={!mine&&!first&&queued>0?"달그락들이 맡은 일 "+queued+"개가 기다리고 있어요. 지금 답하고 있는 달그락은 없어요.":undefined}>{team.map(a=><i key={a} className={"team-dot dot-"+a+(working.has(a)?" is-working":"")} title={agentName(a,shortNames)+(working.has(a)?" · 작업 중":"")}/>)}<em className={mine>0?"is-mine":""}>{label}</em></span>;
}
function Avatar({ agent="chief", busy=false, large=false }: {agent?:AgentId;busy?:boolean;large?:boolean}) {
  return <span className={["avatar",large?"large":"","avatar-"+agent].join(" ")}><img src={characterSrc(agent,"idle")} alt={AGENTS[agent].name+" 캐릭터"} className={busy?"hidden":""}/>{busy&&<><img className="thinking first" src={characterSrc(agent,"thinking_1")} alt="생각하는 달그락"/><img className="thinking second" src={characterSrc(agent,"thinking_2")} alt=""/></>}<b>{AGENTS[agent].short}</b></span>;
}

export default function ProjectWorkspace() {
  const [projects,setProjects]=useState<LocalProject[]>([]);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [channel,setChannel]=useState<ChatChannel>("main");
  const [showProfile,setShowProfile]=useState(false);
  const [profileScope,setProfileScope]=useState<"project"|"account">("project");
  const [showTutorial,setShowTutorial]=useState(false);
  const [renaming,setRenaming]=useState<string|null>(null);
  const [dragId,setDragId]=useState<string|null>(null);
  const [profile,setProfile]=useState<MakerProfile>(emptyProfile());
  const [viewer,setViewer]=useState<ViewerInfo>({kind:"operator"});
  const [connectTab,setConnectTab]=useState<"ai"|"dev"|null>(null);
  const [makerHelp,setMakerHelp]=useState(false);
  const [hub,setHub]=useState<HubTab|null>(null);
  // 조립 설명서 버튼이 입력창을 통해 보내는 말, 지금 누가 답하는지(연결 앱·웹 안의 AI·내 AI)
  const [starter,setStarter]=useState<{id:string;text:string;instruction:boolean;regenerate?:boolean}|null>(null);
  // 다시 응답 받기를 누른 답. 새 답이 오는 동안에는 옛 답을 가려 둔다(끝나면 서버가 그 자리를 새 답으로 바꾼다)
  const [regenId,setRegenId]=useState<string|null>(null);
  const [aiPath,setAiPath]=useState<"helper"|"server"|"own"|null>(null);
  // 연결 앱이 답을 흘려보내는 동안의 말풍선과, 아직 프로젝트가 없는 대화(저장할 곳이 없어 화면에만 둔다).
  const [helperLive,setHelperLive]=useState<HelperLive|null>(null);
  // 서버가 알고 있는, 지금 답하고 있는 턴들(다른 대장간·자동 진행 포함)
  const [serverActive,setServerActive]=useState<ActiveTurn[]>([]);
  // 연결 앱이 방금 끝낸 코드 작업 턴의 자세한 목록(명령 원문 포함). 기록에는 요약만 남으므로 이 화면에만 둔다
  const [turnWork,setTurnWork]=useState<Record<string,HelperActivity>>({});
  // 연결 앱이 방금 끝낸 턴에서 한 일. 연결 앱 경로는 이 목록을 기록에 남기지 않으므로(웹 안의 AI는 남긴다) 이 화면에서만 마지막 답 아래에 보인다
  const [recentSteps,setRecentSteps]=useState<{messageId:string;steps:TurnStep[]}|null>(null);
  const [loose,setLoose]=useState<Array<{turnId:string;role:"user"|"assistant";text:string}>>([]);
  // 프로젝트 없이 나눈 말을 이어 보여 줄 프로젝트(그 대화에서 만들어진 것). 다른 프로젝트로 옮기면 비운다
  const [carriedFor,setCarriedFor]=useState<string|null>(null);
  const [deleting,setDeleting]=useState<LocalProject|null>(null);
  const {preferences,setWorkbench,expand,toggleProjects,toggleFolder,toggleShortNames,setShortNames,setTutorialSeen,markSeen,ready:prefsReady}=useWorkspacePreferences();
  const end=useRef<HTMLDivElement>(null);
  const storedProject=projects.find(p=>p.id===selectedId)??null;
  const project=storedProject;
  const items=workbenchItems(project);
  const workbenchPreference=project?preferences.workbenches[project.id]:undefined;
  const selectedItem=items.find(i=>i.id===workbenchPreference?.selected)??items[0];
  // 오른쪽 패널은 프로젝트가 있으면 늘 있다(접을 수 있다). 기본은 작업대이고, 결과물을 누르면 같은 자리에 열린다.
  const [panelHidden,setPanelHidden]=useState(true);
  const [panelMode,setPanelMode]=useState<"status"|"files">("status");
  // 휴대폰에서는 대화가 화면 전부다. 프로젝트 목록과 작업대은 버튼으로 여닫는 서랍이다.
  const [navOpen,setNavOpen]=useState(false);
  // 내 공방: 내가 확인해 줘야 하는 것만, 프로젝트를 가리지 않고 한곳에.
  const [showWorkshop,setShowWorkshop]=useState(false);
  const myTurns=projects.flatMap(p=>viewBoard(boardOf(p)).cards.filter(c=>c.active&&c.turn==="person").map(c=>({project:p,card:c})));
  const myProposals=projects.flatMap(p=>pendingProposals(p).map(x=>({project:p,proposal:x})));
  const myCount=myTurns.length+myProposals.length;
  const showArtifacts=!!project&&!panelHidden;
  const viewing=showArtifacts&&items.length>0&&!!selectedItem&&(workbenchPreference?.open??false);
  const board=viewBoard(boardOf(project??{}));
  const fileLinks=useMemo(()=>fileNameIndex(project),[project]);
  // 지금 이 프로젝트에 있는 것들의 표식. 여기에 있는데 '본 것'에 없으면 새로 온 것이다.
  const marks=project?[...items.map(i=>"item:"+i.id),...project.tasks.filter(t=>t.status==="ready").map(t=>"task:"+t.id)]:[];
  const seenMarks=project?preferences.seen[project.id]??[]:[];
  const newMarks=prefsReady?marks.filter(m=>!seenMarks.includes(m)):[];
  // 작업대를 열어보면 읽은 것으로 친다. 다만 바로 지우면 강조가 눈에 들기도 전에
  // 사라지므로 2.5초 뒤에 적는다. 그 사이에 새로 온 줄이 한 번 반짝인다.
  useEffect(()=>{
    if(!project||!showArtifacts||!prefsReady||!newMarks.length)return;
    const id=project.id;const pending=[...newMarks];
    const timer=setTimeout(()=>markSeen(id,pending),2500);
    return ()=>clearTimeout(timer);
  },[project?.id,showArtifacts,prefsReady,newMarks.join("|")]);// eslint-disable-line react-hooks/exhaustive-deps
  // 할 일을 들고 도착한 사람(조립 설명서의 "바꾸고 싶어요"·"이어서 만들기", ?open= 링크)에게는 첫 방문 둘러보기가
  // 그 안내 위에 겹쳐 떠서 가렸다. 이번에는 미루고(본 것으로 적지 않는다), 다음에 그냥 들어올 때 보여 준다.
  const arrivedWithTask=useRef<boolean|null>(null);
  // 이 앱은 Referer를 보내지 않으므로(next.config의 no-referrer), 조립 설명서를 거쳐 왔는지는 그 화면이 남기는
  // 표시(dalgrak_instruction_started:<프로젝트>)로 안다. 같은 프로젝트로는 한 번만 미룬다(다음 방문엔 보여 준다).
  if(arrivedWithTask.current===null&&typeof window!=="undefined"){const q=new URLSearchParams(window.location.search);const pid=q.get("p");
    const fromInstruction=(()=>{try{if(!pid||!localStorage.getItem(`dalgrak_instruction_started:${pid}`)||localStorage.getItem(`dalgrak_tour_postponed:${pid}`))return false;localStorage.setItem(`dalgrak_tour_postponed:${pid}`,"1");return true;}catch{return false;}})();
    arrivedWithTask.current=q.has("open")||q.get("from")==="instruction"||fromInstruction;}
  useEffect(()=>{if(prefsReady&&!preferences.tutorialSeen&&!arrivedWithTask.current)setShowTutorial(true);},[prefsReady,preferences.tutorialSeen]);
  // 투어는 둘러보기까지만 한다. 한 장에 한 가지, 40자 안쪽. 설명서를 모달에 넣으면
  // 아무도 읽지 않는다. 실제로 하게 만드는 것은 아래 체크리스트가 맡는다.
  const tourStations: Station[] = [
    { key: "hello", title: "달그락 대장간",
      body: <p>회로도 코드도 몰라도, 머릿속 물건을 실제로 만들어봐요.</p>,
      actions: ({ next, close }) => <>
        {/* 온보딩에서 아이디어를 가져온 사람에게 "적어보기"는 틀린 안내라, 이미 프로젝트가 있으면 이어 가기로 말한다 */}<button className="primary" onClick={close}>{projects.length?"내 아이디어 이어 가기":"아이디어부터 적어보기"}</button>
        <button onClick={next}>화면 먼저 둘러보기</button>
      </> },
    { key: "projects", target: "projects", title: "프로젝트",
      body: <p>아이디어 하나가 프로젝트 하나예요. 왼쪽 고리가 진행률이에요.</p> },
    { key: "workbench-button", target: "workbench-button", title: "작업대", optional: true,
      body: <p>지금 할 일, 달그락들이 하는 일, 진행 단계가 여기 모여요. 내가 확인할 것이 생기면 숫자가 떠요.</p> },
    { key: "progress", target: "progress", title: "진행 단계", optional: true, before: () => { setPanelMode("status"); setPanelHidden(false); },
      body: <p>여덟 단계 중 지금 어디인지 보여요. 눌러서 펼쳐보세요.</p> },
    { key: "composer", target: "composer", title: "시작하기",
      body: <p>만들고 싶은 것을 한 줄로 적어보세요.</p> }
  ];
  const layout=useWorkspaceLayout(showArtifacts);
  useEffect(()=>{if(layout.mobile)setPanelHidden(true);},[layout.mobile]);
  const workflow=project?workflowFor(project):null;
  const phase=workflow?.phase??"brainstorm";
  const workshop=phase==="workshop";
  // 방은 대장이 일을 나눈 뒤에 열린다(예전 프로젝트는 대장간 단계부터).
  const roomsOn=workshop||board.rooms.some(r=>r.room!=="chief");
  const room:ChatChannel=roomsOn?channel:"main";
  const hereRoom:AgentId=room==="main"?"chief":room as AgentId;
  const liveNow=liveRooms(project,{active:serverActive,local:helperLive?hereRoom:null});
  // 대장이 다른 달그락에게 넘긴 일: 대장 방에서 그 달그락의 대장간으로 바로 건너가는 길
  const guide=project&&roomsOn?roomGuide(project,room,{items}):null;
  async function boardAction(body:Record<string,unknown>) {if(!project)return;try{const r=await fetch("/api/projects/"+project.id+"/board",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const b=await r.json();if(!r.ok)throw new Error(b.error??"반영하지 못했어요.");if(b.project)setProjects(ps=>ps.map(x=>x.id===b.project.id?b.project:x));}catch(e){setError(e instanceof Error?e.message:"반영하지 못했어요.");}}
  async function personPost(path:string,body:Record<string,unknown>) {if(!project)return null;try{const r=await fetch("/api/projects/"+project.id+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const b=await r.json();if(!r.ok)throw new Error(b.error??"반영하지 못했어요.");if(b.project)setProjects(ps=>ps.map(x=>x.id===b.project.id?b.project:x));return b;}catch(e){setError(e instanceof Error?e.message:"반영하지 못했어요.");return null;}}
  const putProject=(p:LocalProject)=>setProjects(ps=>ps.map(x=>x.id===p.id?p:x));
  // 입력창의 '/' 명령어 가운데 화면을 여는 것(lib/composer-commands.ts)
  useEffect(()=>{if(!project)return;const id=project.id;const on=(event:Event)=>{const run=(event as CustomEvent<{run:CommandRun}>).detail?.run;if(run==="checklist"){setProfileScope("project");setProfile(workflowFor(project).profile);setShowProfile(true);return;}const item=run==="doc"?DOC_ITEM_ID:run==="sketch"?CONCEPT_ITEM_ID:run==="uploads"?"document:uploads":null;if(!item)return;setWorkbench(id,true,item);setPanelHidden(false);};window.addEventListener(COMMAND_EVENT,on);return()=>window.removeEventListener(COMMAND_EVENT,on);},[project?.id,project?.updatedAt]);// eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{if(!project)return;const id=project.id;const on=()=>{setWorkbench(id,true,"document:qa");setPanelHidden(false);};window.addEventListener(OPEN_QA_EVENT,on);return()=>window.removeEventListener(OPEN_QA_EVENT,on);},[project?.id]);// eslint-disable-line react-hooks/exhaustive-deps
  // 참여자의 대화는 모두 같은 입력칸(HelperComposer)으로 간다. 누가 답할지(연결 앱·웹 안의 AI·내 AI)는 서버가 정한다.
  const connectorOnly=viewer.kind==="user";
  const busyRef=useRef("");busyRef.current=busy;
  useEffect(()=>{fetch("/api/projects",{cache:"no-store"}).then(async r=>{if(r.status===401){window.location.assign("/login");return;}if(!r.ok)throw new Error("프로젝트를 불러오지 못했습니다. 로그인 상태를 확인해주세요.");const b=await r.json();setProjects(b.projects);if(b.viewer)setViewer(b.viewer);
    // 마을의 내 방이 대장간의 진행만큼 자라게 숫자만 알려 둔다.
    void fetch("/api/me/forge-progress",{method:"POST"}).catch(()=>{});
    // Links from Claude can name a project and a panel (?p=<id>&open=profile|claude|dev).
    const query=new URLSearchParams(window.location.search);if(query.get("open")==="account"){setHub("account");window.history.replaceState(null,"","/");}const target=(b.projects as LocalProject[]).find(x=>x.id===query.get("p"));
    if(target){setSelectedId(target.id);expand(target.id);const toRoom=query.get("room");if(toRoom&&["hwlead","hw","sw","me","id"].includes(toRoom))setChannel(toRoom as ChatChannel);const open=query.get("open");if(open==="profile"){setProfile(workflowFor(target).profile);setShowProfile(true);}else if(open==="ai"||open==="claude")setHub("ai");else if(open==="dev")setConnectTab("dev");else if(open==="product"&&target.productForm){setWorkbench(target.id,true,"document:product");setPanelHidden(false);}else if(open==="code"){setWorkbench(target.id,true,"document:code");setPanelHidden(false);}/* 내 조립 설명서의 "바꾸고 싶어요": 완성품 3D를 연 채로 */window.history.replaceState(null,"","/");}
  }).catch(e=>setError(e.message)).finally(()=>{setLoading(false);urlReady.current=true;});},[]);
  // 새로고침하면 보던 프로젝트로 돌아오게 주소에 남긴다(전에는 "/"로 지워져 빈 '새로운 아이디어' 화면이 떴다)
  const urlReady=useRef(false);
  useEffect(()=>{if(!urlReady.current)return;const want=selectedId?`/?p=${selectedId}`:"/";if(window.location.pathname+window.location.search!==want)window.history.replaceState(null,"",want);},[selectedId,loading]);
  // Claude writes to projects from outside this page, so pick up changes while idle.
  // Poll every 3s while Claude reports live progress on the open project, else every 8s.
  const liveRef=useRef(false);liveRef.current=!!project?.liveStatus&&Date.now()-new Date(project.liveStatus.updatedAt).getTime()<120_000;
  useEffect(()=>{let timer:ReturnType<typeof setTimeout>;let stopped=false;const tick=()=>{timer=setTimeout(()=>{if(stopped)return;if(busyRef.current||document.hidden){tick();return;}fetch("/api/projects",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(b=>{if(b&&!busyRef.current)setProjects(current=>JSON.stringify(current)===JSON.stringify(b.projects)?current:b.projects);}).catch(()=>{}).finally(tick);},liveRef.current?3000:8000);};tick();return()=>{stopped=true;clearTimeout(timer);};},[]);
  useEffect(()=>{end.current?.scrollIntoView({behavior:"smooth",block:"end"});},[project?.messages.length,busy,channel,helperLive?.text.length,helperLive?.step,helperLive?.progress?.steps.length,helperLive?.waiting,loose.length]);
  function accept(p:LocalProject) {
    const before=workbenchItems(projects.find(x=>x.id===p.id)??null);
    const fresh=workbenchItems(p).filter(i=>i.kind!=="record"&&!before.some(old=>old.id===i.id&&old.content===i.content&&old.filename===i.filename));
    // 보고 있던 것이 바뀌었으면 그 자리에 둔다(고르는 중에 화면이 다른 데로 넘어가지 않게). 휴대폰에서는 설계 정리를 대화 위로 띄우지 않고 단추의 점으로만 알린다.
    const staying=p.id===selectedId&&viewing&&fresh.some(i=>i.id===selectedItem?.id);
    const added=staying?null:fresh.find(i=>!(layout.mobile&&i.id===DOC_ITEM_ID));
    if(added){setWorkbench(p.id,true,added.id);setPanelHidden(false);if(added.id===DOC_ITEM_ID)setDocFocus(null);}
    setProjects(ps=>[p,...ps.filter(x=>x.id!==p.id)]);setSelectedId(p.id);expand(p.id);
  }
  // 연결 앱이 답을 끝내면 목록을 다시 읽는다. 프로젝트 없이 시작했다면 연결 앱이 방금 만든 것을 연다.
  // 프로젝트가 생기지 않은 대화(인사, 질문)는 저장할 곳이 없으므로 화면에 남겨 둔다.
  async function helperTurnEnd(turn:HelperTurn) {
    if(turn.work){const w=turn.work;setTurnWork(all=>({...all,[w.jobId]:w.activity}));}
    const b=await fetch("/api/projects",{cache:"no-store"}).then(r=>r.ok?r.json():null).catch(()=>null);
    const known=new Set(projects.map(p=>p.id));if(b)setProjects(b.projects);
    // 이 턴의 '한 일'을 방금 저장된 답에 붙인다. 웹 안의 AI는 답에 이미 목록이 저장돼 있으므로(m.steps) 겹쳐 붙이지 않는다.
    {const answer=turn.hadProject&&b&&!turn.error&&turn.steps?.length?[...((b.projects as LocalProject[]).find(p=>p.id===selectedId)?.messages??[])].reverse().find(m=>m.role==="assistant"&&!m.auto&&(room==="main"?["main","chief"].includes(m.channel??"main"):(m.channel??"main")===room)):null;setRecentSteps(answer&&!answer.steps?.length&&turn.steps?{messageId:answer.id,steps:turn.steps}:null);}
    // 답하는 동안 새로 생긴 작업물(회로 등)이 있으면 작업대에서 바로 연다
    if(turn.hadProject&&b){const after=(b.projects as LocalProject[]).find(p=>p.id===selectedId);const before=workbenchItems(projects.find(p=>p.id===selectedId)??null);const added=after?workbenchItems(after).find(i=>(i.kind==="circuit"||(i.id===DOC_ITEM_ID&&!layout.mobile))&&!before.some(o=>o.id===i.id)):null;if(after&&added){setWorkbench(after.id,true,added.id);setPanelHidden(false);}}
    if(turn.hadProject)return;
    // 이 턴이 새로 만든 프로젝트일 때만 그 프로젝트로 넘어간다. 목록에 없던 것이 보였다는 것만으로는 넘어가지 않는다
    // (다른 창에서 만든 것, 목록이 늦게 온 것일 수 있다. 그때 넘어가면 하던 대화가 화면에서 사라진다).
    const since=(turn.startedAt??Date.now())-120_000;
    const created=b?(b.projects as LocalProject[]).find(p=>!known.has(p.id)&&new Date(p.createdAt).getTime()>=since):null;
    // 넘어가도 프로젝트를 만들기 전에 나눈 말은 지우지 않고 그 프로젝트의 대화 위에 그대로 보여 준다(이 턴의 말은 프로젝트에 저장돼 있다)
    if(created){setLoose(l=>l.filter(m=>m.turnId!==turn.turnId));setCarriedFor(created.id);setSelectedId(created.id);expand(created.id);return;}
    setLoose(l=>[...l.filter(m=>m.turnId!==turn.turnId),{turnId:turn.turnId,role:"user" as const,text:turn.user},...(turn.assistant?[{turnId:turn.turnId,role:"assistant" as const,text:turn.assistant}]:[])]);
  }
  async function request(url:string,body:unknown,label:string) {
    if(busy)return;setBusy(label);setError("");
    try {const r=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});if(r.status===401){window.location.assign("/login");return;}const b=await r.json();if(!r.ok||!b.project)throw new Error(b.error??"요청에 실패했습니다.");accept(b.project);return b.project as LocalProject;}
    catch(e){setError(e instanceof Error?e.message:"요청에 실패했습니다.");}
    finally{setBusy("");}
  }
  async function action(input:Record<string,unknown>) {if(!project)return;const wasWaiting=input.action==="build_start"&&gateState(project)==="need_person";const labels:Record<string,string>={approve_circuit:"승인된 회로로 3D 목업을 만들고 있어요",approve_mockup:"다음 작업을 정리하고 있어요",enter_workshop:"대장간을 준비하고 있어요"};const p=await request("/api/projects/"+project.id+"/workflow",input,labels[String(input.action)]??"프로젝트에 반영하고 있어요");if(p){const kind=input.action==="approve_circuit"?"cad":input.action==="approve_mockup"?"tasks":input.action==="enter_workshop"?"assembly":null;const item=workbenchItems(p).find(i=>i.kind===kind);if(item)setWorkbench(p.id,true,item.id);if(input.action==="enter_workshop")setChannel("main");if(wasWaiting&&gateState(p)!=="need_person"){setChannel("main");const sid="build-"+p.id+"-"+Date.now();setStarter({id:sid,text:BUILD_CONTINUE_TEXT,instruction:false});setTimeout(()=>setStarter(cur=>cur?.id===sid?null:cur),20000);}if(input.action==="profile"){setShowProfile(false);const access=(input.profile as MakerProfile|undefined)?.printerAccess;if(access==="makerspace"||access==="none")setHub("place");}}}
  function switchProject(id:string|null,room:ChatChannel="main"){if(busy)return;if(!(id&&id===carriedFor)){setLoose([]);setCarriedFor(null);}setNavOpen(false);if(layout.mobile)setPanelHidden(true);setConnectTab(null);setSelectedId(id);setChannel(room);setError("");setShowProfile(false);if(id)expand(id);}
  function toggleAgent(agent:AgentId) {if(!workflow)return;const next=workflow.activeAgents.includes(agent)?workflow.activeAgents.filter(a=>a!==agent):[...workflow.activeAgents,agent];if(!next.length){setError("함께 작업할 에이전트를 하나 이상 선택해주세요.");return;}if(channel===agent)setChannel("main");void action({action:"agents",agents:next});}
  // 방이 열리면 방마다 자기 대화만 본다. 메인에는 대장과 나눈 이야기만 남는다.
  const messages=project?.messages.filter(m=>!roomsOn||(room==="main"?["main","chief"].includes(m.channel??"main"):(m.channel??"main")===room))??[];
  // 이 대장간의 마지막 말이 달그락의 답이고 그 앞에 내 말이 있으면, 그 답은 다시 받을 수 있다
  const conceptAt=project&&room==="main"?conceptAnchors(messages,project.concepts??[]):new Map<string,NonNullable<LocalProject["concepts"]>>();
  const openConcept=()=>{if(!project)return;setWorkbench(project.id,true,CONCEPT_ITEM_ID);setPanelHidden(false);};
  const refAnchor=project&&room==="main"?referenceAnchor(messages,project.references??[]):null;
  const lastAnswerId=(()=>{const here=messages.filter(m=>!m.auto&&(m.channel??"main")===(room==="main"?"main":room));const tail=here.at(-1);const before=here.at(-2);return tail&&before&&tail.role==="assistant"&&before.role==="user"?tail.id:null;})();
  const activeSpeaker=channel==="main"?"chief":channel;
  // 아이디어 분석을 저장한 말 아래에 그래프 카드를 그린다(가장 최근 것만 펼친다). 방금 끝난 턴의 '한 일'은 마지막 답 아래에.
  // 대화는 이야기만 한다. 설계를 바꾼 말 아래에는 "설계 정리가 바뀌었어요" 칩 한 줄만 두고, 내용은 옆의 '설계 정리' 문서가 보여 준다(lib/design-doc.ts).
  const docChips=useMemo(()=>chipCarriers(messages,project?.scope?.analysis),[project?.messages,project?.scope?.analysis,roomsOn,room]);// eslint-disable-line react-hooks/exhaustive-deps
  const docChanged=useMemo(()=>latestChanges(project),[project?.messages,project?.docPending]);// eslint-disable-line react-hooks/exhaustive-deps
  const hasDoc=items.some(i=>i.id===DOC_ITEM_ID);
  const [docFocus,setDocFocus]=useState<DocFocus>(null);
  // 사람의 승인을 기다리는 것(회로·3D·대장간 입장·빌드 시작)과 막힌 이유. 카드와 입력창 위 고정 줄이 같이 쓴다.
  const approval=project&&room==="main"?waitingApproval(project):null;
  const openItem=(id:string)=>{if(!project)return;setWorkbench(project.id,true,id);setPanelHidden(false);};
  const askDalgrak=connectorOnly?(text:string)=>{if(!busy&&!helperLive)setStarter({id:"approval-"+Date.now(),text,instruction:false});}:null;
  const whyNot=approval&&<ApprovalReason block={approval.block} busy={!!busy||!!helperLive} onItem={openItem} onAsk={askDalgrak}/>;
  const openDoc=(section?:string)=>{if(!project)return;setWorkbench(project.id,true,DOC_ITEM_ID);setPanelHidden(false);setDocFocus(section?{section,nonce:Date.now()}:null);};
  // 안 본 바뀜: 칩이 달린 가장 최근 말을 아직 문서에서 보지 않았으면 단추에 점을 찍는다. 문서를 열어 보면 지운다.
  const docMark=hasDoc?latestChangeMark(docChips,messages):null;
  const docUnseen=prefsReady&&!!docMark&&!seenMarks.includes(docMark);
  const viewingDoc=viewing&&selectedItem?.id===DOC_ITEM_ID;
  useEffect(()=>{if(project&&viewingDoc&&docUnseen&&docMark)markSeen(project.id,[docMark]);},[project?.id,viewingDoc,docUnseen,docMark]);// eslint-disable-line react-hooks/exhaustive-deps
  // 달그락이 스케치(3D 도형·그림)를 띄우면 작업대에서 바로 연다. 대화가 어느 길(웹 안의 AI·연결 앱·커넥터)로 오든 같게, 저장된 스케치가 바뀐 것을 보고 연다.
  const conceptStamp=project?.concepts?.length?project.concepts[project.concepts.length-1].id+"@"+project.concepts[project.concepts.length-1].createdAt:"";
  const conceptSeen=useRef<Record<string,string>>({});
  useEffect(()=>{if(!project)return;const id=project.id;const before=conceptSeen.current[id];conceptSeen.current[id]=conceptStamp;if(before===undefined||before===conceptStamp||!conceptStamp)return;setWorkbench(id,true,CONCEPT_ITEM_ID);setPanelHidden(false);},[project?.id,conceptStamp]);// eslint-disable-line react-hooks/exhaustive-deps
  // 이름은 목록에서 바로 고친다. 먼저 화면에 반영하고 서버가 거절하면 되돌린다.
  async function renameTo(id:string,name:string) {
    const trimmed=name.trim();setRenaming(null);
    const before=projects.find(p=>p.id===id);
    if(!before||!trimmed||trimmed===before.name)return;
    setProjects(ps=>ps.map(p=>p.id===id?{...p,name:trimmed}:p));
    try{
      const r=await fetch("/api/projects/"+id,{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({name:trimmed})});
      if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error??"이름을 바꾸지 못했어요.");
    }catch(e){setError(e instanceof Error?e.message:"이름을 바꾸지 못했어요.");setProjects(ps=>ps.map(p=>p.id===id?{...p,name:before.name}:p));}
  }
  // 끌어놓기와 Alt+방향키가 같은 길을 쓴다. 마우스를 못 쓰는 사람도 순서를 바꿀 수 있어야 한다.
  async function moveProject(id:string,toIndex:number) {
    const from=projects.findIndex(p=>p.id===id);
    if(from<0)return;
    const to=Math.max(0,Math.min(projects.length-1,toIndex));
    if(from===to)return;
    const next=[...projects];next.splice(to,0,...next.splice(from,1));
    setProjects(next);
    try{
      const r=await fetch("/api/projects",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({order:next.map(p=>p.id)})});
      if(!r.ok)throw new Error("순서를 저장하지 못했어요.");
    }catch{setError("순서를 저장하지 못했어요. 새로고침하면 이전 순서로 돌아가요.");}
  }
  // 프로젝트 없이도 열 수 있어야 한다. 프로젝트 안에서만 고칠 수 있으면 "장비는 한 번
  // 정해두고 계속 쓴다"가 성립하지 않는다. 프로젝트가 없으면 계정 프로필만 다룬다.
  const openProfile=async()=>{
    if(workflow){setProfileScope("project");setProfile(workflow.profile);setShowProfile(true);return;}
    setHub("gear");return;
    try{const r=await fetch("/api/me/profile",{cache:"no-store"});const b=r.ok?await r.json():null;if(b?.profile)setProfile({...emptyProfile(),...b.profile});}catch{/* 계정 프로필이 아직 없으면 빈 값으로 시작한다. */}
  };
  async function saveProfile() {
    if(profileScope==="project"){void action({action:"profile",profile});return;}
    if(busy)return;setBusy("제작 프로필을 저장하고 있어요");setError("");
    try{
      const r=await fetch("/api/me/profile",{method:"PUT",headers:{"content-type":"application/json"},body:JSON.stringify(personPart(profile))});
      if(r.status===401){window.location.assign("/login");return;}
      if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error??"저장하지 못했어요.");
      setShowProfile(false);
      if(profile.printerAccess==="makerspace"||profile.printerAccess==="none")setHub("place");
    }catch(e){setError(e instanceof Error?e.message:"저장하지 못했어요.");}
    finally{setBusy("");}
  }
  const resize=(key:keyof typeof layout.sizes,value:number)=>layout.resize(key,value,showArtifacts);
  return <LearnModeContext.Provider value={workflow?.profile.learningMode===true}><main style={layout.style} className={"forge-app resizable-workspace "+(showArtifacts?"":"artifacts-hidden")+(navOpen?" nav-open":"")}>
    <header className="top-bar"><button className="brand" onClick={()=>switchProject(null)} disabled={!!busy} aria-label="달그락 대장간 · 새로운 아이디어로 이동"><img src="/characters/idle.png" alt=""/><span>달그락 대장간<em className="beta-badge">베타</em></span></button><nav className="top-nav" aria-label="주요 메뉴">{VILLAGE_OPEN && <a className="village-link" href="/find/home" title="내 대장간을 꾸미고, 다른 사람의 대장간에 놀러 가요">달그락 마을</a>}<button className={"my-workshop"+(myCount?" has-turn":"")} onClick={()=>{setShowWorkshop(true);setNavOpen(false);}}>내 공방{myCount>0&&<em className="turn-badge" aria-label={`내가 확인할 것 ${myCount}개`}>{myCount}</em>}</button></nav></header>
    <aside className="sidebar" id="project-sidebar" aria-label="프로젝트 탐색">
      <button className="nav-close" aria-label="프로젝트 목록 닫기" onClick={()=>setNavOpen(false)}><IconClose/></button>
            <button className="nav-caption projects-toggle" aria-expanded={preferences.projectsOpen} aria-controls="project-folders" onClick={toggleProjects}><span><IconChevron open={preferences.projectsOpen}/> 프로젝트</span><span>{projects.length}{viewer.kind==="user"&&viewer.projectLimit?`/${viewer.projectLimit}`:""}</span></button>
      {preferences.projectsOpen&&<nav className="project-tree" id="project-folders" data-tour="projects" aria-label="프로젝트 목록">{projects.map((p,index)=>{
        const w=workflowFor(p);const progress=projectProgress(p);const expanded=preferences.expanded.includes(p.id);const active=p.id===selectedId;
        return <section className={"project-folder "+(active?"active-folder":"")} key={p.id}>
          <div className={"folder-heading"+(dragId===p.id?" dragging":"")} draggable={!renaming&&!busy}
            onDragStart={e=>{setDragId(p.id);e.dataTransfer.effectAllowed="move";}}
            onDragOver={e=>{if(dragId&&dragId!==p.id)e.preventDefault();}}
            onDrop={e=>{e.preventDefault();if(dragId&&dragId!==p.id)void moveProject(dragId,index);setDragId(null);}}
            onDragEnd={()=>setDragId(null)}>
            <button className="folder-toggle" aria-label={p.name+" 작업실 "+(expanded?"접기":"펼치기")} aria-expanded={expanded} aria-controls={"rooms-"+p.id} onClick={()=>toggleFolder(p.id)}><IconChevron open={expanded}/></button>
            {renaming===p.id
              ? <input className="folder-rename" autoFocus defaultValue={p.name} maxLength={80} aria-label={p.name+" 이름 바꾸기"}
                  onBlur={e=>void renameTo(p.id,e.target.value)}
                  onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void renameTo(p.id,e.currentTarget.value);}if(e.key==="Escape"){e.preventDefault();setRenaming(null);}}}/>
              : <button className="folder-name" aria-current={active?"page":undefined} disabled={!!busy} title={p.name+" · 두 번 누르면 이름 바꾸기, Alt+방향키로 순서 바꾸기"} onClick={()=>switchProject(p.id)}
                  onDoubleClick={()=>setRenaming(p.id)}
                  onKeyDown={e=>{if(e.key==="F2"){e.preventDefault();setRenaming(p.id);}if(e.altKey&&(e.key==="ArrowUp"||e.key==="ArrowDown")){e.preventDefault();void moveProject(p.id,index+(e.key==="ArrowUp"?-1:1));}}}>
                  <ProgressRing percent={progress.percent} blocked={progress.blocked}/><span>{p.name}<small><ReleaseBadge project={p} compact/>{progress.blocked?"꼭 고칠 것 · ":""}{phaseNames[w.phase]} · {progress.percent}%</small><TeamDots project={p} live={liveRooms(p,{active:serverActive,local:active&&helperLive?(room==="main"?"chief":room as AgentId):null})} shortNames={preferences.shortNames}/></span></button>}
            <button className="folder-rename-button" aria-label={p.name+" 이름 바꾸기"} title="이름 바꾸기" disabled={!!busy} onClick={()=>setRenaming(p.id)}><IconPencil/></button>
            <button className="folder-delete" aria-label={p.name+" 삭제"} title="프로젝트 삭제" disabled={!!busy} onClick={()=>setDeleting(p)}><IconTrash/></button></div>
          {expanded&&(()=>{const b=viewBoard(boardOf(p));const on=w.phase==="workshop"||b.rooms.some(r=>r.room!=="chief");const badge=(a:AgentId)=>{const n=b.rooms.find(r=>r.room===a)?.myTurn??0;return n>0?<em className="turn-badge" aria-label={`내 차례 ${n}개`}>{n}</em>:null;};const list=(on?withHardwareLead(Array.from(new Set<AgentId>([...w.activeAgents,...b.rooms.map(r=>r.room).filter(r=>r!=="chief")]))):[]).sort((x,y)=>TEAM_ORDER.indexOf(x)-TEAM_ORDER.indexOf(y));
            return <nav className="rooms project-rooms" id={"rooms-"+p.id} aria-label={p.name+" 대장간"}><button disabled={!!busy} className={active&&room==="main"?"selected":""} aria-current={active&&room==="main"?"page":undefined} onClick={()=>switchProject(p.id,"main")}><span className="agent-dot dot-chief"/>{agentName("chief",preferences.shortNames)}{badge("chief")}</button>{list.map(a=><Fragment key={a}><button disabled={!!busy} className={(active&&room===a?"selected":"")+(a==="hw"||a==="me"?" sub-room":"")} aria-current={active&&room===a?"page":undefined} onClick={()=>switchProject(p.id,a)}><span className={"agent-dot dot-"+a}/>{agentName(a,preferences.shortNames)}{badge(a)}</button></Fragment>)}</nav>;})()}
        </section>;
      })}{!projects.length&&!loading&&<p className="muted empty-projects">첫 아이디어를 이야기하면 프로젝트 폴더가 생겨요.</p>}</nav>}
      <button className="new-project" onClick={()=>switchProject(null)} disabled={!!busy}><IconPlus/> 새로운 아이디어</button>
      <StartChecklist projects={projects} path={aiPath} onAnalysis={()=>{const target=project??projects[0];switchProject(target?target.id:null);}} onInstruction={()=>{const target=(project&&wantsInstruction(project)?project:null)??projects.find(wantsInstruction)??project??projects[0];if(target)window.location.assign(`/instruction?p=${target.id}`);else switchProject(null);}} onIdea={()=>switchProject(null)} onProfile={()=>void openProfile()} onConnect={()=>{if(project)setHub("ai");else switchProject(null);}}/><div className="sidebar-bottom" data-tour="settings"><span className="online-dot"/> {viewer.kind==="user"?viewer.name+"의 작업 공간":"내 작업 공간"}{viewer.kind==="user"&&viewer.credit?.web&&<button type="button" className="credit-line" onClick={()=>setHub("ai")} title="웹 안의 달그락 AI와 대화할 때만 줄어요. 내 AI(커넥터·연결 앱)로 쓰면 줄지 않아요.">달그락 AI 잔액 약 {Math.round(viewer.credit.balanceUsd*1400).toLocaleString("ko-KR")}원</button>}{viewer.kind==="operator"&&<a className="admin-link" href="/admin"><IconPeople/> 참여자 관리</a>}<button className="me-button" data-tour="ai-connect" onClick={()=>setHub("skill")}><IconPerson/> {viewer.kind==="user"?viewer.name:"내 계정"}</button></div>
    </aside>
    <div className="sidebar-resizer" aria-hidden="true"/>
    <section className="chat-panel" id="chat-panel" aria-label="대화">
      <header className="chat-header"><button className="nav-toggle" aria-label="프로젝트 목록 열기" aria-expanded={navOpen} onClick={()=>setNavOpen(o=>!o)}><IconMenu/></button><div><h1 title={project?.name??"새로운 아이디어"}>{project?.name??"새로운 아이디어"}</h1><span className="breadcrumb">{project&&<ReleaseBadge project={project}/>}{!project?"대장 달그락과 이야기하기":agentName(room==="main"?"chief":room as AgentId,preferences.shortNames)+" 대장간"}</span></div>{project&&<div className="header-actions">{workshop&&<IssueButton/>}{hasDoc&&<button className={"workbench-toggle doc-toggle"+(docUnseen?" has-new":"")} aria-pressed={viewingDoc} aria-controls="workbench-panel" onClick={()=>{if(viewingDoc)setPanelHidden(true);else openDoc();}} title="조가 받아 적은 설계 정리"><JoMark size={18}/> 설계 정리{docUnseen&&<em className="new-dot" role="img" aria-label="안 본 바뀜이 있어요"/>}</button>}<button className={"workbench-toggle files-toggle"+(hasDoc?" beside-doc":"")+(newMarks.length?" has-new":"")} aria-pressed={showArtifacts&&panelMode==="files"&&!viewingDoc} onClick={()=>{if(showArtifacts&&panelMode==="files"&&!viewing)setPanelHidden(true);else{setPanelMode("files");setPanelHidden(false);setWorkbench(project.id,false,selectedItem?.id??"");}}}>파일{items.length>0&&<span>{items.length}</span>}{newMarks.length>0&&<em className="new-dot" role="img" aria-label={`새로 온 것 ${newMarks.length}개`}/>}</button><button data-tour="workbench-button" className={"workbench-toggle"+(board.nextForPerson?" has-new":"")} aria-pressed={showArtifacts&&panelMode==="status"} aria-controls="workbench-panel" onClick={()=>{if(showArtifacts&&panelMode==="status"&&!viewing)setPanelHidden(true);else{setPanelMode("status");setPanelHidden(false);setWorkbench(project.id,false,selectedItem?.id??"");}}}><IconDesk/> 작업대{board.rooms.reduce((n,r)=>n+r.myTurn,0)>0&&<span>{board.rooms.reduce((n,r)=>n+r.myTurn,0)}</span>}</button></div>}</header>
      {project&&board.nextForPerson&&!(roomsOn&&room===board.nextForPerson.room)&&<button className="next-banner" onClick={()=>{if(board.nextForPerson!.cardId==="parts-order"){setWorkbench(project.id,true,"document:bom");setPanelHidden(false);}else switchProject(project.id,board.nextForPerson!.room==="chief"?"main":board.nextForPerson!.room);}}><span className="turn-badge">내 차례</span><b>{board.nextForPerson.title}</b><span>{board.nextForPerson.cardId==="parts-order"?"구매 장부에서 할 일이 있어요":agentName(board.nextForPerson.room,preferences.shortNames)+" 대장간에서 기다리고 있어요"}</span><em>가기</em></button>}
      <div className="chat-scroll" role="log" aria-label="프로젝트 대화" aria-live="polite">
        {!project&&!loose.length&&!helperLive&&<div className="welcome"><LiveCharacter label="대장 달그락 캐릭터"/><p className="eyebrow">YOUR IDEA, OUR NEXT PROJECT</p><h2>무엇을 만들어볼까요?</h2>{connectorOnly?<p>만들고 싶은 것을 아래에 적어주세요.<br/>대장 달그락이 질문하며 함께 구체화하고, 프로젝트 폴더를 만들어요.</p>:<p>운영자 계정에서는 AI와 대화할 수 없어요.<br/>참여자 관리에서 본인 이름으로 링크를 만들어 그 계정으로 시작해 주세요.</p>}</div>}
        {project&&<div className="project-intro"><span className="pill">{phaseNames[phase]}</span><p>{project.oneLiner}</p></div>}
        {project&&<ReleaseBar project={project}/>}
        {project&&roomsOn&&guide&&<RoomIntro guide={guide} name={r=>agentName(r,preferences.shortNames)} avatar={<Avatar agent={guide.room}/>} busy={!!busy} onOpenItem={id=>{setWorkbench(project.id,true,id);setPanelHidden(false);}} onGo={r=>switchProject(project.id,r==="chief"?"main":r)}/>}
        {project&&carriedFor===project.id&&loose.filter(m=>m.turnId!==helperLive?.turnId).map((m,i)=><article key={"carried"+i} className={"chat-message "+m.role+(m.role==="assistant"?" agent-chief":"")}>{m.role==="assistant"?<Avatar agent="chief"/>:null}<div className="message-body"><div className="message-meta"><strong>{m.role==="user"?"나":agentName("chief",preferences.shortNames)}</strong></div><MessageText files={fileLinks} text={m.text}/></div></article>)}
        {project&&carriedFor===project.id&&loose.length>0&&<p className="carried-note">여기까지는 프로젝트를 만들기 전에 나눈 대화예요. 이 화면에만 남아 있고, 다른 프로젝트로 옮기면 사라져요.</p>}
        {chatRows(helperLive&&regenId?messages.filter(m=>m.id!==regenId):messages).map(row=>{if(row.kind==="records"){const keys=new Set(row.records.flatMap(r=>docChips.get(r.id)??[]).map(c=>c.section));return <JoRecords key={row.id} records={row.records} files={fileLinks} onOpenDoc={hasDoc?openDoc:null} chips={SECTION_ORDER.filter(k=>keys.has(k)).map(k=>({section:k,label:SECTION_LABEL[k]}))}/>;}const m=row.message;return <Fragment key={m.id}>{m.auto&&m.cardTitle&&<div className="card-divider" role="separator"><span>{m.cardTitle}</span></div>}<article className={"chat-message "+(m.auto?"assistant agent-chief auto-order":m.role+(m.role==="assistant"?" agent-"+(m.agent??"chief"):""))}>
          {m.role==="assistant"||m.auto?<Avatar agent={m.auto?"chief":m.agent??"chief"}/>:null}
          <div className="message-body"><div className="message-meta"><strong>{m.auto?agentName("chief",preferences.shortNames)+"의 전달":m.role==="user"?"나":agentName(m.agent??"chief",preferences.shortNames)}</strong>{m.mode==="evaluate"&&<span className="pill unknown">Evaluator</span>}{workshop&&channel==="main"&&m.channel&&m.channel!=="main"&&<small>{agentName(m.channel,preferences.shortNames)} 작업실에서 공유</small>}<time>{new Date(m.createdAt).toLocaleTimeString("ko-KR",{hour:"2-digit",minute:"2-digit"})}</time></div><MessageText files={fileLinks} text={m.attachments?.length?m.text.replace(/\n\n\(사진 \d+장을 함께 보냈어요\)$/,""):m.text}/>{hasDoc&&docChips.has(m.id)&&<div className="doc-chips" role="group" aria-label="설계 정리에서 바뀐 곳"><span>설계 정리가 바뀌었어요</span>{docChips.get(m.id)!.map(c=><button type="button" key={c.section} onClick={()=>openDoc(c.section)}>{c.label}</button>)}</div>}{m.steps?.length?<TurnSteps steps={m.steps}/>:recentSteps&&m.id===recentSteps.messageId?<TurnSteps steps={recentSteps.steps}/>:null}{m.work&&<HelperWorkPanel work={m.work} full={turnWork[m.work.jobId]}/>}{m.attachments?.length?<div className="message-images">{m.attachments.map((a,i)=><a href={a.dataUrl} download={a.name} title={a.name} key={i}><img src={a.dataUrl} alt={a.name}/><span>{a.name}</span></a>)}</div>:null}{m.shared&&workshop&&<span className="shared-tag">팀 공통 기록에 공유됨</span>}{m.role==="assistant"&&!m.auto&&<MessageActions text={m.text} busy={!!busy||!!helperLive} onRegenerate={connectorOnly&&m.id===lastAnswerId?()=>{const mine=messages.filter(x=>x.role==="user").at(-1);if(!mine)return;setRegenId(m.id);setStarter({id:"regen-"+Date.now(),text:mine.text.slice(0,4000),instruction:false,regenerate:true});}:null}/>}</div>
        </article>{conceptAt.get(m.id)&&<ConceptInChat concepts={conceptAt.get(m.id)!} onOpen={openConcept}/>}{project&&room==="main"&&m.id===refAnchor&&<ReferenceGallery references={project.references??[]} busy={!!busy} canAsk={connectorOnly} onAction={input=>void action(input)} onFindPhotos={text=>{if(!busy)setStarter({id:"refs-"+Date.now(),text,instruction:false});}}/>}</Fragment>;})}
        {project&&room==="main"&&phase==="brainstorm"&&!(connectorOnly&&(wantsInstruction(project)||ideaBuilding(project)))&&(()=>{const card=stageCardFor(project);const pf=workflow!.profile;const hard=card.kind==="hardware"||card.kind==="both";
          const done=(k:string)=>k==="coreBehavior"?!!pf.coreBehavior.trim():k==="tools"?pf.toolsConfirmed:k==="firmwareExperience"?pf.firmwareExperience!=="unanswered":k==="codingExperience"?(pf.devProfile?.codingExperience??"unanswered")!=="unanswered":k==="whereToRun"?(pf.devProfile?.os??"unanswered")!=="unanswered":k==="whatToMake"?!!project.idea.trim():false;
          // 다 채운 체크리스트를 계속 띄우면 길잡이가 아니라 잔소리가 된다. 남은 항목이 있을 때만 둔다.
          // 연결한 AI와 이야기하는 화면에서는 다음에 할 말을 대장 달그락이 이끄므로, 다 찼으면 카드를 아예 접는다.
          const left=card.checklist.filter(c=>!done(c.key));
          if(!left.length)return null;
          // 폰에서는 이 카드가 늘 마지막 말 아래에 붙어 대화를 밀어냈다. 한 줄로 접을 수 있게 하고, 좁은 화면에서는 대화가 있으면 접어 둔다.
          return <FoldCard projectId={project.id} kind="checklist" label={`체크리스트 ${left.length}개 남았어요`} hasMessages={messages.length>0}><div className="intake-card"><strong>{card.title}</strong><p>{card.description}</p><div className="intake-status">{card.checklist.map(c=><span key={c.key} className={done(c.key)?"complete":""}>{done(c.key)?"✓":"○"} {c.label}</span>)}</div><button onClick={()=>hard?void openProfile():setHub("skill")} disabled={!!busy}>{card.action}</button><p className="connector-hint">{card.readyHint}</p></div></FoldCard>;})()}
        {project&&room==="main"&&connectorOnly&&gateState(project)==="need_person"&&<div className="stage-card" data-approval-card><strong>아이디어 분석을 확인해 주세요.</strong><p>괜찮으면 빌드 시작을 눌러 주세요. 바꿀 것이 있으면 먼저 말해 주세요.</p><button className="primary" disabled={!!busy||!!helperLive} onClick={()=>void action({action:"build_start"})}>빌드 시작</button><button onClick={()=>openDoc("analysis")}>설계 정리 보기</button></div>}
        {project&&room==="main"&&phase==="circuit"&&<div className="stage-card" data-approval-card><span className="pill">먼저, 회로</span><strong>회로 방향을 확인해주세요.</strong><p>오른쪽 회로도에서 연결과 미확정 항목을 검토하고 변경할 부분은 채팅으로 논의해요.</p>{whyNot}<button className="primary" disabled={!!busy||!!approval?.block} onClick={()=>action({action:"approve_circuit"})}>회로 방향 승인 · 3D 목업 만들기</button><button disabled={!!busy} onClick={()=>action({action:"reopen"})}>아이디어·회로 다시 논의</button></div>}
        {project&&room==="main"&&phase==="mockup"&&<div className="stage-card" data-approval-card><strong>돌려보고, 형태를 확인해주세요.</strong><p>회로에 맞춘 치수 목업입니다. 실제 부품 크기와 착용감은 제작 단계에서 확인해요.</p>{whyNot}<button className="primary" disabled={!!busy||!!approval?.block} onClick={()=>action({action:"approve_mockup"})}>3D 방향 승인 · 작업 나누기</button><button disabled={!!busy} onClick={()=>action({action:"reopen"})}>설계 변경 논의</button></div>}
        {project&&room==="main"&&phase==="handoff"&&<div className="handoff-card" data-approval-card><h3>함께 만들 달그락 팀이에요.</h3><p>아이디어 범위에 맞춰 제안했어요. 함께할 달그락을 직접 고를 수 있어요.</p><div className="agent-cards">{(["hw","sw","me","id"] as AgentId[]).map(a=><label key={a}><Avatar agent={a}/><strong>{agentName(a,preferences.shortNames)}</strong><small>{AGENTS[a].title}</small><input type="checkbox" aria-label={agentName(a,preferences.shortNames)+" 선택"} checked={workflow!.activeAgents.includes(a)} disabled={!!busy} onChange={()=>toggleAgent(a)}/></label>)}</div><p>작업대의 '작업목록'과 '부품목록'을 확인했으면 준비된 작업부터 시작해요. 부품이 없어도 코드·설계 논의를 진행할 수 있어요.</p>{whyNot}<button className="primary" disabled={!!busy||!!approval?.block} onClick={()=>action({action:"enter_workshop"})}>대장간 입장</button></div>}
        {!project&&loose.filter(m=>m.turnId!==helperLive?.turnId).map((m,i)=><article key={"loose"+i} className={"chat-message "+m.role+(m.role==="assistant"?" agent-chief":"")}>{m.role==="assistant"?<Avatar agent="chief"/>:null}<div className="message-body"><div className="message-meta"><strong>{m.role==="user"?"나":agentName("chief",preferences.shortNames)}</strong></div><MessageText files={fileLinks} text={m.text}/></div></article>)}
        {helperLive&&!project&&<article className="chat-message user"><div className="message-body"><div className="message-meta"><strong>나</strong></div><MessageText files={fileLinks} text={helperLive.user}/></div></article>}
        {helperLive&&<article className={"chat-message assistant agent-"+(room!=="main"?room:"chief")} aria-live="polite"><Avatar agent={room!=="main"?room as AgentId:"chief"} busy/><div className="message-body"><div className="message-meta"><strong>{agentName(room!=="main"?room as AgentId:"chief",preferences.shortNames)}</strong></div>{helperLive.text&&<MessageText files={fileLinks} text={helperLive.text}/>}<LiveStatus live={helperLive}/></div></article>}
        {busy&&<div className="thinking-message" role="status"><Avatar agent={activeSpeaker} busy/><div><strong>{busy}</strong><p>필요한 정보를 살펴보고 있어요<span className="loading-dots">…</span></p></div></div>}
        {!helperLive&&conceptAt.get("")&&<ConceptInChat concepts={conceptAt.get("")!} onOpen={openConcept}/>}
        {project&&room==="main"&&!helperLive&&!refAnchor&&(project.references??[]).some(r=>r.mode==="undecided")&&<ReferenceGallery references={project.references??[]} busy={!!busy} canAsk={connectorOnly} onAction={input=>void action(input)} onFindPhotos={text=>{if(!busy)setStarter({id:"refs-"+Date.now(),text,instruction:false});}}/>}
        {project&&roomsOn&&guide&&!helperLive&&<RoomNow guide={guide} name={r=>agentName(r,preferences.shortNames)} busy={!!busy} live={liveNow} onGo={r=>switchProject(project.id,r==="chief"?"main":r)} onStart={(r,title)=>{if(busy)return;if(r!==guide.room)switchProject(project.id,r==="chief"?"main":r);setStarter({id:"start-"+Date.now(),text:startText(title),instruction:false});}} askCard={id=>{const c=board.cards.find(x=>x.id===id);return c?<div key={c.id} className="room-card turn-person"><div><small>내 차례</small><strong>{c.title}</strong><p>{c.ask}</p></div>{c.id==="parts-order"?<button className="primary" onClick={()=>{setWorkbench(project.id,true,"document:bom");setPanelHidden(false);}}>구매 장부 열기</button>:<CardPrompt card={c} busy={!!busy} onAnswer={body=>boardAction({action:"answer",...body})}/>}</div>:null;}}/>}
        {loading&&<p className="loading-text">저장한 프로젝트를 불러오고 있어요…</p>}<div ref={end}/>
      </div>
      
      <footer className="composer-area" data-tour="composer" id="composer-area">{error&&<div role="alert" className="error-banner">{error}<button onClick={()=>setError("")}>닫기</button></div>}
        {project&&approval&&(approval.action!=="build_start"||connectorOnly)&&<ApprovalBar approval={approval} busy={!!busy||(approval.action==="build_start"&&!!helperLive)} watch={project.id+":"+messages.length+":"+loading} onApprove={a=>void action({action:a})} onItem={openItem} onAsk={askDalgrak}/>}
        {connectorOnly&&room==="main"&&project&&wantsInstruction(project)&&<FoldCard projectId={project.id} kind="instruction" label="내 조립 설명서 받기" hasMessages={messages.length>0}><InstructionCard path={aiPath} busy={!!helperLive} onStep={()=>void action({action:"start_mode",mode:"step"})} onStart={()=>setStarter({id:String(Date.now()),text:INSTRUCTION_TEXT,instruction:true})}/></FoldCard>}{connectorOnly?<HelperComposer send={starter} onConnect={()=>setHub("ai")} onPath={setAiPath} onActive={turns=>setServerActive(cur=>JSON.stringify(cur)===JSON.stringify(turns)?cur:turns)} speaker={agentName(room!=="main"?room as AgentId:"chief",false)} project={project} channel={room} placeholder={workshop?(channel==="main"?"달그락 팀":agentName(channel,preferences.shortNames))+"에게 이야기해주세요…":"머릿속 아이디어를 들려주세요."} suggestion={room!=="main"?null:suggestNext(project)} onProject={accept} onLive={setHelperLive} onTurnEnd={helperTurnEnd}/>:<div className="connector-composer"><strong>운영자 계정에서는 AI와 대화할 수 없어요</strong><p>대화는 참여자 계정의 입력칸 하나로만 해요. <a href="/admin">참여자 관리</a>에서 본인 이름으로 링크를 만들어 그 계정으로 들어와 주세요. 기록·설계·파일 보기와 승인은 여기서 그대로 할 수 있어요.</p></div>}{/* 'AI가 만들었으니 확인해 주세요' 알림은 화면 곳곳에 두지 않는다. 처음 들어온 화면(아직 프로젝트가 없는 새 아이디어 화면) 아래 이 한 줄만 둔다. 실제 위험(전원·배터리·열)과 실물로 확인하지 않은 파일의 알림은 그 자리에 그대로 있다. */}
        {!project?<p className="composer-footnote quiet-notice">AI가 내는 설계는 틀릴 수 있어요. 사거나 만들기 전에 화면에서 한 번 확인해 주세요.</p>:project.lastAgentMode==="mock"?<p className="composer-footnote">Mock · 실제 AI 분석 없이 기록만 저장됩니다.</p>:null}
      </footer>
    </section>
    {showArtifacts&&project&&<>
      <ResizeHandle className="workbench-resizer" controls="workbench-panel" label="작업대 크기 조절" axis={layout.stacked?"y":"x"} reverse value={layout.stacked?layout.sizes.workbenchHeight:layout.sizes.workbench} min={layout.stacked?180:280} max={layout.stacked?800:1000} onResize={v=>resize(layout.stacked?"workbenchHeight":"workbench",v)} onReset={()=>resize(layout.stacked?"workbenchHeight":"workbench",layout.stacked?360:460)}/>
      {viewing?<WorkbenchPanel key={project.id} onHide={()=>setPanelHidden(true)} project={project} items={items} selected={selectedItem.id} busy={!!busy} onSelect={id=>setWorkbench(project.id,true,id)} onClose={()=>setWorkbench(project.id,false,selectedItem.id)} onAction={action} ownerName={viewer.kind==="user"?viewer.name:"나"} newMarks={newMarks} shortNames={preferences.shortNames} connectorOnly={connectorOnly} onProject={putProject} docChanged={docChanged} docFocus={docFocus} onBoard={boardAction} onOrders={body=>personPost("/orders",body)}/>:<StatusPanel key={project.id+"-status"} mode={panelMode} project={project} board={board} items={items} newMarks={newMarks} shortNames={preferences.shortNames} busy={!!busy} onRoom={r=>switchProject(project.id,r==="chief"?"main":r)} onOpenItem={id=>setWorkbench(project.id,true,id)} onAction={action} auto={autoStatus(boardOf(project),workflow?.activeAgents??[])} onBoard={boardAction} onProjectSettings={()=>void openProfile()} onDevConnect={()=>setConnectTab("dev")} activeRoom={room==="main"?"chief":room as AgentId} liveRooms={liveNow} onMarkFile={(itemId,action)=>void personPost("/files/mark",{itemId,action})} onDecide={(proposalId,decision)=>void personPost("/revision",{action:decision,proposalId})} onVerify={body=>personPost("/verify",body)} onClose={()=>setPanelHidden(true)}/>}
    </>}
    
    {project&&<IssueDialog project={project} onProject={putProject}/>}
    {showTutorial&&<Tour stations={tourStations} onClose={()=>{setShowTutorial(false);setTutorialSeen(true);}}/>}
    {showWorkshop&&<div className="modal-backdrop" onClick={()=>setShowWorkshop(false)}><section className="profile-modal workshop-modal" role="dialog" aria-modal="true" aria-label="내 공방" onClick={e=>e.stopPropagation()}><header><h2>내 공방</h2><button aria-label="닫기" onClick={()=>setShowWorkshop(false)}>×</button></header>
      <JoBriefing projects={projects} currentId={project?.id??null} onGo={go=>{setShowWorkshop(false);switchProject(go.projectId,go.room);if(go.panel==="ledger"){setWorkbench(go.projectId,true,"document:bom");setPanelHidden(false);}else if(go.panel==="status"){setPanelMode("status");setPanelHidden(false);}}} onTell={(pid,text)=>{const k=draftKey(pid,"main");const had=readDraft(k);writeDraft(k,had?had+"\n"+text:text);setShowWorkshop(false);switchProject(pid,"main");window.dispatchEvent(new CustomEvent("dalgrak-draft",{detail:k}));}}/>
      {project&&<ForgeScene board={board} shortNames={preferences.shortNames} activeRoom={room==="main"?"chief":room as AgentId} liveRooms={liveNow} onRoom={r=>{setShowWorkshop(false);switchProject(project.id,r==="chief"?"main":r);}}/>}
      {myProposals.length>0&&<div className="workshop-group"><h3>승인을 기다리는 수정안</h3><ul>{myProposals.map(t=><li key={t.proposal.id}><button onClick={()=>{setShowWorkshop(false);switchProject(t.project.id,"main");setPanelMode("status");setPanelHidden(false);}}><span className={"agent-dot dot-"+t.proposal.by}/><span><b>{t.proposal.title}</b><small>{t.project.name} · {t.proposal.reason}</small></span><em>작업대</em></button></li>)}</ul></div>}
      {myCount===0?<p className="muted">지금 확인할 것이 없어요.</p>:projects.filter(p=>myTurns.some(t=>t.project.id===p.id&&t.card.id!=="parts-order")).map(p=><div key={p.id} className="workshop-group"><h3>{p.name}</h3><ul>{myTurns.filter(t=>t.project.id===p.id&&t.card.id!=="parts-order").map(t=><li key={t.card.id}><button onClick={()=>{setShowWorkshop(false);switchProject(p.id,t.card.owner==="chief"?"main":t.card.owner);}}><span className={"agent-dot dot-"+t.card.owner}/><span><b>{t.card.title}</b><small>{t.card.ask}</small></span><em>{agentName(t.card.owner,preferences.shortNames)}</em></button>{t.project.id===project?.id&&<CardPrompt card={t.card} busy={!!busy} onAnswer={body=>boardAction({action:"answer",...body})}/>}</li>)}</ul></div>)}
    </section></div>}
    {hub&&<AccountHub key={hub} initialTab={hub} project={project} hasAccount={viewer.kind==="user"} settings={{shortNames:preferences.shortNames,onToggleShortNames:toggleShortNames,onTutorial:()=>{setHub(null);setShowTutorial(true);},onProjectSettings:null,onDevConnect:null,projectName:null}} onClose={()=>setHub(null)} onSaved={()=>{void fetch("/api/projects",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(b=>{if(b)setProjects(b.projects);}).catch(()=>{});}}/>}
    {deleting&&<DeleteProjectDialog project={deleting} used={projects.length} limit={viewer.kind==="user"?viewer.projectLimit??null:null} onClose={()=>setDeleting(null)} onDeleted={id=>{setDeleting(null);setProjects(ps=>ps.filter(x=>x.id!==id));if(selectedId===id)switchProject(null);}}/>}
    {connectTab&&project&&<ConnectPanel key={project.id} project={project} tab={connectTab} busy={!!busy} onTab={setConnectTab} onClose={()=>setConnectTab(null)} onAction={action} onAccount={()=>{setConnectTab(null);setHub("skill");}}/>}
    {showProfile&&project&&<ProjectSettings projectName={project.name} profile={profile} busy={!!busy} onChange={setProfile} onSave={()=>void saveProfile()} onClose={()=>setShowProfile(false)} onAccount={tab=>{setShowProfile(false);setHub(tab);}}/>}
  </main></LearnModeContext.Provider>;
}
