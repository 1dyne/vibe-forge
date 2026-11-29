// 납땜 접합부의 모양 (단면 확대창·3D가 같이 읽는다). 열 모델은 다음 단계에서 이 파일에 붙인다.
export type JointLook = {
  /** 젖어 퍼진 납의 양 (1 = 알맞은 원뿔, 1.2 넘으면 볼록하게 많음) */
  wet: number;
  /** 안 젖고 공처럼 얹힌 납 (냉납) */
  ball: number;
  /** 플럭스가 타서 흐려진 정도 0~1 */
  oxid: number;
  /** 패드 들뜸 0~1 */
  lift: number;
  /** 뜨거운 정도 0~1 (그림의 주황빛) */
  hot: number;
  liquid: boolean;
};
