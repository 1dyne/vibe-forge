// 카카오톡·인스타그램 같은 앱 속 브라우저. 여기서는 구글 로그인이 막힌다(구글이 앱 속 브라우저를 거절한다).
// 서버(가입 화면을 그릴 때 순서를 정하려고)와 화면(useInAppBrowser)이 같은 규칙을 쓴다.
export function inAppBrowserName(ua: string | null | undefined): string | null {
  if (!ua) return null;
  return /KAKAOTALK/i.test(ua) ? "카카오톡" : /Instagram/i.test(ua) ? "인스타그램" : /NAVER\(inapp/i.test(ua) ? "네이버 앱" : /FBAN|FBAV/i.test(ua) ? "페이스북" : /Line\//i.test(ua) ? "라인" : null;
}

/** 다른 브라우저로 바로 여는 주소. 카카오톡은 자체 주소가 있고, 그 밖의 안드로이드 앱은 크롬을 부른다. 아이폰의 다른 앱은 없다(주소 복사로 안내). */
export function openOutsideUrl(app: string, ua: string, url: string): string | null {
  if (app === "카카오톡") return `kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`;
  if (/Android/i.test(ua)) { const u = new URL(url); return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.replace(":", "")};package=com.android.chrome;end`; }
  return null;
}
