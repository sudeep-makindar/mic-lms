# MIC LMS — Product & Architecture Design (v0.2, for review)

> Status: **design proposal, nothing built yet.** Section 2 has the open questions; the decisions made so far are logged directly below.
> Prepared 2026-10-11 for the MIC VIT Chennai leadership.

## Decisions log

| Date | Decision | Effect on the design |
|---|---|---|
| 2026-10-11 | **Results stay inside the club.** Nothing is reported to VIT's FFCS office. | No official export format. A simple internal CSV export is enough. The evaluation deadline is whatever leadership sets. |
| 2026-10-11 | **Members see per-item status only: completed or not.** | The member UI shows ✓ / not done per module or task. No marks are shown. Marks stay admin-side (§2 Q2 is still open for how admins turn completion into marks). |
| 2026-10-11 | **Moodle-style week structure, controlled by the Super Admin.** | The Super Admin builds each week's section, e.g. "Week 5 (opens Mon, due Sun): MS Learn module X, Task Y", choosing any mix of activity types and deadlines. Members see the familiar week-by-week course page. See §4.2. |
| 2026-10-11 | **No group work.** | All submissions and reviews are individual. `teams` is removed. Attribution groups are deferred (P2). Until then, module counts are per member plus a club total. |
| 2026-10-11 | **The Super Admin assigns each member's department(s).** | Members can't choose their own department. Each FFCS enrollment's evaluation department is set by the Super Admin. |
| 2026-10-11 | **VIT email only, no exceptions.** | Everyone signs in with `@vitstudent.ac.in`. `is_exception` is removed. |
| 2026-10-11 | **Postgres on Neon (not Supabase).** | Auth, file storage, scheduled jobs and permission enforcement move into the app. See §6. |

---

## 0. Summary

- **One idea holds the whole design together:** keep five separate layers for every piece of work, and never merge them:
  **activity done → evidence verified/approved → marks recorded → eligibility checked → pass/fail finalized.**
  Each layer is its own table with its own permissions. A later layer only *reads* from the layer before it. That one decision covers "completion ≠ marks", "no auto-marks", "full transparency" and "rule changes don't rewrite history".
- **There are two engines, and the member sees neither of them.**
  1. A **Work Engine** (activities → stages → submissions → reviews) that all four pillars share.
  2. An **Evaluation Engine** (versioned schemes → categories → methods → computed result snapshots).
  The member sees "Here's what's due, here's what's done, here's how close you are."
- **Auth:** VIT student mail is **Google Workspace**. I checked: `vitstudent.ac.in` MX → `aspmx.l.google.com`. So the login is **Google OAuth via Better Auth** (running inside the Next.js app). Every sign-in is checked server-side against the **member roster**. Being on the domain never grants access by itself.
- **Microsoft Learn progress cannot be verified automatically through a public API** (as far as I know). There is a public *Catalog* API for module metadata, but none for a learner's progress. So completion is **evidence-based with spot-check verification**, not "click = done".
- **Stack:** Next.js (App Router, TS, Tailwind) on Vercel + **Neon Postgres** (Drizzle ORM) + Better Auth + Cloudflare R2 for files + Vercel Cron. Resend for email comes later. All database access goes through one server-only data layer that checks permissions. Postgres RLS runs underneath as a second line of defense.
- **First milestone:** identity, roster gate, roles, departments, FFCS cycle + enrollment, audit log, RLS test harness, design-system shell. Everything else depends on these, and they are the hardest parts to retrofit. Details in §9.

---

## 1. The product as I understand it

### 1.1 The five workflows

| # | Workflow | Who | Nature | Output |
|---|---|---|---|---|
| A | **Mandatory FFCS workflow** | ~60 enrolled members + leadership | Compliance/evaluation. Pass/fail on a configurable threshold (default 50/100) | A defensible, explainable, exportable result per member per cycle |
| B | **MSA learning workflow** | Mostly FFCS members, open to others | Structured weekly learning (Microsoft Learn modules) grouped into admin-internal phases | Completion records, plus aggregate module counts for internal readiness tracking |
| C | **Departmental tasks & projects** | Members by department (10 depts, 4 pillars) | Assigned work with staged reviews (Tech: 3 reviews; others configurable) | Submissions, reviewer feedback, approvals, optionally raw review marks |
| D | **Optional learning portal** | Every MIC member, FFCS or not | Self-directed catalogue, paths, bookmarks | Personal progress, optional internal certificates |
| E | **Admin evaluation & reporting** | Leadership, dept leads | Configure → monitor → evaluate → finalize → export | Dashboards, at-risk lists, evaluation runs, audit trail |

A and B overlap but are different things. B produces **completion data**. A *may* use that data through a rule. B is still useful when A is absent (non-FFCS members, after the cycle ends). C works the same way: it produces review outcomes, and A may consume them.

### 1.2 Assumptions you may be making that might be wrong

1. **"We can verify Microsoft Learn completion."** As far as I know, there is no public API for a learner's progress. The Learn **Catalog API** exposes module metadata only (uid, title, duration, URL). Learners *can* share a public transcript link. Scraping it is fragile and not a supported interface. → Design for evidence + sampling verification. Treat automation as a later bonus.
2. **"VIT email = identity = membership."** Domain proves the person is a VIT student, not an MIC member. Also, Google's `hd` parameter is only a UI hint and is spoofable client-side. → The allowlist is enforced server-side.
3. **"Hidden scoring" and "full transparency" don't conflict.** They do, a bit. A member who fails will reasonably ask *why*. → Proposal: members see a **requirements checklist** during the cycle. After results are **finalized**, they see a plain-language breakdown ("Learning: requirement met. Project reviews: 2 of 3 approved"). Admins see the numbers the whole time.
4. **"Everyone has a vitstudent.ac.in email."** A faculty coordinator (`@vit.ac.in`?) or an alumni reviewer might need access. → An allowlist that supports a few named exceptions solves it.
5. **"Each member is in one department."** Clubs drift. Someone does Tech and Branding. → The model supports many departments per person, with one **evaluation department per cycle**.
6. **"Roles are permanent."** Boards change every year. → Role grants carry validity dates. Old leads lose access automatically. History still shows who reviewed what.
7. **"The FFCS cohort is fixed."** People will add or drop mid-cycle, and some will be exempted from a category. → Enrollment has statuses and dates. Late joiners get catch-up assignments.
8. ~~"Tech projects are individual."~~ **Confirmed: no group work** (decided 2026-10-11).
9. **"The 1,000-modules ≈ 1 ambassador figure, and the MSA tiers, are stable."** The MSA program has been restructured more than once. → Every target is configuration, labeled "internal planning assumption" in the admin UI, and never shown to members.
10. **"File uploads are cheap."** Free storage tiers are small. Design reviews with images and PDFs from 60+ people, across several cycles, add up. → Prefer links (Drive/GitHub/Figma). Cap upload sizes.
11. ~~"The club alone decides FFCS results."~~ **Confirmed: results stay inside the club** (decided 2026-10-11).

---

## 2. Open questions (please answer — I haven't invented answers)

Each one includes my proposed default.

### Evaluation & marks
- **Q1. Final marks distribution.** Unknown, by design. *Default:* build the engine with no seeded numbers. For testing, ship one illustrative scheme clearly labeled "DRAFT — sample".
- **Q2. How do completion-based activities become marks?** Options: (a) threshold, e.g. ≥80% of required modules by date → full category marks, otherwise 0; (b) proportional, e.g. 70% done → 70% of marks; (c) banded, e.g. ≥90%→40, ≥70%→30, ≥50%→20; (d) gate only (required to pass, worth 0 marks). *Default:* support all four. Use **banded** as the template.
- **Q3. Task-level vs category-level marks.** *Default:* **final marks always live at category level.** Review stages can carry *raw* review marks (Tech R1 out of 5). A category aggregates them (sum/avg/scale to max). No other activity carries marks directly.
- **Q4. Do all FFCS members share one set of requirements?** Or does it vary by department (Tech: 3 reviews; Management: event tasks)? *Default:* one scheme per cycle. A category can be **scoped to an evaluation department**. Non-Tech members don't get the "Project reviews" category. Some other category with the same max replaces it, so everyone is still out of 100.
- **Q5. Can a member exceed max marks in a category (bonus)?** *Default:* no. Each category caps at its max and the total caps at 100.
- **Q6. Who can enter/approve marks?** *Default:* dept leads **propose** review marks for their department. Leadership **approves** the scheme and **finalizes** results. Overriding a finalized result needs Super Admin or Leadership **plus a second approver** and a written reason.
- ~~**Q7. Provisional numbers?**~~ **Resolved:** members see only completed / not done per item. No marks are shown.
- **Q8. Late completion.** Does a module completed after its deadline count? *Default:* it is recorded as "late". The **evaluation rule** decides whether it counts, via a cutoff date per category. The grace period is configurable.

### Projects & reviews
- ~~**Q9. Team projects?**~~ **Resolved:** no group work. Everything is individual.
- **Q10. Reviewers.** Single reviewer, or panels for the final offline review? If panels, is the mark an average? *Default:* stage config chooses `any one approves` / `all must approve` / `average of N`. The Tech final review uses a panel average.
- **Q11. Can a rejected stage block the next one?** E.g. no Review 2 without Review 1 approved. *Default:* yes, configurable per stage ("requires previous stage approved").

### MSA learning
- **Q12. How strict should module verification be?** Options: self-attest; evidence link (transcript or badge URL); admin verifies every item; admin **spot-checks a random sample**. *Default:* evidence link required, plus **20% random spot-check**. A failed spot-check triggers a full review of that member.
- **Q13. (Deferred to P2: attribution groups.)** Attribution mechanics. Is an "attribution group" an actual ambassador candidate's ID that members' completions are credited to? Can a member be credited to more than one group? Can they move between groups? *Default:* one group per member at a time, with a dated membership history. Each completion is attributed to the group the member was in **on its completion date**. No double counting.
- **Q14. Is MSA learning only for FFCS members?** *Default:* plans can target FFCS members, a department, a group, or everyone. Optional learners get the same experience, but nothing is marked mandatory for them.
- **Q15. Phase movement.** Can different members be in different phases at once (self-paced), or does the whole cohort move together week by week? *Default:* cohort-paced plans, plus admin can move individuals (catch-up or fast-track).

### Organization & lifecycle
- ~~**Q16. Multi-department membership.**~~ **Resolved:** the Super Admin assigns department(s) and the evaluation department per member.
- **Q17. Cycles.** Is FFCS one cycle per semester, or per academic year? Can a member enroll in consecutive cycles? *Default:* per semester. Re-enrollment creates a new, independent enrollment. Past results are frozen.
- **Q18. Leadership changes.** When the board changes, do old leads keep read access to their past reviews? *Default:* no access after tenure ends. Their name stays on the records.
- ~~**Q19. Official reporting.**~~ **Resolved:** results stay internal. Leadership sets the evaluation date. **Still needed: that date**, because it decides when Phase 4 must ship.
- ~~**Q20. Non-student users.**~~ **Resolved:** VIT email only.
- **Q21. Notifications.** Do members actually read their VIT inbox? Is there a WhatsApp group that's the real channel? *Default:* in-app plus a weekly email digest plus deadline reminders. Admins copy announcements to WhatsApp by hand (one-click "copy as message").

---

## 3. Improvements to the concept

| Improvement | Why it's worth it |
|---|---|
| **"Your path" requirement checklist** (honeycomb), not marks | Members get the "progress toward passing" feeling without exposing scoring. Each hex is a requirement. All hexes filled = requirements met. |
| **Spot-check verification** (random sample + full audit on mismatch) | Verifying 60 people × dozens of modules by hand is unworkable. Sampling makes cheating risky and keeps admin effort at about 20%. |
| **Evaluation dry-run/preview**, plus a **diff when a rule changes** | Before publishing a rule change, show "this change flips 4 members from pass → fail". This is the safest guard against silent harm. |
| **Missing-data report before finalizing** | Lists unreviewed submissions, members with no evaluation dept, categories with no marks. Prevents "failed because nobody reviewed it". |
| **Deadline extensions as records** (per member, with reason) | Admins never edit a deadline in place. History stays true, and the extension is visible in the audit trail. |
| **Clone last cycle** (scheme, plans, templates) | Next semester's setup takes 10 minutes, not a weekend. |
| **Review rubrics** per stage | Keeps marks consistent across different leads and makes feedback actionable. |
| **Review slot booking** for offline Tech finals | Removes the scheduling chaos of the final review. Slots appear on both calendars. |
| **"Preview as member"** for admins (read-only render) | Lets admins check that internal jargon never leaks to members. Built as a render mode, not real impersonation, so there is no auth risk. |
| **Correction/dispute requests** from members | A controlled way to say "my completion is wrong". Members never edit records themselves. |
| **Collective club hive, no individual leaderboard** | Motivation through "we filled the hive together", not ranking. This matches your "no unhealthy competition" requirement. |
| **ICS calendar feed** of deadlines | Cheap to build. Deadlines show up in Google Calendar, where students already look. |
| **MS Learn Catalog import** (paste a URL → title, duration, uid filled in) | Less admin typing. The `uid` is also the **de-duplication key** for modules. |
| **Bulk review queue with keyboard shortcuts** | A dept lead clears 15 submissions in one sitting. |
| **At-risk signals** (≥2 overdue, no activity for 14 days, behind cohort median) | Leadership can reach out early instead of discovering failures at the end. |

---

## 4. Functional modules

Priority: **P0** = v1 launch, **P1** = shortly after launch, **P2** = later.

| # | Module | Purpose | Users | Key features | Depends on | Permissions | Pri |
|---|---|---|---|---|---|---|---|
| M1 | **Identity & Access** | Who you are, whether you're allowed in | All | Google sign-in, roster gate, revocation, sessions | — | System + Super Admin manages roster | P0 |
| M2 | **Org Directory** | Pillars, departments, memberships, roles | Admins, leads | Dept CRUD, membership with dates, role grants with scope and validity, CSV import | M1 | Super Admin / Leadership; leads see own dept | P0 |
| M3 | **Cycles & Enrollment** | FFCS cycles and who's enrolled | Leadership | Create/close/archive cycle, enroll/withdraw/exempt, evaluation dept | M2 | Leadership | P0 |
| M4 | **Learning Catalogue** | Reusable modules/resources | Admins, all members (read) | Module CRUD, URL import, tags, verification mode | M1 | Admin write; members read published | P0 |
| M5 | **Programs, Phases & Plans** *(admin-internal)* | Structure MSA learning into phases and weekly plans | Leadership | Phases (ordered, prerequisites), plans (release/due dates), targeting, publish/schedule | M3, M4 | Leadership; **no member access to phases** | P0 |
| M6 | **Completion & Verification** | Record and verify module completion | Members, verifiers | Mark done with evidence, verification queue, spot-check sampling, corrections | M4, M5 | Member creates own report; only verifiers change verification | P0 |
| M7 | **Work Engine** | One assignment/review engine for all pillars | Leads, leadership | Task templates per dept, activities, stages, workflow templates, targeting | M2, M3 | Leads within own dept; leadership global | P0 |
| M8 | **Submissions & Reviews** | Evidence in, feedback out | Members, reviewers | Versioned submissions, files/links, reviewer assignment, decisions, rubrics, raw marks | M7 | Member: own; reviewer: assigned; lead: dept | P0 |
| M9 | **Evaluation Engine** | Turn data into results | Leadership | Versioned schemes, categories, methods, exemptions, dry-run, diff | M3, M6, M8 | Leadership only | P0 (needed before results are due) |
| M10 | **Results & Reporting** | Finalize, explain, export | Leadership | Finalize run, breakdown, overrides (2-person), CSV/PDF export | M9 | Leadership; members see own after finalize | P0 |
| M11 | **Dashboards** | At-a-glance state per role | All | Member home, lead dashboard, admin dashboard; leadership overview (P1) | M5–M10 | Scoped per role | P0 / P1 |
| M12 | **Notifications & Announcements** | Tell people what changed | All | In-app inbox, announcements, deadline reminders; email digest (P1) | M1 | System generated; leadership posts | P0 in-app, P1 email |
| M13 | **Attribution & Readiness** *(admin-internal)* | Aggregate module contribution | Leadership | Groups, membership history, targets, three-layer tracking | M6 | Leadership only | P1 |
| M14 | **Admin Config & Imports** | No-code operation | Leadership | CSV import with preview/validation, exports, settings | M2 | Super Admin / Leadership | P0 (roster import) |
| M15 | **Audit & Integrity** | Prove what happened | Super Admin, leadership | Append-only audit log, viewer, integrity checks | All | Read: leadership; write: system only | P0 |
| M16 | **Optional Learning extras** | Value beyond FFCS | All | Learning paths, bookmarks, certificates, ICS feed | M4, M6 | Members own data | P1/P2 |

### 4.1 Role & permission design

Roles are **grants**, not account types. A user can hold several at once, each optionally scoped to a department or cycle, and each with `valid_from`/`valid_to`. FFCS is **not a role**. It is an *enrollment* in a cycle.

Permissions are keys checked by `can(actor, key, { departmentId })` in the server data layer, and mirrored by `app_has_perm()` in RLS:

| Permission (examples) | Super Admin | Leadership | Dept Lead (scoped) | Board/Core | Member (FFCS or not) |
|---|---|---|---|---|---|
| `roster.manage`, `roles.grant` | ✔ | ✔ (not Super Admin grant) | — | — | — |
| `cycle.manage`, `enrollment.manage` | ✔ | ✔ | — | — | — |
| `learning.plan.manage`, `phase.manage` | ✔ | ✔ | optional | — | — |
| `module.verify` | ✔ | ✔ | own dept members | grantable | — |
| `activity.manage` | ✔ | ✔ | own dept | — | — |
| `submission.review` | ✔ | ✔ | own dept | when assigned as reviewer | — |
| `review.marks.propose` | ✔ | ✔ | own dept | — | — |
| `eval.scheme.manage`, `eval.finalize` | ✔ | ✔ | — | — | — |
| `result.override` (needs 2nd approver) | ✔ | ✔ | — | — | — |
| `audit.read` | ✔ | ✔ | own dept actions | — | — |
| `report.export` | ✔ | ✔ | own dept | — | — |
| Own assignments, submissions, completions | ✔ | ✔ | ✔ | ✔ | ✔ |

Board/Core get **no automatic admin power**. They get an elevated status (e.g. visible on the directory) and whatever permissions you grant them explicitly, such as reviewer.

### 4.2 Course structure (Moodle-style, decided 2026-10-11)

Members see a familiar Moodle-like **course page split into weeks**. The Super Admin builds it:

```
Course: "MIC Fall 2026"            (one per cycle; non-FFCS courses possible too)
 └─ Week 5 · 3 Nov – 9 Nov          (section: title, opens_at, due_at, visible audience)
     ├─ [MS Learn]   Azure Fundamentals: Describe cloud concepts   due Sun 23:59   ✓ / not done
     ├─ [Task]       Write a 300-word blog draft                   due Sat 18:00   submit → review
     ├─ [Resource]   Slides from Saturday session                  (no completion)
     └─ [Dept task]  Tech: Project Review 1 – Proposal             due Fri         (Tech dept only)
```

- **Activity types (P0):** `ms_learn_module` (completion + evidence link), `assignment` (submission → review), `resource` (link/file, no tracking), `dept_task` (review stage from the Work Engine, visible only to that department), `attendance` (admin marks present). **P2:** `quiz`.
- **Each activity has:** opens at, due at, optional hard cut-off, audience (everyone / FFCS cohort / department / chosen members), required vs optional, counts-toward-FFCS flag (admin-only).
- **Super Admin tools:** "Add week", "Duplicate last week", drag to reorder, schedule a week to appear automatically on its open date, per-member extension.
- **What members see:** the week list, each item with **✓ Completed / Not done / Overdue / Waiting for review / Needs changes**, the due date, and a week-level progress hex. They don't see phases, marks, rules or the counts-toward-FFCS flag.
- **How it maps onto the engines:** a *week section* is a `learning_plan`. `ms_learn_module` items are `plan_items` → `module_completions`. `assignment` and `dept_task` items are `activities` → `assignments` → `submissions`. Phases remain an **optional internal tag** on a week, for MSA-readiness reporting only.

---

## 5. User journeys

**J1 — FFCS member, weekly modules**
1. Gets an in-app notification (plus the Monday digest): "Your new learning set is ready". It is only titled "Week 4: Azure fundamentals". No phase numbers.
2. Home → "This week" card → 3 modules with estimated time.
3. Clicks a module → opens Microsoft Learn in a new tab. The status becomes **In progress** (a click is never proof).
4. Comes back → "Mark as done" → pastes a transcript/achievement link → status **Done** (internally: `reported`, pending verification).
5. Their hex for Week 4 fills. When all three are done there's a small "level-up" moment and the hive grows.
6. If a spot-check finds the evidence missing, they get "Please add a valid link for *Module X*". The item goes back to **Needs attention**.

**J2 — FFCS member submits a project (generic)**
1. Home → "Assigned to you" → "Social media campaign brief", due Fri.
2. Opens it → sees the instructions and which evidence is accepted (link / PDF / image).
3. Saves a **draft**, then **Submits** → status "Waiting for review". The version is frozen.
4. Gets "Feedback on your submission" → reads the comments. If changes are needed, they **resubmit**, which creates v2. v1 stays visible in history.
5. Approved → the item shows ✓ and the "Department work" hexes fill.

**J3 — Tech member through 3 reviews**
1. Opens their individual project in the week view. The project page shows the stages: **Proposal → Mid review → Final review**.
2. Stage 1: fills the template fields (problem statement, stack, deliverables, repo link) → submit → lead reviews → approved with rubric feedback (raw marks hidden from the member).
3. Stage 2 unlocks (if configured to require Stage 1 approval) → submits a progress update and demo link → "Revision requested" → resubmits → approved.
4. Stage 3: books an offline review slot → panel reviews in person → each panelist records their decision in the app → the stage closes when the configured rule (e.g. average of the panel) is satisfied.
5. The member sees "Project: all reviews complete ✓". The marks become visible to them only after finalization.

**J4 — Management member, assigned work**
1. The lead creates "Event logistics: Hack Week" from the Management *Event task* template and assigns it to 4 people.
2. Member sees it → completes it → submits a short report and photo evidence → the lead approves.
3. Some tasks are status-only (attendance/coordination). The lead bulk-marks them complete from a checklist. No submission is needed if the template says "lead-confirmed".

**J5 — Non-FFCS member, optional path**
1. Logs in (on the roster, no FFCS enrollment) → home shows "Explore learning" with no mandatory section and no pass/fail language at all.
2. Picks the "Intro to GitHub Copilot" path → bookmarks it → completes modules at their own pace.
3. Completes the path → can download an internal MIC completion certificate (P1), clearly labeled as an MIC certificate.

**J6 — Department lead reviews submissions**
1. Lead dashboard → "Review queue (7)", sorted by waiting time. Overdue items are highlighted.
2. Opens the queue view: the submission is on the left; rubric, comment and decision are on the right. `A` approve / `R` request changes / `→` next.
3. Raw marks are entered where the stage requires them. They are *proposed*, not final.
4. Only members of their own department are visible. Trying another department's data via URL or API returns nothing (RLS).

**J7 — Admin publishes a weekly plan**
1. Admin → Learning → Plans → "New plan" (or "Duplicate last week").
2. Picks the phase (internal), sets the member-facing title, adds modules by pasting Learn URLs (the catalogue de-duplicates them), and marks each as required or optional.
3. Sets release and due dates (any weekday), picks the audience (FFCS cycle cohort / dept / group / everyone).
4. Preview as member → **Schedule**. At the release time, assignments are created for the audience and notifications go out. Late joiners to the audience get it automatically, with a grace-period due date.
5. Tracks it with a completion heatmap: members × modules.

**J8 — Admin evaluates FFCS completion**
1. Evaluation → Cycle "Fall 2026" → scheme v3 (published).
2. **Missing-data report** → 5 unreviewed submissions, 2 members with no evaluation dept → resolve them.
3. **Dry run** → table of members with a per-category breakdown, the total, and pass/fail. Every cell can be clicked through to its inputs ("12/15 required modules verified by 30 Nov → band 70–89% → 30 marks").
4. Fixes borderline cases through proper records (an extension, an exemption, a review). Never by editing numbers.
5. **Finalize** → results freeze with the scheme version recorded. Export an internal CSV. Members see their breakdown.

**J9 — Club leader reviews overall progress**
1. Leadership overview → the club hive (aggregate completion), completion by department and by week, review backlog per lead, at-risk count.
2. Clicks "At risk (6)" → sees the reasons (overdue count, inactivity) → assigns outreach to the department lead.
3. The cycle-comparison chart (P1) compares this semester with last at the same point in the cycle.

---

## 6. Technical architecture

### 6.1 Stack (revised for Neon)

| Layer | Choice | Why / trade-off |
|---|---|---|
| Frontend + server | **Next.js App Router, TypeScript, Tailwind** | Server Components + Server Actions. The browser never talks to the database directly. |
| UI kit | **shadcn/ui** (Radix) + custom tokens | Accessible primitives that the club owns as code. |
| DB | **Neon Postgres** | Serverless Postgres. **Branching** gives each Vercel preview deploy its own copy of the DB. Point-in-time restore is built in. |
| DB access | **Drizzle ORM** + `@neondatabase/serverless` driver | Typed schema in TS, SQL-close, migrations via `drizzle-kit`. Supports Postgres RLS policies in the schema. |
| Auth | **Better Auth** (Google provider, Drizzle adapter, sessions stored in Neon) | Runs inside the app, no extra service. Database sessions mean **revoking a member kills their session immediately**. (Auth.js is the alternative, but its maintenance has moved to the Better Auth team, so new projects should start on Better Auth.) |
| Files | **Cloudflare R2** (S3-compatible, private bucket, presigned URLs) | Free egress and a generous free tier. Members upload straight to R2 with a short-lived signed URL. **Links-first**: most evidence is a URL, uploads are the exception. |
| Scheduled jobs | **Vercel Cron** → protected route handlers | Overdue flips, reminders, releasing scheduled weeks. (Neon computes scale to zero, so `pg_cron` isn't reliable there.) |
| Email (P1) | **Resend** | Weekly digest and deadline reminders. |
| Validation | **Zod**, shared between forms and server actions | |
| Rate limiting | Better Auth's built-in limiter for auth routes, plus a small Postgres-backed limiter on submit actions | No Redis needed at this scale. |
| Hosting | **Vercel** + **Neon Vercel integration** (auto-creates a DB branch per preview) | |
| Testing | Vitest (logic + permission layer), Playwright (key journeys), SQL tests for RLS policies | Permission tests are your security perimeter. They are not optional. |

**Explicitly not doing:** microservices, a separate API server, Redis, GraphQL, or exposing the DB to the browser (no Neon Data API in v1).

**Cost:** Neon free tier + Vercel Hobby + R2 free tier + Resend free tier ≈ **₹0/month** at this size. The one thing worth checking is Neon's free-tier restore window (it's short). Also add a **nightly `pg_dump` GitHub Action** to R2, because evaluation records must survive.

### 6.2 Auth strategy

1. "Sign in with Google" through Better Auth, with `hd=vitstudent.ac.in` passed as a hint. This is UX only and not trusted.
2. **Server-side gate** in Better Auth's user-creation and session-creation hooks. Sign-in is rejected unless the Google email is verified, ends in `@vitstudent.ac.in`, **and** is in `membership_roster` with status `invited` or `active`. No exceptions (decided).
3. On first sign-in the roster row is **claimed** and linked to the user id.
4. Roles, departments and FFCS enrollment live in tables. Nothing is cached in the session cookie. Every request loads the current user's grants. **Revoking** sets the roster status to `revoked` and deletes their sessions, so they are out on the next click.
5. Nobody can self-grant anything. Role grants, department assignment and enrollment are Super Admin / Leadership server actions only.

**Google limitations to know:** you can't read VIT's directory, so names and reg numbers come from your roster CSV. Students often have several Google accounts in the browser, so always show "Signed in as …". VIT could in theory restrict third-party OAuth apps for student accounts. **Test with 2–3 real accounts on day 1.**

### 6.3 Permission enforcement (no Supabase, so the app owns this)

Two layers. The first is the real one; the second catches mistakes.

1. **Server-only data access layer (DAL).** All queries live in `src/server/dal/*` (marked `import "server-only"`). Every function takes the `actor` (current user plus their grants) and checks `can(actor, "submission.review", { departmentId })` **before** querying. Pages and server actions never import Drizzle directly. A lint rule enforces this.
   - **Member-safe read models.** Member-facing DAL functions return explicit DTOs (e.g. `MemberWeekItem { title, type, dueAt, status }`). Internal fields like phase, counts-toward-FFCS or marks are **not selected**, so they can't leak into the UI or the network payload.
   - **Sensitive writes** (verify completion, review decision, marks entry, finalize, override, role grant) each run in **one transaction** that checks permission, validates the state transition, writes the change and writes the `audit_log` row.
2. **Postgres RLS as a backstop.** The app connects as a non-owner role `app_user`. Each transaction begins with `set_config('app.user_id', …, true)`. RLS policies on member-owned tables (`module_completions`, `submissions`, `submission_versions`, `notifications`, `ffcs_enrollments`) restrict rows to `current_setting('app.user_id')` unless the user holds an admin grant (`app_has_perm()` SQL function). `marks_entries`, `evaluation_results` and `audit_log` grant **no UPDATE/DELETE** to `app_user` at all. Migrations run as a separate owner role.
   - This means a bug in a DAL function still can't return another member's rows or rewrite history.
3. **Closed cycles are read-only.** Write functions refuse changes when the cycle is `closed` or `archived`, and a trigger enforces the same rule.

### 6.4 Other security & integrity measures

- **File uploads:** extension and MIME allowlist (pdf, png, jpg, webp, docx), 10 MB cap, SHA-256 stored, private R2 bucket with key `submissions/{userId}/{submissionId}/…`, short-TTL presigned URLs for both upload and download.
- **Web protections:** Next.js escaping; user markdown rendered sanitized; Server Actions' built-in origin check against CSRF; strict CSP and security headers; links validated as http/https only and rendered with `rel="noopener noreferrer"`.
- **Secrets:** DB URLs, Google client secret, R2 keys and the cron secret live in Vercel env vars. The owner (migration) DB role is never used at runtime.

### 6.5 Deployment

GitHub → Vercel. The Neon integration creates a **DB branch per preview deploy**, so each PR gets real data without touching prod. `drizzle-kit` migrations run in CI against the preview branch, then against prod on merge to `main`. Seed scripts are dev-only. The cron routes are protected by a `CRON_SECRET` header.

---

## 7. Database design

Conventions: UUID PKs, `created_at/updated_at` everywhere, `citext` for emails, enums as Postgres enums or check constraints, **no hard deletes** on evaluated data (use `status`/`archived_at`). `[I]` = admin-internal table: never selected by member-facing DAL functions, and RLS denies it to non-admins. Better Auth adds its own `user`, `session`, `account` and `verification` tables. `profiles.id` references `user.id`.

### 7.1 Identity & organization

| Table | Key fields | Constraints / notes |
|---|---|---|
| `membership_roster` | email (citext), reg_no, full_name, status `invited/active/revoked/alumni`, invited_by, claimed_user_id | `unique(email)`, `unique(reg_no)`. Source of truth for "allowed in" |
| `profiles` | id (= auth.users.id), roster_id, display_name, avatar_url, prefs jsonb | 1:1 with auth user |
| `pillars` | name, slug, sort | `unique(slug)` |
| `departments` | pillar_id, name, slug, active | `unique(slug)` |
| `department_memberships` | user_id, department_id, is_primary, valid_from, valid_to | partial unique `(user_id, department_id) where valid_to is null` |
| `roles` / `permissions` / `role_permissions` | key, label | System-seeded. Admins assign roles; adding a new permission needs code |
| `user_roles` | user_id, role_id, department_id?, cycle_id?, valid_from, valid_to, granted_by, reason | Partial unique on the active grant. Validity drives tenure |
| `groups` / `group_members` | name, kind; group_id, user_id, valid_from/to | Ad hoc audiences (e.g. "Cohort B") |

### 7.2 FFCS

| Table | Key fields | Notes |
|---|---|---|
| `ffcs_cycles` | name, starts_on, ends_on, status `draft/active/evaluating/closed/archived`, default_pass_threshold (50) | Closed → read-only |
| `ffcs_enrollments` | cycle_id, user_id, status `enrolled/withdrawn/exempt`, evaluation_department_id, enrolled_at, withdrawn_at, source, reason | `unique(cycle_id, user_id)`. Opting in/out across cycles = separate rows |
| `deadline_extensions` | user_id, target (assignment/stage), new_due_at, reason, granted_by | Never edit the original deadline |

### 7.3 Learning

| Table | Key fields | Notes |
|---|---|---|
| `modules` | title, url, provider `ms_learn/youtube/internal/other`, external_uid, est_minutes, tags[], verification_mode `self/evidence/verify`, status | `unique(provider, external_uid) where external_uid not null`; `unique(url)` normalized. **Reusable across plans** |
| `learning_paths` / `path_items` | title, audience, is_mandatory=false; path_id, module_id, position | Optional portal. `unique(path_id, module_id)` |
| `[I] programs` | name (e.g. "MSA Readiness"), active | Groups phases |
| `[I] phases` | program_id, name, position, prerequisite_phase_id?, completion_rule jsonb | Configurable count. Reorderable |
| `[I] phase_placements` | user_id, phase_id, placed_at, placed_by, reason | History of moving members between phases |
| `learning_plans` | phase_id `[I ref]`, cycle_id?, internal_title, **member_title**, release_at, due_at, status `draft/scheduled/published/closed` | Members read through `member_plans` view |
| `plan_items` | plan_id, module_id, required, position | `unique(plan_id, module_id)` |
| `module_completions` | user_id, module_id, status `in_progress/reported/verified/rejected`, reported_at, evidence_url, evidence_file_id, verified_by, verified_at, verification_note | **`unique(user_id, module_id)`**: a module counts once per person, however many plans include it |
| `completion_events` | completion_id, from, to, actor, note, at | Append-only history |
| `correction_requests` | user_id, target_type, target_id, message, status, resolved_by | Members ask, admins act |

Plan-item status for a member is **derived**: join `plan_items` with `module_completions` and the effective due date (including extensions) to get on-time / late / overdue. It is never stored twice.

### 7.4 Attribution (internal)

| Table | Key fields | Notes |
|---|---|---|
| `[I] attribution_groups` | name, external_ref (ambassador ID, free text), target_modules, target_label ("internal planning assumption") | |
| `[I] attribution_memberships` | group_id, user_id, valid_from, valid_to | Exclusion constraint: no overlapping periods per user |
| `[I] official_recognitions` | user_id or group_id, kind, date, source_note, recorded_by | **Manually entered** official Microsoft outcomes, never computed |

The three layers stay separate: (1) **internal tracking** = `module_completions` with `reported`. (2) **platform-confirmed** = `verified`, optionally with a transcript link checked. (3) **official recognition** = `official_recognitions`. Dashboards label each one and never sum across them.

### 7.5 Work engine

| Table | Key fields | Notes |
|---|---|---|
| `workflow_templates` | name, enabled_states[], transitions jsonb | From the superset: `draft → submitted → under_review → revision_requested → resubmitted → approved / rejected`, plus `lead_confirmed` for status-only work |
| `task_templates` | department_id? / pillar_id?, name, field_schema jsonb (e.g. problem statement, stack), evidence_types[], workflow_template_id, default_stages jsonb | Dept-specific *templates* over one engine |
| `activities` | template_id, kind `task/project/event/contribution`, title, description, department_id?, cycle_id?, mandatory, status | |
| `activity_stages` | activity_id, position, name, due_at, workflow_template_id, review_mode `status_only/raw_marks`, max_raw_marks?, reviewer_policy `any/all/average_n`, requires_prev_approved, rubric jsonb | Tech = 3 stages. Others = 1..n |
| `assignments` | activity_id **xor** plan_id, user_id, assigned_via (`direct/dept/group/cohort`), due_at, assigned_by | `unique(activity_id, user_id)` etc. Materialized at publish time. Late joiners added by trigger |
| `submissions` | assignment_id, stage_id, state, current_version_id | **`unique(assignment_id, stage_id)`** |
| `submission_versions` | submission_id, version_no, body, links jsonb, field_values jsonb, submitted_by, submitted_at | `unique(submission_id, version_no)`. **Immutable once submitted** |
| `submission_files` | version_id, storage_path, mime, size, sha256 | |
| `review_assignments` | submission_id, reviewer_id, assigned_by | |
| `reviews` | submission_version_id, reviewer_id, decision `approve/revise/reject`, comment, rubric_scores jsonb, raw_marks?, per_member_marks jsonb? | Append-only. Reviewers comment on a *specific version* |
| `submission_events` | submission_id, from_state, to_state, actor, at, note | The full state trail |

### 7.6 Evaluation engine

| Table | Key fields | Notes |
|---|---|---|
| `[I] eval_schemes` | cycle_id, version, status `draft/published/superseded`, pass_threshold, published_by/at, change_note | `unique(cycle_id, version)`. **Published = immutable**. Changes create a new version |
| `[I] eval_categories` | scheme_id, key, name, max_marks, method, config jsonb, mandatory, min_required?, applies_to_department_id?, position | Methods: `completion_band`, `completion_ratio`, `review_marks_aggregate`, `count_threshold`, `manual`, `gate` |
| `[I] eval_category_sources` | category_id, source_type (`plan/module_tag/activity/stage`), source_id, cutoff_at | What feeds the category |
| `[I] exemptions` | enrollment_id, category_id, treatment `full_marks/excluded_prorate/manual`, reason, granted_by | |
| `[I] marks_entries` | enrollment_id, category_id, stage_id?, marks, kind `proposed/approved/manual/override`, scheme_id, entered_by, reason, supersedes_id | **Append-only ledger**. "Current" = latest non-superseded |
| `[I] evaluation_runs` | cycle_id, scheme_id, kind `preview/final`, run_by, run_at, inputs_digest | |
| `[I] evaluation_results` | run_id, enrollment_id, total, passed, breakdown jsonb (per category: inputs → method → marks), missing jsonb | `unique(run_id, enrollment_id)`. The final run's rows are frozen |
| `[I] result_overrides` | result_id, new_passed, new_total?, reason, requested_by, approved_by, approved_at | Two different people required (check constraint) |

An illustrative category config (data, not code):
```json
{ "method": "completion_band",
  "counts": "verified",               // or "reported" if you trust self-report
  "cutoff": "2026-11-30T23:59:00+05:30",
  "bands": [ {"min_pct": 90, "marks": 40}, {"min_pct": 70, "marks": 30}, {"min_pct": 50, "marks": 20} ] }
```

### 7.7 Comms, audit, ops

| Table | Notes |
|---|---|
| `notifications` | user_id, type, title, body, link, read_at, **dedupe_key unique**: no duplicate reminders |
| `notification_prefs` | per user: email digest on/off, reminder lead time |
| `announcements` | audience (all/dept/cycle/group), body, publish_at, pinned |
| `audit_log` | actor_id, action, entity_type, entity_id, before jsonb, after jsonb, at, request_id. Written in the same transaction as every sensitive write, plus triggers as a backstop. **No UPDATE/DELETE grants to `app_user`** |
| `import_jobs` / `import_rows` | CSV import with a preview step, per-row errors, idempotent on email/reg_no |
| `bookmarks`, `certificates` | P1 |

### 7.8 Historical-record strategy (summary)

1. **Immutability by layer.** Submission versions, reviews, completion events, marks entries, audit entries and final results are append-only.
2. **Versioned rules.** Yes, version evaluation schemes **per cycle, and within a cycle**. Results store `scheme_id`, and the final run stores a `breakdown` snapshot, so a result can always be re-explained even if a table changes later.
3. **Corrections are new rows** (`supersedes_id`), never edits.
4. **Validity windows** on roles, memberships and attribution, so you can answer "who was the Tech lead on 2026-10-01?".
5. **Closed cycles are read-only**, enforced in the DAL and by a trigger.

### 7.9 Duplicate prevention (summary)

`unique(user, module)` on completions · `unique(provider, external_uid)` on modules · `unique(plan, module)` · `unique(cycle, user)` on enrollments · `unique(assignment, stage)` on submissions · `unique(email)` / `unique(reg_no)` on roster · no overlapping attribution periods (exclusion constraint) · notification `dedupe_key` · idempotent CSV imports keyed on email.

---

## 8. Phased roadmap

Timeline assumes one primary developer part-time. **Fix the dates once leadership picks the evaluation date.** The evaluation engine has to be ready by then, not at launch.

| Phase | Scope | Deliverables | Acceptance criteria | Risks |
|---|---|---|---|---|
| **0. Foundations** (≈1 wk) | Answer §2, repo, Neon project (prod + dev branch), Vercel + Neon integration, CI, design tokens | Repo, migrations pipeline, Storybook-ish UI sheet, light/dark | CI applies migrations to staging. Lint, typecheck and tests run on PR | Over-designing; timebox it |
| **1. Doors & Directory** (≈2 wks) | M1, M2, M3, M14 (roster import), M15 | Google login, roster gate, roles, departments, cycles, enrollment, audit log, admin member table | Non-roster VIT email is rejected. Revoked user loses access on next request. Permission + RLS tests prove a member can't read others' rows or any admin-internal table. 60 FFCS members imported via CSV | Google OAuth consent screen setup (set to "External", publish the app); VIT accounts possibly restricting third-party OAuth (**test with 2–3 real accounts on day 1**) |
| **2. Learning loop** (≈2–3 wks) | M4, M5, M6, M11 (member home), M12 (in-app) | Moodle-style course page with weeks (§4.2), catalogue, scheduled weeks, duplicate-week, completion with evidence, verification queue + sampling, member home with honeycomb | Admin publishes a plan in under 5 min. Members see no phase or internal labels (checked with preview-as-member). A module in 2 plans counts once. Members can't change verification fields (tested) | Evidence-link quality; members gaming self-report → sampling |
| **— Soft launch to FFCS cohort —** | | | | |
| **3. Work engine** (≈3 wks) | M7, M8, lead dashboard, week activity types `assignment` + `dept_task` | Templates, activities, stages, submissions with versions, reviews, rubrics, review queue | Tech 3-stage flow works end to end for an individual project. Management status-only task works without a submission. Leads see only their department (tested) | Reviewer availability for offline finals |
| **4. Evaluation** (≈2–3 wks) | M9, M10, admin dashboard | Schemes, categories, methods, exemptions, dry-run, rule diff, missing-data report, finalize, overrides, export | Changing a published scheme creates a new version. Old final results stay identical. Every mark traces to inputs. Override needs 2 people. Internal CSV export works | Marks rule (Q2) decided late; **fallback: export raw data to a spreadsheet** |
| **5. After launch (P1)** | Email digest, learning paths, bookmarks, certificates, attribution dashboards, leadership overview, ICS, at-risk signals | | | Notification fatigue → digest-first |
| **6. Later (P2)** | Learn Catalog auto-import, transcript-link checking, slot booking, cycle comparison, member correction-request UI polish, analytics | | | MS interfaces changing |

**What can safely wait:** email (in-app plus WhatsApp copy works at first), certificates, learning paths, attribution dashboards (the data is captured from day one, only the views come later), cycle comparison, slot booking, auto-verification.
**What cannot wait:** roster gate, RLS, append-only completion and submission data, and the evaluation-ready data shape. Retrofitting these means re-collecting data from 60 people.

---

## 9. First implementation milestone — exactly what to build

**Milestone 1: "Doors & Directory"**

1. Neon project (prod branch + `dev` branch), Next.js app on Vercel with the Neon integration (DB branch per preview), Drizzle + `drizzle-kit` migrations in CI. Two DB roles: `owner` (migrations) and `app_user` (runtime, RLS applies).
2. Schema: Better Auth tables, `membership_roster`, `profiles`, `pillars`, `departments`, `department_memberships`, `roles`, `permissions`, `role_permissions`, `user_roles`, `ffcs_cycles`, `ffcs_enrollments`, `audit_log`.
3. Auth: Better Auth + Google, with the roster/domain gate in its hooks, database sessions, and revoke = delete sessions.
4. Permission core: `getActor()` (user + grants per request), `can(actor, perm, scope)`, the `withActor(tx)` helper that sets `app.user_id` for RLS, the audit-write helper, and a lint rule that keeps Drizzle out of pages and components.
5. Server actions: `grantRole`, `revokeRole`, `assignDepartment`, `enrollMember`, `withdrawMember`, `importRoster` (preview → commit).
6. UI: sign-in page; "not on the roster" page (with a "contact MIC" message); app shell with light/dark mode and the design tokens below; an admin **Members** table (filter by dept/role/FFCS, bulk enroll, revoke); Departments page; Cycles page; Audit viewer; member home with **empty states** ("Your first learning set arrives soon").
7. **Permission test suite** (DAL `can()` checks + RLS policies against a Neon test branch), run in CI.

**Why first:** every other module needs "who is this, and what may they do". Mistakes here are security bugs, not UX bugs. It also lets you **import the real 60 and have them sign in early**. That confirms Google sign-in works with VIT accounts before anything else depends on it, and gives you a live audience on launch day for Phase 2.

**Done when:** an invited member signs in and sees their name and department. An uninvited VIT student is rejected. A revoked member is locked out on their next request. A dept lead can see only their own department's member list. Every role grant appears in the audit log. All of this is proven by automated tests.

---

## 10. Visual identity (from the logo)

I sampled the logo you attached. The project folder is empty, so please add the original file (SVG preferred) to `public/brand/`.

| Token | Sampled | Use |
|---|---|---|
| `--mic-orange` | `#EE4722` (to `#F55B1E`) | Primary accent: CTAs, "due soon", active hex |
| `--mic-yellow` | `#F4B91E` | Highlights, "in progress", celebrations |
| `--mic-lime` | `#BBB127` | Gradient bridge only (low contrast, never for text) |
| `--mic-green` | `#1C7547` | Success / approved / done |
| `--mic-teal` | `#17757C` | Secondary info, links in dark mode |
| `--mic-blue` | `#197DAB` → `#174B85` | Primary accent #2: navigation, focus rings, admin chrome |
| Surfaces | light `#FAF8F5` warm off-white · dark `#0F172A`/`#1E293B` slate | Neutral, so the logo colors stay the focus |

- The **signature gradient** orange → yellow → green → blue fills progress hexes in sequence. Early hexes are warm and completed rows turn cool, so "progress" literally travels across the logo.
- Status colors must also carry an **icon and label** (never color alone), and must pass WCAG AA on both surfaces. Orange text on white needs the darker shade (`#C2361A`).
- **Feel:** rounded (12–16px radius), soft shadows, a friendly display font (e.g. *Plus Jakarta Sans* or *Outfit*) with *Inter* for UI text. Motion stays to small, satisfying fills and one "level-up" moment per completed set. Hexes are used for progress and empty states, not for buttons or cards.
- **Member vs admin density:** the member UI is spacious and has one primary action per card. The admin UI uses dense tables, filters, bulk actions and keyboard shortcuts, with the same tokens.
