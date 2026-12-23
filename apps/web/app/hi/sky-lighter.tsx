"use client";
import { useEffect, useRef, useState } from "react";
import styles from "./hi.module.css";

// 하늘 보내기: 라이터 모양 하늘색 측정 장치의 3D 모형. 다인이 만든 목업의 치수와 모양을 그대로 옮겼다(mm, y가 위).
// 실물처럼 단추 한 번에 색 하나씩, 아래 칸부터 켜진다. 색은 노을 예시다(이 화면이 하늘을 재는 것은 아니다).
const SKY = ["#F2A07B", "#F6C9A0", "#E8D9E6", "#A9C9EC", "#6FA3DD"];
type Scene = { set(n: number): void; dispose(): void };

export default function SkyLighter() {
  const box = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene | null>(null);
  const count = useRef(0);
  const [n, setN] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const host = box.current!;
    // 화면 가까이 왔을 때만 3D를 받아 온다
    const near = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      near.disconnect();
      build(host).then((s) => { if (!live) { s.dispose(); return; } scene.current = s; s.set(count.current); }).catch(() => { if (live) setFailed(true); });
    }, { rootMargin: "300px" });
    near.observe(host);
    return () => { live = false; near.disconnect(); scene.current?.dispose(); scene.current = null; };
  }, []);
  function snap() {
    count.current = count.current >= 5 ? 0 : count.current + 1;
    setN(count.current); scene.current?.set(count.current);
  }
  return <div className={styles.sky}>
    <div className={styles.stage} ref={box} role="img" aria-label="하늘색을 담는 라이터 모형. 뚜껑이 열려 있고 불꽃 자리에 색이 다섯 칸으로 켜져요.">{failed && <p>이 기기에서는 3D 모형을 보여 줄 수 없어요.</p>}</div>
    <ol className={styles.colors} aria-label="담은 색">{SKY.map((c, i) => <li key={c} style={i < n ? { background: c } : undefined}>{i < n ? c : ""}</li>)}</ol>
    <button type="button" onClick={snap}>{n >= 5 ? "처음부터 다시" : "하늘색 찍기"}</button>
    <p className={styles.small} role="status">{n >= 5 ? "다섯 색을 다 담았어요!" : "3D 모형이고, 색은 노을 예시예요."}</p>
  </div>;
}

// 화면(OLED, 128×64)도 실물과 같은 순서로 움직인다: 자다가 → 깨서 하늘을 훑고 → 다 담으면 폴짝 뛴다.
const GLYPH: Record<string, number[]> = { "#": [20, 127, 20, 127, 20], "0": [62, 81, 73, 69, 62], "1": [0, 66, 127, 64, 0], "2": [66, 97, 81, 73, 70], "3": [33, 65, 69, 75, 49], "4": [24, 20, 18, 127, 16], "5": [39, 69, 69, 69, 57], "6": [60, 74, 73, 73, 48], "7": [1, 113, 9, 5, 3], "8": [54, 73, 73, 73, 54], "9": [6, 73, 73, 41, 30], A: [126, 17, 17, 17, 126], B: [127, 73, 73, 73, 54], C: [62, 65, 65, 65, 34], D: [127, 65, 65, 34, 28], E: [127, 73, 73, 73, 65], F: [127, 9, 9, 9, 1], K: [127, 8, 20, 34, 65], S: [70, 73, 73, 73, 49], Y: [7, 8, 112, 8, 7], Z: [97, 81, 73, 69, 67], z: [68, 100, 84, 76, 68], "/": [32, 16, 8, 4, 2], ">": [65, 34, 20, 8, 0] };
function oled(ctx: CanvasRenderingContext2D, frames: Record<"sleep" | "peek" | "jump" | "idle" | "blink", string[]>) {
  const clips = Object.fromEntries(Object.entries(frames).map(([k, list]) => [k, list.map((b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)))])) as Record<keyof typeof frames, Uint8Array[]>;
  const last = clips.sleep.length - 1;
  let phase: "fall" | "asleep" | "wake" | "peek" | "jump" | "idle" | "blink" = "asleep", f = last, dir = -1, tick = 0, laps = 0;
  const text = (x: number, y: number, s: string) => { for (const ch of s) { GLYPH[ch]?.forEach((col, c) => { for (let r = 0; r < 7; r++) if ((col >> r) & 1) ctx.fillRect(x + c, y + r, 1, 1); }); x += 6; } };
  return {
    step(n: number) {
      tick++;
      if (n === 0) {
        if (phase !== "fall" && phase !== "asleep") { phase = "fall"; f = 0; }
        else if (phase === "fall") { if (++f >= last) { phase = "asleep"; f = last; dir = -1; } }
        else if (tick % 2 === 0) { f += dir; if (f <= 14) dir = 1; if (f >= last) { f = last; dir = -1; } }
        return;
      }
      if (phase === "fall" || phase === "asleep") phase = "wake";
      if (phase === "wake") { f -= 3; if (f <= 0) { phase = "peek"; f = 0; dir = 1; } return; }
      if (n < 5) {
        if (phase !== "peek") { phase = "peek"; f = 0; dir = 1; return; }
        f += dir; if (f >= clips.peek.length - 1) { f = clips.peek.length - 1; dir = -1; } if (f <= 0) { f = 0; dir = 1; }
        return;
      }
      if (phase === "peek") { phase = "jump"; f = 0; laps = 0; return; }
      if (++f < clips[phase as "jump" | "idle" | "blink"].length) return;
      f = 0; laps++;
      if (phase === "jump" ? laps >= 2 : phase === "blink") { phase = "idle"; laps = 0; }
      else if (phase === "idle") phase = "blink";
    },
    paint(n: number) {
      ctx.fillStyle = "#020406"; ctx.fillRect(0, 0, 128, 64); ctx.fillStyle = "#5ec8ff";
      const bits = (phase === "fall" || phase === "asleep" || phase === "wake" ? clips.sleep : clips[phase])[f];
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if ((bits[y * 8 + (x >> 3)] >> (7 - (x & 7))) & 1) ctx.fillRect(x, y, 1, 1);
      if (!n) { if (phase === "asleep") { const up = Math.floor(tick / 4) % 12; text(52 + (up >> 1), 26 - up, "z"); text(62 + (up >> 1), 14 - (up >> 1), "Z"); } text(80, 50, "> SKY"); return; }
      text(76, 2, `SKY ${n}/5`);
      for (let i = 0; i < n; i++) text(76, 14 + i * 10, SKY[i]);
    }
  };
}

async function build(host: HTMLElement): Promise<Scene> {
  const [THREE, { RoundedBoxGeometry }, { FRAMES }] = await Promise.all([import("three"), import("three/examples/jsm/geometries/RoundedBoxGeometry.js"), import("./oled-frames")]);
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.prepend(renderer.domElement);
  const world = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(30, 1, 1, 2000);
  cam.position.set(0, 60, 410); cam.lookAt(0, 8, 0);
  world.add(new THREE.HemisphereLight(0xf4fffc, 0x2a3a36, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.4); key.position.set(120, 200, 260); world.add(key);
  const rim = new THREE.DirectionalLight(0x9dd2c8, 1.6); rim.position.set(-220, 80, -160); world.add(rim);

  const mat = (color: number, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness });
  const canvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return { c, x: c.getContext("2d")! }; };
  // 마블 필라멘트 질감
  const marbleArt = canvas(256, 256);
  marbleArt.x.fillStyle = "#dcd8d1"; marbleArt.x.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) { const v = 50 + Math.random() * 50, s = Math.random() * 2.2 + 0.4; marbleArt.x.fillStyle = `rgba(${v},${v},${v},${Math.random() * 0.55})`; marbleArt.x.fillRect(Math.random() * 256, Math.random() * 256, s, s); }
  const marbleTex = new THREE.CanvasTexture(marbleArt.c); marbleTex.colorSpace = THREE.SRGBColorSpace;
  const marble = new THREE.MeshStandardMaterial({ map: marbleTex, roughness: 0.75 });
  const black = mat(0x2b3130, 0.5), mint = mat(0x8ecfcc);

  const W = 88, D = 30, HB = 92, HL = 46;
  const g = new THREE.Group(); g.position.y = -76; world.add(g);
  const add = (geo: import("three").BufferGeometry, m: import("three").Material, x: number, y: number, z: number, to: import("three").Object3D = g) => { const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z); to.add(mesh); return mesh; };
  add(new RoundedBoxGeometry(W, HB, D, 5, 7), marble, 0, HB / 2, 0);
  add(new RoundedBoxGeometry(W + 0.8, 3, D + 0.8, 2, 1.2), black, 0, HB - 1.5, 0);
  // 앞면 화면
  add(new RoundedBoxGeometry(60, 38, 2.4, 3, 1.1), black, 0, 56, D / 2 + 0.4);
  const screen = canvas(128, 64), face = oled(screen.x, FRAMES);
  const screenTex = new THREE.CanvasTexture(screen.c); screenTex.magFilter = THREE.NearestFilter; screenTex.colorSpace = THREE.SRGBColorSpace;
  add(new THREE.PlaneGeometry(48, 24), new THREE.MeshBasicMaterial({ map: screenTex }), 0, 56, D / 2 + 1.7);
  // 바람막이와 불꽃
  const chim = new THREE.Group(); chim.position.set(-14, HB, 0); g.add(chim);
  const holes = canvas(170, 90);
  holes.x.fillStyle = "#fff"; holes.x.fillRect(0, 0, 170, 90); holes.x.fillStyle = "#000";
  for (let i = 0; i < 4; i++) for (let r = 0; r < 2; r++) { holes.x.beginPath(); holes.x.arc(31 + i * 36, 28 + r * 34, 10, 0, Math.PI * 2); holes.x.fill(); }
  const holesTex = new THREE.CanvasTexture(holes.c);
  const wall = new THREE.MeshStandardMaterial({ color: 0x59625f, roughness: 0.4, metalness: 0.3, alphaMap: holesTex, side: THREE.DoubleSide, alphaTest: 0.5 });
  for (const [w, x, z, ry] of [[34, 0, 10, 0], [34, 0, -10, 0], [20, 17, 0, Math.PI / 2], [20, -17, 0, Math.PI / 2]]) add(new THREE.PlaneGeometry(w, 18), wall, x, 9, z, chim).rotation.y = ry;
  const curve = [];
  for (let i = 0; i <= 24; i++) { const s = i / 24; curve.push(new THREE.Vector2(Math.max(0.01, s < 0.25 ? 6 + 5 * Math.sin((s / 0.25) * Math.PI / 2) : 11 * Math.pow(Math.max(0, Math.cos(((s - 0.25) / 0.75) * Math.PI / 2)), 1.25)), 2 + s * 41)); }
  const flameGeo = new THREE.LatheGeometry(curve, 32); flameGeo.scale(1, 1, 0.75);
  const pos = flameGeo.attributes.position;
  const paint = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3); flameGeo.setAttribute("color", paint);
  const flame = add(flameGeo, new THREE.MeshBasicMaterial({ vertexColors: true }), 0, 0, 0, chim);
  // 번지는 빛
  const haloArt = canvas(128, 128);
  const soft = haloArt.x.createRadialGradient(64, 64, 4, 64, 64, 64); soft.addColorStop(0, "rgba(255,255,255,.75)"); soft.addColorStop(1, "rgba(255,255,255,0)");
  haloArt.x.fillStyle = soft; haloArt.x.fillRect(0, 0, 128, 128);
  const haloTex = new THREE.CanvasTexture(haloArt.c);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  halo.scale.set(120, 130, 1); halo.position.set(0, 24, -6); chim.add(halo);
  // 파란 단추
  add(new RoundedBoxGeometry(20, 5, 20, 2, 1.5), black, 18, HB + 2.5, 0);
  const cap = add(new THREE.CylinderGeometry(7, 7, 7, 32), mat(0x3b82f6, 0.45), 18, HB + 8, 0);
  // 뚜껑(오른쪽 경첩, 열린 채)
  const hinge = new THREE.Group(); hinge.position.set(W / 2, HB, 0); hinge.rotation.z = -2; g.add(hinge);
  add(new RoundedBoxGeometry(W, HL, D, 5, 7), black, -W / 2, HL / 2, 0, hinge);
  add(new THREE.CylinderGeometry(3.2, 3.2, 18, 16), mint, 1.2, 0, 0, hinge).rotation.x = Math.PI / 2;
  g.position.x = -26; // 뚜껑이 오른쪽으로 눕는 만큼 왼쪽으로

  const colors = SKY.map((c) => new THREE.Color(c)), off = new THREE.Color("#8b9693"), tmp = new THREE.Color();
  let n = 0, pressed = -10, stepped = -1, visible = true, raf = 0, turn = -0.28, drag: { x: number; at: number } | null = null, touched = false;
  function draw(t: number) {
    // 도트 동작은 실물처럼 0.08초에 한 장. 움직임을 줄이기로 한 사람에게는 누를 때만 다음 모습으로 바뀐다
    if (t - stepped >= 0.08) { if (!still) face.step(n); stepped = t; face.paint(n); }
    screenTex.needsUpdate = true;
    for (let v = 0; v < pos.count; v++) {
      const f = Math.min(1, Math.max(0, (pos.getY(v) - 4) / 34)) * 4, a = Math.floor(f);
      if (a < n) tmp.copy(colors[a]).lerp(colors[Math.min(a + 1, n - 1, 4)], f - a); else tmp.copy(off);
      paint.setXYZ(v, tmp.r, tmp.g, tmp.b);
    }
    paint.needsUpdate = true;
    if (!still) flame.scale.x = 1 + (n ? 0.04 * Math.sin(t * 9) : 0);
    halo.material.opacity = n ? 0.22 + n * 0.07 : 0;
    if (n) halo.material.color.copy(colors[n - 1]);
    cap.position.y = HB + 8 - 3 * Math.max(0, 1 - (t - pressed) / 0.25);
    if (!touched && !still) turn = -0.28 + Math.sin(t * 0.6) * 0.22;
    g.rotation.y = turn;
    renderer.render(world, cam);
  }
  const clock = () => performance.now() / 1000;
  const loop = () => { raf = 0; if (!visible) return; draw(clock()); raf = requestAnimationFrame(loop); };
  const wake = () => { if (!raf && visible) raf = requestAnimationFrame(loop); };
  const fit = () => { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; renderer.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); draw(clock()); };
  const size = new ResizeObserver(fit); size.observe(host);
  const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; wake(); }); seen.observe(host);
  // 옆으로 끌면 돌아간다. 위아래로 끌면 화면이 넘어간다(touch-action:pan-y)
  const down = (e: PointerEvent) => { drag = { x: e.clientX, at: turn }; touched = true; };
  const move = (e: PointerEvent) => { if (drag) turn = drag.at + (e.clientX - drag.x) * 0.01; };
  const up = () => { drag = null; };
  host.addEventListener("pointerdown", down); addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  fit(); wake();
  return {
    set(next) { n = next; pressed = clock(); if (still) for (let i = 0; i < 40; i++) face.step(n); },
    dispose() {
      visible = false; cancelAnimationFrame(raf); size.disconnect(); seen.disconnect();
      host.removeEventListener("pointerdown", down); removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      world.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as import("three").Material).dispose(); } });
      halo.material.dispose(); for (const t of [marbleTex, screenTex, holesTex, haloTex]) t.dispose();
      renderer.dispose(); renderer.domElement.remove();
    }
  };
}
