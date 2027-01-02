"use client";
import { VILLAGE_OPEN } from "../lib/find/village-open";
import {Fragment, useCallback, useMemo, useEffect, useRef, useState } from "react";
import type { AgentId, ChatChannel, LocalProject, MakerProfile } from "../lib/project-types";
import { TEAM_ORDER, withHardwareLead, AGENTS, agentName, emptyProfile, personPart, TOOL_OPTIONS, workflowFor } from "../lib/workflow";
import { CODING_EXPERIENCE, DEV_TOOLS, emptyDevProfile } from "../lib/dev-handoff";
import { workbenchItems } from "../lib/workbench";
import { behindLabel, behindName, liveRooms, type ActiveTurn, type BehindTurn } from "../lib/live-rooms";
import WorkbenchPanel from "./workbench-panel";
import ConnectPanel from "./connect-panel";
import AccountHub, { type HubTab } from "./account-hub";
import { INSTRUCTION_TEXT, wantsInstruction } from "./instruction-card";
import LiveCharacter from "./live-character";
import { TurnSteps } from "./turn-progress";
import { DOC_ITEM_ID, chipCarriers, latestChangeMark, latestChanges } from "../lib/design-doc";
import type { DocFocus } from "./design-doc-view";
import { ASSEMBLY_START_TEXT, BUILD_CONTINUE_TEXT, gateState } from "../lib/analysis";
import StartAsk from "./start-ask";
import { designFixes, severeFixes } from "../lib/design-fixes";
import SafetyConfirm from "./safety-confirm";
import { useKeyboard, useNarrow } from "./use-keyboard";
import { goTargets, pinnedPrimary, type GoTo } from "../lib/narrow";
import { pendingSafety } from "../lib/safety";
import { OPEN_TAB, TAB_NAME, currentTab, imagineState, isTab, primaryFor, shopGroups, startSequence, unfoundNames, whereLine, type PrimaryAct, type TabId } from "../lib/forge-tabs";
import { AskCard, BuildSurface, FixChip, ImagineSurface, PrepareSurface, PrimaryButton, TabBar, TabGlyph, TabHead, TryExits, TrySurface } from "./forge-tabs";
import DocsPanel from "./docs-panel";
import ProposalCards from "./proposal-card";
import ReplyChoices from "./reply-choices";
import { replyChoices } from "../lib/reply-choices";
import { CONTINUE_TEXT, continueOffer, lastSaid, namesContinue } from "../lib/continue-ask";
import { deliveryLabel } from "../lib/parts-list";
import type { TurnStep } from "../lib/turn-progress";
import FoldCard from "./fold-card";
import ProjectSettings from "./project-settings";
import { takeIdeaDraft } from "./seed-draft";
import { SEED_REPLY_HEAD } from "../lib/find/seed-reply";
import { autoStatus, boardOf, viewBoard } from "../lib/board";
import CardPrompt from "./card-prompt";
import MessageActions from "./message-actions";
import ReferenceGallery from "./reference-gallery";
import { referenceAnchor } from "../lib/scope";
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
import { IconChat, IconChevron, IconClose, IconCog, IconCube, IconDetail, IconPlug, IconSwap, IconWarn, IconHand, IconMenu, IconPlus, IconPencil, IconPeople, IconPerson, IconTrash } from "./icons";
import { ResultPage } from "./results-panel";
import { mockupItem, resultOf, resultRows, type ResultId } from "../lib/results";
import MessageText, { plainEntities } from "./message-text";
import HelperComposer, { type Saying, type HelperLive, type HelperTurn, type OpenTurn } from "./helper-composer";
import { HelperWorkPanel, LiveStatus } from "./helper-work";
import { HelperAsks } from "./helper-asks";
import { CallNotice, CallsPanel } from "./calls-panel";
import type { HelperAsk } from "../lib/helper-asks";
import { APPROVED_TEXT, researchTitle, turnCostLine, type CostStatus } from "../lib/turn-cost";
import { awaitingFirstAnswers } from "../lib/analysis";
import { DESIGN_RESUME_TEXT } from "../lib/web-ai/design-text";
import type { HelperActivity } from "../lib/helper-activity";
import { ideaBuilding, suggestNext } from "../lib/suggest";
import IssueDialog from "./issue-dialog";
import { ReleaseBadge } from "./release-bar";
import { isComplete } from "../lib/release";
import { OPEN_QA_EVENT } from "./person-post";
import { COMMAND_EVENT, type CommandRun } from "../lib/composer-commands";
import JoRecords, { BehindRow, JoMark } from "./jo-records";
import { chatRows } from "../lib/jo";
import { autoImplied, cardRanker } from "../lib/card-rank";
import { codeMaking } from "../lib/turn-cost";
import { CONCEPT_ITEM_ID, conceptAnchors } from "../lib/concept";
import { callsFor, previewLine, staleShopLine, type Call } from "../lib/calls";
import { actionLine } from "../lib/action-line";
import { answerWritten } from "../lib/live-answer";
import type { JoEntry } from "../lib/jo-chat";
import { joActivityEntry, joTermEntry } from "./jo-chat";
import { memosOf } from "../lib/memo";
import JoSheet, { JoButton, type JoOpen } from "./jo-sheet";
import { useProjectShape } from "./use-shape";
import { ConceptInChat } from "./concept-view";
import CrewChat, { CrewRows } from "./crew-chat";
import SetupWizard from "./setup-wizard";
import { arriveSetup } from "./setup-arrival";
import { setupLogin } from "../lib/helper-setup";
import { POWER_CARD } from "../lib/power-switch";
import { SPEC_CARD, WAY_CARD, holdApp } from "../lib/sw-brief";
import { SpecButton, SpecHost } from "./sw-spec";
import { CREW_NAME, crewRooms } from "../lib/crew-rooms";

type ViewerInfo = { kind: "operator" } | { kind: "user"; name: string; webAi: boolean; projectLimit?: number; /** 둘러보기를 이미 본 계정 */ tourSeen?: boolean; credit?: { balanceUsd: number; balanceKrw?: number; usdKrw?: number; web: boolean } | null };
// 달그락은 팀마다 색이 다르다(대장 민트, 하드웨어 붉은색, 소프트웨어 파란색, 기구설계 노란색, 제품 디자인 보라색).
const characterSrc=(agent:AgentId,frame:"idle"|"thinking_1"|"thinking_2")=>"/characters/"+(agent==="chief"?"":agent+"/")+frame+".png";
// 프로젝트 이름 아래의 달그락 점. 참여하는 달그락을 모두 늘어놓고, 지금 일하는 달그락만 자기 색으로 켠다.
// 캐릭터 그림을 쓰지 않는 까닭: 목록에서 그림이 계속 바뀌면 프로젝트가 바뀐 것처럼 읽힌다.
function TeamDots({ project, live, behind=null, shortNames }: {project:LocalProject;live:AgentId[];/** 뒤에서 하는 일의 짧은 이름 */behind?:string|null;shortNames:boolean}) {
  const w=workflowFor(project);const b=viewBoard(boardOf(project));
  const on=w.phase==="workshop"||b.rooms.some(r=>r.room!=="chief");
  const team:AgentId[]=["chief",...(on?withHardwareLead(Array.from(new Set<AgentId>([...w.activeAgents,...b.rooms.map(r=>r.room).filter(r=>r!=="chief")]))):[]).sort((x,y)=>TEAM_ORDER.indexOf(x)-TEAM_ORDER.indexOf(y))];
  // 맡은 일이 있다는 것만으로 켜지 않는다. 지금 실제로 답하고 있는 달그락만 켠다(lib/live-rooms.ts)
  const working=new Set<AgentId>(live);
  const queued=b.rooms.reduce((n,r)=>n+r.working,0);
  const mine=b.rooms.reduce((n,r)=>n+r.myTurn,0);const first=team.find(a=>working.has(a));
  const label=mine>0?"내 차례":behind?behind:first?agentName(first,shortNames).replace(" 달그락","")+" 작업 중":queued>0?"대기 "+queued+"개":"쉬는 중";
  return <span className="team-dots" aria-label={label} title={!mine&&!first&&queued>0?"달그락들이 맡은 일 "+queued+"개가 기다리고 있어요. 지금 답하고 있는 달그락은 없어요.":undefined}>{team.map(a=><i key={a} className={"team-dot dot-"+a+(working.has(a)?" is-working":"")} title={agentName(a,shortNames)+(working.has(a)?" · 작업 중":"")}/>)}<em className={mine>0?"is-mine":""}>{label}</em></span>;
}
function Avatar({ agent="chief", busy=false, large=false }: {agent?:AgentId;busy?:boolean;large?:boolean}) {
  return <span className={["avatar",large?"large":"","avatar-"+agent].join(" ")}><img src={characterSrc(agent,"idle")} alt={AGENTS[agent].name+" 캐릭터"} className={busy?"hidden":""}/>{busy&&<><img className="thinking first" src={characterSrc(agent,"thinking_1")} alt="생각하는 달그락"/><img className="thinking second" src={characterSrc(agent,"thinking_2")} alt=""/></>}<b>{AGENTS[agent].short}</b></span>;
}

/** 수정안을 승인한 뒤 화면이 대장에게 대신 보내는 말 */

// 내 말풍선에는 내가 한 말만 보인다. 화면이 대장에게 함께 보낸 맥락(단계 번호·핀·기록 번호)은 대장만 읽는다
const personText=(text:string,role:string)=>role==="user"?text.split(/\n+— 달그락이 붙인 맥락 —/)[0].replace(/\n\(사진을 함께 보냈어요\)$/,"").trimEnd():text;
// 설계·조립 단추가 보낸 말을 들고 있는 시간. 앞의 답이 끝나면 바로 보낸다. 20초 뒤에 버리던 때에는 '설계 중'으로 남고 아무것도 돌지 않았다
const STARTER_KEEP_MS=10*60_000;
/** 이 프로젝트에서 마지막에 고른 탭. 그때와 지금 있어야 할 탭이 같을 때만 쓴다 */
function keptTab(project:LocalProject):TabId|undefined{try{const v=JSON.parse(localStorage.getItem(`dalgeurak-tab:${project.id}`)??"null") as {tab?:string;now?:string}|null;return v&&v.now===currentTab(project)&&isTab(v.tab)?v.tab:undefined;}catch{return undefined;}}

export default function ProjectWorkspace() {
  const [projects,setProjects]=useState<LocalProject[]>([]);
  const [selectedId,setSelectedId]=useState<string|null>(null);
  const selectedNow=useRef<string|null>(null);selectedNow.current=selectedId;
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
  const [starter,setStarter]=useState<{id:string;text:string;instruction:boolean;regenerate?:boolean;research?:boolean}|null>(null);
  // 다시 응답 받기를 누른 답. 새 답이 오는 동안에는 옛 답을 가려 둔다(끝나면 서버가 그 자리를 새 답으로 바꾼다)
  const [regenId,setRegenId]=useState<string|null>(null);
  const [aiPath,setAiPath]=useState<"helper"|"server"|"own"|null>(null);
  // 무거운 단추(설계 받기·이어서 설계·빌드 시작) 위에 보일 예상 비용과 잔액. 입력창이 읽어 온 상태를 그대로 받는다
  const [costStatus,setCostStatus]=useState<CostStatus|null>(null);
  const noteCost=useCallback((next:CostStatus)=>setCostStatus(cur=>JSON.stringify(cur)===JSON.stringify(next)?cur:next),[]);
  // 연결 앱이 답을 흘려보내는 동안의 말풍선과, 아직 프로젝트가 없는 대화(저장할 곳이 없어 화면에만 둔다).
  const [liveTurn,setHelperLive]=useState<HelperLive|null>(null);
  // 서버가 알고 있는, 지금 답하고 있는 턴들(다른 대장간·자동 진행 포함)
  const [serverActive,setServerActive]=useState<ActiveTurn[]>([]);
  // 서버가 알고 있는, 아직 답하지 않은 내 말들과 뒤에서 하는 일들
  const [open,setOpenTurns]=useState<{turns:OpenTurn[];behind:BehindTurn[];lanes:number}>({turns:[],behind:[],lanes:0});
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
  // 다른 프로젝트로 건너가면 앞 프로젝트의 답은 그 프로젝트에서만 보인다
  const [saying,setSaying]=useState<Saying|null>(null);
  const helperLive=liveTurn&&(!liveTurn.projectId||liveTurn.projectId===project?.id)?liveTurn:null;
  // 연결 앱이 답하는 동안에도 말과 단추는 받는다(앞의 답 다음에 이어서 답한다). 웹 안의 AI는 지금까지처럼 하나씩
  const talkBusy=!!helperLive&&aiPath!=="helper";
  const items=workbenchItems(project);
  const workbenchPreference=project?preferences.workbenches[project.id]:undefined;
  const selectedItem=items.find(i=>i.id===workbenchPreference?.selected)??items[0];
  // 오른쪽 패널은 프로젝트가 있으면 늘 있다(접을 수 있다). 기본은 작업대이고, 결과물을 누르면 같은 자리에 열린다.
  const [panelHidden,setPanelHidden]=useState(true);
  // 휴대폰에서는 대화가 화면 전부다. 프로젝트 목록과 작업대은 버튼으로 여닫는 서랍이다.
  const [navOpen,setNavOpen]=useState(false);
  // 내 차례: 내가 확인해 줘야 하는 것만, 프로젝트를 가리지 않고 한곳에.
  const [showWorkshop,setShowWorkshop]=useState(false);
  // 부름(lib/calls.ts): 한 줄에 확인할 것 하나. 누르면 그 프로젝트의 그 탭, 그 자리로 바로 간다.
  const myCalls=useMemo(()=>projects.map(p=>({project:p,calls:callsFor(p)})).filter(x=>x.calls.length),[projects]);
  // 연결 앱이 묻는 허락도 같은 곳에 모은다
  const [helperAsks,setHelperAsks]=useState<HelperAsk[]>([]);const [asksShow,setAsksShow]=useState(0);
  const myCount=myCalls.reduce((n,x)=>n+x.calls.length,0)+helperAsks.length;
  const [callAt,setCallAt]=useState<{call:Call;nonce:number}|null>(null);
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
    arrivedWithTask.current=q.has("open")||q.get("from")==="instruction"||q.get("from")==="join"||fromInstruction;}
  // 둘러보기는 한 번만 저절로 뜬다. 떴다는 것은 계정에 적어(다른 기기에서도 다시 뜨지 않는다) 이 브라우저에도 적는다.
  // 대장의 답이 흘러오는 중이거나 방금(10분 안) 온 답이 있으면 그 위를 덮지 않는다.
  const [viewerReady,setViewerReady]=useState(false);
  const tourOffered=useRef(false);
  useEffect(()=>{
    if(!prefsReady||!viewerReady||tourOffered.current||preferences.tutorialSeen||arrivedWithTask.current)return;
    if(viewer.kind==="user"&&viewer.tourSeen){tourOffered.current=true;setTutorialSeen(true);return;}
    const lastReply=[...(project?.messages??[])].reverse().find(m=>m.role==="assistant");
    if(helperLive||busy||(lastReply&&Date.now()-Date.parse(lastReply.createdAt)<10*60_000))return;
    tourOffered.current=true;setShowTutorial(true);setTutorialSeen(true);
    if(viewer.kind==="user")void fetch("/api/me/tour",{method:"POST"}).catch(()=>{});
  },[prefsReady,viewerReady,preferences.tutorialSeen,viewer,helperLive,busy,project?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // 투어는 둘러보기까지만 한다. 한 장에 한 가지, 40자 안쪽. 설명서를 모달에 넣으면
  // 아무도 읽지 않는다. 실제로 하게 만드는 것은 아래 체크리스트가 맡는다.
  const tourStations: Station[] = [
    { key: "hello", title: "달그락 대장간",
      body: <p>회로도 코드도 몰라도, 머릿속 물건을 실제로 만들어요.</p>,
      actions: ({ next, close }) => <>
        <button className="primary" onClick={()=>{close();if(!project&&projects[0])switchProject(projects[0].id);}}>{projects.length?"이어 가기":"아이디어 적기"}</button>
        <button onClick={next}>둘러보기</button>
      </> },
    { key: "composer", target: "composer", title: "말하기",
      body: <p>만들고 싶은 것을 한 줄로 적어요. 대장이 설계로 바꿔요.</p> },
    { key: "tabs", target: "tabs", title: "네 단계", optional: true,
      body: <p>상상하기, 준비하기, 만들기, 써 보기. 지금 단계에 점이 찍혀요.</p> },
    { key: "jo", target: "jo", title: "조", optional: true,
      body: <p>모르는 말은 조에게 물어요. 떠오른 생각은 쪽지로 남겨요.</p> },
    { key: "workbench-button", target: "workbench-button", title: "자세히 보기", optional: true,
      body: <p>회로, 설계도, 파일이 여기 모여요.</p> },
    { key: "calls", target: "calls", title: "내 차례",
      body: <p>확인할 것이 생기면 여기에 수가 떠요. 누르면 그 자리로 가요.</p> }
  ];
  const layout=useWorkspaceLayout(showArtifacts);
  useEffect(()=>{if(layout.mobile)setPanelHidden(true);},[layout.mobile]);
  const workflow=project?workflowFor(project):null;
  const phase=workflow?.phase??"brainstorm";
  const workshop=phase==="workshop";
  // 대화는 대장과 한 줄기로만 한다. 파트 달그락의 방(채널)은 서버에 그대로 있고, 화면에서는 그 말들이
  // 이름표를 달고 이 한 줄기에 섞여 보인다. 사람이 방을 돌아다니지 않는다.
  const roomsOn=false;
  const room:ChatChannel="main";
  const hereRoom:AgentId=room==="main"?"chief":room as AgentId;
  const liveNow=liveRooms(project,{active:serverActive,local:helperLive?hereRoom:null});
  // 대장이 다른 달그락에게 넘긴 일: 대장 방에서 그 달그락의 대장간으로 바로 건너가는 길
  // ── 네 탭 ── 사람이 고른 탭이 없으면 지금 있어야 할 탭을 보인다. 단계가 넘어가면 고른 것을 지우고 따라간다.
  const [tabPick,setTabPick]=useState<Record<string,TabId>>({});
  const nowTab:TabId=project?currentTab(project):"imagine";
  const tab:TabId=project?tabPick[project.id]??nowTab:"imagine";
  // 휴대폰에서 닫았다 다시 열어도 보던 탭으로 돌아온다. 그사이 단계가 넘어갔으면(지금 있어야 할 탭이 바뀌었으면) 새 자리로 간다
  useEffect(()=>{if(!project||!tabPick[project.id])return;try{localStorage.setItem(`dalgeurak-tab:${project.id}`,JSON.stringify({tab:tabPick[project.id],now:nowTab}));}catch{/* 저장소는 없어도 된다 */}},[project?.id,tabPick,nowTab]);// eslint-disable-line react-hooks/exhaustive-deps
  const nowTabSeen=useRef<Record<string,TabId>>({});
  useEffect(()=>{if(!project)return;const before=nowTabSeen.current[project.id];nowTabSeen.current[project.id]=nowTab;if(before&&before!==nowTab)setTabPick(t=>{const next={...t};delete next[project.id];return next;});},[project?.id,nowTab]);// eslint-disable-line react-hooks/exhaustive-deps
  // 화면이 좁으면(휴대폰) 탭 화면과 대화를 한 번에 하나만 보인다. 대화와 입력창은 하나이고 어느 탭에서나 아래에 있다.
  //   - 프로젝트를 열면 대화가 먼저 보인다. 주소에 탭이 있거나, 탭·주 버튼을 누르거나, 부름이 닿으면 탭 화면이 보인다.
  //   - 입력창을 누르거나 말을 보내면 대화가 열리고, 입력창 옆의 단추나 탭을 누르면 하던 자리로 돌아온다.
  //   - 단계가 저절로 넘어가도 보고 있던 쪽(대화, 탭 화면)은 바뀌지 않는다.
  const [chatPick,setChatPick]=useState<boolean|null>(null);
  const chatOpen=!project||(chatPick??true);
  // 넓은 화면에서 탭 화면을 X로 접으면 대화가 전부를 쓴다. 접은 것은 위의 탭 그림을 누르면 다시 열린다(내용은 늘 그 탭에 있다).
  const [sideShut,setSideShut]=useState<Record<string,boolean>>({});
  const shut=!!project&&!!sideShut[project.id];
  useEffect(()=>{if(!selectedId)return;try{if(localStorage.getItem(`dalgeurak-side:${selectedId}`)==="shut")setSideShut(all=>selectedId in all?all:{...all,[selectedId]:true});}catch{/* 저장소는 없어도 된다 */}},[selectedId]);
  const keepSide=(id:string,value:boolean)=>{setSideShut(all=>({...all,[id]:value}));try{if(value)localStorage.setItem(`dalgeurak-side:${id}`,"shut");else localStorage.removeItem(`dalgeurak-side:${id}`);}catch{/* 저장소는 없어도 된다 */}};
  /** 탭 화면을 보인다: 좁은 화면에서는 대화 대신, 넓은 화면에서는 접어 둔 것을 편다 */
  const showTab=(id=project?.id)=>{setChatPick(false);if(id)keepSide(id,false);};
  /** 탭 화면을 접는다: 좁은 화면에서는 대화로 간다 */
  const hideTab=()=>{if(!project)return;if(narrow)openChat();else keepSide(project.id,true);};
  const chatPanel=useRef<HTMLElement>(null);
  const narrow=useNarrow(chatPanel);
  const keyboard=useKeyboard(narrow);
  /** 사람이 대화와 탭 화면 사이를 오갔다: 뒤로 가기가 앞 화면으로 돌아가게 주소를 하나 쌓는다 */
  const moved=useRef(false);
  /** 프로젝트를 바꾸면서 볼 쪽까지 정했을 때 그 프로젝트. 바뀐 뒤 대화로 되돌리지 않는다 */
  const pickFor=useRef<string|null>(null);
  const openChat=()=>{if(narrow&&!chatOpen)moved.current=true;setChatPick(true);};
  const tabSide=useRef<HTMLDivElement>(null);
  /* 좁은 화면에서는 대화와 탭 화면이 같은 칸에서 구른다: 대화를 보는 동안에는 맨 위로 올리지 않는다 */const chatShown=useRef(false);chatShown.current=narrow&&chatOpen;
  const toTabTop=()=>{const go=()=>{if(chatShown.current)return;tabScroll.current?.scrollTo({top:0,behavior:"instant"});tabSide.current?.scrollTo({top:0,behavior:"instant"});if(window.scrollY)window.scrollTo(0,0);};go();requestAnimationFrame(go);};
  // 지금 탭의 그림을 다시 누르면 그 탭의 맨 위로 간다
  const pickTab=(t:TabId)=>{if(!project)return;moved.current=true;showTab();if(t===tab){toTabTop();return;}setTabPick(all=>({...all,[project.id]:t}));};
  // 외형·출력 정보: 목업, 상상하기의 표, 준비하기의 출력 카드가 한 번 읽은 것을 함께 쓴다. 외형에 닿는 것이 바뀔 때만 다시 읽는다.
  const shapeStamp=useMemo(()=>{if(!project)return "";const text=JSON.stringify([project.productForm,project.housing,project.shapeRecord,project.preciseMockup,project.build?.blueprint?.units?.length,project.build?.blueprint?.components?.length,workflowFor(project).profile,project.filaments,project.bodyDesign?.updatedAt]);let h=0;for(let i=0;i<text.length;i++)h=(h*31+text.charCodeAt(i))|0;return text.length+":"+h;},[project]);
  const shape=useProjectShape(project?.id??null,shapeStamp);
  // 조: 어느 탭에서든 까치 단추 하나로 연다. 대장과의 대화와 따로다.
  const [jo,setJo]=useState<JoOpen|null>(null);
  const [memoOpen,setMemoOpen]=useState<Record<string,number>>({});
  const memoCount=project?memoOpen[project.id]??memosOf(project).filter(m=>m.status==="open").length:0;
  const openJo=(entry?:JoEntry|null,joTab?:JoOpen["tab"])=>setJo({entry:entry??null,tab:joTab,nonce:Date.now()});
  const joFor=useRef<string|null>(null);
  // 다른 프로젝트로 가면 조 서랍을 닫는다. 주소(?open=jo|memo)로 그 프로젝트의 서랍을 연 것은 닫지 않는다.
  useEffect(()=>{if(joFor.current&&joFor.current===project?.id){joFor.current=null;return;}setJo(null);},[project?.id]);
  // 부름을 누르면 그 자리로 간다: 탭을 바꾸고, 그 자리(data-call)를 화면에 올려 잠깐 비춘다
  const goCall=(p:LocalProject,call:Call)=>{setShowWorkshop(false);if(call.target==="safety")setSafetyAt(Date.now());if(call.target==="reply"){if(p.id!==selectedId){pickFor.current=p.id;switchProject(p.id);}setChatPick(true);return;}moved.current=true;if(p.id!==selectedId)pickFor.current=p.id;showTab(p.id);if(p.id!==selectedId)switchProject(p.id);setTabPick(all=>({...all,[p.id]:call.tab}));setCallAt({call,nonce:Date.now()});};
  useEffect(()=>{if(!callAt||!project)return;const name=callAt.call.target==="ask"?`ask:${callAt.call.cardId}`:callAt.call.target;let tries=0;let timer:ReturnType<typeof setTimeout>;const find=()=>{const el=document.querySelector<HTMLElement>(`[data-call="${name}"]`);if(!el){if(tries++<20)timer=setTimeout(find,120);else toTabTop();return;}for(let d=el.closest("details");d;d=d.parentElement?.closest("details")??null)d.open=true;/* 접힌 '확인할 것' 안에 있어도 그 자리까지 펼친다 */el.scrollIntoView({behavior:"smooth",block:el.offsetHeight>window.innerHeight*.55?"start":"center"});el.classList.add("call-here");const focus=el.matches("button,input")?el:el.querySelector<HTMLElement>("button:not([disabled]),input:not([disabled])");focus?.focus({preventScroll:true});timer=setTimeout(()=>el.classList.remove("call-here"),2400);};timer=setTimeout(find,60);return()=>clearTimeout(timer);},[callAt?.nonce,project?.id]);// eslint-disable-line react-hooks/exhaustive-deps
  // 현장 구매하러 갈 날짜. 주문했다고 누를 때 함께 적는다
  /** 다 주문했어요를 눌렀는데 가게에서 직접 찾아야 하는 것이 남아 있을 때: 그 이름들을 보여 주고 한 번 더 묻는다 */
  const [orderAsk,setOrderAsk]=useState<string[]|null>(null);
  const [haveAsk,setHaveAsk]=useState(false);
  /** 빌드 시작을 눌렀는데 심한 고칠 곳이 남아 있을 때: 한 번 보여 주고 고른다 */
  const [fixAsk,setFixAsk]=useState(false);
  const [visitDate,setVisitDate]=useState("");
  useEffect(()=>{if(!project){setVisitDate("");return;}try{setVisitDate(localStorage.getItem("forge-visit-"+project.id)??"");}catch{setVisitDate("");}},[project?.id]);
  const saveVisitDate=(date:string)=>{setVisitDate(date);if(project)try{localStorage.setItem("forge-visit-"+project.id,date);}catch{/* 저장소는 없어도 된다 */}};
  // 화면이 좁아 탭 화면과 대화가 한 줄로 쌓이면(휴대폰) 상상하기 밖에서는 대화 끝으로 저절로 내려가지 않는다. 지금 할 것이 위에 있다.
  const tabScroll=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(pickFor.current!==(project?.id??null))setChatPick(null);pickFor.current=null;},[project?.id]);
  useEffect(()=>{toTabTop();},[project?.id,tab]);
  // 내가 적어 보낸 말이면 대화를 연다. 화면의 단추가 대신 보낸 말(막혔어요, 조립 순서 받기)은 하던 자리를 지킨다.
  useEffect(()=>{if(helperLive&&!helperLive.joined&&!(starter&&starter.text===helperLive.user)){openChat();}},[helperLive?.turnId]);// eslint-disable-line react-hooks/exhaustive-deps
  const [chatSeen,setChatSeen]=useState<Record<string,string>>({});
  /** 반영하지 못했으면 까닭을 돌려준다 */
  async function boardAction(body:Record<string,unknown>):Promise<string|null> {if(!project)return null;try{const r=await fetch("/api/projects/"+project.id+"/board",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const b=await r.json();if(!r.ok)throw new Error(b.error??"반영하지 못했어요.");if(b.project)setProjects(ps=>ps.map(x=>x.id===b.project.id?b.project:x));if(b.talk&&connectorOnly)ask(`전원은 '${body.choice==='switch'?'스위치 달기':body.choice==='connector'?'커넥터로 빼기':'스위치 없이 자동 잠자기'}'로 정했어요. 설계에 넣어 주세요.`);if(typeof b.say==="string"&&connectorOnly)ask(b.say);return null;}catch(e){const why=e instanceof Error?e.message:"반영하지 못했어요.";if(!String(body.action).startsWith("sw_"))setError(why);return why;}}
  async function personPost(path:string,body:Record<string,unknown>) {if(!project)return null;try{const r=await fetch("/api/projects/"+project.id+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const b=await r.json();if(!r.ok)throw new Error(b.error??"반영하지 못했어요.");if(b.project)setProjects(ps=>ps.map(x=>x.id===b.project.id?b.project:x));return b;}catch(e){setError(e instanceof Error?e.message:"반영하지 못했어요.");return null;}}
  const putProject=(p:LocalProject)=>setProjects(ps=>ps.map(x=>x.id===p.id?p:x));
  const reloadProjects=()=>{void fetch("/api/projects",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(b=>{if(b)setProjects(b.projects);}).catch(()=>{});};
  // 뒤에서 하던 일이 끝나거나 다른 기기의 답이 끝나면 기록을 다시 읽는다: 끝난 일의 한 줄이 새로 고치지 않아도 보이게.
  // 하위 달그락의 채팅 보기: 어느 프로젝트의 누구 것을 펼쳤는지. 같은 줄을 다시 누르면 접힌다 (app/crew-chat.tsx)
  const [crewOpen,setCrewOpen]=useState<{projectId:string;agent:AgentId}|null>(null);
  const crew=project?crewRooms(project,open.behind,{selected:true}):[];
  const crewNow=project&&crewOpen?.projectId===project.id?crew.find(r=>r.agent===crewOpen.agent)??null:null;
  const openCrew=(projectId:string,agent:AgentId)=>{const same=crewOpen?.projectId===projectId&&crewOpen.agent===agent&&project?.id===projectId;if(projectId!==project?.id)switchProject(projectId);setCrewOpen(same?null:{projectId,agent});setNavOpen(false);};
  const openWas=useRef<string[]>([]);
  useEffect(()=>{const now=[...open.turns.map(t=>t.id),...open.behind.map(b=>`${b.projectId}:${b.room}:${b.title}`)];if(openWas.current.some(id=>!now.includes(id))&&!liveTurn)reloadProjects();openWas.current=now;},[open]);// eslint-disable-line react-hooks/exhaustive-deps
  // 대장에게 화면이 대신 보내는 말(막혔어요, 아직이에요, 조립 순서 받기)
  // 보낸 뒤에는 대화의 끝(대장의 답이 오는 자리)을 화면에 올린다. 휴대폰에서는 탭 화면 아래에 대화가 있다.
  // 보내지 못했으면 false: 만들기의 물어보기는 버리지 않고 들고 있다가 다시 보낸다
  const ask=(text:string,photo?:{name:string;dataUrl:string}):boolean=>{if(busy||talkBusy)return false;const sid="ask-"+Date.now();setStarter({id:sid,text,instruction:false,...(photo?{images:[photo]}:{})});setTimeout(()=>setStarter(cur=>cur?.id===sid?null:cur),20000);setTimeout(()=>end.current?.scrollIntoView({behavior:"smooth",block:"end"}),350);return true;};
  // 자세히 보기: 달그락이 만든 문서(회로·설계도·검사·파일)는 탭 화면에 펼치지 않고 여기로 연다
  // 그림 단추로 열면 문서 목록만 보인다(app/docs-panel.tsx). 문서 하나를 가리켜 열 때만 그 문서가 바로 열린다.
  // 결과 넷(펌웨어·목업·작업 화면·출력 파일)의 자리: 'result:firmware'로 부르면 어디서든 그 자리가 바로 열린다 (lib/results.ts)
  const [place,setPlace]=useState<{id:ResultId;focus:string}|null>(null);
  const openDetail=(want?:string)=>{if(!project)return;const result=want?resultOf(want):null;if(result){const mock=result.id==="mockup"?mockupItem(items):null;if(mock){openDetail(mock);return;}setPlace(result);setWorkbench(project.id,false,selectedItem?.id??"");setPanelHidden(false);return;}setPlace(null);const item=want?items.find(i=>i.id===want)??items.find(i=>i.kind===want):null;if(item){setWorkbench(project.id,true,item.id);}else{setWorkbench(project.id,false,selectedItem?.id??"");}setPanelHidden(false);};
  // 빌드 시작: 예전의 승인 셋(회로 승인 → 3D 승인 → 대장간 입장)을 한 번에 차례로 부른다. 같은 주소·같은 검사라 하나라도 막히면 거기서 멈추고 까닭을 보인다.
  async function startBuild() {
    if(!project||busy)return;setBusy("빌드를 시작하고 있어요");setError("");
    try{let p=project;for(const step of startSequence(project)){const r=await fetch("/api/projects/"+p.id+"/workflow",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:step})});if(r.status===401){window.location.assign("/login");return;}const b=await r.json();if(!r.ok||!b.project)throw new Error(b.error??"빌드를 시작하지 못했어요.");p=b.project as LocalProject;putProject(p);}
      if(workflowFor(p).phase==="workshop"&&!p.assembly){const sid="assembly-"+p.id+"-"+Date.now();setStarter({id:sid,text:ASSEMBLY_START_TEXT,instruction:false});setTimeout(()=>setStarter(cur=>cur?.id===sid?null:cur),20000);}}
    catch(e){setError(e instanceof Error?e.message:"빌드를 시작하지 못했어요.");}
    finally{setBusy("");}
  }
  // 다 주문했어요: 살 것을 모두 주문한 것으로 적는다(부품마다 받았다고 적는 일은 없다). 현장 구매는 갈 날짜를 함께 적는다.
  async function markOrdered(sure=false) {
    if(!project||busy)return;
    // 확인한 상품이 없는 것이 남아 있으면 이름을 보여 주고 한 번 더 묻는다(못 산 채로 넘어가지 않게). 브라우저의 창이 아니라 이 화면의 창으로 묻는다
    const unfound=unfoundNames(shopGroups(project));
    if(unfound.length&&!sure){setOrderAsk(unfound);return;}
    setOrderAsk(null);
    setBusy("주문을 적고 있어요");
    try{for(const g of shopGroups(project))for(const l of g.lines.filter(x=>!x.ordered))for(const ref of l.refs?.length?l.refs:[undefined])await personPost("/board",{action:"delivery",label:deliveryLabel(l.name),...(ref&&ref.length<=16?{ref}:{}),status:"ordered",...(g.onsite&&visitDate?{expectedAt:visitDate}:{})});
      // 다 주문했으면 준비 목록은 할 일을 마쳤다: 접고 대화를 넓힌다. 목록은 장바구니 그림(준비하기)에 그대로 있다
      hideTab();}
    finally{setBusy("");}
  }
  // 이미 다 있어요: 살 것을 모두 손에 들고 있다. 주문을 거치지 않고 받은 것으로 적는다.
  async function markHave() {
    if(!project||busy)return;setHaveAsk(false);setBusy("받은 것을 적고 있어요");
    try{for(const g of shopGroups(project))for(const l of g.lines.filter(x=>x.status!=="received"))for(const ref of l.refs?.length?l.refs:[undefined])await personPost("/board",{action:"delivery",label:deliveryLabel(l.name),...(ref&&ref.length<=16?{ref}:{}),status:"arrived"});}
    finally{setBusy("");}
  }
  // 다 받았어요: 주문해 둔 것을 한 번에 받은 것으로 적는다. 그 뒤에 만들기가 열린다.
  async function markReceived() {
    if(!project||busy)return;setBusy("받은 것을 적고 있어요");
    try{for(const g of shopGroups(project))for(const l of g.lines.filter(x=>x.status==="ordered"))for(const ref of l.refs?.length?l.refs:[undefined])await personPost("/board",{action:"delivery",label:deliveryLabel(l.name),...(ref&&ref.length<=16?{ref}:{}),status:"arrived"});}
    finally{setBusy("");}
  }
  const runPrimary=(act:PrimaryAct)=>{/* 설계 받기·이어서 설계는 대화에서 이어진다. 나머지는 그 탭의 화면을 보인다 */if(act!=="confirm"&&act!=="resume"){showTab();toTabTop();}if(act==="confirm")void action({action:"build_start"});else if(act==="resume"){setChannel("main");const sid="resume-"+Date.now();setStarter({id:sid,text:project&&primaryFor(project,"imagine")?.label==="설계 받기"?BUILD_CONTINUE_TEXT:DESIGN_RESUME_TEXT,instruction:true});setTimeout(()=>setStarter(cur=>cur?.id===sid?null:cur),STARTER_KEEP_MS);}else if(act==="start"){/* 심한 고칠 곳이 남았으면 한 번 보여 준다. 막지는 않는다 */if(project&&severeFixes(designFixes(project)).length)setFixAsk(true);else void startBuild();}else if(act==="ordered")void markOrdered();else if(act==="received")void markReceived();else void personPost("/qa",{action:"toggle",enabled:true}).then(b=>{if(b)pickTab("try");});};
  // 새 프로젝트로: 더하고 싶은 것을 새 아이디어 입력칸에 적어 둔 채로 넘어간다(보내는 것은 사람이 한다)
  const [draft,setDraft]=useState<{id:string;text:string}|null>(null);
  /** 대장에게 할 말을 입력창에 채우고 대화를 연다. 보내는 것은 사람이 한다 */
  const fillChat=(text:string)=>{setDraft({id:"fix-"+Date.now(),text});openChat();};
  // 입력창의 '/' 명령어 가운데 화면을 여는 것(lib/composer-commands.ts)
  useEffect(()=>{if(!project)return;const id=project.id;const on=(event:Event)=>{const run=(event as CustomEvent<{run:CommandRun}>).detail?.run;if(run==="checklist"){setProfileScope("project");setProfile(workflowFor(project).profile);setShowProfile(true);return;}const item=run==="doc"?DOC_ITEM_ID:run==="sketch"?CONCEPT_ITEM_ID:run==="uploads"?"document:uploads":null;if(!item)return;setWorkbench(id,true,item);setPanelHidden(false);};window.addEventListener(COMMAND_EVENT,on);return()=>window.removeEventListener(COMMAND_EVENT,on);},[project?.id,project?.updatedAt]);// eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{if(!project)return;const id=project.id;const on=()=>{setWorkbench(id,true,"document:qa");setPanelHidden(false);};window.addEventListener(OPEN_QA_EVENT,on);return()=>window.removeEventListener(OPEN_QA_EVENT,on);},[project?.id]);// eslint-disable-line react-hooks/exhaustive-deps
  // 참여자의 대화는 모두 같은 입력칸(HelperComposer)으로 간다. 누가 답할지(연결 앱·웹 안의 AI·내 AI)는 서버가 정한다.
  const connectorOnly=viewer.kind==="user";
  const busyRef=useRef("");busyRef.current=busy;
  const [setup,setSetup]=useState<"new"|"resume"|null>(null);
  useEffect(()=>{fetch("/api/projects",{cache:"no-store"}).then(async r=>{if(r.status===401){const s=new URLSearchParams(window.location.search).get("setup");window.location.assign(s?setupLogin(s):"/login");return;}if(!r.ok)throw new Error("프로젝트를 불러오지 못했습니다. 로그인 상태를 확인해주세요.");const b=await r.json();setProjects(b.projects);if(b.viewer)setViewer(b.viewer);setViewerReady(true);
    // 마을의 내 방이 대장간의 진행만큼 자라게 숫자만 알려 둔다.
    void fetch("/api/me/forge-progress",{method:"POST"}).catch(()=>{});
    // Links from Claude can name a project and a panel (?p=<id>&open=profile|claude|dev).
    const query=new URLSearchParams(window.location.search);/* 설치한 뒤에 들어오는 길: 남은 일이 있으면 설치 마법사를 이어서 연다 */if(b.viewer?.kind==="user")arriveSetup(query,setSetup);if(query.get("setup"))window.history.replaceState(null,"","/");if(!query.get("p")){const o=query.get("open");const to:HubTab|null=o==="account"?"account":o==="plan"?"plan":o==="ai"||o==="claude"?"ai":o==="settings"?"settings":null;if(to){setHub(to);window.history.replaceState(null,"","/");}}const target=(b.projects as LocalProject[]).find(x=>x.id===query.get("p"));
    if(target){setSelectedId(target.id);expand(target.id);const open=query.get("open");const want=query.get("tab");if(open==="firmware"||open==="print")placeFor.current={id:target.id,want:"result:"+open};const to=isTab(want)?want:open?OPEN_TAB[open]:keptTab(target);if(to)setTabPick(t=>({...t,[target.id]:to}));if(isTab(want)){pickFor.current=target.id;showTab(target.id);}if(open==="profile"){setProfile(workflowFor(target).profile);setShowProfile(true);}else if(open==="ai"||open==="claude")setHub("ai");else if(open==="plan")setHub("plan");else if(open==="settings")setHub("settings");else if(open==="jo"){joFor.current=target.id;setJo({entry:null,nonce:Date.now()});}else if(open==="memo"){joFor.current=target.id;setJo({entry:null,tab:"memo",nonce:Date.now()});}else if(open==="dev")setConnectTab("dev");else if(open==="product"&&target.productForm){setWorkbench(target.id,true,"document:product");setPanelHidden(false);}else if(open==="code"){setWorkbench(target.id,true,"document:code");setPanelHidden(false);}/* 내 조립 설명서의 "바꾸고 싶어요": 완성품 3D를 연 채로 */}
    // 주소에 프로젝트가 없으면 하던 프로젝트(목록의 맨 위)로 돌아온다. 다시 온 사람이 빈 '새 아이디어' 화면에서 길을 잃지 않게.
    else if(!query.get("p")&&!query.has("new")&&(b.projects as LocalProject[]).length){const first=(b.projects as LocalProject[])[0];setSelectedId(first.id);expand(first.id);}
    // 가입할 때 아이디어를 프로젝트로 옮기지 못했으면, 적어 둔 글을 새 아이디어 칸에 미리 채운다(보내지는 않는다).
    else if(!target){const idea=takeIdeaDraft();if(idea)setDraft({id:"join-"+Date.now(),text:idea});}
    // 온보딩의 아이디어로 만든 첫 프로젝트를 처음 열 때: 아이디어를 대장에게 보내, 먼저 적어 둔 인사말을 대장의 진짜 답으로 바꾼다.
    // (가입한 기기가 아니어도, 인증 메일을 누르고 처음 로그인한 곳에서 시작된다. 한 번 답을 받으면 다시 보내지 않는다.)
    // 첫 방문 둘러보기는 이번에는 미룬다: 대장의 첫 답 위에 겹쳐 뜨지 않게.
    const opened=target??(!query.get("p")&&!query.has("new")?(b.projects as LocalProject[])[0]:undefined);
    if(opened&&b.viewer?.kind==="user"&&opened.seedStamp&&opened.messages.length===2&&opened.messages[0].role==="user"&&opened.messages[1].text.startsWith(SEED_REPLY_HEAD)){arrivedWithTask.current=true;setShowTutorial(false);setRegenId(opened.messages[1].id);setStarter({id:"seed-"+opened.id,text:opened.messages[0].text.slice(0,4000),instruction:false,regenerate:true});}
  }).catch(e=>setError(e.message)).finally(()=>{setLoading(false);urlReady.current=true;});},[]);
  // 새로고침하면 보던 프로젝트로 돌아오게 주소에 남긴다(전에는 "/"로 지워져 빈 '새로운 아이디어' 화면이 떴다)
  const urlReady=useRef(false);
  // 탭도 주소에 남긴다. 탭을 바꾸면 기록이 하나 쌓여 뒤로 가기가 앞 탭으로 돌아간다(프로젝트를 바꾸거나 단계가 저절로 넘어간 것은 쌓지 않는다).
  const urlSeen=useRef<{id:string|null;tab:TabId|null}>({id:null,tab:null});
  useEffect(()=>{if(!urlReady.current)return;/* 좁은 화면에서는 탭 화면을 보고 있을 때만 탭을 적는다: 대화를 보다 새로 고치면 대화로 돌아온다 */const picked=!selectedId?undefined:narrow?(chatOpen?undefined:tab):tabPick[selectedId];const byHand=moved.current;moved.current=false;const want=selectedId?`/?p=${selectedId}${picked?`&tab=${picked}`:""}`:"/";const before=urlSeen.current;urlSeen.current={id:selectedId,tab:picked??null};if(window.location.pathname+window.location.search===want)return;if(before.id===selectedId&&before.tab!==(picked??null)&&(narrow?byHand:!!picked)&&!popping.current)window.history.pushState(null,"",want);else window.history.replaceState(null,"",want);popping.current=false;},[selectedId,loading,tabPick,narrow,chatOpen,tab]);// eslint-disable-line react-hooks/exhaustive-deps
  const popping=useRef(false);
  useEffect(()=>{const on=()=>{const q=new URLSearchParams(window.location.search);const id=q.get("p");const want=q.get("tab");popping.current=true;pickFor.current=id;setChatPick(isTab(want)?false:null);setSelectedId(id);if(id)setTabPick(all=>{const next={...all};if(isTab(want))next[id]=want;else delete next[id];return next;});};window.addEventListener("popstate",on);return()=>window.removeEventListener("popstate",on);},[]);
  // Claude writes to projects from outside this page, so pick up changes while idle.
  // Poll every 3s while Claude reports live progress on the open project, else every 8s.
  const liveRef=useRef(false);liveRef.current=!!project?.liveStatus&&Date.now()-new Date(project.liveStatus.updatedAt).getTime()<120_000;
  // 설계 받기가 줄을 선 프로젝트: 줄은 서버가 돌린다. 화면은 서버가 다시 켜졌을 때 줄이 사라지지 않게 조용히 알려 주고, 바뀐 상태를 받아 온다.
  const queuedId=project?.designRun?.state==="queued"?project.id:null;
  useEffect(()=>{if(!queuedId)return;let stopped=false;let timer:ReturnType<typeof setTimeout>;const kick=()=>{void fetch("/api/projects/"+queuedId+"/design-queue",{method:"POST"}).then(r=>r.ok?r.json():null).then(b=>{if(!stopped&&b?.project)putProject(b.project);}).catch(()=>{}).finally(()=>{if(!stopped)timer=setTimeout(kick,20_000);});};kick();return()=>{stopped=true;clearTimeout(timer);};},[queuedId]);// eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{let timer:ReturnType<typeof setTimeout>;let stopped=false;const tick=()=>{timer=setTimeout(()=>{if(stopped)return;if(busyRef.current||document.hidden){tick();return;}fetch("/api/projects",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(b=>{if(b&&!busyRef.current)setProjects(current=>JSON.stringify(current)===JSON.stringify(b.projects)?current:b.projects);}).catch(()=>{}).finally(tick);},liveRef.current?3000:8000);};tick();return()=>{stopped=true;clearTimeout(timer);};},[]);
  // 프로젝트를 처음 열면 가장 최근 말에서 시작한다(움직임 없이 바로). 그 뒤 새 말이 오면 부드럽게 따라 내려간다.
  const openedFor=useRef<string|null>(null);
  const chatWas=useRef(false);
  useEffect(()=>{const stacked=tabScroll.current?getComputedStyle(tabScroll.current).display!=="contents":false;const first=openedFor.current!==(project?.id??"")&&!loading;if(first)openedFor.current=project?.id??"";const tail=project?[...project.messages].reverse().find(m=>m.role==="assistant"&&!m.auto)?.id:undefined;const seen=(id:string,mark:string)=>setChatSeen(all=>all[id]===mark?all:{...all,[id]:mark});if(project&&tail&&first&&!chatSeen[project.id])seen(project.id,tail);
    // 좁은 화면에서 대화가 접혀 있으면 따라 내려가지 않는다. 지금 할 것이 위에 있다.
    if(project&&stacked&&!chatOpen)return;if(project&&tail)seen(project.id,tail);if(callAt&&Date.now()-callAt.nonce<3000)return;const opened=chatWas.current!==chatOpen;chatWas.current=chatOpen;end.current?.scrollIntoView({behavior:first||opened?"auto":"smooth",block:"end"});/* 열 때: 카드가 여럿 붙어 있어도 대장의 마지막 답이 화면에 남게 한다 */if(first||opened)requestAnimationFrame(()=>{const last=[...document.querySelectorAll<HTMLElement>(".chat-scroll .chat-message.assistant:not(.auto-order)")].at(-1);const box=stacked?tabScroll.current:last?.closest<HTMLElement>(".chat-scroll");if(!last||!box)return;const gap=box.getBoundingClientRect().top+Math.min(120,last.offsetHeight)-last.getBoundingClientRect().bottom;if(gap>0)box.scrollTop-=gap;});},[project?.id,loading,project?.messages.length,busy,channel,tab,chatOpen,saying,helperLive?.text.length,helperLive?.step,helperLive?.progress?.steps.length,helperLive?.waiting,loose.length]);// eslint-disable-line react-hooks/exhaustive-deps
  // 키보드가 올라오면 볼 수 있는 자리가 줄어든다: 마지막 답이 입력창 위에 남게 끝으로 맞춘다
  useEffect(()=>{if(keyboard&&chatOpen)end.current?.scrollIntoView({behavior:"auto",block:"end"});},[keyboard,chatOpen]);
  function accept(p:LocalProject) {
    const before=workbenchItems(projects.find(x=>x.id===p.id)??null);
    const fresh=workbenchItems(p).filter(i=>i.kind!=="record"&&!before.some(old=>old.id===i.id&&old.content===i.content&&old.filename===i.filename));
    // 보고 있던 것이 바뀌었으면 그 자리에 둔다(고르는 중에 화면이 다른 데로 넘어가지 않게). 휴대폰에서는 설계 정리를 대화 위로 띄우지 않고 단추의 점으로만 알린다.
    const staying=p.id===selectedId&&viewing&&fresh.some(i=>i.id===selectedItem?.id);
    const added=staying?null:fresh.find(i=>!(layout.mobile&&i.id===DOC_ITEM_ID));
    if(added){setWorkbench(p.id,true,added.id);if(added.id===DOC_ITEM_ID)setDocFocus(null);}
    setProjects(ps=>[p,...ps.filter(x=>x.id!==p.id)]);setSelectedId(p.id);expand(p.id);
  }
  // 연결 앱이 답을 끝내면 목록을 다시 읽는다. 프로젝트 없이 시작했다면 연결 앱이 방금 만든 것을 연다.
  // 프로젝트가 생기지 않은 대화(인사, 질문)는 저장할 곳이 없으므로 화면에 남겨 둔다.
  async function helperTurnEnd(turn:HelperTurn) {
    if(turn.work){const w=turn.work;setTurnWork(all=>({...all,[w.jobId]:w.activity}));}
    const b=await fetch("/api/projects",{cache:"no-store"}).then(r=>r.ok?r.json():null).catch(()=>null);
    const known=new Set(projects.map(p=>p.id));if(b)setProjects(b.projects);
    // 이 턴의 '한 일'을 방금 저장된 답에 붙인다. 웹 안의 AI는 답에 이미 목록이 저장돼 있으므로(m.steps) 겹쳐 붙이지 않는다.
    {const answer=turn.hadProject&&b&&!turn.error&&turn.steps?.length?[...((b.projects as LocalProject[]).find(p=>p.id===selectedId)?.messages??[])].reverse().find(m=>m.role==="assistant"&&!m.auto&&!m.behind&&(room==="main"?["main","chief"].includes(m.channel??"main"):(m.channel??"main")===room)):null;setRecentSteps(answer&&!answer.steps?.length&&turn.steps?{messageId:answer.id,steps:turn.steps}:null);}
    // 답하는 동안 새로 생긴 작업물(회로 등)이 있으면 작업대에서 바로 연다
    if(turn.hadProject&&b){const after=(b.projects as LocalProject[]).find(p=>p.id===selectedId);const before=workbenchItems(projects.find(p=>p.id===selectedId)??null);const added=after?workbenchItems(after).find(i=>(i.kind==="circuit"||(i.id===DOC_ITEM_ID&&!layout.mobile))&&!before.some(o=>o.id===i.id)):null;if(after&&added)setWorkbench(after.id,true,added.id);}
    // 다른 물건을 새 프로젝트로 만든 턴: 화면도 그리로 옮긴다. 답과 다음 말이 새 프로젝트의 대화가 된다(그사이 사람이 다른 프로젝트를 열었으면 그대로 둔다)
    if(turn.hadProject&&turn.movedTo&&selectedNow.current===selectedId&&(b?.projects as LocalProject[]|undefined)?.some(p=>p.id===turn.movedTo)){setRecentSteps(null);setSelectedId(turn.movedTo);expand(turn.movedTo);return;}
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
  async function action(input:Record<string,unknown>) {if(!project)return;const wasWaiting=input.action==="build_start"&&gateState(project)==="need_person";const labels:Record<string,string>={approve_circuit:"승인된 회로로 3D 목업을 만들고 있어요",approve_mockup:"다음 작업을 정리하고 있어요",enter_workshop:"대장간을 준비하고 있어요"};const p=await request("/api/projects/"+project.id+"/workflow",input,labels[String(input.action)]??"프로젝트에 반영하고 있어요");if(p){const kind=input.action==="approve_circuit"?"cad":input.action==="approve_mockup"?"tasks":input.action==="enter_workshop"?"assembly":null;const item=workbenchItems(p).find(i=>i.kind===kind);if(item)setWorkbench(p.id,true,item.id);if(input.action==="enter_workshop")setChannel("main");if(wasWaiting&&gateState(p)!=="need_person"){setChannel("main");const sid="build-"+p.id+"-"+Date.now();setStarter({id:sid,text:BUILD_CONTINUE_TEXT,instruction:true});setTimeout(()=>setStarter(cur=>cur?.id===sid?null:cur),STARTER_KEEP_MS);}if(input.action==="profile"){setShowProfile(false);const access=(input.profile as MakerProfile|undefined)?.printerAccess;if(access==="makerspace"||access==="none")setHub("place");}}}
  function switchProject(id:string|null,_room:ChatChannel="main"){void _room;if(busy)return;if(!(id&&id===carriedFor)){setLoose([]);setCarriedFor(null);}setNavOpen(false);if(layout.mobile)setPanelHidden(true);setConnectTab(null);setSelectedId(id);setChannel("main");setError("");setShowProfile(false);if(id)expand(id);}
  function toggleAgent(agent:AgentId) {if(!workflow)return;const next=workflow.activeAgents.includes(agent)?workflow.activeAgents.filter(a=>a!==agent):[...workflow.activeAgents,agent];if(!next.length){setError("함께 작업할 에이전트를 하나 이상 선택해주세요.");return;}if(channel===agent)setChannel("main");void action({action:"agents",agents:next});}
  // 방이 열리면 방마다 자기 대화만 본다. 메인에는 대장과 나눈 이야기만 남는다.
  const messages=project?.messages.filter(m=>!roomsOn||(room==="main"?["main","chief"].includes(m.channel??"main"):(m.channel??"main")===room))??[];
  // 이 대장간의 마지막 말이 달그락의 답이고 그 앞에 내 말이 있으면, 그 답은 다시 받을 수 있다
  const conceptAt=project&&room==="main"?conceptAnchors(messages,project.concepts??[]):new Map<string,NonNullable<LocalProject["concepts"]>>();
  // 흐르는 답은 물은 말 바로 아래에 그린다. 그사이에 적힌 기록이나 더 보낸 말이 답과 물음 사이에 끼지 않게.
  // 방금 보낸 말. 다른 기기에서 보낸 말이면 기록을 새로 읽기 전까지 흐르는 답이 함께 싣고 온 말을 보인다: 물은 말 없이 답만 보이지 않게
  const said:Saying|null=saying&&saying.projectId===project?.id&&saying.channel===room?saying:project&&helperLive?.joined&&helperLive.askId&&helperLive.projectId===project.id&&helperLive.user&&!messages.some(m=>m.id===helperLive.askId)?{projectId:project.id,channel:room,text:helperLive.user,photos:[]}:null;
  const liveUnder=helperLive?.askId&&messages.some(m=>m.id===helperLive.askId)?helperLive.askId:null;
  // 답이 대화에 적힌 뒤에는 흐르던 답을 거둔다: 같은 답이 두 번 보이지 않게(lib/live-answer.ts)
  const liveBubble=helperLive&&!answerWritten(messages,helperLive)&&<article className={"chat-message assistant agent-"+(room!=="main"?room:"chief")} aria-live="polite"><Avatar agent={room!=="main"?room as AgentId:"chief"} busy/><div className="message-body"><div className="message-meta"><strong>{agentName(room!=="main"?room as AgentId:"chief",preferences.shortNames)}</strong></div>{helperLive.text&&<MessageText files={fileLinks} text={helperLive.text}/>}<LiveStatus live={helperLive}/></div></article>;
  const belowAsk=(id:string)=>id===liveUnder?liveBubble:open.turns.some(t=>t.askId===id&&t.id!==open.turns.find(o=>o.projectId===t.projectId&&o.channel===t.channel)?.id)?<p className="ask-waiting" role="status">앞의 답 다음에 답해요</p>:null;
  const openConcept=()=>{if(!project)return;setWorkbench(project.id,true,CONCEPT_ITEM_ID);setPanelHidden(false);};
  const refAnchor=project&&room==="main"?referenceAnchor(messages,project.references??[]):null;
  const lastAnswerId=(()=>{const here=messages.filter(m=>!m.auto&&!m.behind&&!m.spec&&(m.channel??"main")===(room==="main"?"main":room));const tail=here.at(-1);const before=here.at(-2);return tail&&before&&tail.role==="assistant"&&before.role==="user"?tail.id:null;})();
  const activeSpeaker=channel==="main"?"chief":channel;
  // 달그락이 방금 한 일 한 줄을 누르면 조에게 "왜 이렇게 했어요?"로 이어진다
  const askActivity=(line:string,tool?:string)=>openJo(joActivityEntry(line,tool));
  // 아이디어 분석을 저장한 말 아래에 그래프 카드를 그린다(가장 최근 것만 펼친다). 방금 끝난 턴의 '한 일'은 마지막 답 아래에.
  // 대화는 이야기만 한다. 설계를 바꾼 말 아래에는 "설계 정리가 바뀌었어요" 칩 한 줄만 두고, 내용은 옆의 '설계 정리' 문서가 보여 준다(lib/design-doc.ts).
  const docChips=useMemo(()=>chipCarriers(messages,project?.scope?.analysis),[project?.messages,project?.scope?.analysis,roomsOn,room]);// eslint-disable-line react-hooks/exhaustive-deps
  const docChanged=useMemo(()=>latestChanges(project),[project?.messages,project?.docPending]);// eslint-disable-line react-hooks/exhaustive-deps
  const hasDoc=items.some(i=>i.id===DOC_ITEM_ID);
  const [docFocus,setDocFocus]=useState<DocFocus>(null);
  const openDoc=(section?:string)=>{if(!project)return;setWorkbench(project.id,true,DOC_ITEM_ID);setPanelHidden(false);setDocFocus(section?{section,nonce:Date.now()}:null);};
  // 답 아래의 작은 단추: 그 답이 바꾼 것을 볼 수 있는 자리로 바로 데려간다(lib/narrow.ts)
  const goTo=(g:GoTo)=>{if(!project)return;if(g.key==="circuit"){openDetail("circuit");return;}if(g.key==="form"){goCall(project,{id:"go:form",label:g.label,tab:"imagine",target:"mockup"});return;}if(g.tab){moved.current=true;showTab();setTabPick(all=>({...all,[project.id]:g.tab!}));toTabTop();return;}openDoc(g.section);};
  // 주소로 온 자리(?open=firmware|print): 휴대폰에서 컴퓨터로 보낸 링크가 바로 펌웨어를 연다
  const placeFor=useRef<{id:string;want:string}|null>(null);
  useEffect(()=>{const p=placeFor.current;if(!p||p.id!==project?.id)return;placeFor.current=null;openDetail(p.want);/* eslint-disable-next-line react-hooks/exhaustive-deps */},[project?.id]);
  const making=!!project&&(!!helperLive&&aiPath==="helper"&&codeMaking(project,true)||open.behind.some(b=>b.projectId===project.id&&["hw","sw"].includes(b.room)&&behindName(b)==="펌웨어"));
  const goIcon=(g:GoTo)=>g.key==="form"?<IconCube size={16}/>:g.key==="circuit"?<IconPlug size={16}/>:g.tab?<TabGlyph tab={g.tab} size={16}/>:<IconDetail size={16}/>;
  const goChips=(sections:string[])=>hasDoc&&sections.length>0?<div className="doc-chips go-chips" role="group" aria-label="바뀐 것 보기">{goTargets(sections,{started:workshop}).map(g=><button type="button" key={g.key} onClick={()=>goTo(g)}>{goIcon(g)}{g.label}</button>)}</div>:null;
  const [safetyAt,setSafetyAt]=useState(0);
  // 안 본 바뀜: 칩이 달린 가장 최근 말을 아직 문서에서 보지 않았으면 단추에 점을 찍는다. 문서를 열어 보면 지운다.
  const docMark=hasDoc?latestChangeMark(docChips,messages):null;
  const docUnseen=prefsReady&&!!docMark&&!seenMarks.includes(docMark);
  const viewingDoc=viewing&&selectedItem?.id===DOC_ITEM_ID;
  useEffect(()=>{if(project&&viewingDoc&&docUnseen&&docMark)markSeen(project.id,[docMark]);},[project?.id,viewingDoc,docUnseen,docMark]);// eslint-disable-line react-hooks/exhaustive-deps
  // 달그락이 스케치(3D 도형·그림)를 띄우면 작업대에서 바로 연다. 대화가 어느 길(웹 안의 AI·연결 앱·커넥터)로 오든 같게, 저장된 스케치가 바뀐 것을 보고 연다.
  const conceptStamp=project?.concepts?.length?project.concepts[project.concepts.length-1].id+"@"+project.concepts[project.concepts.length-1].createdAt:"";
  const conceptSeen=useRef<Record<string,string>>({});
  useEffect(()=>{if(!project)return;const id=project.id;const before=conceptSeen.current[id];conceptSeen.current[id]=conceptStamp;if(before===undefined||before===conceptStamp||!conceptStamp)return;setWorkbench(id,true,CONCEPT_ITEM_ID);if(!layout.mobile)setPanelHidden(false);},[project?.id,conceptStamp]);// eslint-disable-line react-hooks/exhaustive-deps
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
  // 탭의 주 버튼. 넓은 화면에서는 탭 화면 아래에 늘 있고, 좁은 화면에서는 누를 수 있을 때만 아래에 붙고 아니면 내용의 끝에 있다.
  const primary=project?primaryFor(project,tab):null;
  const working=!!busy||!!helperLive;
  const pinned=project?pinnedPrimary(primary,{chat:chatOpen,busy:working,safety:pendingSafety(project).length}):null;
  const primaryButton=primary&&<PrimaryButton primary={primary} busy={working} onClick={()=>runPrimary(primary.act)} cost={primary.act==="confirm"||(primary.act==="resume"&&primary.label!=="이어서 설계")?turnCostLine(costStatus,"design"):primary.act==="resume"?turnCostLine(costStatus,"resume"):primary.act==="start"&&!project?.assembly?turnCostLine(costStatus,"turn"):null} onPlan={()=>setHub("plan")}/>;
  const offer=project&&room==="main"&&connectorOnly&&!working?continueOffer(project,messages,narrow?(pinned==="primary"?primary:null):shut?null:primary):null;
  // 고를 선택지가 함께 있으면 그것이 먼저다. 대장이 단추의 이름을 대고 누르라고 했거나 끊긴 설계가 남았으면 그래도 둔다
  const lastText=offer?lastSaid(messages)?.text??"":"";
  const continueButton=offer&&(offer.kind==="resume"||namesContinue(lastText)||!replyChoices(lastText).length)?<div className="reply-choices" data-continue><div className="chips"><button type="button" onClick={()=>{setChatPick(true);if(offer.kind==="resume")runPrimary("resume");else ask(CONTINUE_TEXT);}}>{offer.kind==="resume"?offer.label:"이어서 하기"}</button></div></div>:null;
  const exits=project&&<TryExits project={project} started={workshop} onProject={putProject} onNext={()=>pickTab("build")} onNewProject={idea=>{switchProject(null);setDraft({id:String(Date.now()),text:idea});}}/>;
  // 휴대폰의 상상하기: 보여 줄 모습이 있으면 그것이 맨 위고, 안전 확인과 사람이 정할 카드는 바로 아래에 펼쳐 둔다(숨기거나 접지 않는다)
  const lookFirst=narrow&&tab==="imagine"&&!!project&&!!(project.concepts?.length||project.productForm||project.shapeRecord||project.preciseMockup||project.bodyDesign);
  const askCards=project&&<AskCard project={project} busy={!!busy} onBoard={boardAction}/>;
  const safety=project&&tab==="imagine"?<SafetyConfirm project={project} busy={working} openAt={safetyAt} onAction={input=>void action(input)}/>:null;
  // 좁은 화면의 입력창 왼쪽 단추 하나: 탭 화면에서는 대화로, 대화에서는 하던 탭으로. 새 답은 점으로, 일하는 중은 움직임으로 알린다.
  const chatSwap=(()=>{if(!project)return null;if(chatOpen)return <button type="button" className="chat-swap" aria-label={TAB_NAME[tab]+" 보기"} title={TAB_NAME[tab]} onClick={()=>pickTab(tab)}><TabGlyph tab={tab} size={21}/></button>;
    /* 다음에 갈 화면을 알리는 말은 그 화면을 지나면 낡는다: 만들기에서는 '준비하기에서 …' 안내를 새 답으로 알리지 않는다 */const latest=[...messages].reverse().find(m=>m.role==="assistant"&&!m.auto);const tail=latest&&(tab==="build"||tab==="try")&&staleShopLine(latest.text)?undefined:latest;const fresh=!working&&!!tail&&!!chatSeen[project.id]&&chatSeen[project.id]!==tail.id;
    return <button type="button" className={"chat-swap"+(working?" is-live":"")} aria-label={"대장과 대화 열기"+(working?" · 답하는 중":fresh?" · 새 답: "+previewLine(plainEntities(tail!.text)):"")} title="대화" onClick={openChat}><IconChat size={21}/>{fresh&&<em className="new-dot" aria-hidden="true"/>}</button>;})();
  return <LearnModeContext.Provider value={workflow?.profile.learningMode===true}><main style={layout.style} className={"forge-app resizable-workspace "+(showArtifacts?"":"artifacts-hidden")+(navOpen?" nav-open":"")+(keyboard?" kb-up":"")}>
    <header className="top-bar"><button className="brand" onClick={()=>switchProject(null)} disabled={!!busy} aria-label="달그락 대장간 · 새 아이디어"><img src="/characters/idle.png" alt=""/><span>달그락 대장간<em className="beta-badge">베타</em></span></button><nav className="top-nav" aria-label="주요 메뉴">{VILLAGE_OPEN && <a className="village-link" href="/find/home" title="내 대장간을 꾸미고, 다른 사람의 대장간에 놀러 가요">달그락 마을</a>}<button data-tour="calls" className={"my-workshop"+(myCount?" has-turn":"")} aria-label={myCount?`내 차례 ${myCount}개`:"내 차례 없음"} onClick={()=>{/* 하나뿐이면 바로 그 자리로, 여럿이면 목록을 연다 */setNavOpen(false);if(myCount===1&&myCalls[0]){goCall(myCalls[0].project,myCalls[0].calls[0]);return;}setShowWorkshop(true);}}>내 차례{myCount>0&&<em className="turn-badge" aria-hidden="true">{myCount}</em>}</button></nav></header>
    <aside className="sidebar" id="project-sidebar" aria-label="프로젝트 탐색">
      <button className="nav-close" aria-label="프로젝트 목록 닫기" onClick={()=>setNavOpen(false)}><IconClose/></button>
            <button className="nav-caption projects-toggle" aria-expanded={preferences.projectsOpen} aria-controls="project-folders" onClick={toggleProjects}><span><IconChevron open={preferences.projectsOpen}/> 프로젝트</span><span>{projects.length}{viewer.kind==="user"&&viewer.projectLimit?`/${viewer.projectLimit}`:""}</span></button>
      {preferences.projectsOpen&&<nav className="project-tree" id="project-folders" data-tour="projects" aria-label="프로젝트 목록">{projects.map((p,index)=>{
        const progress=projectProgress(p);const active=p.id===selectedId;
        return <section className={"project-folder "+(active?"active-folder":"")} key={p.id}>
          <div className={"folder-heading"+(dragId===p.id?" dragging":"")} draggable={!renaming&&!busy}
            onDragStart={e=>{setDragId(p.id);e.dataTransfer.effectAllowed="move";}}
            onDragOver={e=>{if(dragId&&dragId!==p.id)e.preventDefault();}}
            onDrop={e=>{e.preventDefault();if(dragId&&dragId!==p.id)void moveProject(dragId,index);setDragId(null);}}
            onDragEnd={()=>setDragId(null)}>
{renaming===p.id
              ? <input className="folder-rename" autoFocus defaultValue={p.name} maxLength={80} aria-label={p.name+" 이름 바꾸기"}
                  onBlur={e=>void renameTo(p.id,e.target.value)}
                  onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();void renameTo(p.id,e.currentTarget.value);}if(e.key==="Escape"){e.preventDefault();setRenaming(null);}}}/>
              : <button className="folder-name" aria-current={active?"page":undefined} disabled={!!busy} title={p.name+" · 두 번 누르면 이름 바꾸기, Alt+방향키로 순서 바꾸기"} onClick={()=>switchProject(p.id)}
                  onDoubleClick={()=>setRenaming(p.id)}
                  onKeyDown={e=>{if(e.key==="F2"){e.preventDefault();setRenaming(p.id);}if(e.altKey&&(e.key==="ArrowUp"||e.key==="ArrowDown")){e.preventDefault();void moveProject(p.id,index+(e.key==="ArrowUp"?-1:1));}}}>
                  <ProgressRing percent={progress.percent} blocked={progress.blocked}/><span>{p.name}<small><ReleaseBadge project={p} compact/>{progress.blocked?"고칠 것 · ":""}{TAB_NAME[currentTab(p)]} · {progress.percent}%</small><TeamDots project={p} behind={behindLabel(open.behind,p.id)} live={liveRooms(p,{active:serverActive,local:active&&helperLive?(room==="main"?"chief":room as AgentId):null})} shortNames={preferences.shortNames}/></span></button>}
            <button className="folder-rename-button" aria-label={p.name+" 이름 바꾸기"} title="이름 바꾸기" disabled={!!busy} onClick={()=>setRenaming(p.id)}><IconPencil/></button>
            <button className="folder-delete" aria-label={p.name+" 삭제"} title="프로젝트 삭제" disabled={!!busy} onClick={()=>setDeleting(p)}><IconTrash/></button></div>
          <CrewRows rooms={active?crew:crewRooms(p,open.behind)} opened={active&&crewNow?crewNow.agent:null} src={characterSrc} name={a=>CREW_NAME[a]} onOpen={a=>openCrew(p.id,a)}/>
        </section>;
      })}{!projects.length&&!loading&&<p className="muted empty-projects">프로젝트 없음</p>}</nav>}
      <button className="new-project" onClick={()=>switchProject(null)} disabled={!!busy}><IconPlus/> 새 아이디어</button>
      <StartChecklist projects={projects} path={aiPath} onAnalysis={()=>{const target=project??projects[0];switchProject(target?target.id:null);}} onInstruction={()=>{const target=(project&&wantsInstruction(project)?project:null)??projects.find(wantsInstruction)??project??projects[0];if(target)window.location.assign(`/instruction?p=${target.id}`);else switchProject(null);}} onIdea={()=>switchProject(null)} onProfile={()=>void openProfile()} onConnect={()=>{if(project)setHub("ai");else switchProject(null);}}/><div className="sidebar-bottom" data-tour="settings"><span className="online-dot"/> {viewer.kind==="user"?viewer.name+"의 작업 공간":"내 작업 공간"}{viewer.kind==="user"&&viewer.credit?.web&&<button type="button" className="credit-line" onClick={()=>setHub("ai")} onClickCapture={e=>{e.stopPropagation();setHub("plan");}} title="요금">잔액 약 {(costStatus?.webAi?.balanceKrw??viewer.credit.balanceKrw??Math.round(viewer.credit.balanceUsd*(viewer.credit.usdKrw??1400))).toLocaleString("ko-KR")}원</button>}{/* 누구인지 읽기 전에는 보이지 않는다: 참여자의 첫 화면에 이 링크가 잠깐 보였다. 권한은 서버가 따로 본다(api/admin) */viewerReady&&viewer.kind==="operator"&&<a className="admin-link" href="/admin"><IconPeople/> 참여자 관리</a>}<button className="me-button" data-tour="ai-connect" onClick={()=>setHub("skill")}><IconPerson/> {viewer.kind==="user"?viewer.name:"내 계정"}</button></div>
    </aside>
    <div className="sidebar-resizer" aria-hidden="true"/>
    <section className="chat-panel" id="chat-panel" ref={chatPanel} aria-label="대화">
      <header className="chat-header"><button className="nav-toggle" aria-label="프로젝트 목록 열기" aria-expanded={navOpen} onClick={()=>setNavOpen(o=>!o)}><IconMenu/></button><div><h1 title={project?.name??"새 아이디어"}>{project?.name??"새 아이디어"}</h1><span className="breadcrumb">{project&&(isComplete(project)?<button type="button" className="release-go" onClick={()=>{setTabPick(all=>({...all,[project.id]:"try"}));showTab();toTabTop();}}><ReleaseBadge project={project}/> 다음 버전 <IconChevron/></button>:<ReleaseBadge project={project}/>)}{!project&&"대장 달그락"}</span></div>{project&&<span className="tab-bar-wrap" data-tour="tabs"><TabBar tab={tab} now={nowTab} resting={narrow?chatOpen:shut} onTab={pickTab}/></span>}{project&&<div className="header-actions"><span data-tour="jo"><JoButton count={memoCount} onClick={()=>openJo()}/></span><button data-tour="workbench-button" className={"icon-button"+(newMarks.length||docUnseen?" has-new":"")} aria-pressed={showArtifacts} aria-controls="workbench-panel" aria-label="자세히 보기" title="자세히 보기" onClick={()=>{if(showArtifacts)setPanelHidden(true);else openDetail();}}><IconDetail size={20}/>{(newMarks.length>0||docUnseen)&&<em className="new-dot" role="img" aria-label="새로 온 것"/>}</button><button className="icon-button" aria-label="설정" title="설정" onClick={()=>setHub("settings")}><IconCog size={20}/></button></div>}{/* 프로젝트가 아직 없는 새 아이디어 화면에도 설정(로그아웃)으로 가는 길을 둔다 */}{!project&&<div className="header-actions"><button className="icon-button" aria-label="설정" title="설정" onClick={()=>setHub("settings")}><IconCog size={20}/></button></div>}</header>
      <div className={"tab-body"+(project?(chatOpen?" chat-open":" chat-closed")+(shut&&!narrow?" side-shut":""):" no-tabs")}>
      <div className="tab-scroll" ref={tabScroll}>
        {project&&<div className="tab-side" ref={tabSide}><TabHead tab={tab} line={whereLine(project,tab)} onClose={hideTab}/>
          {/* 수정안 확인: 어느 탭에 있든 맨 위에 한 장. '내 차례'가 여기로 닿는다 */}
          <ProposalCards project={project} busy={!!busy||talkBusy} cost={costStatus} onProject={putProject} onApproved={(_title,follow)=>{if(connectorOnly&&follow)ask(APPROVED_TEXT);}} onTalk={title=>{setDraft({id:"talk-"+Date.now(),text:`「${title}」에서 바꾸고 싶은 것: `});setChatPick(true);}}/>
          {/* 좁은 화면: 안전 확인과 고칠 곳은 아래에 붙이지 않고 내용의 맨 위에 둔다. 보여 줄 모습이 있으면 모습 바로 아래에 둔다(사람은 무엇을 만드는지부터 본다). 아래에 붙은 안전 확인 단추는 그대로다 */}
          {narrow&&tab==="imagine"&&continueButton}
          {narrow&&tab==="imagine"&&!lookFirst&&<>{safety}{primary&&<FixChip project={project}/>}</>}
          {tab==="imagine"&&<>{/* 대장이 일하는 동안에는 '사람이 할 일' 카드를 띄우지 않는다: 그 턴이 스스로 풀 수 있고, 끝난 뒤 남은 것만 보인다 */}{(!helperLive||callAt?.call.target==="ask")&&!lookFirst&&askCards}<ImagineSurface afterLook={lookFirst?<>{safety}{primary&&<FixChip project={project}/>}{(!helperLive||callAt?.call.target==="ask")&&askCards}</>:null} project={project} shape={shape} onReload={reloadProjects} codeCost={turnCostLine(costStatus,"code")?.line} busy={!!busy||talkBusy} onAsk={ask} onDetail={openDetail} onChange={text=>{setChatPick(true);setDraft({id:"change-"+Date.now(),text});}}/></>}
          {/* 준비하기에는 전원과 앱 맡기기(부품을 기다리는 동안 만들 수 있다)만 두고, 알림에서 온 부름이면 그 카드가 닿게 모두 보인다 */}{tab==="prepare"&&(!helperLive||callAt?.call.target==="ask")&&<AskCard only={callAt?.call.target==="ask"?undefined:[POWER_CARD,WAY_CARD,SPEC_CARD]} fold={callAt?.call.target==="ask"?undefined:[WAY_CARD,SPEC_CARD]} project={project} busy={!!busy} onBoard={boardAction}/>}
          {tab==="prepare"&&<PrepareSurface onTab={pickTab} onFix={fillChat} project={project} started={workshop} shape={shape} codeCost={turnCostLine(costStatus,"code")?.line} visitDate={visitDate} onVisitDate={saveVisitDate} onBoard={boardAction} onHave={()=>setHaveAsk(true)} onReload={reloadProjects} onKit={body=>void personPost("/workflow",{action:"kit",...body})} onDetail={openDetail}/>}
          {tab==="build"&&<BuildSurface live={helperLive} onTab={pickTab} onFix={fillChat} onReload={reloadProjects} project={project} started={workshop} busy={!!busy||talkBusy} making={making} codeCost={turnCostLine(costStatus,"code")} onTalk={()=>setChatPick(true)} onAsk={ask} onDetail={openDetail} onProject={putProject} onBoard={boardAction} onJo={entry=>openJo(entry)} onBuilt={()=>runPrimary("built")}/>}
          {tab==="try"&&<TrySurface onTab={pickTab} project={project} started={workshop} onProject={putProject}/>}
          {narrow&&!pinned&&primary&&<div className="tab-cta in-flow">{primaryButton}</div>}
          {narrow&&tab==="try"&&<div className="tab-cta in-flow">{exits}</div>}
        </div>}
      <div className="chat-scroll" role="log" aria-label="프로젝트 대화" aria-live="polite">
        {!project&&!loose.length&&!helperLive&&<div className="welcome"><LiveCharacter label="대장 달그락 캐릭터"/><h2>무엇을 만들어볼까요?</h2>{connectorOnly?<p>아래에 적어 주세요.</p>:viewerReady?<p>운영자 계정은 보기 전용이에요.</p>:null}</div>}
        {project&&carriedFor===project.id&&loose.filter(m=>m.turnId!==helperLive?.turnId).map((m,i)=><article key={"carried"+i} className={"chat-message "+m.role+(m.role==="assistant"?" agent-chief":"")}>{m.role==="assistant"?<Avatar agent="chief"/>:null}<div className="message-body"><div className="message-meta"><strong>{m.role==="user"?"나":agentName("chief",preferences.shortNames)}</strong></div><MessageText files={fileLinks} text={m.text}/></div></article>)}
        {project&&carriedFor===project.id&&loose.length>0&&<p className="carried-note">여기까지는 프로젝트 전 대화예요. 이 화면에만 남아요.</p>}
        {chatRows(helperLive&&regenId?messages.filter(m=>m.id!==regenId):messages).map((row,at,rows)=>{if(row.kind==="behind"){const sections=row.items.flatMap(r=>docChips.get(r.id)??[]).map(c=>c.section);return <BehindRow key={row.id} last={row.last} items={row.items} files={fileLinks} go={goChips(sections)}/>;}if(row.kind==="records"){const next=rows[at+1];/* 대장의 답에 딸린 기록이면 단추는 그 답 아래에 둔다 */const answered=!!row.of||next?.kind==="message"&&next.message.role==="assistant"&&!next.message.auto;const sections=row.records.flatMap(r=>docChips.get(r.id)??[]).map(c=>c.section);return <JoRecords key={row.id} records={row.records} files={fileLinks} changed={sections.length>0} go={answered?null:goChips(sections)}/>;}const before=rows[at-1];const mineRecords=rows.flatMap(r=>r.kind==="records"&&r.of===row.message.id?r.records:[]);const changedHere=[...mineRecords.flatMap(r=>docChips.get(r.id)??[]),...(row.message.role==="assistant"&&!row.message.auto&&before?.kind==="records"&&!before.of?before.records.flatMap(r=>docChips.get(r.id)??[]):[]),...(docChips.get(row.message.id)??[])].map(c=>c.section);const m=row.message;const under=belowAsk(m.id);const pressed=actionLine(m);if(pressed)return <Fragment key={m.id}><div className="action-line" role="note" aria-label={"누른 것: "+pressed} title={m.text}><IconHand size={15}/><span>{pressed}</span><time>{new Date(m.createdAt).toLocaleTimeString("ko-KR",{hour:"2-digit",minute:"2-digit"})}</time></div>{under}</Fragment>;return <Fragment key={m.id}>{m.auto&&m.cardTitle&&<div className="card-divider" role="separator"><span>{m.cardTitle}</span></div>}<article className={"chat-message "+(m.auto?"assistant agent-chief auto-order":m.role+(m.role==="assistant"?" agent-"+(m.agent??"chief"):""))}>
          {m.role==="assistant"||m.auto?<Avatar agent={m.auto?"chief":m.agent??"chief"}/>:null}
          <div className="message-body"><div className="message-meta"><strong>{m.auto?agentName("chief",preferences.shortNames)+"의 전달":m.role==="user"?"나":agentName(m.agent??"chief",preferences.shortNames)}</strong>{m.mode==="evaluate"&&<span className="pill unknown">Evaluator</span>}<time>{new Date(m.createdAt).toLocaleTimeString("ko-KR",{hour:"2-digit",minute:"2-digit"})}</time></div><MessageText files={fileLinks} onTerm={m.role==="assistant"&&!m.auto?term=>openJo(joTermEntry(term)):undefined} onPlace={m.role==="assistant"&&project?openDetail:undefined} text={personText(m.attachments?.length?m.text.replace(/\n\n\(사진 \d+장을 함께 보냈어요\)$/,""):m.text,m.role)}/>{m.cut&&<p className="cut-note">여기서 멈췄어요 · {m.cut.split(/(?<=[.!?])\s/)[0]}</p>}{m.spec&&project&&<div className="doc-chips"><SpecButton project={project} className=""/></div>}{goChips(changedHere)}{narrow&&m.id===lastAnswerId&&project&&pendingProposals(project).length>0&&<div className="doc-chips go-chips"><button type="button" onClick={()=>goCall(project!,{id:"go:proposal",label:"수정안 확인",tab,target:"proposal"})}><IconSwap size={16}/>수정안 확인</button></div>}{m.steps?.length?<TurnSteps steps={m.steps} onAsk={askActivity}/>:recentSteps&&m.id===recentSteps.messageId?<TurnSteps steps={recentSteps.steps} onAsk={askActivity}/>:null}{m.work&&<HelperWorkPanel work={m.work} full={turnWork[m.work.jobId]}/>}{m.attachments?.length?<div className="message-images">{m.attachments.map((a,i)=><a href={a.dataUrl} download={a.name} title={a.name} key={i}><img src={a.dataUrl} alt={a.name}/><span>{a.name}</span></a>)}</div>:null}{m.role==="assistant"&&!m.auto&&!m.spec&&<MessageActions text={m.text} busy={!!busy||!!helperLive} onRegenerate={connectorOnly&&m.id===lastAnswerId?()=>{const mine=messages.filter(x=>x.role==="user").at(-1);if(!mine)return;setRegenId(m.id);setStarter({id:"regen-"+Date.now(),text:mine.text.slice(0,4000),instruction:false,regenerate:true});}:null}/>}</div>
        </article>{under}{conceptAt.get(m.id)&&<ConceptInChat concepts={conceptAt.get(m.id)!} onOpen={openConcept}/>}{project&&room==="main"&&m.id===refAnchor&&<ReferenceGallery references={project.references??[]} busy={!!busy} canAsk={connectorOnly} onAction={input=>void action(input)} onFindPhotos={text=>{if(!busy)setStarter({id:"refs-"+Date.now(),text,instruction:false});}}/>}</Fragment>;})}
        {project&&room==="main"&&phase==="brainstorm"&&!(connectorOnly&&(wantsInstruction(project)||ideaBuilding(project)))&&(()=>{const card=stageCardFor(project);const pf=workflow!.profile;const hard=card.kind==="hardware"||card.kind==="both";
          const done=(k:string)=>k==="coreBehavior"?!!pf.coreBehavior.trim():k==="tools"?pf.toolsConfirmed:k==="firmwareExperience"?pf.firmwareExperience!=="unanswered":k==="codingExperience"?(pf.devProfile?.codingExperience??"unanswered")!=="unanswered":k==="whereToRun"?(pf.devProfile?.os??"unanswered")!=="unanswered":k==="whatToMake"?!!project.idea.trim():false;
          // 다 채운 체크리스트를 계속 띄우면 길잡이가 아니라 잔소리가 된다. 남은 항목이 있을 때만 둔다.
          // 연결한 AI와 이야기하는 화면에서는 다음에 할 말을 대장 달그락이 이끄므로, 다 찼으면 카드를 아예 접는다.
          const left=card.checklist.filter(c=>!done(c.key));
          if(!left.length)return null;
          // 폰에서는 이 카드가 늘 마지막 말 아래에 붙어 대화를 밀어냈다. 한 줄로 접을 수 있게 하고, 좁은 화면에서는 대화가 있으면 접어 둔다.
          return <FoldCard projectId={project.id} kind="checklist" label={`체크리스트 ${left.length}`} hasMessages={messages.length>0}><div className="intake-card"><strong>{card.title}</strong><p>{card.description}</p><div className="intake-status">{card.checklist.map(c=><span key={c.key} className={done(c.key)?"complete":""}>{c.label}</span>)}</div><button onClick={()=>hard?void openProfile():setHub("skill")} disabled={!!busy}>{card.action}</button><p className="connector-hint">{card.readyHint}</p></div></FoldCard>;})()}
        {!project&&loose.filter(m=>m.turnId!==helperLive?.turnId).map((m,i)=><article key={"loose"+i} className={"chat-message "+m.role+(m.role==="assistant"?" agent-chief":"")}>{m.role==="assistant"?<Avatar agent="chief"/>:null}<div className="message-body"><div className="message-meta"><strong>{m.role==="user"?"나":agentName("chief",preferences.shortNames)}</strong></div><MessageText files={fileLinks} text={m.text}/></div></article>)}
        {helperLive&&!project&&<article className="chat-message user"><div className="message-body"><div className="message-meta"><strong>나</strong></div><MessageText files={fileLinks} text={helperLive.user}/></div></article>}
        {/* 방금 보낸 말: 서버가 적기 전부터 바로 보인다 */}
        {project&&said&&(()=>{const pressed=actionLine({role:"user",text:said.text,button:said.button,attachments:said.photos});if(pressed)return <div className="action-line" role="note"><IconHand size={15}/><span>{pressed}</span></div>;return <article className="chat-message user"><div className="message-body"><MessageText files={fileLinks} text={personText(said.text,"user")}/>{said.photos.length?<div className="message-images">{said.photos.map((a,i)=><a key={i}><img src={a.dataUrl} alt={a.name}/><span>{a.name}</span></a>)}</div>:null}</div></article>;})()}
        {helperLive&&!liveUnder&&liveBubble}
        {busy&&<div className="thinking-message" role="status"><Avatar agent={activeSpeaker} busy/><div><strong>{busy}</strong><p><span className="loading-dots">…</span></p></div></div>}
        {!helperLive&&conceptAt.get("")&&<ConceptInChat concepts={conceptAt.get("")!} onOpen={openConcept}/>}
        {/* 사전 조사는 값이 나가서 사람이 먼저 정한다: 값과 두 단추. 누르기 전에는 조사하지 않는다 */}
        {project&&room==="main"&&!helperLive&&project.researchAsk&&<div className="research-ask" role="group" aria-label="사전 조사"><b>{researchTitle(costStatus)}</b><p>{project.researchAsk.question}</p><div className="research-ask-actions"><button type="button" className="primary" disabled={!!busy} onClick={()=>{const q=project.researchAsk!.question;setStarter({id:"research-"+Date.now(),text:"이것을 조사해 주세요: "+q,instruction:false,research:true});}}>조사하기</button><button type="button" disabled={!!busy} onClick={()=>void action({action:"research_skip"})}>건너뛰기</button></div></div>}
        {project&&room==="main"&&!helperLive&&!refAnchor&&(project.references??[]).some(r=>r.mode==="undecided")&&<ReferenceGallery references={project.references??[]} busy={!!busy} canAsk={connectorOnly} onAction={input=>void action(input)} onFindPhotos={text=>{if(!busy)setStarter({id:"refs-"+Date.now(),text,instruction:false});}}/>}
        {/* 대장의 마지막 답에 선택지가 있으면 누르는 칩으로. 누르면 그 답이 간다 */}
        {project&&room==="main"&&connectorOnly&&!helperLive&&!busy&&(()=>{/* 조의 받아 적기 같은 자동 기록이 뒤에 붙어도, 대장의 물음에 사람이 아직 답하지 않았으면 칩을 보인다 */const last=lastSaid(messages);return last&&last.role==="assistant"?<ReplyChoices key={last.id} text={last.text} onSend={answer=>{setChatPick(true);ask(answer);}}/>:null;})()}
        {/* 대장이나 서버가 이어서 하라고 한 단추는 늘 여기에 있다 (lib/continue-ask.ts) */}
        {continueButton}
        {/* 줄 선 설계: 누를 것이 없으니 고정하지 않고 대화 끝에 한 줄로 */}
        {project&&narrow&&chatOpen&&!working&&primary?.disabled&&project.designRun?.state==="queued"&&<p className="primary-why" role="note">{primary.label} · {primary.why}</p>}
        {loading&&<p className="loading-text">불러오는 중…</p>}<div ref={end}/>
      </div>
      </div>
      {project&&!narrow&&!shut&&safety}
      {project&&!narrow&&!shut&&(primary||tab==="try")&&<div className="tab-cta">{tab==="imagine"&&primary&&<FixChip project={project}/>}{primaryButton}{tab==="try"&&exits}</div>}
      {/* 좁은 화면에서 아래에 붙는 것은 입력창과, 지금 누를 수 있는 단추 하나뿐이다(lib/narrow.ts의 pinnedPrimary) */}
      {project&&narrow&&pinned&&<div className="tab-cta is-pinned">{pinned==="safety"?<button type="button" className="tab-primary is-safety" data-call="primary" onClick={()=>setSafetyAt(Date.now())}><IconWarn size={18}/> 안전 확인 {pendingSafety(project).length}</button>:primaryButton}</div>}

      {project&&crewNow&&<CrewChat key={project.id+crewNow.agent} project={project} room={crewNow} src={characterSrc} name={CREW_NAME[crewNow.agent]} files={fileLinks} onEnd={reloadProjects} onProject={putProject} onClose={()=>setCrewOpen(null)}/>}
      <footer className="composer-area" data-tour="composer" id="composer-area" /* 쓰는 중에 입력창의 단추를 누르면 초점(키보드)을 그대로 둔다: 키보드가 먼저 내려가면 자리가 움직여 누른 것이 빗나간다 */ onMouseDown={e=>{if(narrow&&document.activeElement instanceof HTMLTextAreaElement&&(e.target as Element).closest("button"))e.preventDefault();}} onFocus={e=>{if(narrow&&!chatOpen&&e.target instanceof HTMLTextAreaElement)openChat();}}>{project&&narrow&&chatSwap}{error&&<div role="alert" className="error-banner">{error}<button onClick={()=>setError("")}>닫기</button></div>}
        {connectorOnly?<HelperComposer onBehind={project&&crew[0]&&!crewNow?()=>openCrew(project.id,crew[0].agent):null} compact={narrow&&!!project} send={starter} onConnect={()=>setHub("ai")} onPlan={()=>setHub("plan")} onPath={setAiPath} onCost={noteCost} onJo={()=>openJo()} onActive={(turns,more)=>{setServerActive(cur=>JSON.stringify(cur)===JSON.stringify(turns)?cur:turns);setOpenTurns(cur=>JSON.stringify(cur)===JSON.stringify(more)?cur:more);}} speaker={agentName(room!=="main"?room as AgentId:"chief",false)} project={project} channel={room} costNote={project&&room==="main"&&awaitingFirstAnswers(project)?(()=>{const c=turnCostLine(costStatus,"analysis");return c?`답하면 분석 시작 · ${c.line}`:null;})():null} placeholder={project?"대장에게 말하기":"머릿속 아이디어를 들려주세요."} draft={draft} suggestion={room!=="main"||(narrow&&project)?null:suggestNext(project)} onProject={accept} onLive={setHelperLive} onSaying={setSaying} onTurnEnd={helperTurnEnd}/>:!viewerReady?null:<div className="connector-composer"><strong>운영자 계정은 보기 전용</strong><p>대화는 <a href="/admin">참여자 관리</a>에서 만든 참여자 계정으로 해요.</p></div>}{/* 'AI가 만들었으니 확인해 주세요' 알림은 화면 곳곳에 두지 않는다. 처음 들어온 화면(아직 프로젝트가 없는 새 아이디어 화면) 아래 이 한 줄만 둔다. 실제 위험(전원·배터리·열)과 실물로 확인하지 않은 파일의 알림은 그 자리에 그대로 있다. */}
        {!project?<p className="composer-footnote quiet-notice">AI 설계는 틀릴 수 있어요. 사기 전에 한 번 확인해 주세요.</p>:project.lastAgentMode==="mock"?<p className="composer-footnote">연습 모드</p>:null}
      </footer>
      </div>
    </section>
    {showArtifacts&&project&&<>
      <ResizeHandle className="workbench-resizer" controls="workbench-panel" label="작업대 크기 조절" axis={layout.stacked?"y":"x"} reverse value={layout.stacked?layout.sizes.workbenchHeight:layout.sizes.workbench} min={layout.stacked?180:280} max={layout.stacked?800:1000} onResize={v=>resize(layout.stacked?"workbenchHeight":"workbench",v)} onReset={()=>resize(layout.stacked?"workbenchHeight":"workbench",layout.stacked?360:460)}/>
      {!viewing&&place?<ResultPage key={project.id+place.id} id={place.id} focus={place.focus} project={project} busy={!!busy||talkBusy} making={making} codeCost={turnCostLine(costStatus,"code")} onProject={putProject} onAsk={ask} onJo={entry=>openJo(entry)} onDetail={openDetail} onReload={reloadProjects} onBack={()=>setPlace(null)} onClose={()=>setPanelHidden(true)}/>:viewing?<WorkbenchPanel key={project.id} results={resultRows(project,items,making)} onResult={id=>openDetail("result:"+id)} onHide={()=>setPanelHidden(true)} project={project} items={items} selected={selectedItem.id} busy={!!busy} onSelect={id=>setWorkbench(project.id,true,id)} onClose={()=>setWorkbench(project.id,false,selectedItem.id)} onAction={action} ownerName={viewer.kind==="user"?viewer.name:"나"} newMarks={newMarks} shortNames={preferences.shortNames} connectorOnly={connectorOnly} onProject={putProject} docChanged={docChanged} docFocus={docFocus} onBoard={async body=>{await boardAction(body);}}/>:<DocsPanel key={project.id+"-docs"} results={resultRows(project,items,making)} onResult={id=>openDetail("result:"+id)} items={items} tab={tab} onOpen={id=>setWorkbench(project.id,true,id)} onClose={()=>setPanelHidden(true)} auto={board.cards.length?autoStatus(boardOf(project),workflow?.activeAgents??[],undefined,{implied:autoImplied(project,open.lanes),rank:cardRanker(project),hold:holdApp(project),busy:open.behind.filter(b=>b.projectId===project.id).length}):null} busy={!!busy} onAuto={on=>void boardAction({action:"auto",on})}/>}
    </>}
    
    {connectorOnly&&<HelperAsks onAsks={setHelperAsks} show={asksShow}/>}
    <CallNotice ready={!loading} quiet={`${showWorkshop}:${callAt?.nonce??0}`} groups={myCalls} here={{projectId:project?.id??null,tab,tabShown:narrow?!chatOpen:!shut,chatShown:!narrow||chatOpen}} onGo={goCall}/>
    {project&&<IssueDialog project={project} onProject={putProject}/>}
    {project&&jo&&<JoSheet projectId={project.id} open={jo} revision={project.updatedAt} memoCount={memoCount} onMemoCount={n=>setMemoOpen(all=>all[project.id]===n?all:{...all,[project.id]:n})} onClose={()=>setJo(null)}/>}
    {showTutorial&&!setup&&<Tour stations={tourStations} onClose={()=>{setShowTutorial(false);setTutorialSeen(true);}}/>}
    {showWorkshop&&<CallsPanel groups={[...myCalls].sort((a,b)=>Number(b.project.id===selectedId)-Number(a.project.id===selectedId))} asks={helperAsks} onGo={goCall} onAsk={()=>{setShowWorkshop(false);setAsksShow(n=>n+1);}} onClose={()=>setShowWorkshop(false)}/>}
    {setup&&<SetupWizard resume={setup==="resume"} onClose={()=>setSetup(null)}/>}
    {hub&&<AccountHub key={hub} initialTab={hub} project={project} hasAccount={viewer.kind==="user"} settings={{shortNames:preferences.shortNames,onToggleShortNames:toggleShortNames,onTutorial:()=>{setHub(null);setShowTutorial(true);},onProjectSettings:project?()=>{setHub(null);void openProfile();}:null,onDevConnect:project?()=>{setHub(null);setConnectTab("dev");}:null,projectName:project?.name??null}} onClose={()=>setHub(null)} onSaved={()=>{void fetch("/api/projects",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(b=>{if(b)setProjects(b.projects);}).catch(()=>{});}}/>}
    {haveAsk&&project&&<div className="modal-backdrop" onClick={()=>setHaveAsk(false)}>
      <section className="profile-modal delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="have-ask-title" onClick={e=>e.stopPropagation()}>
        <header><h2 id="have-ask-title">부품 {shopGroups(project).flatMap(g=>g.lines).filter(l=>l.status!=="received").length}종</h2><button aria-label="닫기" onClick={()=>setHaveAsk(false)}>×</button></header>
        <ul className="order-ask-list">{shopGroups(project).flatMap(g=>g.lines).filter(l=>l.status!=="received").map(l=><li key={l.key}>{l.name}{l.qty>1?` ${l.qty}개`:""}</li>)}</ul>
        <p className="muted">모두 손에 있나요?</p>
        <div className="delete-actions"><button onClick={()=>setHaveAsk(false)}>아직이에요</button><button className="strong" onClick={()=>void markHave()}>네, 다 있어요</button></div>
      </section>
    </div>}
    {fixAsk&&project&&<StartAsk project={project} onClose={()=>setFixAsk(false)} onStart={()=>{setFixAsk(false);void startBuild();}} onFix={text=>{setFixAsk(false);fillChat(text);}}/>}
    {orderAsk&&<div className="modal-backdrop" onClick={()=>setOrderAsk(null)}>
      <section className="profile-modal delete-modal" role="alertdialog" aria-modal="true" aria-labelledby="order-ask-title" onClick={e=>e.stopPropagation()}>
        <header><h2 id="order-ask-title">상품을 못 찾은 것 {orderAsk.length}종</h2><button aria-label="닫기" onClick={()=>setOrderAsk(null)}>×</button></header>
        <ul className="order-ask-list">{orderAsk.map(n=><li key={n}>{n}</li>)}</ul>
        <p className="muted">이것까지 다 주문했나요?</p>
        <div className="delete-actions"><button onClick={()=>setOrderAsk(null)}>아직이에요</button><button className="strong" onClick={()=>void markOrdered(true)}>네, 다 주문했어요</button></div>
      </section>
    </div>}
    {deleting&&<DeleteProjectDialog project={deleting} used={projects.length} limit={viewer.kind==="user"?viewer.projectLimit??null:null} onClose={()=>setDeleting(null)} onDeleted={id=>{setDeleting(null);setProjects(ps=>ps.filter(x=>x.id!==id));if(selectedId===id)switchProject(null);}}/>}
    {project&&<SpecHost key={"spec"+project.id} project={project} busy={!!busy} onSend={act=>boardAction(act)}/>}
    {connectTab&&project&&<ConnectPanel key={project.id} project={project} tab={connectTab} busy={!!busy} onTab={setConnectTab} onClose={()=>setConnectTab(null)} onAction={action} onAccount={()=>{setConnectTab(null);setHub("skill");}}/>}
    {showProfile&&project&&<ProjectSettings projectName={project.name} profile={profile} busy={!!busy} onChange={setProfile} onSave={()=>void saveProfile()} onClose={()=>setShowProfile(false)} onAccount={tab=>{setShowProfile(false);setHub(tab);}}/>}
  </main></LearnModeContext.Provider>;
}
