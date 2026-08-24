import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildHarness, hoursFromNow, type Actor, type Harness } from './harness';

describe('exercise library & session plans', () => {
  let h: Harness;
  let trainerA: Actor;
  let trainerB: Actor;
  let shared: Actor; // one client linked to BOTH trainers

  beforeAll(async () => {
    h = await buildHarness();
  });
  afterAll(() => h.close());

  beforeEach(async () => {
    await h.reset();
    trainerA = await h.signupTrainer('Coach A');
    trainerB = await h.signupTrainer('Coach B');
    shared = await h.signupClient('Shared Client');
    await h.linkViaInvite(trainerA, shared);
    await h.linkViaInvite(trainerB, shared);
    await h.pool.query(
      `INSERT INTO exercise (id, name, muscle_group, base_sets, base_reps, base_weight_kg_x10)
       VALUES ('ex-global', 'Global Bench Press', 'chest', 3, 12, 400)`,
    );
  });

  async function makeBooking(trainer: Actor, clientIds: string[], hours = 48): Promise<string> {
    const res = await trainer.agent
      .post('/api/workspace/bookings')
      .send({ clientIds, startsAt: hoursFromNow(hours), durationMin: 60 });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  it('library: custom exercise, private fork of a global one', async () => {
    const custom = await trainerA.agent
      .post('/api/exercises')
      .send({ name: 'My Special Row', baseSets: 4, baseReps: 8, baseWeightKg: 50 });
    expect(custom.status).toBe(201);
    expect(custom.body.custom).toBe(true);

    // Editing the global exercise forks a private override and hides the original.
    const fork = await trainerA.agent
      .patch('/api/exercises/ex-global')
      .send({ name: 'Bench (my cue)' });
    expect(fork.status).toBe(200);
    expect(fork.body.isOverride).toBe(true);
    expect(fork.body.id).not.toBe('ex-global');

    const aList = await trainerA.agent.get('/api/exercises');
    const aIds = aList.body.items.map((row: { id: string }) => row.id);
    expect(aIds).not.toContain('ex-global');
    expect(aIds).toContain(fork.body.id);
    expect(aIds).toContain(custom.body.id);

    // `mine` drops the global library — at 1300 exercises that's the only way to
    // ask "did this trainer author anything of their own?".
    const mine = await trainerA.agent.get('/api/exercises?mine=true');
    const mineIds = mine.body.items.map((row: { id: string }) => row.id);
    expect(mineIds.sort()).toEqual([custom.body.id, fork.body.id].sort());
    expect((await trainerB.agent.get('/api/exercises?mine=true')).body.items).toHaveLength(0);

    // Trainer B still sees the pristine global and neither of A's privates.
    const bList = await trainerB.agent.get('/api/exercises');
    const bIds = bList.body.items.map((row: { id: string }) => row.id);
    expect(bIds).toContain('ex-global');
    expect(bIds).not.toContain(fork.body.id);
    expect(bIds).not.toContain(custom.body.id);
  });

  it('library paginates: disjoint pages, honest hasMore, offset respects filters', async () => {
    // 60 globals + the seeded one → 61 total: page 1 = 50 + hasMore, page 2 = 11.
    const values = Array.from({ length: 60 }, (_, index) => {
      const n = String(index).padStart(2, '0');
      return `('ex-pg-${n}', 'Paged Exercise ${n}', 'legs')`;
    }).join(',');
    await h.pool.query(
      `INSERT INTO exercise (id, name, muscle_group) VALUES ${values}`,
    );

    const first = await trainerA.agent.get('/api/exercises');
    expect(first.body.items).toHaveLength(50);
    expect(first.body.hasMore).toBe(true);

    const second = await trainerA.agent.get('/api/exercises?offset=50');
    expect(second.body.items).toHaveLength(11);
    expect(second.body.hasMore).toBe(false);

    const firstIds = new Set(first.body.items.map((row: { id: string }) => row.id));
    expect(second.body.items.every((row: { id: string }) => !firstIds.has(row.id))).toBe(true);

    // Offset works together with a search filter.
    const filtered = await trainerA.agent.get('/api/exercises?q=Paged&offset=50');
    expect(filtered.body.items).toHaveLength(10);
    expect(filtered.body.hasMore).toBe(false);
  });

  it('facets expose the dataset body-part → target hierarchy', async () => {
    await h.pool.query(
      `INSERT INTO exercise (id, name, body_part, target, equipment) VALUES
       ('ex-f1', 'Bench', 'chest', 'pectorals', 'barbell'),
       ('ex-f2', 'Curl', 'upper arms', 'biceps', 'dumbbell')`,
    );
    const facets = (await trainerA.agent.get('/api/exercises/facets')).body;
    expect(facets.bodyParts).toEqual(expect.arrayContaining(['chest', 'upper arms']));
    expect(facets.targetsByBodyPart.chest).toContain('pectorals');
    expect(facets.targetsByBodyPart.chest).not.toContain('biceps');
    expect(facets.targetsByBodyPart['upper arms']).toContain('biceps');
  });

  it('search matches localized names as well as canonical ones', async () => {
    await h.pool.query(
      `INSERT INTO exercise (id, name, name_i18n) VALUES ('ex-ru', 'barbell bench press', '{"ru": "Жим штанги лёжа"}')`,
    );

    // Russian query hits the ru name; the list resolves it for display.
    const ru = await trainerA.agent.get(`/api/exercises?q=${encodeURIComponent('жим')}`);
    expect(ru.body.items.map((row: { id: string }) => row.id)).toContain('ex-ru');
    expect(
      ru.body.items.find((row: { id: string }) => row.id === 'ex-ru').name,
    ).toBe('Жим штанги лёжа');

    // Canonical (English) query still works too.
    const en = await trainerA.agent.get('/api/exercises?q=barbell');
    expect(en.body.items.map((row: { id: string }) => row.id)).toContain('ex-ru');

    // No match → empty page.
    const none = await trainerA.agent.get('/api/exercises?q=zzz-nothing');
    expect(none.body.items).toEqual([]);
    expect(none.body.hasMore).toBe(false);
  });

  it('plan CRUD: add, reorder, rest, delete, group comment', async () => {
    const bookingId = await makeBooking(trainerA, [shared.id]);
    expect(
      (await trainerA.agent.post(`/api/plans/${bookingId}/items`).send({ exerciseId: 'ex-global' }))
        .status,
    ).toBe(204);
    const custom = await trainerA.agent.post('/api/exercises').send({ name: 'Row' });
    await trainerA.agent.post(`/api/plans/${bookingId}/items`).send({ exerciseId: custom.body.id });

    let plan = await trainerA.agent.get(`/api/plans/${bookingId}`);
    expect(plan.body.items).toHaveLength(2);
    expect(plan.body.editable).toBe(true);
    const [first, second] = plan.body.items;

    await trainerA.agent
      .put(`/api/plans/${bookingId}/reorder`)
      .send({ itemIds: [second.id, first.id] });
    await trainerA.agent.patch(`/api/plans/items/${first.id}`).send({ restSec: 45 });
    plan = await trainerA.agent.get(`/api/plans/${bookingId}`);
    expect(plan.body.items[0].id).toBe(second.id);
    expect(plan.body.items[1].restSec).toBe(45);

    await trainerA.agent.delete(`/api/plans/items/${second.id}`);
    plan = await trainerA.agent.get(`/api/plans/${bookingId}`);
    expect(plan.body.items).toHaveLength(1);

    await trainerA.agent
      .patch(`/api/plans/${bookingId}/group-comment`)
      .send({ comment: 'Circuit x8, everyone done' });
    plan = await trainerA.agent.get(`/api/plans/${bookingId}`);
    expect(plan.body.groupComment).toBe('Circuit x8, everyone done');
  });

  it('adaptations are per-trainer for a shared client (no cross-trainer leak/overwrite)', async () => {
    const bookingA = await makeBooking(trainerA, [shared.id], 48);
    const bookingB = await makeBooking(trainerB, [shared.id], 72);
    await trainerA.agent.post(`/api/plans/${bookingA}/items`).send({ exerciseId: 'ex-global' });
    await trainerB.agent.post(`/api/plans/${bookingB}/items`).send({ exerciseId: 'ex-global' });
    const itemA = (await trainerA.agent.get(`/api/plans/${bookingA}`)).body.items[0].id as string;
    const itemB = (await trainerB.agent.get(`/api/plans/${bookingB}`)).body.items[0].id as string;

    await trainerA.agent
      .put(`/api/plans/items/${itemA}/adaptation`)
      .send({ clientId: shared.id, sets: 5, reps: 5, weightKg: 80, note: 'A private note' });
    await trainerB.agent
      .put(`/api/plans/items/${itemB}/adaptation`)
      .send({ clientId: shared.id, sets: 2, reps: 20, weightKg: 20, note: 'B private note' });

    const planA = (await trainerA.agent.get(`/api/plans/${bookingA}`)).body;
    expect(planA.items[0].adaptations).toHaveLength(1);
    expect(planA.items[0].adaptations[0]).toMatchObject({ sets: 5, reps: 5, weightKg: 80, note: 'A private note' });

    const planB = (await trainerB.agent.get(`/api/plans/${bookingB}`)).body;
    expect(planB.items[0].adaptations).toHaveLength(1);
    expect(planB.items[0].adaptations[0]).toMatchObject({ sets: 2, reps: 20, weightKg: 20, note: 'B private note' });

    // Reset by A removes only A's adaptation.
    await trainerA.agent.delete(`/api/plans/items/${itemA}/adaptation/${shared.id}`);
    expect((await trainerA.agent.get(`/api/plans/${bookingA}`)).body.items[0].adaptations).toEqual([]);
    expect((await trainerB.agent.get(`/api/plans/${bookingB}`)).body.items[0].adaptations).toHaveLength(1);

    // Adaptation equal to the exercise base deletes the override row.
    await trainerB.agent
      .put(`/api/plans/items/${itemB}/adaptation`)
      .send({ clientId: shared.id, sets: 3, reps: 12, weightKg: 40, note: null });
    expect((await trainerB.agent.get(`/api/plans/${bookingB}`)).body.items[0].adaptations).toEqual([]);
  });

  it('adaptation and facts require the client to be a participant of the booking', async () => {
    const stranger = await h.signupClient('Stranger');
    await h.linkViaInvite(trainerA, stranger);
    const bookingId = await makeBooking(trainerA, [shared.id]);
    await trainerA.agent.post(`/api/plans/${bookingId}/items`).send({ exerciseId: 'ex-global' });
    const itemId = (await trainerA.agent.get(`/api/plans/${bookingId}`)).body.items[0].id as string;

    expect(
      (
        await trainerA.agent
          .put(`/api/plans/items/${itemId}/adaptation`)
          .send({ clientId: stranger.id, sets: 5, reps: 5, weightKg: 80, note: null })
      ).status,
    ).toBe(404);
    expect(
      (
        await trainerA.agent
          .post(`/api/plans/items/${itemId}/facts`)
          .send({ clientId: stranger.id, setIndex: 0, weightKg: 60, reps: 10 })
      ).status,
    ).toBe(404);
  });

  it('split plan: a client participant sees only their own facts and adaptations', async () => {
    const second = await h.signupClient('Second Client');
    await h.linkViaInvite(trainerA, second);
    const bookingId = await makeBooking(trainerA, [shared.id, second.id]);
    await trainerA.agent.post(`/api/plans/${bookingId}/items`).send({ exerciseId: 'ex-global' });
    const itemId = (await trainerA.agent.get(`/api/plans/${bookingId}`)).body.items[0].id as string;

    for (const [client, weight] of [
      [shared, 60],
      [second, 40],
    ] as const) {
      await trainerA.agent
        .put(`/api/plans/items/${itemId}/adaptation`)
        .send({ clientId: client.id, sets: 4, reps: 10, weightKg: weight, note: `note ${client.name}` });
      await trainerA.agent
        .post(`/api/plans/items/${itemId}/facts`)
        .send({ clientId: client.id, setIndex: 0, weightKg: weight, reps: 10 });
    }

    const trainerView = (await trainerA.agent.get(`/api/plans/${bookingId}`)).body;
    expect(trainerView.items[0].adaptations).toHaveLength(2);
    expect(trainerView.items[0].facts).toHaveLength(2);

    const clientView = (await shared.agent.get(`/api/plans/${bookingId}`)).body;
    expect(clientView.editable).toBe(false);
    expect(clientView.items[0].adaptations).toHaveLength(1);
    expect(clientView.items[0].adaptations[0].clientId).toBe(shared.id);
    expect(clientView.items[0].facts).toHaveLength(1);
    expect(clientView.items[0].facts[0].clientId).toBe(shared.id);
  });

  it('facts upsert per set and feed exercise progress for trainer and client', async () => {
    const bookingId = await makeBooking(trainerA, [shared.id]);
    await trainerA.agent.post(`/api/plans/${bookingId}/items`).send({ exerciseId: 'ex-global' });
    const itemId = (await trainerA.agent.get(`/api/plans/${bookingId}`)).body.items[0].id as string;

    await trainerA.agent
      .post(`/api/plans/items/${itemId}/facts`)
      .send({ clientId: shared.id, setIndex: 0, weightKg: 60, reps: 10 });
    // Same set index again → upsert, not a duplicate.
    await trainerA.agent
      .post(`/api/plans/items/${itemId}/facts`)
      .send({ clientId: shared.id, setIndex: 0, weightKg: 62.5, reps: 8 });
    await trainerA.agent
      .post(`/api/plans/items/${itemId}/facts`)
      .send({ clientId: shared.id, setIndex: 1, weightKg: 65, reps: 6 });

    const plan = (await trainerA.agent.get(`/api/plans/${bookingId}`)).body;
    expect(plan.items[0].facts).toHaveLength(2);
    expect(plan.items[0].facts.find((f: { setIndex: number }) => f.setIndex === 0).weightKg).toBe(62.5);

    const trainerProgress = await trainerA.agent.get(
      `/api/exercises/progress?clientId=${shared.id}&exerciseId=ex-global`,
    );
    expect(trainerProgress.body).toHaveLength(1);
    expect(trainerProgress.body[0].topWeightKg).toBe(65);

    const own = await shared.agent.get('/api/me/exercise-progress?exerciseId=ex-global');
    expect(own.status).toBe(200);
    expect(own.body).toHaveLength(1);
    expect(own.body[0].topWeightKg).toBe(65);
  });

  it('plan exposes self-cancel state to the client participant', async () => {
    const bookingId = await makeBooking(trainerA, [shared.id], 48);

    const clientPlan = await shared.agent.get(`/api/plans/${bookingId}`);
    expect(clientPlan.body.cancelable).toBe(true);
    expect(clientPlan.body.canceling).toBe(false);

    // The trainer's own view never offers the client-cancel affordance.
    const trainerPlan = await trainerA.agent.get(`/api/plans/${bookingId}`);
    expect(trainerPlan.body.cancelable).toBe(false);

    // A pending out-of-window cancel request flips the plan to `canceling`.
    await h.pool.query(
      `UPDATE booking SET starts_at = now() + interval '2 hour', ends_at = now() + interval '3 hour' WHERE id = $1`,
      [bookingId],
    );
    await shared.agent.post(`/api/me/bookings/${bookingId}/cancel`);
    const pendingPlan = await shared.agent.get(`/api/plans/${bookingId}`);
    expect(pendingPlan.body.canceling).toBe(true);
    expect(pendingPlan.body.cancelable).toBe(false);

    // Past sessions are not cancelable.
    await h.pool.query(
      `UPDATE booking SET starts_at = now() - interval '2 day', ends_at = now() - interval '2 day' + interval '1 hour' WHERE id = $1`,
      [bookingId],
    );
    const pastPlan = await shared.agent.get(`/api/plans/${bookingId}`);
    expect(pastPlan.body.cancelable).toBe(false);
  });

  it('client keeps the latest past session open, older ones close', async () => {
    const older = await makeBooking(trainerA, [shared.id]);
    const latest = await makeBooking(trainerA, [shared.id], 72);
    await h.pool.query(
      `UPDATE booking SET starts_at = now() - interval '9 day', ends_at = now() - interval '9 day' + interval '1 hour' WHERE id = $1`,
      [older],
    );
    await h.pool.query(
      `UPDATE booking SET starts_at = now() - interval '2 day', ends_at = now() - interval '2 day' + interval '1 hour' WHERE id = $1`,
      [latest],
    );

    // The freshest workout stays readable so the client can repeat it between
    // sessions; everything before it is closed so the program can't be carried off.
    expect((await shared.agent.get(`/api/plans/${latest}`)).body.latestPast).toBe(true);
    expect((await shared.agent.get(`/api/plans/${older}`)).body.latestPast).toBe(false);

    // Per trainer, not globally: another trainer's newer session doesn't close this one.
    const atB = await makeBooking(trainerB, [shared.id]);
    await h.pool.query(
      `UPDATE booking SET starts_at = now() - interval '1 day', ends_at = now() - interval '1 day' + interval '1 hour' WHERE id = $1`,
      [atB],
    );
    expect((await shared.agent.get(`/api/plans/${latest}`)).body.latestPast).toBe(true);
    expect((await shared.agent.get(`/api/plans/${atB}`)).body.latestPast).toBe(true);

    // It's a client-side notion — the owning trainer edits any of them anyway.
    expect((await trainerA.agent.get(`/api/plans/${older}`)).body.editable).toBe(true);
  });

  it('group of 3+ flags isGroup', async () => {
    const c2 = await h.signupClient('C2');
    const c3 = await h.signupClient('C3');
    await h.linkViaInvite(trainerA, c2);
    await h.linkViaInvite(trainerA, c3);
    const bookingId = await makeBooking(trainerA, [shared.id, c2.id, c3.id]);
    const plan = (await trainerA.agent.get(`/api/plans/${bookingId}`)).body;
    expect(plan.isGroup).toBe(true);
    expect(plan.participants).toHaveLength(3);
  });
});
