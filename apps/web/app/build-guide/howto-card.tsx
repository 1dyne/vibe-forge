"use client";

import { useEffect, useState } from "react";
import type { ComputerRole, HowTo, HowToItem, OsCopy } from "../../lib/build-guide/types";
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
  const label = role === "os_image" ? "노트북에서 microSD 카드로" : role === "login" ? (lan ? "노트북에서 랜선으로 이은 기기에" : "노트북에서 와이파이로 기기에") : role === "setup" ? "노트북에서 기기로" : role === "desktop" ? "기기의 바탕 화면을 노트북에" : role === "signin" ? "기기에서 로그인" : "기기를 다시 켜서 확인";
  return (
    <svg className={s.howArt} viewBox="0 0 220 58" role="img" aria-label={label}>
      {role === "os_image" && <><Laptop x={20} /><Arrow x={92} /><Card x={130} /></>}
      {role === "login" && <><Laptop x={8} />{lan ? <Lan x={78} /> : <Wifi x={78} />}<Arrow x={116} /><Box x={150} /></>}
      {role === "setup" && <><Laptop x={4} /><Arrow x={66} /><Files x={90} /><Arrow x={134} /><Box x={160} /></>}
      {role === "desktop" && <><Box x={8} /><Arrow x={78} /><Laptop x={116} /></>}
      {role === "signin" && <><Laptop x={40} /><g transform="translate(120 0)" {...INK}><circle cx="14" cy="22" r="8" /><path d="M2 46c2 -12 22 -12 24 0M34 32l6 6l12 -14" /></g></>}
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

const OS_KEY = "dalgeurak:laptop-os";
/** 윈도우와 맥에서 명령이 다른 줄. 고른 쪽을 기억한다. 처음에는 지금 이 화면을 보는 컴퓨터를 따른다 */
function OsTabs({ os }: { os: OsCopy }) {
  const [mac, setMac] = useState(false);
  useEffect(() => { let kept: string | null = null; try { kept = localStorage.getItem(OS_KEY); } catch { /* 저장소를 못 쓰면 기억하지 않는다 */ } setMac(kept ? kept === "mac" : /Mac/i.test(navigator.userAgent) && !/iPhone|iPad/i.test(navigator.userAgent)); }, []);
  const pick = (v: boolean) => { setMac(v); try { localStorage.setItem(OS_KEY, v ? "mac" : "win"); } catch { /* 위와 같다 */ } };
  return <div className={s.howOs}><div role="tablist" aria-label="노트북 종류"><button type="button" role="tab" aria-selected={!mac} onClick={() => pick(false)}>윈도우</button><button type="button" role="tab" aria-selected={mac} onClick={() => pick(true)}>맥</button></div><Copy text={mac ? os.mac : os.win} /></div>;
}

/** Imager에서 고르는 화면 셋을 본뜬 그림. 실제 화면을 찍은 것이 아니라서 '그림'이라고 적는다 */
function ImagerPic({ pic, pick }: { pic: NonNullable<HowToItem["pic"]>; pick?: string }) {
  const view = {
    imager_device: { at: 0, title: "Device · 기기", rows: [pick ?? "Raspberry Pi 5", "Raspberry Pi 4", "Raspberry Pi Zero 2 W"] },
    imager_os: { at: 1, title: "OS · 운영체제", rows: /Lite/.test(pick ?? "") ? ["Raspberry Pi OS (64-bit)", pick!, "Raspberry Pi OS (32-bit)"] : [pick ?? "Raspberry Pi OS (64-bit)", "Raspberry Pi OS (32-bit)", "Raspberry Pi OS (other)"] },
    imager_storage: { at: 2, title: "Storage · 저장 장치", rows: [`${pick ?? "microSD 카드"} · 카드의 크기(GB)`] }
  }[pic];
  const chosen = Math.max(0, view.rows.indexOf(pick ?? "")), tabs = ["Device", "OS", "Storage"];
  return (
    <figure className={s.howPicWrap}>
      <svg className={s.howPic} viewBox="0 0 340 150" role="img" aria-label={`${view.title}에서 ${view.rows[chosen]} 고르기`} fontFamily="inherit">
        <rect width="340" height="20" fill="#eceff0" /><circle cx="12" cy="10" r="3" fill="#c3c9cb" /><circle cx="22" cy="10" r="3" fill="#c3c9cb" /><text x="170" y="14" textAnchor="middle" fontSize="9.5" fill="#5d6668">Raspberry Pi Imager</text>
        <rect y="20" width="80" height="130" fill="#f6f7f7" />
        {tabs.map((t, i) => <g key={t}><rect x="6" y={28 + i * 24} width="68" height="19" rx="4" fill={i === view.at ? "#1f7a6b" : "none"} /><text x="14" y={41 + i * 24} fontSize="10.5" fill={i === view.at ? "#fff" : "#7b8486"}>{t}</text></g>)}
        <text x="92" y="37" fontSize="11.5" fontWeight="700" fill="#22292b">{view.title}</text>
        {view.rows.map((r, i) => <g key={r}><rect x="92" y={45 + i * 24} width="236" height="20" rx="4" fill={i === chosen ? "#fff3e2" : "#fff"} stroke={i === chosen ? "#e8862e" : "#dfe3e4"} strokeWidth={i === chosen ? 2 : 1} /><text x="100" y={59 + i * 24} fontSize="10.5" fill="#22292b">{r}</text></g>)}
        <rect x="280" y="124" width="48" height="19" rx="4" fill="#1f7a6b" /><text x="304" y="137" textAnchor="middle" fontSize="10.5" fill="#fff">Next</text>
      </svg>
      <figcaption>알아보기 쉽게 그린 그림이에요. 실제 화면과 조금 달라요.</figcaption>
    </figure>
  );
}

function Items({ items, projectId }: { items: HowToItem[]; projectId?: string }) {
  // 파일만 있는 줄은 앞 줄에 딸린 내려받기 목록이다(번호를 따로 주지 않는다)
  const fileOnly = (i: number) => !!items[i].file && !items[i].copy && !items[i].link && i > 0 && items.slice(0, i).some((x) => !x.file) && items[i - 1] && (!!items[i - 1].file || /내려받/.test(items[i - 1].text));
  let n = 0;
  return (
    <ol className={s.howList}>
      {items.map((item, i) => {
        const href = item.file && projectId ? `/api/projects/${encodeURIComponent(projectId)}/workbench/${encodeURIComponent(item.file.itemId)}` : null;
        if (fileOnly(i)) return <li key={i} className={s.howFile}><a href={href ?? "#"} download={item.file!.name}>{item.file!.name}</a><span>{item.text}</span></li>;
        n += 1;
        return (
          <li key={i}>
            <b aria-hidden="true">{n}</b>
            <div>
              <p>{item.text}</p>
              {item.pic && <ImagerPic pic={item.pic} pick={item.pick} />}
              {item.os && <OsTabs os={item.os} />}
              {item.copy && <Copy text={item.copy} />}
              {item.link && <a className={s.howLink} href={item.link.url} target="_blank" rel="noreferrer noopener">{item.link.label}</a>}
              {item.file && href && <a className={s.howLink} href={href} download={item.file.name}>{item.file.name} 내려받기</a>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function HowToCard({ howto, role, projectId }: { howto: HowTo; role?: ComputerRole; projectId?: string }) {
  return (
    <div className={s.how} data-role={role ?? ""}>
      <Art role={role} lan={howto.net === "lan"} />
      {howto.intro?.length ? <ul className={s.howIntro}>{howto.intro.map((line) => <li key={line}>{line}</li>)}</ul> : null}
      {howto.needs?.length ? <ul className={s.howNeeds} aria-label="필요한 계정"><b>필요한 계정 {howto.needs.length}개</b>{howto.needs.map((x) => <li key={x.name}><span><b>{x.name}</b> · {x.why}</span>{x.note && <small>{x.note}</small>}</li>)}</ul> : null}
      <Items items={howto.items} projectId={projectId} />
      {howto.fallback && <details className={s.howElse}><summary>{howto.fallback.title}</summary><Items items={howto.fallback.items} projectId={projectId} /></details>}
    </div>
  );
}
