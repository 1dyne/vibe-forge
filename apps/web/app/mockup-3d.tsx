"use client";
import { useEffect, useRef } from "react";
import { pageFirstWheel } from "../lib/scene-wheel";
import type * as T from "three";

// 완성품 미리보기를 달그락 마을과 같은 로우폴리 3D로 그린다.
// 입력은 SVG 목업과 같은 mm 단위 도형 목록이다 (z가 위, 도형·부품 position의 z는 바닥 높이, 겉 표시는 중심).
export type MockSolid = {
  /** 도형의 가운데를 축으로 x·y·z 차례로 돌리는 각도(도) */
  rotation?: [number, number, number];
  /** 묶음에 든 도형: 묶음의 원점과 돌림(묶음째 옮기고 돌린다) */
  group?: { origin: [number, number, number]; rotation: [number, number, number] };
  primitive: "box" | "sphere" | "cylinder" | "cone";
  size: [number, number, number];
  /** 바닥 중심 (mm, z-up) */
  base: [number, number, number];
  color: string;
  role: "shell" | "feature" | "internal";
  label: string;
};

/** 예전 스케치의 사람 모형: 모델 주소, 모델의 키(m), 세울 키(mm), 불러오지 못했을 때 대신 그릴 도형 */
export type MockBody = { url: string; modelHeightM: number; heightMm: number; fallback: MockSolid[] };
/** 불러와 놓는 3D 모델(기본 제공 에셋). 좌표는 달그락 mm([왼쪽, 앞, 위]), 각도는 도 */
export type MockModel = { urls: string[]; label: string; position: [number, number, number]; rotation: [number, number, number]; unitMm: number; sizeMm: [number, number, number]; opacity: number; keepColors: boolean; color?: string; pose?: Record<string, [number, number, number]>; highlight?: string[] };
/** 사람이 올린 외형 파일(미리보기용 이진 STL, 파일 좌표 mm·z 위). origin(파일 좌표, auto면 감싸는 상자의 바닥 가운데)을 바닥 가운데로, 파일의 −y를 앞으로 보고 position에 세운다 */
export type MockMesh = { url: string; label: string; position: [number, number, number]; rotation: [number, number, number]; origin: [number, number, number] | "auto"; scale: number; sizeMm: [number, number, number]; opacity: number; color: string };
export default function Mockup3D({ solids, inside, zoom, resetKey, onFail, body, models, meshes, closeUp, smooth }: { /** 스케치: 각진 로우폴리 대신 둥근 모서리와 매끈한 곡면, 부드러운 빛으로 그린다 */ smooth?: boolean; solids: MockSolid[]; inside: boolean; zoom: number; resetKey: number; onFail: () => void; body?: MockBody; models?: MockModel[]; meshes?: MockMesh[]; /** 몸 전체가 아니라 물건(도형)에 가까이 다가가 본다: 몸에 찬 자리를 보일 때 */ closeUp?: boolean }) {
  const mount = useRef<HTMLDivElement>(null);
  const api = useRef<{ setInside: (v: boolean) => void; setZoom: (z: number) => void; reset: () => void } | null>(null);
  const insideRef = useRef(inside); insideRef.current = inside;
  const zoomRef = useRef(zoom); zoomRef.current = zoom;

  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    (async () => {
      const three = await import("three");
      const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");
      const el = mount.current;
      if (disposed || !el) return;
      let renderer: T.WebGLRenderer;
      try { renderer = new three.WebGLRenderer({ antialias: true, alpha: true }); } catch { onFail(); return; }
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
      renderer.setSize(el.clientWidth, el.clientHeight);
      renderer.outputColorSpace = three.SRGBColorSpace;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = three.PCFSoftShadowMap;
      el.appendChild(renderer.domElement);
      renderer.domElement.setAttribute("aria-label", "드래그로 돌려보는 완성품 3D 미리보기");

      const scene = new three.Scene();
      const rounded = smooth ? (await import("three/examples/jsm/geometries/RoundedBoxGeometry.js")).RoundedBoxGeometry : null;
      if (disposed) { renderer.dispose(); renderer.domElement.remove(); return; }
      const disposables: Array<{ dispose: () => void }> = [];
      // mm(z-up) → three(y-up). 앞면(+y)이 카메라 쪽(+z)을 보게 한다.
      const toV = (x: number, y: number, z: number) => new three.Vector3(x, z, y);
      // mm 좌표의 돌림(x·y·z 차례, 도)을 이 장면의 돌림으로. 두 좌표는 거울상이라 축을 바꾸고 각도의 부호를 뒤집는다
      const AX = new three.Vector3(1, 0, 0), AY = new three.Vector3(0, 0, 1), AZ = new three.Vector3(0, 1, 0);
      const toQ = (r?: [number, number, number]) => {
        const q = new three.Quaternion();
        if (!r) return q;
        const rad = (d: number) => (-d * Math.PI) / 180;
        return q.setFromAxisAngle(AZ, rad(r[2])).multiply(new three.Quaternion().setFromAxisAngle(AY, rad(r[1]))).multiply(new three.Quaternion().setFromAxisAngle(AX, rad(r[0])));
      };
      /** 도형의 가운데(장면 좌표)와 돌림. 묶음에 든 도형은 묶음째 돌리고 옮긴다 */
      const poseOf = (s: MockSolid) => {
        const [bx, by, bz] = s.base;
        const center = toV(bx, by, bz + s.size[2] / 2);
        const own = toQ(s.rotation);
        if (!s.group) return { center, quaternion: own };
        const gq = toQ(s.group.rotation);
        return { center: center.applyQuaternion(gq).add(toV(...s.group.origin)), quaternion: gq.multiply(own) };
      };

      // 크기에 맞춰 카메라 거리를 잡는다
      const box3 = new three.Box3();
      for (const s of solids) {
        const { center: c } = poseOf(s); const r = Math.hypot(...s.size) / 2;
        if (s.rotation || s.group) { box3.expandByPoint(c.clone().addScalar(-r)); box3.expandByPoint(c.clone().addScalar(r)); if (box3.min.y < 0 && !s.group) box3.min.y = Math.min(0, box3.min.y); continue; }
        const [sx, sy, sz] = s.size; const [bx, by, bz] = s.base;
        box3.expandByPoint(toV(bx - sx / 2, by - sy / 2, bz)); box3.expandByPoint(toV(bx + sx / 2, by + sy / 2, bz + sz));
      }
      // 가까이 보기: 물건이 화면의 반쯤 차고, 찬 자리의 몸이 둘레에 조금 보이게 한다
      const near = closeUp && solids.length && !box3.isEmpty() ? box3.clone().expandByScalar(box3.getSize(new three.Vector3()).length() * 0.18) : null;
      // 보는 방향: 가장 큰 도형(밴드)에서 나머지 도형(보드)이 놓인 쪽. 보드가 밴드 뒤에 숨지 않는다
      const look = new three.Vector3(0.62, 0.5, 0.62);
      if (near && solids.length > 1) {
        const all = solids.map((s) => ({ c: poseOf(s).center, v: s.size[0] * s.size[1] * s.size[2] })).sort((a, b) => b.v - a.v);
        const side = all.slice(1).reduce((sum, x) => sum.add(x.c), new three.Vector3()).divideScalar(all.length - 1).sub(all[0].c);
        if (side.length() > 1) look.copy(side.normalize().multiplyScalar(1.1).add(new three.Vector3(0.45, 0.35, 0.45))).normalize();
      }
      for (const m of [...(models ?? []), ...(meshes ?? [])]) {
        const [px, py, pz] = m.position; const [w, d, h] = m.sizeMm; const r = Math.max(w, d) / 2;
        box3.expandByPoint(toV(px - r, py - r, pz)); box3.expandByPoint(toV(px + r, py + r, pz + h));
      }
      // 몸 에셋(선 자세, 팔 벌림)이 다 들어오게: 키와 팔 너비
      if (body) { const H = body.heightMm; box3.expandByPoint(toV(-0.3 * H, -0.08 * H, 0)); box3.expandByPoint(toV(0.3 * H, 0.12 * H, H)); }
      if (box3.isEmpty()) box3.set(new three.Vector3(-20, 0, -20), new three.Vector3(20, 40, 20));
      const center = (near ?? box3).getCenter(new three.Vector3());
      const radius = Math.max(20, (near ?? box3).getSize(new three.Vector3()).length() / 2);

      const camera = new three.PerspectiveCamera(35, el.clientWidth / el.clientHeight, radius / 50, radius * 40);
      // 홀쭉한 틀에서는 양옆이 잘린다: 폭이 높이보다 좁으면 그만큼 물러난다
      const slim = () => Math.max(1, 1 / (camera.aspect || 1));
      const home = () => {
        const d = radius * 3.1 * slim() / zoomRef.current;
        camera.position.set(center.x + d * look.x, center.y + d * look.y, center.z + d * look.z);
        controls.target.copy(center); controls.update();
      };
      const controls = new OrbitControls(camera, renderer.domElement);
      const dropWheel = pageFirstWheel(el, renderer.domElement);
      controls.enableDamping = true; controls.dampingFactor = 0.08;
      controls.enablePan = false;
      // 바닥 아래에서는 물건이 보이지 않는다. 몸에 찬 자리를 가까이 볼 때는 아래에서도 본다
      if (!near) controls.maxPolarAngle = Math.PI * 0.495;
      controls.minDistance = radius * 1.2; controls.maxDistance = radius * (near ? 24 : 12);
      controls.autoRotate = !near; controls.autoRotateSpeed = 0.9;
      controls.addEventListener("start", () => { controls.autoRotate = false; });
      home();

      // 빛: 마을처럼 부드러운 하늘빛 + 한쪽 햇빛
      scene.add(new three.HemisphereLight("#FFF6E8", "#B9C7C2", 1.6));
      const sun = new three.DirectionalLight("#FFFFFF", 1.7);
      sun.position.set(center.x + radius * 2, center.y + radius * 4, center.z + radius * 3);
      sun.target.position.copy(center); scene.add(sun.target);
      sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
      const sc = sun.shadow.camera as T.OrthographicCamera; sc.left = sc.bottom = -radius * 1.6; sc.right = sc.top = radius * 1.6; sc.near = radius * 0.5; sc.far = radius * 12;
      sun.shadow.bias = -0.0005;
      scene.add(sun);

      // 바닥: 둥근 받침 + 그림자
      const ground = new three.Mesh(new three.CircleGeometry(Math.max(box3.max.x - box3.min.x, box3.max.z - box3.min.z) * 0.85, smooth ? 72 : 10), new three.MeshStandardMaterial({ color: "#EFEBE0", roughness: 1, flatShading: true }));
      ground.rotation.x = -Math.PI / 2; ground.position.set(center.x, box3.min.y - 0.2, center.z); ground.receiveShadow = true; scene.add(ground);
      disposables.push(ground.geometry, ground.material as T.Material);

      const shellMats: T.MeshStandardMaterial[] = [];
      const edgeMats: T.LineBasicMaterial[] = [];
      const internals: T.Object3D[] = [];
      const pickables: T.Mesh[] = [];
      const geoFor = (p: MockSolid["primitive"], size: [number, number, number]) => {
        if (rounded) {
          // 둥근 모서리는 실제 크기로 짓고 1로 줄인다(mesh.scale이 크기를 정하는 것은 그대로다). 그래야 납작한 판도 모서리가 찌그러지지 않는다
          if (p === "box") { const [x, y, z] = size, least = Math.min(x, y, z); return new rounded(x, z, y, 5, Math.min(least * 0.3, Math.max(x, y, z) * 0.05)).scale(1 / x, 1 / z, 1 / y); }
          if (p === "sphere") return new three.SphereGeometry(0.5, 48, 32);
          if (p === "cone") return new three.ConeGeometry(0.5, 1, 64);
          return new three.CylinderGeometry(0.5, 0.5, 1, 64);
        }
        // 로우폴리: 면이 보이도록 분할을 적게
        if (p === "box") return new three.BoxGeometry(1, 1, 1);
        if (p === "sphere") return new three.IcosahedronGeometry(0.5, 1);
        if (p === "cone") return new three.ConeGeometry(0.5, 1, 9);
        return new three.CylinderGeometry(0.5, 0.5, 1, closeUp ? 32 : 10);
      };
      const addSolid = (s: MockSolid) => {
        const [sx, sy, sz] = s.size;
        const geo = geoFor(s.primitive, s.size); disposables.push(geo);
        const mat = new three.MeshStandardMaterial({ color: s.color, roughness: s.role === "feature" ? 0.45 : 0.75, flatShading: !smooth, transparent: s.role === "shell", emissive: s.role === "feature" && /light|불빛/.test(s.label) ? new three.Color(s.color) : undefined, emissiveIntensity: 0.4 });
        disposables.push(mat);
        const mesh = new three.Mesh(geo, mat);
        mesh.scale.set(sx, sz, sy);
        const at = poseOf(s);
        mesh.position.copy(at.center); mesh.quaternion.copy(at.quaternion);
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.userData.label = s.label;
        // 테두리 선: 마을처럼 먹선 느낌
        const edges = new three.LineSegments(new three.EdgesGeometry(geo, 28), new three.LineBasicMaterial({ color: "#3C4A45", transparent: true, opacity: smooth ? 0.18 : 0.55 }));
        disposables.push(edges.geometry, edges.material as T.Material);
        mesh.add(edges);
        scene.add(mesh);
        pickables.push(mesh);
        if (s.role === "shell") { shellMats.push(mat); edgeMats.push(edges.material as T.LineBasicMaterial); }
        if (s.role === "internal") internals.push(mesh);
      };
      for (const s of solids) addSolid(s);
      // 사람 몸: 에셋을 불러와 키에 맞춰 세운다. 모델 좌표(y가 위, +z가 앞, +x가 왼쪽)가 이 장면의 좌표와 같다
      if (body) {
        try {
          const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
          const gltf = await new GLTFLoader().loadAsync(body.url);
          if (disposed) return;
          const mat = new three.MeshStandardMaterial({ color: "#D9DEDB", roughness: 0.85 });
          disposables.push(mat);
          gltf.scene.traverse((o) => { const m = o as T.Mesh; if (!m.isMesh) return; disposables.push(m.geometry); m.material = mat; m.castShadow = true; m.receiveShadow = true; m.userData.label = "사람 몸"; pickables.push(m); });
          gltf.scene.scale.setScalar(body.heightMm / body.modelHeightM);
          scene.add(gltf.scene);
        } catch { if (disposed) return; for (const s of body.fallback) addSolid(s); }
      }
      // 기본 제공 에셋(사람 몸, 몸속 구조 등): 모델 좌표(y가 위, +z가 앞, +x가 왼쪽)가 이 장면의 좌표와 같다. 뼈의 돌림도 같은 식으로 바꾼다
      for (const m of models ?? []) {
        const group = new three.Group();
        group.position.copy(toV(...m.position)); group.quaternion.copy(toQ(m.rotation)); group.scale.setScalar(m.unitMm);
        scene.add(group);
        const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
        const see = m.opacity < 1;
        const paint = m.keepColors ? null : new three.MeshStandardMaterial({ color: m.color ?? "#D9DEDB", roughness: 0.85, transparent: see, opacity: m.opacity, depthWrite: !see });
        if (paint) disposables.push(paint);
        const marked = new Set((m.highlight ?? []).map((n) => n.toLowerCase()));
        const glow = marked.size ? new three.MeshStandardMaterial({ color: "#FFB020", emissive: new three.Color("#C96A00"), emissiveIntensity: 0.5, roughness: 0.5 }) : null;
        if (glow) disposables.push(glow);
        await Promise.all(m.urls.map(async (url) => {
          try {
            const gltf = await new GLTFLoader().loadAsync(url);
            if (disposed) return;
            gltf.scene.traverse((o) => {
              // 불러오는 쪽이 노드 이름의 점과 빈칸을 바꿔 놓는다. 원래 이름은 userData.name에 있다
              const named = (x: T.Object3D | null) => String((x?.userData as { name?: string } | undefined)?.name ?? x?.name ?? "");
              const bone = m.pose?.[named(o)];
              if (bone) o.quaternion.copy(toQ(bone));
              const mesh = o as T.Mesh; if (!mesh.isMesh) return;
              disposables.push(mesh.geometry);
              const hit = glow && marked.has((named(o) || named(o.parent)).toLowerCase());
              if (hit) mesh.material = glow!;
              else if (paint) mesh.material = paint;
              else { const own = mesh.material as T.MeshStandardMaterial; if (see || marked.size) { own.transparent = true; own.opacity = marked.size ? Math.min(m.opacity, 0.28) : m.opacity; own.depthWrite = false; } disposables.push(own); }
              mesh.castShadow = !see; mesh.receiveShadow = true; mesh.frustumCulled = false;
              mesh.userData.label = m.keepColors ? `${m.label} · ${named(o) || named(o.parent)}` : m.label;
              pickables.push(mesh);
            });
            group.add(gltf.scene);
          } catch { /* 이 층만 못 불러온 것. 나머지는 그린다 */ }
        }));
        if (disposed) return;
      }

      for (const m of meshes ?? []) {
        const group = new three.Group();
        group.position.copy(toV(...m.position)); group.quaternion.copy(toQ(m.rotation));
        scene.add(group);
        const see = m.opacity < 1;
        const mat = new three.MeshStandardMaterial({ color: m.color, roughness: 0.85, side: three.DoubleSide, transparent: see, opacity: m.opacity, depthWrite: !see });
        disposables.push(mat);
        try {
          const res = await fetch(m.url);
          if (!res.ok) throw new Error("preview");
          const buf = await res.arrayBuffer();
          if (disposed) return;
          const view = new DataView(buf); const count = buf.byteLength >= 84 ? view.getUint32(80, true) : 0;
          if (!count || 84 + count * 50 > buf.byteLength) throw new Error("mesh");
          let from = m.origin === "auto" ? [0, 0, 0] : m.origin;
          if (m.origin === "auto") { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let t = 0; t < count; t++) for (let k = 0; k < 9; k++) { const v = view.getFloat32(84 + t * 50 + 12 + k * 4, true); lo[k % 3] = Math.min(lo[k % 3], v); hi[k % 3] = Math.max(hi[k % 3], v); } from = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]]; }
          const pos = new Float32Array(count * 9);
          for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) {
            const o = 84 + t * 50 + 12 + k * 12, i = t * 9 + k * 3;
            // 파일 (x, y, z) → 장면 (x, z, −y): 거울로 뒤집지 않는 돌림
            pos[i] = (view.getFloat32(o, true) - from[0]) * m.scale; pos[i + 1] = (view.getFloat32(o + 8, true) - from[2]) * m.scale; pos[i + 2] = -(view.getFloat32(o + 4, true) - from[1]) * m.scale;
          }
          const geo = new three.BufferGeometry(); geo.setAttribute("position", new three.BufferAttribute(pos, 3)); geo.computeVertexNormals();
          disposables.push(geo);
          const mesh = new three.Mesh(geo, mat); mesh.castShadow = !see; mesh.receiveShadow = true; mesh.userData.label = m.label;
          group.add(mesh); pickables.push(mesh);
        } catch {
          if (disposed) return;
          // 파일을 지웠거나 받지 못했다: 크기만큼의 흐린 상자로 자리를 남긴다
          const geo = new three.BoxGeometry(m.sizeMm[0], m.sizeMm[2], m.sizeMm[1]); disposables.push(geo);
          mat.transparent = true; mat.opacity = 0.25; mat.depthWrite = false;
          const mesh = new three.Mesh(geo, mat); mesh.position.set(0, m.sizeMm[2] / 2, 0); mesh.userData.label = `${m.label} (파일을 불러오지 못했어요)`;
          group.add(mesh); pickables.push(mesh);
        }
      }

      // 가까이 보기: 몸까지 다 불러온 뒤, 보드 같은 작은 부품이 몸이나 밴드에 가리지 않고 가장 넓게 보이는 쪽에서 연다
      if (near && solids.length > 1) {
        const volume = (m: T.Mesh) => m.scale.x * m.scale.y * m.scale.z, own = (pickables as T.Mesh[]).slice(0, solids.length), big = Math.max(...own.map(volume));
        const small = own.filter((m) => volume(m) < big), eye = new three.Raycaster(), all = pickables.filter((m) => m.visible);
        scene.updateMatrixWorld(true);
        let best = 0;
        for (let k = 0; k < 24 && small.length; k++) {
          const turn = Math.PI / 4 + (k % 12) * (Math.PI / 6), up = k < 12 ? 0.55 : 0.15, dir = new three.Vector3(Math.cos(turn), up, Math.sin(turn)).normalize(), from = center.clone().addScaledVector(dir, radius * 3.1);
          const seen = small.reduce((sum, m) => {
            const face = [0, 1, 2].reduce((area, i) => { const axis = new three.Vector3().setComponent(i, 1).applyQuaternion(m.quaternion), [a, b] = [0, 1, 2].filter((x) => x !== i).map((x) => m.scale.getComponent(x)); return area + Math.abs(axis.dot(dir)) * a * b; }, 0);
            const points = [[0, 0, 0], [0.4, 0.4, 0.4], [-0.4, 0.4, 0.4], [0.4, -0.4, -0.4], [-0.4, -0.4, 0.4], [0.4, 0.4, -0.4]].map((p) => m.localToWorld(new three.Vector3(...p)));
            return sum + face * points.filter((p) => { eye.set(from, p.clone().sub(from).normalize()); return eye.intersectObjects(all, false)[0]?.object === m; }).length;
          }, 0);
          if (seen > best * 1.02) { best = seen; look.copy(dir); }
        }
        if (best) home();
      }

      const applyInside = (v: boolean) => {
        for (const m of shellMats) { m.opacity = v ? 0.16 : 1; m.depthWrite = !v; m.needsUpdate = true; }
        for (const m of edgeMats) m.opacity = v ? 0.3 : 0.55;
        for (const o of internals) o.visible = v;
      };
      applyInside(insideRef.current);

      // 눌러서 이름 보기
      const tip = document.createElement("div"); tip.className = "mockup3d-tip"; tip.hidden = true; el.appendChild(tip);
      const ray = new three.Raycaster(); const ndc = new three.Vector2();
      let downAt = { x: 0, y: 0 };
      const onDown = (e: PointerEvent) => { downAt = { x: e.clientX, y: e.clientY }; };
      const onUp = (e: PointerEvent) => {
        if (Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 6) return;
        const r = renderer.domElement.getBoundingClientRect();
        ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        const hit = ray.intersectObjects(pickables.filter((m) => m.visible && !(insideRef.current && shellMats.includes(m.material as T.MeshStandardMaterial))), false)[0];
        if (!hit) { tip.hidden = true; return; }
        tip.textContent = String(hit.object.userData.label ?? ""); tip.hidden = false;
        tip.style.left = `${e.clientX - r.left}px`; tip.style.top = `${e.clientY - r.top}px`;
      };
      renderer.domElement.addEventListener("pointerdown", onDown);
      renderer.domElement.addEventListener("pointerup", onUp);

      const ro = new ResizeObserver(() => {
        const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
        renderer.setSize(w, h); const was = slim(); camera.aspect = w / h; camera.updateProjectionMatrix();
        camera.position.sub(controls.target).multiplyScalar(slim() / was).add(controls.target);
      });
      ro.observe(el);

      // 화면에 안 보이면 그리지 않는다 (대시보드에서 다른 카드 볼 때 배터리 아끼기)
      let visible = true;
      const io = new IntersectionObserver(([en]) => { visible = en.isIntersecting; });
      io.observe(el);
      let raf = 0;
      const loop = () => { raf = requestAnimationFrame(loop); if (!visible) return; controls.update(); renderer.render(scene, camera); };
      loop();

      api.current = {
        setInside: applyInside,
        setZoom: (z) => { const dir = camera.position.clone().sub(controls.target).normalize(); camera.position.copy(controls.target).addScaledVector(dir, radius * 3.1 * slim() / z); },
        reset: () => { controls.autoRotate = !near; home(); },
      };
      cleanup = () => {
        cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); controls.dispose(); dropWheel();
        renderer.domElement.removeEventListener("pointerdown", onDown);
        renderer.domElement.removeEventListener("pointerup", onUp);
        for (const d of disposables) d.dispose();
        renderer.dispose(); renderer.domElement.remove(); tip.remove();
        api.current = null;
      };
    })().catch(() => onFail());
    return () => { disposed = true; cleanup(); };
    // 도형이 바뀌면 장면을 새로 짓는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(solids), body?.url, body?.heightMm, JSON.stringify(models ?? []), JSON.stringify(meshes ?? [])]);

  useEffect(() => { api.current?.setInside(inside); }, [inside]);
  useEffect(() => { api.current?.setZoom(zoom); }, [zoom]);
  useEffect(() => { if (resetKey) api.current?.reset(); }, [resetKey]);

  return <div ref={mount} className="mockup3d" />;
}
