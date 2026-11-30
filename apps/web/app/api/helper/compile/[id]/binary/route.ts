import { NextRequest, NextResponse } from "next/server";
import { CompileError, takeBinary } from "../../../../../../lib/firmware-flash";
import { getViewer, unauthorized } from "../../../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 컴파일한 바이너리를 그 사람의 브라우저로 넘긴다. 한 번 주면 서버에서 지운다(저장하지 않는다).
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer(request);
  if (!viewer || viewer.kind !== "user") return unauthorized();
  const { id } = await context.params;
  try {
    const images = takeBinary(id, viewer.user.id).map((img) => ({ name: img.name, offset: img.offset, base64: Buffer.from(img.data).toString("base64") }));
    return NextResponse.json({ images }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    if (error instanceof CompileError) return NextResponse.json({ error: error.message, code: error.code }, { status: error.code === "gone" ? 410 : 404 });
    throw error;
  }
}
