"use client";
import { useEffect, useRef, useState } from "react";
import { pageFirstWheel } from "../lib/scene-wheel";
import type * as T from "three";

// 올린 외형 파일을 돌려 보는 3D 화면. 서버가 준 미리보기 메시(이진 STL)를 그리고,
// 안 부품을 상자로 겹쳐 보여 준다. 부품은 바깥 상자의 가운데 바닥에 놓은 그림이라 실제 자리와 다를 수 있다.
export type OverlayBox = { label: string; size: [number, number, number]; /** 부품 배치의 바닥 중심 (mm) */ at: [number, number, number] };

/** 단면 보기: 파일 좌표의 축(x 가로, y 세로, z 높이)과 자르는 자리(0~1, 그 방향 길이의 비율). 처음 보는 방향에서 가까운 쪽을 가려 속을 보여 준다 */
export type Section = { axis: "x" | "y" | "z"; frac: number };

export default function Upload3D({ url, boxes, showParts, seeThrough, section = null }: { url: string; boxes: OverlayBox[]; showParts: boolean; seeThrough: boolean; section?: Section | null }) {
  const mount = useRef<HTMLDivElement>(null);
  const api = useRef<{ apply: (parts: boolean, clear: boolean, cut: Section | null) => void } | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const want = useRef({ showParts, seeThrough, section }); want.current = { showParts, seeThrough, section };

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    setState("loading");
    (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error("preview");
        const buf = await res.arrayBuffer();
        const three = await import("three");
        const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
        const el = mount.current;
        if (disposed || !el) return;
        const view = new DataView(buf);
        const count = view.getUint32(80, true);
        if (84 + count * 50 > buf.byteLength) throw new Error("mesh");
        // mm(z-up) → three(y-up)
        const pos = new Float32Array(count * 9);
        for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) {
          const o = 84 + t * 50 + 12 + k * 12;
          pos[t * 9 + k * 3] = view.getFloat32(o, true); pos[t * 9 + k * 3 + 1] = view.getFloat32(o + 8, true); pos[t * 9 + k * 3 + 2] = -view.getFloat32(o + 4, true);
        }
        const geo = new three.BufferGeometry();
        geo.setAttribute("position", new three.BufferAttribute(pos, 3));
        geo.computeVertexNormals(); geo.computeBoundingBox();
        const box = geo.boundingBox!;
        const center = box.getCenter(new three.Vector3());
        const size = box.getSize(new three.Vector3());
        const radius = Math.max(10, size.length() / 2);
        const renderer = new three.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
        renderer.setSize(el.clientWidth, el.clientHeight);
        renderer.outputColorSpace = three.SRGBColorSpace;
        el.appendChild(renderer.domElement);
        renderer.domElement.setAttribute("aria-label", "드래그로 돌려 보는 올린 외형 파일");
        const scene = new three.Scene();
        scene.add(new three.HemisphereLight("#FFF6E8", "#B9C7C2", 1.7));
        const sun = new three.DirectionalLight("#FFFFFF", 1.6); sun.position.set(center.x + radius * 2, center.y + radius * 4, center.z + radius * 3); scene.add(sun);
        const mat = new three.MeshStandardMaterial({ color: "#9ed3cb", roughness: 0.8, flatShading: true, transparent: true, side: three.DoubleSide });
        const mesh = new three.Mesh(geo, mat); scene.add(mesh);
        // 단면 보기: 자른 자리에서 안쪽 면(뒷면)이 보이도록 짙은 색으로 한 번 더 그린다
        renderer.localClippingEnabled = true;
        const plane = new three.Plane(new three.Vector3(-1, 0, 0), 0);
        const backMat = new three.MeshStandardMaterial({ color: "#3f7f74", roughness: 0.9, flatShading: true, side: three.BackSide, clippingPlanes: [plane] });
        const back = new three.Mesh(geo, backMat); back.visible = false; scene.add(back);
        const partMat = new three.MeshStandardMaterial({ color: "#2e786b", roughness: 0.7, flatShading: true });
        const edgeMat = new three.LineBasicMaterial({ color: "#1f3b35" });
        const group = new three.Group();
        // 부품 배치의 가운데를 외형 바깥 상자의 가운데 바닥에 맞춘다
        const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
        for (const b of boxes) { lo[0] = Math.min(lo[0], b.at[0] - b.size[0] / 2); hi[0] = Math.max(hi[0], b.at[0] + b.size[0] / 2); lo[1] = Math.min(lo[1], b.at[1] - b.size[1] / 2); hi[1] = Math.max(hi[1], b.at[1] + b.size[1] / 2); }
        const mid = boxes.length ? [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2] : [0, 0];
        const made: Array<{ dispose: () => void }> = [geo, mat, backMat, partMat, edgeMat];
        for (const b of boxes) {
          const g = new three.BoxGeometry(b.size[0], b.size[2], b.size[1]); made.push(g);
          const m = new three.Mesh(g, partMat);
          m.position.set(center.x + (b.at[0] - mid[0]), box.min.y + b.at[2] + b.size[2] / 2, center.z - (b.at[1] - mid[1]));
          const e = new three.LineSegments(new three.EdgesGeometry(g), edgeMat); made.push(e.geometry); m.add(e);
          group.add(m);
        }
        scene.add(group);
        const camera = new three.PerspectiveCamera(35, el.clientWidth / el.clientHeight, radius / 50, radius * 40);
        const controls = new OrbitControls(camera, renderer.domElement);
        const dropWheel = pageFirstWheel(el, renderer.domElement);
        controls.enableDamping = true; controls.enablePan = false; controls.minDistance = radius * 1.1; controls.maxDistance = radius * 8;
        camera.position.set(center.x + radius * 1.9, center.y + radius * 1.5, center.z + radius * 1.9); controls.target.copy(center); controls.update();
        const apply = (parts: boolean, clear: boolean, cut: Section | null) => {
          group.visible = parts;
          if (cut) {
            // 파일 좌표(z가 높이) → 화면 좌표(y가 높이, 화면 z = -파일 y)
            const f = Math.min(1, Math.max(0, cut.frac));
            if (cut.axis === "x") { plane.normal.set(-1, 0, 0); plane.constant = box.min.x + f * size.x; }
            else if (cut.axis === "z") { plane.normal.set(0, -1, 0); plane.constant = box.min.y + f * size.y; }
            // 세로는 보는 사람 쪽(화면 z가 큰 쪽)을 가려야 속이 보인다
            else { plane.normal.set(0, 0, -1); plane.constant = box.max.z - (1 - f) * size.z; }
          }
          mat.clippingPlanes = cut ? [plane] : []; mat.side = cut ? three.FrontSide : three.DoubleSide; back.visible = !!cut;
          mat.opacity = clear && !cut ? 0.28 : 1; mat.depthWrite = !clear || !!cut; mat.needsUpdate = true;
        };
        api.current = { apply }; apply(want.current.showParts, want.current.seeThrough, want.current.section);
        let frame = 0;
        const tick = () => { frame = requestAnimationFrame(tick); controls.update(); renderer.render(scene, camera); };
        tick();
        const onResize = () => { if (!el.clientWidth) return; renderer.setSize(el.clientWidth, el.clientHeight); camera.aspect = el.clientWidth / el.clientHeight; camera.updateProjectionMatrix(); };
        const ro = new ResizeObserver(onResize); ro.observe(el);
        setState("ready");
        cleanup = () => { cancelAnimationFrame(frame); ro.disconnect(); controls.dispose(); dropWheel(); for (const d of made) d.dispose(); renderer.dispose(); renderer.domElement.remove(); api.current = null; };
        if (disposed) cleanup();
      } catch { if (!disposed) setState("failed"); }
    })();
    return () => { disposed = true; cleanup(); };
    // boxes는 프로젝트가 바뀔 때만 달라진다(주소가 같이 바뀐다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, JSON.stringify(boxes)]);

  useEffect(() => { api.current?.apply(showParts, seeThrough, section); }, [showParts, seeThrough, section?.axis, section?.frac]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="upload3d" ref={mount} data-state={state}>
    {state === "loading" && <p className="muted">3D 화면을 준비하고 있어요…</p>}
    {state === "failed" && <p className="muted">3D 화면을 그리지 못했어요. 치수와 검사 결과는 아래에서 볼 수 있어요.</p>}
  </div>;
}
