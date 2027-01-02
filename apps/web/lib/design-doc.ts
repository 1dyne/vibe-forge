import { pathLabel } from "./housing-words";
import { plannedPrintHours, waitNotPrint } from "./print-time";
import { fixTyposDeep } from "./typos";
import { analysisCard, analysisCarriers, type AnalysisCard } from "./analysis-card";
import { gateState } from "./analysis";
import { boardOf, viewBoard } from "./board";
import type { ChatMessage, LocalProject } from "./project-types";
import { BLOCK_KEYS, chosenOption } from "./scope";
import { workflowFor } from "./workflow";
import { costLabel, costNote, costSplit, handsOnLabel, powerLabel, projectNumbers, stepsLabel, weeksLabel, type ProjectNumbers } from "./project-numbers";
import { pendingProposals } from "./revision";
import { isJoRecord, recordTitle } from "./jo";

// 설계 정리: 대화 옆에 놓이는 살아 있는 문서 한 장. 저장된 프로젝트 데이터로만 만든다(모델이 쓴 글을 읽지 않는다).
// - designDoc: 문서의 구역들. 데이터가 있는 구역만 나온다. 값이 없으면 "아직 몰라요"로 적고, 통과한 것처럼 보이지 않게 한다.
// - sectionPrints / changedSections: 구역마다의 지문을 도구 호출 앞뒤로 견줘 "이번에 바뀐 구역"을 찾는다.
// - noteDocChanges / takeDocChanges: 바뀐 구역을 대장의 말(ChatMessage.changes)에 붙인다. 도구 층(mcp-tools.ts의 callTool)이 부르므로
//   커넥터·연결 앱·웹 안의 AI 세 경로가 똑같이 된다. 말이 아직 없으면 프로젝트에 잠깐 두었다가(docPending) 다음 말에 붙인다.
// - 간단히 보기가 기본이다: 구역마다 한 줄 요약(brief)과 꼭 볼 값만 보이고, 긴 설명·항목·출처·확인하지 못한 것(unknowns)은
//   '자세히 보기'를 켜야 나온다(DocFact.detail, DocSection.lines·unknowns). 문서 맨 위에는 docAttention이 고른 것만 둔다:
//   사람이 꼭 검토할 것(고칠 것·승인을 기다리는 수정안)과 사람이 답해 줘야 하는 것(설계 받기·내 차례 카드·할 일).
// 화면은 app/design-doc-view.tsx. 여기는 계산만 한다(브라우저와 테스트가 같이 읽는다).

export const DOC_ITEM_ID = "document:design";

export type SectionKey = "what" | "analysis" | "blocks" | "research" | "form" | "parts" | "circuit" | "plan" | "next" | "log";
export const SECTION_ORDER: SectionKey[] = ["what", "analysis", "blocks", "research", "form", "parts", "circuit", "plan", "next", "log"];
/** 대화의 칩과 문서 머리에 쓰는 짧은 이름 */
export const SECTION_LABEL: Record<SectionKey, string> = { what: "개요", analysis: "분석", blocks: "기능", research: "조사", form: "형태", parts: "부품", circuit: "회로", plan: "순서", next: "다음 할 일", log: "기록" };
const SECTION_TITLE: Record<SectionKey, string> = { what: "무엇을 만드나요", analysis: "아이디어 분석", blocks: "기능과 고른 기술", research: "조사와 참고 링크", form: "형태와 하우징", parts: "부품과 비용", circuit: "회로", plan: "만드는 순서", next: "다음에 할 일", log: "조가 받아 적은 것" };

export type DocFact = { label: string; value: string; /** warn: 고칠 것이 있다 / unknown: 아직 모르거나 확인하지 못했다 */ flag?: "warn" | "unknown"; /** 자세히 보기에서만 보이는 값(긴 글) */ detail?: boolean };
export type DocLine = { title: string; meta?: string; text?: string; url?: string; urlLabel?: string };
export type DocChange = { section: string; label: string };
export type DocSection = {
  key: SectionKey;
  label: string;
  title: string;
  lead?: string;
  /** 간단히 보기의 한 줄 요약. 없으면 lead를 쓴다 */
  brief?: string;
  facts: DocFact[];
  lines: DocLine[];
  notes: string[];
  /** 확인하지 못한 것. 간단히 보기에서는 개수만, 자세히 보기에서 접힌 목록으로 보인다 */
  unknowns: string[];
  /** 분석 구역만: 비율 그래프와 불꽃 */
  graph?: AnalysisCard;
  /** 자세한 화면으로 가는 길. target은 작업대 항목의 id나 kind */
  links: Array<{ target: string; label: string }>;
  /** 바뀜을 따라가는 구역인가('다음에 할 일'은 늘 바뀌므로 따라가지 않는다) */
  tracked: boolean;
};

const won = (value: number | null | undefined) => value == null ? "아직 몰라요" : `${value.toLocaleString("ko-KR")}원`;
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
const PURPOSE = { personal: "내가 쓰려고", gift: "선물하려고", sell: "팔려고", lecture: "수업·강연용" } as const;
const BODY_FEEL = { rigid: "딱딱함", soft: "말랑함", fabric: "천·밴드", ready_made: "기성품에 넣기", undecided: "아직 모름" } as const;
const VERDICT = { within: "예산 안", tight: "예산 빠듯함", over: "예산보다 많아요", unknown: "예산 미정" } as const;
const POWER_KIND: Record<string, string> = { usb: "USB 전원", battery: "전지", adapter: "어댑터" };
const FEASIBILITY = { likely: "맞출 수 있어요", stretch: "빠듯해요", unlikely: "어려워요", unknown: "아직 몰라요" } as const;
const CONFIDENCE = { high: "믿을 만함", medium: "보통", low: "약함" } as const;
export const DOC_HEALTH_NOTE = "건강과 닿는 내용이에요. 의료 조언이 아니고, 임상 전문가가 확인해야 해요.";
const MAX_FINDINGS = 4;
const MAX_LOG = 12;

/** 설계 정리를 보여 줄 만큼 저장된 설계가 있는가 */
export function hasDesignData(p: LocalProject | null | undefined): boolean {
  return !!p && !!(p.scope || p.buildPlan || p.productForm || p.build || p.housing || p.housingChoice || p.assembly || p.power || p.researchBriefs?.length);
}

function section(key: SectionKey, rest: Partial<Omit<DocSection, "key" | "label" | "title">>): DocSection {
  return { key, label: SECTION_LABEL[key], title: SECTION_TITLE[key], facts: [], lines: [], notes: [], unknowns: [], links: [], tracked: key !== "next" && key !== "log", ...rest };
}

/** 문서의 구역들. 데이터가 있는 구역만, 정해진 순서로 */
export function designDoc(project: LocalProject | null | undefined): DocSection[] { return fixTyposDeep(designDocRaw(project)); }
function designDocRaw(project: LocalProject | null | undefined): DocSection[] {
  if (!project || !hasDesignData(project)) return [];
  const p = project;
  const workflow = workflowFor(p);
  const profile = workflow.profile;
  const out: DocSection[] = [];

  const analysis = p.scope?.analysis;
  const briefs = p.researchBriefs ?? [];
  const plan = p.buildPlan;
  // 값·단계 수·시간은 한 곳에서(lib/project-numbers.ts). 예전 기록이라 읽지 못하면 그 줄만 비운다
  let numbers: ProjectNumbers = { cost: null, steps: null, handsOnMin: null, weeks: null };
  try { numbers = projectNumbers(p); } catch { /* 숫자 없이 간다 */ }
  // 무엇을, 누구를 위해
  try {
    {
      const facts: DocFact[] = [];
      if (p.scope?.label) facts.push({ label: "어떤 물건", value: p.scope.label });
      if (profile.coreBehavior?.trim()) facts.push({ label: "꼭 해내야 하는 것", value: profile.coreBehavior.trim(), detail: true });
      const purpose = profile.purpose && profile.purpose !== "unanswered" ? PURPOSE[profile.purpose] : null;
      if (purpose) facts.push({ label: "누구를 위해", value: purpose });
      if (profile.budgetKRW != null) facts.push({ label: "예산", value: won(profile.budgetKRW) });
      // 값과 기간은 한 곳에서 읽는다(lib/project-numbers.ts). 설계가 나온 뒤에는 아이디어 때의 어림 범위를 보이지 않는다: 같은 문서에 다른 숫자가 둘 있으면 안 된다
      if (costLabel(numbers)) facts.push({ label: "살 것", value: `${costLabel(numbers)}${costNote(numbers) ? ` (${costNote(numbers)})` : ""}` });
      else if (p.scope && (p.scope.estimate.minKRW != null || p.scope.estimate.maxKRW != null)) facts.push({ label: "대략의 비용", value: `${won(p.scope.estimate.minKRW)} ~ ${won(p.scope.estimate.maxKRW)}${p.scope.estimate.basis === "assumed" ? " (어림)" : ""}` });
      if (weeksLabel(numbers)) facts.push({ label: "전체 기간", value: `${weeksLabel(numbers)} (배송·기다림 포함)` });
      else if (p.scope?.estimate.weeks) facts.push({ label: "기간", value: `${p.scope.estimate.weeks} (어림)` });
      if (handsOnLabel(numbers)) facts.push({ label: "조립", value: handsOnLabel(numbers)! });
      const lead = (p.oneLiner || p.idea || "").trim();
      if (lead || facts.length) out.push(section("what", { lead: lead || undefined, facts, lines: p.scope?.why ? [{ title: "왜 이런 물건인가요", text: p.scope.why }] : [] }));
    }
  } catch { /* 예전 기록이라 모양이 달라 읽지 못한 구역은 건너뛴다(문서 전체를 깨뜨리지 않는다) */ }

  // 아이디어 분석
  try {
    if (analysis?.areas?.length) {
      out.push(section("analysis", {
        lead: analysis.chief.comment,
        brief: (() => { const top = [...analysis.areas].sort((a, b) => b.percent - a.percent)[0]; const card = analysisCard(analysis); const name = card.areas.find((a) => a.percent === top?.percent); return `전체 난이도 5 중 ${analysis.chief.flames}${name ? ` · 가장 큰 덩어리는 ${name.label} ${name.percent}%` : ""}`; })(),
        graph: analysisCard(analysis),
        lines: analysis.chief.easierIf.map((x) => ({ title: x })),
        links: [{ target: "document:scope", label: "항목 전체 보기" }]
      }));
    }
  } catch { /* 예전 기록이라 모양이 달라 읽지 못한 구역은 건너뛴다(문서 전체를 깨뜨리지 않는다) */ }

  // 기능 블록과 고른 기술
  try {
    if (p.scope?.blocks?.length) {
      const picked = p.scope.blocks.filter((b) => b.chosen != null).length;
      out.push(section("blocks", {
        brief: `기능 ${p.scope.blocks.length}개 · ${picked ? `직접 고른 것 ${picked}개, 나머지는 권고대로` : "모두 달그락의 권고대로"}`,
        lines: p.scope.blocks.map((b) => {
          const option = chosenOption(b);
          const power = b.key === "power" ? powerLabel(p) : null;
          if (power && option) return { title: BLOCK_KEYS[b.key], text: b.need, meta: `${power} · 설계에서 정한 것` };
          return { title: BLOCK_KEYS[b.key], text: b.need, meta: option ? `${option.name} · ${b.chosen == null ? "권고대로" : "직접 고름"}${option.costKRW != null ? ` · ${won(option.costKRW)}` : ""}` : "아직 안 정했어요" };
        }),
        links: [{ target: "document:scope", label: "기술 고르기" }]
      }));
    }
  } catch { /* 예전 기록이라 모양이 달라 읽지 못한 구역은 건너뛴다(문서 전체를 깨뜨리지 않는다) */ }

  // 사전 조사 (출처)
  try {
    const refs = p.references ?? [];
    if (briefs.length || refs.length) {
      const lines: DocLine[] = [];
      const notes: string[] = [];
      const unknowns: string[] = [];
      let found = 0;
      for (const brief of [...briefs].reverse()) {
        found += brief.findings.length;
        lines.push({ title: brief.question, meta: brief.findings.length ? `확인한 것 ${brief.findings.length}건` : "확인한 사실이 없어요" });
        for (const f of brief.findings.slice(0, MAX_FINDINGS)) lines.push({ title: f.topic, text: f.claim, meta: CONFIDENCE[f.confidence], ...(/^https?:\/\//i.test(f.sourceUrl) ? { url: f.sourceUrl, urlLabel: f.sourceTitle || host(f.sourceUrl) } : {}) });
        if (brief.findings.length > MAX_FINDINGS) lines.push({ title: `나머지 ${brief.findings.length - MAX_FINDINGS}건은 아래 '조사 전체 보기'에 있어요` });
        unknowns.push(...brief.notFound);
      }
      for (const ref of refs) lines.push({ title: ref.title || host(ref.url), meta: `참고 링크 · ${ref.mode === "as_is" ? "그대로 따라 하기" : ref.mode === "modify" ? "바꿔서 쓰기" : "어떻게 쓸지 아직 안 정했어요"}`, text: ref.summary || undefined, ...(/^https?:\/\//i.test(ref.url) ? { url: ref.url, urlLabel: host(ref.url) } : {}) });
      if (briefs.some((b) => b.health)) notes.unshift(DOC_HEALTH_NOTE);
      const brief = [briefs.length ? `조사 ${briefs.length}건 · 확인한 사실 ${found}건` : "", refs.length ? `참고 링크 ${refs.length}개` : ""].filter(Boolean).join(" · ");
      out.push(section("research", { brief, lines, notes, unknowns, links: [{ target: "document:scope", label: "조사 전체 보기" }] }));
    }
  } catch { /* 예전 기록이라 모양이 달라 읽지 못한 구역은 건너뛴다(문서 전체를 깨뜨리지 않는다) */ }

  // 형태와 하우징
  try {
    if (p.productForm || p.housing || p.housingChoice) {
      const facts: DocFact[] = [];
      const notes: string[] = [];
      const form = p.productForm;
      if (form?.partsOnly) facts.push({ label: "상태", value: "부품 배치만 (임시)", flag: "unknown" });
      if (form?.bodyFeel) facts.push({ label: "몸의 느낌", value: BODY_FEEL[form.bodyFeel], ...(form.bodyFeel === "undecided" ? { flag: "unknown" as const } : {}) });
      if (form?.material) facts.push({ label: "재료", value: form.material });
      const choice = p.housingChoice;
      if (choice?.chosen) facts.push({ label: "하우징 방식", value: pathLabel({ path: choice.chosen, label: choice.options.find((o) => o.path === choice.chosen)?.label }) });
      else if (choice?.recommended) facts.push({ label: "하우징 방식", value: `아직 안 골랐어요 (추천: ${pathLabel({ path: choice.recommended, label: choice.options.find((o) => o.path === choice.recommended)?.label })})`, flag: "unknown" });
      const housing = p.housing;
      if (housing) {
        facts.push({ label: "하우징 부위", value: `${housing.regions.length}곳` });
        facts.push({ label: "하우징 비용", value: won(housing.totals.costKRW), ...(housing.totals.costKRW == null ? { flag: "unknown" as const } : {}) });
        if (housing.totals.timeHours != null && !housing.regions.some((r) => waitNotPrint(r, project.productForm))) facts.push({ label: plannedPrintHours(housing) != null ? "출력 시간" : "만드는 시간", value: `약 ${plannedPrintHours(housing) ?? housing.totals.timeHours}시간` });
        if (housing.summary) notes.push(housing.summary);
      }
      for (const recheck of [form?.recheck, housing?.recheck]) for (const reason of recheck?.reasons ?? []) facts.push({ label: "다시 확인 필요", value: reason.message, flag: "warn" });
      out.push(section("form", {
        lead: form?.summary || undefined, facts, notes,
        links: [...(form ? [{ target: "document:product", label: "완성품 보기" }] : []), ...(housing ? [{ target: "document:housing", label: "하우징 보기" }] : [])]
      }));
    }
  } catch { /* 예전 기록이라 모양이 달라 읽지 못한 구역은 건너뛴다(문서 전체를 깨뜨리지 않는다) */ }

  // 부품과 비용
  try {
    if (plan) {
      const cost = plan.cost;
      const unpriced = plan.modules.filter((m) => m.estPriceKRW == null).length;
      const priced = plan.modules.length - unpriced;
      const facts: DocFact[] = [
        { label: "보드", value: plan.board.model },
        // 가격을 하나도 모르면 합계 0원은 '0원'이 아니라 '아직 몰라요'다
        priced && costLabel(numbers) ? { label: "살 것", value: `${costLabel(numbers)}${unpriced ? " (가격 모르는 부품 빼고)" : ""}`, ...(unpriced ? { flag: "unknown" as const } : {}) } : priced ? { label: "살 것", value: "살 것 없음" } : { label: "살 것", value: "아직 몰라요", flag: "unknown" as const },
        ...(costSplit(numbers) ? [{ label: "나눠 보면", value: costSplit(numbers) }] : []),
        ...(cost.ownedKRW ? [{ label: "이미 가진 것", value: won(cost.ownedKRW) }] : []),
        { label: "예산", value: cost.budgetKRW == null ? "정하지 않았어요" : won(cost.budgetKRW), ...(cost.budgetKRW == null ? { flag: "unknown" as const } : {}) },
        { label: "예산과 견주면", value: VERDICT[cost.verdict], ...(cost.verdict === "over" || cost.verdict === "tight" ? { flag: "warn" as const } : cost.verdict === "unknown" ? { flag: "unknown" as const } : {}) }
      ];
      out.push(section("parts", {
        facts,
        lines: plan.modules.map((m) => ({ title: `${m.part}${(m.qty ?? 1) > 1 ? ` × ${m.qty}` : ""}`, text: m.function, meta: m.estPriceKRW == null ? "가격 미정" : won(m.estPriceKRW * (m.qty ?? 1)) })),
        notes: unpriced ? [`가격을 모르는 부품 ${unpriced}개는 합계에 없어요.`] : [],
        links: [{ target: "document:plan", label: "설계도 보기" }, ...(p.build ? [{ target: "document:bom", label: "부품목록 보기" }] : [])]
      }));
    } else if (p.build?.blueprint.components.length) {
      out.push(section("parts", {
        lines: p.build.blueprint.components.map((c) => ({ title: c.valueOrModel, text: c.reason, meta: c.ref })),
        notes: ["비용은 설계도가 나오면 여기에 보여요."],
        links: [{ target: "document:bom", label: "부품목록 보기" }]
      }));
    }
  } catch { /* 예전 기록이라 모양이 달라 읽지 못한 구역은 건너뛴다(문서 전체를 깨뜨리지 않는다) */ }

  // 회로와 전원
  try {
    if (p.build || p.power) {
      const facts: DocFact[] = [];
      const lines: DocLine[] = [];
      const build = p.build;
      if (build) {
        const b = build.blueprint;
        const count = (v: "pass" | "fail" | "unknown") => build.checks.filter((c) => c.verdict === v).length;
        facts.push({ label: "보드", value: b.board || "아직 몰라요", ...(b.board ? {} : { flag: "unknown" as const }) });
        facts.push({ label: "전원 전압", value: `${b.supplyVoltage}V` });
        if (!p.power && powerLabel(p)) facts.push({ label: "전원", value: powerLabel(p)! });
        facts.push({ label: "부품과 연결", value: `부품 ${b.components.length}개 · 연결 ${b.nets.length}묶음` });
        if (build.checks.length) facts.push({ label: "검사", value: [`통과 ${count("pass")}`, count("fail") ? `고칠 것 ${count("fail")}` : "", count("unknown") ? `확인하지 못함 ${count("unknown")}` : ""].filter(Boolean).join(" · "), ...(count("fail") ? { flag: "warn" as const } : count("unknown") ? { flag: "unknown" as const } : {}) });
        else facts.push({ label: "검사", value: "아직 검사하지 않았어요", flag: "unknown" });
        facts.push(workflow.circuitApprovedAt ? { label: "확정", value: "빌드 시작으로 확정했어요" } : { label: "확정", value: "빌드 시작을 누르면 확정돼요" });
        for (const check of (b.humanChecks ?? []).slice(0, 3)) lines.push({ title: check, meta: "직접 확인할 것" });
      }
      const power = p.power;
      if (power) {
        facts.push({ label: "전원", value: [POWER_KIND[power.source.kind] ?? power.source.kind, power.source.part, power.source.capacityMah != null ? `${power.source.capacityMah}mAh` : ""].filter(Boolean).join(" · ") });
        if (power.source.kind === "battery") facts.push(power.result.hours != null ? { label: "쓰는 시간", value: `약 ${power.result.hours}시간${power.result.estimated ? " (어림)" : ""}`, ...(power.result.estimated ? { flag: "unknown" as const } : {}) } : { label: "쓰는 시간", value: "계산하지 못했어요", flag: "unknown" });
        for (const warning of (power.result.railWarnings ?? [])) facts.push({ label: "전원 확인", value: warning, flag: "warn" });
      }
      out.push(section("circuit", { facts, lines, links: [...(build ? [{ target: "circuit", label: "회로 보기" }] : []), ...(power ? [{ target: "document:power", label: "전원 보기" }] : [])] }));
    }
  } catch { /* 예전 기록이라 모양이 달라 읽지 못한 구역은 건너뛴다(문서 전체를 깨뜨리지 않는다) */ }

  // 만드는 순서
  try {
    if (plan?.stages.length || p.assembly) {
      const facts: DocFact[] = [];
      if (plan?.timeline) facts.push({ label: "전체 기간", value: `약 ${plan.timeline.totalWeeks}주 (배송·기다림 포함) · ${FEASIBILITY[plan.timeline.feasibility]}`, ...(plan.timeline.feasibility === "unknown" ? { flag: "unknown" as const } : plan.timeline.feasibility === "unlikely" ? { flag: "warn" as const } : {}) });
      // 단계 수는 만들기 화면이 보여 주는 단계의 수다(조립 가이드에 적은 줄 수가 아니다)
      if (stepsLabel(numbers)) facts.push({ label: "만들기", value: stepsLabel(numbers)! });
      if (handsOnLabel(numbers)) facts.push({ label: "조립", value: handsOnLabel(numbers)! });
      out.push(section("plan", {
        facts,
        lines: (plan?.stages ?? []).map((s, i) => ({ title: /^\d/.test(s.title) ? s.title : `${i + 1}. ${s.title}`, text: s.goal })),
        links: [...(plan ? [{ target: "document:plan", label: "설계도 보기" }] : []), ...(p.assembly ? [{ target: "document:assembly", label: "조립 가이드 보기" }] : [])]
      }));
    }
  } catch { /* 예전 기록이라 모양이 달라 읽지 못한 구역은 건너뛴다(문서 전체를 깨뜨리지 않는다) */ }

  // 다음에 할 일
  try {
    {
      const lines: DocLine[] = [];
      if (gateState(p) === "need_person") lines.push({ title: "아이디어 분석을 보고 '설계 받기'를 눌러 주세요", text: "누르면 영역별로 나눠 작업을 시작해요." });
      const next = viewBoard(boardOf(p)).nextForPerson;
      if (next) lines.push({ title: next.title, text: next.ask });
      for (const task of (p.tasks ?? []).filter((t) => t.status === "ready").slice(0, 3)) lines.push({ title: task.title, text: task.plain });
      if (lines.length) out.push(section("next", { lines }));
    }
  } catch { /* 예전 기록이라 모양이 달라 읽지 못한 구역은 건너뛴다(문서 전체를 깨뜨리지 않는다) */ }

  // 조가 받아 적은 것: 사람이 입력칸에 쓴 말이 아닌 기록(체크리스트·단추로 넣은 값, 저장하며 남긴 요약). 자세히 보기에서만 보인다
  try {
    const records = (p.messages ?? []).filter(isJoRecord).slice(-MAX_LOG).reverse();
    if (records.length) out.push(section("log", { brief: `최근 기록 ${records.length}건`, lines: records.map((m) => ({ title: recordTitle(m.text, 60), meta: `${m.role === "user" ? "내가 넣은 것" : "저장 기록"} · ${m.createdAt.slice(5, 16).replace("T", " ")}` })) }));
  } catch { /* 예전 기록이라 모양이 달라 읽지 못한 구역은 건너뛴다(문서 전체를 깨뜨리지 않는다) */ }

  return out;
}

// ── 문서 맨 위: 꼭 볼 것과 답할 것 ─────────────────────────────────────────

export type DocReview = { key: string; title: string; text: string; /** 그 내용이 있는 구역 */ section?: SectionKey };
export type DocAsk = { key: string; kind: "build_start" | "card" | "task"; title: string; text: string; taskId?: string };

/** 사람이 꼭 검토할 것(고칠 것·승인을 기다리는 수정안)과 사람이 답해 줘야 하는 것. 저장된 데이터로만 고른다 */
export function docAttention(project: LocalProject | null | undefined): { review: DocReview[]; asks: DocAsk[] } {
  const review: DocReview[] = [];
  const asks: DocAsk[] = [];
  if (!project) return { review, asks };
  try { for (const x of pendingProposals(project)) review.push({ key: `proposal:${x.id}`, title: `수정안: ${x.title}`, text: `${x.reason} · 위쪽 '내 차례'에서 확인해 주세요.` }); } catch { /* 예전 기록 */ }
  for (const s of designDoc(project)) for (const f of s.facts) if (f.flag === "warn") review.push({ key: `${s.key}:${f.label}:${f.value}`, title: f.label, text: f.value, section: s.key });
  try {
    if (gateState(project) === "need_person") asks.push({ key: "build_start", kind: "build_start", title: "아이디어 분석을 보고 '설계 받기'를 눌러 주세요", text: "누르면 영역별로 나눠 작업을 시작해요. 바꿀 것이 있으면 누르기 전에 대장에게 말해 주세요." });
    const next = viewBoard(boardOf(project)).nextForPerson;
    if (next) asks.push({ key: `card:${next.cardId}`, kind: "card", title: next.title, text: next.ask });
    // 재 보기·돌려 보기는 조립을 시작한 뒤에만 묻는다. 부품을 사기도 전에는 답할 수 없다
    const building = Object.keys(project.buildGuide?.state.results ?? {}).length > 0;
    for (const task of (project.tasks ?? []).filter((t) => t.status === "ready" && (building || !["measure", "run_firmware"].includes(t.kind)))) asks.push({ key: `task:${task.id}`, kind: "task", title: task.title, text: task.plain, taskId: task.id });
  } catch { /* 예전 기록 */ }
  return { review, asks };
}

// ── 바뀐 구역 찾기 ───────────────────────────────────────────────────────

/** 구역마다의 지문. 문서에 보이는 내용이 같으면 지문도 같다(저장 시각만 바뀐 것은 바뀐 것이 아니다) */
/** 개요가 다른 구역(부품·순서)에서 읽어 와 함께 보이는 값. 그 값이 바뀐 것은 그 구역의 바뀜이지 개요의 바뀜이 아니다 */
const BORROWED = new Set(["살 것", "대략의 비용", "전체 기간", "기간", "조립"]);
export function sectionPrints(project: LocalProject | null | undefined): Record<string, string> {
  const prints: Record<string, string> = {};
  for (const s of designDoc(project)) if (s.tracked) prints[s.key] = JSON.stringify([s.lead ?? "", s.key === "what" ? s.facts.filter((f) => !BORROWED.has(f.label)) : s.facts, s.lines, s.notes, s.unknowns, s.graph ?? null]);
  return prints;
}

/** 앞뒤 지문을 견줘 새로 생겼거나 내용이 달라진 구역. 사라진 구역은 보여 줄 것이 없으니 넣지 않는다 */
export function changedSections(before: Record<string, string> | null | undefined, after: Record<string, string>): DocChange[] {
  return SECTION_ORDER.filter((key) => key in after && after[key] !== before?.[key]).map((key) => ({ section: key, label: SECTION_LABEL[key] }));
}

const mergeChanges = (a: DocChange[] | undefined, b: DocChange[]): DocChange[] => {
  const keys = new Set([...(a ?? []), ...b].map((c) => c.section));
  return SECTION_ORDER.filter((key) => keys.has(key)).map((key) => ({ section: key, label: SECTION_LABEL[key] }));
};

/**
 * 도구 호출이 끝난 뒤: 호출 전의 지문과 견줘 바뀐 구역을 적는다.
 * 그 호출이 달그락의 말을 남겼으면 그 말에 붙이고, 아니면 프로젝트에 두었다가(docPending) 다음 말에 붙인다.
 */
export function noteDocChanges(p: LocalProject, before: Record<string, string>, knownMessageIds: Set<string>): DocChange[] {
  const changes = changedSections(before, sectionPrints(p));
  if (!changes.length) return [];
  const said = [...p.messages].reverse().find((m) => m.role === "assistant" && !m.auto && !knownMessageIds.has(m.id));
  if (said) said.changes = mergeChanges(said.changes, changes);
  else p.docPending = mergeChanges(p.docPending, changes);
  return changes;
}

/** 달그락의 답을 저장할 때: 아직 어느 말에도 붙지 않은 바뀜을 가져와 그 답에 붙인다 */
export function takeDocChanges(p: LocalProject): { changes?: DocChange[] } {
  const pending = p.docPending;
  delete p.docPending;
  return pending?.length ? { changes: pending } : {};
}

type ChipCarrier = Pick<ChatMessage, "id" | "role" | "createdAt" | "agent" | "channel" | "analysis" | "changes" | "auto">;

/**
 * 대화의 어느 말 아래에 "설계 정리가 바뀌었어요" 칩을 둘지. 말의 id → 바뀐 구역.
 * 바뀜 기록이 생기기 전의 말은 분석 사본(analysis)이 있으면 '분석' 칩 하나를 준다(예전 기록을 고쳐 쓰지 않는다).
 */
export function chipCarriers(messages: ChipCarrier[], currentAnalysis?: import("./analysis").IdeaAnalysis | null): Map<string, DocChange[]> {
  const legacy = analysisCarriers(messages, currentAnalysis);
  const out = new Map<string, DocChange[]>();
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    const own = (m.changes ?? []).filter((c) => c && typeof c.section === "string" && c.section in SECTION_LABEL);
    if (own.length) out.set(m.id, mergeChanges(undefined, own));
    else if (legacy.has(m.id)) out.set(m.id, [{ section: "analysis", label: SECTION_LABEL.analysis }]);
  }
  return out;
}

/**
 * 가장 최근 턴에 바뀐 구역(문서의 '방금 바뀜' 표시).
 * 턴: 마지막 달그락의 말에서 거슬러 올라가 사람의 말을 만나기 전까지. 아직 말에 붙지 않은 바뀜(docPending)도 넣는다.
 * 커넥터로 쓰면 대화가 달그락에 남지 않아 사람의 말이 없으므로, 말 사이가 5분 넘게 벌어진 곳도 턴의 끝으로 본다.
 */
const TURN_GAP_MS = 5 * 60_000;
export function latestChanges(project: { messages: Array<Pick<ChatMessage, "role" | "createdAt" | "auto" | "shared" | "changes">>; docPending?: DocChange[] } | null | undefined): Set<string> {
  const out = new Set<string>((project?.docPending ?? []).map((c) => c.section));
  const messages = project?.messages ?? [];
  let i = messages.length - 1;
  while (i >= 0 && messages[i].role !== "assistant") i--;
  for (let later: number | null = null; i >= 0; i--) {
    const m = messages[i];
    // 사람이 입력칸에 쓴 말만 턴을 끊는다. 도구나 단추가 남긴 기록(shared)과 대장이 넘긴 지시(auto)는 같은 턴 안이다
    if (m.role === "user" && !m.auto && !m.shared) break;
    const at = new Date(m.createdAt).getTime();
    if (later != null && Number.isFinite(at) && later - at > TURN_GAP_MS) break;
    if (Number.isFinite(at)) later = at;
    for (const c of m.changes ?? []) out.add(c.section);
  }
  return out;
}

/** 안 본 바뀜이 있는지 가리는 표식: 칩이 달린 가장 최근 말의 id. 없으면 null */
export function latestChangeMark(carriers: Map<string, DocChange[]>, messages: Array<Pick<ChatMessage, "id">>): string | null {
  for (let i = messages.length - 1; i >= 0; i--) if (carriers.has(messages[i].id)) return `doc:${messages[i].id}`;
  return null;
}

// ── 내려받는 글 ──────────────────────────────────────────────────────────

/** 같은 구역을 글로(작업대의 '파일 원문'과 내려받기) */
export function designDocMarkdown(project: LocalProject): string {
  const parts = [`# ${project.name} · 설계 정리`];
  for (const s of designDoc(project)) {
    const body: string[] = [`## ${s.title}`];
    if (s.lead) body.push(s.lead);
    if (s.graph) body.push(s.graph.areas.map((a) => `- ${a.label} ${a.code} ${a.percent}%${a.flames ? ` · 난이도 5 중 ${a.flames}` : ""}${a.items.length ? ` · ${a.items.map((i) => i.name).join(", ")}${a.more ? ` 외 ${a.more}개` : ""}` : ""}`).join("\n"), `전체 난이도 5 중 ${s.graph.overall}`);
    if (s.facts.length) body.push(s.facts.map((f) => `- ${f.label}: ${f.value}`).join("\n"));
    if (s.lines.length) body.push(s.lines.map((l) => `- ${l.title}${l.meta ? ` (${l.meta})` : ""}${l.text ? `: ${l.text}` : ""}${l.url ? ` — ${l.url}` : ""}`).join("\n"));
    if (s.notes.length) body.push(s.notes.map((n) => `> ${n}`).join("\n"));
    if (s.unknowns.length) body.push(`확인하지 못한 것 ${s.unknowns.length}건\n\n${s.unknowns.map((n) => `- ${n}`).join("\n")}`);
    parts.push(body.join("\n\n"));
  }
  return `${parts.join("\n\n")}\n`;
}
