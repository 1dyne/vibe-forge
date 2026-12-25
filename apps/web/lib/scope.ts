import type { BuildPlan, LocalProject, SafetyItem } from "./project-types";

// 첫 대화 구간: 설계에 들어가기 전에 "이건 어떤 급의 물건인가"(급 안내), "무엇으로 이루어지는가"(기능 블록),
// "따라 해 보고 싶은 것"(참고 링크), "왜 최소 이만큼 드는가"(영수증)를 구조 데이터로 받는다.
// 이 파일은 계산과 검사만 한다. 도구는 lib/tools/scope-tools.ts, 화면은 app/scope-view.tsx.

// ── 급 안내 ─────────────────────────────────────────────────────────────
// 기준 두 가지: 움직이는가 × 두뇌가 어디 있는가. 로봇이 아닌 물건(센서 장치·조명·저울)도 같은 칸에 놓인다.
export const MOTION = {
  none: "안 움직여요",
  little: "조금 움직여요 (고개·문·바늘처럼 한 자리에서)",
  mobile: "돌아다니거나 물건을 다뤄요",
  learned: "배워서 움직여요 (학습한 동작)"
} as const;
export const BRAIN = {
  external: "두뇌가 바깥에 있어요 (PC·서버·클라우드)",
  onboard: "두뇌가 몸 안에 있어요 (보드·작은 컴퓨터)"
} as const;
export type Motion = keyof typeof MOTION;
export type Brain = keyof typeof BRAIN;
export const MOTION_ORDER: Motion[] = ["none", "little", "mobile", "learned"];

/** 칸마다 기본 이름(달그락이 더 알맞은 이름을 붙여도 된다). 예: 바깥 두뇌 + 안 움직임 = AI 기기 */
export const TIER_NAME: Record<Motion, Record<Brain, string>> = {
  none: { external: "AI 기기 (로봇 직전)", onboard: "혼자 도는 장치 (센서·조명·저울)" },
  little: { external: "데스크봇 (두뇌는 바깥)", onboard: "작게 움직이는 장치" },
  mobile: { external: "원격 두뇌 로봇 (바퀴·팔·드론)", onboard: "스스로 다니는 로봇 (바퀴·팔·드론)" },
  learned: { external: "학습 로봇 (학습은 바깥 컴퓨터)", onboard: "학습 로봇 (몸 안에서 판단)" }
};

/** 달그락이 실물로 만들어 확인한 것. 이 목록 밖은 "아직 달그락에서 실물로 확인되지 않은 영역"이다 */
export const VERIFIED_BUILDS: Array<{ id: string; name: string; motion: Motion; brain: Brain; note: string; match: RegExp }> = [];

/** 위험·법규가 걸리는 영역. 서버가 안전 검토의 필수 항목과 "공식 기준을 확인할 곳"을 붙인다(법규를 단정하지 않는다) */
export const RISK_DOMAINS = {
  drone: {
    label: "드론·날아다니는 것",
    safety: ["drone-props: 프로펠러가 도는 동안 손·얼굴이 닿지 않게 보호대를 달고, 첫 시험은 줄로 묶거나 바닥에서 한다", "drone-place: 날리는 곳이 비행이 허용된 곳인지 확인한다 (공항·도심·사람 위는 제한될 수 있어요)"],
    checkAt: ["국토교통부 드론 원스톱 민원서비스 (drone.onestop.go.kr)에서 기체 무게별 신고·비행 승인 기준", "한국교통안전공단 드론 조종 자격 안내"]
  },
  lithium: {
    label: "리튬 전지를 직접 다룸",
    safety: ["lipo-charge: 리튬 전지는 보호회로가 있는 것만 쓰고, 전용 충전기로 불에 타지 않는 곳에서 충전한다"],
    checkAt: ["쓰려는 전지·충전 모듈의 제조사 데이터시트(보호회로 유무, 충전 전류)", "택배로 전지를 보낼 때는 운송사의 리튬 전지 규정"]
  },
  mains: {
    label: "220V 콘센트 전기",
    safety: ["mains-isolate: 220V는 직접 배선하지 않고, 인증받은 어댑터·스마트 플러그·절연된 릴레이 모듈로 떨어뜨려 쓴다", "mains-expert: 220V 쪽 배선을 고쳐야 하면 전기 기술자에게 맡긴다"],
    checkAt: ["국가기술표준원·KC 전기용품 안전인증 대상 여부 (제품안전정보센터 safetykorea.kr)", "쓰려는 어댑터·릴레이 모듈의 인증 표시와 정격"]
  },
  radio: {
    label: "무선 송신 (판매·배포할 때)",
    safety: [],
    checkAt: ["국립전파연구원 적합성평가 (rra.go.kr): 인증받은 무선 모듈을 썼는지, 완제품 판매 시 추가 인증이 필요한지"]
  },
  heavy: {
    label: "무겁거나 힘센 기구 (팔·큰 모터)",
    safety: ["heavy-stop: 힘센 모터·팔에는 바로 끄는 비상 정지 스위치를 단다", "heavy-zone: 움직이는 범위 안에 사람이 들어가지 않게 처음엔 낮은 속도·힘으로 시험한다"],
    checkAt: ["쓰려는 모터·액추에이터의 정격 토크와 정지 방법 (데이터시트)"]
  },
  // 몸에 차는 것·건강과 관련된 쓰임(운동·재활 피드백 등). 막지 않는다. 의료기기인지는 달그락이 판단하지 않고 확인할 곳만 알린다
  wearable: {
    label: "몸에 붙이는 것·건강 관련",
    safety: [
      "wear-claim: 이 장치는 운동·자세를 참고로 보여 줄 뿐이에요. 진단하거나 치료하지 않아요. 아프거나 이상하면 쓰기를 멈추고 의료진에게 물어요",
      "wear-skin: 피부에 닿는 재료가 가렵거나 붉어지지 않는지 짧게 차 보고, 땀이 안으로 스며들지 않게 해요",
      "wear-strap: 밴드는 손가락 하나가 들어갈 만큼만 조여요. 저리거나 자국이 깊게 남으면 바로 풀어요",
      "wear-battery: 전지는 몸에 바로 닿지 않게 감싸요. 뜨겁거나 부풀면 바로 벗고, 몸에 찬 채로 충전하거나 자지 않아요"
    ],
    checkAt: ["식품의약품안전처(mfds.go.kr)의 '의료기기 해당 여부' 확인 안내: 만들려는 물건과 쓰임(설명 문구 포함)이 의료기기에 해당하는지", "피부에 닿는 재료(TPU·실리콘·접착제·원단)의 제조사 안전 자료"]
  },
  recording: {
    label: "카메라·마이크로 사람을 찍거나 녹음함",
    safety: [
      "rec-consent: 다른 사람이 찍히거나 녹음될 수 있으면 먼저 알리고 동의를 받아요. 몰래 찍히는 구조로 만들지 않아요",
      "rec-light: 찍거나 녹음하는 동안 켜지는 표시등을 달아 누구나 알 수 있게 해요",
      "rec-store: 영상·소리가 어디에 저장되고 어디로 보내지는지 정하고, 필요 없는 것은 지워요"
    ],
    checkAt: ["개인정보보호위원회(pipc.go.kr)의 영상·개인정보 안내: 다른 사람이 찍힌 영상을 모으거나 올릴 때 지킬 것", "영상을 올릴 서비스의 촬영·초상 관련 이용 규칙"]
  },
  accounts: {
    label: "내 계정으로 로그인한 AI·프로그램이 도는 기기",
    safety: [
      "acct-loss: 이 기기를 잃어버리면 안에 로그인된 계정(AI 서비스·코드 저장소·서버)도 함께 넘어가요. 잃어버렸을 때 바로 끊을 곳을 미리 적어 둬요",
      "acct-scope: 기기에는 꼭 필요한 권한만 가진 열쇠(토큰)를 따로 만들어 넣어요. 주 계정 비밀번호는 넣지 않아요",
      "acct-lock: 저장 공간을 잠그고(암호화), 원격 접속은 비밀번호 대신 열쇠 파일과 사설망으로만 열어요",
      "acct-agent: AI 에이전트가 사람 확인 없이 지우기·결제·배포를 하지 못하게 허용 범위를 정해요"
    ],
    checkAt: ["쓰려는 AI 서비스·코드 저장소의 공식 문서: 토큰 권한 범위와 기기별 로그아웃(세션 끊기) 방법", "쓰려는 원격 접속 도구의 공식 보안 안내"]
  }
} as const;
export type RiskDomain = keyof typeof RISK_DOMAINS;

export type ProjectScope = {
  motion: Motion;
  brain: Brain;
  /** 사람에게 보이는 급 이름 (예: "AI 기기", "데스크봇"). 비우면 TIER_NAME */
  label: string;
  /** 왜 이 급인지 쉬운 말로 */
  why: string;
  examples: string[];
  estimate: { minKRW: number | null; maxKRW: number | null; weeks: string; difficulty: 1 | 2 | 3 | 4 | 5; basis: "assumed" | "reference" };
  risks: string[];
  domains: RiskDomain[];
  /** 한 칸 더 가면: 무엇이 되고 무엇이 더 필요한지 */
  nextTier: { label: string; needs: string[]; addedKRW: number | null } | null;
  /** 서버가 정한다: 달그락이 실물로 확인한 영역인지 */
  territory: { verified: boolean; buildId: string | null; note: string };
  /** 서버가 붙인다: 위험·법규 영역마다 공식 기준을 확인할 곳 */
  checkAt: Array<{ domain: RiskDomain; label: string; where: string[] }>;
  blocks: FunctionBlock[];
  /** 아이디어 분석: 영역별 비율·항목·불꽃 난이도와 대장 총평. 문이 생기기 전 프로젝트에는 없다. analysis.ts */
  analysis?: import("./analysis").IdeaAnalysis;
  updatedAt: string;
};

// ── 기능 블록 ───────────────────────────────────────────────────────────
export const BLOCK_KEYS = {
  see: "보기", hear: "듣기", speak: "말하기", show: "보여 주기", move: "움직이기",
  brain: "생각하기 (두뇌)", connect: "연결", power: "전원", body: "몸", sense: "느끼기 (센서)"
} as const;
export type BlockKey = keyof typeof BLOCK_KEYS;
export type BlockOption = { name: string; costKRW: number | null; difficulty: 1 | 2 | 3 | 4 | 5; good: string; tradeoff: string; /** 사용자가 이미 가진 부품을 쓰는 선택 */ usesOwned?: boolean };
export type FunctionBlock = {
  key: BlockKey;
  /** 이 물건에서 이 블록이 하는 일 */
  need: string;
  options: BlockOption[];
  /** 달그락의 권고 (options의 번호) */
  recommended: number;
  /** 재고를 생각하지 않았을 때 이 일에 가장 맞는 선택 (options의 번호). 가진 부품을 권고할 때는 꼭 적는다. 권고와 다르면 화면이 둘을 나란히 보여 준다 */
  bestFit?: number;
  why: string;
  /** 사람이 고른 것 (화면에서). 없으면 아직 안 고름 → 권고대로 간다고 가정 */
  chosen?: number | null;
  chosenAt?: string;
};

/** 선택지 이름이나 이유에 "가진 부품"이라는 뜻의 말이 있는지 */
const OWNED_WORDS = /(?<![을를]\s?)(가진|가지고\s*(계신|있는)|갖고\s*(계신|있는))|보유\s*(중|한|하신)|집에\s*있|재고가\s*있/;
/** 권고가 재고 때문에 최선과 달라졌는가. 달라졌으면 최선의 선택지를 준다 */
export const betterIfBuying = (block: FunctionBlock): BlockOption | null => block.bestFit != null && block.bestFit !== block.recommended ? block.options[block.bestFit] ?? null : null;
export const chosenOption = (block: FunctionBlock) => block.options[block.chosen ?? block.recommended] ?? block.options[0];

/** 다음 칸의 이름 */
export function nextTierName(motion: Motion, brain: Brain): string | null {
  const i = MOTION_ORDER.indexOf(motion);
  return i < MOTION_ORDER.length - 1 ? TIER_NAME[MOTION_ORDER[i + 1]][brain] : null;
}


/** 달그락이 실물로 확인한 영역인지는 서버가 정한다. 모델이 '확인됨'이라 우겨도 목록에 없으면 확인되지 않은 영역이다 */
export function territoryOf(project: Pick<LocalProject, "idea" | "name">, motion: Motion, brain: Brain, claimed: string | null | undefined): ProjectScope["territory"] {
  const hit = VERIFIED_BUILDS.find((b) => b.id === claimed && b.motion === motion && b.brain === brain && b.match.test(`${project.name} ${project.idea}`));
  return hit
    ? { verified: true, buildId: hit.id, note: `달그락이 실물로 확인한 영역이에요: ${hit.name}. ${hit.note}` }
    : { verified: false, buildId: null, note: "아직 달그락에서 실물로 확인되지 않은 영역이에요. 방향과 비용은 제시하지만, 만들면서 바뀔 수 있어요." };
}

/** 몸에 차는 기기를 다루는 화면마다 보이는 한 줄. 법률 검토 대상이다(docs/법률-검토가-필요한-문구.md) */
export const WEARABLE_NOTICE = "몸에 차는 기기는 의료 기기가 아니에요. 움직임이나 자세를 참고로 보여 줄 뿐이고, 진단하거나 치료하는 데 쓰지 않아요. 아프거나 이상하면 쓰기를 멈추고 의료진에게 물어보세요.";
/** 이 프로젝트가 몸에 차는 기기인지: 안전 영역에 wearable이 있거나, 하우징이 피부에 닿는다고 적혀 있다 */
export const isWearable = (project: { scope?: { domains?: string[] } | null; housing?: { environment?: { skinContact?: boolean } } | null }): boolean => Boolean(project.scope?.domains?.includes("wearable") || project.housing?.environment?.skinContact);

export function checkAtFor(domains: RiskDomain[]): ProjectScope["checkAt"] {
  return [...new Set(domains)].map((domain) => ({ domain, label: RISK_DOMAINS[domain].label, where: [...RISK_DOMAINS[domain].checkAt] }));
}

/** 급 안내의 위험 영역에서 오는 안전 검토 필수 항목 (lib/safety.ts가 부른다) */
export function scopeSafety(project: LocalProject, domains: RiskDomain[] = project.scope?.domains ?? []): SafetyItem[] {
  const items: SafetyItem[] = [];
  for (const domain of domains) {
    for (const line of RISK_DOMAINS[domain]?.safety ?? []) {
      const [id, text] = line.split(": ");
      items.push({ id, topic: RISK_DOMAINS[domain].label, text, status: "unknown", required: true });
    }
  }
  return items;
}

/** 급 안내를 저장하기 전 검사. 거절할 것(errors)과 알릴 것(notes)을 나눈다 */
export function checkScope(scope: Omit<ProjectScope, "territory" | "checkAt" | "updatedAt">): { errors: string[]; notes: string[] } {
  const errors: string[] = [];
  const notes: string[] = [];
  const { minKRW, maxKRW } = scope.estimate;
  if (minKRW != null && maxKRW != null && minKRW > maxKRW) errors.push(`estimate의 minKRW(${minKRW.toLocaleString("ko-KR")}원)가 maxKRW(${maxKRW.toLocaleString("ko-KR")}원)보다 커요.`);
  const seen = new Set<string>();
  for (const block of scope.blocks) {
    if (seen.has(block.key)) errors.push(`기능 블록 '${BLOCK_KEYS[block.key]}'이 두 번 있어요. 한 블록에 선택지를 모아 주세요.`);
    seen.add(block.key);
    if (block.recommended < 0 || block.recommended >= block.options.length) errors.push(`'${BLOCK_KEYS[block.key]}'의 recommended(${block.recommended})가 선택지 번호(0~${block.options.length - 1}) 밖이에요.`);
    // 재고 때문에 권고가 기울지 않게: 가진 부품을 권고하면 "재고가 없다면 무엇을 권할지"를 함께 적게 한다
    const rec = block.options[block.recommended];
    if (block.bestFit != null && (block.bestFit < 0 || block.bestFit >= block.options.length)) errors.push(`'${BLOCK_KEYS[block.key]}'의 bestFit(${block.bestFit})이 선택지 번호(0~${block.options.length - 1}) 밖이에요.`);
    else if (rec && !rec.usesOwned && OWNED_WORDS.test(`${rec.name} ${block.why}`)) errors.push(`'${BLOCK_KEYS[block.key]}'의 권고 '${rec.name}'는 가진 부품을 쓰는 선택으로 읽혀요. 그 선택지에 usesOwned: true를 적고, 재고가 없다고 치면 무엇을 권할지 bestFit에 options 번호로 적어 주세요(그래도 같은 선택이면 같은 번호). 가진 부품이 아니면 이름과 이유에서 '가진'이라는 말을 빼 주세요.`);
    else if (rec?.usesOwned && block.bestFit == null) errors.push(`'${BLOCK_KEYS[block.key]}'에서 가진 부품을 쓰는 '${rec.name}'를 권고했어요. 재고가 없다고 치면 이 일에 무엇이 가장 맞는지 bestFit에 options 번호로 적어 주세요(그래도 같은 선택이면 ${block.recommended}). 더 맞는 부품이 선택지에 없으면 선택지로 더한 뒤 그 번호를 적어요.`);
  }
  if (!scope.blocks.some((b) => b.key === "brain")) notes.push("'생각하기(두뇌)' 블록이 없어요. 두뇌가 어디 있는지(바깥/몸 안)가 급을 가르니 넣어 주세요.");
  if (!scope.blocks.some((b) => b.key === "power")) notes.push("'전원' 블록이 없어요. USB·전지·어댑터 중 무엇인지 넣어 주세요.");
  if (scope.motion !== "none" && !scope.blocks.some((b) => b.key === "move")) notes.push(`움직이는 급(${MOTION[scope.motion]})인데 '움직이기' 블록이 없어요.`);
  if (scope.motion === "none" && scope.blocks.some((b) => b.key === "move")) notes.push("'안 움직임' 급인데 '움직이기' 블록이 있어요. 급을 'little' 이상으로 고치거나 블록을 빼 주세요.");
  if ((scope.motion === "mobile" || scope.motion === "learned") && !scope.domains.includes("heavy") && !scope.domains.includes("drone")) notes.push("돌아다니거나 물건을 다루는 급이에요. 힘센 기구(heavy)나 드론(drone) 위험 영역에 해당하는지 확인해 주세요.");
  const text = `${scope.why} ${scope.risks.join(" ")} ${scope.blocks.map((b) => `${b.need} ${b.options.map((o) => o.name).join(" ")}`).join(" ")}`;
  const hint: Array<[RiskDomain, RegExp]> = [["drone", /드론|프로펠러|비행|쿼드콥터|drone/i], ["lithium", /리튬|lipo|li-po|18650|리포/i], ["mains", /220 ?v|콘센트|교류|ac ?전원|mains/i],
    ["wearable", /몸에 (차|붙|감|거)|착용|웨어러블|재활|피부에 닿|wearable/i], ["recording", /카메라|마이크|촬영|녹음|녹화|camera|webcam|웹캠/i], ["accounts", /에이전트 ?cli|코딩 에이전트|로그인된|계정으로|토큰|ssh/i]];
  for (const [domain, re] of hint) if (re.test(text) && !scope.domains.includes(domain)) notes.push(`'${RISK_DOMAINS[domain].label}'에 해당해 보이는데 domains에 '${domain}'이 없어요. 넣으면 안전 검토 항목과 확인할 곳이 붙어요.`);
  if (scope.nextTier === null && scope.motion !== "learned") notes.push("nextTier(한 칸 더 가면 필요한 것)가 비어 있어요. 사용자가 다음 단계를 가늠할 수 있게 넣어 주세요.");
  return { errors, notes };
}

// ── 참고 링크 ───────────────────────────────────────────────────────────
// 서버는 링크를 열지 않는다(비용·보안). 읽는 것은 AI 쪽이고, 서버는 읽어 온 내용을 받아 기록하고 검사한다.
/** 참고 링크의 사진 한 장: 원문에 있는 사진의 주소. 달그락 서버는 내려받지 않고, 사람의 화면이 그 주소에서 바로 불러온다 */
export type ReferenceImage = { url: string; caption?: string };
export const MAX_REFERENCE_IMAGES = 4;
/** 화면에 띄울 수 있는 사진 주소인가: https이고, 주소에 계정 정보가 없어야 한다 */
export function okImageUrl(url: string): boolean {
  try { const u = new URL(url); return u.protocol === "https:" && !u.username && !u.password && u.hostname.includes("."); } catch { return false; }
}
export type ProjectReference = {
  id: string;
  /** 원문에서 가져온 사진(실물·화면). 사람이 글을 읽지 않고 생김새를 바로 볼 수 있게 */
  images?: ReferenceImage[];
  url: string;
  title: string;
  kind: "repo" | "tutorial" | "video" | "project" | "datasheet" | "other";
  /** 사람이 정한다: 그대로 따라 할지, 바꿔서 할지. 아직 안 정했으면 undecided */
  mode: "as_is" | "modify" | "undecided";
  /** 바꿀 부분 (mode=modify일 때) */
  changes: string;
  /** 출처 표시와 공유에 필요한 것. 모르면 null (지어내지 않는다) */
  license: string | null;
  author: string | null;
  /** AI가 읽어 온 내용. 읽지 못했으면 비어 있다 */
  parts: string[];
  connections: string[];
  summary: string;
  /** 누가 어떻게 넣었나: 사람이 화면에서 / AI가 읽고 / 온보딩 추천에서 */
  addedBy: "person" | "ai" | "onboarding";
  readStatus: "read" | "pasted" | "not_read";
  addedAt: string;
  updatedAt: string;
};

const OPEN = /^(mit|apache|bsd|isc|mpl|cc[- ]?by|cc0|unlicense|public domain|gpl|lgpl|agpl|cern|ohl|tapr)/i;
const NC = /nc|non-?commercial|비영리/i;

/** 참고 링크의 검사: 출처·라이선스·읽었는지 */
export function referenceFindings(ref: ProjectReference): string[] {
  const out: string[] = [];
  if (!/^https:\/\//i.test(ref.url)) out.push("https 주소가 아니에요. 원문 주소를 다시 확인해 주세요.");
  if (ref.license == null || !ref.license.trim() || /unknown|모름|없음|none/i.test(ref.license)) out.push("라이선스를 아직 몰라요. 그대로 따라 만드는 것은 괜찮아도, 나중에 마을에 올리거나 팔 때는 원작자의 허락이 필요할 수 있어요.");
  else if (NC.test(ref.license)) out.push(`라이선스(${ref.license})가 비영리 조건이에요. 판매용으로는 쓸 수 없어요.`);
  else if (/gpl/i.test(ref.license) && !/lgpl/i.test(ref.license)) out.push(`라이선스(${ref.license})는 고쳐서 공유할 때 같은 라이선스로 소스를 공개해야 해요.`);
  else if (!OPEN.test(ref.license)) out.push(`라이선스(${ref.license})를 달그락이 아는 공개 라이선스와 맞춰 보지 못했어요. 원문에서 조건을 확인해 주세요.`);
  if (!ref.author) out.push("원작자를 아직 몰라요. 공유할 때 출처 표시에 필요해요.");
  if (ref.readStatus === "not_read") out.push("아직 아무도 내용을 읽지 않았어요. 부품·연결은 AI가 읽거나 사람이 붙여 넣은 뒤에 설계에 반영해요.");
  if (ref.mode === "modify" && !ref.changes.trim()) out.push("바꿔서 하기로 했는데 무엇을 바꿀지가 비어 있어요.");
  return out;
}

export function normalizeUrl(url: string): string {
  try { const u = new URL(url.trim()); u.hash = ""; return u.toString().replace(/\/$/, ""); } catch { return url.trim(); }
}

// ── 최소 비용 영수증 ────────────────────────────────────────────────────
export const RECEIPT_KINDS = { part: "부품", setup: "처음 한 번 드는 도구", tool: "도구", compute: "계산 자원 (그래픽카드·클라우드)", service: "대행 (출력·기판·가공)", shipping: "배송", software: "소프트웨어·구독", other: "기타" } as const;
export type ReceiptLine = {
  item: string;
  kind: keyof typeof RECEIPT_KINDS;
  amountKRW: number | null;
  /** 이 줄이 왜 있어야 하는지 (뺄 수 없는 이유) */
  why: string;
  /** 꼭 있어야 하는 줄인가. false면 swap에 무엇으로 바꾸면 얼마가 줄고 무엇을 잃는지 */
  required: boolean;
  swap?: { to: string; saveKRW: number; lose: string } | null;
  /** 서버가 단다: 이미 가진 부품이면 card(부품 카드로 확실)·name(이름만 겹쳐 확인 필요). 살 것 합계에서 빠진다 */
  owned?: "card" | "name";
};
export type PriceBand = "lowest" | "mid" | "high";
export const PRICE_BAND = { lowest: "가장 싼 쪽", mid: "중간", high: "넉넉한 쪽" } as const;

/** 영수증 합계 */
/** 영수증 합계. 이미 가진 줄(owned)은 살 것에서 빼고 ownedKRW로 따로 센다 */
export function receiptTotals(receipt: ReceiptLine[]) {
  const priced = receipt.filter((l) => l.amountKRW != null);
  const buy = priced.filter((l) => !l.owned);
  return {
    totalKRW: buy.reduce((s, l) => s + (l.amountKRW ?? 0), 0),
    requiredKRW: buy.filter((l) => l.required).reduce((s, l) => s + (l.amountKRW ?? 0), 0),
    ownedKRW: priced.filter((l) => l.owned).reduce((s, l) => s + (l.amountKRW ?? 0), 0),
    unpriced: receipt.length - priced.length,
    possibleSaveKRW: receipt.filter((l) => !l.required && l.swap && !l.owned).reduce((s, l) => s + (l.swap?.saveKRW ?? 0), 0)
  };
}

const SAYS_OVER = /예산\s*(을|를)?\s*(초과|넘|넘어|넘습|넘는)|over budget|초과/i;
const SAYS_WITHIN = /예산\s*(안|이내|내에|으로 충분)|within budget/i;

/**
 * 넣은 값끼리의 대조만 한다(근거 없는 가격 판정은 하지 않는다).
 * - 영수증 합계와 설계도의 부품·세팅 합계가 크게 다른지
 * - 예산 안인데 "초과"라고 적었는지, 넘는데 "예산 안"이라고 적었는지
 * - 예산이 넘는데 영수증이 없는지
 * - 예산이 넉넉한데 가장 싼 등급만 골랐는지
 * - 뺄 수 있는 줄에 바꿀 것이 적혀 있는지, 바꿔서 주는 금액이 그 줄보다 큰지
 */
export function checkReceipt(plan: Pick<BuildPlan, "modules" | "setupItems"> & { cost: Pick<BuildPlan["cost"], "totalKRW" | "budgetKRW" | "verdict" | "options"> & { receipt?: ReceiptLine[]; priceBand?: PriceBand; toBuyKRW?: number } }, budgetOff = false): string[] {
  const out: string[] = [];
  const { receipt, priceBand, budgetKRW, verdict, options } = plan.cost;
  // 예산과 견주는 것은 살 것(가진 부품을 뺀 것)이다
  const totalKRW = plan.cost.toBuyKRW ?? plan.cost.totalKRW;
  const words = [...options, ...(receipt ?? []).map((l) => l.why)].join(" ");
  if (verdict === "within" && SAYS_OVER.test(options.join(" "))) out.push(`합계 ${totalKRW.toLocaleString("ko-KR")}원은 예산 ${budgetKRW!.toLocaleString("ko-KR")}원 안인데, 제안 문장에 '초과'라고 적혀 있어요. 문장을 고쳐 주세요.`);
  if (verdict === "over" && SAYS_WITHIN.test(options.join(" ")) && !SAYS_OVER.test(options.join(" "))) out.push(`합계 ${totalKRW.toLocaleString("ko-KR")}원이 예산 ${budgetKRW!.toLocaleString("ko-KR")}원을 넘는데, 제안 문장에 '예산 안'이라고 적혀 있어요.`);
  if ((verdict === "over" || verdict === "tight") && !receipt?.length) out.push("예산을 넘거나 빠듯해요. 왜 최소 이만큼 드는지 cost.receipt(항목 · 금액 · 뺄 수 없는 이유 또는 바꿀 것)를 넣어 주세요.");
  if (receipt?.length) {
    const t = receiptTotals(receipt);
    const planned = totalKRW;
    if (planned > 0 && t.totalKRW > 0) {
      const diff = Math.abs(t.totalKRW - planned) / planned;
      const extra = receipt.filter((l) => ["compute", "service", "shipping", "software", "tool", "other"].includes(l.kind)).reduce((s, l) => s + (l.amountKRW ?? 0), 0);
      // 영수증에는 설계도에 없는 줄(계산 자원·대행·배송)이 더 있을 수 있다. 그 몫을 빼고 견준다
      const comparable = Math.abs(t.totalKRW - extra - planned) / planned;
      if (diff > 0.1 && comparable > 0.1) out.push(`영수증 합계 ${t.totalKRW.toLocaleString("ko-KR")}원과 설계도 합계 ${planned.toLocaleString("ko-KR")}원이 ${Math.round(diff * 100)}% 달라요. 같은 부품을 같은 값으로 적었는지 맞춰 주세요.`);
    }
    for (const line of receipt) {
      if (!line.required && !line.swap) out.push(`'${line.item}'은 꼭 필요하지 않다고 했는데, 무엇으로 바꾸면 얼마가 줄고 무엇을 잃는지(swap)가 없어요.`);
      if (line.swap && line.amountKRW != null && line.swap.saveKRW > line.amountKRW) out.push(`'${line.item}'을 바꿔 아끼는 금액(${line.swap.saveKRW.toLocaleString("ko-KR")}원)이 그 줄의 금액(${line.amountKRW.toLocaleString("ko-KR")}원)보다 커요.`);
    }
  }
  if (!budgetOff && budgetKRW != null && budgetKRW > 0) {
    const grades = plan.modules.map((m) => (m as { grade?: PriceBand }).grade).filter(Boolean);
    const allLowest = priceBand === "lowest" || (grades.length > 0 && grades.every((g) => g === "lowest"));
    if (allLowest && totalKRW > 0 && budgetKRW >= totalKRW * 3) out.push(`예산 ${budgetKRW.toLocaleString("ko-KR")}원이 합계의 ${Math.floor(budgetKRW / totalKRW)}배인데 가장 싼 등급만 골랐어요. 사용자가 넣은 예산에 맞는 등급(내구·정확도·지원이 나은 부품)도 함께 보여 주세요.`);
    if (priceBand === "high" && verdict === "over") out.push("예산을 넘는데 넉넉한 등급(high)을 골랐어요. 중간 등급으로 바꾸면 얼마가 되는지도 보여 주세요.");
  }
  if (budgetOff && /예산/.test(words) && SAYS_OVER.test(words)) out.push("이 프로젝트는 예산을 정하지 않기로 했는데 '예산 초과'라고 적혀 있어요. 예상 비용만 알려 주세요.");
  return out;
}

/** 참고 링크 고르기 카드가 대화의 어느 말 뒤에 놓이는가: 아직 안 정한 참고 링크 가운데 가장 먼저 넣은 것 뒤에 나온 대장의 첫 답.
 *  대화가 이어져도 카드는 그 자리에 남는다(맨 아래로 계속 따라오지 않는다). 그런 답이 아직 없으면 null이고, 그때만 대화 맨 아래에 둔다. */
export function referenceAnchor(messages: { id: string; role: string; channel?: string | null; auto?: boolean; by?: string; shared?: boolean; createdAt: string }[], references: ProjectReference[]): string | null {
  const open = references.filter((r) => r.mode === "undecided");
  if (!open.length) return null;
  const first = open.map((r) => r.addedAt).sort()[0];
  return messages.find((m) => m.role === "assistant" && !m.auto && m.by !== "jo" && !m.shared && ["main", "chief"].includes(m.channel ?? "main") && m.createdAt >= first)?.id ?? null;
}
