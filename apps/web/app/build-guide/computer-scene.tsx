"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type * as T from "three";
import { computerStage, type Stage, type StageInput, type Vec } from "../../lib/bench/computer-models";
import { IconRedo } from "./icons";
import s from "./build-guide.module.css";

// 리눅스 컴퓨터 조립 단계의 3D. 보드·케이스·카드·전원 어댑터를 실제 크기의 단순한 모양으로 놓고,
// 이번 단계에 움직이는 것 하나(카드, 보드, 팬 선, 뚜껑, 전원 선)를 제자리로 가져가며 짚는 자리를 빛낸다.
// 모양과 자리는 lib/bench/computer-models.ts가 정한다(여기는 그리기만 한다).

const v3 = (three: typeof T, p: Vec) => new three.Vector3(p[0], p[2], -p[1]);
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

export default function ComputerStage({ input, stage: given, stepId, big, onFail }: { /** 컴퓨터 조립 단계의 입력 */ input?: StageInput; /** 이미 지은 장면(몸체 조립 단계) */ stage?: Stage; stepId: string; big: boolean; onFail: () => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const labelBox = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [replay, setReplay] = useState(0);
  const stage = useMemo(() => given ?? computerStage(input!), [given, input]);
  const key = useMemo(() => JSON.stringify(given ?? input), [given, input]);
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
        const sun = new three.DirectionalLight(0xffffff, 1.5); sun.position.set(-60, 140, 90); scene.add(sun);
        const fill = new three.DirectionalLight(0xffffff, 0.5); fill.position.set(90, 60, -40); scene.add(fill);
        const desk = new three.Mesh(new three.PlaneGeometry(1200, 1200), new three.MeshStandardMaterial({ color: 0xded8cc, roughness: 1 }));
        desk.rotation.x = -Math.PI / 2; desk.position.y = -0.3; scene.add(desk);

        const moving: Array<{ group: T.Group; at: T.Vector3; from: T.Vector3 }> = [];
        for (const item of stage.items) {
          const group = new three.Group();
          for (const p of item.prims) {
            const geo = p.shape === "cyl" ? new three.CylinderGeometry(p.size[0] / 2, p.size[0] / 2, p.size[2], 28) : new three.BoxGeometry(p.size[0], p.size[2], p.size[1]);
            const opacity = (p.opacity ?? 1) * (item.dim ? 0.35 : 1);
            const mat = new three.MeshStandardMaterial({ color: p.color, roughness: 0.62, metalness: /^#c9ced3$|^#aeb4ba$/i.test(p.color) ? 0.55 : 0.05, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 });
            const mesh = new three.Mesh(geo, mat);
            mesh.position.copy(v3(three, p.at));
            group.add(mesh);
          }
          const at = v3(three, item.at);
          group.position.copy(at);
          scene.add(group);
          if (item.from) moving.push({ group, at, from: v3(three, item.from) });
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
        controls.enableDamping = true; controls.enablePan = false; controls.maxPolarAngle = Math.PI * 0.62;
        const frame = () => {
          const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
          renderer.setSize(w, h, false);
          camera.aspect = w / h; camera.updateProjectionMatrix();
          const half = (camera.fov * Math.PI) / 360;
          // 세로·가로 가운데 좁은 쪽에 맞춘다(휴대폰의 좁은 칸에서도 잘리지 않게)
          const dist = (stage.look.radius / Math.sin(Math.min(half, Math.atan(Math.tan(half) * camera.aspect)))) * 0.9;
          camera.position.copy(center).add(dir.clone().multiplyScalar(dist));
          controls.target.copy(center); controls.minDistance = dist * 0.3; controls.maxDistance = dist * 2.2; controls.update();
        };
        frame();
        const ro = new ResizeObserver(frame); ro.observe(el);

        const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
        const labels = labelBox.current ? Array.from(labelBox.current.children) as HTMLElement[] : [];
        const points = stage.labels.map((l) => v3(three, l.at));
        const t0 = performance.now();
        let raf = 0, first = true;
        const tick = (now: number) => {
          const cycle = 4.2, t = still ? 1 : (((now - t0) / 1000) % cycle) / cycle;
          const k = ease(Math.min(1, Math.max(0, (t - 0.12) / 0.4)));
          for (const m of moving) m.group.position.lerpVectors(m.from, m.at, k);
          const pulse = 0.5 + 0.5 * Math.sin(now / 260);
          for (const m of marks) m.fillMat.opacity = 0.18 + 0.32 * pulse;
          for (const a of arrows) a.group.position.copy(a.from).add(a.dir.clone().multiplyScalar(still ? 0 : 2.2 * pulse));
          controls.update();
          renderer.render(scene, camera);
          // 이름표: 3D의 자리를 화면 자리로 옮기고, 칸 밖으로 나가거나 겹치지 않게 민다
          const w = el.clientWidth, h = el.clientHeight;
          const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
          labels.forEach((node, i) => {
            const p = points[i].clone().project(camera);
            const lw = node.offsetWidth, lh = node.offsetHeight;
            let x = Math.min(Math.max(((p.x + 1) / 2) * w - lw / 2, 6), w - lw - 6);
            let y = Math.min(Math.max(((1 - p.y) / 2) * h - lh / 2, 6), h - lh - 50);
            for (let n = 0; n < 6; n++) { const hit = placed.find((q) => x < q.x + q.w + 4 && x + lw + 4 > q.x && y < q.y + q.h + 3 && y + lh + 3 > q.y); if (!hit) break; y = hit.y + hit.h + 4; }
            placed.push({ x, y, w: lw, h: lh });
            node.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
            node.style.opacity = p.z < 1 ? "1" : "0";
          });
          if (first) { first = false; if (!disposed) setReady(true); }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        stop = () => {
          cancelAnimationFrame(raf); ro.disconnect(); controls.dispose();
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
    <div className={s.scene3d} ref={mount} data-ready={ready} data-step={stepId} data-view={stage.view} role="img" aria-label={`3D 그림: ${stage.labels.map((l) => l.text).join(", ")}`}>
      {!ready && <div className={s.sceneWait} aria-busy="true" />}
      <div className={s.pcLabels} ref={labelBox} aria-hidden="true">
        {stage.labels.map((l, i) => <span key={`${stage.view}-${i}`} className={s.pcLabel} data-tone={l.tone}>{l.text}</span>)}
      </div>
      <div className={s.sceneTools}>
        <button type="button" onClick={() => setReplay((n) => n + 1)} aria-label="다시 보기"><IconRedo size={15} />다시</button>
      </div>
    </div>
  );
}
