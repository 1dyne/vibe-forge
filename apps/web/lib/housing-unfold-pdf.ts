import { deflateSync } from "node:zlib";
import type { LocalProject } from "./project-types";
import { netSvg, netTexts, pageFooter, pdfLayout, scaleBar, unfoldNet, PAGE_MARGIN, UNFOLD_FONT_FAMILY, type Net, type NetPath } from "./housing-unfold";
import { subsetFont, textWidth, UNFOLD_FONT_PS_NAME, type FontSubset } from "./unfold-font";

// 전개도 PDF (1:1, A4로 나눠 찍기)와 글꼴을 넣은 SVG. 서버에서만 쓴다(글꼴 파일을 읽는다).
// SVG와 같은 글·같은 선·같은 색·같은 자리로 그린다. 글꼴(IBM Plex Sans KR)은 쓰는 글자만 남겨 파일 안에 넣는다.
// PDF에만 있는 것: 종이 여백의 점선 틀과 장마다 아래에 찍는 한 줄(몇 장 중 몇 장). 종이를 나눠 찍을 때만 필요한 것이라 그림 밖에 둔다.

const PT = 72 / 25.4;
const n2 = (v: number) => (Math.round(v * 100) / 100).toString();
/** PDF 장 아래 한 줄의 글자 크기 (pt) */
const FOOTER_PT = 7;

/** 이 전개도의 PDF에 쓰이는 글 전부 (그림 안의 글 + 장마다 아래에 찍는 줄). 넣을 글자를 고를 때 쓴다 */
export function pdfTexts(net: Net): string[] {
  const { cols, rows } = pdfLayout(net);
  const out = netTexts(net).map((t) => t.text);
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) out.push(pageFooter(row * cols + col + 1, cols * rows, row + 1, col + 1));
  return out;
}

const hexText = (s: string, sub: FontSubset) => `<${[...s].map((ch) => (sub.gidOf.get(ch.codePointAt(0)!) ?? 0).toString(16).padStart(4, "0")).join("")}>`;
const utf16Hex = (cp: number) => [...String.fromCodePoint(cp)].flatMap((ch) => Array.from({ length: ch.length }, (_, i) => ch.charCodeAt(i).toString(16).padStart(4, "0"))).join("");

/** 글리프 번호 → 글자 표(ToUnicode). 보기 프로그램에서 글을 찾고 복사할 수 있게 한다 */
function toUnicodeCMap(sub: FontSubset): string {
  const seen = new Set<number>();
  const pairs = [...sub.gidOf].filter(([, gid]) => gid > 0 && !seen.has(gid) && !!seen.add(gid)).sort((a, b) => a[1] - b[1]);
  const blocks: string[] = [];
  for (let i = 0; i < pairs.length; i += 100) {
    const part = pairs.slice(i, i + 100);
    blocks.push(`${part.length} beginbfchar\n${part.map(([cp, gid]) => `<${gid.toString(16).padStart(4, "0")}> <${utf16Hex(cp)}>`).join("\n")}\nendbfchar`);
  }
  return `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <ffff>\nendcodespacerange\n${blocks.join("\n")}\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
}

/** 전개도 PDF. 그림이 A4보다 크면 여러 장으로 나눈다(장마다 겹치는 곳 없이 이어 붙인다) */
export function netPdf(net: Net): Uint8Array {
  const sub = subsetFont(pdfTexts(net).join(""));
  const P = (x: number, y: number) => `${n2(x * PT)} ${n2((net.h - y) * PT)}`;
  const path = (p: NetPath) => `${p.pts.map(([x, y], i) => `${P(x, y)} ${i ? "l" : "m"}`).join(" ")}${p.closed ? " h" : ""}`;
  const mm = (v: number) => n2(v * PT);
  // SVG와 같은 순서·같은 색·같은 선 굵기(mm)로 그린다
  const body = [
    net.zones.length ? `0.91 0.933 0.949 rg ${net.zones.map(path).join(" ")} f` : "",
    ...net.flaps.map((f) => `0.867 0.867 0.867 rg 0 0 0 RG ${mm(0.3)} w ${path(f)} B`),
    net.grooves.length ? `/GS1 gs 0.965 0.698 0.42 rg 0.788 0.416 0 RG ${mm(0.2)} w ${net.grooves.map(path).join(" ")} B /GS0 gs` : "",
    `0 0 0 RG ${mm(0.35)} w [] 0 d ${net.cut.map(path).join(" ")} S`,
    net.fold.length ? `0.165 0.498 0.839 RG ${mm(0.3)} w [${mm(2)} ${mm(1.5)}] 0 d ${net.fold.map(path).join(" ")} S [] 0 d` : "",
    `0 0 0 RG ${mm(0.3)} w ${scaleBar(net).map(path).join(" ")} S`,
    ...netTexts(net).map((t) => {
      const half = t.center ? (textWidth(t.text, sub) * t.size) / 2 : 0;
      // 세운 글(아래에서 위로 읽는다): SVG의 rotate(-90)과 같은 자리. 글 행렬(Tm)로 돌린다
      const at = t.rot ? `0 1 -1 0 ${mm(t.x)} ${mm(net.h - t.y - half)} Tm` : `${mm(t.x - half)} ${mm(net.h - t.y)} Td`;
      return `${t.gray ? "0.533 0.533 0.533" : "0 0 0"} rg BT /F1 ${mm(t.size)} Tf ${at} ${hexText(t.text, sub)} Tj ET`;
    })
  ].filter(Boolean).join("\n");

  const { pw, ph, cols, rows } = pdfLayout(net);
  const tw = pw - 2 * PAGE_MARGIN, th = ph - 2 * PAGE_MARGIN;
  const objs: Buffer[] = [];
  const add = (s: string | Buffer) => { objs.push(typeof s === "string" ? Buffer.from(s, "latin1") : s); return objs.length; };
  const stream = (dict: string, data: string | Buffer, extra = "") => {
    const z = deflateSync(typeof data === "string" ? Buffer.from(data, "latin1") : data, { level: 9 });
    return Buffer.concat([Buffer.from(`<< ${dict}${dict ? " " : ""}/Filter /FlateDecode /Length ${z.length}${extra} >>\nstream\n`, "latin1"), z, Buffer.from("\nendstream", "latin1")]);
  };
  // 글꼴: 쓰는 글자만 남긴 TrueType을 넣고, 글리프 번호로 글을 적는다(Identity-H)
  const f = sub.font, k = 1000 / f.unitsPerEm, name = `${sub.tag}+${UNFOLD_FONT_PS_NAME}`;
  const fontFile = add(stream("", sub.ttf, ` /Length1 ${sub.ttf.length}`));
  const descriptor = add(`<< /Type /FontDescriptor /FontName /${name} /Flags 4 /FontBBox [${f.bbox.map((v) => Math.round(v * k)).join(" ")}] /ItalicAngle 0 /Ascent ${Math.round(f.ascent * k)} /Descent ${Math.round(f.descent * k)} /CapHeight ${Math.round(f.capHeight * k)} /StemV 80 /FontFile2 ${fontFile} 0 R >>`);
  const cidFont = add(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${name} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${descriptor} 0 R /DW ${sub.widths[0]} /W [0 [${sub.widths.join(" ")}]] /CIDToGIDMap /Identity >>`);
  const toUnicode = add(stream("", toUnicodeCMap(sub)));
  const font = add(`<< /Type /Font /Subtype /Type0 /BaseFont /${name} /Encoding /Identity-H /DescendantFonts [${cidFont} 0 R] /ToUnicode ${toUnicode} 0 R >>`);
  const form = add(stream(`/Type /XObject /Subtype /Form /BBox [0 0 ${mm(net.w)} ${mm(net.h)}] /Resources << /Font << /F1 ${font} 0 R >> /ExtGState << /GS0 << /ca 1 >> /GS1 << /ca 0.55 >> >> >>`, body));
  const pagesId = objs.length + 1 + cols * rows * 2;
  const kids: number[] = [];
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    // 이 장에 보이는 그림 창: 왼쪽 위에서 (col*tw, row*th)
    const dx = PAGE_MARGIN - col * tw, dy = ph - PAGE_MARGIN - net.h + row * th;
    const content = [
      `q ${mm(PAGE_MARGIN)} ${mm(PAGE_MARGIN)} ${mm(tw)} ${mm(th)} re W n`,
      `1 0 0 1 ${mm(dx)} ${mm(dy)} cm /N1 Do Q`,
      `0.6 0.6 0.6 RG 0.3 w [2 2] 0 d ${mm(PAGE_MARGIN)} ${mm(PAGE_MARGIN)} ${mm(tw)} ${mm(th)} re S [] 0 d`,
      `0 0 0 rg BT /F1 ${FOOTER_PT} Tf ${mm(PAGE_MARGIN)} ${mm(4)} Td ${hexText(pageFooter(row * cols + col + 1, cols * rows, row + 1, col + 1), sub)} Tj ET`
    ].join("\n");
    const c = add(stream("", content));
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${mm(pw)} ${mm(ph)}] /Contents ${c} 0 R /Resources << /Font << /F1 ${font} 0 R >> /XObject << /N1 ${form} 0 R >> >> >>`));
  }
  add(`<< /Type /Pages /Kids [${kids.map((kid) => `${kid} 0 R`).join(" ")}] /Count ${kids.length} >>`);
  const catalog = add(`<< /Type /Catalog /Pages ${pagesId} 0 R /Lang (ko-KR) >>`);
  // 둘째 줄의 네 바이트는 "글자만 든 파일이 아니다"라는 표시다(전송 도구가 줄 끝을 바꾸지 않게)
  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  let at = chunks[0].length;
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(at);
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, "latin1"), o, Buffer.from("\nendobj\n", "latin1")]);
    chunks.push(chunk); at += chunk.length;
  });
  chunks.push(Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${at}\n%%EOF\n`, "latin1"));
  return new Uint8Array(Buffer.concat(chunks));
}

/** SVG 안에 넣는 글꼴 글(@font-face). PDF에 넣는 것과 같은 방법으로 쓰는 글자만 남긴다 */
export function unfoldFontCss(net: Net): string {
  const sub = subsetFont(netTexts(net).map((t) => t.text).join(""));
  return `@font-face{font-family:'${UNFOLD_FONT_FAMILY}';font-weight:400;font-style:normal;src:url(data:font/ttf;base64,${sub.ttf.toString("base64")}) format('truetype')}`;
}

/** 글꼴을 넣은 전개도 SVG: 그 글꼴이 없는 기기의 브라우저에서도 PDF와 같은 글자 모양으로 보인다 */
export function netSvgEmbedded(net: Net): string {
  return netSvg(net, unfoldFontCss(net));
}

/** 내려받을 때 서버가 만드는 전개도 파일. 전개도를 만들 수 없는 부위면 null */
export function unfoldFile(project: LocalProject, regionId: string, format: "svg" | "pdf"): string | Uint8Array | null {
  const region = project.housing?.regions.find((r) => r.id === regionId);
  if (!region || !project.productForm) return null;
  const net = unfoldNet(region, project.productForm).net;
  if (!net) return null;
  return format === "pdf" ? netPdf(net) : netSvgEmbedded(net);
}
