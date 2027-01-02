"use client";
import { housingTimeText, regionTimeText } from "../lib/housing-time";
import { useEffect, useState } from "react";
import type { HousingRegion, LocalProject, ProductForm } from "../lib/project-types";
import { printToleranceOf, solidFiles } from "../lib/housing-make";
import { bodyFiles } from "../lib/housing-body";
import type { RegionMakeSummary } from "../lib/housing-solid";
import { unfoldNet, UNFOLD_STYLE_LABEL } from "../lib/housing-unfold";
import { housingFiles } from "../lib/housing";
import { UNCHECKED, fabIcon, fabLabel, joinLabel, knownFab, purposeLabel } from "../lib/housing-words";
import { josa } from "../lib/josa";
import { joinTarget, plainText } from "../lib/plain-words";
import { isPrintService, printWay } from "../lib/print-way";
import { twoBodies } from "../lib/body/plan";
import { workbenchDownloadUrl } from "../lib/workbench";
import { fabricationBlockers, fabricationNext, readyMadeSteps, cutWork } from "../lib/housing-fit";
import { MockupView } from "./artifact-views";
import { isWearable, WEARABLE_NOTICE } from "../lib/scope";

// 하우징 부위별 제작 방식 (명세서 2차 v0.1 §6.5): 부위 색 지도 + 부위 카드 + 내려받을 파일
const REGION_COLORS = ["#e9a48c", "#9ed3cb", "#cdbdff", "#ffc48a", "#f7c1d4", "#b9d98a", "#a9c7f2", "#e6d17a", "#c7b8a6", "#8fd1e0"];
const FEASIBLE: Record<string, [string, string]> = { yes: ["pass", "직접 할 수 있어요"], needs_service: ["unknown", "대행·메이커스페이스"], no: ["fail", "어려워요"], unknown: ["unknown", "확인 필요"] };
const FILE_LABEL: Record<string, string> = { stl: "STL (3D 프린트)", dxf_unfold: "전개도 SVG (1:1 인쇄)", pdf_unfold: "전개도 PDF", svg_cut: "재단 SVG (레이저·칼)", mold_plan: "주형 계획", mold_stl: "틀 STL", shell_stl: "껍데기 STL" };
const SEVERITY = { blocked: ["fail", "꼭 고칠 것"], warning: ["unknown", "주의"], info: ["", "참고"] } as const;
const won = (n: number | null) => (n == null ? "확인 필요" : `${n.toLocaleString("ko-KR")}원`);

export function HousingView({ project }: { project: LocalProject }) {
  const h = project.housing!, form = project.productForm!;
  const colorOf = (i: number) => REGION_COLORS[i % REGION_COLORS.length];
  const tinted: ProductForm = { ...form, shape: form.shape.map((s, si) => { const ri = h.regions.findIndex((r) => r.shapeRefs.includes(si)); return { ...s, color: ri >= 0 ? colorOf(ri) : "#dddddd" }; }) };
  // 형태가 임시이거나 '다시 확인 필요'가 남아 있으면 제작 파일을 내놓지 않는다 (서버도 같은 이유로 막는다)
  const blocked = fabricationBlockers(project);
  const files = blocked.length ? [] : housingFiles(project);
  const holes = cutWork(project).holes;
  const env = h.environment, say = (t: string) => plainText(project, t), old = twoBodies(project), way = printWay(project);
  // 계획의 값은 출력을 맡길 때의 값이다. 직접 뽑기로 했으면 그 값이 든다고 말하지 않는다
  const serviceCost = (way === "own" || way === "makerspace") && !!project.buildPlan?.modules?.some((m) => isPrintService(m.part));
  // 틀·속 빈 껍데기는 서버가 만들어 본 결과(조각 크기, 메시 검사, 부을 양)를 따로 읽어 온다
  const wantsMake = files.some((f) => f.generate);
  const [made, setMade] = useState<{ regions: RegionMakeSummary[] } | { error: string } | null>(null);
  const stamp = wantsMake ? `${project.id}:${h.updatedAt}:${form.updatedAt}` : "";
  useEffect(() => {
    if (!stamp) { setMade(null); return; }
    let alive = true;
    setMade(null);
    fetch(`/api/projects/${project.id}/housing-files`).then(async (res) => { const body = await res.json().catch(() => ({})); if (alive) setMade(res.ok ? body : { error: body.error ?? "만들어 본 결과를 읽지 못했어요." }); }).catch(() => { if (alive) setMade({ error: "만들어 본 결과를 읽지 못했어요. 연결을 확인해 주세요." }); });
    return () => { alive = false; };
  }, [stamp, project.id]);
  return <div className="housing-view">
    <div className="artifact-title"><span className="pill">하우징</span><h3>부위별 제작 방식</h3></div>
    {old && <p className="notice" data-two-bodies>{old}</p>}
    <p>{say(h.summary)}</p>
    <MockupView projectId={project.id} blueprint={project.build?.blueprint ?? { title: project.name, board: "", supplyVoltage: 5, components: [], nets: [], enclosure: { widthMm: 60, depthMm: 40, heightMm: 30, wallMm: 2 }, firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: [] }} form={tinted} />
    <ul className="housing-legend">{h.regions.map((r, i) => <li key={r.id}><span style={{ background: colorOf(i) }} />{fabIcon(r.method)} {r.name} · {fabLabel(r.method)}</li>)}</ul>
    <p className="housing-meta">
      <span className="pill">{{ indoor: "실내", outdoor: "실외", both: "실내·실외" }[env.indoorOutdoor]}</span>
      {env.water !== "none" && <span className="pill unknown">물: {{ splash: "튀김", rain: "비", submerge: "잠김" }[env.water]}</span>}
      {env.skinContact && <span className="pill unknown">피부 접촉</span>}
      {env.childUse && <span className="pill unknown">아이 사용</span>}
      <span>{serviceCost ? "맡기면" : "합계"} {won(h.totals.costKRW)} · {housingTimeText(project)}{h.totals.partial ? " (일부 미정)" : ""}</span>
    </p>
    {isWearable(project) && <p className="notice wearable-notice">{WEARABLE_NOTICE}</p>}
    {blocked.length > 0 && <div className="hd-gate"><strong>제작 파일은 아직 받을 수 없어요</strong><ul>{blocked.map((b, k) => <li key={k}>{b}</li>)}</ul><p>{fabricationNext(project)}</p></div>}
    {h.assemblyOrder.length > 0 && <p className="muted">조립 순서: {h.assemblyOrder.map((id) => h.regions.find((r) => r.id === id)?.name ?? id).join(" → ")}</p>}
    {h.regions.map((r, i) => {
      const f = FEASIBLE[r.feasible];
      const mine = files.filter((x) => x.regionId === r.id);
      return <article className="housing-region" key={r.id} style={{ borderLeftColor: colorOf(i) }}>
        <header><b>{fabIcon(r.method)} {r.name}</b><span>{fabLabel(r.method)}</span><span className={`pill ${f[0]}`}>{f[1]}</span>{!knownFab(r.method) && <span className="pill unknown">{UNCHECKED}</span>}</header>
        <p>{say(r.role)}. <span className="muted">{say(r.why)}</span></p>
        <dl>
          <dt>재료</dt><dd>{r.material.name}{r.material.thicknessMm != null ? ` · ${r.material.thicknessMm}mm` : ""}{r.material.color ? ` · ${r.material.color}` : ""}{r.material.finish ? ` · ${r.material.finish}` : ""}</dd>
          <dt>결합</dt><dd>{r.join.length ? r.join.map((j) => `${josa(joinTarget(project, j.to), "과와")} ${joinLabel(j.method)} (${say(j.detail)})`).join(" / ") : "없음"}</dd>
          <dt>공차</dt><dd>{r.toleranceMm == null ? "확인 필요" : `${r.toleranceMm}mm`}</dd>
          {r.access && r.access.purpose !== "none" && <><dt>여는 곳</dt><dd>{purposeLabel(r.access.purpose)} · {say(r.access.how)}</dd></>}
          <dt>비용·시간</dt><dd>{serviceCost && r.costKRW && r.method.startsWith("print_") ? "맡기면 " : ""}{won(r.costKRW)} · {regionTimeText(project, r) ?? "?"}</dd>
        </dl>
        <ol>{r.process.map((p, k) => <li key={k}>{say(p)}</li>)}</ol>
        {r.method === "off_the_shelf" && holes.length > 0 && <details><summary>기성품 가공: 구멍 {holes.length}개 뚫는 순서 (서버 계산)</summary><ol>{readyMadeSteps(holes).map((x, k) => <li key={k}>{x}</li>)}</ol><p className="muted">칼·드릴을 쓸 때는 통을 바닥에 고정하고, 자르는 방향에 손을 두지 않아요. 안전 검토에 같은 항목이 있어요.</p></details>}
        {(mine.length > 0 || r.outputs.some((o) => o.url)) && <div className="housing-files">
          {mine.map((x) => <a key={x.id} href={workbenchDownloadUrl(project.id, x.id)} download={x.filename}>↓ {FILE_LABEL[x.kind] ?? x.filename}{x.label ? ` · ${x.label}` : ""}</a>)}
          {r.outputs.filter((o) => o.url).map((o, k) => o.kind === "upload" ? <a key={k} href={o.url} download>↓ 올린 파일 · {o.note}</a> : <a key={k} href={o.url} target="_blank" rel="noreferrer noopener">{o.kind === "buy_link" ? "구매 링크" : o.kind} {o.note}</a>)}
        </div>}
        {!blocked.length && <MakeNotes project={project} region={r} form={form} made={made} wants={mine.some((x) => x.generate)} />}
        {/* 말랑한 부위처럼 파일이 '그대로 맞는 것'이 아니거나 아직 못 만드는 파일은 숨기지 않고 적는다 */}
        {r.outputs.some((o) => o.status === "todo" || /참고용|아니에요/.test(o.note)) && <ul className="muted housing-file-notes">{r.outputs.filter((o) => o.status === "todo" || /참고용|아니에요/.test(o.note)).map((o, k) => <li key={k}>{o.status === "todo" ? "아직 없는 파일: " : "받은 파일에 대해: "}{o.note}</li>)}</ul>}
      </article>;
    })}
    {h.risks.length > 0 && <section className="housing-risks"><h4>확인할 것</h4><ul>{[...new Set(h.risks.map(say))].map((x, k) => <li key={k}>{x}</li>)}</ul></section>}
    <p className="muted">파일은 완성품 도형 기준이에요. 한 덩어리 STL은 상자·원기둥 부위가 위가 열린 껍데기, 나머지는 꽉 찬 외형이에요. 틀과 속 빈 두 쪽 껍데기, 전개도는 달그락이 실제로 뽑거나 부어 본 것이 아니에요. 작은 시험 조각을 먼저 만들고, 구멍 위치는 실제 부품을 대 보고 맞춰 주세요.</p>
  </div>;
}

/** 부위마다: 전개도의 모양과 안내, 틀·껍데기의 정할 값과 서버가 만들어 본 결과 */
function MakeNotes({ project, region: r, form, made, wants }: { project: LocalProject; region: HousingRegion; form: ProductForm; made: { regions: RegionMakeSummary[] } | { error: string } | null; wants: boolean }) {
  const unfold = r.method === "pp_sheet" || r.method === "plastic_form" ? unfoldNet(r, form) : null;
  const plan = bodyFiles(project, r.id) ? { blocked: null, questions: [], notes: [], files: [] } : solidFiles(r, form, printToleranceOf(project));
  const cast = r.method === "resin_cast" || r.method === "soft_cast";
  if (!unfold && !wants && !plan.blocked && !(cast && plan.questions.length)) return null;
  const sum = made && "regions" in made ? made.regions.find((x) => x.regionId === r.id) : undefined;
  return <div className="housing-make">
    {unfold?.net && <>
      <p><b>전개도</b> {UNFOLD_STYLE_LABEL[unfold.net.style]} · {unfold.net.thick ? "두꺼운 판" : "얇은 시트"} · 뚜껑 {{ attached: "붙어 있음", separate: "따로", none: "없음" }[unfold.net.lid]} · 그림 크기 {unfold.net.w.toFixed(0)} × {unfold.net.h.toFixed(0)}mm{unfold.net.holes.length ? ` · 구멍 ${unfold.net.holes.length}개` : ""}</p>
      <p className="muted">{unfold.net.thick ? "두꺼운 판은 칼금으로 접히지 않아요. 회색 띠 자리의 안쪽 면에 홈을 내거나 열풍기로 데워 굽혀요. 날개 없이 맞대어 붙여요." : "얇은 시트는 파란 점선을 칼등으로 금 긋고 접어요. 회색 날개에 양면테이프를 붙여요."} 인쇄는 배율 100%로 하고, 50mm 눈금을 자로 재서 확인해 주세요. PDF의 글자는 기호와 영어로만 나와요.</p>
    </>}
    {unfold?.ask && <p className="notice">전개도를 아직 만들지 못했어요. {unfold.ask}</p>}
    {plan.blocked && <p className="notice">{cast ? "틀" : "껍데기"} 파일을 아직 만들지 못했어요. {plan.blocked}</p>}
    {plan.questions.length > 0 && <div className="housing-ask"><b>사람이 정해야 하는 값</b><ul>{plan.questions.map((q, k) => <li key={k}>{q}</li>)}</ul></div>}
    {wants && plan.notes.length > 0 && <details><summary>알아 둘 것 {plan.notes.length}개</summary><ul>{plan.notes.map((q, k) => <li key={k}>{q}</li>)}</ul></details>}
    {wants && made === null && <p className="muted" role="status">서버가 파일을 만들어 보고 있어요…</p>}
    {wants && made && "error" in made && <p className="notice" role="alert">{made.error}</p>}
    {sum?.blocked && <p className="notice" role="alert">{sum.blocked}</p>}
    {sum?.cast && <p><b>부을 양</b> 약 {sum.cast.ml}ml ({sum.cast.hollow ? "속 빈 모양" : "꽉 찬 모양"}으로 잰 {(sum.cast.mm3 / 1000).toFixed(1)}ml에 여유 10%) · 틀을 뽑는 데 {(sum.cast.moldMm3 / 1000).toFixed(0)}cm³ · 붓는 구멍 {sum.cast.pourMm}mm · 공기 구멍 {sum.cast.ventMm}mm · 맞춤 핀 {sum.cast.pinMm == null ? "없음" : `${sum.cast.pinMm}mm`} · 빼기 기울기 {sum.cast.draftDeg}도</p>}
    {sum?.shell && <p><b>속 빈 두 쪽</b> 벽 {sum.shell.wallMm}mm · {{ x: "가로", y: "세로", z: "높이" }[sum.shell.axis as "x" | "y" | "z"]} 방향 {sum.shell.atMm}mm에서 갈라요 · 맞춤 턱 {sum.shell.lip ? "있음" : "없음"} · 빈 속 {(sum.shell.cavityMm3 / 1000).toFixed(1)}cm³{sum.shell.solidShapes.length ? ` · 작아서 속을 비우지 못한 도형: ${sum.shell.solidShapes.join(", ")}` : ""}</p>}
    {sum && sum.pieces.length > 0 && <ul className="housing-pieces">{sum.pieces.map((p) => {
      const bad = p.findings.filter((f) => f.severity !== "info");
      return <li key={p.id}><b>{p.label}</b> <span className="muted">{p.sizeMm.map((v) => v.toFixed(1)).join(" × ")}mm · {(p.volumeMm3 / 1000).toFixed(1)}cm³</span>
        {bad.length === 0 ? <span className="pill pass">메시 검사에서 문제 없음</span> : bad.map((f, k) => <span key={k} className="housing-finding"><span className={`pill ${SEVERITY[f.severity][0]}`}>{SEVERITY[f.severity][1]}</span> {f.message}{f.fix ? ` 고치는 방법: ${f.fix}` : ""}</span>)}
        {p.skipped.length > 0 && <details><summary>하지 못한 검사 {p.skipped.length}개</summary><ul>{p.skipped.map((x, k) => <li key={k}>{x}</li>)}</ul></details>}
      </li>;
    })}</ul>}
    {sum && sum.pieces.length > 0 && <p className="muted">메시 검사는 파일이 닫힌 덩어리인지, 출력 크기에 들어가는지 같은 것을 봐요. 실제로 뽑거나 부어 확인한 것은 아니에요.</p>}
  </div>;
}
