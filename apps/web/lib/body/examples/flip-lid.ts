import type { BodyExample } from "./index";

// 예시 하나: 뚜껑을 젖혀 여는 손안의 장치. 틀이 아니라 읽고 고쳐 쓰는 보기다.
// 스위치·센서·화면의 크기는 흔한 모듈의 값을 가정했다. 실물을 재서 고친다.
export const FLIP_LID: BodyExample = {
  title: "젖혀 여는 뚜껑", shows: "핀 경첩, 120도에서 멈추는 턱, 걸쇠, 스위치를 누르는 얇은 날, 투명한 빛 조각",
  pieces: [
    { id: "body_back", name: "몸체 뒤쪽", print: { turn: [-90, 0, 0], note: "바깥 면을 바닥에. 서포트 없이" } },
    { id: "body_front", name: "몸체 앞쪽", print: { turn: [90, 0, 0], note: "바깥 면을 바닥에. 서포트 없이" } },
    { id: "cap", name: "뚜껑", print: { turn: [180, 0, 0], note: "윗면을 바닥에. 층 높이 0.2mm, 서포트 없이" } },
    { id: "flame", name: "불꽃", material: "투명이나 흰색", print: { turn: [0, 0, 0], note: "넓은 밑판을 바닥에" } }
  ],
  parts: [
    { ref: "board", name: "보드", sizeMm: [21, 1.9, 80], atMm: [0, 1.4, 2], in: "body_back" },
    { ref: "battery", name: "배터리", sizeMm: [19, 2, 25], atMm: [0, 4.3, 8], in: "body_back" },
    { ref: "sensor", name: "색 센서", sizeMm: [20, 2.6, 20], atMm: [0, 4, 50], in: "body_back", opens: [{ to: "+y", sizeMm: [6, 6] }] },
    { ref: "screen", name: "화면", sizeMm: [27, 4, 27], atMm: [0, -3.1, 44], in: "body_front", opens: [{ to: "-y", sizeMm: [22, 11], atMm: [0, 0, 60] }] },
    { ref: "button", name: "엄지 단추", sizeMm: [6, 4, 6], atMm: [0, -3.1, 27], in: "body_front", opens: [{ to: "-y", sizeMm: [3, 3] }] },
    { ref: "lid_switch", name: "뚜껑 스위치", sizeMm: [6, 9, 5], atMm: [-6.9, 0, 84.2], in: "body_back", module: "switch_part", pressed: { by: "cap", from: "+z", minMm: 1.2, maxMm: 1.4 } },
    { ref: "strip", name: "LED 띠", sizeMm: [14, 10, 2.2], atMm: [7.25, 0, 84.8], in: "body_back" }
  ],
  moves: [{ name: "뚜껑", pieces: ["cap"], kind: "turn", axis: [0, 1, 0], atMm: [-21.225, 0, 90], to: -120, pin: { diameterMm: 1.75, lengthMm: 11, what: "1.75mm 필라멘트" } }],
  touches: [{ between: ["cap", "body_back"], atMm: [16.5, 0, 91.4], sizeMm: [3, 5, 3], maxMm: 0.45, why: "닫힌 뚜껑이 걸리는 자리" }, { between: ["cap", "body_front"], atMm: [16.5, 0, 91.4], sizeMm: [3, 5, 3], maxMm: 0.45, why: "닫힌 뚜껑이 걸리는 자리" }],
  steps: [
    { title: "불꽃과 LED 띠 넣기", action: "LED 띠를 몸체 뒤쪽 윗부분 칸에 놓고, 불꽃의 밑판을 그 위 홈에 끼워요.", pieces: ["body_back", "flame"], parts: ["strip"], check: "불꽃이 윗구멍으로 똑바로 서요." },
    { title: "뚜껑 스위치 넣기", action: "선을 이은 스위치를 단추가 위로 오게 칸에 끼워요.", pieces: ["body_back"], parts: ["lid_switch"], check: "단추가 네모 구멍 가운데에 보여요." },
    { title: "뚜껑 끼우기", action: "핀을 몸체 뒤쪽 경첩 구멍에 넣고, 뚜껑의 마디를 핀에 끼워요.", pieces: ["body_back", "cap"], check: "뚜껑이 핀에서 부드럽게 돌아요." },
    { title: "스위치 눌러 보기", action: "앞쪽을 손으로 맞대고 뚜껑을 닫아 봐요.", pieces: ["body_back", "body_front", "cap"], parts: ["lid_switch"], check: "닫으면 딸깍하고, 놓아도 뚜껑이 들리지 않아요." },
    { title: "안쪽 부품 넣기", action: "배터리와 색 센서를 뒤쪽에, 화면과 단추를 앞쪽에 양면테이프로 붙이고, 보드를 가로대 위에 놓아요.", pieces: ["body_back", "body_front"], parts: ["battery", "sensor", "screen", "button", "board"], check: "창과 구멍으로 화면과 단추가 보여요." },
    { title: "몸체 닫기", action: "뚜껑을 연 채로 앞쪽을 맞대고, 뒤에서 M2×10 나사 4개를 조여요.", pieces: ["body_back", "body_front"], check: "틈이 없고, 뚜껑이 120도쯤에서 멈춰요." }
  ],
  source: `// 뚜껑을 젖혀 여는 손안의 장치. 앞이 -y, 앞에서 볼 때 오른쪽이 +x, 위가 +z. 경첩은 왼쪽이라 오른손 엄지로 연다. mm
// ── 재서 고칠 값 ──
sw = [6, 6];      // 택트 스위치 몸통 가로·세로
sw_h = 5; sw_cap = 1.5; // 스위치 바닥부터 단추 끝까지, 그 가운데 단추가 튀어나온 만큼
sw_legs = 9;      // 납땜 다리 끝에서 끝까지 (앞뒤 방향)
strip = [14, 10, 2.2]; // LED 띠: 길이·폭·두께
pin = 1.75;       // 경첩 핀: 1.75mm 필라멘트
c = 0.3;          // 끼움 여유
// ── 몸체 ──
W = 37; D = 14; Z = 90; H = 22; t = 1.6;   // 폭·앞뒤·몸체 높이·뚜껑 높이·벽
rim = 0.2;                                 // 닫힌 뚜껑과 몸체 사이
// ── 경첩: 축은 벽 밖, 몸체 마디 둘 사이에 뚜껑 마디 하나 ──
cap_hole = pin + c; body_hole = pin + c/2;
R = cap_hole/2 + 1.4; out = R + c;         // 마디 반지름, 벽에서 축까지
gap = 0.4; k = (D - 2*gap)/3;              // 마디 사이 틈, 마디 길이
stop = 120;                                // 멈추는 각도
// ── 누름쇠: 45도로 내려온 얇은 날이 휘면서 단추를 누른다 ──
drop = 10; blade = 1.2; nub = 1.3;
btn = -0.8;                                // 단추 끝은 몸체 윗면보다 0.8 아래
press = 1.25;                              // 스위치가 없다면 내려갈 깊이
m = t + drop;                              // 스위치 가운데 (경첩 벽에서)
// ── 걸림 ──
reach = W - t + out; sr = W - t - c - 9/(2*reach); grab = 0.4; tongue = 1.2;
// ── 빛 조각 ──
flame = [11, 7.6, 16]; flange = 1.2;
la = m + sw.x/2 + c + 1.2; lb = W - t;     // 빛 자리의 두 끝
fl = strip.x + 2*c + 2; fw = D - 2*t - 2*c; fm = (la + lb)/2; fx = fm - 1;

// 윗면을 기준으로 놓는다: x는 경첩이 있는 왼쪽 벽에서 안쪽으로, z는 몸체 윗면에서
module deck() translate([-W/2, 0, Z]) children();
module prism(y0, y1, pts) translate([0, y1, 0]) rotate([90, 0, 0]) linear_extrude(y1 - y0) polygon(pts);
module block(x0, x1, y0, y1, z0, z1) translate([x0, y0, z0]) cube([x1 - x0, y1 - y0, z1 - z0]);
module rody(y0, y1, x, z, r) translate([x, y1, z]) rotate([90, 0, 0]) cylinder(h = y1 - y0, r = r);
module outline(in = 0) offset(delta = -in) hull() { for (y = [-1, 1]) { translate([0.8, y*(D/2 - 0.8)]) circle(0.8); translate([W - 2.5, y*(D/2 - 2.5)]) circle(2.5); } }
function disc(x, y, r) = [for (i = [0:39]) [x + r*cos(i*9), y + r*sin(i*9)]];

module fixed_knuckle(y0, y1) hull() {
  turn = 180 - stop; lug = [-out - (out*cos(turn) + 3*sin(turn)), out*sin(turn) - 3*cos(turn)];
  rody(y0, y1, -out, 0, R);
  prism(y0, y1, [lug, [0.6, -2.2], [0.6, -(out - lug.x/2 + 5)]]);
}
module cap_knuckle() hull() { rody(-k/2, k/2, -out, 0, R); prism(-k/2, k/2, [[0.6, 2.2], [0.6, out + R + 1.5], [0.4, 2.2]]); }

module seats() intersection() {
  translate([0, 0, -20]) linear_extrude(20) outline();
  union() { block(0, la, -D, D, btn - sw_h - 1.4, -0.5); block(la - 1.2, W, -D, D, -t - flange - strip.z - 1.8, -0.5); }
}
module seat_cuts() {
  y1 = sw.y/2 + c; low = btn - sw_h;
  block(m - sw.x/2 - c, m + sw.x/2 + c, -y1, y1, low, -t + 0.05);                 // 스위치 몸통
  block(m - sw.x/2 - c, m + sw.x/2 + c, -sw_legs/2 - c, sw_legs/2 + c, low, low + 1.4); // 다리
  block(m - nub - 0.9, m + nub + 0.9, -2.3, 2.3, -3, 1);                          // 누름쇠가 들어오는 구멍
  block(m - 1.6, m + 1.6, -sw_legs/2 - c, sw_legs/2 + c, low - 3, low + 0.1);      // 전선 구멍
  f1 = -t; f0 = f1 - flange - 0.2; s0 = f0 - strip.z - 0.2;
  translate([fx, 0, f1 - 0.1]) linear_extrude(3) scale([flame.x/2 + c, flame.y/2 + c]) circle(1, $fn = 64);
  block(fm - fl/2 - c, fm + fl/2 + c, -D/2 + t, D/2 - t, f0, f1);                 // 빛 조각의 밑판
  block(fm - strip.x/2 - c, fm + strip.x/2 + c, -D/2 + t, D/2 - t, s0, f0 + 0.1); // LED 띠
  block(fm - 2, fm + 2, -D/2 + t + 1, D/2 - t - 1, s0 - 4, s0 + 0.1);
}
// 뚜껑의 혀에 있는 산이 걸리는 턱. 양 끝을 45도로 깎아 눕혀 뽑아도 서포트가 없다
module latch_rib() { h = D/2 - t - c - 0.5; difference() {
  hull() { block(sr - 1.8, sr, -h, h, -1, 0); block(sr - 1.8, sr, -h + 3, h - 3, 0, 3); }
  prism(-D, D, [[sr + 0.01, 0.3], [sr + 0.01, 1.9], [sr - 0.8, 1.1]]);
  prism(-D, D, [[sr + 0.01, 2.4], [sr + 0.01, 3.1], [sr - 0.7, 3.1]]);
} }

posts = [for (x = [-13.7, 13.7], z = [8, 77]) [x, z]];
module rodxz(p, y0, y1, r) translate([p.x, y1, p.y]) rotate([90, 0, 0]) cylinder(h = y1 - y0, r = r);
module inside() translate([-W/2, 0, 0]) linear_extrude(Z) outline(0.5);
module body() difference() {
  union() {
    translate([-W/2, 0, 0]) difference() { linear_extrude(Z) outline(); translate([0, 0, t]) linear_extrude(Z - 2*t) outline(t); }
    deck() { seats(); latch_rib(); fixed_knuckle(-D/2, -k/2 - gap); fixed_knuckle(k/2 + gap, D/2); }
    intersection() { inside(); for (p = posts) rodxz(p, -D/2, D/2, 2.6); }
    for (z = [2, 38, 75]) translate([-10, D/2 - 4.6, z - 0.5]) cube([20, 3.6, 2]);         // 보드를 받치는 가로대
    translate([0, 0, 30]) difference() { translate([-4.6, -6.2, -4.6]) cube([9.2, 4, 9.2]); translate([-3.3, -10, -3.3]) cube([6.6, 10, 6.6]); } // 앞 단추 테
  }
  // 뚜껑 마디가 지나는 모서리를 45도로 깎아 틈을 낸다
  deck() prism(-k/2 - gap/2, k/2 + gap/2, [[-0.01, 0.1], [0.7, 0.1], [0.6, 0], [-0.01, -0.6]]);
  deck() { seat_cuts(); rody(-D/2 + 1.2, -k/2, -out, 0, body_hole/2); rody(k/2, D/2 - 1.2, -out, 0, body_hole/2); }
  for (p = posts) { rodxz(p, 0, D, 1.2); rodxz(p, D/2 - 2.2, D, 2.1); rodxz(p, -D/2 + 1.6, 1, 0.875); } // M2 나사: 뒤에서 넣는다
  translate([-11.5, -D, 54]) cube([23, D, 12]);                  // 화면 창 (앞)
  translate([0, 0, 30]) rotate([90, 0, 0]) cylinder(h = D, d = 4.4); // 엄지 단추 (앞)
  translate([0, D, 60]) rotate([90, 0, 0]) cylinder(h = D, d = 10);  // 색 센서 창 (뒤)
  hull() for (x = [-3.4, 3.4]) translate([x, -1.4, -1]) cylinder(h = 4, d = 4); // 충전 구멍 (바닥)
}
// 앞쪽 조각에서 뒤쪽 조각 안으로 들어가는 맞춤 턱
module tabs() mirror([0, 1, 0]) for (x = [-1, 1], z = [22, 50]) scale([x, 1, 1]) translate([W/2 - t, 0, z]) {
  hull() { translate([-1.6, 0, 0]) cube([1.7, 0.4, 9]); translate([-0.1, 0, 0]) cube([0.2, 2.2, 9]); }
  translate([-1.6, -2.6, 0]) cube([1.35, 2.8, 9]);
}
// 뚜껑 스위치의 생김새 (검사에 쓴다)
module switch_part() deck() translate([m, 0, btn - sw_h]) { translate([-sw.x/2, -sw.y/2, 0]) cube([sw.x, sw.y, sw_h - sw_cap]); translate([-1, -sw_legs/2, 0]) cube([2, sw_legs, 0.4]); cylinder(h = sw_h, d = 3.5); }
module body_back() intersection() { body(); translate([-50, 0, -1]) cube([100, 50, 200]); }
module body_front() { intersection() { body(); translate([-50, -50, -1]) cube([100, 50, 200]); } tabs(); }

module cap() deck() difference() {
  union() {
    difference() {
      translate([0, 0, rim]) linear_extrude(H - rim) outline();
      translate([0, 0, -1]) linear_extrude(H - t + 1) outline(t);
      for (e = [-1, 1]) block(W - t - 1, W + 1, e*3.3 - 0.3, e*3.3 + 0.3, -1, 12);   // 혀 양옆의 트임
      block(W - t - 0.5, W - tongue, -3, 3, -1, 12);
    }
    cap_knuckle();
    // 혀의 산: 45도라 서포트 없이 뽑히고, 당기면 넘어간다
    tip = sr - grab; b = W - tongue + 0.3; prism(-1.9, 1.9, [[tip, 1.45], [tip, 1.35], [b, max(rim, 1.35 - (b - tip))], [b, 1.45 + b - tip]]);
    n = btn - press + nub;                                         // 누름쇠 끝
    hull() { rody(-1.5, 1.5, m, n, blade/2); rody(-2.5, 2.5, t - 0.2, n + drop + 0.2, blade/2); }
    rody(-1.5, 1.5, m, n, nub);
  }
  rody(-k, k, -out, 0, cap_hole/2);
  for (e = [-1, 1]) prism(min(e*k/2 + e*gap/2, e*D), max(e*k/2 + e*gap/2, e*D), [[-0.01, rim - 0.1], [0.7, rim - 0.1], [0.6, rim], [-0.01, rim + 0.6]]);
}

module flame() deck() translate([0, 0, -t - flange]) difference() {
  union() {
    block(fm - fl/2, fm + fl/2, -fw/2, fw/2, 0, flange);
    translate([fx, 0, 0]) scale([1, flame.y/flame.x, 1]) rotate_extrude() polygon(concat([[0, 0]], prof(flame.x/2, flame.z + flange + t)));
  }
  translate([fx, 0, -0.01]) scale([1, flame.y/flame.x, 1]) rotate_extrude() polygon(concat([[0, 0]], prof(flame.x/2 - 1.9, flame.z + flange + t - 5)));
}
function prof(r, h) = concat([[r, 0], [r, 0.25*h]], [for (i = [1:12]) [max(0, r*pow(cos(i*7.5), 0.8)), 0.25*h + 0.75*h*pow(sin(i*7.5), 1.25)]]);
`
};
