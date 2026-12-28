"use client";
import { plainText } from "../lib/plain-words";
import { checkProductForm, footprint, placementReadback } from "../lib/form-check";
import { useMemo, useRef, useState } from "react";
import type { BuildBlueprint, LocalProject, ProductForm, ShapePart } from "../lib/project-types";
import { freeShape, shapeBox, turnPoint } from "../lib/housing-geom";
import { meshUrl } from "../lib/shape-mesh";
import { AGENTS, agentName, workflowFor } from "../lib/workflow";
import { CircuitPartsView } from "./circuit-parts";
import Mockup3D, { type MockMesh, type MockSolid } from "./mockup-3d";
import { IconUndo } from "./icons";

export function CircuitView({ blueprint, plain = false }: { blueprint: BuildBlueprint; plain?: boolean }) {
  // Circuits built from part cards are drawn as real parts; older circuits
  // without cards keep the net diagram below.
  if (blueprint.components.some((c) => c.catalogId)) return <CircuitPartsView blueprint={blueprint} plain={plain} />;
  return <NetDiagram blueprint={blueprint} />;
}

function NetDiagram({ blueprint }: { blueprint: BuildBlueprint }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const components = blueprint.components;
  const width = Math.max(820, components.length * 142 + 80);
  const height = 185 + blueprint.nets.length * 42;
  return <div className="circuit-view">
    <div className="view-toolbar"><span>{blueprint.board} · {blueprint.supplyVoltage}V</span><button onClick={() => setZoom(Math.max(.6, zoom - .2))} aria-label="회로 축소">−</button><button onClick={() => setZoom(1)}>맞춤</button><button onClick={() => setZoom(Math.min(2, zoom + .2))} aria-label="회로 확대">＋</button></div>
    <div className="schematic-scroll"><svg width={`${zoom * 100}%`} style={{ minWidth: 800 * zoom }} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="부품 단자와 연결 net 회로도">
      <defs><pattern id="circuit-grid" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="#d7deda"/></pattern></defs>
      <rect width={width} height={height} fill="url(#circuit-grid)"/>
      {components.map((c, i) => <g key={c.ref}><rect x={55 + i * 142} y={20} width="124" height="82" rx="7" fill="#fff" stroke="#668c84"/><text x={117 + i * 142} y="43" textAnchor="middle" fontSize="13" fontWeight="700">{c.ref}</text><text x={117 + i * 142} y="64" textAnchor="middle" fontSize="10">{c.type}</text><text x={117 + i * 142} y="83" textAnchor="middle" fontSize="9">{c.valueOrModel.slice(0, 17)}</text><title>{c.valueOrModel} · {c.reason}</title></g>)}
      {blueprint.nets.map((net, row) => {
        const y = 143 + row * 42;
        const color = net.kind === "power" ? "#b06832" : net.kind === "ground" ? "#717c7a" : "#287e73";
        return <g key={net.name} opacity={selected && selected !== net.name ? .22 : 1} onClick={() => setSelected(selected === net.name ? null : net.name)} style={{ cursor: "pointer" }}>
          <text x="12" y={y - 10} fontSize="10" fill={color}>{net.name}</text>
          <line x1="35" x2={width - 30} y1={y} y2={y} stroke={color} strokeWidth={selected === net.name ? 3 : 1.3}/>
          {net.members.map((member, index) => {
            const [ref, ...terminal] = member.split(".");
            const col = components.findIndex((c) => c.ref === ref);
            const x = 100 + Math.max(col, 0) * 142 + (index % 2) * 8;
            return <g key={`${member}-${index}`}><circle cx={x} cy={y} r="3" fill={color}/><rect x={x - 8} y={y - 26} width="93" height="19" rx="3" fill="#fff" stroke={color}/><text x={x - 3} y={y - 13} fontSize="9">{ref}.{terminal.join(".")}</text><line x1={x} x2={x} y1={y - 7} y2={y} stroke={color}/></g>;
          })}
        </g>;
      })}
    </svg></div>
    <p className="notice">부품 카드 없이 제출된 회로라 실제 부품 모양으로 그릴 수 없어요. 연결한 AI에게 “부품 카드로 회로를 다시 제출해줘”라고 해주세요.</p>
    <p className="muted">같은 선에 붙은 단자끼리 연결돼요. 선을 누르면 그 선만 밝아져요.</p>
    <details><summary>부품별 연결표</summary><table><thead><tr><th>NET</th><th>연결 단자</th></tr></thead><tbody>{blueprint.nets.map((n) => <tr key={n.name}><td>{n.name}</td><td>{n.members.join(" · ")}</td></tr>)}</tbody></table></details>
  </div>;
}

type Point = [number, number, number];
// 완성품 미리보기에 들어갈 도형 목록 (3D와 SVG가 같은 치수를 쓴다)
export function mockSolids(blueprint: BuildBlueprint, form?: ProductForm, /** 파일로 된 도형은 따로 그린다(mockMeshes) */ meshed = false): MockSolid[] {
  const out: MockSolid[] = [];
  const palette = ["#94D2C9", "#b7d7cf", "#e9e3cf", "#d9b8c4", "#a9b7d9", "#424b48"];
  const shape = form?.shape ?? blueprint.shape ?? [];
  // 임시(부품만): 하우징을 아직 안 정해서 껍데기 없이 안 부품만 그린다
  if (shape.length || form?.partsOnly) {
    shape.forEach((p, i) => { if (!(meshed && p.mesh)) out.push({ ...(p.rotation ? { rotation: p.rotation } : {}), primitive: p.primitive, size: p.size, base: p.position, color: p.color ?? palette[i % palette.length], role: "shell", label: p.name }); });
    const featureColor = { screen: "#1f2a2e", camera: "#111111", button: "#e0a43a", speaker: "#59636a", mic: "#59636a", port: "#7a7f84", light: "#f3d36b", other: "#8a8f94" } as const;
    for (const f of form?.features ?? []) {
      const [a, b] = f.size; const t = 1.5;
      const dims: Record<typeof f.facing, [number, number, number]> = { front: [a, t, b], back: [a, t, b], left: [t, a, b], right: [t, a, b], top: [a, b, t], bottom: [a, b, t] };
      const d = dims[f.facing];
      out.push({ primitive: "box", size: d, base: [f.position[0], f.position[1], f.position[2] - d[2] / 2], color: featureColor[f.kind], role: "feature", label: `${f.name} (${f.kind})` });
    }
    for (const part of form?.internals ?? []) out.push({ primitive: "box", size: footprint(part), base: part.position, color: "#2e786b", role: "internal", label: `${part.ref} · ${part.label} (${part.size.join("×")}mm)` });
    return out;
  }
  const { widthMm: w, depthMm: d, heightMm: h, wallMm: wall } = blueprint.enclosure;
  const wallBox = (x0: number, y0: number, z0: number, bw: number, bd: number, bh: number, color: string, label: string, role: MockSolid["role"] = "shell") =>
    out.push({ primitive: "box", size: [bw, bd, bh], base: [x0 + bw / 2, y0 + bd / 2, z0], color, role, label });
  wallBox(-w/2,-d/2,0,w,d,wall,"#b5d8d1","하우징 바닥");
  wallBox(-w/2,-d/2,wall,w,wall,h-wall,"#cbe0db","후면 벽");
  wallBox(-w/2,d/2-wall,wall,w,wall,h-wall,"#a6ccc3","전면 벽");
  wallBox(-w/2,-d/2,wall,wall,d,h-wall,"#b7d7cf","측면 벽");
  wallBox(w/2-wall,-d/2,wall,wall,d,h-wall,"#b7d7cf","측면 벽");
  wallBox(-w*.30,-d*.29,wall+1,w*.55,d*.50,3,"#2e786b",(blueprint.board || "보드") + " 자리표시자","internal");
  wallBox(w*.13,-d*.12,wall+5,w*.1,d*.15,h*.18,"#424b48","부품 자리표시자","internal");
  return out;
}

/** 파일로 된 도형(만든 조각, 올린 외형 파일): 파일을 받아 그 자리에 세운다. 돌림은 도형의 가운데가 축이라, 바닥 가운데가 갈 자리를 셈한다 */
export function mockMeshes(shape: ShapePart[], projectId: string): MockMesh[] {
  return shape.flatMap((s) => {
    if (!s.mesh) return []; const [x, y, z] = s.position, turn = s.rotation ?? [0, 0, 0];
    return [{ url: meshUrl(projectId, s.mesh), label: s.name, position: turnPoint([x, y, z], turn, [x, y, z + s.size[2] / 2]), rotation: turn, origin: "auto" as const, scale: 1, sizeMm: s.size, opacity: 1, color: s.color ?? "#94D2C9" }];
  });
}

export function MockupView({ blueprint, form, projectId }: { blueprint: BuildBlueprint; form?: ProductForm; projectId?: string }) {
  const [webgl, setWebgl] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [inside, setInside] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const solids = useMemo(() => mockSolids(blueprint, form, !!projectId), [blueprint, form, projectId]);
  const meshes = useMemo(() => (projectId ? mockMeshes(form?.shape ?? blueprint.shape ?? [], projectId) : []), [blueprint, form, projectId]);
  const { widthMm: w, depthMm: d, heightMm: h, wallMm: wall } = blueprint.enclosure;
  if (!webgl) return <MockupSvg blueprint={blueprint} form={form} />;
  return <div className="mockup-view">
    <div className="view-toolbar"><span>{form?.partsOnly ? "부품 배치만 보기 · 하우징은 아직 안 정했어요" : `${form ? "완성품 미리보기" : (blueprint.sizeUnknown ? "크기 미정" : `${w} × ${d} × ${h} mm`)} · 벽 ${wall}mm`}</span>{!form?.partsOnly && <button aria-pressed={inside} onClick={() => setInside(!inside)}>{inside ? "겉모습 보기" : "속 보기"}</button>}<button onClick={() => { setZoom(1); setResetKey((k) => k + 1); }}>시점 초기화</button></div>
    <Mockup3D solids={solids} meshes={inside ? meshes.map((m) => ({ ...m, opacity: 0.25 })) : meshes} inside={inside} zoom={zoom} resetKey={resetKey} onFail={() => setWebgl(false)} />
    <div className="mockup3d-hint">드래그로 돌려보기 · 부품을 누르면 이름이 나와요</div>
    <label className="zoom-slider">확대 <input aria-label="3D 확대" type="range" min=".5" max="1.8" step=".05" value={zoom} onChange={(e)=>setZoom(Number(e.target.value))}/></label>
    {form && <FormFindings form={form}/>}{form && <div className="product-notes"><p>{form.summary}</p><p><b>재질·마감</b> {form.material}</p>{form.features.length > 0 && <p><b>겉에 보이는 것</b> {form.features.map((f) => f.name).join(" · ")}</p>}{form.internals.length > 0 && <p><b>안에 들어가는 부품</b> {form.internals.map((i) => `${i.label} ${i.size.join("×")}mm`).join(" · ")}</p>}<details><summary>형태를 정한 질문과 답</summary>{form.answers.map((a, i) => <p key={i}><b>{a.question}</b><br/>{a.answer}</p>)}</details></div>}
    {!form && !blueprint.shape?.length && <p className="notice">아직 형태를 안 정해서 기본 상자로 보여줘요. 연결한 AI에게 “완성품 모양부터 정하자”라고 말해주세요.</p>}
    <p className="muted">보드와 부품은 자리표시자예요. 출력 전에 실측하고 간섭을 확인해주세요.</p>
  </div>;
}

// WebGL을 못 쓰는 기기용: 예전 SVG 목업
function MockupSvg({ blueprint, form }: { blueprint: BuildBlueprint; form?: ProductForm }) {
  const [rotation, setRotation] = useState({ yaw: -.6, pitch: .55, zoom: 1 });
  const [inside, setInside] = useState(false);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const { widthMm: w, depthMm: d, heightMm: h, wallMm: wall } = blueprint.enclosure;
  const shapeParts = form?.shape ?? blueprint.shape;
  const faces = useMemo(() => {
    const output: Array<{ points: string; z: number; fill: string; label: string; opacity?: number }> = [];
    const extent = Math.max(form ? 0 : w, form ? 0 : d, form ? 0 : h, 40, ...(shapeParts ?? []).flatMap((p) => [Math.abs(p.position[0]) * 2 + p.size[0], Math.abs(p.position[1]) * 2 + p.size[1], p.position[2] + p.size[2]]));
    const scale = 285 / extent * rotation.zoom;
    // Lift tall described shapes so their middle sits where the box's floor did.
    const zc = shapeParts?.length ? Math.max(...shapeParts.map((p) => p.position[2] + p.size[2])) * .45 : 0;
    const rotate = ([x, y, z0]: Point) => { const z = z0 - zc;
      const xx = x * Math.cos(rotation.yaw) - y * Math.sin(rotation.yaw);
      const yy = x * Math.sin(rotation.yaw) + y * Math.cos(rotation.yaw);
      return [280 + xx * scale, 205 + (yy * Math.sin(rotation.pitch) - z * Math.cos(rotation.pitch)) * scale, yy * Math.cos(rotation.pitch) + z * Math.sin(rotation.pitch)];
    };
    const box = (x: number, y: number, z: number, bw: number, bd: number, bh: number, color: string, label: string, opacity?: number) => {
      const points: Point[] = [[x,y,z],[x+bw,y,z],[x+bw,y+bd,z],[x,y+bd,z],[x,y,z+bh],[x+bw,y,z+bh],[x+bw,y+bd,z+bh],[x,y+bd,z+bh]];
      for (const ids of [[0,1,2,3],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]]) {
        const transformed = ids.map((i) => rotate(points[i]));
        output.push({ points: transformed.map(([px,py]) => `${px},${py}`).join(" "), z: transformed.reduce((a,p) => a+p[2],0)/4, fill: color, label, opacity });
      }
    };
    const shape = shapeParts ?? [];
    const shell = inside ? .18 : undefined;
    if (shape.length || form?.partsOnly) {
      // Described outer form: each part as a low-poly mesh, painter-sorted.
      const palette = ["#94D2C9", "#b7d7cf", "#e9e3cf", "#d9b8c4", "#a9b7d9", "#424b48"];
      const face = (pts: Point[], fill: string, label: string, opacity = shell) => { const t = pts.map(rotate); output.push({ points: t.map(([px, py]) => `${px},${py}`).join(" "), z: t.reduce((a, p) => a + p[2], 0) / t.length, fill, label, opacity }); };
      shape.forEach((part, index) => {
        const fill = part.color ?? palette[index % palette.length];
        const [sx, sy, sz] = part.size; const [px, py, pz] = part.position;
        if (freeShape(part)) { const b = shapeBox(part); box(b.min[0], b.min[1], b.min[2], b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2], fill, part.name, shell); return; }
        if (part.primitive === "box") { box(px - sx / 2, py - sy / 2, pz, sx, sy, sz, fill, part.name, shell); return; }
        const seg = 16;
        if (part.primitive === "sphere") {
          const rings = 8; const at = (i: number, j: number): Point => { const th = Math.PI * i / rings, ph = 2 * Math.PI * j / seg; return [px + sx / 2 * Math.sin(th) * Math.cos(ph), py + sy / 2 * Math.sin(th) * Math.sin(ph), pz + sz / 2 - sz / 2 * Math.cos(th)]; };
          for (let i = 0; i < rings; i++) for (let j = 0; j < seg; j++) face([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], fill, part.name);
          return;
        }
        const ring = (z: number, scale: number) => Array.from({ length: seg }, (_, j): Point => [px + sx / 2 * scale * Math.cos(2 * Math.PI * j / seg), py + sy / 2 * scale * Math.sin(2 * Math.PI * j / seg), z]);
        const bottom = ring(pz, 1); const top = ring(pz + sz, part.primitive === "cone" ? 0 : 1);
        for (let j = 0; j < seg; j++) face([bottom[j], bottom[(j + 1) % seg], top[(j + 1) % seg], top[j]], fill, part.name);
        face(bottom, fill, part.name); if (part.primitive === "cylinder") face(top, fill, part.name);
      });
      // Visible features sit as thin plates on the surface they face.
      const featureColor = { screen: "#1f2a2e", camera: "#111111", button: "#e0a43a", speaker: "#59636a", mic: "#59636a", port: "#7a7f84", light: "#f3d36b", other: "#8a8f94" } as const;
      for (const f of form?.features ?? []) {
        const [fx, fy, fz] = f.position; const [a, b] = f.size; const t = 1.5;
        const dims: Record<typeof f.facing, [number, number, number]> = { front: [a, t, b], back: [a, t, b], left: [t, a, b], right: [t, a, b], top: [a, b, t], bottom: [a, b, t] };
        const [bx, by, bz] = dims[f.facing];
        box(fx - bx / 2, fy - by / 2, fz - bz / 2, bx, by, bz, featureColor[f.kind], `${f.name} (${f.kind})`);
      }
      if (inside) for (const part of form?.internals ?? []) box(part.position[0] - footprint(part)[0] / 2, part.position[1] - footprint(part)[1] / 2, part.position[2], footprint(part)[0], footprint(part)[1], part.size[2], "#2e786b", `${part.ref} · ${part.label} (${part.size.join("×")}mm)`);
      return output.sort((a, b) => a.z - b.z);
    }
    box(-w/2,-d/2,0,w,d,wall,"#b5d8d1","하우징 바닥");
    box(-w/2,-d/2,wall,w,wall,h-wall,"#cbe0db","후면 벽");
    box(-w/2,d/2-wall,wall,w,wall,h-wall,"#a6ccc3","전면 벽");
    box(-w/2,-d/2,wall,wall,d,h-wall,"#b7d7cf","측면 벽");
    box(w/2-wall,-d/2,wall,wall,d,h-wall,"#b7d7cf","측면 벽");
    box(-w*.30,-d*.29,wall+1,w*.55,d*.50,3,"#2e786b",blueprint.board + " 자리표시자");
    box(w*.13,-d*.12,wall+5,w*.1,d*.15,h*.18,"#424b48","부품 자리표시자");
    return output.sort((a,b) => a.z-b.z);
  }, [w,d,h,wall,rotation,blueprint.board,shapeParts,form,inside]);
  return <div className="mockup-view">
    <div className="view-toolbar"><span>{form ? "완성품 미리보기" : `${w} × ${d} × ${h} mm`} · 벽 {wall}mm</span>{form && <button aria-pressed={inside} onClick={() => setInside(!inside)}>{inside ? "겉모습 보기" : "속 보기"}</button>}<button onClick={() => setRotation({yaw:-.6,pitch:.55,zoom:1})}>시점 초기화</button></div>
    <svg className="orbit-canvas" viewBox="0 0 560 360" role="img" aria-label="드래그로 회전 가능한 3D 하우징 목업" tabIndex={0}
      onPointerDown={(e) => { drag.current={x:e.clientX,y:e.clientY}; e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (!drag.current) return; const dx=e.clientX-drag.current.x,dy=e.clientY-drag.current.y; drag.current={x:e.clientX,y:e.clientY}; setRotation((r)=>({...r,yaw:r.yaw+dx*.012,pitch:Math.max(-1.3,Math.min(1.3,r.pitch+dy*.009))})); }}
      onPointerUp={() => { drag.current=null; }} onPointerCancel={() => { drag.current=null; }}
      onKeyDown={(e) => { if (["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)) {e.preventDefault();setRotation((r)=>({...r,yaw:r.yaw+(e.key==="ArrowLeft"?-.15:e.key==="ArrowRight"?.15:0),pitch:Math.max(-1.3,Math.min(1.3,r.pitch+(e.key==="ArrowUp"?.1:e.key==="ArrowDown"?-.1:0)))}));} }}>
      <ellipse cx="280" cy="297" rx="185" ry="30" fill="#1f1f1f" opacity=".05"/>
      {faces.map((f,i)=><polygon key={i} points={f.points} fill={f.fill} stroke="#506f66" strokeWidth=".65" strokeOpacity={f.opacity !== undefined ? .35 : 1} fillOpacity={f.opacity ?? .86}><title>{f.label}</title></polygon>)}
      <text x="22" y="335" fill="#64736e" fontSize="11">드래그 · 방향키로 회전</text>
    </svg>
    <label className="zoom-slider">확대 <input aria-label="3D 확대" type="range" min=".5" max="1.8" step=".05" value={rotation.zoom} onChange={(e)=>setRotation({...rotation,zoom:Number(e.target.value)})}/></label>
    {form && <FormFindings form={form}/>}{form && <div className="product-notes"><p>{form.summary}</p><p><b>재질·마감</b> {form.material}</p>{form.features.length > 0 && <p><b>겉에 보이는 것</b> {form.features.map((f) => f.name).join(" · ")}</p>}{form.internals.length > 0 && <p><b>안에 들어가는 부품</b> {form.internals.map((i) => `${i.label} ${i.size.join("×")}mm`).join(" · ")}</p>}<details><summary>형태를 정한 질문과 답</summary>{form.answers.map((a, i) => <p key={i}><b>{a.question}</b><br/>{a.answer}</p>)}</details></div>}
    {!form && !blueprint.shape?.length && <p className="notice">아직 형태를 안 정해서 기본 상자로 보여줘요. 연결한 AI에게 “완성품 모양부터 정하자”라고 말해주세요.</p>}
    <p className="muted">보드와 부품은 자리표시자예요. 출력 전에 실측하고 간섭을 확인해주세요.</p>
  </div>;
}

function escapeHtml(s: string) { return s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!)); }
export function downloadBom(project: LocalProject) {
  const w=workflowFor(project);
  const rows=project.build?.blueprint.components.map(c=>`<tr><td>${escapeHtml(c.ref)}</td><td>${escapeHtml(c.valueOrModel)}</td><td>${escapeHtml(c.reason)}</td><td>${escapeHtml(w.purchases[c.ref]??"needed")}</td><td>가격·재고·수량 확인 필요</td></tr>`).join("")??"";
  const html=`<!doctype html><html lang="ko"><meta charset="utf-8"><title>${escapeHtml(project.name)} BOM</title><style>body{font-family:system-ui;background:#EDEEF0;color:#1F1F1F;padding:40px}table{border-collapse:collapse;width:100%;background:white}td,th{padding:14px;border:1px solid #cbd5d2;text-align:left}th{background:#94D2C9}</style><h1>${escapeHtml(project.name)} · BOM</h1><p>설계 r${project.designRevision} · 공급처, 정확한 수량, 가격과 재고를 구매 전에 확인하세요.</p><table><tr><th>참조</th><th>부품</th><th>용도</th><th>구매 상태</th><th>확인</th></tr>${rows}</table></html>`;
  const url=URL.createObjectURL(new Blob([html],{type:"text/html;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="dalgeurak-bom.html";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

// 닫힌 작업의 표시. 건너뛴 것만 노란 쪽을 써서, 한 줄만 봐도 '안 하고 지나간 자리'가 드러나게 한다.
const CLOSED: Record<string, {label:string;pill:string}> = { completed:{label:"결과 제출됨",pill:"pass"}, checked:{label:"확인함",pill:"pass"}, skipped:{label:"건너뜀",pill:"unknown"} };

export function TaskView({project, onAction, busy, ownerName, newMarks=[], shortNames=false}: {project:LocalProject;onAction:(input:Record<string,unknown>)=>void;busy:boolean;ownerName:string;newMarks?:string[];shortNames?:boolean}) {
  const [answers,setAnswers]=useState<Record<string,string>>({});
  const skipped=project.tasks.filter(t=>t.status==="skipped");
  return <><h3>함께 할 다음 작업</h3><table><thead><tr><th>담당</th><th>작업과 결과</th></tr></thead><tbody>
    {project.tasks.map(t=>{const closed=CLOSED[t.status];const fresh=newMarks.includes("task:"+t.id);return <tr key={t.id} className={fresh?"is-new":""}><td><span className={`pill ${closed?.pill??""}`}>{closed?.label??ownerName}</span></td><td><strong>{fresh&&<span className="new-dot" aria-label="새로 온 할 일"/>}{t.title}</strong><p>{t.plain}</p>{t.skipNote&&<p className="skip-note">남긴 말: {t.skipNote}</p>}{t.status==="ready"?<div className="evidence-input"><textarea aria-label={`${t.title} 결과`} value={answers[t.id]??""} placeholder="결과나 측정값" onChange={e=>setAnswers({...answers,[t.id]:e.target.value})}/><div className="task-actions"><button disabled={busy||!answers[t.id]?.trim()} onClick={()=>onAction({action:"evidence",taskId:t.id,text:answers[t.id]})}>팀에 결과 공유</button><button className="task-mark" disabled={busy} title="적을 결과는 없지만 확인은 했어요" onClick={()=>onAction({action:"task_mark",taskId:t.id,mark:"checked"})}>✓ 확인만</button><button className="task-mark skip" disabled={busy} title="하지 않고 넘어가요. 확인하지 않은 부분으로 남습니다" onClick={()=>onAction({action:"task_mark",taskId:t.id,mark:"skipped",note:answers[t.id]?.trim()||undefined})}>✗ 건너뛰기</button></div></div>:<button className="task-undo" disabled={busy} onClick={()=>onAction({action:"task_mark",taskId:t.id,mark:"ready"})}><IconUndo/> 다시 할 일로</button>}</td></tr>;})}
    {workflowFor(project).activeAgents.map(a=><tr key={a}><td><span className={"pill agent-pill-"+a}>{agentName(a,shortNames)}</span></td><td>{a==="hw"?"회로·펌웨어 검토, 측정 결과로 원인 좁히기":a==="sw"?"웹·앱 코드 제안 및 완성된 결과 검사":a==="me"?"부품 실측 요청과 구조·배치 조정":"외형·착용감·안전성 충돌 검토"}</td></tr>)}
  </tbody></table>
  {skipped.length>0&&<div className="skipped-box"><strong>확인하지 않고 넘어간 것 {skipped.length}개</strong><p>넘어가도 괜찮아요. 나중에 안 맞거나 고장 나면 여기부터 되짚어요.</p><ul>{skipped.map(t=><li key={t.id}>{t.title}{t.skipNote?` · ${t.skipNote}`:""}</li>)}</ul></div>}
  <p className="muted">결과는 팀 전체가 봐요 · 측정값을 올려도 합격 처리는 자동으로 되지 않아요.</p></>;
}

// 서버가 잰 배치 검사 결과. 꼭 고칠 것이 있으면 이 모양으로 출력하면 안 된다는 뜻이다.
function FormFindings({ form }: { form: ProductForm }) {
  const findings = checkProductForm(form);
  const say = (t: string) => plainText({ productForm: form }, t);
  const must = findings.filter((f) => f.severity === "blocked");
  const rest = findings.filter((f) => f.severity !== "blocked");
  if (!form.internals.length) return null;
  return <div className={`form-findings ${must.length ? "bad" : "ok"}`}>
    <strong>{must.length ? `배치에 꼭 고칠 곳이 ${must.length}개 있어요` : "부품끼리 겹치거나 밖으로 나가는 곳은 없어요"}</strong>
    {must.length > 0 && <ul>{must.map((f, i) => <li key={i}>{say(f.message)}</li>)}</ul>}
    {rest.length > 0 && <details><summary>확인할 것 {rest.length}개</summary><ul>{rest.map((f, i) => <li key={i}>{say(f.message)}</li>)}</ul></details>}
    <details><summary>부품 자리 말로 확인하기 (좌우가 맞는지 봐주세요)</summary><ul>{placementReadback(form).map((line, i) => <li key={i}>{say(line)}</li>)}</ul></details>
  </div>;
}
