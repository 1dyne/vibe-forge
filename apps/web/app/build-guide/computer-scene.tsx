"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { pageFirstWheel } from "../../lib/scene-wheel";
import type * as T from "three";
import { computerStage, type Stage, type StageInput, type Vec } from "../../lib/bench/computer-models";
import { drawnStage, FOV, frameStage, placeLabels, type Size, type View } from "../../lib/build-guide/frame";
import { IconRedo } from "./icons";
import s from "./build-guide.module.css";

// 리눅스 컴퓨터 조립 단계의 3D. 보드·케이스·카드·전원 어댑터를 실제 크기의 단순한 모양으로 놓고,
// 이번 단계에 움직이는 것 하나(카드, 보드, 팬 선, 뚜껑, 전원 선)를 제자리로 가져가며 짚는 자리를 빛낸다.
// 모양과 자리는 lib/bench/computer-models.ts가 정한다(여기는 그리기만 한다).

const v3 = (three: typeof T, p: Vec) => new three.Vector3(p[0], p[2], -p[1]);
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export default function ComputerStage({ input, stage: given, line = 0, stepId, big, onFail }: { /** 지금 보는 줄. 줄마다 그림이 다른 단계가 쓴다 */ line?: number; /** 컴퓨터 조립 단계의 입력 */ input?: StageInput; /** 이미 지은 장면(몸체 조립 단계) */ stage?: Stage; stepId: string; big: boolean; onFail: () => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const labelBox = useRef<HTMLDivElement>(null);
  const lineBox = useRef<SVGSVGElement>(null);
  const [ready, setReady] = useState(false);
  const [replay, setReplay] = useState(0);
  const stage = useMemo(() => { if (given) return drawnStage(given); const all = computerStage(input!); return all.lines?.[line] ?? all; }, [given, input, line]);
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

        const camera = new three.PerspectiveCamera(FOV, 1, 1, 4000);
        const controls = new OrbitControls(camera, renderer.domElement);
        const dropWheel = pageFirstWheel(el, renderer.domElement);
        controls.enableDamping = true; controls.enablePan = false; controls.rotateSpeed = 0.5; controls.zoomSpeed = 0.8; controls.maxPolarAngle = Math.PI * 0.62;
        const labels = labelBox.current ? Array.from(labelBox.current.children) as HTMLElement[] : [];
        const lines = lineBox.current ? Array.from(lineBox.current.children) as SVGLineElement[] : [];
        // 크게 볼 때 그림 아래의 할 일 글: 줄 수만큼 자리를 비운다
        const caption = big ? el.parentElement?.querySelector<HTMLElement>("[data-caption]") ?? null : null;
        const room = () => ({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight), floor: caption ? Math.max(20, el.getBoundingClientRect().bottom - caption.getBoundingClientRect().top + 8) : big ? 20 : 6, big });
        let sizes: Size[] = [], space = room();
        const frame = () => {
          space = room(); sizes = labels.map((n) => [n.offsetWidth, n.offsetHeight]);
          renderer.setSize(space.w, space.h, false);
          camera.aspect = space.w / space.h; camera.updateProjectionMatrix();
          const v = frameStage(stage, space, sizes), aim = v3(three, v.target);
          camera.position.copy(aim).add(v3(three, v.dir).multiplyScalar(v.dist));
          controls.target.copy(aim); controls.minDistance = v.dist * 0.3; controls.maxDistance = v.dist * 2.2; controls.update();
        };
        frame();
        const ro = new ResizeObserver(frame); ro.observe(el); if (caption) ro.observe(caption);
        // 글꼴이 늦게 오면 이름표 칸의 크기가 달라진다
        void document.fonts?.ready.then(() => { if (!disposed) frame(); });

        const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        const chosen: number[] = [];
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
          // 이름표: 3D의 자리를 화면 자리로 옮기고, 칸 밖으로 나가거나 겹치거나 짚는 곳을 덮지 않게 민다
          const off = camera.position.clone().sub(controls.target), dist = off.length(), at = controls.target;
          const view: View = { target: [at.x, -at.z, at.y], dist, dir: [off.x / dist, -off.z / dist, off.y / dist], w: space.w, h: space.h };
          placeLabels(stage, view, space, sizes, chosen).forEach((b, i) => {
            const node = labels[i], line = lines[i]; if (!node) return;
            node.style.transform = `translate(${Math.round(b.x)}px, ${Math.round(b.y)}px)`; node.style.opacity = b.hide ? "0" : "1";
            if (line) { const cx = b.x + b.w / 2, cy = b.y + b.h / 2, far = !b.hide && (Math.abs(cx - b.px) > b.w / 2 + 4 || Math.abs(cy - b.py) > b.h / 2 + 4); line.style.opacity = far ? "1" : "0"; line.setAttribute("x1", String(b.px)); line.setAttribute("y1", String(b.py)); line.setAttribute("x2", String(cx)); line.setAttribute("y2", String(cy)); }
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

  // 단추 줄은 그림 밖에 있다: 그림 위에 띄우면 이름표와 부품을 덮는다
  return (<>
    <div className={s.sceneTools}>
      <button type="button" onClick={() => setReplay((n) => n + 1)} aria-label="다시 보기"><IconRedo size={15} />다시</button>
    </div>
    <div className={s.scene3d} ref={mount} data-ready={ready} data-step={stepId} data-view={stage.view} role="img" aria-label={`3D 그림: ${stage.labels.filter((l) => l.tone !== "tick").map((l) => l.text).join(", ")}`}>
      {!ready && <div className={s.sceneWait} aria-busy="true" />}
      <svg className={`${s.pcLabels} ${s.pcLines}`} ref={lineBox} aria-hidden="true">{stage.labels.map((_, i) => <line key={i} style={{ opacity: 0 }} />)}</svg>
      <div className={s.pcLabels} ref={labelBox} aria-hidden="true">
        {stage.labels.map((l, i) => <span key={`${stage.view}-${i}`} className={s.pcLabel} data-tone={l.tone} data-hot={l.hot} data-short={(l.tone === "pin" && l.text.length <= 2) || undefined}>{l.text}</span>)}
      </div>
    </div>
  </>);
}
