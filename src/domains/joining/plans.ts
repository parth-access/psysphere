import { pricing, type PricingTier } from "@/constants/pricing";

export type ClassLevel = "class_11" | "class_12";
export type Track = "standard" | "cuet" | "cuet_only";
export const TRACKS = ["standard", "cuet", "cuet_only"] as const satisfies readonly Track[];

const PRICING_KEY: Record<ClassLevel, keyof typeof pricing> = {
  class_11: "class11",
  class_12: "class12",
};

export const CLASS_LABEL: Record<ClassLevel, string> = {
  class_11: "Class 11",
  class_12: "Class 12",
};

export const TRACK_LABEL: Record<Track, string> = {
  standard: "Boards",
  cuet: "Boards + CUET",
  cuet_only: "CUET-UG only",
};

/** How each course is taught, from the fee sheet. */
export const COURSE_FORMAT: Record<Track, string> = {
  standard: "3 classes a week · 90 minutes each · 5–10 students per batch",
  cuet: "3 classes a week · 90 minutes each · 5–10 students per batch",
  cuet_only: "2 classes a week · 2 hours each · 5–10 students per batch",
};

/** Marks have to be checked by a person, so this fee can't be paid online. */
export const CUET_ONLY_OFFER =
  "Scored above 80% in your best 5 subjects? The yearly CUET-UG fee is ₹35,000 for you. Contact us before you pay.";

/** Every plan offered for a class and track. CUET-UG only is for Class 12, so Class 11 has none. */
export function getPlans(classLevel: ClassLevel, track: Track): PricingTier[] {
  const course = pricing[PRICING_KEY[classLevel]];
  const plans = { standard: course?.standard, cuet: course?.cuet, cuet_only: course?.cuetOnly };
  return plans[track] ?? [];
}

/**
 * Look up a plan on the server. The price always comes from here,
 * never from the browser.
 */
export function findPlan(classLevel: ClassLevel, track: Track, planId: string) {
  const plan = getPlans(classLevel, track).find((p) => p.id === planId);
  if (!plan) return null;
  return {
    id: plan.id,
    name: `${CLASS_LABEL[classLevel]} · ${TRACK_LABEL[track]} · ${plan.name}`,
    amountInr: plan.price,
    classes: plan.classes,
  };
}
