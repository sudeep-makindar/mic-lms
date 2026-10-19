"use client";

import { type ReactNode, useActionState, useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import type { ActionState } from "@/server/action-state";
import { buttonClass, cx } from "./ui";

type Action = (state: ActionState, formData: FormData) => Promise<ActionState>;

/**
 * A form bound to a server action, with pending state and an inline
 * success/error message. Inputs are passed as children.
 */
export function ActionForm({
  action,
  children,
  submitLabel,
  variant = "primary",
  size = "md",
  className,
  resetOnSuccess = false,
  confirm,
}: {
  action: Action;
  children?: ReactNode;
  submitLabel: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  className?: string;
  resetOnSuccess?: boolean;
  confirm?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (resetOnSuccess && state?.ok) ref.current?.reset();
  }, [state, resetOnSuccess]);

  return (
    <form
      ref={ref}
      action={formAction}
      className={cx("flex flex-col gap-3", className)}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <Submit label={submitLabel} variant={variant} size={size} />
        <FormMessage state={state} />
      </div>
    </form>
  );
}

function Submit({
  label,
  variant,
  size,
}: {
  label: string;
  variant: "primary" | "secondary" | "ghost" | "danger";
  size: "sm" | "md";
}) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={buttonClass(variant, size)}>
      {pending ? "Working…" : label}
    </button>
  );
}

export function FormMessage({ state }: { state: ActionState }) {
  if (!state) return null;
  return (
    <p role={state.error ? "alert" : "status"} className={cx("text-sm", state.error ? "text-danger" : "text-green")}>
      {state.error ?? state.message ?? "Saved."}
    </p>
  );
}
