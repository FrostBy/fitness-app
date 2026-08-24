<p align="center">
  <img src="branding/icon.png" alt="AquaFit" width="112" height="112">
</p>

<h1 align="center">AquaFit</h1>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-AGPL--3.0-blue" alt="Licence: AGPL-3.0"></a>
  <a href="COMMERCIAL-LICENSE.md"><img src="https://img.shields.io/badge/commercial-available-8957e5" alt="Commercial licence available"></a>
  <img src="https://img.shields.io/badge/node-%3E%3D22-brightgreen" alt="Node >= 22">
</p>

**A scheduling and workout-tracking app for personal trainers and their clients.**
Mobile-first PWA. Russian and English.

Every week a personal trainer texts each client to ask when they can train, fits
everyone into the gaps between their own working hours, and keeps the workout
plans in their phone's notes. The schedule floats, so the whole round of
questions repeats seven days later. This app is an attempt to automate that
loop: clients mark when they are free, the trainer plans a week in one tap,
and the plans and results live next to the schedule instead of in notes.

| | | |
|---|---|---|
| ![Trainer dashboard](docs/screenshots/01-trainer-home.png) | ![Week calendar](docs/screenshots/02-calendar-week.png) | ![Clients](docs/screenshots/03-clients.png) |
| Dashboard | Week calendar | Clients |
| ![Client profile](docs/screenshots/04-client-profile.png) | ![Workout plan](docs/screenshots/05-workout-plan.png) | ![Exercise library](docs/screenshots/06-exercise-library.png) |
| Client profile | Workout plan | Exercise library |

## What it does

**Scheduling**
- Week calendar with drag-to-move and drag-to-resize bookings, day swipes, and a
  time grid that marks anything outside the trainer's working hours.
- Recurring working hours with per-week overrides ("this week I start later").
- Personal, split and group sessions — the kind follows from how many people are
  in the booking, there is no separate setting.
- Gyms, with a guard that will not let one be deleted while future sessions
  still point at it — reassign them first.

**The weekly loop**
- Clients mark their own availability on the same grid the trainer uses; one
  availability shared across all of their trainers.
- "Plan the week" drafts sessions for everyone who is under their weekly target,
  fitting each into the overlap of their availability and the trainer's hours.
  Drafts are confirmed in bulk, and each client gets one notification.
- "Find a time" intersects several clients' availability at once for splits and
  groups, and shows who is missing when a slot suits only some of them.
- Whoever books a slot first takes it — other trainers see it as busy, without
  details.

**Clients**
- Invite links (single-use, 7 days, optionally bound to one email), an intake
  questionnaire, and an approval step where the trainer sets the weekly target,
  session length and package size.
- Packages are a plain count of paid sessions: booking charges one, cancelling
  in time refunds it. No pricing model, no billing.
- Cancellations respect a trainer-defined window: in time the session returns to
  the package, late it becomes a request the trainer approves or charges.
- Private per-client notes, split by health / nutrition / other.

**Workouts**
- Exercise library of ~1300 movements with images, animations, muscle tags and
  technique steps, in several languages.
- A trainer can edit any library exercise: the edit is saved as a private fork
  that shadows the original for them only, and never leaks to other trainers.
- Per-client prescriptions (sets, reps, weight, a note) that carry into every
  future plan, and are visible to that client only.
- Logged sets per session, and a "last time" recap the client can read but not
  write — the trainer records execution.

**Progress**
- Body metrics — weight, body fat, muscle mass, visceral fat, waist — entered by
  either side, with charts and deltas.
- Training metrics derived from what is already logged: weekly tonnage,
  consistency, streaks, per-exercise history.

**Onboarding**
- New trainers and clients get an interactive tour that runs on the real product
  against a demo world provisioned server-side and wiped when the tour ends.

## Stack

- **API** — NestJS 11, Drizzle ORM, PostgreSQL, Redis, Better Auth
  (email/password plus Google, Yandex and VK).
- **Web** — React 19, Vite, Tailwind v4, shadcn/ui, TanStack Query, react-i18next.
- **Shared** — zod schemas and types used by both sides.
- pnpm workspaces, TypeScript everywhere.

```
apps/api          NestJS backend (auth, scheduling, content, workspace, progress, onboarding)
apps/web          React PWA
packages/shared   zod schemas shared by both
```

The backend is timezone-agnostic: it stores and computes wall-clock in UTC, and
the frontend converts at the API boundary.

How the domain fits together — the modules, the calendar engine, the rules that
are not obvious from the code — is in [docs/architecture.md](docs/architecture.md).

## Quick start

Requires Node 22+, pnpm and Docker.

```bash
pnpm install
cp .env.example .env                          # defaults match the compose file
docker compose -f docker-compose.dev.yml up -d # postgres + redis

pnpm --filter @fitness/shared build
pnpm --filter @fitness/api db:migrate
pnpm --filter @fitness/api db:seed             # exercise library, see below
pnpm --filter @fitness/api db:seed:demo        # optional: a full demo world

pnpm dev                                       # api :3003, web :5173
```

With the demo world seeded, sign in as a trainer with
`coach@seed.aquafit` / `trainer1234`, or as a client with
`client@seed.aquafit` / `client1234`. The seed script prints all ten accounts,
each covering a different state — a client awaiting approval, one with an empty
package, a split partner with a pending cancellation, and so on.

Tests: `pnpm test` runs the API integration suite against a real Postgres
(it creates its own `_test` database) plus the frontend unit tests.

## Exercise data

The exercise dataset and its media are **not** part of this repository — only
the import script is. It expects the dataset from
[hasaneyldrm/exercises-dataset](https://github.com/hasaneyldrm/exercises-dataset)
next to the repo, copies the images and animations into `apps/api/static/`, and
loads the exercises into the database.

That dataset is published **for educational and non-commercial purposes only**,
and its media belongs to its respective copyright holders. Obtaining the rights
for whatever you do with it is your responsibility. Without it the app runs
fine — the library is simply empty, and trainers can add their own exercises.

## Notes for whoever runs this

- **The exercise media is 1.8 GB** of images and animations. The seed script
  copies it into `apps/api/static/`, which is gitignored and served by the API
  itself — it is not part of any build artifact, so a deployment has to put it
  on the server separately.
- **The server runs in UTC** and expects to. Do not set a `TZ` for it: weekday
  and minute-of-day values in the database are UTC wall-clock, and the frontend
  is what converts them for display.
- **OAuth providers turn themselves on** by having credentials present. An empty
  client id means the button does not appear on the login screen. Redirect URIs
  differ per provider — see `.env.example`.
- **Changing `BETTER_AUTH_SECRET` invalidates every session.** Everyone gets
  logged out; there is no migration path for signed cookies.
- **Cancellation windows, package sizes and weekly targets are per trainer**,
  set in the app. There is nothing global to configure and no pricing model —
  money is handled at the gym, the app only counts sessions.

## Status

This is a snapshot of a working product, published **as is**.

- It is **not actively maintained**. Issues and pull requests are not promised
  an answer.
- It is **not fully tested**. There is an integration suite covering the API
  paths (packages, cancellations, isolation between trainers, autoplanning,
  progress) and unit tests for the tour, but no automated UI coverage. Expect
  bugs, and do not run it in production unless you are prepared to own them.
- The UI ships Russian and English. Exercise names and technique come from the
  dataset per language; other languages need translations added.

## Licensing

Dual-licensed:

1. **[GNU AGPL-3.0](LICENSE)** — free for anything, including commercial use,
   as long as you comply with it. If you run a modified version as a network
   service, its users must be able to get the complete source.
2. **[Commercial license](COMMERCIAL-LICENSE.md)** — for using it without those
   obligations: closed-source deployments, embedding in a proprietary product,
   redistribution under your own terms. Write to **frost.by@gmail.com**.

In short: keep your code open and the AGPL covers you; keep it closed and you
need the commercial license.

By submitting a pull request you agree that your contribution may be licensed by
the copyright holder under either of the two, including commercially. You keep
authorship and stay credited in the commit history.

Copyright (C) 2026 Vladislav Romanovsky.
