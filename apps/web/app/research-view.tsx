import type { LocalProject } from "../lib/project-types";
import { HEALTH_NOTE, RESEARCH_DISCLAIMER, confidenceLabel } from "../lib/research";

// '첫 대화' 화면의 사전 조사 목록. 전문 분야가 걸린 프로젝트에서 조수(또는 사용자의 AI)가 설계 전에 모아 온 자료다.
// 데이터는 research_brief·record_research_brief 도구가 넣는다(lib/research.ts). 사람은 읽고 출처를 눌러 확인한다.
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };
const day = (iso: string) => iso.slice(0, 10).replaceAll("-", ".");
const safeHref = (url: string) => /^https?:\/\//i.test(url) ? url : undefined;

/** 대장 달그락의 조수, 까치 조. 조수가 한 일 옆에만 작게 붙는다 */
export function JoMark({ size = 28 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="jo-mark" src="/characters/jo/side.webp" alt="" width={size} height={size} />;
}

export function ResearchView({ project }: { project: LocalProject }) {
  const briefs = project.researchBriefs ?? [];
  if (!briefs.length) return null;
  return <section className="research-view" aria-labelledby="research-title">
    <h4 id="research-title">사전 조사</h4>
    <p className="research-warn" role="note">ⓘ {RESEARCH_DISCLAIMER}</p>
    {[...briefs].reverse().map((brief) => <article className="research-brief" key={brief.id}>
      <header className={brief.by === "assistant" ? "by-jo" : undefined}>
        {brief.by === "assistant" && <JoMark />}
        <b>{brief.question}</b>
        <span className="muted">{day(brief.at)} · {brief.by === "assistant" ? "조수 조가 찾아봤어요" : "연결한 AI가 찾아봤어요"}{brief.cost ? ` · 검색 ${brief.cost.searches}번` : ""}</span>
      </header>
      {brief.health && <p className="research-health">{HEALTH_NOTE}</p>}
      {brief.findings.length > 0
        ? <ul className="research-findings">{brief.findings.map((finding, i) => <li key={i}>
          <span className="rf-topic">{finding.topic}</span>
          <p>{finding.claim}</p>
          <p className="rf-meaning"><b>설계에 주는 뜻</b> {finding.meaning}</p>
          <p className="rf-meta"><span className={`pill ${finding.confidence === "high" ? "" : "unknown"}`}>{confidenceLabel(finding.confidence)}</span> <span className="muted">{finding.confidenceNote}</span></p>
          <p className="rf-source">출처: <a href={safeHref(finding.sourceUrl)} target="_blank" rel="noopener noreferrer nofollow">{finding.sourceTitle || host(finding.sourceUrl)}</a> <span className="muted">{host(finding.sourceUrl)}</span></p>
        </li>)}</ul>
        : <p className="muted">확인한 사실이 없어요.</p>}
      {brief.notFound.length > 0 && <div className="research-missing"><h5>확인하지 못한 것</h5><ul>{brief.notFound.map((line, i) => <li key={i}>{line}</li>)}</ul></div>}
      {(brief.notes ?? []).map((note, i) => <p className="muted research-note" key={i}>{note}</p>)}
    </article>)}
  </section>;
}
