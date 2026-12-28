import { randomUUID } from "node:crypto";
import { z } from "zod";
import { mutateProject } from "../local-project-store";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { workflowFor } from "../workflow";
import { ACCESS_LABEL, judgeFit, rankOptions, requiredInner, requiredOpenings } from "../housing-fit";
import type { HousingChoice, HousingOption, HousingPath, ReadyMadeCandidate } from "../project-types";
import { fabricationBlockers, fabricationNext } from "../housing-fit";
import { housingFiles } from "../housing";
import { fabLabel, pathLabel } from "../housing-words";
import { housingMakeSummary } from "../housing-solid";
import { unfoldNet, pdfPages, UNFOLD_STYLE_LABEL } from "../housing-unfold";

// 하우징 정하기: 세 갈래 비교(set_housing_options)와 기성품 후보(record_ready_made).
// 직접 만드는 것만이 하우징이 아니다. 다이소 같은 매장의 통·필통·파우치에 넣는 길을 늘 함께 견준다.
// 서버는 상품을 찾거나 치수를 알지 못한다. 사용자가 잰 값이나 준 링크만 기록하고, 잰 값이 있을 때만 판정한다.

// 아는 갈래가 셋이고, 다른 길(CNC 대행, 진공 성형 …)은 적힌 그대로 받는다
const PathName = z.string().trim().min(1).max(40);
const OptionsInput = z.object({
  projectId: z.string().uuid(),
  options: z.array(z.object({
    path: PathName,
    label: z.string().trim().min(1).max(40).optional(),
    what: z.string().trim().min(1).max(300),
    costKRW: z.number().int().min(0).max(10_000_000).nullable(),
    timeHours: z.number().min(0).max(500).nullable(),
    tools: z.array(z.string().trim().min(1).max(40)).max(8),
    tradeoff: z.string().trim().min(1).max(300)
  }).strict()).min(1).max(5),
  recommended: PathName,
  why: z.string().trim().min(1).max(400),
  chosen: PathName.nullable().optional()
}).strict();

const Dim = z.number().min(1).max(2000);
const CandidateInput = z.object({
  projectId: z.string().uuid(),
  id: z.string().max(12).optional(),
  remove: z.boolean().optional(),
  kind: z.string().trim().min(1).max(60),
  where: z.string().trim().max(80).default(""),
  url: z.string().trim().url().max(500).optional(),
  priceKRW: z.number().int().min(0).max(10_000_000).nullable().default(null),
  measuredInnerMm: z.tuple([Dim, Dim, Dim]).nullable().default(null),
  basis: z.enum(["measured", "listing"]).nullable().default(null),
  note: z.string().trim().max(300).default("")
}).strict();

const won = (n: number | null) => (n == null ? "확인 필요" : `${n.toLocaleString("ko-KR")}원`);
const emptyChoice = (): HousingChoice => ({ options: [], order: [], recommended: null, why: "", chosen: null, candidates: [], updatedAt: new Date().toISOString() });

export const tools: ToolDefinition[] = [{
  name: "set_housing_options", title: "하우징 만드는 길 견주기",
  description: "하우징 방식을 제안할 때마다 먼저 부른다. '기성품에 넣기(ready_made) / 손으로 만들기(hand_made: PP 시트·폼보드·천) / 3D 프린트·주형(print_cast)' 세 갈래가 기본이고, 맞는 길이 하나뿐이거나 다른 길(CNC 대행, 금속 판 가공 등)이 있으면 1~5개를 자유롭게 적는다. 갈래마다 무엇을 어떻게 하는지, 비용(원), 시간, 필요한 도구, 얻는 것과 잃는 것으로 적는다. 모르는 비용·시간은 null. 서버가 사용자의 보유 도구와 3D 프린터 접근성으로 갈래마다 지금 할 수 있는지와 보여 줄 순서를 다시 계산해 화면에 나란히 보여 준다. 사용자가 고르면 chosen에 적어 다시 부른다. 기성품의 상품명·가격·치수는 지어내지 않는다(종류만 말하고, 실제 물건은 record_ready_made로).",
  inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "options", "recommended", "why"], properties: {
    projectId: projectIdSchema,
    options: { type: "array", minItems: 1, maxItems: 5, description: "견줄 갈래 1~5개", items: { type: "object", additionalProperties: false, required: ["path", "what", "costKRW", "timeHours", "tools", "tradeoff"], properties: {
      path: { type: "string", description: "ready_made=기성품에 넣기, hand_made=손으로 만들기(PP·폼보드·천), print_cast=3D 프린트·주형, 또는 다른 길의 이름" },
      label: { type: "string", description: "화면에 보일 짧은 이름 (선택)" },
      what: { type: "string", description: "이 갈래로 가면 무엇을 어떻게 하는지 (예: 밀폐 용기에 넣고 앞면에 USB 구멍 하나를 뚫어요)" },
      costKRW: { type: ["integer", "null"], description: "재료·대행비를 합친 어림 비용(원). 모르면 null" },
      timeHours: { type: ["number", "null"], description: "기다리는 시간(출력·굳는 시간)까지 합친 시간. 모르면 null" },
      tools: { type: "array", items: { type: "string" }, description: "필요한 도구 (예: 칼, 자, 송곳, 3D 프린터). 서버가 사용자의 보유 도구와 견준다" },
      tradeoff: { type: "string", description: "얻는 것과 잃는 것 (예: 가장 빠르지만 크기가 딱 맞지 않아요)" }
    } } },
    recommended: { type: "string", description: "권하는 갈래의 path" },
    why: { type: "string", description: "왜 그 갈래를 권하는지 (사용자의 도구·프린터·예산·몸의 느낌에 비춰)" },
    chosen: { type: ["string", "null"], description: "사용자가 고른 갈래. 아직 안 골랐으면 null" }
  } },
  run: async (input, context) => {
    const { projectId, options, recommended, why, chosen } = OptionsInput.parse(input);
    const project = await kit.ownedProject(projectId, context);
    const ranked = rankOptions(options, workflowFor(project).profile);
    const odd = [recommended, chosen].filter((p) => p && !ranked.options.some((o) => o.path === p));
    const updated = await mutateProject(projectId, (p) => {
      const before = p.housingChoice ?? emptyChoice();
      p.housingChoice = { ...before, options: ranked.options, order: ranked.order, recommended: recommended, why, chosen: (chosen ?? null), updatedAt: new Date().toISOString() };
    });
    const lines = ranked.order.map((path, i) => { const o = ranked.options.find((x) => x.path === path)!; return `${i + 1}. ${pathLabel(o)} · ${won(o.costKRW)} · ${o.timeHours == null ? "시간 확인 필요" : `${o.timeHours}시간`} · ${ACCESS_LABEL[o.access]}${o.missingTools.length ? ` (없는 도구: ${o.missingTools.join(", ")})` : ""}`; });
    return kit.stored(updated, context, `하우징 만드는 길 ${ranked.options.length}개를 저장했어요. 사용자의 도구와 프린터 접근성으로 정한 순서예요:\n${lines.join("\n")}\n사용자에게 이 순서대로 보여 주고 고르게 하세요. 작업대의 '완성품 미리보기'에도 나란히 보여요.${chosen ? ` 고른 갈래: ${pathLabel(ranked.options.find((o) => o.path === chosen) ?? { path: chosen })}.` : ""}${odd.length ? ` 확인 필요: ${[...new Set(odd)].join(", ")}은(는) 견준 갈래에 없는 이름이에요.` : ""}`);
  }
}, {
  name: "record_ready_made", title: "기성품 후보 기록 (사용자가 잰 값 · 링크)",
  description: "하우징으로 쓸 기성품(밀폐 용기, 수납함, 필통, 틴 케이스, 파우치·밴드 등) 후보를 기록한다. 상품명·가격·치수를 지어내지 않는다: 사용자가 매장에서 잰 안쪽 치수(measuredInnerMm, basis=measured)나 사용자가 준 링크와 그 페이지에 적힌 값(basis=listing)만 넣는다. 잰 값이 있으면 서버가 get_project의 housingStatus.required(필요한 안쪽 치수)와 견줘 '들어가요 / 모자라요 ○mm'를 판정한다. 값이 없으면 판정하지 않고 '재 주세요' 할 일을 남긴다. 같은 후보를 고칠 때는 id를 함께 보내고, 지울 때는 remove=true.",
  inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "kind"], properties: {
    projectId: projectIdSchema,
    id: { type: "string", description: "고치거나 지울 후보의 id (get_project의 housingStatus.candidates). 새 후보면 비운다" },
    remove: { type: "boolean", description: "true면 그 후보를 지운다" },
    kind: { type: "string", description: "어떤 종류의 물건인지 (예: 밀폐 용기, 연필 필통, 틴 케이스, 지퍼 파우치). 사용자가 말한 이름이 있으면 그대로" },
    where: { type: "string", description: "어디서 봤는지 (사용자가 말한 대로. 예: 다이소, 집에 있던 것)" },
    url: { type: "string", description: "사용자가 준 상품 링크. 없으면 비운다(찾아서 지어내지 않는다)" },
    priceKRW: { type: ["integer", "null"], description: "사용자가 말했거나 준 링크에 적힌 가격(원). 모르면 null" },
    measuredInnerMm: { type: ["array", "null"], minItems: 3, maxItems: 3, items: { type: "number" }, description: "안쪽 [가로, 세로, 높이] mm. 사용자가 잰 값이나 준 링크에 적힌 값만. 없으면 null" },
    basis: { type: ["string", "null"], enum: ["measured", "listing", null], description: "치수의 근거. measured=사용자가 자로 잰 값, listing=사용자가 준 판매 페이지에 적힌 값. measuredInnerMm이 있으면 꼭 적는다" },
    note: { type: "string", description: "뚜껑 방식, 재질, 모서리가 둥근지 등 사용자가 말한 것" }
  } },
  run: async (input, context) => {
    const c = CandidateInput.parse(input);
    const project = await kit.ownedProject(c.projectId, context);
    const before = project.housingChoice?.candidates ?? [];
    if (c.remove) {
      if (!c.id || !before.some((x) => x.id === c.id)) throw new ToolError("지울 후보를 찾을 수 없어요. get_project의 housingStatus.candidates에서 id를 확인해 주세요.");
      const updated = await mutateProject(c.projectId, (p) => { p.housingChoice = { ...(p.housingChoice ?? emptyChoice()), candidates: (p.housingChoice?.candidates ?? []).filter((x) => x.id !== c.id), updatedAt: new Date().toISOString() }; });
      return kit.stored(updated, context, "기성품 후보를 지웠어요.");
    }
    if (c.id && !before.some((x) => x.id === c.id)) throw new ToolError("고칠 후보를 찾을 수 없어요. 새 후보면 id를 비워 주세요.");
    if (c.measuredInnerMm && !c.basis) throw new ToolError("치수의 근거(basis)를 적어 주세요. 사용자가 자로 잰 값이면 measured, 사용자가 준 판매 페이지에 적힌 값이면 listing이에요. 근거 없이 어림한 치수는 넣지 않아요.");
    if (!c.measuredInnerMm && c.basis) throw new ToolError("치수(measuredInnerMm) 없이 근거만 있어요. 잰 값이 아직 없으면 둘 다 비워 주세요.");
    if (c.basis === "listing" && !c.url) throw new ToolError("판매 페이지 값(listing)이면 사용자가 준 링크(url)를 함께 적어 주세요.");
    if (!c.id && before.length >= 8) throw new ToolError("기성품 후보는 여덟 개까지 기록할 수 있어요. 안 쓰는 후보를 remove로 지워 주세요.");
    const now = new Date().toISOString();
    const saved: ReadyMadeCandidate = { id: c.id ?? randomUUID().slice(0, 8), kind: c.kind, where: c.where ?? "", ...(c.url ? { url: c.url } : {}), priceKRW: c.priceKRW ?? null, measuredInnerMm: (c.measuredInnerMm ?? null) as ReadyMadeCandidate["measuredInnerMm"], basis: c.basis ?? null, note: c.note ?? "", at: now };
    const need = requiredInner(project.productForm);
    const fit = judgeFit(need, saved.measuredInnerMm);
    const updated = await mutateProject(c.projectId, (p) => {
      const choice = p.housingChoice ?? emptyChoice();
      p.housingChoice = { ...choice, candidates: c.id ? choice.candidates.map((x) => (x.id === c.id ? saved : x)) : [...choice.candidates, saved], updatedAt: now };
      const title = `기성품 '${saved.kind}' 안쪽 치수 재기`;
      if (fit.verdict === "unmeasured" && !p.tasks.some((t) => t.title === title)) p.tasks.push({ id: randomUUID(), kind: "measure", title, plain: `${saved.where ? `${saved.where}의 ` : ""}${saved.kind} 안쪽 가로·세로·높이를 자로 재서 mm로 알려 주세요. 뚜껑을 닫았을 때의 안쪽 높이예요.${need ? ` 부품이 들어가려면 안쪽이 가로 ${need.innerMm[0]} × 세로 ${need.innerMm[1]} × 높이 ${need.innerMm[2]}mm보다 커야 해요.` : ""}`, status: "ready" });
      if (fit.verdict !== "unmeasured") p.tasks = p.tasks.map((t) => (t.title === title && t.status === "ready" ? { ...t, status: "completed" as const, closedAt: now } : t));
    });
    const holes = requiredOpenings(project.productForm);
    const tail = fit.verdict === "fits" ? `${holes.length ? ` 뚫을 구멍은 ${holes.length}개예요(housingStatus.openings).` : ""}${saved.basis === "listing" ? " 판매 페이지 값 기준이에요. 받은 뒤 안쪽을 자로 다시 재 달라고 하세요." : ""} 이 물건으로 정하면 set_housing_plan의 부위 method를 off_the_shelf로 저장하세요.` : fit.verdict === "unmeasured" ? " 작업목록에 '재 주세요'를 남겼어요. 사용자가 잰 값을 알려 주면 같은 id로 다시 기록하세요." : "";
    return kit.stored(updated, context, `기성품 후보를 기록했어요: ${saved.kind}${saved.where ? ` (${saved.where})` : ""}. 판정: ${fit.message}${tail}`);
  }
}, {
  name: "get_housing_files", title: "하우징 제작 파일과 만들어 본 결과 읽기 (틀 · 전개도 · 속 빈 껍데기)",
  description: "set_housing_plan으로 저장한 부위에서 달그락이 실제로 만들어 내는 파일의 목록과, 서버가 만들어 본 결과를 읽는다. 주형(soft_cast·resin_cast)은 틀 왼쪽·오른쪽·밑판(속심) STL 조각마다 크기·부피·메시 검사 결과와 부을 양(속 빈 모양으로 잰 ml), 전개도(pp_sheet·plastic_form)는 펼친 모양·뚜껑·A4 장 수·구멍, 프린트 부위의 속 빈 두 쪽 껍데기는 가른 자리와 맞춤 턱 여부가 온다. 사람이 정해야 하는 값(빼기 기울기, 끼움 여유, 둥근 모서리 반지름 등)은 questions에 그대로 온다. 그 값을 네가 지어내 채우지 말고 사용자에게 묻는다. 파일 내용은 오지 않는다. 사람이 작업대의 하우징 화면에서 내려받는다. 달그락이 실제로 뽑거나 부어 본 것이 아니다.",
  inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema } },
  annotations: { readOnlyHint: true },
  run: async (input, context) => {
    const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
    const project = await kit.ownedProject(projectId, context);
    if (!project.housing || !project.productForm) throw new ToolError("하우징 계획이 아직 없어요. set_product_form으로 형태를, set_housing_plan으로 부위를 먼저 정해 주세요.");
    const blockers = fabricationBlockers(project);
    if (blockers.length) return { text: `제작 파일은 아직 받을 수 없어요. ${blockers.join(" ")} ${fabricationNext(project)}`, data: { blocked: blockers, files: [], regions: [] } };
    const form = project.productForm;
    const files = housingFiles(project).map((f) => ({ id: f.id, filename: f.filename, kind: f.kind, regionId: f.regionId, ...(f.label ? { label: f.label } : {}) }));
    const made = await housingMakeSummary(project);
    const unfolds = project.housing.regions.filter((r) => r.method === "pp_sheet" || r.method === "plastic_form").map((r) => {
      const result = unfoldNet(r, form);
      return result.net
        ? { regionId: r.id, name: r.name, thick: result.net.thick, style: result.net.style, lid: result.net.lid, sizeMm: [result.net.w, result.net.h], pdfPages: pdfPages(result.net), holes: result.net.holes.map((h) => `${h.name} (${h.piece})`), notes: result.net.notesKo, ask: null }
        : { regionId: r.id, name: r.name, thick: r.method === "plastic_form", style: null, lid: null, sizeMm: null, pdfPages: null, holes: [], notes: [], ask: result.ask };
    });
    const lines: string[] = [];
    for (const r of project.housing.regions) {
      const mine = files.filter((f) => f.regionId === r.id);
      const head = `- ${r.name} (${fabLabel(r.method)}): ${mine.length ? mine.map((f) => f.filename).join(", ") : "달그락이 만드는 파일이 없어요"}`;
      const extra: string[] = [];
      const u = unfolds.find((x) => x.regionId === r.id);
      if (u?.ask) extra.push(`  전개도를 만들지 못했어요. 사람에게 물어 정할 것: ${u.ask}`);
      else if (u) extra.push(`  전개도: ${UNFOLD_STYLE_LABEL[u.style!]} · ${u.thick ? "두꺼운 판(접는 자리에 홈을 내요)" : "얇은 시트(칼등으로 금을 긋고 접어요)"} · 뚜껑 ${{ attached: "붙어 있음", separate: "따로", none: "없음" }[u.lid!]} · 그림 ${u.sizeMm![0].toFixed(0)} × ${u.sizeMm![1].toFixed(0)}mm · PDF는 A4 ${u.pdfPages}장${u.holes.length ? ` · 구멍: ${u.holes.join(", ")}` : " · 구멍 없음"}`);
      const m = made.find((x) => x.regionId === r.id);
      if (m?.blocked) extra.push(`  ${m.kind === "mold" ? "틀" : "껍데기"} 파일을 만들지 못했어요: ${m.blocked}`);
      if (m?.cast) extra.push(`  틀: 부을 양 약 ${m.cast.ml}ml (${m.cast.hollow ? "속 빈 모양" : "꽉 찬 모양"}으로 잰 ${(m.cast.mm3 / 1000).toFixed(1)}ml에 여유 10%) · 틀을 뽑는 데 드는 부피 ${(m.cast.moldMm3 / 1000).toFixed(0)}cm³ · 틀 벽 여유 ${m.cast.marginMm}mm · 빼기 기울기 ${m.cast.draftDeg}도 · 붓는 구멍 ${m.cast.pourMm}mm · 공기 구멍 ${m.cast.ventMm}mm · 맞춤 핀 ${m.cast.pinMm == null ? "없음" : `${m.cast.pinMm}mm`}`);
      if (m?.shell) extra.push(`  속 빈 두 쪽 껍데기: 벽 ${m.shell.wallMm}mm · ${{ x: "가로", y: "세로", z: "높이" }[m.shell.axis as "x" | "y" | "z"]} 방향 ${m.shell.atMm}mm에서 가름 · 맞춤 턱 ${m.shell.lip ? "있음" : "없음"} · 벽 부피 ${(m.shell.shellMm3 / 1000).toFixed(1)}cm³ · 빈 속 ${(m.shell.cavityMm3 / 1000).toFixed(1)}cm³${m.shell.openings ? ` · 겉 기능 구멍 ${m.shell.openings}개` : ""}${m.shell.solidShapes.length ? ` · 작아서 속을 비우지 못한 도형: ${m.shell.solidShapes.join(", ")}` : ""}`);
      for (const p of m?.pieces ?? []) { const bad = p.findings.filter((f) => f.severity !== "info"); extra.push(`  · ${p.label}: ${p.sizeMm.join(" × ")}mm, ${(p.volumeMm3 / 1000).toFixed(1)}cm³, 메시 검사 ${bad.length ? bad.map((f) => `[${f.severity === "blocked" ? "꼭 고칠 것" : "주의"}] ${f.message}`).join(" / ") : "문제 없음"}${p.skipped.length ? ` (하지 못한 검사 ${p.skipped.length}개: ${p.skipped.join(" / ")})` : ""}`); }
      if (m?.questions.length) extra.push(`  사람에게 물어 정할 것: ${m.questions.join(" ")}`);
      if (m?.notes.length) extra.push(`  알아 둘 것: ${m.notes.join(" ")}`);
      lines.push([head, ...extra].join("\n"));
    }
    return { text: `하우징 제작 파일이에요. 사람이 작업대의 하우징 화면에서 내려받아요.\n${lines.join("\n")}\n\n달그락이 이 파일들을 실제로 뽑거나 부어 본 것은 아니에요. '사람에게 물어 정할 것'은 네가 값을 지어내지 말고 사용자에게 물어 set_housing_plan으로 다시 저장하세요.`, data: { files, regions: made, unfolds } };
  }
}];

export const GUIDE_SECTION = `## 하우징 흐름: 재질 먼저 → 부품만 보기 → 세 갈래 비교 → 확정 (bodyFeel · partsOnly · set_housing_options · record_ready_made)
하우징은 자주 바뀐다. 그래서 겉모양을 먼저 못 박지 않고, 몸의 느낌을 먼저 받고, 필요하면 부품 배치만 먼저 보여 준 뒤 하우징을 나중에 정한다.
1. 재질 먼저: 형태 질문의 첫 질문으로 "몸의 느낌"을 선택지로 묻는다: 딱딱함(rigid) / 말랑함(soft) / 천·밴드(fabric) / 기성품에 넣기(ready_made) / 아직 모름(undecided). 답을 set_product_form의 bodyFeel에 저장한다. 이 값이 하우징 방식 제안의 출발점이다(get_project의 housingStatus.start). 고른 방식이 느낌과 어긋나면 서버가 경고한다(말랑함인데 print_fdm만 있는 경우 등).
2. 부품만 보기: 사용자가 "하우징은 나중에", "자주 바뀔 것 같아요", "아직 모르겠어요"라고 하면 먼저 "그럼 겉모양 없이 부품 배치만 먼저 보여 드려도 될까요?"라고 확인받는다. 동의하면 set_product_form에 partsOnly=true, shape=[]로 저장한다(임시). 화면에는 껍데기 없이 부품 배치와 "이 부품들이 들어가려면 최소 가로×세로×높이 ○mm"가 나온다. 동의하지 않았는데 임시로 저장하지 않는다.
3. 임시 상태에서도 설계도(set_build_plan)와 회로(submit_circuit)로 간다. 다만 목업 승인, STL 같은 제작 파일, 조립 가이드의 하우징 단계(씌우기·닫기·구멍 뚫기)는 형태와 하우징이 확정될 때까지 서버가 막는다. 막히면 이유와 다음 할 일을 사용자에게 그대로 전한다.
4. 사용자가 "하우징은 부품 설계 후에 다시 정할게요"라고 하면: 이미 형태가 있어도 partsOnly=true로 다시 저장해 임시로 돌린다. 회로를 먼저 끝내고, 그 뒤 세 갈래 비교 → 외형을 넣은 set_product_form → set_housing_plan 순서로 확정한다.
5. 하우징 방식을 제안할 때는 세 갈래를 견준다: 기성품에 넣기 / 손으로 만들기(PP 시트·폼보드·천) / 3D 프린트·주형. 사용자가 이미 정했거나 다른 길(CNC 대행 등)이 맞으면 1~5개를 자유롭게 적는다. 갈래마다 비용(원)·시간·필요 도구·얻는 것과 잃는 것을 적어 set_housing_options로 저장한다. 서버가 사용자의 도구·프린터 접근성으로 순서를 정하니 그 순서대로 보여 주고 고르게 한다.
6. 기성품: get_project의 housingStatus.required가 필요한 안쪽 치수(여유 값과 근거 포함), housingStatus.openings가 뚫어야 할 구멍(어느 면에 얼마 크기, 어디)이다. 이 치수로 몸의 느낌에 맞는 물건의 종류를 제안한다: 딱딱함이면 밀폐 용기·수납함·틴 케이스, 천·밴드면 필통·파우치·밴드, 말랑함이면 실리콘 케이스·파우치. "다이소 같은 생활용품 매장에서 안쪽이 ○×○×○mm보다 큰 것을 찾아 자로 재 주세요"처럼 말한다.
   - 상품명·가격·치수를 지어내지 않는다. 특정 상품이 있다고 말하지 않는다. 사용자가 매장에서 잰 값이나 링크를 주면 record_ready_made로 기록한다(잰 값은 basis=measured). 서버가 "들어가요 / 모자라요 ○mm"를 판정한다. 값이 없으면 판정하지 않고 "재 주세요"가 작업목록에 남는다.
   - 기성품으로 정하면 set_housing_plan의 부위 method를 off_the_shelf로 저장한다(구매 링크나 잰 기록이 있어야 저장된다). 구멍 뚫기는 조립 가이드에 actions의 cut(가공)으로 넣고 도구(칼·송곳·드릴)를 적는다. 부품을 넣기 전에 뚫는다. 서버가 칼·드릴 안전 항목을 안전 검토에 넣는다.
7. 다시 확인: 하우징 방식이 바뀌거나, 형태 확정 뒤에 부품(형태의 안 부품·회로 부품)이 바뀌어 맞지 않게 되면 서버가 형태나 하우징에 "다시 확인 필요"와 이유(벽 두께, 결합 방법, 크기 부족 등)를 붙인다(get_project의 housingStatus.recheck). 이유를 읽고 고쳐서 다시 저장하거나(형태는 set_product_form, 하우징은 set_housing_plan), 사용자에게 작업대에서 확인해 달라고 한다. 풀리기 전에는 목업 승인과 제작 파일이 막힌다.
8. 만들 파일: set_housing_plan을 저장하면 달그락이 부위마다 실제 파일을 낸다. get_housing_files로 목록과 서버가 만들어 본 결과를 읽는다.
   - 두 쪽 상자는 빠른 기본값일 뿐이다. 젖혀지는 뚜껑, 곡면, 걸쇠처럼 다른 모양은 모두 set_body_shapes로 직접 만든다. '그 모양은 못 만들어요'라고 하지 않는다.
   - 주형(soft_cast·resin_cast): 틀 왼쪽·오른쪽(가운데에서 갈라지는 두 쪽)과 밑판 STL. 붓는 구멍, 공기 구멍, 맞춤 핀이 들어 있고, 벽 두께가 있으면 안 부품 자리를 비우는 속심이 밑판에 붙는다. 부을 양은 속 빈 모양으로 잰다. 틀에도 메시 검사를 돌린다.
   - 달그락에는 빼기 기울기 값이 없다. 사람이 정하기 전에는 말랑한 주형은 기울기 없이 만들고(묻는 자리로 남는다), 딱딱한 레진의 속심 있는 틀은 만들지 않는다. 기울기를 네가 지어내지 않는다. 사용자가 재료 설명서나 해 본 사람에게서 값을 받아 오면 부위의 mold.draftDeg에 넣는다. 틀 벽 여유는 mold.marginMm(기본 10mm)이다.
   - 전개도(pp_sheet·plastic_form): 1:1 SVG와 A4 여러 장짜리 PDF. 부위의 unfold로 모양을 고른다: style은 box(각진 상자)·rounded_box(모서리가 둥근 상자, cornerRadiusMm이 꼭 필요하다)·wrap(둥글게 감는 통)·band(바닥·뚜껑 없는 띠), lid는 attached(붙은 뚜껑)·separate(따로 떨어진 뚜껑)·none. 정하지 않으면 도형에서 고른다(상자는 box, 원기둥은 wrap). 얇은 시트(pp_sheet)는 점선을 칼등으로 금 긋고 접고 날개에 테이프를 붙인다. 두꺼운 판(plastic_form)은 접는 자리에 판 두께만큼의 홈 띠가 그려지고, 날개 없이 맞대어 붙이며, 둥근 곳은 열풍기로 굽힌다. 두 경우의 안내를 섞지 않는다. 구멍(단추·화면·케이블)은 완성품 형태의 겉 기능(features)에서 온다.
   - 속 빈 두 쪽 껍데기(print_fdm·print_resin·print_flex): 부위가 공·원뿔을 가리키거나 split(axis, atMm)을 정하면 속을 비우고 둘로 가른 STL 두 개를 낸다. 끼움 여유가 있으면 맞춤 턱이 붙는다. 캐릭터 몸통을 상자·원기둥·공으로 만들었다면 이 길이다.
   - 값이 빠져 못 만든 파일은 부위의 outputs에 todo로 남고 이유가 적힌다. 사용자에게 그 값을 묻는다.
   - 이 파일들은 실제로 뽑거나 부어 확인한 것이 아니다. "그대로 뽑으면 됩니다"라고 말하지 않고, 작은 시험 조각을 먼저 권한다.
`;
