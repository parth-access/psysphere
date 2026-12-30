/** Resend allows 10 requests a second, so bulk emails go one at a time with a short pause. */
const EMAIL_GAP_MS = 600;

/** Sends each item in turn and says how many went out. One failure doesn't stop the rest. */
export async function sendOneByOne<T>(items: T[], send: (item: T) => Promise<{ success: boolean }>) {
  let sent = 0;
  for (const [i, item] of items.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, EMAIL_GAP_MS));
    try {
      if ((await send(item)).success) sent++;
    } catch (err) {
      console.error("[email] bulk send failed:", err);
    }
  }
  return sent;
}
