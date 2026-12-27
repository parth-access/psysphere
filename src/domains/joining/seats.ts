/** An approved request keeps its seat only until its payment link runs out. After that it needs a free seat like anyone else. */
export function holdsSeat(r: { status: string; payTokenExpiresAt: Date | null } | undefined, now = new Date()) {
  return r?.status === "approved" && !!r.payTokenExpiresAt && r.payTokenExpiresAt > now;
}
