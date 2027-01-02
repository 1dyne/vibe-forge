"use client";

import { useState, type ReactNode } from "react";
import type { FoundView } from "../../lib/build-guide/own-steps";
import type { WordHint } from "../../lib/build-guide/see-words";
import { IconChevron } from "../icons";
import { IconQuestion, IconRedo, IconWarn } from "./icons";
import s from "./build-guide.module.css";

/** 만들기 화면 밖에서 온 물음 하나 (달그락이 맡긴 카드) */
export type AskItem = { id: string; title: string; node: ReactNode };

/** 확인할 것: 이름 묻기와 달그락의 물음을 한 줄로 접어 둔다. 지금 하는 단계를 아래로 밀지 않게 */
export function ToCheck({ items }: { items: AskItem[] }) {
  if (!items.length) return null;
  return <details className={s.toCheck} data-to-check="">
    <summary><IconQuestion size={18} /><b>확인할 것 {items.length}개</b><IconChevron /></summary>
    <div>{items.map((x) => <div key={x.id}>{x.node}</div>)}</div>
  </details>;
}

/** 되돌리기: 누르기 전에 무엇이 돌아오는지 말하고 한 번 묻는다 */
function Restore({ title, busy, onRestore }: { title: string; busy?: boolean; onRestore: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className={s.foundBack} disabled={busy} onClick={() => setAsking(true)}><IconRedo size={13} />되돌리기</button>;
  return <div className={s.foundAsk} role="group" aria-label={`${title} 되돌리기 확인`}><p>'{title}' 단계가 순서에 다시 들어와요. 되돌릴까요?</p><button type="button" className={s.foundBack} data-main="" disabled={busy} onClick={() => { setAsking(false); onRestore(); }}>되돌리기</button><button type="button" className={s.foundBack} onClick={() => setAsking(false)}>그대로 두기</button></div>;
}

/** 꼭 확인할 것: 지금 단계 위에 펼쳐 둔다. 하나도 줄이지 않는다 */
export function MustSee({ found, busy, onRestore }: { found?: FoundView; busy?: boolean; onRestore?: (stepId: string) => void }) {
  if (!found?.must.length) return null;
  return <section className={s.found} data-must="true" aria-label="꼭 확인할 것"><b>꼭 확인할 것 {found.must.length}개</b>
    <ul>{found.must.map((f, i) => <li key={`${f.code}${f.stepId ?? f.restore ?? i}`}><IconWarn size={15} /><span>{f.message}</span>{f.restore && onRestore && <Restore title={f.title ?? "이"} busy={busy} onRestore={() => onRestore(f.restore!)} />}</li>)}</ul>
  </section>;
}
/** 알아 둘 것과 달그락이 뺀 단계: 목록 아래에 접어 둔다 */
export function GoodToKnow({ found, busy, onRestore }: { found?: FoundView; busy?: boolean; onRestore?: (stepId: string) => void }) {
  if (!found || (!found.look.length && !found.removed.length)) return null;
  return <section className={s.found} data-must="false" aria-label="알아 둘 것">
    {found.look.length > 0 && <details><summary>알아 둘 것 {found.look.length}개</summary><ul>{found.look.map((x) => <li key={x}><IconWarn size={15} /><span>{x}</span></li>)}</ul></details>}
    {found.removed.length > 0 && onRestore && <details><summary>뺀 단계 {found.removed.length}개</summary><ul data-removed="">{found.removed.map((x) => <li key={x.id}><span>{x.title}</span><Restore title={x.title} busy={busy} onRestore={() => onRestore(x.id)} /></li>)}</ul></details>}
  </section>;
}

/** 보드에 적힌 글씨와 낯선 말의 풀이. 같은 풀이는 한 줄로 */
export function WordHints({ hints }: { hints: WordHint[] }) {
  if (!hints.length) return null;
  const by = new Map<string, string[]>(); for (const h of hints) by.set(h.say, [...(by.get(h.say) ?? []), h.word]);
  return <ul className={s.hints} aria-label="낯선 글씨">{[...by].map(([say, words]) => <li key={say}>{words.map((w) => <b key={w}>{w}</b>)}<span>{say}</span></li>)}</ul>;
}
