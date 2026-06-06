import { baseAgentSteps, cloneCart, getScenarioForUtterance } from "../data/demo";
import type { AgentRunResult, AgentStep, CartState, ProductMatch } from "./types";

const delay = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

export type StepUpdateHandler = (steps: AgentStep[], activeMessage: string) => void;

const cloneSteps = () => baseAgentSteps.map((step) => ({ ...step }));

export async function runKiranaSwarm(
  utterance: string,
  onStepUpdate: StepUpdateHandler
): Promise<AgentRunResult> {
  const scenario = getScenarioForUtterance(utterance);
  const steps = cloneSteps();

  for (const step of steps) {
    step.status = "running";
    onStepUpdate([...steps], step.userVisibleMessage);
    await delay(step.latencyMs);
    step.status = "done";
    onStepUpdate([...steps], step.userVisibleMessage);
    await delay(180);
  }

  return {
    scenario: {
      ...scenario,
      cart: cloneCart(scenario.cart)
    },
    steps,
    summary:
      scenario.id === "butter-chicken"
        ? "I found the common butter chicken requirements, matched them to Kroger-ready products, and prepared a review cart."
        : "I checked sunscreen guidance, converted it into shopping constraints, and found two Kroger-ready options under budget.",
    voiceScript:
      scenario.id === "butter-chicken"
        ? "Your butter chicken cart is ready for review. I found six core items and kept the cart in demo checkout mode."
        : "Your Miami sunscreen cart is ready for review. I found two options under your fifty dollar budget."
  };
}

const boneInChicken: ProductMatch = {
  id: "p-bone-in-chicken",
  requiredItemId: "bone-in-chicken",
  name: "Fresh Bone-In Chicken Thighs",
  brand: "Kroger",
  size: "2.2 lb pack",
  priceCents: 899,
  imageUrl:
    "https://images.unsplash.com/photo-1588954340444-fba35fa56a84?auto=format&fit=crop&w=240&h=240&q=80",
  confidence: 0.89,
  matchReason: "Added after the user requested one bone-in pack for extra guests.",
  substitutionLevel: "exact"
};

export async function applyDinnerForFriendsPatch(
  cart: CartState,
  onMessage: (message: string) => void
): Promise<CartState> {
  onMessage("Cart Manager is applying your change.");
  await delay(900);
  onMessage("Kroger Matcher is finding one bone-in chicken pack.");
  await delay(1000);

  const updatedItems = cart.cartItems.map((item) => {
    if (item.product.requiredItemId === "chicken") {
      return {
        ...item,
        quantity: 1,
        userModified: true,
        product: {
          ...item.product,
          name: "Fresh Boneless Chicken Thighs",
          matchReason: "Kept as one boneless pack after user revision."
        }
      };
    }
    return item;
  });

  updatedItems.splice(1, 0, {
    id: "cart-p-bone-in-chicken",
    category: "meat",
    product: boneInChicken,
    quantity: 1,
    selected: true,
    userModified: true
  });

  const totalEstimateCents = updatedItems.reduce(
    (total, item) => total + item.quantity * item.product.priceCents,
    0
  );

  await delay(700);
  onMessage("Cart updated for six people. Nothing has been sent to Kroger yet.");

  return {
    ...cart,
    title: "Butter Chicken for Six",
    cartItems: updatedItems,
    totalEstimateCents,
    warnings: [
      "Chicken was updated to one boneless pack and one bone-in pack for extra guests.",
      ...cart.warnings
    ]
  };
}

export function approveDemoCart(cart: CartState): CartState {
  return {
    ...cart,
    checkoutStatus: "demo_ready"
  };
}
