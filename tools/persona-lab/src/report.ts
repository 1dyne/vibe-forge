import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pressLabel } from "./ai";
import { LAB_ROOT, loadConfig, loadData, type LabConfig } from "./config";
import type { Persona, RubricCriterion, RunRecord, Scenario, Usage, UxFinding } from "./types";

// 기록 폴더의 실행들을 읽어 HTML 한 장으로 묶는다. 바깥 파일(글꼴·스크립트·그림 주소)을 부르지 않는다.

const esc = (text: unknown) => String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = (value: number) => Math.round(value).toLocaleString("ko-KR");
export const tokenText = (usage: Usage | null) => (usage ? num(usage.total) : "측정 못 함");
const costText = (usage: Usage | null) => (usage && usage.costUsd !== null ? `$${usage.costUsd.toFixed(2)}` : "측정 못 함");
const secText = (ms: number) => (ms >= 60_000 ? `${Math.floor(ms / 60_000)}분 ${Math.round((ms % 60_000) / 1000)}초` : `${(ms / 1000).toFixed(1)}초`);
const pathName = (p: string) => (p === "connector" ? "커넥터" : "연결 앱");

export function meanScore(record: RunRecord): number | null {
  const got = record.scores.filter((s) => s.score !== null).map((s) => s.score as number);
  return got.length ? got.reduce((a, b) => a + b, 0) / got.length : null;
}
const scoreCell = (score: number | null) => (score === null ? '<td class="na">-</td>' : `<td class="s${score}">${score}</td>`);
const meanText = (value: number | null) => (value === null ? "-" : value.toFixed(2));

export function loadRecords(outDir: string): RunRecord[] {
  const root = path.join(outDir, "runs");
  if (!existsSync(root)) return [];
  const records: RunRecord[] = [];
  for (const name of readdirSync(root).sort()) {
    const file = path.join(root, name, "record.json");
    if (!existsSync(file)) continue;
    try { records.push(JSON.parse(readFileSync(file, "utf8")) as RunRecord); } catch { /* 쓰다 만 기록은 건너뛴다 */ }
  }
  return records;
}

export type Pair = { scenarioId: string; personaId: string; connector: RunRecord; helper: RunRecord; gap: number };
/** 같은 시나리오·같은 인물을 두 길로 돌린 짝. 평균 점수 차이가 큰 것부터 */
export function pairs(records: RunRecord[]): Pair[] {
  const out: Pair[] = [];
  const byKey = new Map<string, RunRecord[]>();
  for (const r of records) { const key = `${r.scenarioId}|${r.personaId}|${r.rep}`; byKey.set(key, [...(byKey.get(key) ?? []), r]); }
  for (const list of byKey.values()) {
    const connector = list.find((r) => r.path === "connector"); const helper = list.find((r) => r.path === "helper");
    if (!connector || !helper) continue;
    const a = meanScore(connector); const b = meanScore(helper);
    out.push({ scenarioId: connector.scenarioId, personaId: connector.personaId, connector, helper, gap: a === null || b === null ? -1 : Math.abs(a - b) });
  }
  return out.sort((x, y) => y.gap - x.gap);
}

const SEVERITY_ORDER = { 높음: 0, 중간: 1, 낮음: 2 } as const;
export function groupUx(records: RunRecord[]): Array<{ screen: string; items: Array<UxFinding & { runId: string; personaId: string }> }> {
  const groups = new Map<string, Array<UxFinding & { runId: string; personaId: string }>>();
  for (const r of records) for (const f of r.ux) {
    const screen = f.screen.replace(/^작업물: .*/, "작업물").replace(/\(.*\)$/, "").trim() || "기타";
    groups.set(screen, [...(groups.get(screen) ?? []), { ...f, runId: r.id, personaId: r.personaId }]);
  }
  return [...groups.entries()].map(([screen, items]) => ({ screen, items: items.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]) })).sort((a, b) => b.items.length - a.items.length);
}

/** 설계 정리 글(마크다운)을 아주 단순한 HTML로. 제목·목록·굵은 글만 다룬다 */
export function miniMarkdown(text: string): string {
  const out: string[] = []; let list = false;
  const inline = (line: string) => esc(line).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const item = line.match(/^\s*[-*]\s+(.*)$/);
    if (item) { if (!list) { out.push("<ul>"); list = true; } out.push(`<li>${inline(item[1])}</li>`); continue; }
    if (list) { out.push("</ul>"); list = false; }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) out.push(`<h5>${inline(heading[2])}</h5>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  if (list) out.push("</ul>");
  return out.join("\n");
}

const CSS = `
:root{--bg:#fbfaf6;--fg:#1d1c1a;--muted:#6b675f;--line:#d9d4c7;--card:#fff;--accent:#1f6f5c;--bad:#b3261e;--warn:#8a5a00;--good:#1f6f5c}
@media (prefers-color-scheme:dark){:root{--bg:#171614;--fg:#ece9e1;--muted:#a39e92;--line:#3a372f;--card:#201f1c;--accent:#7ad0b8;--bad:#ff8a80;--warn:#f0c060;--good:#7ad0b8}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.6 system-ui,-apple-system,"Apple SD Gothic Neo","Noto Sans KR",sans-serif}
main{max-width:1180px;margin:0 auto;padding:24px 16px 80px}h1{font-size:26px;margin:0 0 4px}h2{font-size:20px;margin:40px 0 10px;border-top:2px solid var(--fg);padding-top:14px}h3{font-size:16px;margin:22px 0 8px}h4{font-size:15px;margin:16px 0 6px}h5{font-size:14px;margin:12px 0 4px}
p{margin:6px 0}.muted{color:var(--muted)}.warnbox{border:2px solid var(--bad);border-radius:10px;padding:10px 14px;margin:14px 0;background:var(--card)}
.tablewrap{overflow-x:auto;border:1px solid var(--line);border-radius:10px;background:var(--card)}table{border-collapse:collapse;width:100%;font-size:13.5px}th,td{padding:6px 8px;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}th{white-space:nowrap;background:var(--card);position:sticky;top:0}
td.s0{color:var(--bad);font-weight:700;text-align:center}td.s1{color:var(--warn);font-weight:700;text-align:center}td.s2{color:var(--good);font-weight:700;text-align:center}td.na{color:var(--muted);text-align:center}td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
details{border:1px solid var(--line);border-radius:10px;background:var(--card);margin:10px 0;padding:0 14px}details>summary{cursor:pointer;padding:10px 0;font-weight:600}details[open]>summary{border-bottom:1px solid var(--line);margin-bottom:10px}
.turn{border-left:3px solid var(--line);padding:2px 0 2px 12px;margin:12px 0}.who{font-weight:700}.user{color:var(--accent)}.bubble{white-space:pre-wrap;word-break:break-word;margin:2px 0 8px}.meta{font-size:12.5px;color:var(--muted)}
blockquote{margin:4px 0;padding:4px 10px;border-left:3px solid var(--accent);color:var(--fg);background:transparent;white-space:pre-wrap;word-break:break-word}
.shots{display:flex;flex-wrap:wrap;gap:10px}.shots figure{margin:0;max-width:260px}.shots img{max-width:100%;max-height:420px;border:1px solid var(--line);border-radius:6px;display:block}.shots figcaption{font-size:12px;color:var(--muted)}
.pill{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:0 8px;font-size:12px;margin-right:4px;white-space:nowrap}.sev-높음{border-color:var(--bad);color:var(--bad)}.sev-중간{border-color:var(--warn);color:var(--warn)}
ul{margin:6px 0;padding-left:20px}code{font-size:12.5px;background:rgba(127,127,127,.15);padding:0 4px;border-radius:4px}a{color:var(--accent)}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:14px}@media (max-width:760px){.cols{grid-template-columns:1fr}}
`;

export type ReportInput = { records: RunRecord[]; scenarios: Scenario[]; personas: Persona[]; rubric: RubricCriterion[]; categories: Record<string, string>; outDir: string; embedShots: number; decisions: string[]; generatedAt: string };

export function buildReport(input: ReportInput): string {
  const { records, rubric } = input;
  const scenario = (id: string) => input.scenarios.find((s) => s.id === id);
  const persona = (id: string) => input.personas.find((p) => p.id === id);
  const label = (r: RunRecord) => `${scenario(r.scenarioId)?.title ?? r.scenarioId} · ${persona(r.personaId)?.label ?? r.personaId} · ${pathName(r.path)}`;
  const anchor = (r: RunRecord) => `run-${r.id.replace(/[^A-Za-z0-9_-]/g, "-")}`;
  let embedLeft = input.embedShots;
  const image = (r: RunRecord, file: string, caption: string) => {
    const abs = path.join(input.outDir, "runs", r.id, file); const rel = `runs/${r.id}/${file}`;
    if (embedLeft > 0 && existsSync(abs)) { embedLeft -= 1; return `<figure><img alt="${esc(caption)}" src="data:image/jpeg;base64,${readFileSync(abs).toString("base64")}"><figcaption>${esc(caption)}</figcaption></figure>`; }
    return `<figure><figcaption><a href="${esc(rel)}">${esc(caption)}</a> (그림은 기록 폴더에 있어요)</figcaption></figure>`;
  };

  const anyMock = records.some((r) => r.ai === "mock"); const allMock = records.length > 0 && records.every((r) => r.ai === "mock");
  const chiefTotals = records.map((r) => r.tokens.chief).filter((u): u is Usage => !!u);
  const labTotals = records.map((r) => r.tokens.lab).filter((u): u is Usage => !!u);
  const sum = (list: Usage[], pick: (u: Usage) => number) => list.reduce((a, u) => a + pick(u), 0);

  const head = `<h1>달그락 페르소나 실험실 보고서</h1>
<p class="muted">만든 때 ${esc(input.generatedAt)} · 실행 ${records.length}개 (커넥터 ${records.filter((r) => r.path === "connector").length} · 연결 앱 ${records.filter((r) => r.path === "helper").length})</p>
${allMock ? '<div class="warnbox"><b>이 보고서의 실행은 모두 가짜 AI로 돌렸어요.</b> 실제 AI를 부르지 않았고, 점수와 대화에는 뜻이 없어요. 흐름이 끝까지 도는지만 확인한 거예요.</div>' : anyMock ? '<div class="warnbox">가짜 AI로 돌린 실행이 섞여 있어요. 표의 "AI" 칸을 봐 주세요.</div>' : ""}
<p>대장 쪽 토큰 합계: <b>${chiefTotals.length ? num(sum(chiefTotals, (u) => u.total)) : "측정 못 함"}</b>${chiefTotals.length ? ` (잰 실행 ${chiefTotals.length}개 · 입력 ${num(sum(chiefTotals, (u) => u.input))} · 출력 ${num(sum(chiefTotals, (u) => u.output))} · 캐시 읽기 ${num(sum(chiefTotals, (u) => u.cacheRead))} · 캐시 쓰기 ${num(sum(chiefTotals, (u) => u.cacheWrite))})` : ""}.
실험실이 쓴 토큰(사용자 역할·심사·화면 비평): <b>${labTotals.length ? num(sum(labTotals, (u) => u.total)) : "측정 못 함"}</b>.</p>
<p class="muted">토큰은 claude CLI가 돌려준 값을 그대로 더했어요. 재지 못한 곳은 "측정 못 함"으로 두고 어림하지 않았어요. 달러 값은 CLI가 정가 기준으로 계산해 준 값이고 실제 청구액과 다를 수 있어요.</p>`;

  const decisions = `<h2 id="decisions">운영자 결정 필요</h2><ul>${input.decisions.map((d) => `<li>${esc(d)}</li>`).join("")}</ul>`;

  const summaryRows = records.map((r) => `<tr><td><a href="#${anchor(r)}">${esc(scenario(r.scenarioId)?.title ?? r.scenarioId)}</a><br><span class="muted">${esc(input.categories[scenario(r.scenarioId)?.category ?? ""] ?? "")}</span></td><td>${esc(persona(r.personaId)?.label ?? r.personaId)}</td><td>${pathName(r.path)}</td><td>${r.ai === "mock" ? "가짜" : "실제"}</td><td class="n">${r.turns.filter((t) => t.chief).length}</td><td class="n">${secText(r.wallMs)}</td><td class="n">${tokenText(r.tokens.chief)}</td><td class="n">${costText(r.tokens.chief)}</td><td class="n"><b>${meanText(meanScore(r))}</b></td>${rubric.map((c) => scoreCell(r.scores.find((s) => s.key === c.key)?.score ?? null)).join("")}<td>${esc(r.stopReason).slice(0, 140)}</td></tr>`).join("\n");
  const summary = `<h2 id="summary">요약</h2>
<p class="muted">점수는 0(못함) · 1(부분) · 2(잘함), -는 따질 일이 없었거나 근거를 확인하지 못한 칸이에요. 칸 이름: ${rubric.map((c, i) => `${i + 1}=${esc(c.label)}`).join(" / ")}</p>
<div class="tablewrap"><table><thead><tr><th>시나리오</th><th>사용자</th><th>길</th><th>AI</th><th>턴</th><th>걸린 시간</th><th>대장 토큰</th><th>정가 환산</th><th>평균</th>${rubric.map((_, i) => `<th title="${esc(rubric[i].label)}">${i + 1}</th>`).join("")}<th>끝난 까닭</th></tr></thead><tbody>${summaryRows}</tbody></table></div>`;

  const pairList = pairs(records);
  const side = `<h2 id="side">커넥터와 연결 앱 나란히 보기</h2>${pairList.length ? `<p class="muted">같은 시나리오와 같은 사용자를 두 길로 돌린 짝이에요. 평균 점수 차이가 큰 것부터 보여요.</p>` + pairList.map((p) => {
    const row = (name: string, a: string, b: string) => `<tr><td>${name}</td><td>${a}</td><td>${b}</td></tr>`;
    const sc = (r: RunRecord, key: string) => { const s = r.scores.find((x) => x.key === key)?.score; return s === null || s === undefined ? "-" : String(s); };
    return `<h3>${esc(scenario(p.scenarioId)?.title ?? p.scenarioId)} · ${esc(persona(p.personaId)?.label ?? p.personaId)} <span class="pill">평균 차이 ${p.gap < 0 ? "알 수 없음" : p.gap.toFixed(2)}</span></h3>
<div class="tablewrap"><table><thead><tr><th></th><th><a href="#${anchor(p.connector)}">커넥터</a></th><th><a href="#${anchor(p.helper)}">연결 앱</a></th></tr></thead><tbody>
${row("평균 점수", meanText(meanScore(p.connector)), meanText(meanScore(p.helper)))}
${rubric.map((c) => row(esc(c.label), sc(p.connector, c.key), sc(p.helper, c.key))).join("")}
${row("턴", String(p.connector.turns.filter((t) => t.chief).length), String(p.helper.turns.filter((t) => t.chief).length))}
${row("걸린 시간", secText(p.connector.wallMs), secText(p.helper.wallMs))}
${row("대장 토큰", tokenText(p.connector.tokens.chief), tokenText(p.helper.tokens.chief))}
${row("모델", esc(p.connector.chiefModel), esc(p.helper.chiefModel))}
${row("끝난 까닭", esc(p.connector.stopReason), esc(p.helper.stopReason))}
</tbody></table></div>`; }).join("\n") : '<p>두 길을 모두 돌린 짝이 아직 없어요. 연결 앱 쪽을 돌리면 여기에 나란히 보여요.</p>'}`;

  const low = records.flatMap((r) => r.scores.filter((s) => s.score !== null && s.score < 2).map((s) => ({ r, s }))).sort((a, b) => (a.s.score as number) - (b.s.score as number));
  const lowHtml = `<h2 id="low">낮은 점수부터</h2>${low.length ? `<div class="tablewrap"><table><thead><tr><th>점수</th><th>기준</th><th>실행</th><th>근거(대화에서 그대로 옮김)</th><th>심사의 말</th></tr></thead><tbody>${low.map(({ r, s }) => `<tr>${scoreCell(s.score)}<td>${esc(rubric.find((c) => c.key === s.key)?.label ?? s.key)}</td><td><a href="#${anchor(r)}">${esc(label(r))}</a></td><td><blockquote>${esc(s.evidence)}</blockquote><span class="meta">${esc(s.evidenceBy)}</span></td><td>${esc(s.note)}</td></tr>`).join("")}</tbody></table></div>` : "<p>2점보다 낮은 칸이 없어요.</p>"}`;

  const ux = groupUx(records);
  const uxHtml = `<h2 id="ux">화면에서 찾은 문제 (화면별)</h2>${ux.length ? ux.map((g) => `<h3>${esc(g.screen)} <span class="pill">${g.items.length}건</span></h3><ul>${g.items.map((f) => { const r = records.find((x) => x.id === f.runId)!; return `<li><span class="pill sev-${f.severity}">${f.severity}</span><span class="pill">${f.source === "check" ? "기계로 잼" : "비평 AI"}</span><b>${esc(f.where)}</b>: ${esc(f.problem)} <span class="muted">→ ${esc(f.suggestion)}</span> <span class="meta">(${esc(persona(f.personaId)?.device.label ?? "")}, <a href="#${anchor(r)}">${esc(label(r))}</a>)</span></li>`; }).join("")}</ul>`).join("\n") : "<p>찾은 문제가 없어요(화면 비평을 건너뛰었거나 가짜 AI로 돌렸을 수 있어요).</p>"}`;

  const runsHtml = `<h2 id="runs">실행별 기록</h2>` + records.map((r) => {
    const s = scenario(r.scenarioId); const p = persona(r.personaId);
    const designPath = path.join(input.outDir, "runs", r.id, r.designDocFile ?? "design.md");
    const design = r.designDocFile && existsSync(designPath) ? readFileSync(designPath, "utf8") : "";
    const turns = r.turns.map((t) => `<div class="turn"><div class="meta">${t.n}번째${t.chief ? ` · ${secText(t.chiefMs)} · 대장 토큰 ${tokenText(t.chiefUsage)}` : ""}</div>
<div class="who user">사용자</div><div class="bubble">${esc(t.user)}</div>
${t.toolCalls.length ? `<div class="meta">도구 호출: ${t.toolCalls.map((c) => `<code>${esc(c.name)}</code>${c.isError ? "(거절·오류)" : ""}`).join(" ")}</div>` : ""}
${t.activity.length ? `<div class="meta">달그락 기록: ${t.activity.map(esc).join(" / ")}</div>` : ""}
${t.chief ? `<div class="who">대장</div><div class="bubble">${esc(t.chief)}</div>` : ""}
${t.error ? `<div class="meta" style="color:var(--bad)">오류: ${esc(t.error)}</div>` : ""}
${t.feeling ? `<div class="meta">사용자의 속마음: ${esc(t.feeling)}</div>` : ""}
${t.presses.length ? `<div class="meta">화면에서 누른 것: ${t.presses.map((x) => `${pressLabel(x.name)} → ${x.via === "screen" ? "화면에서 누름" : x.via === "api" ? "화면에서 못 찾아 주소로 보냄" : `눌리지 않음(${esc(x.note)})`}`).join(", ")}</div>` : ""}</div>`).join("\n");
    const sheet = `<div class="tablewrap"><table><thead><tr><th>기준</th><th>점수</th><th>근거</th><th>심사의 말</th></tr></thead><tbody>${rubric.map((c) => { const sc = r.scores.find((x) => x.key === c.key); return `<tr><td>${esc(c.label)}</td>${scoreCell(sc?.score ?? null)}<td>${sc?.evidence ? `<blockquote>${esc(sc.evidence)}</blockquote><span class="meta">${esc(sc.evidenceBy)}${sc.evidenceOk ? "" : " · 대화에서 이 글을 찾지 못했어요"}</span>` : '<span class="muted">없음</span>'}</td><td>${esc(sc?.note ?? "")}</td></tr>`; }).join("")}</tbody></table></div>`;
    return `<details id="${anchor(r)}"><summary>${esc(label(r))} · 평균 ${meanText(meanScore(r))} · ${r.ai === "mock" ? "가짜 AI" : "실제 AI"}${r.status === "error" ? " · 오류로 끝남" : ""}</summary>
<p><b>처음 한 말</b>: ${esc(s?.opening ?? "")}</p>
<p><b>좋은 응대의 모습</b>: ${(s?.expect ?? []).map(esc).join(" / ")}</p>
<p><b>저장소의 규칙</b>: ${esc(s?.policy ?? "")}</p>
${s?.labNote ? `<p class="muted">실험실 메모: ${esc(s.labNote)}</p>` : ""}
<p><b>사용자</b>: ${esc(p?.label ?? "")} (${esc(p?.ageGroup ?? "")}, ${esc(p?.device.label ?? "")})</p>
<p><b>대장 모델</b>: ${esc(r.chiefModel)} · <b>걸린 시간</b> ${secText(r.wallMs)} · <b>대장 토큰</b> ${tokenText(r.tokens.chief)} (${esc(r.tokens.chiefNote)}) · <b>실험실 토큰</b> ${tokenText(r.tokens.lab)}</p>
<p><b>끝난 까닭</b>: ${esc(r.stopReason)}</p>
${r.error ? `<p style="color:var(--bad)"><b>오류</b>: ${esc(r.error)}</p>` : ""}
<p class="meta">파일: <a href="runs/${esc(r.id)}/transcript.md">대화 기록</a> · ${r.designDocFile ? `<a href="runs/${esc(r.id)}/design.md">설계 정리</a> · <a href="runs/${esc(r.id)}/design.json">설계 데이터</a> · ` : ""}<a href="runs/${esc(r.id)}/record.json">기록 전체</a></p>
<h4>점수표</h4>${sheet}<p>${esc(r.judgeNote)}</p>
<div class="cols"><div><h4>대화</h4>${turns}</div><div><h4>설계 정리 (달그락에 저장된 것)</h4>${design ? miniMarkdown(design) : '<p class="muted">저장된 설계가 없어요.</p>'}</div></div>
<h4>화면</h4><div class="shots">${r.shots.map((shot) => image(r, shot.file, `${shot.label} · ${shot.screen}${shot.overflowPx > 1 ? ` · 가로 넘침 ${shot.overflowPx}px` : ""}`)).join("")}</div>
</details>`; }).join("\n");

  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>달그락 페르소나 실험실 보고서</title><style>${CSS}</style></head><body><main>
${head}
<p><a href="#decisions">운영자 결정 필요</a> · <a href="#summary">요약</a> · <a href="#side">두 길 나란히</a> · <a href="#low">낮은 점수부터</a> · <a href="#ux">화면 문제</a> · <a href="#runs">실행별 기록</a></p>
${decisions}
${summary}
${side}
${lowHtml}
${uxHtml}
${runsHtml}
</main></body></html>`;
}

/** 운영자가 정해야 할 것: 고정 목록(data/decisions.json) + 이번 실행에서 나온 것 */
export function decisionsFor(records: RunRecord[], scenarios: Scenario[]): string[] {
  const fixed = JSON.parse(readFileSync(path.join(LAB_ROOT, "data", "decisions.json"), "utf8")) as { items: string[] };
  const out = [...fixed.items];
  const ran = new Set(records.map((r) => r.scenarioId));
  for (const s of scenarios) if (/정책 없음/.test(s.policy)) out.push(`[정책 없음] ${s.title}${ran.has(s.id) ? " (이번에 돌렸어요)" : " (아직 돌리지 않았어요)"}: ${s.policy}`);
  if (records.some((r) => r.path === "helper" && r.ai === "real" && !r.tokens.chief)) out.push("연결 앱 쪽 토큰을 재지 못한 실행이 있어요. 연결 앱이 사용량을 알려 주도록 바꿀지 정해 주세요.");
  return out;
}

export function writeReport(config: LabConfig): { file: string; runs: number } {
  const data = loadData(); const records = loadRecords(config.outDir);
  const html = buildReport({ records, scenarios: data.scenarios, personas: data.personas, rubric: data.rubric, categories: data.categories, outDir: config.outDir, embedShots: config.reportEmbedShots, decisions: decisionsFor(records, data.scenarios), generatedAt: new Date().toISOString() });
  const file = path.join(config.outDir, "report.html");
  writeFileSync(file, html);
  return { file, runs: records.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const result = writeReport(loadConfig());
  console.log(`보고서를 만들었어요: ${result.file} (실행 ${result.runs}개)`);
}
