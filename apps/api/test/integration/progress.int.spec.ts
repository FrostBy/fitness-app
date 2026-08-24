import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildHarness, type Actor, type Harness } from './harness';

describe('progress & body measurements', () => {
  let h: Harness;
  let trainer: Actor;
  let client: Actor;

  beforeAll(async () => {
    h = await buildHarness();
  });
  afterAll(() => h.close());

  beforeEach(async () => {
    await h.reset();
    trainer = await h.signupTrainer();
    client = await h.signupClient();
    await h.linkViaInvite(trainer, client, { planPerWeek: 2 });
  });

  it('both roles add measurements; series are typed with latest and delta', async () => {
    await client.agent
      .post('/api/me/measurements')
      .send({ type: 'weight', value: 82, measuredAt: '2026-07-01' });
    await trainer.agent
      .post(`/api/workspace/clients/${client.id}/measurements`)
      .send({ type: 'weight', value: 79.4, measuredAt: '2026-07-15' });
    await trainer.agent
      .post(`/api/workspace/clients/${client.id}/measurements`)
      .send({ type: 'body_fat_pct', value: 21.5, measuredAt: '2026-07-15' });

    const progress = await client.agent.get('/api/me/progress');
    const weight = progress.body.body.find((s: { type: string }) => s.type === 'weight');
    expect(weight.points).toHaveLength(2);
    expect(weight.latest).toBe(79.4);
    expect(weight.delta).toBeCloseTo(-2.6, 5);
    const fat = progress.body.body.find((s: { type: string }) => s.type === 'body_fat_pct');
    expect(fat.latest).toBe(21.5);

    // The trainer sees the same body series through their scoped endpoint.
    const trainerView = await trainer.agent.get(`/api/workspace/clients/${client.id}/progress`);
    expect(trainerView.body.body).toHaveLength(2);
  });

  it('deletion: author-scoped for trainers, owner-scoped for the client', async () => {
    const byClient = await client.agent
      .post('/api/me/measurements')
      .send({ type: 'weight', value: 82, measuredAt: '2026-07-01' });
    const byTrainer = await trainer.agent
      .post(`/api/workspace/clients/${client.id}/measurements`)
      .send({ type: 'weight', value: 81, measuredAt: '2026-07-08' });

    // Trainer cannot delete the client's own entry…
    expect(
      (
        await trainer.agent.delete(
          `/api/workspace/clients/${client.id}/measurements/${byClient.body.id}`,
        )
      ).status,
    ).toBe(404);
    // …but deletes their own; the client can delete anything of theirs.
    expect(
      (
        await trainer.agent.delete(
          `/api/workspace/clients/${client.id}/measurements/${byTrainer.body.id}`,
        )
      ).status,
    ).toBe(204);
    expect((await client.agent.delete(`/api/me/measurements/${byClient.body.id}`)).status).toBe(
      204,
    );
    expect((await client.agent.get('/api/me/progress')).body.body).toEqual([]);
  });

  it('weekly tonnage and consistency are derived from logged facts and sessions', async () => {
    await h.pool.query(
      `INSERT INTO exercise (id, name, base_sets, base_reps) VALUES ('ex-g', 'Deadlift', 3, 10)`,
    );
    // A session 2 hours ago (same week) with two logged sets: 60kg×10 + 40kg×10 = 1000kg.
    await h.pool.query(
      `INSERT INTO booking (id, trainer_id, starts_at, ends_at)
       VALUES ('b-done', $1, now() - interval '2 hour', now() - interval '1 hour')`,
      [trainer.id],
    );
    await h.pool.query(
      `INSERT INTO booking_participant (id, booking_id, client_id) VALUES ('bp-done', 'b-done', $1)`,
      [client.id],
    );
    await h.pool.query(
      `INSERT INTO session_plan_item (id, booking_id, exercise_id, position)
       VALUES ('spi-done', 'b-done', 'ex-g', 0)`,
    );
    await h.pool.query(
      `INSERT INTO set_fact (id, plan_item_id, client_id, set_index, weight_kg_x10, reps)
       VALUES ('sf-1', 'spi-done', $1, 0, 600, 10), ('sf-2', 'spi-done', $1, 1, 400, 10)`,
      [client.id],
    );

    const progress = (await client.agent.get('/api/me/progress')).body;
    expect(progress.weeklyVolume).toHaveLength(1);
    expect(progress.weeklyVolume[0].tonnageKg).toBe(1000);
    expect(progress.consistency).toMatchObject({
      sessionsThisWeek: 1,
      planPerWeek: 2,
      doneLast4Weeks: 1,
      streakWeeks: 1,
    });

    // Per-exercise history for both roles.
    const own = await client.agent.get('/api/me/exercise-progress?exerciseId=ex-g');
    expect(own.body[0].topWeightKg).toBe(60);
    const coach = await trainer.agent.get(
      `/api/exercises/progress?clientId=${client.id}&exerciseId=ex-g`,
    );
    expect(coach.body[0].topWeightKg).toBe(60);
  });
});
