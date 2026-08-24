import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildHarness, hoursFromNow, type Actor, type Harness } from './harness';

describe('bookings & calendar flags', () => {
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

  const range = () => `from=${hoursFromNow(0)}&to=${hoursFromNow(24 * 14)}`;

  it('rejects past start times and clients that are not linked', async () => {
    const past = await trainer.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [client.id], startsAt: hoursFromNow(-2), durationMin: 60 });
    expect(past.status).toBe(400);
    expect(past.body.message).toBe('PAST_TIME');

    const stranger = await h.signupClient('Unlinked');
    const unlinked = await trainer.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [stranger.id], startsAt: hoursFromNow(24), durationMin: 60 });
    expect(unlinked.status).toBe(400);
    expect(unlinked.body.message).toBe('CLIENT_NOT_FOUND');

    // 'new' (not yet approved) clients cannot be booked either.
    const pending = await h.signupClient('Pending');
    await h.linkViaInvite(trainer, pending, { approve: false });
    const notApproved = await trainer.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [pending.id], startsAt: hoursFromNow(24), durationMin: 60 });
    expect(notApproved.status).toBe(400);
  });

  it('overlap is allowed and each create returns its own booking', async () => {
    const startsAt = hoursFromNow(48);
    const first = await trainer.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [client.id], startsAt, durationMin: 60 });
    const second = await trainer.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [client.id], startsAt, durationMin: 60, oneOff: true });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
    expect(second.body.oneOff).toBe(true);

    const calendar = await trainer.agent.get(`/api/workspace/calendar?${range()}`);
    expect(calendar.body).toHaveLength(2);
    // Two sessions at the SAME start time: only the booking order tells them
    // apart, which is how the onboarding tour finds the one just created.
    const byCreation = [...calendar.body].sort(
      (a: { createdAt: string }, b: { createdAt: string }) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    expect(byCreation.at(-1)!.id).toBe(second.body.id);
  });

  it('move and gym change notify the client and flag the booking', async () => {
    const gymA = await trainer.agent.post('/api/workspace/gyms').send({ name: 'Hall A' });
    const gymB = await trainer.agent.post('/api/workspace/gyms').send({ name: 'Hall B' });
    const created = await trainer.agent.post('/api/workspace/bookings').send({
      clientIds: [client.id],
      startsAt: hoursFromNow(48),
      durationMin: 60,
      gymId: gymA.body.id,
    });
    const bookingId = created.body.id as string;

    await trainer.agent
      .patch(`/api/workspace/bookings/${bookingId}`)
      .send({ startsAt: hoursFromNow(50) });
    await trainer.agent.patch(`/api/workspace/bookings/${bookingId}`).send({ gymId: gymB.body.id });

    const kinds = (await client.agent.get('/api/me/events')).body.map(
      (e: { kind: string }) => e.kind,
    );
    expect(kinds).toContain('rescheduled');
    expect(kinds).toContain('gym_changed');

    const mine = await client.agent.get(`/api/me/bookings?${range()}`);
    expect(mine.body).toHaveLength(1);
    expect(mine.body[0].gymChanged).toBe(true);
    expect(mine.body[0].gymName).toBe('Hall B');
  });

  it('flags bookings outside work hours and drafts colliding with reality', async () => {
    const bookingId = (
      await trainer.agent
        .post('/api/workspace/bookings')
        .send({ clientIds: [client.id], startsAt: hoursFromNow(48), durationMin: 60 })
    ).body.id as string;

    // Narrow the work template to a slot that surely excludes the booking (Mon 06:00-06:30 only).
    await trainer.agent
      .put('/api/workspace/work-hours')
      .send({ scope: 'template', slots: [{ weekday: 0, startMin: 360, endMin: 390 }] });

    const calendar = await trainer.agent.get(`/api/workspace/calendar?${range()}`);
    const row = calendar.body.find((b: { id: string }) => b.id === bookingId);
    expect(row.outOfWork).toBe(true);

    const outOfWork = await trainer.agent.get('/api/workspace/out-of-work');
    expect(outOfWork.body.some((o: { bookingId: string }) => o.bookingId === bookingId)).toBe(true);

    // A draft overlapping a real booking is flagged as a conflict.
    const draft = await trainer.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [client.id], startsAt: hoursFromNow(48), durationMin: 60, oneOff: true });
    await h.pool.query(`UPDATE booking SET draft = true, one_off = false WHERE id = $1`, [
      draft.body.id,
    ]);
    const again = await trainer.agent.get(`/api/workspace/calendar?${range()}`);
    const draftRow = again.body.find((b: { id: string }) => b.id === draft.body.id);
    expect(draftRow.draft).toBe(true);
    expect(draftRow.conflict).toBe(true);

    // Drafts stay invisible to the client.
    const mine = await client.agent.get(`/api/me/bookings?${range()}`);
    expect(mine.body.map((b: { id: string }) => b.id)).toEqual([bookingId]);
  });

  it("flags bookings outside the client's availability (only when marked)", async () => {
    const bookingId = (
      await trainer.agent
        .post('/api/workspace/bookings')
        .send({ clientIds: [client.id], startsAt: hoursFromNow(48), durationMin: 60 })
    ).body.id as string;

    // No availability marked yet → nothing to violate, no badge.
    let calendar = await trainer.agent.get(`/api/workspace/calendar?${range()}`);
    expect(calendar.body.find((b: { id: string }) => b.id === bookingId).outsideAvailability).toBe(
      false,
    );

    // A narrow slot that surely excludes the booking (Mon 06:00-06:30 UTC only).
    await client.agent
      .put('/api/me/availability')
      .send({ scope: 'template', slots: [{ weekday: 0, startMin: 360, endMin: 390 }] });

    calendar = await trainer.agent.get(`/api/workspace/calendar?${range()}`);
    expect(calendar.body.find((b: { id: string }) => b.id === bookingId).outsideAvailability).toBe(
      true,
    );
  });

  it('deleting a gym with future bookings 409s until they are reassigned', async () => {
    const gymA = await trainer.agent.post('/api/workspace/gyms').send({ name: 'Hall A' });
    const gymB = await trainer.agent.post('/api/workspace/gyms').send({ name: 'Hall B' });
    await trainer.agent.post('/api/workspace/bookings').send({
      clientIds: [client.id],
      startsAt: hoursFromNow(48),
      durationMin: 60,
      gymId: gymA.body.id,
    });

    expect((await trainer.agent.delete(`/api/workspace/gyms/${gymA.body.id}`)).status).toBe(409);

    const reassign = await trainer.agent
      .post(`/api/workspace/gyms/${gymA.body.id}/reassign`)
      .send({ targetGymId: gymB.body.id });
    expect(reassign.status).toBe(204);

    // Client is flagged + notified about the location change.
    const mine = await client.agent.get(`/api/me/bookings?${range()}`);
    expect(mine.body[0].gymChanged).toBe(true);
    expect(mine.body[0].gymName).toBe('Hall B');
    const kinds = (await client.agent.get('/api/me/events')).body.map(
      (e: { kind: string }) => e.kind,
    );
    expect(kinds).toContain('gym_changed');

    expect((await trainer.agent.delete(`/api/workspace/gyms/${gymA.body.id}`)).status).toBe(204);
    expect(
      (
        await trainer.agent
          .post(`/api/workspace/gyms/${gymB.body.id}/reassign`)
          .send({ targetGymId: gymB.body.id })
      ).status,
    ).toBe(400);
  });
});
