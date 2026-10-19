"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionState } from "@/server/action-state";
import {
  type CycleStatus,
  createCycle,
  enrollMembers,
  setCycleStatus,
  setEnrollmentStatus,
  setEvaluationDepartment,
} from "@/server/dal/cycles";
import { commitImport, previewImport, type ImportPreview } from "@/server/dal/import";
import { addMember, setMemberStatus, updateMemberDetails } from "@/server/dal/members";
import {
  assignDepartment,
  createDepartment,
  endDepartmentMembership,
  setPrimaryDepartment,
  updateDepartment,
} from "@/server/dal/org";
import { grantRole, revokeRole } from "@/server/dal/roles";
import { runAction } from "@/server/run-action";

// Every action re-authenticates via runAction → requireActor, and the DAL
// re-checks permissions; RLS checks again in the database.

const str = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const uuid = z.uuid("Something's missing. Reload and try again.");
const memberPath = (id: string) => `/admin/members/${id}`;

export async function addMemberAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return runAction(async (actor) => {
    await addMember(actor, { email: str(fd, "email"), fullName: str(fd, "fullName"), regNo: str(fd, "regNo") });
    revalidatePath("/admin/members");
    return "Added. They can sign in now.";
  });
}

export async function updateMemberAction(memberId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return runAction(async (actor) => {
    await updateMemberDetails(actor, uuid.parse(memberId), { fullName: str(fd, "fullName"), regNo: str(fd, "regNo") });
    revalidatePath(memberPath(memberId));
  });
}

export async function setMemberStatusAction(
  memberId: string,
  status: "active" | "revoked" | "alumni",
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return runAction(async (actor) => {
    await setMemberStatus(actor, uuid.parse(memberId), status, str(fd, "reason"));
    revalidatePath(memberPath(memberId));
    revalidatePath("/admin/members");
    return status === "active" ? "Access restored." : "Access removed and signed out everywhere.";
  });
}

export async function assignDepartmentAction(memberId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return runAction(async (actor) => {
    await assignDepartment(actor, uuid.parse(memberId), uuid.parse(str(fd, "departmentId")), {
      primary: fd.get("primary") === "on",
    });
    revalidatePath(memberPath(memberId));
  });
}

export async function endDepartmentAction(memberId: string, membershipId: string): Promise<ActionState> {
  return runAction(async (actor) => {
    await endDepartmentMembership(actor, uuid.parse(membershipId));
    revalidatePath(memberPath(memberId));
  });
}

export async function setPrimaryDepartmentAction(memberId: string, membershipId: string): Promise<ActionState> {
  return runAction(async (actor) => {
    await setPrimaryDepartment(actor, uuid.parse(membershipId));
    revalidatePath(memberPath(memberId));
  });
}

export async function grantRoleAction(memberId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return runAction(async (actor) => {
    const dept = str(fd, "departmentId");
    await grantRole(actor, uuid.parse(memberId), str(fd, "roleKey"), dept ? uuid.parse(dept) : null, str(fd, "reason"));
    revalidatePath(memberPath(memberId));
  });
}

export async function revokeRoleAction(memberId: string, grantId: string): Promise<ActionState> {
  return runAction(async (actor) => {
    await revokeRole(actor, uuid.parse(grantId));
    revalidatePath(memberPath(memberId));
  });
}

export async function createDepartmentAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return runAction(async (actor) => {
    await createDepartment(actor, { name: str(fd, "name"), pillarId: str(fd, "pillarId") });
    revalidatePath("/admin/departments");
    return "Department created.";
  });
}

export async function updateDepartmentAction(departmentId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return runAction(async (actor) => {
    await updateDepartment(actor, uuid.parse(departmentId), {
      name: str(fd, "name"),
      pillarId: str(fd, "pillarId"),
      active: fd.get("active") === "on",
    });
    revalidatePath("/admin/departments");
  });
}

export async function createCycleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return runAction(async (actor) => {
    await createCycle(actor, {
      name: str(fd, "name"),
      startsOn: str(fd, "startsOn"),
      endsOn: str(fd, "endsOn"),
      passThreshold: str(fd, "passThreshold") || 50,
    });
    revalidatePath("/admin/cycles");
    return "Cycle created as a draft.";
  });
}

export async function setCycleStatusAction(cycleId: string, status: CycleStatus): Promise<ActionState> {
  return runAction(async (actor) => {
    await setCycleStatus(actor, uuid.parse(cycleId), status);
    revalidatePath(`/admin/cycles/${cycleId}`);
    revalidatePath("/admin/cycles");
  });
}

/** `cycleId` may be bound, or chosen in the form (`cycleId` field) when bound as "". */
export async function enrollAction(boundCycleId: string, _: ActionState, fd: FormData): Promise<ActionState> {
  return runAction(async (actor) => {
    const cycleId = boundCycleId || str(fd, "cycleId");
    const identifiers = str(fd, "identifiers")
      .split(/[\s,;]+/)
      .filter(Boolean);
    const memberId = str(fd, "memberId");
    if (!identifiers.length && !memberId) return "Nothing to enroll.";
    const r = await enrollMembers(actor, uuid.parse(cycleId), {
      identifiers,
      memberIds: memberId ? [uuid.parse(memberId)] : [],
    });
    revalidatePath(`/admin/cycles/${cycleId}`);
    if (memberId) revalidatePath(memberPath(memberId));
    const parts = [`${r.enrolled} enrolled`];
    if (r.reactivated) parts.push(`${r.reactivated} re-enrolled`);
    if (r.alreadyEnrolled) parts.push(`${r.alreadyEnrolled} already in`);
    if (r.notFound.length) parts.push(`not on roster: ${r.notFound.join(", ")}`);
    return parts.join(" · ");
  });
}

export async function setEnrollmentStatusAction(
  enrollmentId: string,
  status: "enrolled" | "withdrawn" | "exempt",
  revalidate: string,
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return runAction(async (actor) => {
    await setEnrollmentStatus(actor, uuid.parse(enrollmentId), status, str(fd, "reason"));
    revalidatePath(revalidate);
  });
}

export async function setEvaluationDepartmentAction(
  enrollmentId: string,
  memberId: string,
  _: ActionState,
  fd: FormData,
): Promise<ActionState> {
  return runAction(async (actor) => {
    const dept = str(fd, "departmentId");
    await setEvaluationDepartment(actor, uuid.parse(enrollmentId), dept ? uuid.parse(dept) : null);
    revalidatePath(memberPath(memberId));
  });
}

export type ImportState =
  | { stage: "idle" }
  | { stage: "preview"; csv: string; cycleId: string | null; preview: ImportPreview }
  | { stage: "done"; message: string }
  | { stage: "error"; error: string };

const MAX_CSV_BYTES = 512 * 1024;

export async function importAction(prev: ImportState, fd: FormData): Promise<ImportState> {
  const intent = str(fd, "intent");
  const cycleId = str(fd, "cycleId") || null;
  let csv = String(fd.get("csv") ?? "");
  const file = fd.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_CSV_BYTES) return { stage: "error", error: "That file is too large (max 512 KB)." };
    csv = await file.text();
  }
  // Commit re-uses the previewed text; the DAL re-validates every row anyway.
  const committing = intent === "commit" && prev.stage === "preview";
  if (committing) csv = prev.csv;
  if (!csv.trim()) return { stage: "error", error: "Choose a CSV file or paste the rows." };

  let preview: ImportPreview | undefined;
  const result = await runAction(async (actor) => {
    if (committing) {
      const r = await commitImport(actor, csv, { cycleId: prev.cycleId });
      revalidatePath("/admin/members");
      return `Added ${r.added} members, assigned ${r.assigned} departments, enrolled ${r.enrolled} in FFCS. Skipped ${r.skipped} rows with errors.`;
    }
    preview = await previewImport(actor, csv, { cycleId });
  });
  if (result?.error) return { stage: "error", error: result.error };
  if (committing) return { stage: "done", message: result?.message ?? "Imported." };
  return { stage: "preview", csv, cycleId, preview: preview! };
}
