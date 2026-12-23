import type * as T from "three";
import type { Work } from "./works-data";
import { oled, SKY } from "./oled";

// 작업물의 3D 조립 과정. 단위는 mm, 모형 안에서는 z가 위다.
// 라이터와 저울의 겉 조각은 다인의 출력 파일(public/hi/models)에서 옮겼고, 안에 드는 보드와 센서는 잰 크기의 상자로 그린다.
export type Model = {
  /** 조립이 얼마나 됐는지. 0이면 시작 전, 단계 수와 같으면 완성 */
  target(step: number): void;
  /** 처음부터 다시 조립한다 */
  replay(): void;
  /** 부품 하나를 밝게 보여 준다 */
  focus(part: string | null): void;
  /** 라이터에 담은 하늘색 수 */
  snap(n: number): void;
  show(on: boolean): void;
  dispose(): void;
};
type Piece = { obj: T.Object3D; part: string; step: number; from: [number, number, number]; home: T.Vector3; mats: T.MeshStandardMaterial[] };
type Parts = Record<string, T.BufferGeometry>;

async function loadParts(THREE: typeof T, url: string): Promise<Parts> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`model ${res.status}`);
  const buf = await res.arrayBuffer();
  const size = new DataView(buf).getUint32(0, true);
  const list = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size))) as Array<[string, number, number]>;
  let at = 4 + size;
  const out: Parts = {};
  for (const [name, points, index] of list) {
    const xyz = Float32Array.from(new Int16Array(buf.slice(at, at + points * 6)), (v) => v / 100); at += points * 6;
    const idx = new Uint16Array(buf.slice(at, at + index * 2)); at += index * 2;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(xyz, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    out[name] = g;
  }
  return out;
}

const smooth = (t: number) => { const c = Math.min(1, Math.max(0, t)); return 1 - (1 - c) ** 3; };

export async function buildModel(host: HTMLElement, work: Work, onStep: (step: number) => void): Promise<Model> {
  const THREE = await import("three");
  const [{ RoundedBoxGeometry }, files, frames] = await Promise.all([
    import("three/examples/jsm/geometries/RoundedBoxGeometry.js"),
    work.id === "pod" ? Promise.resolve({} as Parts) : loadParts(THREE, `/hi/models/${work.id}.bin`),
    work.id === "sky" ? import("./oled-frames").then((m) => m.FRAMES) : Promise.resolve(null)
  ]);
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.prepend(renderer.domElement);
  const world = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(28, 1, 1, 3000);
  world.add(new THREE.HemisphereLight(0xf4fffc, 0x2a3a36, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 2.3); key.position.set(120, 220, 260); world.add(key);
  const rim = new THREE.DirectionalLight(0x9dd2c8, 1.5); rim.position.set(-220, 90, -160); world.add(rim);
  const spin = new THREE.Group(); world.add(spin);
  const root = new THREE.Group(); root.rotation.x = -Math.PI / 2; spin.add(root);

  const trash: Array<{ dispose(): void }> = [];
  const mat = (color: number, opts: T.MeshStandardMaterialParameters = {}) => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.65, flatShading: true, side: THREE.DoubleSide, ...opts }); trash.push(m); return m; };
  const box = (x: number, y: number, z: number, r = 0) => { const g = r ? new RoundedBoxGeometry(x, y, z, 3, r) : new THREE.BoxGeometry(x, y, z); trash.push(g); return g; };
  const tex = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; trash.push(t); return { x: c.getContext("2d")!, t }; };
  const mesh = (g: T.BufferGeometry, m: T.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; };
  const group = (...list: T.Object3D[]) => { const g = new THREE.Group(); g.add(...list); return g; };
  const at = <O extends T.Object3D>(o: O, x: number, y: number, z: number) => { o.position.set(x, y, z); return o; };
  Object.values(files).forEach((g) => trash.push(g));

  const pieces: Piece[] = [], owner = new Map<T.Material, string>();
  const put = (obj: T.Object3D, part: string, step: number, from: Piece["from"], to: T.Object3D = root) => {
    to.add(obj);
    const mats = new Set<T.MeshStandardMaterial>();
    obj.traverse((o) => {
      if (!(o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial)) return;
      // 같은 재질을 다른 부품이 쓰고 있으면 나눠 둔다. 부품 하나만 밝힐 수 있게
      if ((owner.get(o.material) ?? part) !== part) { o.material = o.material.clone(); trash.push(o.material); }
      owner.set(o.material, part); mats.add(o.material);
    });
    pieces.push({ obj, part, step, from, home: obj.position.clone(), mats: [...mats] });
    return obj;
  };
  // 회로판: 색 판 위에 칩 하나와 은색 단자
  const pcb = (x: number, y: number, color: number, chip = 0x20262a) => group(mesh(box(x, y, 1.6, 0.5), mat(color)), mesh(box(x * 0.38, y * 0.38, 1.6), mat(chip), 0, y * 0.12, 1.5), mesh(box(Math.min(9, x * 0.42), 6, 3), mat(0xc9d1d3, { metalness: 0.5, roughness: 0.35 }), 0, -y / 2 + 2.6, 2));

  /** 안을 보여 주는 동안 비치게 할 겉 재질과, 다시 막는 단계 */
  let shell: { mats: T.MeshStandardMaterial[]; until: number } = { mats: [], until: 0 };
  /** 단계마다 바라보는 방향 */
  let yaw: number[] = [];
  let view = { size: 190, center: 0, tilt: 0.2 };
  let extra: (t: number, s: number) => void = () => undefined;
  let snapped = 0, pressed = -9;

  if (work.id === "sky") {
    view = { size: 176, center: 70, tilt: 0.14 }; yaw = [-0.4, -0.3, -2.7, -0.35, -0.35, -0.3, -0.12];
    const marble = mat(0xdcd8d1), black = mat(0x3a4240, { roughness: 0.5 });
    shell = { mats: [marble], until: 3.6 };
    put(mesh(files.body, marble), "case", 0, [0, 0, -50]);
    const board = pcb(21, 78, 0x1c5d7a); board.rotation.x = Math.PI / 2; put(at(group(board), -6, 0, 43), "board", 1, [0, 0, 110]);
    const eye = mat(0xf4f8f7, { emissive: 0xffffff, emissiveIntensity: 0.4 });
    const chip = mesh(box(20, 2, 20), mat(0x27493d), 0, 10.6, 68), lens = mesh(box(5, 1.5, 5), eye, 0, 12.2, 68);
    put(group(chip, lens, mesh(files.tube, black)), "sensor", 2, [0, 70, 0]);
    const screen = tex(128, 64); screen.t.magFilter = THREE.NearestFilter;
    const face = oled(screen.x, frames!);
    const glass = new THREE.MeshBasicMaterial({ map: screen.t }); trash.push(glass);
    const plane = new THREE.PlaneGeometry(29.6, 14.8); trash.push(plane);
    const lcd = mesh(plane, glass, 0, -15.1, 56); lcd.rotation.x = Math.PI / 2;
    put(group(mesh(files.name, black), mesh(box(39, 3, 29), mat(0x101719), 0, -13, 56), lcd), "oled", 3, [0, -80, 0]);
    // 불꽃: 아래 칸부터 담은 색으로 켜진다
    const pos = files.flame.attributes.position, paint = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3); files.flame.setAttribute("color", paint);
    const fire = new THREE.MeshBasicMaterial({ vertexColors: true }); trash.push(fire);
    const flame = mesh(files.flame, fire);
    const haze = tex(128, 128), soft = haze.x.createRadialGradient(64, 64, 4, 64, 64, 64); soft.addColorStop(0, "rgba(255,255,255,.75)"); soft.addColorStop(1, "rgba(255,255,255,0)"); haze.x.fillStyle = soft; haze.x.fillRect(0, 0, 128, 128);
    const glow = new THREE.SpriteMaterial({ map: haze.t, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }); trash.push(glow);
    const halo = new THREE.Sprite(glow); halo.scale.set(130, 140, 1); halo.position.set(-14, 6, 116);
    put(mesh(files.top, black), "flame", 4, [0, 0, 60]); put(group(flame, halo), "flame", 4, [0, 0, 95]);
    const capGeo = new THREE.CylinderGeometry(5.6, 5.6, 7, 28); trash.push(capGeo);
    const cap = mesh(capGeo, mat(0x3b82f6, { flatShading: false }), 0, 0, 8); cap.rotation.x = Math.PI / 2;
    put(at(group(mesh(box(12, 12, 6), mat(0x20262a)), cap), 16, 0, 97), "button", 5, [0, 0, 80]);
    const lid = mesh(files.lid, black, -45.2, 0, -92), hinge = group(lid); hinge.position.set(45.2, 0, 92); hinge.rotation.y = 2;
    put(hinge, "case", 6, [90, 0, 30]);
    const colors = SKY.map((c) => new THREE.Color(c)), off = new THREE.Color("#8b9693"), tmp = new THREE.Color();
    let stepped = -1, painted = -1;
    extra = (t, s) => {
      // 뚜껑이 옆으로 열리는 만큼 물러나고, 아래에 단추 자리를 남긴다
      const end = smooth((s - 5.6) / 0.9); view.size = 176 + 66 * end; view.center = 70 - 13 * end; root.position.x = -24 * end;
      if (t - stepped >= 0.08) { if (!still) face.step(snapped); stepped = t; face.paint(snapped); screen.t.needsUpdate = true; }
      if (painted !== snapped) {
        if (still) for (let i = 0; i < 40; i++) face.step(snapped);
        painted = snapped;
        for (let v = 0; v < pos.count; v++) {
          const f = Math.min(1, Math.max(0, (pos.getZ(v) - 97) / 33)) * 4, a = Math.floor(f);
          if (a < snapped) tmp.copy(colors[a]).lerp(colors[Math.min(a + 1, snapped - 1, 4)], f - a); else tmp.copy(off);
          paint.setXYZ(v, tmp.r, tmp.g, tmp.b);
        }
        paint.needsUpdate = true;
        if (snapped) glow.color.copy(colors[snapped - 1]);
      }
      glow.opacity = snapped && s > 4.8 ? 0.24 + snapped * 0.07 : 0;
      cap.position.z = 8 - 2.6 * Math.max(0, 1 - (t - pressed) / 0.25);
    };
  } else if (work.id === "scale") {
    // USB와 얼굴이 있는 앞쪽이 보이게 돌려 놓는다
    root.rotation.z = Math.PI; view = { size: 132, center: 14, tilt: 0.62 }; yaw = [-0.5, 0.5, -0.35, -0.2, -0.35, -0.2, 0.4, -0.35];
    const shellMat = mat(0xe6e2d8), band = mat(0xdcd6ca), pan = mat(0xcfe5df), white = mat(0xfafafa), steel = { metalness: 0.55, roughness: 0.35 };
    const light = mat(0x5fe0c8, { emissive: 0x5fe0c8, emissiveIntensity: 0 });
    shell = { mats: [shellMat], until: 3.6 };
    put(mesh(files.body, shellMat), "case", 0, [0, 0, -40]);
    put(mesh(files.lc, mat(0xb4bac0, steel)), "cell", 1, [0, 0, 70]); put(mesh(files.m5, mat(0x7d8187, steel)), "screw", 1, [0, 0, -45]);
    put(group(mesh(files.hx, mat(0x1f7a46)), mesh(files.header, mat(0x22282a))), "amp", 2, [0, 0, 70]);
    put(mesh(files.atom, white), "board", 3, [0, 0, 70]);
    put(mesh(files.brow, band), "case", 4, [0, 0, 60]);
    put(group(mesh(files.cap, mat(0xf2efe8)), mesh(files.fibers, light)), "face", 5, [0, 0, 60]);
    put(mesh(files.pan, pan), "case", 6, [0, 0, 55]); put(mesh(files.m4, mat(0x7d8187, steel)), "screw", 6, [0, 0, 95]);
    put(mesh(files.plug, mat(0x5b6b8c)), "face", 7, [0, 50, 0]);
    extra = (t, s) => { light.emissiveIntensity = s > 7.7 ? 1.3 + (still ? 0 : Math.sin(t * 3) * 0.5) : 0; };
  } else {
    view = { size: 92, center: 10, tilt: 0.55 }; yaw = [-0.5, -0.4, -0.25, 0.25, -0.4, -0.5, -0.45];
    const pod = mat(0x8fb4f2, { flatShading: false }), dark = mat(0x3a3f4b), strap = mat(0x59625f), cellMat = mat(0xd5dadc);
    shell = { mats: [pod], until: 4 };
    put(group(mesh(box(50, 38, 3, 1.2), dark, 0, 0, 1.5), mesh(box(110, 25, 1.4), strap, 0, 0, -0.6)), "dock", 0, [-90, 0, 0]);
    // 포드는 도크 위에 뜬 채로 조립하고, 다 되면 내려가 꽂힌다
    const body = new THREE.Group(); root.add(body);
    const wall = 1.6, tray = group(mesh(box(44, 32, wall), pod, 0, 0, 0.8), mesh(box(44, wall, 13), pod, 0, 15.2, 7), mesh(box(44, wall, 13), pod, 0, -15.2, 7), mesh(box(wall, 32, 13), pod, 21.2, 0, 7), mesh(box(wall, 32, 13), pod, -21.2, 0, 7));
    put(tray, "case", 1, [0, 0, 40], body);
    put(mesh(box(35, 25, 5, 1), cellMat, 0, 0, 4.2), "battery", 1, [0, 0, 75], body);
    const xiao = pcb(17.8, 21, 0x20262a, 0xc9d1d3); xiao.rotation.z = -Math.PI / 2; put(at(group(xiao), -9.9, 0, 9), "board", 2, [0, 0, 50], body);
    const gy = pcb(16, 21, 0x2a4fa3); put(at(group(gy), 10.6, 0, 9), "sensor", 3, [0, 0, 50], body);
    const lamp = mat(0x9dd2c8, { emissive: 0x9dd2c8, emissiveIntensity: 0.9 });
    put(group(mesh(box(44, 32, 2.4, 1), pod, 0, 0, 14.6), mesh(box(6, 3, 1), lamp, 13, 8, 15.8)), "case", 4, [0, 0, 45], body);
    // 나머지 여덟 개
    for (let i = 0; i < 9; i++) {
      if (i === 4) continue;
      const twin = group(mesh(box(50, 38, 3, 1.2), dark, 0, 0, 1.5), mesh(box(44, 32, 16, 1.4), pod, 0, 0, 11), mesh(box(6, 3, 1), lamp, 13, 8, 19));
      const x = ((i % 3) - 1) * 58, y = (Math.floor(i / 3) - 1) * 46;
      twin.position.set(x, y, 0); put(twin, "case", 6, [x * 1.2, y * 1.2, 50]);
    }
    extra = (_t, s) => { body.position.z = 3 + 14 * (1 - smooth((s - 5) / 0.8)); view.size = 92 + 148 * smooth((s - 6) / 0.8); };
  }

  let goal = 0, now = 0, on = false, raf = 0, last = 0, told = -1, turn = yaw[0], lit: string | null = null;
  const start = performance.now();
  function frame(ms: number) {
    raf = 0;
    const dt = Math.min(0.05, (ms - last) / 1000 || 0.016), t = (ms - start) / 1000; last = ms;
    // 손을 빨리 움직여도 한 단계씩 눈으로 따라갈 수 있게 속도를 묶어 둔다
    const gap = goal - now, speed = Math.min(2.2, Math.max(1.2, Math.abs(gap) * 2.2));
    now = still ? goal : now + Math.sign(gap) * Math.min(Math.abs(gap), speed * dt);
    const step = Math.min(work.steps.length - 1, Math.max(0, Math.ceil(now - 0.12) - 1));
    if (step !== told) { told = step; onStep(step); }
    for (const p of pieces) {
      const k = smooth((now - p.step) / 0.8);
      p.obj.visible = k > 0.001;
      p.obj.position.set(p.home.x + p.from[0] * (1 - k), p.home.y + p.from[1] * (1 - k), p.home.z + p.from[2] * (1 - k));
      const s = 0.7 + 0.3 * Math.min(1, k * 3); p.obj.scale.setScalar(s);
    }
    const clear = (now > 0.9 && now < shell.until) || (lit !== null && lit !== "case" && !["button", "flame", "face", "dock"].includes(lit));
    for (const m of shell.mats) { const o = clear ? 0.3 : 1; m.opacity += (o - m.opacity) * 0.15; const see = m.opacity < 0.98; if (m.transparent !== see) { m.transparent = see; m.depthWrite = !see; m.needsUpdate = true; } }
    if (lit) { const beat = still ? 0.6 : 0.5 + 0.35 * Math.sin(t * 6); for (const p of pieces) if (p.part === lit) for (const m of p.mats) { m.emissive.set(0x9dd2c8); m.emissiveIntensity = beat; } }
    extra(t, now);
    const want = yaw[step] ?? 0; turn += (want - turn) * (still ? 1 : 0.06);
    spin.rotation.y = turn + (still ? 0 : Math.sin(t * 0.7) * 0.1);
    const wide = Math.max(1, 0.95 / cam.aspect), far = (view.size * wide) / 2 / Math.tan((cam.fov * Math.PI) / 360);
    cam.position.set(0, view.center + Math.sin(view.tilt) * far, Math.cos(view.tilt) * far); cam.lookAt(0, view.center, 0);
    renderer.render(world, cam);
    if (on) raf = requestAnimationFrame(frame);
  }
  const wake = () => { if (on && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const fit = () => { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); if (!raf) { last = performance.now(); frame(last); } };
  const size = new ResizeObserver(fit); size.observe(host); fit();
  const base = new Map(pieces.flatMap((p) => p.mats.map((m) => [m, [m.emissive.getHex(), m.emissiveIntensity]] as const)));
  return {
    target(s) { goal = s; },
    replay() { now = 0; },
    focus(part) { lit = part; for (const [m, [hex, power]] of base) { m.emissive.setHex(hex); m.emissiveIntensity = power; } },
    snap(n) { snapped = n; pressed = (performance.now() - start) / 1000; },
    show(v) { on = v; wake(); },
    dispose() { on = false; cancelAnimationFrame(raf); size.disconnect(); trash.forEach((x) => x.dispose()); renderer.dispose(); renderer.domElement.remove(); }
  };
}
