// /hi 화면에서 바꿔 끼우는 것들. 비워 두면(null) 그 자리는 화면에 나오지 않는다.
// 전화번호는 저장소에 적지 않는다. 연락처 파일에 넣고 싶으면 환경변수 HI_PHONE 에 적는다(app/hi/contact/route.ts).
export type Profile = {
  /** public/ 아래 사진 주소. 예: "/hi/dain.jpg" (세로 사진) */
  photo: string | null;
  /** public/ 아래 9:16 영상 주소. 예: "/hi/intro.mp4" */
  video: string | null;
  /** 영상이 뜨기 전에 보일 첫 장면 */
  poster: string | null;
  /** 인스타 아이디(@ 없이) */
  instagram: string | null;
  email: string;
};
export const PROFILE: Profile = { photo: null, video: null, poster: null, instagram: null, email: "1dyne.official@gmail.com" };
