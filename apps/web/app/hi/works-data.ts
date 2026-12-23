// 요즘 만드는 것들. 부품과 조립 순서는 달그락에 기록된 설계에서 옮겼다.
// 상태 문구는 실물로 확인한 만큼만 적는다.
export type Part = { id: string; name: string; does: string };
export type Step = { say: string; parts: string[] };
export type Work = { id: "sky" | "pod" | "scale"; title: string; line: string; status: string; parts: Part[]; steps: Step[] };

export const SKY_WORK: Work = {
  id: "sky", title: "하늘색을 찍는 라이터", line: "하늘을 향해 누르면 색을 하나씩 담아요.", status: "누코드 NU40 사용 · 실물로 색 찍기 확인 · 조립 마무리 중",
  parts: [
    { id: "case", name: "몸통·뚜껑", does: "3D 프린터로 뽑은 라이터 모양 케이스예요." },
    { id: "board", name: "NU40 보드", does: "색을 읽고, 화면과 불꽃을 켜는 두뇌예요." },
    { id: "sensor", name: "색 센서", does: "하늘의 빨강·초록·파랑을 숫자로 읽어요." },
    { id: "oled", name: "OLED 화면", does: "담은 색의 이름과 달그락을 보여 줘요." },
    { id: "flame", name: "불꽃 LED 5칸", does: "담은 색이 아래부터 한 칸씩 켜져요." },
    { id: "button", name: "파란 단추", does: "한 번 누르면 하늘색을 하나 담아요." }
  ],
  steps: [
    { say: "몸통부터 세워요", parts: ["case"] },
    { say: "NU40 보드를 바닥 소켓에 꽂아요", parts: ["board"] },
    { say: "등 뒤 구멍에 색 센서를 넣어요", parts: ["sensor"] },
    { say: "앞 창에 화면을 끼워요", parts: ["oled"] },
    { say: "LED가 든 불꽃을 세워요", parts: ["flame"] },
    { say: "단추를 얹어요", parts: ["button"] },
    { say: "뚜껑을 달면 완성! 이제 하늘색을 찍어 보세요", parts: ["case"] }
  ]
};
export const POD_WORK: Work = {
  id: "pod", title: "움직임을 기억하는 포드", line: "몸에 차고 움직이면 휴대폰에 3D로 나와요.", status: "부품을 받아서 만드는 중 · 설계 모형",
  parts: [
    { id: "dock", name: "도크와 띠", does: "몸에 남는 얇은 받침이에요. 포드만 뺐다 꽂아요." },
    { id: "case", name: "포드 케이스", does: "44×32mm짜리 작은 통이에요." },
    { id: "battery", name: "400mAh 전지", does: "선 없이 움직이게 해 줘요." },
    { id: "board", name: "XIAO ESP32C3", does: "값을 모아 무선으로 보내요." },
    { id: "sensor", name: "움직임 센서", does: "기울기와 흔들림을 느껴요. 이름은 MPU-6050이에요." }
  ],
  steps: [
    { say: "띠에 도크를 꿰어요", parts: ["dock"] },
    { say: "포드 통 바닥에 전지를 깔아요", parts: ["case", "battery"] },
    { say: "두뇌 보드를 올려요", parts: ["board"] },
    { say: "옆자리에 움직임 센서를 놓아요", parts: ["sensor"] },
    { say: "뚜껑을 덮어요", parts: ["case"] },
    { say: "도크에 딸깍 꽂아요", parts: ["dock"] },
    { say: "똑같은 포드를 9개 만들어요", parts: ["case"] }
  ]
};
export const SCALE_WORK: Work = {
  id: "scale", title: "나사를 세는 저울", line: "나사 한 줌을 올리면 무게로 개수를 알려 줘요.", status: "실험용 회로로 동작 확인 · 케이스 설계 모형",
  parts: [
    { id: "case", name: "케이스", does: "3D 프린터로 뽑는 88×58mm 상자예요." },
    { id: "cell", name: "5kg 로드셀", does: "눌리면 아주 작은 전압 차이가 생겨요." },
    { id: "amp", name: "HX711 앰프", does: "작은 신호를 숫자로 바꿔 줘요." },
    { id: "board", name: "ATOMS3 Lite", does: "무게를 계산해서 휴대폰으로 보내요." },
    { id: "face", name: "얼굴 단추", does: "누르면 0으로 맞춰져요. 두 눈으로 LED 빛이 보여요." },
    { id: "screw", name: "M4·M5 나사", does: "로드셀을 바닥과 저울판에 묶어요." }
  ],
  steps: [
    { say: "몸통을 놓아요", parts: ["case"] },
    { say: "로드셀 한쪽 끝만 바닥에 고정해요", parts: ["cell", "screw"] },
    { say: "신호를 키워 주는 앰프를 넣어요", parts: ["amp"] },
    { say: "두뇌 보드를 핀에 꽂아요", parts: ["board"] },
    { say: "앞쪽 띠로 덮어요", parts: ["case"] },
    { say: "얼굴 단추를 끼워요", parts: ["face"] },
    { say: "저울판을 올리고 나사로 조여요", parts: ["case", "screw"] },
    { say: "전원을 꽂으면 눈을 떠요!", parts: ["face"] }
  ]
};

// 조의 개발자 언어 번역기: 지금은 미리 적어 둔 예시다. 이 화면이 AI를 부르지는 않는다.
export type Term = { word: string; kind: string; means: string };
export type Talk = { said: string; terms: Term[]; plain: string };
export const TALKS: Talk[] = [
  { said: "핫픽스 머지했어요. 캐시 지우고 새로고침해 주세요!", plain: "급한 고장을 고쳐서 넣었어요. 휴대폰에 남은 옛날 화면을 지우고 다시 열어 주세요!", terms: [
    { word: "핫픽스", kind: "하는 일", means: "급한 고장만 얼른 고친 것" },
    { word: "머지", kind: "하는 일", means: "따로 고친 것을 원본에 합치기" },
    { word: "캐시", kind: "저장된 것", means: "빨리 열려고 미리 저장해 둔 옛 화면" }] },
  { said: "OLED가 안 떠요. I2C 주소 겹치는지, 풀업 달았는지 봐주세요.", plain: "작은 화면이 안 켜져요. 부품끼리 번호가 겹치는지, 신호선을 잡아 주는 저항이 있는지 봐주세요.", terms: [
    { word: "OLED", kind: "부품", means: "스스로 빛나는 작은 화면" },
    { word: "I2C 주소", kind: "약속", means: "선 두 가닥을 나눠 쓰는 부품들의 번호" },
    { word: "풀업", kind: "방법", means: "신호선이 흔들리지 않게 저항으로 잡아 두기" }] },
  { said: "PR 올렸는데 컨플릭트 나요. 리베이스할게요.", plain: "제가 고친 걸 합쳐 달라고 올렸는데, 같은 곳을 다르게 고친 데가 있어요. 최신 원본 위에 다시 얹어 볼게요.", terms: [
    { word: "PR", kind: "부탁", means: "내가 고친 걸 합쳐 달라는 요청" },
    { word: "컨플릭트", kind: "문제", means: "두 사람이 같은 곳을 다르게 고친 것" },
    { word: "리베이스", kind: "하는 일", means: "최신 원본 위에 내 수정을 다시 얹기" }] }
];
