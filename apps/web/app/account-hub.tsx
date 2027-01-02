"use client";
import { useEffect, useRef, useState } from "react";
import AiPathPanel from "./ai-path-panel";
import { missingProviderNote, PROVIDER_LABEL, providersIn, type ListedModel } from "../lib/ai-providers";
import type { LocalProject, MakerProfile } from "../lib/project-types";
import { CHECKLIST, extraQuestionsFor, type ExtraAnswers } from "../lib/checklist";
import { CODING_EXPERIENCE, DEV_INSTALL_OPTIONS, DEV_TOOL_GROUPS, DEV_TOOL_OPTIONS, DEV_TOOLS_MAX, devToolsOf, emptyDevProfile, projectInstructions, withDevTools } from "../lib/dev-handoff";
import { emptyProfile, personPart, TOOL_OPTIONS } from "../lib/workflow";
import AccountPanel from "./account-panel";
import PlanPanel from "./plan-panel";
import { HELPER_COMMAND, HELPER_REPO_URL } from "./helper-composer";
import { HELPER_INSTALL } from "../lib/helper-setup";
import TerminalHelp from "./terminal-help";
import HelperLinkChip from "./helper-link-chip";
import { AiLogin, AutostartChoice, CodingSwitch, ComputerPick, StopButton, TakeoverNote, type HelperPlace } from "./helper-computer";
import { HELPER_CHANGED_EVENT } from "./helper-power";
import type { HelperLink } from "../lib/helper-link";
import MakerspaceList from "./makerspace-list";
import OwnedPartsField from "./owned-parts-field";
import { FilamentList } from "./filament/filament-list";
import { ExtraFields } from "./project-extras";
import { SuggestSection } from "./suggest-form";

// 나에 대한 것은 전부 여기 한 곳에 모은다. 예전에는 '내 계정', '제작 프로필',
// '메이커스페이스', 'AI 연결', '개발 연결'이 사이드바에 따로 있었고, 같은 질문(코딩 경험,
// 쓰는 도구)이 두 군데에서 따로 물렸다. 프로젝트마다 달라지는 것(핵심 동작·예산·기한)만
// 프로젝트 설정에 남긴다.
//
// 여기 값은 어디서 채워지든 같은 자리다: 처음 들어올 때의 체크리스트, 대장 달그락이
// 대화하다 물어서 적은 것, 내가 여기서 직접 고친 것.
export type HubTab = "skill" | "gear" | "place" | "ai" | "plan" | "account" | "settings";
export type HubSettings = { shortNames: boolean; onToggleShortNames: () => void; onTutorial: () => void; onProjectSettings: (() => void) | null; onDevConnect: (() => void) | null; projectName: string | null };
// 탭마다 붙던 설명 글은 뺐다. 질문만 봐도 답할 수 있고, 글이 많으면 읽다 지친다(운영자 휴대폰 확인).
const TABS: Array<{ id: HubTab; label: string }> = [
  { id: "skill", label: "경험" },
  { id: "gear", label: "장비·부품" },
  { id: "place", label: "만드는 곳" },
  { id: "ai", label: "AI 연결" },
  { id: "plan", label: "요금" },
  { id: "account", label: "계정·내 기록" },
  { id: "settings", label: "설정" }
];
const option = (key: "solderingSkill" | "printerAccess" | "travelRange") => CHECKLIST.find((q) => q.key === key)!;
const EDITED: Array<keyof MakerProfile> = ["tools", "toolsConfirmed", "firmwareExperience", "solderingSkill", "printerAccess", "region", "travelRange", "ownedParts", "devProfile", "extras", "learningMode"];

function Copy({ value, label = "복사" }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return <button type="button" className="copy-button" onClick={() => { void navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>{done ? "복사됨" : label}</button>;
}

function AiTab({ project }: { project: LocalProject | null }) {
  const [helper, setHelper] = useState<{ online: boolean; model: string | null; account: string | null; models?: ListedModel[]; link?: HelperLink } & HelperPlace | null>(null);
  const [connectorUrl, setConnectorUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetch("/api/helper/status", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((b) => { if (alive && b) setHelper(b); }).catch(() => {});
    void load();
    void fetch("/api/me", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((b) => { if (alive && b?.connectorUrl) setConnectorUrl(b.connectorUrl); }).catch(() => {});
    const timer = setInterval(load, 8000);
    window.addEventListener(HELPER_CHANGED_EVENT, load);
    return () => { alive = false; clearInterval(timer); window.removeEventListener(HELPER_CHANGED_EVENT, load); };
  }, []);
  const command = HELPER_COMMAND;
  const [guide, setGuide] = useState(false);
  const have = helper?.online ? providersIn(helper.models ?? [], helper.model) : [];
  const oneOnly = helper ? missingProviderNote(helper.online, helper.models ?? [], helper.model) : null;
  return <>
    <AiPathPanel />
    <h3 className="connect-subtitle">내 AI로 쓰기 ① 달그락 연결 앱</h3>
    <p className="helper-state">{helper == null ? "확인 중" : <HelperLinkChip link={helper.link ?? (helper.online ? "connected" : "none")} name={helper.online ? null : helper.computer?.name} version={helper.computer?.version} onSetup={() => setGuide(true)} />}{helper?.online && <> <ComputerPick status={helper} /></>}{helper?.online && have.length > 0 && <small className="muted"> {have.map((p) => PROVIDER_LABEL[p]).join(" · ")}</small>}</p>
    {helper?.online && <div className="helper-switches">
      <TakeoverNote status={helper} />
      <AiLogin status={helper} onSetup={() => setGuide(true)} />
      <CodingSwitch status={helper} onSetup={() => setGuide(true)} />
      <AutostartChoice status={helper} />
      <StopButton status={helper} />
    </div>}
    <p>내 컴퓨터에 한 번 설치하면 컴퓨터를 켤 때마다 저절로 이어져요. 대화는 이 화면에서(휴대폰에서도) 하고, 답은 그 컴퓨터의 <b>Claude 구독</b>이나 <b>ChatGPT 요금제</b>로 만들어요. 달그락 잔액은 줄지 않아요.</p>
    {oneOnly && (helper?.computer?.ais ? <p><button type="button" onClick={() => setGuide(true)}>다른 AI도 연결</button></p> : <p className="helper-note">{oneOnly}</p>)}
    {helper && !helper.online && (helper.link ?? "none") === "none" && <p><button type="button" className="primary" onClick={() => setGuide(true)}>설치</button></p>}
    <details className="hub-more"><summary>직접 켜기 · 지우기</summary>
      <p>아래 한 줄로도 설치하고 켜요. Node.js가 없어도 알아서 받아요.</p>
      <p><b>윈도우</b> · 명령 프롬프트(cmd)</p>
      <div className="copy-row"><code>{HELPER_INSTALL.windows}</code><Copy value={HELPER_INSTALL.windows} /></div>
      <p><b>맥</b> · 터미널</p>
      <div className="copy-row"><code>{HELPER_INSTALL.mac}</code><Copy value={HELPER_INSTALL.mac} /></div>
      <p>지우려면 설치 폴더(맥 <code>~/.dalgrak-helper</code>, 윈도우 <code>%LOCALAPPDATA%\dalgrak-helper</code>) 안의 <b>달그락 지우기</b>를 두 번 눌러요. 함께 켜기와 로그인 정보까지 지워요. 만든 프로젝트 파일은 남아요.</p>
    </details>
    {guide && <TerminalHelp command={command} onClose={() => setGuide(false)} />}
    <p className="muted"><a href={HELPER_REPO_URL} target="_blank" rel="noreferrer noopener">연결 앱이 무엇을 어디로 보내는지 보기 (공개 코드)</a></p>

    <details className="hub-more"><summary>내 AI로 쓰기 ② 커넥터 · Claude·ChatGPT 앱에서 대화하고 결과만 여기서 봐요</summary>
      <p>연결 앱을 켜지 않아도 돼요. 대화는 그 AI 앱에서 하고, 저장된 설계는 이 화면에 그대로 나타나요. 그 앱의 설정 → 커넥터 → 커스텀 커넥터 추가에 아래 주소를 넣어요.</p>
      {connectorUrl ? <div className="copy-row"><code>{connectorUrl}</code><Copy value={connectorUrl} /></div> : <p className="muted">커넥터 주소를 불러오지 못했어요.</p>}
      {project ? <>
        <p className="muted">그 앱의 프로젝트 지침에 붙여넣으면 대화가 <b>「{project.name}」에만</b> 쌓여요.</p>
        <pre className="instructions-box">{projectInstructions(project)}</pre><Copy value={projectInstructions(project)} label="지침 복사" />
      </> : <p className="muted">프로젝트를 열면 지침 문구가 여기에 나와요.</p>}
    </details>
  </>;
}

export default function AccountHub({ initialTab = "skill", project, hasAccount, settings, onClose, onSaved }: {
  settings: HubSettings;
  initialTab?: HubTab;
  project: LocalProject | null;
  /** 참여자 계정이면 로그인·보안 탭이 있다. 운영자 로그인에는 없다 */
  hasAccount: boolean;
  onClose: () => void;
  /** 경험·장비가 바뀌면 열려 있는 프로젝트들도 다시 읽는다 */
  onSaved: () => void;
}) {
  const [tab, setTab] = useState<HubTab>(initialTab);
  const [profile, setProfile] = useState<MakerProfile | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  // 저장 확인은 버튼 글자로만 잠깐 보여 준다. 따로 상자를 띄우면 그 뒤의 질문을 가린다.
  const [justSaved, setJustSaved] = useState(false);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [toolText, setToolText] = useState("");
  const [error, setError] = useState("");
  // 로그인·보안과 요금은 참여자 계정에만 있다(운영자 로그인에는 잔액이 없다)
  const tabs = TABS.filter((t) => hasAccount || (t.id !== "account" && t.id !== "plan"));

  useEffect(() => {
    fetch("/api/me/profile", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((b) => setProfile({ ...emptyProfile(), ...(b?.profile ?? {}) })).catch(() => setProfile(emptyProfile()));
  }, []);

  useEffect(() => () => { if (savedTimer.current) clearTimeout(savedTimer.current); }, []);

  const change = (patch: Partial<MakerProfile>) => { setProfile((p) => ({ ...(p ?? emptyProfile()), ...patch })); setDirty(true); setJustSaved(false); };
  const dev = profile?.devProfile ?? emptyDevProfile();
  const changeDev = (patch: Partial<typeof dev>) => change({ devProfile: { ...dev, ...patch } });
  // 코드를 만들 때 쓰는 도구: 여러 개 고르기. null이면 아직 답하지 않은 것, 빈 목록이면 "아직 모르겠어요".
  const devTools = devToolsOf(dev);
  const setDevTools = (next: string[]) => change({ devProfile: withDevTools(dev, next) });
  const toggleDevTool = (id: string) => setDevTools(devTools?.includes(id) ? devTools.filter((t) => t !== id) : [...(devTools ?? []), id]);
  const customTools = (devTools ?? []).filter((t) => !DEV_TOOL_OPTIONS.some((o) => o.id === t));
  const addDevTool = () => { const name = toolText.trim().slice(0, 40); if (name) setDevTools([...(devTools ?? []), name]); setToolText(""); };
  const toolsUnsure = devTools != null && devTools.length === 0;

  async function save() {
    if (!profile || busy) return;
    setBusy(true); setError("");
    try {
      // 메이커스페이스 목록은 자기 자리에서 따로 저장된다. 그 사이 바뀐 것을 덮어쓰지 않도록
      // 최신 값을 읽어 이 창에서 고친 항목만 얹는다.
      const latest = await fetch("/api/me/profile", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).catch(() => null);
      const base: MakerProfile = { ...emptyProfile(), ...(latest?.profile ?? {}) };
      const merged = { ...base, ...Object.fromEntries(EDITED.map((key) => [key, profile[key]])) } as MakerProfile;
      const response = await fetch("/api/me/profile", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(personPart(merged)) });
      if (response.status === 401) { window.location.assign("/login"); return; }
      if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? "저장하지 못했어요.");
      setDirty(false); setJustSaved(true);
      if (savedTimer.current) clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setJustSaved(false), 2000);
      onSaved();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "저장하지 못했어요."); }
    finally { setBusy(false); }
  }
  const close = () => { if (!dirty || window.confirm("저장하지 않은 변경이 있어요. 닫을까요?")) onClose(); };
  const radios = (key: "solderingSkill" | "printerAccess" | "travelRange") => <fieldset><legend>{option(key).question}</legend>{option(key).options!.map((o) => <label className="radio-option" key={o.value}><input type="radio" name={`hub-${key}`} checked={profile?.[key] === o.value} onChange={() => change({ [key]: o.value } as Partial<MakerProfile>)} />{o.label}</label>)}</fieldset>;
  const printer = profile?.printerAccess ?? "unanswered";
  // 다니는 곳이 있는 사람에게는 찾는 법을 내밀지 않는다. 예약도 스스로 한다.
  const hasSpace = printer === "makerspace_have";
  const offerFinder = printer === "makerspace" || printer === "none" || printer === "unanswered";
  // 추가 질문은 접어 둔다. 탭이 글로 가득 차면 정작 필수 항목이 안 보인다.
  const extras = (which: "skill" | "gear" | "place") => { const questions = extraQuestionsFor(which); const answers: ExtraAnswers = profile?.extras ?? {}; const done = questions.filter((q) => Array.isArray(answers[q.id]) ? (answers[q.id] as string[]).length > 0 : !!answers[q.id]).length;
    return <details className="px-more"><summary>더 알려주기 <small>{done}/{questions.length}</small></summary><ExtraFields questions={questions} answers={answers} name={`hub-extra-${which}`} onChange={(next) => change({ extras: next })} /></details>; };
  const current = tabs.find((t) => t.id === tab) ?? tabs[0];
  const editable = tab === "skill" || tab === "gear" || tab === "place" || tab === "settings";

  return <div className="modal-backdrop" onClick={close}>
    <section className="profile-modal connect-modal account-hub" role="dialog" aria-modal="true" aria-label="내 계정" onClick={(e) => e.stopPropagation()}>
      <header><h2>내 계정</h2><button aria-label="닫기" onClick={close}>×</button></header>
      <div className="connect-tabs hub-tabs" role="tablist">{tabs.map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "active" : ""} onClick={() => setTab(t.id)}>{t.label}</button>)}</div>

      {editable && !profile && <p>불러오는 중…</p>}

      {tab === "skill" && profile && <>
        <fieldset><legend>보드에 코드를 올려본 적 있나요? <small>(하드웨어)</small></legend>{([["none", "처음이에요 · 단계마다 안내가 필요해요"], ["guided", "안내를 보면서 해본 적 있어요"], ["independent", "보드 설정과 업로드를 직접 할 수 있어요"]] as const).map(([v, label]) => <label className="radio-option" key={v}><input type="radio" name="hub-firmware" checked={profile.firmwareExperience === v} onChange={() => change({ firmwareExperience: v })} />{label}</label>)}</fieldset>
        {radios("solderingSkill")}
        <fieldset><legend>코딩 경험 <small>(소프트웨어)</small></legend>{(["none", "guided", "independent"] as const).map((v) => <label className="radio-option" key={v}><input type="radio" name="hub-coding" checked={dev.codingExperience === v} onChange={() => changeDev({ codingExperience: v })} />{CODING_EXPERIENCE[v]}</label>)}</fieldset>
        <fieldset className="dev-tools"><legend>코드를 만들 때 쓸 도구 <small>(여러 개 선택)</small></legend>
          {DEV_TOOL_GROUPS.map((group) => <div key={group.title} className="dev-tool-group" role="group" aria-label={group.title}><h4>{group.title}</h4>
            <div className="tool-checks">{group.options.map((o) => <label key={o.id}><input type="checkbox" checked={devTools?.includes(o.id) ?? false} onChange={() => toggleDevTool(o.id)} />{o.label}</label>)}</div></div>)}
          {customTools.length > 0 && <div className="tool-checks dev-tool-custom">{customTools.map((t) => <label key={t}><input type="checkbox" checked onChange={() => toggleDevTool(t)} />{t}</label>)}</div>}
          <div className="shop-add"><input className="profile-input" maxLength={40} aria-label="다른 도구 직접 적기" placeholder="직접 적기" value={toolText} onChange={(e) => setToolText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addDevTool(); } }} /><button type="button" onClick={addDevTool} disabled={!toolText.trim() || (devTools?.length ?? 0) >= DEV_TOOLS_MAX}>추가</button></div>
          <label className="none-check"><input type="checkbox" checked={toolsUnsure} onChange={(e) => change({ devProfile: e.target.checked ? withDevTools(dev, []) : { ...dev, tools: undefined, tool: "undecided" } })} />아직 모르겠어요</label>
        </fieldset>
        <fieldset><legend>내 컴퓨터</legend><div className="choice-row">{(["mac", "windows", "linux"] as const).map((v) => <label key={v} className={dev.os === v ? "on" : ""}><input type="radio" name="hub-os" checked={dev.os === v} onChange={() => changeDev({ os: v })} />{{ mac: "Mac", windows: "Windows", linux: "Linux" }[v]}</label>)}</div></fieldset>
        <fieldset><legend>컴퓨터에 이미 설치된 것</legend><div className="tool-checks">{DEV_INSTALL_OPTIONS.map((t) => <label key={t}><input type="checkbox" checked={dev.installed.includes(t)} onChange={(e) => changeDev({ confirmed: true, installed: e.target.checked ? [...dev.installed, t] : dev.installed.filter((x) => x !== t) })} />{t}</label>)}</div><label className="none-check"><input type="checkbox" checked={dev.confirmed && !dev.installed.length} onChange={(e) => changeDev({ installed: [], confirmed: e.target.checked })} />아무것도 설치하지 않았어요</label></fieldset>
        {extras("skill")}
      </>}

      {tab === "gear" && profile && <>
        <fieldset><legend>사용할 수 있는 제작 도구</legend><div className="tool-checks">{TOOL_OPTIONS.map((t) => <label key={t}><input type="checkbox" checked={profile.tools.includes(t)} onChange={(e) => change({ toolsConfirmed: true, tools: e.target.checked ? [...profile.tools, t] : profile.tools.filter((x) => x !== t) })} />{t}</label>)}</div><label className="none-check"><input type="checkbox" checked={profile.toolsConfirmed && !profile.tools.length} onChange={(e) => change({ tools: [], toolsConfirmed: e.target.checked })} />아직 보유한 도구가 없어요</label></fieldset>
        <OwnedPartsField parts={profile.ownedParts ?? []} onChange={(next) => change({ ownedParts: next })} />
        {/* 필라멘트는 한 줄씩 바로 저장된다 */}
        <fieldset className="hub-filament"><legend>가진 필라멘트 <small>(선택)</small></legend><FilamentList list={profile.ownedFilaments ?? []} onChange={(next) => setProfile((p) => (p ? { ...p, ownedFilaments: next } : p))} /></fieldset>
        <ShopsField shops={profile.preferredShops ?? []} onChange={(next) => change({ preferredShops: next })} />
        {radios("printerAccess")}
        {extras("gear")}
      </>}

      {tab === "place" && profile && <>
        <label>어느 지역에서 만드나요?<input className="profile-input" type="text" maxLength={60} placeholder="예: 서울 마포구" value={profile.region ?? ""} onChange={(e) => change({ region: e.target.value })} /></label>
        {radios("travelRange")}
        <h3 className="connect-subtitle">{hasSpace ? "다니는 메이커스페이스" : "메이커스페이스"}</h3>
        {offerFinder && <details className="hub-more hub-finder"><summary>메이커스페이스 찾는 법</summary>
          <p>3D 프린터, 레이저 커터 같은 장비를 기본 교육을 받고 무료나 재료비 정도로 빌려 쓰는 곳이에요. 팹랩, 무한상상실, 도서관 메이커존도 같은 부류예요.</p>
          <ul className="maker-tips"><li><b>메이크올(makeall.com)</b>에서 지역으로 검색해요.</li><li>검색어: “[내 지역] 메이커스페이스 3D 프린터 예약”</li><li>달그락에게 “내 근처 메이커스페이스 찾아줘”라고 말해도 돼요.</li></ul>
        </details>}
        <MakerspaceList finder={offerFinder} />
        {extras("place")}
      </>}

      {tab === "ai" && <AiTab project={project} />}
      {tab === "plan" && hasAccount && <PlanPanel onConnect={() => setTab("ai")} />}
      {tab === "account" && hasAccount && <AccountPanel embedded onClose={onClose} />}
      {tab === "settings" && <>
        {/* 요금과 내 AI 연결은 설정에서 한 번에 간다 */}
        <div className="settings-rows settings-quick">
          {hasAccount && <button onClick={() => setTab("plan")}><b>요금</b><small>잔액, 한도, 충전</small></button>}
          <button onClick={() => setTab("ai")}><b>내 AI 연결</b><small>내 구독으로 쓰기</small></button>
        </div>
        {settings.projectName && <><h3 className="connect-subtitle">지금 연 프로젝트 · {settings.projectName}</h3>
          <div className="settings-rows">
            <button onClick={() => settings.onProjectSettings?.()}><b>프로젝트 설정</b><small>무엇을 만드는지, 목적, 기한, 예산</small></button>
            <button onClick={() => settings.onDevConnect?.()}><b>앱·코드 만들기 연결</b><small>쓰는 도구와 명세서</small></button>
          </div></>}
        <h3 className="connect-subtitle">배우면서 만들기</h3>
        <label className="ld-toggle"><input type="checkbox" checked={profile?.learningMode === true} disabled={!profile} onChange={(e) => change({ learningMode: e.target.checked })} /><span><b>학습 모드</b><small>단계마다 왜 그렇게 하는지 더 자세히 알려줘요.</small></span></label>
        <h3 className="connect-subtitle">화면</h3>
        <div className="settings-rows">
          <button onClick={settings.onToggleShortNames} aria-pressed={settings.shortNames}><b>달그락 이름 짧게 보기</b><small>{settings.shortNames ? "켜짐" : "꺼짐"}</small></button>
          <button onClick={settings.onTutorial}><b>사용법 다시 보기</b><small>화면 안내</small></button>
        </div>
        {hasAccount && <><h3 className="connect-subtitle">건의하기</h3><SuggestSection /></>}
        <form method="post" action="/api/session" className="settings-logout"><input type="hidden" name="intent" value="logout" /><button>로그아웃</button></form>
      </>}

      {editable && profile && <div className="hub-save">
        {error && <p className="login-error" role="alert">{error}</p>}
        <button className="primary" disabled={busy || !dirty} onClick={() => void save()}>{busy ? "저장하는 중…" : dirty ? "저장" : justSaved ? "저장했어요" : "저장됨"}</button>
        <span className="sr-only" role="status">{justSaved ? "저장했어요" : ""}</span>
      </div>}
    </section>
  </div>;
}

// 자주 쓰는 구매처. 달그락이 부품을 찾을 때 먼저 본다.
const SHOP_OPTIONS = ["디바이스마트", "엘레파츠", "아이씨뱅큐", "메카솔루션", "쿠팡", "네이버 쇼핑", "알리익스프레스", "디지키", "마우저"];
function ShopsField({ shops, onChange }: { shops: string[]; onChange: (next: string[]) => void }) {
  const [text, setText] = useState("");
  const toggle = (name: string) => onChange(shops.includes(name) ? shops.filter((s) => s !== name) : [...shops, name].slice(0, 12));
  const add = () => { const name = text.trim().slice(0, 40); if (name && !shops.includes(name)) onChange([...shops, name].slice(0, 12)); setText(""); };
  return <fieldset><legend>자주 쓰는 구매처 <small>(선택)</small></legend>
    <small className="muted">고른 곳부터 찾아봐요.</small>
    <div className="tool-checks">{[...SHOP_OPTIONS, ...shops.filter((s) => !SHOP_OPTIONS.includes(s))].map((name) => <label key={name}><input type="checkbox" checked={shops.includes(name)} onChange={() => toggle(name)} />{name}</label>)}</div>
    <div className="shop-add"><input className="profile-input" maxLength={40} placeholder="다른 곳 직접 적기" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} /><button type="button" onClick={add} disabled={!text.trim()}>추가</button></div>
  </fieldset>;
}
