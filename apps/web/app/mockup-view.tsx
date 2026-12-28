"use client";
import type { BodyLook } from "../lib/filament/filament";
import { useEffect, useMemo, useRef, useState } from "react";
import { pageFirstWheel } from "../lib/scene-wheel";
import type * as T from "three";
import { liveDocument } from "../lib/live-concept";
import { meshUrl } from "../lib/shape-mesh";
import { toQuat, unitMesh } from "./unit-mesh";
import { expand } from "../lib/mockup";
import { checkShape, type FitCheck, type FitReport } from "../lib/shape/fit";
import { PRINT_MODEL, durationText, gramsText, printTotals, shapePrintFacts, type BedFit, type PrintFact } from "../lib/shape/print-estimate";
import { bodyHousingParts, layoutBodies, lidPartId, outerSize, shellMesh, type ItemKind, type ShapeBody, type ShapeRecord, type ShapeSource, type Vec3 } from "../lib/shape/record";
import css from "./mockup-view.module.css";

// 목업 보기: 상상한 물건을 실제 치수로 돌려 보고, 얼마나 큰지와 뽑는 데 얼마나 걸리는지를 바로 안다.
// 외형 기록(lib/shape/record.ts) 하나만 읽는다. 몸체마다 따로 그리고, 맞음새에서 걸린 부품은 붉게 보인다.
// 글은 거의 쓰지 않는다: 단추는 아이콘이고, 숫자는 아이콘 옆에 둔다.
//
// 좌표: mm, z가 위. three는 y가 위라서 (x, y, z) → (x, z, y)로 옮긴다(다른 3D 화면과 같다). 앞면(+y)이 카메라 쪽.

export type MockupViewProps = {
  /** 몸체마다 정한 필라멘트의 색 (lib/filament). 없으면 기본 색 */ looks?: Record<string, BodyLook>;
  /** 있으면 파일로 된 몸체(올린 외형, 만든 조각)를 실제 모양으로 불러온다 */
  projectId?: string;
  /** 외형 기록. 몸체마다 실제 치수와 안 부품 */
  record: ShapeRecord;
  /** 뽑아 받을 조각의 이름. 만들기가 부르는 이름과 같다(lib/housing-body.ts printPieces) */
  pieces?: string[];
  /** 기록이 어디서 왔는지. record가 아니면 '어림' 표시가 붙는다 */
  source?: ShapeSource;
  /** 맞음새. 없으면 화면에서 같은 검사를 돌린다 */
  fit?: FitReport;
  /** 출력 정보. 없으면 치수에서 어림한다(서버가 제작 파일에서 잰 값이 오면 그것을 쓴다) */
  facts?: PrintFact[];
  /** 프로젝트에 적힌 프린터 판에 조각마다 올라가는지 */
  ownBed?: { size: Vec3; fits: Record<string, BedFit> } | null;
  /** 작동 목업(달그락이 짠 HTML·three.js). 있으면 3D와 바꿔 볼 수 있다 */
  live?: { title: string; html: string } | null;
  /** 크기를 견줄 것. auto = 작으면 손, 크면 사람 */
  reference?: "auto" | "hand" | "body" | "none";
  theme?: "auto" | "light" | "dark";
  /** 처음에 고를 몸체 id. 없으면 전체 */
  initialBodyId?: string;
  className?: string;
};

export type Mode = "none" | "cut" | "explode";
const MINT = "#9DD2C8";
const ITEM_COLOR: Record<ItemKind, string> = { board: "#3F8E7C", battery: "#5F6F92", connector: "#B4BAC0", display: "#2B3136", sensor: "#C98A4B", actuator: "#7C6FB8", other: "#9A948A" };
const FAIL = "#D9534F";
const HUMAN = { url: "/assets/human/male.glb", heightMm: 1730.4, wrist: [486.8, 207.6, 1060.9], tip: [548.4, 355.0, 935.4], index: [517.0, 312.9, 1020.2], pinky: [544.9, 254.5, 988.1] } as const;

// ── 아이콘 (선으로만) ────────────────────────────────────────────────────────
const I = ({ d, fill }: { d: string; fill?: boolean }) => <svg viewBox="0 0 24 24" width="20" height="20" fill={fill ? "currentColor" : "none"} stroke={fill ? "none" : "currentColor"} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const ICON = {
  spin: "M20 12a8 8 0 1 1-2.6-5.9M20 4v4h-4",
  pause: "M9 6v12M15 6v12",
  cut: "M4 7l8-4 8 4v10l-8 4-8-4zM12 3v18",
  explode: "M5 14h14v6H5zM5 9h14M12 2v4M9.5 4.5 12 2l2.5 2.5",
  hand: "M8 12V6.5a1.5 1.5 0 0 1 3 0V11m0-5.5v-1a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0v7.5c0 4-2.2 6.5-5.5 6.5-2.6 0-4-1.200-5.300-3.400L4.400 13.500a1.400 1.400 0 0 1 2.300-1.500L8 13.500",
  cube: "M12 3l8 4.5v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500",
  play: "M8 5.500v13l10-6.500z",
  ruler: "M3 16.500 16.500 3 21 7.500 7.500 21zM7.500 12l2 2M10.500 9l2 2M13.500 6l2 2",
  bed: "M3 17h18M5 17V9h14v8M8 9V6h8v3",
  weight: "M6 9h12l2 11H4zM9.500 9a2.500 2.500 0 1 1 5 0",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.500V12l3 2",
  ok: "M5 12.500l4.500 4.500L19 7.500",
  warn: "M12 4l9 16H3zM12 10v4.500M12 17.500v.100",
  no: "M6 6l12 12M18 6L6 18",
  turn: "M4 12a8 8 0 0 1 14-5.300M20 4v4h-4M7 14h10v5H7z",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5.500M12 7.500v.100"
} as const;

const sizeLabel = (s: Vec3) => s.map((v) => Math.round(v * 10) / 10).join(" × ");
/** 범위를 짧게: 단위가 같으면 한 번만 쓴다 (73~110g, 6.5~12시간) */
const rangeText = (low: string, high: string) => {
  if (low === high) return low;
  const unit = /[^\d.]+$/.exec(high)?.[0] ?? "";
  return unit && low.endsWith(unit) ? `${low.slice(0, -unit.length)}~${high}` : `${low}~${high}`;
};

type SceneApi = { select: (ids: string[]) => void; setMode: (mode: Mode, amount: number) => void; setSpin: (on: boolean) => void; setReference: (on: boolean) => void; setTheme: (dark: boolean) => void };

export function Stage({ record, projectId, failed, selected, mode, amount, spin, reference, refKind, dark, onFail, looks }: {
  projectId?: string; looks?: Record<string, BodyLook>;
  record: ShapeRecord; failed: Set<string>; selected: string[]; mode: Mode; amount: number; spin: boolean; reference: boolean; refKind: "hand" | "body"; dark: boolean; onFail: () => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const api = useRef<SceneApi | null>(null);
  const live = useRef({ selected, mode, amount, spin, reference, dark });
  live.current = { selected, mode, amount, spin, reference, dark };
  const failedKey = [...failed].sort().join("|"), looksKey = JSON.stringify(looks ?? null);
  // 그리다가 오류가 나면(설계가 바뀌는 사이의 어긋난 데이터, 그래픽 장치 오류) 빈 화면으로 두지 않는다:
  // 장면을 두 번까지 새로 짓고, 그래도 안 되면 '다시 그리기' 단추를 보인다. 새로 고치지 않아도 된다.
  const [attempt, setAttempt] = useState(0);
  const [broken, setBroken] = useState(false);
  const tries = useRef(0);
  useEffect(() => { tries.current = 0; setBroken(false); }, [record]);

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    const recover = () => {
      if (disposed) return;
      cleanup(); cleanup = () => {};
      for (const canvas of mount.current?.querySelectorAll("canvas") ?? []) canvas.remove();
      if (tries.current < 2) { tries.current += 1; window.setTimeout(() => { if (!disposed) setAttempt((n) => n + 1); }, 400); } else setBroken(true);
    };
    (async () => {
      try {
      const three = await import("three");
      const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
      const el = mount.current;
      if (disposed || !el) return;
      let renderer: T.WebGLRenderer;
      try { renderer = new three.WebGLRenderer({ antialias: true, alpha: true }); } catch { onFail(); return; }
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
      renderer.setSize(el.clientWidth, el.clientHeight);
      renderer.outputColorSpace = three.SRGBColorSpace;
      renderer.localClippingEnabled = true;
      el.appendChild(renderer.domElement);
      renderer.domElement.setAttribute("aria-label", "돌려 보는 3D 목업");

      const scene = new three.Scene();
      const trash: Array<{ dispose: () => void }> = [];
      const keep = <X extends { dispose: () => void }>(x: X) => { trash.push(x); return x; };
      const toV = (x: number, y: number, z: number) => new three.Vector3(x, z, y);
      // 접혀 있을 때(크기 0) 지으면 카메라 값이 깨져 다시 펴도 그리지 못한다: 1로 시작하고, 펴지면 아래에서 맞춘다
      const camera = new three.PerspectiveCamera(32, el.clientWidth / Math.max(1, el.clientHeight) || 1, 1, 20000);
      const controls = new OrbitControls(camera, renderer.domElement);
      const dropWheel = pageFirstWheel(el, renderer.domElement);
      controls.enableDamping = true; controls.dampingFactor = 0.08; controls.autoRotateSpeed = 1.6; controls.maxPolarAngle = Math.PI * 0.495;

      scene.add(new three.HemisphereLight("#ffffff", "#8a9a96", 1.5));
      const sun = new three.DirectionalLight("#ffffff", 1.9); sun.position.set(0.6, 1.2, 0.9); scene.add(sun);
      const back = new three.DirectionalLight("#ffffff", 0.5); back.position.set(-0.8, 0.4, -0.7); scene.add(back);

      // 자르는 면: 앞쪽(카메라 쪽)을 걷어 내 속을 본다
      const cutPlane = new three.Plane(new three.Vector3(0, 0, -1), 1e6);
      const place = layoutBodies(record.bodies);
      type BodyNode = { id: string; box: T.Box3; lid: T.Object3D | null; lidLift: number; items: Array<{ node: T.Object3D; lift: number }>; group: T.Group; size: Vec3 };
      const nodes: BodyNode[] = [];
      const shellMats: T.MeshStandardMaterial[] = [];
      const lineMats: T.LineBasicMaterial[] = [];

      const edges = (mesh: T.Mesh, into: T.Object3D) => {
        const mat = keep(new three.LineBasicMaterial({ color: "#3C8576", transparent: true, opacity: 0.75, clippingPlanes: [cutPlane] }));
        lineMats.push(mat);
        const line = new three.LineSegments(keep(new three.EdgesGeometry(mesh.geometry, 30)), mat);
        line.position.copy(mesh.position); line.quaternion.copy(mesh.quaternion);
        into.add(line);
      };

      for (const body of record.bodies) {
        const origin = place[body.id];
        const group = new three.Group();
        scene.add(group);
        const [sx, sy, sz] = outerSize(body.shell);
        // 정한 필라멘트가 있으면 그 색으로. 불투명한 색은 더 진하게 칠하되, 속 부품은 비쳐 보이게 둔다
        const look = looks?.[body.id], shellOf = (l?: { hex: string; clear: boolean }) => { const m = keep(new three.MeshStandardMaterial({ color: l?.hex ?? body.color ?? MINT, roughness: 0.55, metalness: 0, transparent: true, opacity: 0.42, side: three.DoubleSide, depthWrite: false, clippingPlanes: [cutPlane] })); m.userData.more = l ? (l.clear ? -0.14 : 0.24) : 0; shellMats.push(m); return m; };
        const shellMat = shellOf(look), lidMat = look?.lid ? shellOf(look.lid) : shellMat;
        const node: BodyNode = { id: body.id, box: new three.Box3(toV(origin[0] - sx / 2, origin[1] - sy / 2, origin[2]), toV(origin[0] + sx / 2, origin[1] + sy / 2, origin[2] + sz)), lid: null, lidLift: Math.max(14, sz * 0.7), items: [], group, size: [sx, sy, sz] };
        // Box3는 min·max가 축마다 맞아야 한다(y↔z를 바꿨으므로 다시 잡는다)
        node.box = new three.Box3().setFromPoints([node.box.min, node.box.max]);

        if (body.shell.kind === "mesh") {
          const m = new three.Mesh(keep(new three.BoxGeometry(sx, sz, sy)), shellMat);
          m.position.copy(toV(origin[0], origin[1], origin[2] + sz / 2)); group.add(m); edges(m, group);
          // 파일로 된 몸체: 받으면 감싸는 상자를 실제 모양으로 바꾼다
          const ref = shellMesh(body.shell), at = m.position, [w, d, h] = body.shell.size, turn = body.shell.rotation, outline = group.children.at(-1)!;
          if (ref && projectId) unitMesh(three, meshUrl(projectId, ref)).then((geo) => { if (!geo) return; if (disposed) { geo.dispose(); return; } keep(geo); const real = new three.Mesh(geo, shellMat); real.scale.set(w, h, d); real.position.copy(at); if (turn) real.quaternion.copy(toQuat(three, turn)); group.add(real); group.remove(m); if (outline !== m) group.remove(outline); }).catch(() => { /* 받지 못하면 감싸는 상자로 남는다 */ });
        } else {
          for (const part of bodyHousingParts(body, origin)) {
            const isLid = part.id === lidPartId(body.id);
            const holder = new three.Group();
            group.add(holder);
            if (isLid) node.lid = holder;
            for (const solid of part.solids) {
              if (solid.shape === "cylinder") {
                // 원통: 몸통은 속이 보이게 옆면과 바닥만, 뚜껑은 꽉 찬 원판
                const r = solid.diameter / 2;
                const wall = body.shell.kind === "cylinder" ? body.shell.wall : 2;
                const floor = body.shell.kind === "cylinder" ? body.shell.floor : 2;
                const tube = (radius: number, length: number, z0: number, open: boolean) => { const m = new three.Mesh(keep(new three.CylinderGeometry(radius, radius, length, 64, 1, open)), isLid ? lidMat : shellMat); m.position.copy(toV(solid.at[0], solid.at[1], z0 + length / 2)); holder.add(m); edges(m, holder); };
                if (isLid) tube(r, solid.length, solid.at[2], false);
                else { tube(r, solid.length, solid.at[2], true); tube(r - wall, solid.length - floor, solid.at[2] + floor, true); tube(r, floor, solid.at[2], false); }
                continue;
              }
              // 상자: 검사와 같은 조각(바닥 + 벽, 구멍 둘레 조각)을 그린다
              for (const p of expand(solid)) {
                const size = [p.max[0] - p.min[0], p.max[1] - p.min[1], p.max[2] - p.min[2]];
                const m = new three.Mesh(keep(new three.BoxGeometry(size[0], size[2], size[1])), isLid ? lidMat : shellMat);
                m.position.copy(toV((p.min[0] + p.max[0]) / 2, (p.min[1] + p.max[1]) / 2, (p.min[2] + p.max[2]) / 2));
                holder.add(m); edges(m, holder);
              }
            }
          }
        }
        for (const item of body.items) {
          const bad = failed.has(`${body.id}/${item.id}`);
          const mat = keep(new three.MeshStandardMaterial({ color: bad ? FAIL : ITEM_COLOR[item.kind], roughness: 0.6, metalness: item.kind === "connector" ? 0.5 : 0.05, emissive: bad ? "#5a1512" : "#000000", clippingPlanes: [cutPlane] }));
          const m = new three.Mesh(keep(new three.BoxGeometry(item.size[0], item.size[2], item.size[1])), mat);
          m.position.copy(toV(origin[0] + item.at[0], origin[1] + item.at[1], origin[2] + item.at[2] + item.size[2] / 2));
          group.add(m);
          node.items.push({ node: m, lift: Math.max(8, sz * 0.35) + item.at[2] * 0.6 });
          m.userData.baseY = m.position.y;
        }
        nodes.push(node);
      }

      // 바닥: 10mm 눈금. 크기를 눈으로 가늠하게 한다
      const all = new three.Box3(); for (const n of nodes) all.union(n.box);
      // 몸체가 아직 없거나 치수가 숫자가 아니면 바닥 눈금이 NaN이 되어 빈 화면이 된다. 빈 자리로 잡는다
      if (all.isEmpty() || ![all.min.x, all.min.y, all.min.z, all.max.x, all.max.y, all.max.z].every(Number.isFinite)) all.set(new three.Vector3(-50, 0, -50), new three.Vector3(50, 50, 50));
      const span = Math.max(all.max.x - all.min.x, all.max.z - all.min.z);
      const cell = span > 600 || refKind === "body" ? 100 : 10;
      const cells = Math.min(80, Math.max(cell === 10 ? 44 : 20, Math.ceil((span * 2.2) / cell / 2) * 2));
      const grid = new three.GridHelper(cells * cell, cells, "#7fb8ad", "#b9cfca");
      const gridMat = grid.material as T.LineBasicMaterial; gridMat.transparent = true; gridMat.opacity = 0.35;
      grid.position.set((all.min.x + all.max.x) / 2, -0.05, (all.min.z + all.max.z) / 2);
      scene.add(grid); trash.push(grid.geometry, gridMat);

      // 크기를 견줄 손·사람: 기본 제공 사람 몸 에셋에서 가져온다
      const refGroup = new three.Group(); scene.add(refGroup);
      const refMat = keep(new three.MeshStandardMaterial({ color: "#D8C2B0", roughness: 0.9, transparent: true, opacity: 0.9 }));
      let refBox = new three.Box3();
      const fallbackHand = () => {
        const add = (w: number, h: number, d: number, x: number, z: number) => { const m = new three.Mesh(keep(new three.BoxGeometry(w, h, d)), refMat); m.position.set(x, h / 2, z); refGroup.add(m); };
        add(84, 22, 100, 0, 50); [-31, -10, 11, 32].forEach((x, i) => add(17, 16, [70, 82, 76, 60][i], x, -[35, 41, 38, 30][i])); add(20, 18, 60, -56, 40);
      };
      const loadReference = async () => {
        try {
          const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
          const gltf = await new GLTFLoader().loadAsync(HUMAN.url);
          if (disposed) return;
          gltf.scene.updateMatrixWorld(true);
          const meshes: T.Mesh[] = []; gltf.scene.traverse((o) => { if ((o as T.Mesh).isMesh) meshes.push(o as T.Mesh); });
          const whole = new three.Box3().setFromObject(gltf.scene);
          const k = HUMAN.heightMm / (whole.max.y - whole.min.y);
          if (refKind === "body") {
            for (const m of meshes) { m.material = refMat; trash.push(m.geometry); }
            gltf.scene.scale.setScalar(k); refGroup.add(gltf.scene);
            return;
          }
          // 손만 떼어 낸다: 손목에서 손끝 쪽에 있는 삼각형만 남기고, 바닥에 눕힌다
          const mm = (v: readonly number[]) => new three.Vector3(v[0], v[2], v[1]);
          const wrist = mm(HUMAN.wrist), dir = mm(HUMAN.tip).sub(wrist).normalize();
          // 손바닥의 가로 방향은 검지·새끼 손가락 뿌리를 잇는 선이다
          const across = mm(HUMAN.pinky).sub(mm(HUMAN.index));
          const normal = new three.Vector3().crossVectors(dir, across).normalize();
          const side = new three.Vector3().crossVectors(normal, dir).normalize();
          const out: number[] = [];
          const v = new three.Vector3();
          for (const m of meshes) {
            const pos = m.geometry.getAttribute("position"); const index = m.geometry.getIndex();
            const pts: Array<[number, number, number] | null> = [];
            for (let i = 0; i < pos.count; i++) {
              v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).sub(whole.min.clone().setX(0).setZ(0)).multiplyScalar(k).sub(wrist);
              const along = v.dot(dir);
              pts.push(along > -25 && along < 235 && v.length() < 245 ? [-v.dot(side), v.dot(normal), -along] : null);
            }
            const count = index ? index.count : pos.count;
            for (let t = 0; t + 2 < count; t += 3) {
              const tri = [0, 1, 2].map((n) => pts[index ? index.getX(t + n) : t + n]);
              if (tri.every(Boolean)) for (const p of tri) out.push(...p!);
            }
          }
          if (out.length < 900) { fallbackHand(); return; }
          const geo = keep(new three.BufferGeometry());
          geo.setAttribute("position", new three.Float32BufferAttribute(out, 3)); geo.computeVertexNormals(); geo.computeBoundingBox();
          const hand = new three.Mesh(geo, refMat);
          refMat.side = three.DoubleSide;
          const b = geo.boundingBox!;
          hand.position.set(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
          refGroup.add(hand);
        } catch { if (!disposed && refKind === "hand") fallbackHand(); }
      };
      // 견줄 것은 고른 몸체의 오른쪽에, 앞쪽 끝을 맞춰 놓는다(물건을 가리지 않게)
      const placeReference = (target: T.Box3) => {
        refGroup.position.set(0, 0, 0); refGroup.updateMatrixWorld(true);
        refBox = new three.Box3().setFromObject(refGroup);
        if (refBox.isEmpty()) return;
        const w = refBox.max.x - refBox.min.x;
        refGroup.position.set(target.max.x + Math.max(14, w * 0.15) - refBox.min.x, 0, target.max.z - refBox.max.z);
        refGroup.updateMatrixWorld(true);
        refBox = new three.Box3().setFromObject(refGroup);
      };

      let shown: BodyNode[] = nodes;
      const focusBox = () => { const b = new three.Box3(); for (const n of shown) b.union(n.box); return b; };
      const frame = () => {
        const b = focusBox();
        if (live.current.reference && !refBox.isEmpty()) b.union(refBox);
        const lift = live.current.mode === "explode" ? Math.max(...shown.map((n) => n.lidLift)) * live.current.amount : 0;
        b.max.y += lift;
        const center = b.getCenter(new three.Vector3()); const radius = b.getSize(new three.Vector3()).length() / 2;
        const fov = (camera.fov * Math.PI) / 180;
        const fit = radius / Math.sin(Math.min(fov, 2 * Math.atan(Math.tan(fov / 2) * camera.aspect)) / 2);
        const dir = camera.position.clone().sub(controls.target);
        if (dir.lengthSq() < 1) dir.set(0.72, 0.62, 1);
        camera.position.copy(center).add(dir.normalize().multiplyScalar(fit * 1.08));
        camera.near = Math.max(0.5, fit / 100); camera.far = fit * 20; camera.updateProjectionMatrix();
        controls.target.copy(center); controls.minDistance = radius * 0.4; controls.maxDistance = fit * 4; controls.update();
      };

      const applyMode = () => {
        const { mode: md, amount: t } = live.current;
        const b = focusBox();
        cutPlane.constant = md === "cut" && t > 0.01 ? b.max.z - t * (b.max.z - b.min.z) * 0.98 : 1e6;
        const e = md === "explode" ? t : 0;
        for (const n of nodes) {
          if (n.lid) n.lid.position.y = n.lidLift * e;
          for (const it of n.items) it.node.position.y = (it.node.userData.baseY as number) + it.lift * e * 0.55;
        }
      };
      const applyTheme = () => {
        const d = live.current.dark;
        for (const m of shellMats) m.opacity = (d ? 0.5 : 0.42) + ((m.userData.more as number) ?? 0);
        for (const m of lineMats) m.color.set(d ? "#BFEDE4" : "#3C8576");
        gridMat.opacity = d ? 0.22 : 0.35;
      };
      const select = (ids: string[]) => {
        shown = nodes.filter((n) => !ids.length || ids.includes(n.id));
        if (!shown.length) shown = nodes;
        for (const n of nodes) n.group.visible = shown.includes(n);
        placeReference(focusBox());
        applyMode(); frame();
      };

      camera.position.set(0.72, 0.62, 1);
      api.current = {
        select,
        setMode: () => { applyMode(); frame(); },
        // 멈출 때는 남은 돌림(감쇠)을 한 번에 털어 바로 선다
        setSpin: (on) => { controls.autoRotate = on; if (!on) { controls.enableDamping = false; controls.update(); controls.enableDamping = true; } },
        setReference: (on) => { refGroup.visible = on; frame(); },
        setTheme: applyTheme
      };
      controls.autoRotate = live.current.spin;
      refGroup.visible = live.current.reference;
      applyTheme();
      select(live.current.selected);
      void loadReference().then(() => { if (!disposed) select(live.current.selected); });

      // 치수 글자: 고른 몸체의 가로·세로·높이를 모서리 옆에 띄운다
      const tags = labels.current ? Array.from(labels.current.children) as HTMLElement[] : [];
      const p = new three.Vector3();
      const drawLabels = () => {
        const only = shown.length === 1 ? shown[0] : null;
        const lifted = only && live.current.mode === "explode" && live.current.amount > 0.05;
        // 키가 큰 몸체를 옆에서 보면 세 글자가 한 점에 몰린다. 자리를 먼저 다 구한 뒤, 겹치는 글자는 서로 밀어낸다.
        const placed: Array<{ x: number; y: number; w: number }> = [];
        tags.forEach((tag, i) => {
          if (!only || lifted) { tag.style.opacity = "0"; return; }
          const b = only.box;
          if (i === 0) p.set((b.min.x + b.max.x) / 2, b.min.y, b.max.z);
          else if (i === 1) p.set(b.max.x, b.min.y, (b.min.z + b.max.z) / 2);
          else p.set(b.min.x, (b.min.y + b.max.y) / 2, b.max.z);
          p.project(camera);
          const text = String(Math.round(only.size[i] * 10) / 10);
          if (tag.textContent !== text) tag.textContent = text;
          const w = text.length * 7.5 + 16;
          let x = ((p.x + 1) / 2) * el.clientWidth;
          let y = ((1 - p.y) / 2) * el.clientHeight + (i === 2 ? 0 : 14);
          for (let tries = 0; tries < 4; tries++) {
            const hit = placed.find((q) => Math.abs(q.x - x) < (q.w + w) / 2 + 4 && Math.abs(q.y - y) < 24);
            if (!hit) break;
            // 높이 글자는 왼쪽으로, 바닥의 글자는 아래로 비킨다
            if (i === 2) x = hit.x - (hit.w + w) / 2 - 6; else y = hit.y + 26;
          }
          x = Math.min(el.clientWidth - w / 2 - 4, Math.max(w / 2 + 4, x));
          y = Math.min(el.clientHeight - 14, Math.max(14, y));
          placed.push({ x, y, w });
          tag.style.opacity = p.z < 1 ? "1" : "0";
          tag.style.transform = `translate(-50%,-50%) translate(${x}px,${y}px)`;
        });
      };

      let raf = 0;
      const loop = () => {
        raf = requestAnimationFrame(loop);
        try { controls.update(); renderer.render(scene, camera); drawLabels(); } catch { cancelAnimationFrame(raf); recover(); }
      };
      cleanup = () => { cancelAnimationFrame(raf); controls.dispose(); dropWheel(); for (const d of trash) d.dispose(); renderer.dispose(); renderer.domElement.remove(); delete el.dataset.ready; api.current = null; };
      loop();
      el.dataset.ready = "1";
      const resize = new ResizeObserver(() => { if (!el.clientWidth || !el.clientHeight) return; renderer.setSize(el.clientWidth, el.clientHeight); camera.aspect = el.clientWidth / el.clientHeight; camera.updateProjectionMatrix(); frame(); });
      resize.observe(el);
      cleanup = () => { cancelAnimationFrame(raf); resize.disconnect(); controls.dispose(); dropWheel(); for (const d of trash) d.dispose(); renderer.dispose(); renderer.domElement.remove(); delete el.dataset.ready; api.current = null; };
      } catch { recover(); }
    })();
    return () => { disposed = true; cleanup(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [record, failedKey, refKind, attempt, looksKey]);

  const selectedKey = selected.join("|");
  useEffect(() => { api.current?.select(selected); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [selectedKey]);
  useEffect(() => { api.current?.setMode(mode, amount); }, [mode, amount]);
  useEffect(() => { api.current?.setSpin(spin); }, [spin]);
  useEffect(() => { api.current?.setReference(reference); }, [reference]);
  useEffect(() => { api.current?.setTheme(dark); }, [dark]);

  return <div className={css.canvas} ref={mount}><div className={css.dims} ref={labels} aria-hidden="true"><span /><span /><span /></div>
    {broken && <p className={css.nogl} role="status">3D를 그리지 못했어요 <button type="button" className={css.redraw} onClick={() => { tries.current = 0; setBroken(false); setAttempt((n) => n + 1); }}>다시 그리기</button></p>}
  </div>;
}

/** 화면은 밝은 것 하나다. 어두운 목업은 theme="dark"로 고를 때만 (기기 설정을 따라 저절로 바뀌지 않는다) */
function useDark(theme: MockupViewProps["theme"]) {
  return theme === "dark";
}

const BED_ICON: Record<BedFit, keyof typeof ICON> = { flat: "ok", turn: "turn", no: "no" };
const BED_WORD: Record<BedFit, string> = { flat: "가능", turn: "눕혀서", no: "불가" };

export function MockupView({ projectId, record, pieces, source = "record", fit, facts, ownBed, live, reference = "auto", theme = "auto", initialBodyId, className, looks }: MockupViewProps) {
  const dark = useDark(theme);
  const [pick, setPick] = useState<string | null>(initialBodyId ?? (record.bodies.length === 1 ? record.bodies[0].id : null));
  const [mode, setMode] = useState<Mode>("none");
  const [amount, setAmount] = useState(0.5);
  const [spin, setSpin] = useState(false);
  const [refOn, setRefOn] = useState(reference !== "none");
  const [showLive, setShowLive] = useState(false);
  const [openFit, setOpenFit] = useState(false);
  const [openInfo, setOpenInfo] = useState(false);
  const [webgl, setWebgl] = useState(true);

  const body = record.bodies.find((b) => b.id === pick) ?? null;
  const report = useMemo(() => fit ?? checkShape(record), [fit, record]);
  const allFacts = useMemo(() => facts ?? shapePrintFacts(record.bodies), [facts, record]);
  const shownFacts = body ? allFacts.filter((f) => f.bodyId === body.id) : allFacts;
  const totals = shownFacts.length ? printTotals(shownFacts) : null;
  const checks = body ? report.checks.filter((c) => c.bodyId === body.id) : report.checks;
  const failed = useMemo(() => new Set(report.checks.filter((c) => c.level === "fail").flatMap((c) => c.items.map((i) => `${c.bodyId}/${i}`))), [report]);
  const status = body ? report.bodies.find((b) => b.bodyId === body.id)?.status ?? "ok" : report.status;
  const longest = Math.max(...(body ? [body] : record.bodies).flatMap((b) => outerSize(b.shell)));
  const refKind = reference === "body" || (reference !== "hand" && longest >= 450) ? "body" : "hand";
  const doc = useMemo(() => (live && showLive ? liveDocument(live.html, typeof window === "undefined" ? "" : window.location.origin) : ""), [live, showLive]);
  const selected = useMemo(() => (body ? [body.id] : []), [body]);
  const meshed = shownFacts.length > 0 && shownFacts.every((f) => f.source === "mesh");

  const toggle = (m: Mode) => setMode((cur) => (cur === m ? "none" : m));
  const tool = (key: string, label: string, icon: keyof typeof ICON, on: boolean, onClick: () => void) => <button key={key} type="button" className={css.tool} aria-label={label} title={label} aria-pressed={on} onClick={onClick}><I d={ICON[icon]} /></button>;
  const levelIcon = (c: FitCheck) => (c.impossible ? "no" : c.level === "fail" ? "warn" : "info") as keyof typeof ICON;

  return <section className={[css.root, className].filter(Boolean).join(" ")} data-theme={dark ? "dark" : "light"} aria-label="목업">
    <div className={css.stage}>
      {showLive && live
        ? <iframe className={css.live} title={live.title} sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={doc} />
        : webgl
          ? <Stage projectId={projectId} looks={looks} record={record} failed={failed} selected={selected} mode={mode} amount={amount} spin={spin} reference={refOn} refKind={refKind} dark={dark} onFail={() => setWebgl(false)} />
          : <p className={css.nogl}>3D 미지원 기기</p>}

      {record.bodies.length > 1 && !showLive && <div className={css.bodies} role="tablist" aria-label="몸체">
        <button type="button" role="tab" aria-selected={!body} className={css.chip} onClick={() => setPick(null)}>전체</button>
        {record.bodies.map((b) => <button type="button" role="tab" key={b.id} aria-selected={body?.id === b.id} className={css.chip} onClick={() => setPick(b.id)}>{b.name}</button>)}
      </div>}

      <div className={css.tools}>
        {live && tool("live", showLive ? "3D" : "작동", showLive ? "cube" : "play", showLive, () => setShowLive((v) => !v))}
        {!showLive && webgl && <>
          {tool("spin", "회전", spin ? "pause" : "spin", spin, () => setSpin((v) => !v))}
          {tool("cut", "단면", "cut", mode === "cut", () => toggle("cut"))}
          {tool("explode", "분해", "explode", mode === "explode", () => toggle("explode"))}
          {reference !== "none" && tool("ref", "크기 비교", "hand", refOn, () => setRefOn((v) => !v))}
        </>}
      </div>

      {!showLive && <div className={css.corner}>
        <button type="button" className={css.status} data-status={status} aria-expanded={openFit} aria-label="맞음새" title="맞음새" onClick={() => { setOpenFit((v) => !v); setOpenInfo(false); }}>
          <I d={ICON[status === "ok" ? "ok" : status === "impossible" ? "no" : "warn"]} />{checks.length > 0 && <b>{checks.length}</b>}
        </button>
        {totals && <button type="button" className={css.more} aria-expanded={openInfo} aria-label="어림 기준" title="어림 기준" onClick={() => { setOpenInfo((v) => !v); setOpenFit(false); }}><span aria-hidden="true">±</span></button>}
      </div>}
      {mode !== "none" && !showLive && webgl && <input className={css.slider} type="range" min="0" max="1" step="0.01" value={amount} aria-label={mode === "cut" ? "단면" : "분해"} onChange={(e) => setAmount(Number(e.target.value))} />}
      {source !== "record" && !showLive && <span className={css.rough}>어림</span>}
    </div>

    {/* 누른 자리 바로 아래에 편다: 표 아래에 두면 휴대폰에서는 접힌 곳에 나와 아무 일도 안 한 것처럼 보인다 */}
    {/* 걸리는 곳이 없을 때도 눌리면 그렇다고 말한다(눌러도 아무 일이 없으면 고장으로 보인다) */}
    {openFit && checks.length === 0 && <ul className={css.checks}><li data-level="ok"><I d={ICON.ok} /><span>안에 넣을 부품이 다 들어가요. 걸리는 곳이 없어요.</span></li></ul>}
    {openFit && checks.length > 0 && <ul className={css.checks}>
      {[...checks].sort((a, b) => Number(b.impossible) - Number(a.impossible) || (a.level === b.level ? 0 : a.level === "fail" ? -1 : 1)).map((c) => <li key={c.id} data-level={c.impossible ? "impossible" : c.level}><I d={ICON[levelIcon(c)]} /><span>{!body && c.bodyId ? `${record.bodies.find((b) => b.id === c.bodyId)?.name} · ` : ""}{c.message}</span></li>)}
      {(body ? report.bodies.filter((b) => b.bodyId === body.id) : report.bodies).filter((b) => b.needInner).map((b) => <li key={`need-${b.bodyId}`} data-level="need"><I d={ICON.ruler} /><span>안쪽 {b.needInner!.join(" × ")}mm 필요</span></li>)}
    </ul>}
    <div className={css.facts}>
      <div className={css.fact} title={body ? "크기 (mm)" : pieces?.length ? pieces.join(" · ") : "몸체"}><I d={body ? ICON.ruler : ICON.cube} /><small className={css.cap}>{body ? "크기" : pieces?.length ? "출력물" : "몸체"}</small><b>{body ? sizeLabel(outerSize(body.shell)) : pieces?.length ? `${pieces.length}조각` : `${record.bodies.length}개`}</b>{body && <small>mm</small>}</div>
      {totals && <>
        <div className={css.fact} title="프린터 판">
          <I d={ICON.bed} /><small className={css.cap}>프린터 판</small>
          {(["220", "256"] as const).map((id) => <span key={id} className={css.bed} data-fit={totals.worstBed[id]} title={`${id}mm 판 ${BED_WORD[totals.worstBed[id]]}`}><b>{id}</b><I d={ICON[BED_ICON[totals.worstBed[id]]]} /></span>)}
          {ownBed && (() => { const rank = { flat: 0, turn: 1, no: 2 }; const worst = shownFacts.map((f) => ownBed.fits[f.id] ?? "flat").reduce<BedFit>((a, b) => (rank[b] > rank[a] ? b : a), "flat"); return <span className={css.bed} data-fit={worst} title={`내 프린터 ${ownBed.size.join("×")}mm ${BED_WORD[worst]}`}><b>내 것</b><I d={ICON[BED_ICON[worst]]} /></span>; })()}
        </div>
        <div className={css.fact} title="필라멘트"><I d={ICON.weight} /><small className={css.cap}>필라멘트</small><b>{rangeText(gramsText(totals.grams.low), gramsText(totals.grams.high))}</b></div>
        <div className={css.fact} title="출력 시간"><I d={ICON.clock} /><small className={css.cap}>출력</small><b>{rangeText(durationText(totals.minutes.low), durationText(totals.minutes.high))}</b></div>
      </>}
    </div>


    {openInfo && totals && <div className={css.info}>
      <p>{meshed ? "제작 파일 기준" : "치수 기준"} · 층 {PRINT_MODEL.layerMm}mm · 속 {PRINT_MODEL.infill * 100}%{looks ? "" : " · PLA"}</p>
      <p>무게 ±{PRINT_MODEL.gramsError * 100}% · 시간 −25~+40% · 빠른 기기 {durationText(totals.fastMinutes)}{totals.supports ? " · 받침 필요" : ""}</p>
      {shownFacts.length > 1 && <ul>{shownFacts.map((f) => <li key={f.id}><span>{f.name}{f.count > 1 ? ` ×${f.count}` : ""}</span><span>{sizeLabel(f.sizeMm)}</span><span>{gramsText(f.grams.mid)}</span><span>{durationText(f.minutes.mid)}</span></li>)}</ul>}
    </div>}
  </section>;
}

type Loaded = { record: ShapeRecord | null; source: ShapeSource; fit: FitReport | null; facts: PrintFact[]; ownBed: MockupViewProps["ownBed"] };

/** 프로젝트의 목업: /api/projects/[id]/shape 를 읽어 그린다. revision이 바뀌면 다시 읽는다 */
export function ProjectMockup({ projectId, revision, live, reference, theme, className }: { projectId: string; revision?: string | number; live?: MockupViewProps["live"]; reference?: MockupViewProps["reference"]; theme?: MockupViewProps["theme"]; className?: string }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let off = false;
    setFailed(false);
    fetch(`/api/projects/${encodeURIComponent(projectId)}/shape`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status))))).then((d: Loaded) => { if (!off) setData(d); }).catch(() => { if (!off) setFailed(true); });
    return () => { off = true; };
  }, [projectId, revision]);
  if (failed) return <p className={css.empty}>불러오지 못했어요</p>;
  if (!data) return <div className={css.empty} aria-busy="true" />;
  if (!data.record) return <p className={css.empty}>아직 모양이 없어요</p>;
  return <MockupView projectId={projectId} record={data.record} source={data.source} fit={data.fit ?? undefined} facts={data.facts} ownBed={data.ownBed} live={live} reference={reference} theme={theme} className={className} />;
}

export type { ShapeBody, ShapeRecord };
