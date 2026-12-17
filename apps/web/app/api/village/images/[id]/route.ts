import { villageRoute } from "../../../../../lib/village/http";
import { getImage } from "../../../../../lib/village/store";

export const dynamic = "force-dynamic";
export const GET = villageRoute<{ id: string }>(async ({ params }) => {
  const image = await getImage(params.id);
  if (!image) return null;
  return new Response(new Uint8Array(image.body), { headers: { "content-type": image.mime, "cache-control": "private, max-age=86400, immutable", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" } });
});
