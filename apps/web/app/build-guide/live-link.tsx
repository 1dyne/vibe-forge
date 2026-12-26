"use client";

import { useEffect, useState } from "react";
import { HELPER_NAME } from "../../lib/linux-device";
import type { HelperLink } from "../../lib/helper-link";
import HelperLinkChip from "../helper-link-chip";
import { IconPower } from "./icons";
import s from "./build-guide.module.css";

/** 연결 앱을 까는 단계 카드에 보이는 지금 연결 상태. 카드의 글이 말하는 '연결됨'이 바로 이 표시다. 5초마다 다시 본다 */
export default function LiveLink({ onLink }: { /** 연결 상태가 바뀔 때 카드에 알린다 */ onLink?: (link: HelperLink | null | undefined) => void }) {
  const [link, setLink] = useState<HelperLink | null | undefined>(undefined);
  useEffect(() => {
    let off = false;
    const look = () => { if (document.hidden) return; void fetch("/api/helper/status", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((b) => { if (!off) setLink(b ? (b.link ?? (b.online ? "connected" : "none")) : null); }).catch(() => { if (!off) setLink(null); }); };
    look(); const timer = window.setInterval(look, 5000);
    return () => { off = true; window.clearInterval(timer); };
  }, []);
  useEffect(() => { onLink?.(link); }, [link, onLink]);
  return <li className={`${s.note} ${s.live}`} data-live-link aria-live="polite"><span><IconPower size={16} /></span><span>{HELPER_NAME} 연결 {link === undefined ? "확인 중" : link ? <HelperLinkChip link={link} /> : "상태를 읽지 못했어요"}</span></li>;
}
