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

/** How many months each plan pays for, from the end of its id ("11-std-half"). */
const PLAN_MONTHS = { monthly: 1, quarterly: 3, half: 6, yearly: 12 } as const;

export function planMonths(planId: string) {
  const months = PLAN_MONTHS[planId.split("-").at(-1) as keyof typeof PLAN_MONTHS];
  if (!months) throw new Error(`Plan ${planId} has no length`);
  return months;
}

/** "2027-01-31" plus one month is "2027-02-28": the same day of the month, or its last day if it's shorter. */
export function addMonths(date: string, months: number) {
  const [y, m, d] = date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/** Every plan for a class with its full name, for choosing one when renewing or adding a student by hand. */
export const allPlans = (classLevel: ClassLevel) =>
  TRACKS.flatMap((track) => getPlans(classLevel, track).map((p) => ({ track, ...findPlan(classLevel, track, p.id)! })));

/** Ways a payment that didn't come through the website can have been made. */
export const PAYMENT_METHODS = { upi: "UPI", bank: "Bank transfer", cash: "Cash", razorpay: "Razorpay", other: "Other" } as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;

/** "UPI · 412345678901", or the Razorpay payment ID for a payment made on the website. */
export function paymentLabel(r: { paymentMethod: string | null; paymentReference: string | null; razorpayPaymentId: string | null }) {
  const method = r.paymentMethod && (PAYMENT_METHODS[r.paymentMethod as PaymentMethod] ?? r.paymentMethod);
  return [method, r.paymentReference ?? r.razorpayPaymentId].filter(Boolean).join(" · ");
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
