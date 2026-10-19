/** Shape every server action returns to `ActionForm`. */
export type ActionState = { ok?: boolean; error?: string; message?: string } | null;
