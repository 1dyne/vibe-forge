"use client";
import { useEffect, useRef, useState } from "react";
import { bambuName, searchBambu, splitBambu } from "../../lib/filament/bambu";
import { cleanHex, filamentTitle, readLabel, seeThrough, shownColor, type Filament } from "../../lib/filament/filament";
import { IconChevron, IconClose, IconPencil, IconPlus, IconTrash } from "../icons";

// 가진 필라멘트 목록: 더하고 고치고 지운다. 내 계정과 프로젝트의 필라멘트 카드가 같이 쓴다.
// 재질은 흔한 이름을 보여 주지만 아무 말이나 적을 수 있다.

const MATERIALS = ["PLA", "PETG", "TPU", "ABS", "ASA", "나일론"];
type Draft = { id?: string; material: string; colorName: string; hex: string | null; diameterMm: string; gramsLeft: string; translucent: boolean; brand: string; note: string; /** 고른 뱀부 이름. 비우면 재질에서 읽는다 */ bambu: string };
const blank = (): Draft => ({ material: "", colorName: "", hex: null, diameterMm: "1.75", gramsLeft: "", translucent: false, brand: "", note: "", bambu: "" });
const draftOf = (f: Filament): Draft => ({ id: f.id, material: f.material, colorName: f.colorName, hex: f.hex ?? null, diameterMm: f.diameterMm == null ? "" : String(f.diameterMm), gramsLeft: f.gramsLeft == null ? "" : String(f.gramsLeft), translucent: seeThrough(f), brand: f.brand ?? "", note: f.note ?? "", bambu: f.bambu ?? "" });
const number = (t: string) => { const n = Number(t.replace(",", ".")); return t.trim() && Number.isFinite(n) && n >= 0 ? n : null; };

/** 재질 칸에 봉투 글을 통째로 적었으면 빈 칸에 나눠 넣는다. 사람이 이미 적은 칸은 건드리지 않는다 */
export function splitDraft<D extends { material: string; colorName: string; brand: string; diameterMm: string }>(d: D): D {
  const r = readLabel(d.material); if (r.material === d.material.trim() || (r.colorName && d.colorName.trim()) || (r.brand && d.brand.trim())) return d;
  return { ...d, material: r.material, colorName: d.colorName.trim() ? d.colorName : r.colorName, brand: d.brand.trim() ? d.brand : r.brand, ...(r.diameterMm && r.diameterMm >= 0.5 && r.diameterMm <= 10 ? { diameterMm: String(r.diameterMm) } : {}) };
}

const bambuLabel = (f: Filament) => { const name = bambuName(f); return !name ? "" : /^bambu/i.test(name) ? name : `뱀부 ${name}`; };
/** 필라멘트 색 동그라미. 반투명은 빗금으로 */
export function Swatch({ hex, clear, size = 22 }: { hex: string; clear?: boolean; size?: number }) {
  return <i className={"swatch" + (clear ? " is-clear" : "")} style={{ ["--swatch" as string]: hex, width: size, height: size }} aria-hidden="true" />;
}

/** 뱀부 스튜디오의 필라멘트 이름을 찾아 고른다. 목록에 없는 이름도 적은 그대로 둔다 */
export function BambuPick({ value, read, onPick }: { value: string; /** 재질에서 읽은 이름 */ read: string | null; onPick: (name: string) => void }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(""), found = searchBambu(text), typed = text.trim(), shown = value || read;
  const pick = (name: string) => { onPick(name); setOpen(false); setText(""); };
  return <div className="filament-bambu-pick" onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } else if (e.key === "Enter" && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); if (typed) pick(found.length === 1 ? found[0] : typed); } }}>
    <span>뱀부 이름</span>
    <button type="button" aria-expanded={open} aria-label={`뱀부 이름 ${shown ?? "없음"}`} onClick={() => setOpen((v) => !v)}><b>{shown ?? "없음"}</b><IconChevron open={open} /></button>
    {open && <div className="filament-bambu-list">
      <input value={text} maxLength={60} placeholder="찾기" aria-label="뱀부 이름 찾기" autoFocus onChange={(e) => setText(e.target.value)} />
      <ul>{found.map((n) => <li key={n}><button type="button" aria-pressed={n === shown} onClick={() => pick(n)}>{n}</button></li>)}
        {typed && !found.some((n) => n.toLowerCase() === typed.toLowerCase()) && <li><button type="button" onClick={() => pick(typed)}>{typed} <small>적은 그대로</small></button></li>}</ul>
    </div>}
  </div>;
}

/** 가진 필라멘트를 저장한다. 실패하면 이유를 던진다 */
export async function saveFilament(body: { save?: Partial<Filament>; remove?: string }): Promise<Filament[]> {
  const r = await fetch("/api/me/filaments", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error ?? "저장하지 못했어요. 잠시 뒤 다시 해 주세요.");
  return b.filaments;
}

export function FilamentList({ list, onChange, startOpen = false }: { list: Filament[]; onChange: (next: Filament[]) => void; startOpen?: boolean }) {
  const [draft, setDraft] = useState<Draft | null>(startOpen ? blank() : null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [asking, setAsking] = useState<string | null>(null);
  // 저장한 줄: 입력칸이 접히면서 화면이 다른 데로 가지 않게 그 줄로 데려간다
  const [fresh, setFresh] = useState<string | null>(null), box = useRef<HTMLDivElement>(null), here = !!fresh && list.some((f) => f.id === fresh);
  useEffect(() => { if (!here) return; box.current?.querySelector(`[data-filament="${fresh}"]`)?.scrollIntoView({ block: "center" }); const t = setTimeout(() => setFresh(null), 2400); return () => clearTimeout(t); }, [here, fresh]);
  const send = async (body: Parameters<typeof saveFilament>[0]) => { setBusy(true); setError(""); try { const next = await saveFilament(body); if (body.save) setFresh(body.save.id ?? next.find((f) => !list.some((o) => o.id === f.id))?.id ?? null); onChange(next); setDraft(null); setAsking(null); } catch (e) { setError(e instanceof Error ? e.message : "저장하지 못했어요."); } finally { setBusy(false); } };
  const set = (part: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...part } : d));
  const save = () => { if (!draft) return; const d = splitDraft(draft); const dia = number(d.diameterMm);
    void send({ save: { ...(d.id ? { id: d.id } : {}), material: d.material.trim(), colorName: d.colorName.trim(), hex: cleanHex(d.hex), diameterMm: dia && dia >= 0.5 && dia <= 10 ? dia : null, gramsLeft: number(d.gramsLeft), translucent: d.translucent, brand: d.brand.trim(), note: d.note.trim(), bambu: d.bambu.trim() } }); };
  // 재질 칸이 비었거나 앞서 고른 이름 그대로면 고른 이름으로 채운다. 사람이 적은 재질은 그대로 둔다
  const pickBambu = (name: string) => setDraft((d) => { if (!d) return d; const now = splitBambu(d.bambu); return { ...d, bambu: name, ...(!d.material.trim() || (d.bambu && d.material === now.material && d.brand === now.brand) ? splitBambu(name) : {}) }; });
  const ready = !!draft && (!!draft.material.trim() || !!draft.colorName.trim()), shown = draft ? shownColor(draft).hex : "", pickColor = !!draft?.colorName.trim() && !shownColor(draft).known;
  return <div className="filament-list" ref={box}>
    {list.length > 0 && <ul className="filament-owned">{list.map((f) => { const look = shownColor(f); return <li key={f.id} data-filament={f.id} className={f.id === fresh ? "is-new" : undefined}>
      <Swatch hex={look.hex} clear={seeThrough(f)} />
      <span><b>{filamentTitle(f)}</b><small>{[f.gramsLeft != null ? `${f.gramsLeft}g 남음` : "남은 양 모름", f.diameterMm ? `${f.diameterMm}mm` : "", seeThrough(f) ? "반투명" : "", look.known ? "" : "색 모름", bambuLabel(f), bambuName(f)?.startsWith(`${f.brand} `) ? "" : f.brand, f.note].filter(Boolean).join(" · ")}</small></span>
      {asking === f.id
        ? <span className="filament-sure"><button type="button" disabled={busy} onClick={() => void send({ remove: f.id })}>지우기</button><button type="button" onClick={() => setAsking(null)}>그대로</button></span>
        : <span className="filament-tools"><button type="button" aria-label={`${filamentTitle(f)} 고치기`} onClick={() => { setError(""); setDraft(draftOf(f)); }}><IconPencil size={17} /></button><button type="button" aria-label={`${filamentTitle(f)} 지우기`} onClick={() => setAsking(f.id)}><IconTrash size={17} /></button></span>}
    </li>; })}</ul>}
    {!draft && <button type="button" className="tab-button" onClick={() => { setError(""); setDraft(blank()); }}><IconPlus size={16} /> 필라멘트 추가</button>}
    {draft && <div className="filament-form" role="group" aria-label={draft.id ? "필라멘트 고치기" : "필라멘트 추가"} onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing) { e.preventDefault(); if (ready && !busy) save(); } }}>
      <div className="filament-form-head"><b>{draft.id ? "고치기" : "추가"}</b><button type="button" aria-label="닫기" onClick={() => setDraft(null)}><IconClose size={17} /></button></div>
      <label><span>재질</span><input value={draft.material} maxLength={40} list="filament-materials" placeholder="PLA" autoCapitalize="characters" onChange={(e) => set({ material: e.target.value })} onBlur={() => setDraft((d) => (d ? splitDraft(d) : d))} /></label>
      <datalist id="filament-materials">{MATERIALS.map((m) => <option key={m} value={m} />)}</datalist>
      <div className="filament-quick" role="group" aria-label="흔한 재질">{MATERIALS.slice(0, 4).map((m) => <button key={m} type="button" aria-pressed={draft.material === m} onClick={() => set({ material: m })}>{m}</button>)}</div>
      <BambuPick value={draft.bambu} read={draft.material.trim() ? bambuName(splitDraft({ ...draft, bambu: "" })) : null} onPick={pickBambu} />
      <label><span>색 이름</span><input value={draft.colorName} maxLength={40} placeholder="흰색" onChange={(e) => set({ colorName: e.target.value })} /></label>
      <label className="is-color" data-pick={pickColor || undefined}><span>화면 색</span><input type="color" value={shown} onChange={(e) => set({ hex: e.target.value })} /><small>{draft.hex ? "직접 고른 색" : shownColor(draft).known ? "이름에서 어림" : pickColor ? "이 이름의 색은 몰라요. 눌러서 골라 주세요." : "눌러서 고르기"}</small></label>
      <label><span>남은 양</span><input value={draft.gramsLeft} inputMode="decimal" placeholder="모름" onChange={(e) => set({ gramsLeft: e.target.value })} /><small>g</small></label>
      <label><span>굵기</span><input value={draft.diameterMm} inputMode="decimal" placeholder="모름" onChange={(e) => set({ diameterMm: e.target.value })} /><small>mm</small></label>
      <label className="is-check"><input type="checkbox" checked={draft.translucent} onChange={(e) => set({ translucent: e.target.checked })} /><span>반투명 (빛이 비쳐요)</span></label>
      <details><summary>{draft.brand.trim() ? `브랜드 ${draft.brand.trim()}` : "브랜드"} · 메모</summary><label><span>브랜드</span><input value={draft.brand} maxLength={40} onChange={(e) => set({ brand: e.target.value })} /></label><label><span>메모</span><input value={draft.note} maxLength={120} onChange={(e) => set({ note: e.target.value })} /></label></details>
      <button type="button" className="tab-button is-main" disabled={!ready || busy} onClick={save}>{busy ? "저장 중" : "저장"}</button>
    </div>}
    {error && <p className="tab-error" role="alert">{error}</p>}
  </div>;
}
