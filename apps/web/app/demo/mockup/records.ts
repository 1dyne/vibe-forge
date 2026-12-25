import { ShapeRecordInput, buildShapeRecord, type ShapeRecord } from "../../../lib/shape/record";

// 견본 외형 기록. two = 따로 떨어진 두 장치, fail = 맞지 않는 설계, big = 판에 안 올라가는 큰 몸체, tall = 사람 키와 견주는 큰 물건
const make = (bodies: unknown[]): ShapeRecord => buildShapeRecord(ShapeRecordInput.parse({ bodies }), "2026-12-25T00:00:00.000Z").record!;

const remote = { id: "remote", name: "리모컨", shell: { kind: "box", size: [62, 38, 18], wall: 2, floor: 2, lid: 2, radius: 4 },
  items: [
    { id: "board", name: "보드", kind: "board", size: [25, 18, 4], at: [-16.5, 0, 2], basis: "datasheet", port: { wall: "left", width: 9, height: 3.2 } },
    { id: "cell", name: "전지", kind: "battery", size: [22, 26, 5], at: [14, 0, 2], basis: "measured" },
    { id: "button", name: "단추", kind: "other", size: [6, 6, 5], at: [-16, 0, 9], basis: "datasheet", port: { wall: "top" } }
  ],
  openings: [{ id: "usb", name: "USB", wall: "left", offset: 0, bottom: 2, width: 10, height: 4.5 }, { id: "btn", name: "단추", wall: "top", x: -16, y: 0, width: 8, depth: 8 }] };
const lamp = { id: "lamp", name: "무드등", shell: { kind: "box", size: [110, 80, 46], wall: 2.4, floor: 2.4, lid: 2.4, radius: 8 },
  items: [
    { id: "main", name: "메인 보드", kind: "board", size: [52, 28, 8], at: [0, -22.4, 2.4], basis: "measured", port: { wall: "back", width: 9, height: 3.5 } },
    { id: "led", name: "LED 링", kind: "other", size: [60, 60, 4], at: [0, 6, 30], basis: "datasheet" },
    { id: "pack", name: "전지", kind: "battery", size: [40, 30, 10], at: [-25, 14, 2.4], basis: "measured" },
    { id: "amp", name: "스피커", kind: "actuator", size: [28, 28, 14], at: [30, 14, 2.4], basis: "assumed" }
  ],
  openings: [{ id: "usb", name: "USB", wall: "back", offset: 0, bottom: 4, width: 11, height: 6 }] };

export const DEMO_RECORDS = {
  two: make([remote, lamp]),
  fail: make([{ ...remote, shell: { ...remote.shell, size: [48, 34, 14] }, openings: [{ ...remote.openings[0], offset: 9 }] }]),
  big: make([{ id: "arm", name: "로봇 받침", shell: { kind: "box", size: [267, 104, 137], wall: 3, floor: 3, lid: 0 }, items: [], openings: [] }, { id: "pod", name: "센서 통", shell: { kind: "cylinder", diameter: 70, height: 90, wall: 2, floor: 2, lid: 2 }, items: [{ id: "cam", name: "카메라", kind: "sensor", size: [25, 24, 9], at: [0, 0, 2], basis: "datasheet" }], openings: [] }])
,
  tall: make([{ id: "stand", name: "스탠드", shell: { kind: "box", size: [140, 140, 900], wall: 3, floor: 3, lid: 3 }, items: [{ id: "drv", name: "LED 드라이버", kind: "board", size: [60, 40, 25], at: [0, 0, 3], basis: "datasheet" }], openings: [] }])
} as const;

/** 작동 목업 견본: 뚜껑이 열리고 불이 켜진다 (three.js) */
export const DEMO_LIVE = `<style>body{background:#eef4f2}button{position:fixed;left:12px;bottom:12px;padding:10px 14px;border:0;border-radius:12px;background:#9DD2C8;font:600 14px system-ui}</style>
<button id="b">열기</button>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
const r = new THREE.WebGLRenderer({ antialias: true }); r.setPixelRatio(Math.min(2, devicePixelRatio)); document.body.appendChild(r.domElement);
const s = new THREE.Scene(); s.background = new THREE.Color('#eef4f2');
const c = new THREE.PerspectiveCamera(35, 1, 1, 2000); c.position.set(150, 120, 190);
const o = new OrbitControls(c, r.domElement); o.target.set(0, 25, 0); o.enableDamping = true;
s.add(new THREE.HemisphereLight('#fff', '#89a', 1.6)); const d = new THREE.DirectionalLight('#fff', 1.6); d.position.set(1, 2, 1); s.add(d);
const m = new THREE.MeshStandardMaterial({ color: '#9DD2C8', roughness: .5 });
const base = new THREE.Mesh(new THREE.BoxGeometry(110, 44, 80), m); base.position.y = 22; s.add(base);
const hinge = new THREE.Group(); hinge.position.set(0, 44, -40); s.add(hinge);
const lid = new THREE.Mesh(new THREE.BoxGeometry(110, 3, 80), m); lid.position.set(0, 1.5, 40); hinge.add(lid);
const glow = new THREE.Mesh(new THREE.TorusGeometry(26, 3, 16, 48), new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: '#ffcf5a', emissiveIntensity: 0 })); glow.rotation.x = Math.PI / 2; glow.position.y = 45; s.add(glow);
let open = false, t = 0;
document.getElementById('b').onclick = (e) => { open = !open; e.target.textContent = open ? '닫기' : '열기'; };
function size() { r.setSize(innerWidth, innerHeight); c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); } addEventListener('resize', size); size();
(function loop() { requestAnimationFrame(loop); t += ((open ? 1 : 0) - t) * .08; hinge.rotation.x = -t * 1.9; glow.material.emissiveIntensity = t * 2; o.update(); r.render(s, c); })();
</script>`;
