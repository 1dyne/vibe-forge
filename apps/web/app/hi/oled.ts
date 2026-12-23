// 하늘색을 찍는 라이터의 화면. 색은 노을 예시다(이 화면이 하늘을 재는 것은 아니다).
export const SKY = ["#F2A07B", "#F6C9A0", "#E8D9E6", "#A9C9EC", "#6FA3DD"];

// 화면(OLED, 128×64)도 실물과 같은 순서로 움직인다: 자다가 → 깨서 하늘을 훑고 → 다 담으면 폴짝 뛴다.
const GLYPH: Record<string, number[]> = { "#": [20, 127, 20, 127, 20], "0": [62, 81, 73, 69, 62], "1": [0, 66, 127, 64, 0], "2": [66, 97, 81, 73, 70], "3": [33, 65, 69, 75, 49], "4": [24, 20, 18, 127, 16], "5": [39, 69, 69, 69, 57], "6": [60, 74, 73, 73, 48], "7": [1, 113, 9, 5, 3], "8": [54, 73, 73, 73, 54], "9": [6, 73, 73, 41, 30], A: [126, 17, 17, 17, 126], B: [127, 73, 73, 73, 54], C: [62, 65, 65, 65, 34], D: [127, 65, 65, 34, 28], E: [127, 73, 73, 73, 65], F: [127, 9, 9, 9, 1], K: [127, 8, 20, 34, 65], S: [70, 73, 73, 73, 49], Y: [7, 8, 112, 8, 7], Z: [97, 81, 73, 69, 67], z: [68, 100, 84, 76, 68], "/": [32, 16, 8, 4, 2], ">": [65, 34, 20, 8, 0] };
export function oled(ctx: CanvasRenderingContext2D, frames: Record<"sleep" | "peek" | "jump" | "idle" | "blink", string[]>) {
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
