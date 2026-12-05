"use client";
import { useEffect, useState } from "react";
import { openOutsideUrl } from "../../lib/in-app-browser";
import { track, type Entry } from "../find/track";

// 앱 속 브라우저(카카오톡 등)에서 가입 화면을 열면 가장 먼저 보이는 안내.
// 구글은 앱 속 브라우저의 로그인을 막아서, 크롬·사파리로 옮겨 가야 가입할 수 있다.
// 몇 명이 여기서 막히는지 세어 두면, 나중에 다른 가입 방식을 열지 정하는 근거가 된다.
export default function InAppNotice({ app, entry, hasSeed }: { app: string; entry: Entry; hasSeed: boolean }) {
  const [copied, setCopied] = useState(false);
  const [url, setUrl] = useState("");
  const [outside, setOutside] = useState<string | null>(null);
  useEffect(() => {
    setUrl(window.location.href);
    setOutside(openOutsideUrl(app, navigator.userAgent, window.location.href));
    track("join_inapp", { entry, app });
  }, [app, entry]);
  async function copy() {
    track("join_inapp_copy", { entry, app });
    try { await navigator.clipboard.writeText(url); setCopied(true); }
    catch {
      // 복사가 막힌 앱도 있다. 그때는 주소 칸을 골라 두어 길게 눌러 복사하게 한다.
      const input = document.getElementById("inapp-url") as HTMLInputElement | null;
      input?.focus(); input?.select();
    }
  }
  return <section className="inapp-first" role="status" aria-labelledby="inapp-title">
    <h2 id="inapp-title">크롬이나 사파리에서 열어 주세요</h2>
    <p>지금 <b>{app}</b> 안에서 열려 있어요. 구글이 앱 안의 브라우저에서는 가입을 막아서, 여기서는 구글 가입이 되지 않아요.</p>
    {outside && <a className="inapp-open" href={outside} onClick={() => track("join_inapp_open", { entry, app })}>{app === "카카오톡" ? "기본 브라우저로 열기" : "크롬으로 열기"}</a>}
    <div className="inapp-copy">
      <input id="inapp-url" readOnly value={url} aria-label="이 화면의 주소" onFocus={(e) => e.currentTarget.select()} />
      <button type="button" onClick={() => void copy()}>{copied ? "복사했어요" : "주소 복사"}</button>
    </div>
    <ol>
      <li>위의 <b>주소 복사</b>를 눌러요.</li>
      <li>크롬이나 사파리를 열고 주소창에 붙여 넣어요.</li>
      <li>열린 화면에서 <b>구글로 가입하기</b>를 눌러요.{hasSeed && " 적어 둔 아이디어는 주소에 담겨 있어서 그대로 이어져요."}</li>
    </ol>
    <p className="muted"><small>{app} 메뉴(오른쪽 위 또는 아래의 ⋮·…)의 <b>다른 브라우저로 열기</b>로 옮겨도 돼요.</small></p>
  </section>;
}
