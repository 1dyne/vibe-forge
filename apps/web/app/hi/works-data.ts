// 하늘색을 찍는 라이터의 부품과 조립 순서. 달그락에 기록된 설계에서 옮겼다.
// 상태 문구는 실물로 확인한 만큼만 적는다.
export type Part = { id: string; name: string; does: string };
export type Step = { say: string; parts: string[] };

export const PARTS: Part[] = [
  { id: "case", name: "몸통·뚜껑", does: "3D 프린터로 뽑은 라이터 모양 케이스예요." },
  { id: "board", name: "NU40 보드", does: "색을 읽고, 화면과 불꽃을 켜는 두뇌예요." },
  { id: "sensor", name: "색 센서", does: "하늘의 빨강·초록·파랑을 숫자로 읽어요." },
  { id: "oled", name: "OLED 화면", does: "담은 색의 이름과 달그락을 보여 줘요." },
  { id: "flame", name: "불꽃 LED 5칸", does: "담은 색이 아래부터 한 칸씩 켜져요." },
  { id: "button", name: "파란 단추", does: "한 번 누르면 하늘색을 하나 담아요." }
];
export const STEPS: Step[] = [
  { say: "몸통부터 세워요", parts: ["case"] },
  { say: "NU40 보드를 바닥 소켓에 꽂아요", parts: ["board"] },
  { say: "등 뒤 구멍에 색 센서를 넣어요", parts: ["sensor"] },
  { say: "앞 창에 화면을 끼워요", parts: ["oled"] },
  { say: "LED가 든 불꽃을 세워요", parts: ["flame"] },
  { say: "단추를 얹어요", parts: ["button"] },
  { say: "뚜껑을 달면 완성! 아까 본 하늘색을 담아 보세요", parts: ["case"] }
];
export const STATUS = "누코드 NU40 사용 · 실물로 색 찍기 확인 · 조립 마무리 중";
