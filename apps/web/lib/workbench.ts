import { currentMockup } from "./shape/current";
import type { BuildPlan, LocalProject } from "./project-types";
import { hasParts, partsHtml } from "./parts-list";
import { moduleLineKRW } from "./plan-cost";
import { costLabel, costSplit, handsOnLabel, projectNumbers, type ProjectNumbers } from "./project-numbers";
import { assemblyDocSteps } from "./build-guide/computer";
import { housingFiles, housingMarkdown } from "./housing";
import { provisionalReasons, stickerHtml } from "./provisional";
import { contractHeader, contractMarkdown, pairContractMarkdown, contractTs } from "./contract";
import { workflowFor } from "./workflow";
import { FINISH_ROUTES } from "./tools/finish-labels";
import { housingParts, mockupCadQuery, mockupScad } from "./mockup-export";
import { qaMarkdown } from "./qa-markdown";
import { scopeMarkdown } from "./scope-markdown";
import { unitFiles } from "./units-linux";
import { hasUnits, partnerName, unitsOf } from "./units";
import { fabricationBlockers, housingDecideMarkdown } from "./housing-fit";
import { attributionText, referenceMarkdown } from "./reference-build/core";
import { generatedCredit } from "./shape3d";
import { uploadsMarkdown } from "./uploads/markdown";
import { bodyItems, wholeByShape } from "./body/plan";
import { formatName, sizeOf, unchecked } from "./uploads/types";
import { DOC_ITEM_ID, designDocMarkdown, hasDesignData } from "./design-doc";
import { CONCEPT_ITEM_ID, conceptMarkdown } from "./concept";

export type WorkbenchItem = {
  id: string;
  filename: string;
  /** 탭에 보일 짧은 이름. 파일명은 내려받을 때 프로젝트를 알아볼 수 있게 길지만,
      화면의 탭 줄에서는 프로젝트 이름이 탭마다 되풀이돼 정작 무슨 파일인지가 잘린다. */
  label: string;
  kind: "design" | "concept" | "scope" | "reference" | "uploads" | "files" | "mockup" | "finish" | "product" | "assembly" | "housing" | "power" | "tests" | "qa" | "safety" | "contract" | "device" | "plan" | "circuit" | "cad" | "firmware" | "file" | "bom" | "tasks" | "record" | "code";
  mimeType: string;
  content: string;
  /** 내려받을 때 서버가 만들어 내는 파일(출력용 STL). content에는 바뀜을 알아보는 원본만 든다 */
  generate?: { kind: "body-piece"; pieceId: string } | { kind: "mockup-stl"; partId: string } | { kind: "housing-solid"; regionId: string; piece: string } | { kind: "unfold"; regionId: string; format: "svg" | "pdf" };
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

const won = (value: number | null | undefined) => value == null ? "가격 미정" : `${value.toLocaleString("ko-KR")}원`;
const BOARD: Record<string, string> = { arduino: "아두이노", raspberry_pi: "라즈베리파이", pico: "라즈베리파이 피코", esp32: "ESP32", nuboard: "Nu보드", nu40: "누코드 NU40 DK", nu87: "누코드 NU87 Tiny DK", other: "기타" };
const CONNECTION: Record<string, string> = { solder: "납땜", qwiic: "Qwiic", grove: "Grove", breadboard: "브레드보드·점퍼선 (연습)", perfboard: "퍼프보드 납땜 (실사용)", pcb: "PCB/PCBA (소형화·양산)", socket: "소켓·끼우기", mixed: "혼합" };
const VERDICT: Record<BuildPlan["cost"]["verdict"], string> = { within: "예산 안", tight: "예산 빠듯함", over: "예산 초과", unknown: "예산 미정" };

function planDocument(name: string, plan: BuildPlan, numbers: ProjectNumbers, sticker = ""): string {
  const e = escapeHtml;
  const rows = plan.modules.map(m => `<tr><td><b>${e(m.function)}</b></td><td>${e(m.part)}${(m.qty ?? 1) > 1 ? ` × ${m.qty}개` : ""}<p>${e(m.why)}</p></td><td>${e(m.connection)}</td><td>${e(m.whereToBuy)}<p class="k">검색어: ${e(m.searchKeyword)}</p></td><td class="n">${e(won(moduleLineKRW(m)))}${(m.qty ?? 1) > 1 && m.estPriceKRW != null ? `<p>한 개 ${e(won(m.estPriceKRW))}</p>` : ""}</td><td>${e(m.difficulty)}</td></tr>`).join("");
  // 예산과 견주는 것은 살 것(가진 부품을 뺀 것)이다. 예전 설계도에는 toBuyKRW가 없어 전체로 견준다
  // 살 것의 합계는 다른 화면과 같은 곳에서 읽는다(lib/project-numbers.ts)
  const buy = numbers.cost?.knownKRW ?? plan.cost.toBuyKRW ?? plan.cost.totalKRW;
  const gap = (plan.cost.ownedKRW ? ` · 가지고 계신 것 ${e(won(plan.cost.ownedKRW))}은 뺐어요` : "") + (plan.cost.budgetKRW == null ? "" : ` · 예산 ${e(won(plan.cost.budgetKRW))} 대비 ${buy - plan.cost.budgetKRW >= 0 ? "+" : ""}${e((buy - plan.cost.budgetKRW).toLocaleString("ko-KR"))}원`);
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${e(name)} · 설계도</title><style>body{font:14px/1.75 system-ui,"Noto Sans KR",sans-serif;padding:20px;color:#1f1f1f;max-width:960px}h1{font-size:20px}h2{font-size:15px;margin-top:28px;border-bottom:1px solid #d8dcdb;padding-bottom:6px}table{border-collapse:collapse;width:100%;font-size:13px}td,th{border:1px solid #d8dcdb;padding:8px;text-align:left;vertical-align:top}th{background:#e5f3ee}td p{margin:4px 0 0;color:#5f6b66;font-size:12px}.k{color:#327b6d}.n{white-space:nowrap}.pill{display:inline-block;background:#e5f3ee;border-radius:5px;padding:2px 8px;font-size:12px;margin-right:6px}.warn{background:#f8edce}.bad{background:#f9e0dd}ol li{margin-bottom:12px}.box{background:#f4f7f5;border:1px solid #d8dcdb;border-radius:8px;padding:12px}</style>
<h1>${e(name)} · 대장의 설계도</h1>${sticker}<p><span class="pill">${plan.track === "software" ? "A · 소프트웨어" : plan.track === "both" ? "A+B · 소프트웨어+하드웨어" : "B · 하드웨어"}</span><span class="pill">${e(BOARD[plan.board.choice] ?? plan.board.choice)} · ${e(plan.board.model)}</span><span class="pill">${e(CONNECTION[plan.connection.method] ?? plan.connection.method)}</span></p><p>${e(plan.summary)}</p>
<h2>(1) 뇌·메인 보드</h2><p><b>${e(plan.board.model)}</b> — ${e(plan.board.why)}</p><p>다른 후보: ${e(plan.board.alternatives)}</p>
<h2>(2) 연결 방식</h2><p><b>${e(CONNECTION[plan.connection.method] ?? plan.connection.method)}</b> — ${e(plan.connection.why)}</p>
<h2>(3) 기능별 부품 · 어디서 어떻게</h2><table><tr><th>기능</th><th>부품 · 왜</th><th>연결</th><th>어디서</th><th>예상 금액</th><th>난이도</th></tr>${rows}</table>
<p class="box"><b>살 것 ${e(costLabel(numbers) ?? won(plan.cost.toBuyKRW ?? plan.cost.totalKRW))}</b>${costSplit(numbers) ? ` (${e(costSplit(numbers))})` : ""}${gap} <span class="pill ${plan.cost.verdict === "over" ? "bad" : plan.cost.verdict === "tight" ? "warn" : ""}">${VERDICT[plan.cost.verdict]}</span><br>가격은 확인 시점 기준이며 배송비·예비 부품은 별도예요.${plan.cost.options.length ? `<br><b>병목을 푸는 방법</b><br>${plan.cost.options.map(o => `· ${e(o)}`).join("<br>")}` : ""}${plan.cost.marginNote ? `<br><b>판매 마진</b> ${e(plan.cost.marginNote)}` : ""}</p>
${plan.cost.receipt?.length ? `<h2>최소 비용 영수증</h2><table><tr><th>무엇</th><th>왜 있어야 하나 / 바꾸면</th><th>얼마</th></tr>${plan.cost.receipt.map(l => `<tr><td><b>${e(l.item)}</b>${l.owned ? `<p>${l.owned === "card" ? "가지고 있어요 · 0원" : "가진 것 같아요 · 값 확인"}</p>` : ""}</td><td>${e(l.why)}${l.swap ? `<p>바꿀 수 있어요: ${e(l.swap.to)} · −${e(l.swap.saveKRW.toLocaleString("ko-KR"))}원 · 대신 ${e(l.swap.lose)}</p>` : ""}${l.required ? "" : "<p>꼭은 아니에요</p>"}</td><td class="n">${e(won(l.amountKRW))}</td></tr>`).join("")}</table>` : ""}
${plan.setupItems?.length ? `<h2>도구 · 처음 한 번 드는 것</h2><ul>${plan.setupItems.map(i => `<li><b>${e(i.item)}</b> ${e(won(i.estPriceKRW))} — ${e(i.why)}</li>`).join("")}</ul>` : ""}
${plan.timeline ? `<h2>기간</h2><p class="box">전체 기간 <b>약 ${plan.timeline.totalWeeks}주</b>(배송·기다림 포함)${handsOnLabel(numbers) ? ` · 조립 ${handsOnLabel(numbers)}` : ""}${plan.timeline.targetWeeks != null ? ` / 원하는 기간 ${plan.timeline.targetWeeks}주` : ""} <span class="pill ${plan.timeline.feasibility === "unlikely" ? "bad" : plan.timeline.feasibility === "stretch" ? "warn" : ""}">${{ likely: "가능", stretch: "빠듯함", unlikely: "달성 어려움", unknown: "목표 기간 미정" }[plan.timeline.feasibility]}</span><br>${e(plan.timeline.reason)}</p><ul>${plan.timeline.stages.map(s => `<li>${e(s.title)} — ${s.weeks}주</li>`).join("")}</ul>` : ""}
${plan.units?.length ? `<h2>이 물건을 이루는 덩어리</h2><ul>${plan.units.map(u => `<li><b>${e(u.name)}</b> × ${u.count}개: ${e(u.role)} <span class="k">→ ${e(u.link)}</span></li>`).join("")}</ul>` : ""}
<h2>전체 구조</h2><ul>${plan.structure.map(s => `<li><b>${e(s.name)}</b>: ${e(s.role)} <span class="k">→ ${e(s.connectsTo)}</span></li>`).join("")}</ul>
${plan.prerequisites.length ? `<h2>먼저 익힐 것</h2><ol>${plan.prerequisites.map(p => `<li><b>${e(p.skill)}</b> (${e(p.timeEstimate)})<br>${e(p.why)}<br><span class="k">연습: ${e(p.practice)}</span></li>`).join("")}</ol>` : ""}
<h2>단계별 구현</h2><ol>${plan.stages.map(s => `<li><b>${e(s.title)}</b><br>목표: ${e(s.goal)}<br>배우는 것: ${e(s.learn)}<br>연습: ${e(s.practice)}<br>완료 기준: ${e(s.doneWhen)}${s.parts.length ? `<br><span class="k">부품: ${e(s.parts.join(", "))}</span>` : ""}</li>`).join("")}</ol>
<h2>외형 제작</h2><p>${plan.fabrication.needs3DPrint ? "3D 출력이 필요해요. " : ""}${e(plan.fabrication.plan)}</p>
${plan.risks.length ? `<h2>위험과 확인할 것</h2><ul>${plan.risks.map(r => `<li>${e(r)}</li>`).join("")}</ul>` : ""}
<p style="color:#757c7a;font-size:12px">${e(plan.updatedAt.slice(0, 16).replace("T", " "))} 저장 · 부품 구매 전 모델·가격·재고를 다시 확인해주세요.</p></html>`;
}

// Both the viewer and download route use these same documents, including old projects.
// files: 탭에는 안 보이고 내려받기로만 쓰는 파일(하우징 STL·전개도 등)까지 포함할지
export function workbenchItems(project: LocalProject | null, opts: { files?: boolean } = {}): WorkbenchItem[] {
  if (!project) return [];
  const workflow = workflowFor(project);
  const stem = project.name.replace(/[\\/:*?"<>|\r\n]/g, "-").slice(0, 80) || "project";
  // label은 마지막에 한 번에 붙인다(파일명에서 깎아낸다).
  type Draft = Omit<WorkbenchItem, "label">;
  const items: Draft[] = [];
  // 출력·제작으로 넘어가는 문: 형태가 임시(부품만)이거나 '다시 확인 필요'가 남아 있으면 제작 파일(STL·전개도·재단·출력용 CAD)을 내놓지 않는다
  const gateOpen = fabricationBlockers(project).length === 0;
  // 설계 정리: 저장된 설계가 하나라도 있으면 맨 앞에 놓인다. 대화 옆에서 제자리에서 바뀌는 문서 한 장이다. lib/design-doc.ts
  if (hasDesignData(project)) items.push({ id: DOC_ITEM_ID, filename: `${stem}-설계 정리.md`, kind: "design", mimeType: "text/markdown; charset=utf-8", content: designDocMarkdown(project) });
  if (project.concepts?.length) items.push({ id: CONCEPT_ITEM_ID, filename: `${stem}-스케치.md`, kind: "concept", mimeType: "text/markdown; charset=utf-8", content: `${conceptMarkdown(project.name, project.concepts)}\n<!-- ${project.concepts.map((c) => `${c.id}@${c.createdAt}`).join(" ")} -->\n` });
  const mockup = currentMockup(project);
  if (mockup) items.push({ id: "document:mockup", filename: `${stem}-정밀목업.json`, kind: "mockup", mimeType: "application/json; charset=utf-8", content: JSON.stringify(mockup, null, 2) });
  if (opts.files && gateOpen) for (const f of bodyItems(project)) items.push({ ...f, kind: "file" });
  if (mockup && opts.files && gateOpen && !wholeByShape(project) && housingParts(mockup).length) {
    const spec = mockup;
    for (const part of housingParts(spec)) items.push({ id: `mockup:${part.id}:stl`, filename: `${stem}-${part.name}-출력용.stl`, kind: "file", mimeType: "model/stl", content: JSON.stringify({ solids: part.solids, cuts: part.cuts ?? [] }), generate: { kind: "mockup-stl", partId: part.id } });
    items.push({ id: "mockup:scad", filename: `${stem}-하우징.scad`, kind: "file", mimeType: "text/plain; charset=utf-8", content: mockupScad(spec) }, { id: "mockup:cadquery", filename: `${stem}-하우징-cadquery.py`, kind: "file", mimeType: "text/plain; charset=utf-8", content: mockupCadQuery(spec) });
  }
  if (project.designFinish) {
    const f = project.designFinish;
    const routes = f.routes.map((r, i) => [`### ${i + 1}. ${FINISH_ROUTES[r.route]}${i === 0 ? " (추천)" : ""}${f.chosen === r.route ? " ← 고른 길" : ""}`, r.why, ...(r.tool ? [`- 도구: ${r.tool}`] : []), ...(r.costKRW != null ? [`- 비용: 약 ${r.costKRW.toLocaleString("ko-KR")}원`] : []), ...(r.time ? [`- 시간: ${r.time}`] : []), "", ...r.steps.map((step, k) => `${k + 1}. ${step}`)].join("\n")).join("\n\n");
    items.push({ id: "document:finish", filename: `${stem}-디자인마무리.md`, kind: "finish", mimeType: "text/markdown; charset=utf-8", content: `# ${project.name} · 디자인 마무리\n\n## 초안\n${f.draft}\n\n## 사람 손이 필요한 곳\n${f.limits.map((l) => `- **${l.what}**: ${l.why}`).join("\n")}\n\n## 마무리할 길\n${routes}${f.brief ? `\n\n## 의뢰서\n${f.brief}` : ""}\n` });
  }
  if (project.productForm) items.push({ id: "document:product", filename: `${stem}-완성품.json`, kind: "product", mimeType: "application/json; charset=utf-8", content: JSON.stringify(project.productForm, null, 2) });
  if (project.assembly) {
    const g = project.assembly;
    const same = assemblyDocSteps(project);
    items.push({ id: "document:assembly", filename: `${stem}-조립가이드.md`, kind: "assembly", mimeType: "text/markdown; charset=utf-8", content: same ? `# ${project.name} · 조립 순서\n\n만들기 탭과 같은 ${same.length}단계예요.\n\n${same.map((x, i) => `## ${i + 1}. ${x.title}\n\n${x.action}\n\n다 된 모습: ${x.doneLook}`).join("\n\n")}` : `# ${project.name} · 조립 가이드\n\n${g.stage} · ${g.base.name} (${g.base.width}×${g.base.height}mm)\n\n${g.steps.map((s, i) => `## ${i + 1}. ${s.title}\n\n${s.action}\n\n${s.wires.map(w => `- ${w.from} → ${w.to}${w.label ? ` (${w.label})` : ""}`).join("\n")}\n\n확인: ${s.check}\n\n${s.cards.map(c => `> ⚠ ${c.symptom}\n> 확인: ${c.check}\n> 정상: ${c.expected}\n> 아니면: ${c.ifNot}`).join("\n\n")}`).join("\n\n")}\n` });
  }
  if (project.housing && project.productForm) {
    items.push({ id: "document:housing", filename: `${stem}-하우징.md`, kind: "housing", mimeType: "text/markdown; charset=utf-8", content: `${housingMarkdown(project)}\n${housingDecideMarkdown(project)}` });
    if (opts.files && gateOpen) for (const f of housingFiles(project)) items.push({ id: f.id, filename: f.filename, kind: "file", mimeType: f.mimeType, content: f.content, ...(f.generate ? { generate: f.generate } : {}) });
  }
  if (project.power) { const r = project.power.result; items.push({ id: "document:power", filename: `${stem}-전원.md`, kind: "power", mimeType: "text/markdown; charset=utf-8", content: `# ${project.name} · 전원\n\n평균 ${r.avgCurrentMa}mA · 최대 ${r.peakCurrentMa}mA${r.hours != null ? ` · 약 ${r.hours}시간` : ""}${r.estimated ? " (추정)" : ""}\n\n${project.power.modes.map((m) => `- ${m.name} ${m.dutyPct}%: ${m.loads.map((l) => `${l.ref} ${l.currentMa}mA`).join(", ")}`).join("\n")}\n${r.rails?.length ? `\n## 갈래마다 전류 한도\n${r.rails.map((x) => `- [${x.verdict === "ok" ? "한도 안" : x.verdict === "over" ? "한도 넘음" : "확인하지 못함"}] ${x.text}`).join("\n")}\n` : ""}${r.railWarnings.map((w) => `\n> ⚠ ${w}`).join("")}\n` }); }
  const pairs = (project.unitContracts ?? []).filter((c) => c.between);
  if (project.dataContract || pairs.length) {
    const nameOf = (id: string) => partnerName(project.build?.blueprint, id);
    items.push({ id: "document:contract", filename: `${stem}-데이터약속.md`, kind: "contract", mimeType: "text/markdown; charset=utf-8", content: [...(project.dataContract ? [contractMarkdown(project.dataContract, project)] : [`# ${project.name} · 데이터 약속\n`]), ...pairs.map((c) => pairContractMarkdown(c, [nameOf(c.between![0]), nameOf(c.between![1])]))].join("\n") });
  }
  if (project.dataContract) {
    if (opts.files) items.push({ id: "contract:h", filename: "contract.h", kind: "file", mimeType: "text/plain; charset=utf-8", content: contractHeader(project.dataContract, project) }, { id: "contract:ts", filename: "contract.ts", kind: "file", mimeType: "text/plain; charset=utf-8", content: contractTs(project.dataContract) });
  }
  // 코드 작업 공간(달그락 안에서 코드 쓰기). 파일 내용은 따로 저장돼 있고(lib/code-space), 여기에는 요약만 둔다. 화면은 app/code-view.tsx
  if (project.codeSpace || project.build || project.dataContract || project.buildPlan) {
    const c = project.codeSpace;
    items.push({ id: "document:code", filename: `${stem}-코드.md`, kind: "code", mimeType: "text/markdown; charset=utf-8", content: `# ${project.name} · 코드\n\n${c ? `파일 ${c.files}개 · ${Math.round(c.bytes / 1000)}KB${c.firmware.main ? ` · 펌웨어 ${c.firmware.main}${c.firmware.version ? ` v${c.firmware.version}` : ""}` : ""}\n\n코드 화면의 '묶음 내려받기'로 모든 파일을 zip으로 받을 수 있어요.` : "아직 코드 작업 공간이 없어요. 코드 화면에서 만들 수 있어요."}\n` });
  }
  // 기기 데이터(app/device-view.tsx): 만든 기기의 알림·들어오는 값·필기. 설계가 하나라도 생긴 프로젝트에 보인다
  if (items.length || project.dataContract || project.buildPlan || project.build || project.penPages?.length) items.push({ id: "document:device", filename: `${stem}-기기 데이터.md`, kind: "device", mimeType: "text/markdown; charset=utf-8", content: `# ${project.name} · 기기 데이터\n\n만든 기기가 달그락의 알림을 받고, 데이터 약속에 맞는 값을 보내는 길이에요. 경로·형식·제한은 docs/DEVICE-API.md 와 달그락 도구 device_api_guide 에 있어요.\n\n- 데이터 약속: ${project.dataContract ? `${project.dataContract.messages.length}개 메시지` : "아직 없어요"}\n- 저장한 필기 쪽: ${project.penPages?.length ?? 0}쪽\n` });
  if (project.testPlan) items.push({ id: "document:tests", filename: `${stem}-테스트.md`, kind: "tests", mimeType: "text/markdown; charset=utf-8", content: `# ${project.name} · 테스트 계획\n\n${project.testPlan.cases.map((c) => `## ${c.stage}단계 · ${c.title}\n\n- 준비: ${c.setup}\n- 할 일: ${c.do}\n- 기대: ${[c.expect.serial?.join(" / "), c.expect.observe, c.expect.measure ? `${c.expect.measure.what} ${c.expect.measure.min}~${c.expect.measure.max}${c.expect.measure.unit}` : ""].filter(Boolean).join(" · ")}${c.result ? `\n- 결과: ${c.result.status} — ${c.result.evidence}` : ""}`).join("\n\n")}\n` });
  // 제작 후 써 보기 기록(app/qa-view.tsx). 대장간에 들어오면 늘 있다
  if (workflow.phase === "workshop" || project.qa || project.release) items.push({ id: "document:qa", filename: `${stem}-써 보기 기록.md`, kind: "qa", mimeType: "text/markdown; charset=utf-8", content: qaMarkdown(project) });
  if (project.safety) items.push({ id: "document:safety", filename: `${stem}-안전.md`, kind: "safety", mimeType: "text/markdown; charset=utf-8", content: `# ${project.name} · 안전 검토\n\n${project.safety.items.map((i) => `- [${i.status === "ok" || i.ackAt ? "x" : " "}] (${i.status}) ${i.topic}: ${i.text}${i.required ? " · 필수" : ""}`).join("\n")}\n` });
  // 첫 대화: 급 안내·기능 블록·참고 링크·영수증. 무엇이든 하나라도 있으면 보인다
  if (project.scope || project.references?.length || project.researchBriefs?.length || project.buildPlan?.cost.receipt?.length) items.push({ id: "document:scope", filename: `${stem}-첫대화.md`, kind: "scope", mimeType: "text/markdown; charset=utf-8", content: scopeMarkdown(project) });
  // 그대로 만들기: 원작과 출처(라이선스·들여온 것·사람이 고른 것·달라진 곳). lib/reference-build
  // 그림에서 만든 외형(lib/shape3d.ts)이 있으면 원작이 없어도 이 자리가 생긴다: 무엇으로 만들었는지와 확인하지 못한 라이선스
  const generated = (project.uploads ?? []).filter((u) => u.origin);
  const generatedPart = generated.length ? ["## 그림에서 만든 외형", "", ...generated.flatMap((u) => [generatedCredit(u.name, u.origin!), ""])].join("\n") : "";
  if (project.referenceBuild || generated.length) items.push({ id: "document:reference", filename: `${stem}-원작과출처.md`, kind: "reference", mimeType: "text/markdown; charset=utf-8", content: project.referenceBuild ? [referenceMarkdown(project), generatedPart].filter(Boolean).join("\n\n") : `# ${project.name} · 원작과 출처\n\n${generatedPart}` });
  // 사람이 올린 외형 파일. 올린 것이 없어도 형태나 하우징을 다루기 시작했으면 올릴 자리를 보여 준다
  if (project.uploads?.length || project.referenceBuild || project.productForm || project.housing) items.push({ id: "document:uploads", filename: `${stem}-외형파일.md`, kind: "uploads", mimeType: "text/markdown; charset=utf-8", content: uploadsMarkdown(project) });
  // 달그락이 만들어 넘긴 파일(put_project_file)과 사람이 올린 외형 파일을 한자리에서 내려받는다 (app/hand-files-view.tsx)
  if (project.uploads?.length) items.push({ id: "document:files", filename: `${stem}-파일.md`, kind: "files", mimeType: "text/markdown; charset=utf-8", content: `# ${project.name} · 파일\n\n${project.uploads.map((u) => `- ${u.name} · ${formatName(u)} · ${sizeOf(u.bytes)}${u.what ? ` · ${u.what}` : ""}${unchecked(u) ? " · 검사하지 않음" : ""}`).join("\n")}\n` });
  if (project.buildPlan) items.push(...[{ id: "document:plan", filename: `${stem}-설계도.html`, kind: "plan", mimeType: "text/html; charset=utf-8", content: planDocument(project.name, project.buildPlan, projectNumbers(project), stickerHtml(provisionalReasons(project))) }] as Draft[]);
  items.push(...(project.build?.artifacts ?? [])
    .filter(a => a.kind !== "cad" || (Boolean(workflow.circuitApprovedAt) && gateOpen && !wholeByShape(project)))
    .map(a => ({ id: `artifact:${a.id}`, filename: a.filename, kind: a.kind, mimeType: a.mimeType, content: a.content })));
  // 장치별 파일: 리눅스 장치의 설정 묶음(운영체제 준비·첫 설정 스크립트·자동 실행 서비스·원격 접속 점검표·프로그램 시작 코드)과 장치 쌍의 데이터 약속 코드. lib/units-linux.ts
  for (const f of unitFiles(project)) items.push({ id: f.id, filename: f.filename, kind: "file", mimeType: f.mimeType, content: f.content });
  for (const file of project.workspaceFiles ?? []) {
    items.push({ id: `file:${file.id}`, filename: file.filename, kind: "file", mimeType: /\.html?$/i.test(file.filename) ? "text/html; charset=utf-8" : "text/plain; charset=utf-8", content: file.content });
  }
  // 부품목록: 회로가 생기기 전에도 설계도의 부품 줄과 찾아 둔 구매처로 만든다 (lib/parts-list.ts, 화면은 app/parts-view.tsx)
  if (hasParts(project)) items.push({ id: "document:bom", filename: `${stem}-부품목록.html`, kind: "bom", mimeType: "text/html; charset=utf-8", content: partsHtml(project) });
  if (project.tasks.length) {
    items.push({ id: "document:tasks", filename: `${stem}-작업목록.md`, kind: "tasks", mimeType: "text/markdown; charset=utf-8", content: `# ${project.name} · 작업목록\n\n${project.tasks.map(t => `- [${t.status === "completed" || t.status === "checked" ? "x" : t.status === "skipped" ? "-" : " "}] ${t.title}${t.status === "checked" ? " (확인만)" : t.status === "skipped" ? ` (건너뜀${t.skipNote ? `: ${t.skipNote}` : ""})` : ""}\n  ${t.plain}`).join("\n\n")}\n` });
  }
  if (workflow.sharedUpdates.length) {
    items.push({ id: "document:record", filename: `${stem}-팀기록.md`, kind: "record", mimeType: "text/markdown; charset=utf-8", content: `# ${project.name} · 팀 기록\n\n${workflow.sharedUpdates.map(u => `## ${u.agent} · ${u.createdAt}\n\n${u.text}`).join("\n\n")}\n` });
  }
  // 파일명 앞의 프로젝트 이름과 확장자를 떼면 "부품목록"만 남는다.
  // 서버가 만든 회로·펌웨어·3D 파일은 영어 파일명이라, 하드웨어를 모르는 사람에게는 화면 제목으로 쓰지 않는다(내려받는 이름은 그대로)
  const FRIENDLY: Record<string, string> = { "circuit-plan.md": "회로", "dalgeurak_firmware.ino": "펌웨어(보드에 올릴 프로그램)", "main.py": "펌웨어(보드에 올릴 프로그램)", "enclosure-mockup.scad": "3D 외형(치수 기반)" };
  const shortLabel = (filename: string) => FRIENDLY[filename] ?? (filename.startsWith(`${stem}-`) ? filename.slice(stem.length + 1).replace(/\.[a-z0-9]+$/i, "") : filename);
  // 원작을 그대로 따라 만든 프로젝트는 내려받는 문서마다 출처 표시를 자동으로 넣는다(사람이 따로 챙기지 않아도 되게)
  // 그림에서 만든 외형이 있으면 그 출처(만든 도구·라이선스·확인하지 못한 라이선스)도 함께 넣는다 (lib/shape3d.ts)
  const credit = [project.referenceBuild ? attributionText(project.referenceBuild) : "", ...(project.uploads ?? []).filter((u) => u.origin).map((u) => generatedCredit(u.name, u.origin!))].filter(Boolean).join("\n\n");
  const DOCS = new Set(["document:scope", "document:assembly", "document:housing", "document:plan", "document:bom", "document:uploads", "document:qa"]);
  const withCredit = (item: Draft): Draft => {
    if (!credit || !DOCS.has(item.id)) return item;
    if (item.mimeType.startsWith("text/markdown")) return { ...item, content: `${item.content}\n\n---\n\n## 출처 표시\n\n${credit}\n` };
    if (item.mimeType.startsWith("text/html")) return { ...item, content: `${item.content.replace(/<\/html>\s*$/, "")}<h2>출처 표시</h2><pre style="white-space:pre-wrap;font:inherit">${escapeHtml(credit)}</pre></html>` };
    return item;
  };
  // 장치가 여럿이면 탭 이름에 어느 장치의 것인지 붙인다("모터 보드 · 펌웨어")
  const unitName = new Map(unitsOf(project.build?.blueprint).map((u) => [u.id, u.name]));
  const unitLabel = new Map(unitFiles(project).map((f) => [f.id, `${f.unitName} · ${f.label}`]));
  if (hasUnits(project.build?.blueprint)) for (const a of project.build?.artifacts ?? []) if (a.unitId) unitLabel.set(`artifact:${a.id}`, `${unitName.get(a.unitId) ?? a.unitId} · ${/unit_config\./.test(a.filename) ? "한 대마다 다른 값" : "펌웨어(보드에 올릴 프로그램)"}`);
  return items.map(withCredit).map((item) => ({ ...item, label: unitLabel.get(item.id) ?? shortLabel(item.filename) }));
}

// 작업대의 파일 목록을 '무엇을 하려고 여는가'로 묶는다. 스무 개 가까운 파일이 만든 순서대로 한 줄로 늘어서면
// 사람이 자기가 볼 것(부품·할 일·조립·확인)을 설계 문서와 기록 사이에서 찾아야 한다.
export type ItemGroup = "mine" | "design" | "made" | "log";
export const ITEM_GROUP_LABEL: Record<ItemGroup, string> = { mine: "내가 보고 하는 것", design: "설계", made: "만든 파일", log: "기록" };
const GROUP_OF: Record<string, ItemGroup> = {
  bom: "mine", tasks: "mine", assembly: "mine", tests: "mine", qa: "mine", safety: "mine", uploads: "mine", files: "mine",
  design: "design", concept: "design", scope: "design", plan: "design", product: "design", housing: "design", mockup: "design", finish: "design", circuit: "design", cad: "design", power: "design", contract: "design", reference: "design",
  record: "log"
};
export const itemGroup = (item: Pick<WorkbenchItem, "kind">): ItemGroup => GROUP_OF[item.kind] ?? "made";
export function groupItems<T extends Pick<WorkbenchItem, "kind">>(items: T[]): Array<{ group: ItemGroup; label: string; items: T[] }> {
  return (["mine", "design", "made", "log"] as ItemGroup[]).map((group) => ({ group, label: ITEM_GROUP_LABEL[group], items: items.filter((item) => itemGroup(item) === group) })).filter((g) => g.items.length);
}

export function workbenchDownloadUrl(projectId: string, itemId: string) {
  return `/api/projects/${encodeURIComponent(projectId)}/workbench/${encodeURIComponent(itemId)}`;
}
