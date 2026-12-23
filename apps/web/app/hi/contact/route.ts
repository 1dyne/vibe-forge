import { siteOrigin } from "../../../lib/find/site";
import { PROFILE } from "../profile";

export const dynamic = "force-dynamic";

// 휴대폰 연락처에 저장하는 파일(vCard)
export async function GET() {
  const phone = process.env.HI_PHONE?.replace(/[^0-9+\-]/g, "");
  const lines = [
    "BEGIN:VCARD", "VERSION:3.0", "N:;다인;;;", "FN:다인", "ORG:1dyne", "TITLE:Independent Maker",
    `EMAIL;TYPE=INTERNET:${PROFILE.email}`,
    ...(phone ? [`TEL;TYPE=CELL:${phone}`] : []),
    `URL:${await siteOrigin()}/hi`,
    "NOTE:달그락 대장간을 만드는 메이커",
    "END:VCARD"
  ];
  return new Response(lines.join("\r\n") + "\r\n", { headers: { "content-type": "text/vcard; charset=utf-8", "content-disposition": 'attachment; filename="dain-1dyne.vcf"' } });
}
