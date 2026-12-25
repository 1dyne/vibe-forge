// 달그락 대장간이 열리는 주소. 이 주소의 페이지만 조에게 담을 목록을 보낼 수 있다.
// 빌드할 때 manifest 의 content_scripts 와 맞춘다(build.mjs). 개발용 주소는 --dev 빌드에만 들어간다.
// (www.dalgrak.app 은 서버가 dalgrak.app 으로 보내므로 넣지 않는다)
export const APP_ORIGINS = ["https://dalgrak.app"];
export const DEV_ORIGINS = ["http://localhost:3000", "http://127.0.0.1:3000"];
declare const __DEV__: boolean;
export const allowedOrigins = (): string[] => (typeof __DEV__ !== "undefined" && __DEV__ ? [...APP_ORIGINS, ...DEV_ORIGINS] : APP_ORIGINS);
