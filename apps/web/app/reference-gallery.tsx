"use client";
import { useState, type ReactNode } from "react";
import { okImageUrl, type ProjectReference } from "../lib/scope";

// 참고 링크를 사진으로 본다. 생김새를 참고하는 링크는 글 요약으로는 고를 수 없다.
// 사진은 AI가 원문을 읽을 때 남긴 주소(record_reference의 images)에서 이 화면이 바로 불러온다. 달그락 서버는 내려받지 않는다.
// 주소가 죽었거나 막혀 있으면 그 사진만 조용히 빼고, 한 장도 없으면 없다고 말한다.

const MODE_LABEL = { as_is: "그대로 따라 할래요", modify: "바꿔서 쓸래요" } as const;
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

/** 사진 줄. 못 불러온 사진은 뺀다 */
export function ReferenceImages({ reference, large = false, empty = null }: { reference: ProjectReference; large?: boolean; /** 보여 줄 사진이 한 장도 없을 때(주소가 죽은 경우 포함) 대신 그릴 것 */ empty?: ReactNode }) {
  const [dead, setDead] = useState<string[]>([]);
  const images = (reference.images ?? []).filter((image) => okImageUrl(image.url) && !dead.includes(image.url));
  if (!images.length) return <>{empty}</>;
  return <div className={"ref-photos" + (large ? " large" : "")}>{images.map((image) => <a key={image.url} href={image.url} target="_blank" rel="noopener noreferrer" title={image.caption ?? "사진 크게 보기"}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={image.url} alt={image.caption ?? `${reference.title}의 사진`} loading="lazy" referrerPolicy="no-referrer" onError={() => setDead((d) => [...d, image.url])} />
    {image.caption && <span>{image.caption}</span>}
  </a>)}</div>;
}

/** 아직 사진이 없는 참고 링크의 원문을 읽고 사진을 남겨 달라고 달그락에게 보내는 말 */
export function findPhotosText(references: ProjectReference[]): string {
  const missing = references.filter((r) => !(r.images ?? []).length).slice(0, 8);
  return `참고 링크를 사진으로 보고 고르고 싶어요. 아래 링크의 원문을 읽고, 완성품의 실물·화면 사진 주소를 참고 링크 기록(images)에 남겨 주세요. 원문에 사진이 없으면 없다고 알려 주세요.\n${missing.map((r) => `- ${r.url}`).join("\n")}`;
}

/** 대화창: 아직 어떻게 쓸지 정하지 않은 참고 링크를 사진 카드로 모아 보여 주고, 그 자리에서 고르게 한다 */
export default function ReferenceGallery({ references, busy, canAsk, onAction, onFindPhotos }: {
  references: ProjectReference[]; busy: boolean;
  /** 달그락에게 말을 보낼 수 있는가 (사진 찾아 달라고 하기) */
  canAsk: boolean;
  onAction: (input: Record<string, unknown>) => void;
  onFindPhotos: (text: string) => void;
}) {
  // 사진이 없는 참고는 대화에 빈 카드로 늘어놓지 않는다(고를 근거가 없다). 문서의 참고 목록에는 그대로 있다
  const open = references.filter((r) => r.mode === "undecided" && (r.images ?? []).some((image) => okImageUrl(image.url)));
  if (!open.length) return null;
  const missing = open.filter((r) => !(r.images ?? []).length);
  return <section className="ref-gallery" aria-label="참고할 것 고르기">
    <header><div><b>참고할 것</b><small>안 골라도 돼요 · {open.length}개</small></div>
      {missing.length > 0 && canAsk && <button type="button" className="go-room" disabled={busy} onClick={() => onFindPhotos(findPhotosText(open))} title="달그락이 원문을 읽고 사진 주소를 남겨요">사진이 없는 {missing.length}개, 사진 찾아 달라고 하기</button>}</header>
    <div className="ref-cards">{open.map((r) => <article key={r.id} className="ref-card">
      <ReferenceImages reference={r} large empty={<div className="ref-nophoto">{(r.images ?? []).length ? "사진을 불러오지 못했어요 · 제목을 눌러 원문에서 봐 주세요" : `아직 사진이 없어요${r.readStatus === "not_read" ? " · 원문을 아직 안 읽었어요" : ""}`}</div>} />
      <div className="ref-card-body">
        <a href={r.url} target="_blank" rel="noopener noreferrer"><b>{r.title}</b></a>
        <small>{host(r.url)}{r.license ? ` · ${r.license}` : ""}</small>
        {r.summary && <p>{r.summary}</p>}
        <div className="ref-card-pick">
          {(["as_is", "modify"] as const).map((m) => <button key={m} type="button" disabled={busy} onClick={() => onAction({ action: "reference_mode", referenceId: r.id, mode: m, changes: r.changes })}>{MODE_LABEL[m]}</button>)}
          <button type="button" className="ref-drop" disabled={busy} onClick={() => { if (confirm("이 참고 링크를 뺄까요?")) onAction({ action: "reference_remove", referenceId: r.id }); }}>빼기</button>
        </div>
      </div>
    </article>)}</div>
  </section>;
}
