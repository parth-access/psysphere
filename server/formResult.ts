import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { UserError } from "./errors";

export type FormState = { ok?: string; error?: string };

/**
 * Runs a form's work and turns the outcome into a message for the form. The live site hides the text of
 * anything thrown from a server action, so problems have to be returned to be seen.
 */
export async function formResult(work: () => Promise<string>): Promise<FormState> {
  try {
    return { ok: await work() };
  } catch (err) {
    unstable_rethrow(err); // redirects travel as errors
    if (err instanceof UserError) return { error: err.message };
    if (err instanceof z.ZodError) return { error: err.issues[0]?.message ?? "Please check the form." };
    console.error("[form]", err);
    return { error: "Something went wrong. Please try again." };
  }
}

/** A form's text fields, trimmed. */
export const fields = (fd: FormData) =>
  Object.fromEntries([...fd].filter((e): e is [string, string] => typeof e[1] === "string").map(([k, v]) => [k, v.trim()]));
