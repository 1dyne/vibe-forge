"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type * as T from "three";
import { REFIT_TEXT } from "../lib/design-fixes";
import { pieceTone } from "../lib/filament/filament";
import { bodyStale, pieceFileId } from "../lib/body/plan";
import type { BodyMove } from "../lib/body/types";
import { filamentTitle, pieceFilament, pieceLook } from "../lib/filament/filament";
import { Swatch } from "./filament/filament-list";
import type { LocalProject } from "../lib/project-types";
import { pageFirstWheel } from "../lib/scene-wheel";

// 대장이 직접 만든 몸체 조각을 조립한 자리 그대로 보여 준다. 뽑을 파일과 같은 메시라 화면과 실물이 같은 모양이다.
// 글의 좌표(앞 -y, 위 +z)를 화면(위 +y, 앞 +z)으로 돌린다: (x, y, z) → (x, z, -y). 거울이 아니라 돌리기다.

type Tint = { hex: string; clear: boolean };
type Look = { open: number[]; parts: boolean; apart: number; hide: string[]; tints: Tint[]; refs?: string[] };
type Api = { look: (l: Look) => void };
const COLORS = ["#4f8f83", "#d8b36a", "#c98a6b", "#7f9fc4", "#a7b86c", "#b08fb8"];

function readStl(buf: ArrayBuffer): Float32Array {
  const view = new DataView(buf), n = view.getUint32(80, true); if (84 + n * 50 > buf.byteLength) throw new Error("mesh");
  const pos = new Float32Array(n * 9);
  for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) { const o = 84 + t * 50 + 12 + k * 12, i = t * 9 + k * 3; pos[i] = view.getFloat32(o, true); pos[i + 1] = view.getFloat32(o + 8, true); pos[i + 2] = -view.getFloat32(o + 4, true); }
  return pos;
}

/** only: 만들기 단계의 그림. 그 단계의 조각만 또렷이 두고 목록과 파일은 뺀다 */
export function BodyShapeView({ project, only, onFix }: { /** 대장에게 할 말을 입력창에 채운다 */ onFix?: (text: string) => void; project: Pick<LocalProject, "id" | "bodyDesign" | "productForm" | "filaments" | "workflow" | "housing">; only?: { pieces: string[]; parts: string[] } }) {
  const d = project.bodyDesign!, mount = useRef<HTMLDivElement>(null), api = useRef<Api | null>(null), [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [open, setOpen] = useState<number[]>(() => d.moves.map(() => 0)), [parts, setParts] = useState(false), [apart, setApart] = useState(0), [hide, setHide] = useState<string[]>([]);
  // 정한 필라멘트의 색으로 칠한다. 필라멘트를 묻지도 정하지도 않았으면 조각을 가르는 색
  const tints = useMemo<Tint[]>(() => d.pieces.map((p, i) => { const mine = pieceLook(project, pieceFileId(p.id), p.name), clear = /투명|반투명|clear|translucent/i.test(`${p.material ?? ""} ${p.print.note ?? ""}`.replace(/불투명/g, "")); return mine ? { hex: mine.hex, clear: mine.clear } : { hex: clear ? "#fff4d6" : COLORS[i % COLORS.length], clear }; }), [project, d]);
  const onlyKey = only ? JSON.stringify(only) : "";
  const look = useMemo<Look>(() => { const o = onlyKey ? (JSON.parse(onlyKey) as { pieces: string[]; parts: string[] }) : null; return o ? { open, parts: o.parts.length > 0, apart, hide: o.pieces.length ? d.pieces.filter((p) => !o.pieces.includes(p.id)).map((p) => p.id) : [], refs: o.parts, tints } : { open, parts, apart, hide, tints }; }, [open, parts, apart, hide, onlyKey, d, tints]), want = useRef(look); want.current = look;
  const url = (id: string, model = false) => `/api/projects/${project.id}/workbench/${encodeURIComponent(pieceFileId(id))}?${model ? "place=model&" : ""}v=${encodeURIComponent(d.updatedAt)}`;

  useEffect(() => { setOpen(d.moves.map(() => 0)); setHide([]); }, [d.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let gone = false, cleanup = () => {}; setState("loading");
    (async () => {
      try {
        const [three, { OrbitControls }, meshes] = await Promise.all([import("three"), import("three/examples/jsm/controls/OrbitControls.js"), Promise.all(d.pieces.map(async (p) => { const r = await fetch(url(p.id, true)); if (!r.ok) throw new Error("piece"); return readStl(await r.arrayBuffer()); }))]);
        const el = mount.current; if (gone || !el) return;
        const V = (v: readonly number[]) => new three.Vector3(v[0], v[2], -v[1]), trash: Array<{ dispose: () => void }> = [], scene = new three.Scene(), all = new three.Box3();
        const groups = d.pieces.map((p, i) => {
          const g = new three.BufferGeometry(); g.setAttribute("position", new three.BufferAttribute(meshes[i], 3)); g.computeVertexNormals(); g.computeBoundingBox(); all.union(g.boundingBox!);
          const { hex, clear } = want.current.tints[i], m = new three.MeshStandardMaterial({ color: hex, roughness: 0.75, flatShading: true, transparent: true, opacity: clear ? 0.75 : 1, side: three.DoubleSide }), line = new three.LineBasicMaterial({ color: "#24443d", transparent: true, opacity: 0.35 });
          const edge = new three.EdgesGeometry(g, 28), mesh = new three.Mesh(g, m); mesh.add(new three.LineSegments(edge, line)); mesh.matrixAutoUpdate = false; scene.add(mesh); trash.push(g, m, edge, line); return { id: p.id, mesh, mat: m, line, mid: g.boundingBox!.getCenter(new three.Vector3()) };
        });
        const mid = all.getCenter(new three.Vector3()), size = all.getSize(new three.Vector3()), radius = Math.max(8, size.length() / 2), partMat = new three.MeshStandardMaterial({ color: "#2f5f9e", roughness: 0.6 }); trash.push(partMat);
        const inside = d.parts.map((p) => { const g = new three.BoxGeometry(p.sizeMm[0], p.sizeMm[2], p.sizeMm[1]), mesh = new three.Mesh(g, partMat), at = V([p.atMm[0], p.atMm[1], p.atMm[2] + p.sizeMm[2] / 2]); trash.push(g); mesh.matrixAutoUpdate = false; scene.add(mesh); return { ref: p.ref, mesh, home: new three.Matrix4().makeRotationY(((p.turnDeg ?? 0) * Math.PI) / 180).setPosition(at) }; });
        const renderer = new three.WebGLRenderer({ antialias: true, alpha: true }); renderer.setPixelRatio(Math.min(2, window.devicePixelRatio)); renderer.setSize(el.clientWidth, el.clientHeight); el.appendChild(renderer.domElement); renderer.domElement.setAttribute("aria-label", "드래그로 돌려 보는 뽑을 조각");
        scene.add(new three.HemisphereLight("#FFF6E8", "#B9C7C2", 1.7)); const sun = new three.DirectionalLight("#FFFFFF", 1.6); sun.position.set(mid.x + radius * 2, mid.y + radius * 4, mid.z + radius * 3); scene.add(sun);
        const camera = new three.PerspectiveCamera(35, el.clientWidth / el.clientHeight || 1, radius / 50, radius * 40), controls = new OrbitControls(camera, renderer.domElement), dropWheel = pageFirstWheel(el, renderer.domElement);
        controls.enableDamping = true; controls.enablePan = false; controls.minDistance = radius * 1.1; controls.maxDistance = radius * 8; camera.position.set(mid.x + radius * 1.6, mid.y + radius * 1.2, mid.z + radius * 3.2); controls.target.copy(mid); controls.update();
        const moved = (m: BodyMove, k: number): T.Matrix4 => { const axis = V(m.axis).normalize(); if (m.kind === "slide") return new three.Matrix4().makeTranslation(axis.multiplyScalar(m.to * k)); const at = V(m.atMm ?? [0, 0, 0]); return new three.Matrix4().makeTranslation(at).multiply(new three.Matrix4().makeRotationAxis(axis, (m.to * k * Math.PI) / 180)).multiply(new three.Matrix4().makeTranslation(at.clone().negate())); };
        const poseOf = (l: Look, has: (m: BodyMove) => boolean) => { const out = new three.Matrix4(); d.moves.forEach((m, i) => { if (has(m) && l.open[i]) out.multiply(moved(m, l.open[i])); }); return out; };
        let seen = { at: mid.clone(), r: radius };
        api.current = { look: (l) => {
          const box = new three.Box3();
          for (const [i, g] of groups.entries()) {
            const tint = l.tints[i], paint = pieceTone(tint.hex); g.mat.color.set(paint.fill); g.line.color.set(paint.line); g.line.opacity = paint.lineOpacity;
            const away = g.mid.clone().sub(mid).multiplyScalar(l.apart * 1.4); g.mesh.matrix.copy(new three.Matrix4().makeTranslation(away).multiply(poseOf(l, (m) => m.pieces.includes(g.id)))); box.union(g.mesh.geometry.boundingBox!.clone().applyMatrix4(g.mesh.matrix));
            g.mesh.visible = !l.hide.includes(g.id); g.mat.opacity = l.parts ? 0.3 : tint.clear ? 0.55 : 1; g.mat.depthWrite = !l.parts && !tint.clear; g.mat.needsUpdate = true;
          }
          // 떼거나 연 만큼 물러나고 가운데를 맞춘다: 끝까지 밀어도 조각이 화면 밖으로 나가지 않는다. 사람이 돌리고 당겨 둔 것은 그대로다
          const at = box.getCenter(new three.Vector3()), r = Math.max(radius, box.getSize(new three.Vector3()).length() / 2), off = camera.position.clone().sub(controls.target).multiplyScalar(r / seen.r);
          controls.maxDistance = r * 8; controls.target.add(at.clone().sub(seen.at)); camera.position.copy(controls.target).add(off); seen = { at, r };
          for (const p of inside) { p.mesh.matrix.copy(poseOf(l, (m) => !!m.parts?.includes(p.ref)).multiply(p.home)); p.mesh.visible = l.parts && (!l.refs || l.refs.includes(p.ref)); }
        } };
        api.current.look(want.current);
        let frame = 0; const tick = () => { frame = requestAnimationFrame(tick); controls.update(); renderer.render(scene, camera); }; tick();
        const ro = new ResizeObserver(() => { if (!el.clientWidth) return; renderer.setSize(el.clientWidth, el.clientHeight); camera.aspect = el.clientWidth / el.clientHeight; camera.updateProjectionMatrix(); }); ro.observe(el); setState("ready");
        cleanup = () => { cancelAnimationFrame(frame); ro.disconnect(); controls.dispose(); dropWheel(); for (const t of trash) t.dispose(); renderer.dispose(); renderer.domElement.remove(); api.current = null; }; if (gone) cleanup();
      } catch { if (!gone) setState("failed"); }
    })();
    return () => { gone = true; cleanup(); };
  }, [project.id, d.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { api.current?.look(look); }, [look]);

  if (only) return <div className="body-shape is-step" data-state={state}>
    <div className="upload3d" ref={mount} data-state={state}>{state === "loading" && <p className="muted">3D 화면을 준비하고 있어요…</p>}{state === "failed" && <p className="muted">3D 화면을 그리지 못했어요. 글을 보고 이어 가요.</p>}</div>
    <div className="body-shape-tools">{d.moves.map((m, i) => (m.pieces.some((p) => !only.pieces.length || only.pieces.includes(p)) ? <label key={m.name}><span>{m.name} 움직이기</span><input type="range" min={0} max={1} step={0.01} value={open[i] ?? 0} onChange={(e) => { const v = Number(e.target.value); setOpen((o) => d.moves.map((_, k) => (k === i ? v : o[k] ?? 0))); }} /></label> : null))}
      {(only.pieces.length || d.pieces.length) > 1 && <label><span>떼어 보기</span><input type="range" min={0} max={1} step={0.01} value={apart} onChange={(e) => setApart(Number(e.target.value))} /></label>}</div>
  </div>;
  const issues = d.result.findings.length;
  return <div className="body-shape" data-state={state}>
    <div className="upload3d" ref={mount} data-state={state}>{state === "loading" && <p className="muted">3D 화면을 준비하고 있어요…</p>}{state === "failed" && <p className="muted">3D 화면을 그리지 못했어요. 파일은 아래에서 받을 수 있어요.</p>}</div>
    <div className="body-shape-tools">
      {d.moves.map((m, i) => <label key={m.name}><span>{m.name} 움직이기</span><input type="range" min={0} max={1} step={0.01} value={open[i] ?? 0} onChange={(e) => { const v = Number(e.target.value); setOpen((o) => d.moves.map((_, k) => (k === i ? v : o[k] ?? 0))); }} /></label>)}
      {d.pieces.length > 1 && <label><span>떼어 보기</span><input type="range" min={0} max={1} step={0.01} value={apart} onChange={(e) => setApart(Number(e.target.value))} /></label>}
      {d.parts.length > 0 && <button type="button" aria-pressed={parts} onClick={() => setParts((v) => !v)}>안 부품</button>}
    </div>
    <ul className="body-shape-list">{d.pieces.map((p) => { const r = d.result.pieces.find((x) => x.id === p.id), off = hide.includes(p.id); return <li key={p.id}><button type="button" aria-pressed={!off} onClick={() => setHide((h) => (off ? h.filter((x) => x !== p.id) : [...h, p.id]))}>{(() => { const f = pieceFilament(project, pieceFileId(p.id), p.name); return f ? <Swatch hex={tints[d.pieces.indexOf(p)].hex} clear={tints[d.pieces.indexOf(p)].clear} size={14} /> : null; })()} {p.name}</button><small>{r ? `${r.printMm.map((v) => Math.round(v * 10) / 10).join("×")}mm` : ""}{(() => { const f = pieceFilament(project, pieceFileId(p.id), p.name); return f ? ` · ${filamentTitle(f)}` : ""; })()}{p.print.note ? ` · ${p.print.note}` : ""}</small><a href={url(p.id)} download>STL</a></li>; })}</ul>
    <p className="muted">{bodyStale(project) ? "안 부품이 바뀌었어요. 모양을 다시 맞춰야 해요." : issues ? `고칠 곳 ${issues}개` : "치수 검사에서 걸린 곳이 없어요."} 실제로 뽑아 본 것은 아니에요. <a href={`/api/projects/${project.id}/workbench/${encodeURIComponent("body:source")}`} download>원본 모양 파일</a></p>
    {bodyStale(project) && onFix && <button type="button" className="body-refit" onClick={() => onFix(REFIT_TEXT)}>모양 다시 맞추기</button>}
  </div>;
}
