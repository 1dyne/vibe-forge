import { describe, expect, it } from "vitest";
import { joinTarget, plainText } from "../apps/web/lib/plain-words";
import { byPrintWay, isPrintService, printWay } from "../apps/web/lib/print-way";

// 화면에는 부품 번호와 칸 이름이 아니라 부품 이름과 쉬운 말이 보인다

const project = { productForm: { internals: [{ ref: "DISP1", label: "얼굴 화면" }, { ref: "SRV1", label: "고개 서보" }, { ref: "SRV10", label: "발 서보" }] }, build: { blueprint: { components: [{ ref: "DISP1", valueOrModel: "0.96인치 OLED" }, { ref: "U1", valueOrModel: "ESP32 DevKit" }] } }, housing: { regions: [{ id: "head", name: "머리" }] } } as any;
describe("쉬운 말", () => {
  it("부품 번호는 이름이 되고 조사도 맞춘다", () => {
    expect(plainText(project, "DISP1가 안 들어가요")).toBe("얼굴 화면이 안 들어가요");
    expect(plainText(project, "DISP1(얼굴 화면)가 안 들어가요")).toBe("얼굴 화면이 안 들어가요");
    expect(plainText(project, "SRV10 · SRV1")).toBe("발 서보 · 고개 서보");
    expect(plainText(project, "확인(DISP1, U1).")).toBe("확인(얼굴 화면, ESP32 DevKit).");
  });
  it("모르는 번호와 다른 낱말 속의 글자는 그대로 둔다", () => { expect(plainText(project, "SRV9 · XSRV1 · ESP32")).toBe("SRV9 · XSRV1 · ESP32"); });
  it("칸 이름을 말하지 않는다", () => {
    expect(plainText(project, "몸통: 출력 방향과 서포트 여부를 process에 적어 주세요")).toBe("몸통: 출력 방향과 서포트를 아직 정하지 않았어요");
  });
  it("결합 상대", () => { expect(joinTarget(project, "internal")).toBe("안 부품"); expect(joinTarget(project, "head")).toBe("머리"); });
});
describe("출력 방식", () => {
  const at = (printerAccess: string) => ({ workflow: { profile: { printerAccess } } }) as any, row = (status: string) => ({ name: "3D 출력 대행 (PLA)", status, where: "디바이스마트", search: "x" });
  it("고른 곳", () => { expect(printWay(at("makerspace_have"))).toBe("makerspace"); expect(printWay(at("unanswered"))).toBeNull(); expect(isPrintService("PLA 필라멘트")).toBe(false); });
  it("이미 받은 것은 지우지 않는다", () => { expect(byPrintWay(at("own"), [row("needed"), row("received")])).toHaveLength(1); expect(byPrintWay(at("service"), [row("needed")])[0]).toMatchObject({ where: "출력 대행", service: true }); });
});
