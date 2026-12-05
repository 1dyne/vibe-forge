// 두 입구 비교: dalgrak.app(설명형 첫 화면 먼저, entry=main)과 find.dalgrak.app(온보딩 먼저, entry=find).
// 각 단계는 그 이벤트를 남긴 익명 세션 수다. 세션 값은 브라우저 탭마다 따로 생기고
// 온보딩 주소 → 대장간 주소로 넘어가면 새로 생기므로, 한 사람을 끝까지 잇는 숫자가 아니라
// 단계별로 몇 번의 방문이 거기까지 왔는지를 센다. 개인정보(이메일·아이디어)는 쓰지 않는다.
export const ENTRIES = ["main", "find"] as const;
export type Entry = (typeof ENTRIES)[number];
export const ENTRY_LABEL: Record<Entry, string> = { main: "dalgrak.app · 설명 먼저", find: "find.dalgrak.app · 온보딩 먼저" };

export const FUNNEL_STEPS = [
  { name: "entry_view", label: "방문", hint: "첫 화면(설명형) 또는 온보딩 첫 화면을 연 세션" },
  { name: "onboard_done", label: "온보딩 끝", hint: "온보딩 마지막 화면(이런 식으로 만들어져요)까지 온 세션" },
  { name: "join_view", label: "가입 화면", hint: "가입 화면을 연 세션" },
  { name: "signup_done", label: "가입", hint: "가입을 마치고 처음 들어온 세션" },
  { name: "first_project", label: "첫 프로젝트", hint: "온보딩 아이디어가 첫 프로젝트로 만들어진 세션" },
  { name: "instruction_view", label: "조립 설명서 봄", hint: "내 조립 설명서(3D·조립·부품 목록)가 보인 세션" },
  { name: "instruction_build", label: "이대로 만들게요", hint: "조립 설명서에서 '이대로 만들게요'를 누른 세션" }
] as const;
export const INAPP_STEPS = [
  { name: "join_inapp", label: "앱 안 브라우저로 가입 화면을 연 세션" },
  { name: "join_inapp_copy", label: "주소 복사를 누른 세션" },
  { name: "join_inapp_open", label: "다른 브라우저로 열기를 누른 세션" },
  { name: "join_inapp_google", label: "그래도 구글 가입을 누른 세션 (구글이 막는 곳)" }
] as const;
export const FUNNEL_EVENT_NAMES: string[] = [...FUNNEL_STEPS.map((s) => s.name), ...INAPP_STEPS.map((s) => s.name)];

export type FunnelRow = { name: string; entry: string | null; app?: string | null; sessions: number };
export type EntryFunnel = {
  steps: Array<{ name: string; label: string; hint: string; byEntry: Record<Entry | "unknown", number> }>;
  inApp: Array<{ name: string; label: string; byEntry: Record<Entry | "unknown", number> }>;
  inAppApps: Array<{ app: string; sessions: number }>;
};

const entryOf = (value: string | null | undefined): Entry | "unknown" => (value === "main" || value === "find" ? value : "unknown");
const empty = () => ({ main: 0, find: 0, unknown: 0 });

/** 이벤트 한 줄씩(name, entry, session)을 받아 입구별 단계 수를 만든다. 같은 세션은 한 번만 센다. */
export function entryFunnelFrom(events: Array<{ name: string; session: string | null; props: Record<string, unknown> }>): EntryFunnel {
  const seen = new Map<string, Set<string>>();
  const apps = new Map<string, Set<string>>();
  for (const e of events) {
    if (!FUNNEL_EVENT_NAMES.includes(e.name) || !e.session) continue;
    const key = `${e.name}|${entryOf(typeof e.props.entry === "string" ? e.props.entry : null)}`;
    if (!seen.has(key)) seen.set(key, new Set());
    seen.get(key)!.add(e.session);
    if (e.name === "join_inapp" && typeof e.props.app === "string") {
      if (!apps.has(e.props.app)) apps.set(e.props.app, new Set());
      apps.get(e.props.app)!.add(e.session);
    }
  }
  return fromRows([...seen].map(([key, set]) => { const [name, entry] = key.split("|"); return { name, entry, sessions: set.size }; }), [...apps].map(([app, set]) => ({ app, sessions: set.size })));
}

export function fromRows(rows: FunnelRow[], appRows: Array<{ app: string; sessions: number }>): EntryFunnel {
  const count = (name: string) => {
    const by = empty();
    for (const r of rows) if (r.name === name) by[entryOf(r.entry)] += r.sessions;
    return by;
  };
  return {
    steps: FUNNEL_STEPS.map((s) => ({ ...s, byEntry: count(s.name) })),
    inApp: INAPP_STEPS.map((s) => ({ ...s, byEntry: count(s.name) })),
    inAppApps: appRows.filter((r) => r.app).sort((a, b) => b.sessions - a.sessions)
  };
}
