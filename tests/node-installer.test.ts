import { describe, expect, it } from "vitest";
import { installerOs, pickInstaller } from "../apps/web/lib/node-installer";

const LIST = [
  { version: "v27.0.0", lts: false, files: ["osx-x64-pkg", "win-x64-msi"] },
  { version: "v26.15.0", lts: "Lithium", files: ["osx-x64-pkg", "win-x64-msi"] },
  { version: "v24.1.0", lts: "Krypton", files: ["osx-x64-pkg", "win-x64-msi"] },
];

describe("Node.js 설치 파일 고르기", () => {
  it("가장 새 LTS의 설치 파일을 고른다", () => {
    expect(pickInstaller(LIST, "mac")).toBe("https://nodejs.org/dist/v26.15.0/node-v26.15.0.pkg");
    expect(pickInstaller(LIST, "windows")).toBe("https://nodejs.org/dist/v26.15.0/node-v26.15.0-x64.msi");
  });
  it("그 운영체제의 설치 파일이 없는 버전은 건너뛴다", () => {
    const list = [{ version: "v26.16.0", lts: "Lithium", files: ["win-x64-msi"] }, ...LIST];
    expect(pickInstaller(list, "mac")).toBe("https://nodejs.org/dist/v26.15.0/node-v26.15.0.pkg");
    expect(pickInstaller(list, "windows")).toBe("https://nodejs.org/dist/v26.16.0/node-v26.16.0-x64.msi");
  });
  it("목록이 이상하면 주소를 만들지 않는다", () => {
    expect(pickInstaller(null, "mac")).toBeNull();
    expect(pickInstaller([{ version: "v1/../x", lts: "X", files: ["osx-x64-pkg"] }], "mac")).toBeNull();
    expect(installerOs("linux")).toBeNull();
    expect(installerOs("mac")).toBe("mac");
  });
});
