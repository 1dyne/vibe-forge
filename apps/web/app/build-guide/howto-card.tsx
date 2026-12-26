"use client";

import { useState } from "react";
import type { ComputerRole, HowTo } from "../../lib/build-guide/types";
import { IconCheck } from "./icons";
import s from "./build-guide.module.css";

// 노트북에서 하는 단계(운영체제 넣기·들어가 보기·설정 넣기)의 따라 하기 카드.
// 무엇을 열고, 무엇을 고르고, 무엇을 치는지를 번호로 적고, 칠 글자는 그대로 복사하게 둔다.

const INK = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
const Laptop = ({ x }: { x: number }) => <g transform={`translate(${x} 0)`} {...INK}><rect x="6" y="8" width="44" height="30" rx="4" /><path d="M0 44h56l-4 6h-48Z" /><path d="M14 18l6 5l-6 5M24 28h10" /></g>;
const Card = ({ x }: { x: number }) => <g transform={`translate(${x} 0)`} {...INK}><path d="M6 10h20l8 8v30h-28Z" /><path d="M12 10v8M18 10v8M24 12v6" /></g>;
const Box = ({ x }: { x: number }) => <g transform={`translate(${x} 0)`} {...INK}><rect x="2" y="16" width="52" height="30" rx="5" /><path d="M10 26h14M10 32h8" /><circle cx="44" cy="38" r="2.4" fill="currentColor" stroke="none" /></g>;
const Files = ({ x }: { x: number }) => <g transform={`translate(${x} 0)`} {...INK}><path d="M8 8h18l8 8v32h-26Z" /><path d="M26 8v8h8M14 26h14M14 33h14M14 40h8" /></g>;
const Arrow = ({ x }: { x: number }) => <g transform={`translate(${x} 0)`} {...INK}><path d="M0 29h20m-7 -7l7 7l-7 7" /></g>;
const Wifi = ({ x }: { x: number }) => <g transform={`translate(${x} 0)`} {...INK}><path d="M2 24c8 -8 20 -8 28 0M8 30c5 -5 11 -5 16 0" /><circle cx="16" cy="36" r="2.2" fill="currentColor" stroke="none" /></g>;

const Lan = ({ x }: { x: number }) => <g transform={`translate(${x} 0)`} {...INK}><rect x="4" y="16" width="24" height="24" rx="3" /><path d="M9 16v8M14 16v8M19 16v8M24 16v8M12 40v-6h8v6" /></g>;

/** 한눈에: 무엇에서 무엇으로 가는 일인지 */
function Art({ role, lan }: { role?: ComputerRole; lan?: boolean }) {
  const label = role === "os_image" ? "노트북에서 microSD 카드로" : role === "login" ? (lan ? "노트북에서 랜선으로 이은 기기에" : "노트북에서 와이파이로 기기에") : role === "setup" ? "노트북의 파일을 기기로" : "기기를 다시 켜서 확인";
  return (
    <svg className={s.howArt} viewBox="0 0 220 58" role="img" aria-label={label}>
      {role === "os_image" && <><Laptop x={20} /><Arrow x={92} /><Card x={130} /></>}
      {role === "login" && <><Laptop x={8} />{lan ? <Lan x={78} /> : <Wifi x={78} />}<Arrow x={116} /><Box x={150} /></>}
      {role === "setup" && <><Laptop x={4} /><Arrow x={66} /><Files x={90} /><Arrow x={134} /><Box x={160} /></>}
      {(role === "verify" || !role) && <><Box x={60} /><g transform="translate(126 0)" {...INK}><path d="M0 30l8 8l16 -18" /></g></>}
    </svg>
  );
}

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); } catch {
      const area = document.createElement("textarea"); area.value = text; document.body.appendChild(area); area.select();
      try { document.execCommand("copy"); } finally { area.remove(); }
    }
    setDone(true); window.setTimeout(() => setDone(false), 1600);
  };
  return (
    <span className={s.howCopy}>
      <code>{text}</code>
      <button type="button" onClick={() => void copy()} aria-label={`복사: ${text}`}>{done ? <><IconCheck size={13} />복사됨</> : "복사"}</button>
    </span>
  );
}

export default function HowToCard({ howto, role, projectId }: { howto: HowTo; role?: ComputerRole; projectId?: string }) {
  // 파일만 있는 줄은 앞 줄에 딸린 내려받기 목록이다(번호를 따로 주지 않는다)
  const fileOnly = (i: number) => !!howto.items[i].file && !howto.items[i].copy && !howto.items[i].link && i > 0 && howto.items.slice(0, i).some((x) => !x.file) && howto.items[i - 1] && (!!howto.items[i - 1].file || /내려받/.test(howto.items[i - 1].text));
  let n = 0;
  return (
    <div className={s.how} data-role={role ?? ""}>
      <Art role={role} lan={howto.net === "lan"} />
      {howto.intro?.length ? <ul className={s.howIntro}>{howto.intro.map((line) => <li key={line}>{line}</li>)}</ul> : null}
      <ol className={s.howList}>
        {howto.items.map((item, i) => {
          const href = item.file && projectId ? `/api/projects/${encodeURIComponent(projectId)}/workbench/${encodeURIComponent(item.file.itemId)}` : null;
          if (fileOnly(i)) return <li key={i} className={s.howFile}><a href={href ?? "#"} download={item.file!.name}>{item.file!.name}</a><span>{item.text}</span></li>;
          n += 1;
          return (
            <li key={i}>
              <b aria-hidden="true">{n}</b>
              <div>
                <p>{item.text}</p>
                {item.copy && <Copy text={item.copy} />}
                {item.link && <a className={s.howLink} href={item.link.url} target="_blank" rel="noreferrer noopener">{item.link.label}</a>}
                {item.file && href && <a className={s.howLink} href={href} download={item.file.name}>{item.file.name} 내려받기</a>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
