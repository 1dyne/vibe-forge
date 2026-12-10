// GLB·OBJ를 STL로 바꿔 받을 때 사람에게 보이는 글. 화면도 읽으므로 node 모듈을 쓰지 않는다 (바꾸는 일은 convert.ts).
export type ConvertFrom = "glb" | "obj";
export const convertFormatOf = (name: string): ConvertFrom | null => { const e = name.toLowerCase().split(".").pop(); return e === "glb" ? "glb" : e === "obj" ? "obj" : null; };
export const CONVERT_NOTE: Record<ConvertFrom, string> = {
  glb: "GLB에서 삼각형만 꺼내 STL로 바꿔 저장했어요. 색·재질·뼈대는 빠졌어요. GLB의 규격대로 1을 1m로 읽었어요. 크기가 다르면 '크기 맞추기'로 고쳐 주세요.",
  obj: "OBJ에서 삼각형만 꺼내 STL로 바꿔 저장했어요. OBJ에는 단위와 위쪽 방향이 적혀 있지 않아서 숫자를 mm로, y를 위로 보고 읽었어요. 누워 있으면 '돌리기', 크기가 다르면 '크기 맞추기'로 고쳐 주세요."
};

