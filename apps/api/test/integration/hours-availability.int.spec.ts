import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildHarness, hoursFromNow, weekStartIso, type Actor, type Harness } from './harness';

const WEEKDAYS = [0, 1, 2, 3, 4].map((weekday) => ({ weekday, startMin: 480, endMin: 1200 }));

describe('trainer work hours & client availability', () => {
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
    await h.linkViaInvite(trainer, client);
  });

  it('work hours: template + per-week override + reset, invalid weekStart → 400', async () => {
    await trainer.agent
      .put('/api/workspace/work-hours')
      .send({ scope: 'template', slots: WEEKDAYS });
    let res = await trainer.agent.get(`/api/workspace/work-hours?weekStart=${weekStartIso(1)}`);
    expect(res.body.template).toHaveLength(5);
    expect(res.body.override).toBeNull();
    expect(res.body.effective).toHaveLength(5);

    const weekSlots = [{ weekday: 2, startMin: 600, endMin: 900 }];
    await trainer.agent
      .put('/api/workspace/work-hours')
      .send({ scope: weekStartIso(1), slots: weekSlots });
    res = await trainer.agent.get(`/api/workspace/work-hours?weekStart=${weekStartIso(1)}`);
    expect(res.body.override).toEqual(weekSlots);
    expect(res.body.effective).toEqual(weekSlots);
    // Other weeks stay on the template.
    res = await trainer.agent.get(`/api/workspace/work-hours?weekStart=${weekStartIso(2)}`);
    expect(res.body.override).toBeNull();

    await trainer.agent.delete(`/api/workspace/work-hours/override/${weekStartIso(1)}`);
    res = await trainer.agent.get(`/api/workspace/work-hours?weekStart=${weekStartIso(1)}`);
    expect(res.body.override).toBeNull();
    expect(res.body.effective).toHaveLength(5);

    expect(
      (await trainer.agent.delete('/api/workspace/work-hours/override/not-a-date')).status,
    ).toBe(400);
    expect((await trainer.agent.get('/api/workspace/work-hours?weekStart=garbage')).status).toBe(
      400,
    );
  });

  it('availability mirrors the same template/override model for the client', async () => {
    await client.agent.put('/api/me/availability').send({ scope: 'template', slots: WEEKDAYS });
    let res = await client.agent.get(`/api/me/availability?weekStart=${weekStartIso(1)}`);
    expect(res.body.effective).toHaveLength(5);

    await client.agent
      .put('/api/me/availability')
      .send({ scope: weekStartIso(1), slots: [{ weekday: 0, startMin: 480, endMin: 600 }] });
    res = await client.agent.get(`/api/me/availability?weekStart=${weekStartIso(1)}`);
    expect(res.body.override).toHaveLength(1);
    expect(res.body.effective).toHaveLength(1);

    await client.agent.delete(`/api/me/availability/override/${weekStartIso(1)}`);
    res = await client.agent.get(`/api/me/availability?weekStart=${weekStartIso(1)}`);
    expect(res.body.override).toBeNull();

    expect((await client.agent.delete('/api/me/availability/override/zzz')).status).toBe(400);

    // The trainer reads the linked client's recurring availability.
    const seen = await trainer.agent.get(`/api/workspace/clients/${client.id}/availability`);
    expect(seen.body.slots).toHaveLength(5);
  });

  it('first-time availability marking notifies the trainers (once)', async () => {
    await client.agent.put('/api/me/availability').send({ scope: 'template', slots: WEEKDAYS });
    let marked = (await trainer.agent.get('/api/me/events')).body.filter(
      (e: { kind: string }) => e.kind === 'availability_marked',
    );
    expect(marked).toHaveLength(1);

    // Editing an already-marked availability does not fire it again.
    await client.agent
      .put('/api/me/availability')
      .send({ scope: 'template', slots: WEEKDAYS.slice(0, 2) });
    marked = (await trainer.agent.get('/api/me/events')).body.filter(
      (e: { kind: string }) => e.kind === 'availability_marked',
    );
    expect(marked).toHaveLength(1);
  });

  it('impact dry-run lists sessions a narrowing would drop, without saving anything', async () => {
    // Full-week availability so the +48h booking fits regardless of run time.
    const FULL_WEEK = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      weekday,
      startMin: 0,
      endMin: 1440,
    }));
    await client.agent.put('/api/me/availability').send({ scope: 'template', slots: FULL_WEEK });
    const created = await trainer.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [client.id], startsAt: hoursFromNow(48), durationMin: 60 });
    expect(created.status).toBe(201);

    // Wiping availability would drop the session…
    const impact = await client.agent
      .post('/api/me/availability/impact')
      .send({ scope: 'template', slots: [] });
    expect(impact.status).toBe(201);
    expect(impact.body.dropped).toHaveLength(1);
    expect(impact.body.dropped[0].bookingId).toBe(created.body.id);
    expect(impact.body.dropped[0].trainerName).toBeTruthy();

    // …but the dry-run itself changed nothing: availability intact, no events.
    const current = await client.agent.get(`/api/me/availability?weekStart=${weekStartIso(1)}`);
    expect(current.body.template).toHaveLength(7);
    const kinds = (await trainer.agent.get('/api/me/events')).body.map(
      (e: { kind: string }) => e.kind,
    );
    expect(kinds).not.toContain('availability_narrowed');

    // A candidate that still fits reports no drops.
    const fits = await client.agent
      .post('/api/me/availability/impact')
      .send({ scope: 'template', slots: FULL_WEEK });
    expect(fits.body.dropped).toEqual([]);
  });

  it('narrowing availability under upcoming bookings notifies the trainer with a count', async () => {
    await client.agent.put('/api/me/availability').send({ scope: 'template', slots: WEEKDAYS });
    for (const hours of [48, 72]) {
      const created = await trainer.agent
        .post('/api/workspace/bookings')
        .send({ clientIds: [client.id], startsAt: hoursFromNow(hours), durationMin: 60 });
      expect(created.status).toBe(201);
    }

    // Wipe the availability → both bookings no longer fit.
    await client.agent.put('/api/me/availability').send({ scope: 'template', slots: [] });

    const narrowed = (await trainer.agent.get('/api/me/events')).body.filter(
      (e: { kind: string }) => e.kind === 'availability_narrowed',
    );
    expect(narrowed).toHaveLength(1); // one aggregated event, not one per booking
    expect(narrowed[0].payload.count).toBe(2);

    const mine = await client.agent.get(
      `/api/me/bookings?from=${hoursFromNow(0)}&to=${hoursFromNow(96)}`,
    );
    expect(mine.body.every((b: { outsideAvailability: boolean }) => b.outsideAvailability)).toBe(
      true,
    );
  });
});
