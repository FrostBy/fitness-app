import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildHarness, hoursFromNow, weekStartIso, type Actor, type Harness } from './harness';

const ALL_WEEK = [0, 1, 2, 3, 4].map((weekday) => ({ weekday, startMin: 480, endMin: 1200 }));

describe('draft autoplan & suggestions', () => {
  let h: Harness;
  let trainer: Actor;
  let client: Actor;
  const nextWeek = () => weekStartIso(1);

  beforeAll(async () => {
    h = await buildHarness();
  });
  afterAll(() => h.close());

  beforeEach(async () => {
    await h.reset();
    trainer = await h.signupTrainer();
    client = await h.signupClient();
    await h.linkViaInvite(trainer, client, { planPerWeek: 2, packSize: 8 });
    await trainer.agent
      .put('/api/workspace/work-hours')
      .send({ scope: 'template', slots: ALL_WEEK });
  });

  const draftRange = () => {
    const from = new Date(`${nextWeek()}T00:00:00`).toISOString();
    const to = new Date(new Date(`${nextWeek()}T00:00:00`).getTime() + 7 * 86_400_000).toISOString();
    return `from=${from}&to=${to}`;
  };

  it('plans the week into drafts, confirm debits and notifies, reset wipes', async () => {
    await client.agent
      .put('/api/me/availability')
      .send({ scope: 'template', slots: ALL_WEEK.slice(0, 3) });

    const plan = await trainer.agent
      .post('/api/workspace/plan-week')
      .send({ weekStart: nextWeek() });
    expect(plan.status).toBe(201);
    expect(plan.body.placed).toBe(2);
    expect(plan.body.unplaced).toEqual([]);

    const summary = await trainer.agent.get(`/api/workspace/drafts/summary?${draftRange()}`);
    expect(summary.body.draftCount).toBe(2);

    const preview = await trainer.agent.get(`/api/workspace/drafts/preview?${draftRange()}`);
    expect(preview.body).toHaveLength(1);
    expect(preview.body[0].slots).toHaveLength(2);

    // Drafts are invisible to the client and do not debit yet.
    const before = await client.agent.get(
      `/api/me/bookings?from=${hoursFromNow(0)}&to=${hoursFromNow(24 * 21)}`,
    );
    expect(before.body).toEqual([]);

    await trainer.agent.post('/api/workspace/drafts/confirm').send({ weekStart: nextWeek() });

    const after = await client.agent.get(
      `/api/me/bookings?from=${hoursFromNow(0)}&to=${hoursFromNow(24 * 21)}`,
    );
    expect(after.body).toHaveLength(2);
    const clients = await trainer.agent.get('/api/workspace/clients');
    expect(clients.body[0].packRemaining).toBe(6);
    const kinds = (await client.agent.get('/api/me/events')).body.map(
      (e: { kind: string }) => e.kind,
    );
    expect(kinds).toContain('schedule_sent');

    // A second plan-week run tops nothing up (plan already met), reset only kills drafts.
    const again = await trainer.agent
      .post('/api/workspace/plan-week')
      .send({ weekStart: nextWeek() });
    expect(again.body.placed).toBe(0);
    await trainer.agent.post('/api/workspace/drafts/reset').send({ weekStart: nextWeek() });
    const confirmed = await trainer.agent.get(`/api/workspace/calendar?${draftRange()}`);
    expect(confirmed.body).toHaveLength(2); // real bookings survive a draft reset
  });

  it('reports unplaced reasons: no availability / empty pack, honors week overrides', async () => {
    // No availability at all → no_availability.
    const noAvail = await trainer.agent
      .post('/api/workspace/plan-week')
      .send({ weekStart: nextWeek() });
    expect(noAvail.body.placed).toBe(0);
    expect(noAvail.body.unplaced[0].reason).toBe('no_availability');

    // Template exists, but THIS week is overridden to empty → still no_availability.
    await client.agent
      .put('/api/me/availability')
      .send({ scope: 'template', slots: ALL_WEEK.slice(0, 2) });
    await client.agent.put('/api/me/availability').send({ scope: nextWeek(), slots: [] });
    const overridden = await trainer.agent
      .post('/api/workspace/plan-week')
      .send({ weekStart: nextWeek() });
    expect(overridden.body.placed).toBe(0);
    expect(overridden.body.unplaced[0].reason).toBe('no_availability');

    // Clearing the override restores planning; empty pack blocks with pack_empty.
    await client.agent.delete(`/api/me/availability/override/${nextWeek()}`);
    await trainer.agent.patch(`/api/workspace/clients/${client.id}`).send({ packRemaining: 0 });
    await trainer.agent.patch(`/api/workspace/clients/${client.id}`).send({ status: 'active' });
    const drained = await trainer.agent
      .post('/api/workspace/plan-week')
      .send({ weekStart: nextWeek() });
    expect(drained.body.placed).toBe(0);
    expect(drained.body.unplaced[0].reason).toBe('pack_empty');
  });

  it('suggestions surface slots inside trainer hours ∩ client availability', async () => {
    await client.agent
      .put('/api/me/availability')
      .send({ scope: 'template', slots: [{ weekday: 0, startMin: 600, endMin: 720 }] });

    const from = new Date(`${nextWeek()}T00:00:00`).toISOString();
    const to = new Date(new Date(`${nextWeek()}T00:00:00`).getTime() + 7 * 86_400_000).toISOString();
    const res = await trainer.agent.get(
      `/api/workspace/suggestions?clientIds=${client.id}&durationMin=60&from=${from}&to=${to}`,
    );
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0);
    for (const slot of res.body) {
      expect(slot.full).toBe(true);
      const start = new Date(slot.startsAt);
      // Slots are UTC wall-clock by convention — assert in UTC.
      expect(start.getUTCDay()).toBe(1); // Monday
      const minutes = start.getUTCHours() * 60 + start.getUTCMinutes();
      expect(minutes).toBeGreaterThanOrEqual(600);
      expect(minutes + 60).toBeLessThanOrEqual(720);
    }
  });
});
