"use client";
import { useEffect, useRef, useState } from "react";
import { CAL_BAUD, CAL_INFO, CAL_ZERO, calSet, gramsOf, readCalLine } from "../lib/device/calibrate";
import { isMobile, pickPort, readLines, serialApi, type SerialSession } from "../lib/esp-flasher";
import { IconCheck, IconLink, IconPlug } from "./icons";

// 만들기 탭의 '보정' 카드. 저울을 USB로 꽂고 단추로 맞춘다: 빈 저울 → [영점], 아는 무게를 올리고 무게를 적어 → [맞추기].
// 명령 글자(t, c 500)는 화면이 대신 보낸다(lib/device/calibrate.ts의 약속). 사람은 지금 무게만 본다.
// 알림 주소처럼 휴대폰에 옮겨 적을 값은 보드가 알려 주면 여기에 남고, 복사 단추가 붙는다(이 브라우저에 기억해 둔다).

const addrKey = (id: string) => `forge-device-addr-${id}`;
export default function CalibrateCard({ projectId }: { projectId: string }) {
  const [env, setEnv] = useState<{ serial: boolean; mobile: boolean } | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [weight, setWeight] = useState<number | null>(null);
  const [said, setSaid] = useState("");
  const [zeroed, setZeroed] = useState(false);
  const [matched, setMatched] = useState(false);
  const [known, setKnown] = useState("");
  const [addr, setAddr] = useState("");
  const [copied, setCopied] = useState(false);
  const session = useRef<SerialSession | null>(null);
  useEffect(() => { setEnv({ serial: !!serialApi(), mobile: isMobile() }); try { setAddr(localStorage.getItem(addrKey(projectId)) ?? ""); } catch { /* 저장소는 없어도 된다 */ } }, [projectId]);
  useEffect(() => () => { void session.current?.close(); }, []);

  const onLine = (raw: string) => {
    const line = readCalLine(raw);
    if (line.kind === "weight") setWeight(line.grams);
    else if (line.kind === "ok") setSaid(line.text || "됐어요");
    else if (line.kind === "err") setSaid(`안 됐어요: ${line.text}`);
    else if (line.kind === "addr") { setAddr(line.value); try { localStorage.setItem(addrKey(projectId), line.value); } catch { /* 저장소는 없어도 된다 */ } }
  };
  async function connect() {
    setBusy(true); setSaid("");
    const port = await pickPort().catch(() => null);
    if (!port) { setBusy(false); setSaid("저울이 안 잡혔어요. USB 케이블로 꽂고, 뜨는 창에서 골라요."); return; }
    try {
      session.current = await readLines(port, CAL_BAUD, onLine, (err) => { session.current = null; setOpen(false); if (err) setSaid("연결이 끊겼어요. 다시 연결해 주세요."); });
      setOpen(true);
      await session.current.send(CAL_INFO).catch(() => {});
    } catch { setSaid("연결하지 못했어요. 다른 창이 저울을 쓰고 있으면 닫아 주세요."); }
    setBusy(false);
  }
  const send = async (line: string, after: () => void) => {
    if (!session.current) return;
    setBusy(true);
    try { await session.current.send(line); after(); } catch { setSaid("보내지 못했어요. 다시 연결해 주세요."); }
    setBusy(false);
  };
  const grams = gramsOf(known);
  const copy = async () => { try { await navigator.clipboard.writeText(addr); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* 길게 눌러 복사할 수 있다 */ } };

  const here = !!env && env.serial && !env.mobile;
  return <section className="tab-card calibrate-card" aria-label="보정">
    <header><IconPlug size={18} /><b>보정</b>{matched && <em className="done-mark"><IconCheck /> 맞춤</em>}</header>
    {env && !here && <p className="upload-phone">보정은 컴퓨터에서 해요.<br />저울을 USB 케이블로 꽂고 이 화면을 크롬으로 열어요.</p>}
    {here && !open && <div className="tab-row"><button type="button" className="tab-primary" disabled={busy} onClick={() => void connect()}><IconPlug /> 저울 연결</button></div>}
    {here && open && <>
      <p className="cal-weight" role="status" aria-label="지금 무게"><small>지금 무게</small><b>{weight == null ? "–" : `${weight.toLocaleString("ko-KR")}g`}</b></p>
      <ol className="upload-steps">
        <li><b>빈 저울</b><span>아무것도 올리지 않아요.</span>
          <button type="button" disabled={busy} onClick={() => void send(CAL_ZERO, () => { setZeroed(true); setSaid("영점을 잡는 중"); })}>{zeroed ? <><IconCheck /> 영점</> : "영점"}</button></li>
        <li><b>아는 무게</b><span>무게를 아는 물건을 올려요. 예: 500ml 생수는 약 500g</span>
          <div className="answer-form"><input value={known} inputMode="decimal" maxLength={10} placeholder="무게 (예: 500g)" aria-label="올린 물건의 무게" onChange={(e) => setKnown(e.target.value)} />
            <button type="button" className="strong" disabled={busy || !zeroed || grams == null} onClick={() => void send(calSet(grams!), () => { setMatched(true); setSaid("맞추는 중"); })}>맞추기</button></div></li>
      </ol>
    </>}
    {said && <p className="upload-line" role="status">{said}</p>}
    {addr && <p className="cal-addr"><small>알림 주소</small><code>{addr}</code><button type="button" onClick={() => void copy()} aria-label="알림 주소 복사">{copied ? <><IconCheck /> 복사됨</> : <><IconLink /> 복사</>}</button></p>}
  </section>;
}
