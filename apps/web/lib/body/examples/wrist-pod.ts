import type { BodyExample } from "./index";

// 예시 둘: 손목에 차는 둥근 통. 상자가 없는 곡면을 겹치고 빼서 만든다. 부품의 크기는 가정한 값이다.
export const WRIST_POD: BodyExample = {
  title: "손목에 차는 둥근 통", shows: "곡면 껍데기, 손목을 따라 휜 바닥, 끈 구멍, 맞춤 턱과 나사",
  pieces: [
    { id: "pod_top", name: "윗덮개", print: { turn: [180, 0, 0], note: "윗면을 바닥에. 둥근 가장자리에 서포트를 넣어요", supports: true } },
    { id: "pod_base", name: "바닥 통", print: { turn: [0, 0, 0], note: "휜 바닥에 서포트를 넣어요", supports: true } }
  ],
  parts: [
    { ref: "board", name: "보드", sizeMm: [21, 18, 4], atMm: [0, 0, 6.6], in: "pod_base", opens: [{ to: "-y", sizeMm: [9, 3.4], atMm: [0, 0, 8.6] }] },
    { ref: "battery", name: "배터리", sizeMm: [25, 19, 2], atMm: [0, 0, 4.4], in: "pod_base" },
    { ref: "light", name: "불빛", sizeMm: [5, 5, 1.6], atMm: [0, 0, 11], opens: [{ to: "+z", sizeMm: [4, 4] }] }
  ],
  moves: [], touches: [],
  steps: [
    { title: "부품 넣기", action: "배터리를 바닥에 붙이고 그 위에 보드를 양면테이프로 붙여요.", pieces: ["pod_base"], parts: ["battery", "board", "light"], check: "충전 구멍으로 단자가 보여요." },
    { title: "덮개 닫기", action: "덮개를 맞추고 아래에서 M2×10 나사 2개를 조여요.", pieces: ["pod_base", "pod_top"], check: "틈이 없어요." },
    { title: "끈 끼우기", action: "너비 18mm 끈을 양쪽 구멍에 통과시켜요.", pieces: ["pod_base"], check: "당겨도 안 빠져요." }
  ],
  source: `// 손목에 차는 둥근 통. 앞이 -y, 위가 +z. mm
L = 48; W = 38; H = 16; t = 1.8;   // 길이·폭·높이·벽
seam = 9; c = 0.3;                 // 두 조각이 갈리는 높이, 여유
wrist = 34;                        // 손목 반지름
strap = [18.6, 2.6];               // 끈 구멍
posts = [[-17, 0], [17, 0]];       // 나사 자리

// 가장자리가 둥근 조약돌. in만큼 안으로 줄이면 껍데기의 속이 된다
module disc(z, inset) translate([0, 0, z]) scale([L/2 - inset, W/2 - inset, 1]) cylinder(h = 0.01, r = 1, $fn = 96);
module egg(in = 0) hull() { disc(in, 3 + in); disc(4, in); for (a = [0:15:90]) disc(H - 6 + (6 - in)*sin(a), 6 - (6 - in)*cos(a)); }
module band(z0, z1) translate([-60, -60, z0]) cube([120, 120, z1 - z0]);
module ring(a, b, z0, z1) intersection() { difference() { egg(a); egg(b); } band(z0, z1); }
module post(p, z0, z1, r) translate([p.x, p.y, z0]) cylinder(h = z1 - z0, r = r);
module lugs() for (e = [-1, 1]) difference() {   // 끈 고리
  hull() { translate([e*(L/2 - 4), 0, 4.5]) cube([4, strap.x + 6, 5], center = true); translate([e*(L/2 + 4.5), 0, 3]) rotate([90, 0, 0]) cylinder(h = strap.x + 6, r = 2.4, center = true); }
  translate([e*(L/2 + 1.4), 0, 3]) cube([strap.y, strap.x, 20], center = true);
}

module pod_base() difference() {
  union() {
    ring(0, t, 0, seam); intersection() { egg(); band(0, 4.2); }
    difference() { lugs(); egg(0.5); }
    for (p = posts) post(p, 2, seam, 3);
  }
  translate([0, 0, -wrist + 1.4]) rotate([90, 0, 0]) cylinder(h = 100, r = wrist, center = true, $fn = 160); // 손목을 따라 휜 바닥
  for (p = posts) { post(p, -1, 20, 1.2); post(p, -1, 5, 2.1); }
  translate([-5, -W, 6]) cube([10, W, 20]);         // 충전 구멍
}
module pod_top() difference() {
  union() {
    ring(0, t, seam, H);
    ring(t - 0.3, t + c + 1.2, seam, seam + 1.6); ring(t + c, t + c + 1.2, seam - 1.6, seam + 0.1);          // 맞춤 턱
    intersection() { egg(1); for (p = posts) post(p, seam, H, 3); }
  }
  for (p = posts) post(p, seam - 1, H - 2, 0.875);
  translate([-6, -W, 0]) cube([12, W - 8, 10.6]);   // 충전 구멍 위쪽
  cylinder(h = 40, d = 6);                          // 불빛 창
}
`
};
