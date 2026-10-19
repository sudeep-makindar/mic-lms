import type { Metadata } from "next";
import { HexCluster, HexProgress } from "@/components/hex";
import { Badge, Card, EmptyState, formatDate, SectionTitle } from "@/components/ui";
import { requireActor } from "@/server/auth/session";
import { getMemberHome } from "@/server/dal/home";

export const metadata: Metadata = { title: "Home" };

export default async function HomePage() {
  const actor = await requireActor();
  const home = await getMemberHome(actor);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-1">
        <h1 className="font-display text-3xl font-extrabold tracking-tight">Hi {home.firstName} 👋</h1>
        <p className="text-muted">Here&apos;s what&apos;s on your plate at MIC.</p>
      </section>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-2">
          <SectionTitle>This week</SectionTitle>
          <EmptyState title="Nothing assigned yet" art={<HexCluster />}>
            Your first learning set will show up here as soon as it&apos;s published. We&apos;ll let you know.
          </EmptyState>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <SectionTitle>Your progress</SectionTitle>
            <HexProgress total={8} done={0} perRow={4} size={20} label="No items completed yet" />
            <p className="mt-3 text-sm text-muted">Each hex fills as you finish things. Nothing to fill yet.</p>
          </Card>

          <Card>
            <SectionTitle>Your department</SectionTitle>
            {home.departments.length === 0 ? (
              <p className="text-sm text-muted">Not assigned yet. A club admin will set this up.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {home.departments.map((d) => (
                  <li key={d.name} className="flex items-center justify-between gap-2 text-sm">
                    <span>
                      <span className="font-medium">{d.name}</span>
                      <span className="text-muted"> · {d.pillar}</span>
                    </span>
                    {d.isPrimary && home.departments.length > 1 && <Badge tone="blue">Main</Badge>}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {home.ffcs && (
            <Card>
              <SectionTitle>FFCS</SectionTitle>
              <p className="text-sm">
                You&apos;re part of <span className="font-medium">{home.ffcs.cycleName}</span>.
              </p>
              <p className="mt-1 text-sm text-muted">Runs until {formatDate(home.ffcs.endsOn)}.</p>
              {home.ffcs.status === "exempt" && (
                <p className="mt-2">
                  <Badge tone="yellow">Exempt this cycle</Badge>
                </p>
              )}
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
