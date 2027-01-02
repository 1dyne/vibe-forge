"use client";
import { createContext } from "react";
import type { AskFailed } from "../helper-composer";

/** 만들기 화면의 실시간 대화가 대화 입력칸에서 알아야 하는 것: 누가 답하는지, 마지막 말을 못 보냈으면 그 까닭 */
const TalkLink = createContext<{ path: "helper" | "server" | "own" | null; failed: AskFailed | null }>({ path: null, failed: null });
export default TalkLink;
