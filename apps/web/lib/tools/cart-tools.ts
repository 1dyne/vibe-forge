import { z } from "zod";
import { CartError, cartOf, cartPlan, reviewSwap, type CartSwap } from "../cart-jobs";
import { CART_OUTCOME_LABEL } from "../cart-protocol";
import { mutateProject } from "../local-project-store";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { workflowFor } from "../workflow";

// 조 장바구니의 도구. 담는 일은 사람의 브라우저에서 확장 프로그램이 하고, 달그락은 여기서
// (1) 가게별 담을 목록과 담은 결과를 읽고 (2) 사람이 바꿔 담은 상품이 설계와 맞는지 견준 결과를 남긴다.

export const GUIDE_SECTION = `## 조 장바구니 (get_cart_plan · review_part_swap)
부품을 하나씩 찾아 장바구니에 넣는 일은 사람이 가장 지치는 일이에요. 달그락이 상품을 고르면, 조가 가게별로 묶어 그 가게의 장바구니에 담아 두고 사람은 한 번에 보고 결제해요.
- 조가 담으려면 상품 링크가 있어야 해요. 살 부품마다 record_part_source로 실제로 연 상품 페이지의 주소를 남기고, 옵션을 골라야 하는 상품이면 options에 고를 값을 페이지에 적힌 말 그대로, 묶음 상품이면 packQty를 적어요. 검색 결과나 가격 비교 주소는 담을 수 없어요.
- 가능하면 한 가게에서 여러 부품을 살 수 있게 골라요(배송비와 확인할 것이 줄어요). 지금 조가 담을 수 있는 곳은 네이버 스마트스토어·브랜드스토어이고, 다른 가게는 링크만 열어 줘요.
- 조는 결제하지 않아요. 담은 결과(${Object.values(CART_OUTCOME_LABEL).join(" / ")})는 get_cart_plan에서 읽어요. 사용자에게는 화면의 '조 장바구니'에서 담기를 누르라고 안내해요.
- 사람이 같은 부품의 다른 상품을 담으면 pendingSwaps에 올라와요. 그 상품 페이지를 읽고 전압·핀·크기·수량이 설계와 맞는지 견줘 review_part_swap으로 남겨요. 읽지 못했으면 맞다고 적지 않고, 사용자에게 무엇을 확인해 달라고 할지 말해요.
`;

const Review = z.object({ projectId: z.string().uuid(), swapId: z.string().min(1).max(60), fits: z.enum(["yes", "no"]), note: z.string().trim().min(1).max(400) }).strict();

export const tools: ToolDefinition[] = [
  {
    name: "get_cart_plan", title: "조 장바구니 목록 보기",
    description: "살 부품을 가게별 '담을 목록'으로 묶어 읽는다: 가게, 상품 주소, 옵션, 수량, 그 상품이 채우는 설계 부품, 조가 담아 본 결과. 링크가 없는 부품(unlinked)과 사람이 바꿔 담아 다시 확인해야 하는 상품(pendingSwaps)도 함께 준다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
      const plan = cartPlan(await kit.ownedProject(projectId, context));
      const s = plan.summary;
      const text = !s.parts ? "아직 살 부품이 없어요." : [
        `살 부품 ${s.parts}종 가운데 ${s.linked}종에 상품 링크가 있고, 가게는 ${s.shops}곳이에요. 장바구니에 담긴 것은 ${s.added}종이에요.`,
        plan.unlinked.length ? `링크가 없는 부품: ${plan.unlinked.map((u) => u.name).join(", ")}. record_part_source로 상품 주소를 남기면 조가 담을 수 있어요.` : "",
        plan.pendingSwaps.length ? `사람이 바꿔 담은 상품 ${plan.pendingSwaps.length}건을 설계와 견줘 review_part_swap으로 남겨 주세요.` : ""
      ].filter(Boolean).join("\n");
      return { text, data: plan };
    }
  },
  {
    name: "review_part_swap", title: "바꿔 담은 상품 확인",
    description: "사람이 달그락이 고른 상품 대신 같은 부품의 다른 상품을 담았을 때, 그 상품이 설계(전압·핀·크기·수량)와 맞는지 견준 결과를 남긴다. 맞으면 '다시 확인 필요'가 풀리고 그 상품이 부품의 구매처로 기록된다. 안 맞으면 이유가 화면에 보이고 원래 상품으로 돌아간다. 상품 페이지를 실제로 읽고 견준 것만 적는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "swapId", "fits", "note"], properties: {
      projectId: projectIdSchema,
      swapId: { type: "string", description: "get_cart_plan의 pendingSwaps에 있는 id" },
      fits: { type: "string", enum: ["yes", "no"], description: "설계와 맞으면 yes, 안 맞으면 no" },
      note: { type: "string", description: "무엇을 견줬고 왜 그런지 한두 문장 (예: 3.3V 동작, 핀 간격 2.54mm로 같아요). 화면에 그대로 보여요" } } },
    run: async (input, context) => {
      const parsed = Review.parse(input);
      await kit.ownedProject(parsed.projectId, context);
      let swap: CartSwap | null = null;
      try {
        const updated = await mutateProject(parsed.projectId, (p) => {
          const done = reviewSwap(cartOf(p), parsed.swapId, parsed);
          p.cart = done.cart; swap = done.swap;
          if (parsed.fits !== "yes") return;
          // 맞는 상품이면 그 부품의 구매처로 남겨서 부품목록과 다음 담기에 그대로 쓰인다
          const w = workflowFor(p);
          const sources = (w.partSources ??= {});
          for (const ref of done.swap.refs.length ? done.swap.refs : [done.swap.name.slice(0, 40)]) {
            sources[ref] = [{ url: done.swap.url, title: done.swap.title, price: null, checkedAt: done.swap.at, note: `사람이 바꿔 담은 상품. ${parsed.note}`.slice(0, 500) }, ...(sources[ref] ?? []).filter((item) => item.url !== done.swap.url)].slice(0, 5);
          }
          p.workflow = w;
        });
        const s = swap!;
        return kit.stored(updated, context, parsed.fits === "yes"
          ? `'${s.name}'의 바꾼 상품을 설계와 맞는 것으로 적었어요. 사용자에게 한 문장으로 알려 주세요.`
          : `'${s.name}'의 바꾼 상품이 설계와 맞지 않는다고 적었어요. 사용자에게 이유와 함께, 장바구니에서 그 상품을 빼고 원래 상품을 담아 달라고 안내하세요.`);
      } catch (error) {
        if (error instanceof CartError) throw new ToolError(error.message);
        throw error;
      }
    }
  }
];
