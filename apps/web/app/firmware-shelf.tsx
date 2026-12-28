"use client";
import { useEffect, useState } from "react";
import { firmwareRows, STATE_TEXT, type FirmwareRow } from "../lib/firmware-devices";
import { placeLabel } from "../lib/unit-places";
import { oneFile } from "../lib/firmware-download";
import { followCompile } from "../lib/compile-follow";
import { usesWifi } from "../lib/firmware-shared";
import { isMobile, serialApi } from "../lib/esp-flasher";
import DeviceFirmware, { type FirmwareProps } from "./device-firmware";
import { saveFlash, startUpload, useRun, working } from "./upload-run";
import { IconCheck, IconUpload } from "./icons";

// 펌웨어 자리: 손에 든 보드마다 한 줄, 큰 단추 하나. 조립하는 동안 언제든 열 수 있다.
// 줄을 누르면 만들기의 '코드 올리기'와 같은 카드가 그 아래에 열린다(진행도 같은 것).

function save(name: string, data: Uint8Array) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: "application/octet-stream" })), a = document.createElement("a");
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
/** 받은 파일로 할 일. 보드마다 다르다 */
function nextOf(row: FirmwareRow, kind: "made" | "source"): string[] {
  if (kind === "made" && row.board?.chip === "rp2040") return ["보드의 BOOTSEL 단추를 누른 채 USB를 꽂아요.", "컴퓨터에 뜬 RPI-RP2에 받은 파일을 끌어다 놓아요."];
  if (kind === "made") return row.board?.chip.startsWith("esp32") ? ["이 파일은 0x0 자리에 그대로 올려요.", "여기서 '올리기'를 누르면 받지 않아도 돼요."] : ["업로드 프로그램에서 이 파일을 골라 올려요."];
  return ["받은 묶음의 압축을 풀어요.", "폴더 안의 .ino를 두 번 눌러 열고, 보드를 고른 뒤 올려요."];
}

function Row({ row, open, onOpen, ...p }: FirmwareProps & { row: FirmwareRow; open: boolean; onOpen: (open: boolean) => void }) {
  const device = { unitId: row.unitId, instance: row.instance, label: row.unitId ? placeLabel(row.no ? { name: row.label, no: row.no } : { name: row.label }) : undefined }, run = useRun(p.project.id, device), now = working(run);
  const [env, setEnv] = useState<{ here: boolean; phone: boolean } | null>(null);
  useEffect(() => { setEnv({ here: !!serialApi() && !isMobile(), phone: isMobile() }); }, []);
  const [files, setFiles] = useState(false), [line, setLine] = useState(""), [got, setGot] = useState<string[]>([]), [busy, setBusy] = useState(false);
  const ready = row.state === "ready" || row.state === "sent" || row.state === "failed", python = row.python;
  const query = new URLSearchParams({ ...(row.unitId ? { unitId: row.unitId } : {}), ...(row.instance ? { instance: row.instance } : {}) }).toString();
  const source = `/api/projects/${p.project.id}/firmware/sketch${query ? `?${query}` : ""}`, stem = [p.project.build?.blueprint.units?.length ? row.unitId : "firmware", row.instance].filter(Boolean).join("_");
  const made = async () => {
    setBusy(true); setGot([]); setLine("컴파일 중");
    const r = await fetch("/api/helper/compile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: p.project.id, ...(row.unitId ? { unitId: row.unitId } : {}), ...(row.instance ? { instance: row.instance } : {}) }) }).catch(() => null);
    const j = await r?.json().catch(() => null), done = r?.ok && j?.jobId ? await followCompile(j.jobId, setLine) : null, file = done?.ok ? oneFile(done.images, row.board, [stem, done.version ?? j?.version].filter(Boolean).join("-")) : null;
    setBusy(false);
    if (!file) { setLine(done && !done.ok ? done.error : j?.error ?? "파일을 만들지 못했어요. 다시 눌러 주세요."); return; }
    save(file.name, file.data); setLine(`${file.name} 받음`); setGot(nextOf(row, "made"));
  };
  const take = async () => {
    setBusy(true); setGot([]); setLine("");
    const r = await fetch(source, { cache: "no-store" }).catch(() => null);
    if (!r?.ok) { setLine((await r?.json().catch(() => null))?.error ?? "받지 못했어요. 다시 눌러 주세요."); setBusy(false); return; }
    const name = /filename="([^"]+)"/.exec(r.headers.get("content-disposition") ?? "")?.[1] ?? `${stem}.zip`;
    save(name, new Uint8Array(await r.arrayBuffer())); setLine(`${name} 받음`); setGot(python ? ["받은 묶음의 압축을 풀어요.", "안의 파일을 모두 보드로 옮겨요."] : nextOf(row, "source")); setBusy(false);
  };
  // 누른 그 자리에서 바로 올린다. 와이파이 값을 넣어야 하는 기기만 카드에서 먼저 넣는다
  const go = () => { onOpen(true); if (env?.here && row.way === "web" && !now && row.state !== "sent" && !usesWifi(p.project, row.unitId)) void startUpload({ project: p.project, device, onProject: p.onProject }); };
  const pill = now ? { sending: "올리는 중", checking: "확인 중" }[run.phase as string] ?? "컴파일 중" : row.state === "sent" ? `올림${row.last?.version ? ` ${row.last.version}` : ""}` : row.newer ? "새 코드" : STATE_TEXT[row.state];
  return <li className="fw-row" data-state={now ? "now" : row.state} data-open={open || undefined}>
    <div className="fw-row-top">
      <button type="button" className="fw-row-name" aria-expanded={open} onClick={() => onOpen(!open)}><b>{row.label}{row.no && <span className="fw-row-no"> {row.no}</span>}</b><small>{row.boardName}</small></button>
      <span className="fw-pill" data-state={now ? "now" : row.state}>{row.state === "sent" && row.seen && !now && <IconCheck size={13} />}{pill}</span>
      {!ready ? (row.state === "none" ? <button type="button" className="fw-go" onClick={() => onOpen(true)}>만들기</button> : null)
        : row.way === "file" ? <button type="button" className="fw-go" disabled={busy} onClick={() => { onOpen(true); setFiles(true); void (python || row.board?.chip !== "rp2040" ? take() : made()); }}>받기</button>
        : /* 펴면 카드의 올리기 하나만 보인다 */ <button type="button" className="fw-go" data-again={row.state === "sent" || undefined} hidden={open && row.way === "web"} disabled={now} onClick={go}>{row.way === "linux" ? "넣기" : row.state === "sent" ? "다시" : "올리기"}</button>}
    </div>
    {open && <div className="fw-row-body">
      {row.way === "file" && ready ? (row.sign && <p className="upload-line"><b>볼 것</b> {row.sign}</p>) : <DeviceFirmware {...p} device={row.unitId ? device : undefined} />}
      {ready && row.way !== "linux" && <div className="fw-files">
        <button type="button" className="ghost" aria-expanded={files} onClick={() => setFiles((v) => !v)}>파일 받기</button>
        {files && <div className="tab-row">{!python && row.board && <button type="button" disabled={busy || now} onClick={() => void made()}>올릴 파일</button>}<button type="button" disabled={busy} onClick={() => void take()}>{python ? "코드 폴더" : "스케치 폴더"}</button></div>}
        {line && <p className="upload-line" role="status">{line}</p>}
        {got.length > 0 && <ol className="upload-fix">{got.map((x) => <li key={x}>{x}</li>)}</ol>}
        {got.length > 0 && usesWifi(p.project, row.unitId) && <p className="upload-line">받은 파일에는 와이파이 값이 없어요.</p>}
      </div>}
      {/* 파일로 올리는 보드: 받기 → 할 일 → 다 했으면 누른다 */}
      {row.way === "file" && ready && <div className="tab-row"><button type="button" className="quiet-yes" onClick={() => void saveFlash({ project: p.project, device, onProject: p.onProject }, { method: row.board?.chip === "rp2040" || python ? "copy" : "ide", ok: true, version: null }).then((r) => setLine(r.error ?? "기록 완료"))}><IconCheck /> 올렸어요</button></div>}
    </div>}
  </li>;
}

export default function FirmwareShelf({ focus, ...p }: FirmwareProps & { /** 처음에 펼 줄(FirmwareRow.key) */ focus?: string | null }) {
  const rows = firmwareRows(p.project, p.making || p.busy), [open, setOpen] = useState<string | null>(focus ?? (rows.length === 1 ? rows[0].key : null));
  useEffect(() => { if (focus) setOpen(focus); }, [focus]);
  if (!rows.length) return <p className="result-none">아직 없음</p>;
  return <section className="fw-shelf" aria-label="펌웨어"><ul>{rows.map((row) => <Row key={row.key} {...p} row={row} open={open === row.key} onOpen={(v) => setOpen(v ? row.key : null)} />)}</ul></section>;
}

/** 만들기 탭 위에 늘 있는 한 줄 단추 */
export function FirmwareBar({ text, onOpen }: { text: string; onOpen: () => void }) {
  return <button type="button" className="firmware-bar" onClick={onOpen}><IconUpload size={18} /><b>펌웨어</b><span>{text}</span></button>;
}
