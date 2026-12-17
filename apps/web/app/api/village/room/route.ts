import { z } from "zod";
import { bodyOf, villageRoute } from "../../../../lib/village/http";
import { SeatInput, beat, cheer, leave, roomSeats, sit } from "../../../../lib/village/service";

export const dynamic = "force-dynamic";
const Act = z.discriminatedUnion("act", [
  z.object({ act: z.literal("sit"), seat: SeatInput }),
  z.object({ act: z.literal("beat") }),
  z.object({ act: z.literal("leave") }),
  z.object({ act: z.literal("cheer"), to: z.string().min(1).max(80) })
]);

// 작업실: 지금 앉아 있는 사람들(GET)과 앉기·기척·일어나기·응원(POST).
export const GET = villageRoute(async ({ user }) => ({ seats: await roomSeats(user.id) }));
export const POST = villageRoute(async ({ user, request }) => {
  const input = Act.parse(await bodyOf(request));
  if (input.act === "sit") await sit(user.id, input.seat);
  else if (input.act === "beat") await beat(user.id);
  else if (input.act === "leave") await leave(user.id);
  else await cheer(user.id, input.to);
  return { seats: await roomSeats(user.id) };
});
