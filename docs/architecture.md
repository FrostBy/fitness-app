# Architecture

A map of the codebase for anyone reading it without being able to ask questions.

## Layout

```
apps/api          NestJS 11 + Drizzle + Postgres + Redis
apps/web          React 19 + Vite + Tailwind v4 + TanStack Query
packages/shared   zod schemas and types imported by both
```

`packages/shared` must be built (`pnpm --filter @fitness/shared build`) before
the other two typecheck against a change in it.

## API modules (`apps/api/src`)

| Module | Responsibility |
|---|---|
| `auth` | Better Auth wiring: email/password and OAuth, roles `trainer`/`client`/`both`, session guards |
| `scheduling` | Bookings, working hours, client availability, week autoplanning, cross-client slot matching, gyms, cancellations |
| `workspace` | Trainer↔client links, packages, invites, approval, private notes, trainer settings |
| `content` | Exercise library, private forks, per-client prescriptions, session plans, logged sets |
| `progress` | Body measurements and derived training metrics |
| `onboarding` | Guided tours: run state, demo-world provisioning and wipe |
| `database` | Drizzle schema, migrations, seed scripts |

Errors are thrown as Nest exceptions carrying a string code
(`new ConflictException('GYM_HAS_BOOKINGS')`); the frontend branches on
`error.code` rather than on the message.

## Domain notes worth knowing before editing

**Session kind is derived.** There is no `kind` column. One participant is a
personal session, two a split, three or more a group. Anything that needs the
kind counts participants.

**Packages are a counter with two numbers.** `packTotal` is the size of the
current package, `packRemaining` what is left. Creating a booking decrements,
cancelling and deleting increment. A client whose package is empty can still be
booked and goes into debt, so that refunds stay symmetric.

**Working hours and availability are the same shape.** Both are a weekly
template plus optional per-week overrides. The scheduling engine resolves the
effective set for a given week, and that resolution is what autoplanning, slot
matching and the "outside your slot" badge all use.

**Prescriptions are per trainer.** `client_exercise_override` is keyed by
(trainer, client, exercise). Two trainers sharing a client keep independent
sets, reps and notes, and neither sees the other's.

**Clients see only their own row.** When a client opens a plan for a split or
group session, the API filters prescriptions and logged sets to their own id
server-side — co-participants' numbers never reach the client.

**Time is UTC everywhere on the server.** Weekday and minute-of-day values in
the database and the API are UTC wall-clock; the frontend converts at the API
boundary (`apps/web/src/lib/time.ts`, `slotsFromApi` / `slotsToApi`). Do not
introduce local-time arithmetic on the backend.

## Frontend

Routes live in `apps/web/src/App.tsx` behind an auth guard and a bottom-tab
layout. `RoleCalendar` picks the trainer or client calendar; `useActiveRole`
resolves which context a `both` account is currently in.

The calendar is the heaviest part and is built on pointer events and CSS
transforms rather than a library:

- `WeekScrollGrid` — the shared seven-day scroll stack with day swiping. It
  takes a render prop, and backs both the booking calendar and the hours editor.
- `DayGrid` — booking blocks: drag to move, drag the bottom edge to resize, tap
  to open the detail sheet. Past sessions are tap-only.
- `WorkDayGrid` / `HoursEditor` — the single recurring-hours editor, used for
  trainer working hours and for client availability, with the data source
  injected via props.
- `ClientDayGrid` — the client's read-only view of the same grid.

All API access goes through `apps/web/src/lib/api.ts`, which attaches the active
language to every request. UI strings live in `apps/web/src/i18n/locales`;
taxonomy tags are stored as English codes and localized in the frontend.

## Testing

`apps/api/test/integration` runs the whole Nest app against a real Postgres and
a real Better Auth — no mocks. The harness creates and truncates its own
`_test` database and refuses to run against anything not named that way. Specs
cover auth and role escalation, cross-tenant isolation, package accounting,
booking conflicts, autoplanning, availability, invites and progress.

Frontend unit tests cover the tour scenarios and locale parity. There is no
automated UI coverage.
