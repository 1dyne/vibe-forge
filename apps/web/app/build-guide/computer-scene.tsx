"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { pageFirstWheel } from "../../lib/scene-wheel";
import type * as T from "three";
import { computerStage, type Stage, type StageInput, type Vec } from "../../lib/bench/computer-models";
import { IconRedo } from "./icons";
import s from "./build-guide.module.css";

// 리눅스 컴퓨터 조립 단계의 3D. 보드·케이스·카드·전원 어댑터를 실제 크기의 단순한 모양으로 놓고,
// 이번 단계에 움직이는 것 하나(카드, 보드, 팬 선, 뚜껑, 전원 선)를 제자리로 가져가며 짚는 자리를 빛낸다.
// 모양과 자리는 lib/bench/computer-models.ts가 정한다(여기는 그리기만 한다).

const v3 = (three: typeof T, p: Vec) => new three.Vector3(p[0], p[2], -p[1]);
/** 이름표가 비켜 갈 자리(이름표 크기의 몇 배만큼): 가까운 것부터 */
const AROUND: Array<[number, number]> = [[0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1], [0, -2], [0, 2], [2, 0], [-2, 0], [1, -2], [-1, -2], [1, 2], [-1, 2], [0, -3], [0, 3], [2, -2], [-2, -2], [2, 2], [-2, 2], [0, 4], [0, -4]];
const TONE_ORDER = ["pin", "do", "part", "tick"];
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export default function ComputerStage({ input, stage: given, line = 0, stepId, big, onFail }: { /** 지금 보는 줄. 줄마다 그림이 다른 단계가 쓴다 */ line?: number; /** 컴퓨터 조립 단계의 입력 */ input?: StageInput; /** 이미 지은 장면(몸체 조립 단계) */ stage?: Stage; stepId: string; big: boolean; onFail: () => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const labelBox = useRef<HTMLDivElement>(null);
  const lineBox = useRef<SVGSVGElement>(null);
  const [ready, setReady] = useState(false);
  const [replay, setReplay] = useState(0);
  const stage = useMemo(() => { if (given) return given; const all = computerStage(input!); return all.lines?.[line] ?? all; }, [given, input, line]);
  const key = useMemo(() => JSON.stringify(stage), [stage]);
  const failRef = useRef(onFail); failRef.current = onFail;

  useEffect(() => {
    let disposed = false;
    let stop = () => {};
    (async () => {
      try {
        const three = await import("three");
        const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
        const el = mount.current;
        if (disposed || !el) return;
        const renderer = new three.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setClearColor(0xe9e5dd);
        el.prepend(renderer.domElement);
        const scene = new three.Scene();
        scene.add(new three.HemisphereLight(0xffffff, 0xb9b2a4, 1.15));
        const sun = new three.DirectionalLight(0xffffff, 1.5); sun.position.set(-60, 140, stage.look.dir[1] > 0 ? -90 : 90); scene.add(sun);
        const fill = new three.DirectionalLight(0xffffff, 0.5); fill.position.set(90, 60, stage.look.dir[1] > 0 ? 40 : -40); scene.add(fill);
        const desk = new three.Mesh(new three.PlaneGeometry(1200, 1200), new three.MeshStandardMaterial({ color: 0xded8cc, roughness: 1 }));
        desk.rotation.x = -Math.PI / 2; desk.position.y = -0.3; scene.add(desk);

        const moving: Array<{ group: T.Group; at: T.Vector3; from: T.Vector3 }> = [];
        for (const item of stage.items) {
          const group = new three.Group();
          for (const p of item.prims) {
            const len = p.axis === "x" ? p.size[0] : p.axis === "y" ? p.size[1] : p.size[2], dia = p.axis === "x" ? p.size[1] : p.size[0];
            const geo = p.shape === "cyl" ? new three.CylinderGeometry((dia / 2) * (p.taper ?? 1), dia / 2, len, 28) : new three.BoxGeometry(p.size[0], p.size[2], p.size[1]);
            if (p.shape === "cyl" && p.axis === "x") geo.rotateZ(-Math.PI / 2); else if (p.shape === "cyl" && p.axis === "y") geo.rotateX(-Math.PI / 2);
            const opacity = (p.opacity ?? 1) * (item.dim ? 0.35 : 1);
            const mat = new three.MeshStandardMaterial({ color: p.color, roughness: 0.62, metalness: /^#c9ced3$|^#aeb4ba$/i.test(p.color) ? 0.55 : 0.05, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
            const mesh = new three.Mesh(geo, mat);
            mesh.position.copy(v3(three, p.at));
            group.add(mesh);
          }
          if (item.dots?.length) {
            const dots = new three.InstancedMesh(new three.BoxGeometry(1.05, 0.1, 1.05), new three.MeshBasicMaterial({ color: 0x6f757a }), item.dots.length), m4 = new three.Matrix4();
            item.dots.forEach((p, i) => dots.setMatrixAt(i, m4.setPosition(v3(three, p)))); group.add(dots);
          }
          const at = v3(three, item.at);
          group.position.copy(at);
          scene.add(group);
          if (item.from) moving.push({ group, at, from: v3(three, item.from) });
        }
        // 휘는 선. 이번 단계의 선은 늘 다 보이고, 밝은 토막이 한쪽 끝에서 다른 끝으로 지나간다
        const growing: Array<{ geo: T.TubeGeometry; count: number; ring: number }> = [];
        for (const r of stage.ropes ?? []) {
          const curve = new three.CatmullRomCurve3(r.pts.map((p) => v3(three, p)), false, "centripetal");
          const geo = new three.TubeGeometry(curve, Math.max(24, r.pts.length * 10), r.r, 8, false);
          const mesh = new three.Mesh(geo, new three.MeshStandardMaterial({ color: r.color, roughness: 0.55, transparent: !!r.dim, opacity: r.dim ? 0.35 : 1 }));
          scene.add(mesh);
          if (r.fresh) {
            const seg = Math.max(24, r.pts.length * 10), glow = new three.TubeGeometry(curve, seg, r.r * 1.35, 8, false), mat = new three.MeshBasicMaterial({ color: new three.Color(r.color).lerp(new three.Color(0xffffff), 0.6) });
            const run = new three.Mesh(glow, mat); run.visible = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches; scene.add(run); growing.push({ geo: glow, count: glow.index!.count, ring: glow.index!.count / seg });
          }
        }
        const marks = stage.marks.map((m) => {
          const geo = new three.BoxGeometry(m.size[0], m.size[2], m.size[1]);
          const fillMat = new three.MeshBasicMaterial({ color: 0xff9d1c, transparent: true, opacity: 0.35, depthTest: false });
          const box = new three.Mesh(geo, fillMat); box.position.copy(v3(three, m.at)); box.renderOrder = 5; scene.add(box);
          const line = new three.LineSegments(new three.EdgesGeometry(geo), new three.LineBasicMaterial({ color: 0xe2562d, depthTest: false }));
          line.position.copy(box.position); line.renderOrder = 6; scene.add(line);
          return { box, fillMat };
        });
        const arrows = stage.arrows.map((a) => {
          const from = v3(three, a.from), to = v3(three, a.to);
          const dir = to.clone().sub(from); const len = dir.length(); dir.normalize();
          const group = new three.Group();
          const mat = new three.MeshBasicMaterial({ color: 0xe2562d, depthTest: false });
          const head = Math.min(5, len * 0.35), r = Math.max(0.5, len * 0.028);
          const shaft = new three.Mesh(new three.CylinderGeometry(r, r, len - head, 12), mat); shaft.position.y = (len - head) / 2;
          const cone = new three.Mesh(new three.ConeGeometry(r * 2.6, head, 16), mat); cone.position.y = len - head / 2;
          shaft.renderOrder = 7; cone.renderOrder = 7;
          group.add(shaft, cone);
          group.quaternion.setFromUnitVectors(new three.Vector3(0, 1, 0), dir);
          group.position.copy(from); scene.add(group);
          return { group, from, dir };
        });

        const camera = new three.PerspectiveCamera(32, 1, 1, 4000);
        const center = v3(three, stage.look.center);
        const dir = v3(three, stage.look.dir).normalize();
        const controls = new OrbitControls(camera, renderer.domElement);
        const dropWheel = pageFirstWheel(el, renderer.domElement);
        controls.enableDamping = true; controls.enablePan = false; controls.rotateSpeed = 0.5; controls.zoomSpeed = 0.8; controls.maxPolarAngle = Math.PI * 0.62;
        // 놓인 것(움직이기 시작하는 자리까지)이 다 들어와야 하는 점들
        const all8: T.Vector3[] = [], must = all8;
        if (stage.near?.length) for (const p of stage.near) must.push(v3(three, p));
        else for (const item of stage.items) for (const p of item.prims) for (const o of item.from ? [item.at, item.from] : [item.at]) for (let k = 0; k < 8; k++) must.push(v3(three, [o[0] + p.at[0] + (k & 1 ? 0.5 : -0.5) * p.size[0], o[1] + p.at[1] + (k & 2 ? 0.5 : -0.5) * p.size[1], o[2] + p.at[2] + (k & 4 ? 0.5 : -0.5) * p.size[2]]));
        if (!stage.sideLabels && !stage.near?.length) for (const l of stage.labels) if (l.tone !== "tick" && l.tone !== "pin") must.push(v3(three, l.at));
        if (!stage.near?.length) for (const r of stage.ropes ?? []) for (const p of r.pts) must.push(v3(three, p));
        /** 점들이 다 보이는 가장 가까운 거리와, 화면 한가운데에 오게 할 곳. 위쪽 단추 자리는 비운다 */
        const fitAll = (h: number, must: T.Vector3[] = all8): { dist: number; target: T.Vector3 } => {
          const target = center.clone(), right = new three.Vector3().crossVectors(new three.Vector3(0, 1, 0), dir).normalize(), up = new three.Vector3().crossVectors(dir, right).normalize();
          const top = 1 - (2 * 50) / h, bottom = big ? -1 + (2 * 96) / h : -0.95, side = stage.sideLabels ? 0.72 : 0.95; let dist = stage.look.radius * 3;
          for (let n = 0; n < 14; n++) {
            camera.position.copy(target).add(dir.clone().multiplyScalar(dist)); camera.lookAt(target); camera.updateMatrixWorld();
            let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
            for (const p of must) { const q = p.clone().project(camera); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
            const tan = Math.tan((camera.fov * Math.PI) / 360);
            target.add(right.clone().multiplyScalar(((x0 + x1) / 2) * tan * camera.aspect * dist)).add(up.clone().multiplyScalar(((y0 + y1) / 2 - (top + bottom) / 2) * tan * dist));
            dist *= Math.min(1.8, Math.max(0.5, Math.max((x1 - x0) / (2 * side), (y1 - y0) / (top - bottom))));
          }
          return { dist: dist * 1.02, target };
        };
        /** 크게 보기인데 칸이 세로로 길면 가로에 맞춰서는 커지지 않는다: 이번에 짚는 곳들이 둘레 여백과 함께 다 들어오게 맞춘다 */
        const closer = (all: { dist: number; target: T.Vector3 }, h: number) => {
          if (!big || camera.aspect >= 0.8 || !(stage.marks.length || stage.arrows.length)) return all;
          const hot: T.Vector3[] = [], pad = Math.max(5, stage.look.radius * 0.1);
          for (const m of stage.marks) for (let k = 0; k < 8; k++) hot.push(v3(three, [0, 1, 2].map((j) => m.at[j] + ((k >> j) & 1 ? 1 : -1) * (m.size[j] / 2 + pad)) as Vec));
          for (const r of stage.ropes ?? []) if (r.fresh) for (const p of r.pts) hot.push(v3(three, p));
          // 몸체에 넣는 그림: 들어가는 물건이 처음부터 끝까지 보여야 한다
          if (stage.view === "body") for (const a of stage.arrows) hot.push(v3(three, a.from), v3(three, a.to));
          for (const l of stage.labels) if (l.tone === "do") hot.push(v3(three, l.at));
          const near = fitAll(h, hot);
          return near.dist >= all.dist ? all : { dist: Math.max(near.dist, all.dist * (stage.view === "body" ? 0.6 : 0.42)), target: near.target };
        };
        const frame = () => {
          const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
          renderer.setSize(w, h, false);
          camera.aspect = w / h; camera.updateProjectionMatrix();
          const half = (camera.fov * Math.PI) / 360;
          // 세로·가로 가운데 좁은 쪽에 맞춘다(휴대폰의 좁은 칸에서도 잘리지 않게)
          const all = stage.fit || big || stage.view !== "card" ? closer(fitAll(h), h) : null;
          const dist = all?.dist ?? (stage.look.radius / Math.sin(Math.min(half, Math.atan(Math.tan(half) * camera.aspect)))) * 0.9;
          const aim = all?.target ?? center;
          camera.position.copy(aim).add(dir.clone().multiplyScalar(dist));
          controls.target.copy(aim); controls.minDistance = dist * 0.3; controls.maxDistance = dist * 2.2; controls.update();
        };
        frame();
        const ro = new ResizeObserver(frame); ro.observe(el);

        const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        const labels = labelBox.current ? Array.from(labelBox.current.children) as HTMLElement[] : [];
        const lines = lineBox.current ? Array.from(lineBox.current.children) as SVGLineElement[] : [];
        const sizes = stage.labels.map(() => [0, 0]), chosen: Array<[number, number]> = stage.labels.map(() => [0, -1]);
        // 할 일을 말하는 이름표가 먼저 자리를 잡는다
        const order = stage.labels.map((_, i) => i).sort((a, b) => TONE_ORDER.indexOf(stage.labels[a].tone) - TONE_ORDER.indexOf(stage.labels[b].tone));
        const points = stage.labels.map((l) => v3(three, l.at));
        const t0 = performance.now();
        let raf = 0, first = true;
        const tick = (now: number) => {
          const cycle = 4.2, t = still ? 1 : (((now - t0) / 1000) % cycle) / cycle;
          const k = ease(Math.min(1, Math.max(0, (t - 0.12) / 0.4)));
          for (const m of moving) m.group.position.lerpVectors(m.from, m.at, k);
          for (const g of growing) { const n = Math.round(g.count / g.ring), len = Math.max(3, Math.round(n * 0.14)), at = Math.round(k * (n + len)) - len; g.geo.setDrawRange(Math.max(0, at) * g.ring, k <= 0 || k >= 1 ? 0 : Math.max(0, Math.min(n, at + len) - Math.max(0, at)) * g.ring); }
          const pulse = 0.5 + 0.5 * Math.sin(now / 260);
          for (const m of marks) m.fillMat.opacity = 0.18 + 0.32 * pulse;
          for (const a of arrows) a.group.position.copy(a.from).add(a.dir.clone().multiplyScalar(still ? 0 : 2.2 * pulse));
          controls.update();
          renderer.render(scene, camera);
          // 이름표: 3D의 자리를 화면 자리로 옮기고, 칸 밖으로 나가거나 겹치지 않게 민다
          const w = el.clientWidth, h = el.clientHeight;
          const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
          const floor = big ? 92 : 6;
          order.forEach((i) => {
            const node = labels[i], pin = stage.labels[i].tone === "pin", tick = pin || stage.labels[i].tone === "tick", p = points[i].clone().project(camera);
            const lw = sizes[i][0] || (sizes[i][0] = node.offsetWidth), lh = sizes[i][1] || (sizes[i][1] = node.offsetHeight);
            const px = ((p.x + 1) / 2) * w, py = ((1 - p.y) / 2) * h;
            const fix = (x: number, y: number) => ({ x: Math.min(Math.max(x - lw / 2, 6), w - lw - 6), y: Math.min(Math.max(y - lh / 2, 48), h - lh - floor) });
            // 안쪽 부품이 여럿인 그림은 이름표를 양옆으로 빼고 선으로 잇는다(부품을 덮지 않게)
            const left = stage.sideLabels === "L" || (stage.sideLabels !== "R" && px < w / 2), ax = !tick && stage.sideLabels ? (left ? lw / 2 + 6 : w - lw / 2 - 6) : px;
            let spot = tick ? { x: px - lw / 2, y: py - lh / 2 } : fix(ax, py);
            // 제자리가 비지 않으면 가까운 빈자리를 둘레에서 찾는다(지난번에 고른 쪽을 먼저 본다: 돌릴 때 튀지 않게)
            // 줄 번호·옆 핀 이름은 칸 밖이거나 할 일 이름표에 깔리면 숨긴다(잘린 글자를 보이지 않는다)
            const hide = pin ? spot.x + lw < 0 || spot.x > w || spot.y < 0 || spot.y > h - floor : tick && (spot.x < 2 || spot.x + lw > w - 2 || spot.y < 4 || spot.y + lh > h - floor || placed.some((r) => spot.x < r.x + r.w && spot.x + lw > r.x && spot.y < r.y + r.h && spot.y + lh > r.y));
            if (pin && !hide) placed.push({ ...spot, w: lw, h: lh });
            if (!tick) {
              const clash = (q: { x: number; y: number }) => placed.some((r) => q.x < r.x + r.w + 3 && q.x + lw + 3 > r.x && q.y < r.y + r.h + 3 && q.y + lh + 3 > r.y);
              // 옆에 세우는 이름표는 그쪽이 다 찼으면 건너편으로 간다
              if (clash(spot)) for (const x of stage.sideLabels ? [ax, w - ax] : [px]) { let found = false; for (const [dx, dy] of [chosen[i], ...AROUND]) { const q = stage.sideLabels ? fix(x, py + dy * (lh + 4) + dx * (lh / 2)) : fix(x + dx * (lw * 0.55), py + dy * (lh + 4)); if (!clash(q)) { spot = q; chosen[i] = [dx, dy]; found = true; break; } } if (found) break; }
              placed.push({ ...spot, w: lw, h: lh });
            }
            node.style.transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px)`;
            node.style.opacity = p.z < 1 && !hide ? "1" : "0";
            const line = lines[i];
            if (line) { const cx = spot.x + lw / 2, cy = spot.y + lh / 2, far = !tick && (Math.abs(cx - px) > lw / 2 + 4 || Math.abs(cy - py) > lh / 2 + 4); line.style.opacity = far ? "1" : "0"; line.setAttribute("x1", String(px)); line.setAttribute("y1", String(py)); line.setAttribute("x2", String(cx)); line.setAttribute("y2", String(cy)); }
          });
          if (first) { first = false; if (!disposed) setReady(true); }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        stop = () => {
          cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); dropWheel();
          scene.traverse((o) => { const m = o as T.Mesh; m.geometry?.dispose?.(); const mat = m.material as T.Material | T.Material[] | undefined; if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.(); });
          renderer.dispose(); renderer.domElement.remove();
        };
        if (disposed) stop();
      } catch (e) {
        console.error(e);
        if (!disposed) failRef.current();
      }
    })();
    return () => { disposed = true; stop(); setReady(false); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, replay, big]);

  return (
    <div className={s.scene3d} ref={mount} data-ready={ready} data-step={stepId} data-view={stage.view} role="img" aria-label={`3D 그림: ${stage.labels.filter((l) => l.tone !== "tick").map((l) => l.text).join(", ")}`}>
      {!ready && <div className={s.sceneWait} aria-busy="true" />}
      <svg className={`${s.pcLabels} ${s.pcLines}`} ref={lineBox} aria-hidden="true">{stage.labels.map((_, i) => <line key={i} style={{ opacity: 0 }} />)}</svg>
      <div className={s.pcLabels} ref={labelBox} aria-hidden="true">
        {stage.labels.map((l, i) => <span key={`${stage.view}-${i}`} className={s.pcLabel} data-tone={l.tone} data-hot={l.hot}>{l.text}</span>)}
      </div>
      <div className={s.sceneTools}>
        <button type="button" onClick={() => setReplay((n) => n + 1)} aria-label="다시 보기"><IconRedo size={15} />다시</button>
      </div>
    </div>
  );
}
