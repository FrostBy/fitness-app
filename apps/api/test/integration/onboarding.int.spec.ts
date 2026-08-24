import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildHarness, type Harness } from './harness';

describe('onboarding tours', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await buildHarness();
  });
  afterAll(() => h.close());

  beforeEach(async () => {
    await h.reset();
    // The demo world builds its plans on the global library.
    await h.pool.query(
      `INSERT INTO exercise (id, name, muscle_group, base_sets, base_reps, base_weight_kg_x10)
       VALUES ('ex-a', 'Alpha Press', 'chest', 3, 12, 400),
              ('ex-b', 'Beta Row', 'back', 3, 12, 300)`,
    );
  });

  async function count(table: string, where: string, params: unknown[] = []): Promise<number> {
    const { rows } = await h.pool.query<{ n: string }>(
      `SELECT count(*)::int AS n FROM ${table} WHERE ${where}`,
      params,
    );
    return Number(rows[0].n);
  }

  it('signup queues the tour for the role that was chosen', async () => {
    const trainer = await h.signupTrainer();
    const client = await h.signupClient();

    expect((await trainer.agent.get('/api/onboarding/state?flow=trainer')).body.state).toMatchObject({
      flow: 'trainer',
      step: null,
      started: false,
    });
    // A trainer has no client tour queued until they accept an invite.
    expect((await trainer.agent.get('/api/onboarding/state?flow=client')).body.state).toBeNull();
    expect((await client.agent.get('/api/onboarding/state?flow=client')).body.state).toMatchObject({
      started: false,
    });
  });

  it('accepting an invite queues the client tour for a trainer turned client', async () => {
    const coach = await h.signupTrainer('Coach');
    const other = await h.signupTrainer('Other Coach');
    await h.linkViaInvite(coach, other, { approve: false });

    expect((await other.agent.get('/api/onboarding/state?flow=client')).body.state).toMatchObject({
      flow: 'client',
      started: false,
    });
  });

  it('trainer start builds two demo clients: one to approve, one with history', async () => {
    const trainer = await h.signupTrainer();
    const started = await trainer.agent.post('/api/onboarding/start').send({ flow: 'trainer' });
    expect(started.status).toBe(201);
    expect(started.body.state.started).toBe(true);

    const clients = (await trainer.agent.get('/api/workspace/clients')).body as {
      status: string;
      packRemaining: number;
    }[];
    expect(clients).toHaveLength(2);
    expect(clients.filter((c) => c.status === 'new')).toHaveLength(1);
    expect(clients.filter((c) => c.status === 'active')).toHaveLength(1);

    // The history has to be real: the progress screen and the cancel-request
    // screen are both steps of the tour, and both die on empty data.
    const active = (await trainer.agent.get('/api/workspace/clients')).body.find(
      (c: { status: string }) => c.status === 'active',
    );
    const progress = (await trainer.agent.get(`/api/workspace/clients/${active.clientId}/progress`))
      .body;
    expect(progress.weeklyVolume.length).toBeGreaterThanOrEqual(2);
    expect(progress.body[0].points.length).toBeGreaterThanOrEqual(2);
    expect((await trainer.agent.get('/api/workspace/cancel-requests')).body).toHaveLength(1);
  });

  it('client start builds a demo trainer with an adapted upcoming session', async () => {
    const client = await h.signupClient();
    await client.agent.post('/api/onboarding/start').send({ flow: 'client' });

    const trainers = (await client.agent.get('/api/me/trainers')).body as { packRemaining: number }[];
    expect(trainers).toHaveLength(1);
    expect(trainers[0].packRemaining).toBe(5);

    const from = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const to = new Date(Date.now() + 30 * 86_400_000).toISOString();
    const bookings = (await client.agent.get(`/api/me/bookings?from=${from}&to=${to}`))
      .body as { id: string; startsAt: string }[];
    expect(bookings).toHaveLength(3);

    const upcoming = bookings.find((b) => new Date(b.startsAt).getTime() > Date.now())!;
    const plan = (await client.agent.get(`/api/plans/${upcoming.id}`)).body;
    expect(plan.items.length).toBeGreaterThan(0);
    // The whole point of the plan step: the intake wasn't filled in for nothing.
    expect(plan.items[0].adaptations[0].note).toContain('Колено');
  });

  it('start is idempotent — a reload mid-tour does not build a second world', async () => {
    const trainer = await h.signupTrainer();
    await trainer.agent.post('/api/onboarding/start').send({ flow: 'trainer' });
    await trainer.agent.post('/api/onboarding/start').send({ flow: 'trainer' });

    expect((await trainer.agent.get('/api/workspace/clients')).body).toHaveLength(2);
    expect(await count('"user"', 'demo_owner_id = $1', [trainer.id])).toBe(2);
  });

  it('demo people are invisible to everyone else and cannot be signed in as', async () => {
    const mine = await h.signupTrainer('Mine');
    const stranger = await h.signupTrainer('Stranger');
    await mine.agent.post('/api/onboarding/start').send({ flow: 'trainer' });

    expect((await stranger.agent.get('/api/workspace/clients')).body).toHaveLength(0);

    const { rows } = await h.pool.query<{ id: string; email: string }>(
      `SELECT id, email FROM "user" WHERE demo_owner_id = $1`,
      [mine.id],
    );
    expect(rows.every((row) => row.email.endsWith('@demo.aquafit'))).toBe(true);
    // No credentials row → the demo identity is not an account anyone can enter.
    expect(
      await count('account', 'user_id = ANY($1)', [rows.map((row) => row.id)]),
    ).toBe(0);
  });

  it('step pointer survives and finish wipes the world without orphans', async () => {
    const trainer = await h.signupTrainer();
    await trainer.agent.post('/api/onboarding/start').send({ flow: 'trainer' });
    await trainer.agent.patch('/api/onboarding/step').send({ flow: 'trainer', step: 'plan' });

    expect((await trainer.agent.get('/api/onboarding/state?flow=trainer')).body.state.step).toBe('plan');

    expect(await count('booking', 'trainer_id = $1', [trainer.id])).toBeGreaterThan(0);

    const finish = await trainer.agent.post('/api/onboarding/finish').send({ flow: 'trainer' });
    expect(finish.status).toBe(204);

    expect(await count('"user"', 'demo_owner_id = $1', [trainer.id])).toBe(0);
    expect(await count('trainer_client', 'trainer_id = $1', [trainer.id])).toBe(0);
    expect(await count('booking', 'trainer_id = $1', [trainer.id])).toBe(0);
    expect(await count('cancel_request', 'trainer_id = $1', [trainer.id])).toBe(0);
    expect(await count('event', 'user_id = $1', [trainer.id])).toBe(0);
    expect(await count('set_fact', 'true')).toBe(0);
    expect(await count('measurement', 'true')).toBe(0);
    // Tour over: the state endpoint stops answering, the app is just the app.
    expect((await trainer.agent.get('/api/onboarding/state?flow=trainer')).body.state).toBeNull();
  });

  it("the wipe keeps what the person actually made: hours, gyms, own exercise", async () => {
    const trainer = await h.signupTrainer();
    await trainer.agent.post('/api/onboarding/start').send({ flow: 'trainer' });

    await trainer.agent
      .put('/api/workspace/work-hours')
      .send({ scope: 'template', slots: [{ weekday: 0, startMin: 600, endMin: 1200 }] });
    await trainer.agent.post('/api/workspace/gyms').send({ name: 'My Gym' });
    await trainer.agent.post('/api/exercises').send({ name: 'My Own Move' });

    await trainer.agent.post('/api/onboarding/finish').send({ flow: 'trainer' });

    const hours = (await trainer.agent.get('/api/workspace/work-hours?weekStart=2026-07-27')).body;
    expect(hours.template).toHaveLength(1);
    expect((await trainer.agent.get('/api/workspace/gyms')).body).toHaveLength(1);
    expect(
      (await trainer.agent.get('/api/exercises?q=Own')).body.items.map((e: { name: string }) => e.name),
    ).toContain('My Own Move');
  });

  it("client's own availability and weight entry survive the wipe", async () => {
    const client = await h.signupClient();
    await client.agent.post('/api/onboarding/start').send({ flow: 'client' });

    await client.agent
      .put('/api/me/availability')
      .send({ scope: 'template', slots: [{ weekday: 1, startMin: 1020, endMin: 1260 }] });
    await client.agent
      .post('/api/me/measurements')
      .send({ type: 'weight', value: 80.5, measuredAt: '2026-07-20' });

    await client.agent.post('/api/onboarding/finish').send({ flow: 'client' });

    expect((await client.agent.get('/api/me/trainers')).body).toHaveLength(0);
    const availability = (await client.agent.get('/api/me/availability?weekStart=2026-07-27')).body;
    expect(availability.template).toHaveLength(1);
    const progress = (await client.agent.get('/api/me/progress')).body;
    expect(progress.body.find((s: { type: string }) => s.type === 'weight').latest).toBe(80.5);
  });

  it('restart is the way back in for accounts that predate the feature', async () => {
    const trainer = await h.signupTrainer();
    await trainer.agent.post('/api/onboarding/start').send({ flow: 'trainer' });
    await trainer.agent.post('/api/onboarding/finish').send({ flow: 'trainer' });

    const again = await trainer.agent.post('/api/onboarding/restart').send({ flow: 'trainer' });
    expect(again.body.state.started).toBe(true);
    expect(again.body.state.step).toBeNull();
    expect(await count('"user"', 'demo_owner_id = $1', [trainer.id])).toBe(2);
  });
});
