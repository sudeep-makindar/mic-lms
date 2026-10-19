import { Badge } from "@/components/ui";

export function MemberStatusBadge({ status }: { status: "invited" | "active" | "revoked" | "alumni" }) {
  const map = {
    active: ["green", "Active"],
    invited: ["yellow", "Invited"],
    revoked: ["danger", "Revoked"],
    alumni: ["neutral", "Alumni"],
  } as const;
  const [tone, label] = map[status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function EnrollmentBadge({ status }: { status: "enrolled" | "withdrawn" | "exempt" }) {
  const map = {
    enrolled: ["orange", "Enrolled"],
    withdrawn: ["neutral", "Withdrawn"],
    exempt: ["yellow", "Exempt"],
  } as const;
  const [tone, label] = map[status];
  return <Badge tone={tone}>{label}</Badge>;
}

export function CycleStatusBadge({ status }: { status: "draft" | "active" | "evaluating" | "closed" | "archived" }) {
  const map = {
    draft: ["neutral", "Draft"],
    active: ["green", "Active"],
    evaluating: ["blue", "Evaluating"],
    closed: ["yellow", "Closed"],
    archived: ["neutral", "Archived"],
  } as const;
  const [tone, label] = map[status];
  return <Badge tone={tone}>{label}</Badge>;
}
