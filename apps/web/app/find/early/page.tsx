import { redirect } from "next/navigation";
import { siteOrigin } from "../../../lib/find/site";

// 현장 QR(docs/early-qr)에 적힌 주소. 처음 보는 사람이 찍으므로 메일 칸이 아니라 짧은 소개(/landing)를 먼저 보여 준다.
// QR 그림을 다시 만들지 않아도 되도록 주소는 그대로 두고 갈 곳만 여기서 정한다. 메일 칸은 /find/wait 에 있다.
export default async function EarlyQr() {
  redirect(new URL("/landing?from=qr", await siteOrigin()).href);
}
