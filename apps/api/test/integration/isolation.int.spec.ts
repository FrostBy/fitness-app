import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildHarness, hoursFromNow, type Actor, type Harness } from './harness';

/**
 * Cross-tenant negative matrix: trainer A must never reach trainer B's resources,
 * clients must never reach other people's bookings/plans, events must not leak.
 */
describe('data isolation', () => {
  let h: Harness;
  let trainerA: Actor;
  let trainerB: Actor;
  let clientA: Actor;
  let clientB: Actor;

  beforeAll(async () => {
    h = await buildHarness();
  });
  afterAll(() => h.close());

  beforeEach(async () => {
    await h.reset();
    trainerA = await h.signupTrainer('Coach A');
    trainerB = await h.signupTrainer('Coach B');
    clientA = await h.signupClient('Client A');
    clientB = await h.signupClient('Client B');
    await h.linkViaInvite(trainerA, clientA);
    await h.linkViaInvite(trainerB, clientB);
  });

  async function bookingForA(): Promise<string> {
    const res = await trainerA.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [clientA.id], startsAt: hoursFromNow(48), durationMin: 60 });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  it("trainer B cannot see or mutate trainer A's client", async () => {
    expect((await trainerB.agent.get(`/api/workspace/clients/${clientA.id}`)).status).toBe(404);
    expect(
      (await trainerB.agent.patch(`/api/workspace/clients/${clientA.id}`).send({ planPerWeek: 5 }))
        .status,
    ).toBe(404);
    expect((await trainerB.agent.delete(`/api/workspace/clients/${clientA.id}`)).status).toBe(404);
    expect(
      (
        await trainerB.agent
          .post(`/api/workspace/clients/${clientA.id}/notes`)
          .send({ category: 'other', body: 'sneaky note' })
      ).status,
    ).toBe(404);
    expect(
      (await trainerB.agent.get(`/api/workspace/clients/${clientA.id}/availability`)).status,
    ).toBe(404);
    expect(
      (
        await trainerB.agent.get(
          `/api/workspace/clients/${clientA.id}/busy?from=${hoursFromNow(0)}&to=${hoursFromNow(96)}`,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await trainerB.agent.get(
          `/api/workspace/suggestions?clientIds=${clientA.id}&durationMin=60&from=${hoursFromNow(0)}&to=${hoursFromNow(96)}`,
        )
      ).status,
    ).toBe(404);
    expect(
      (await trainerB.agent.get(`/api/workspace/clients/${clientA.id}/progress`)).status,
    ).toBe(404);
    expect(
      (
        await trainerB.agent
          .post(`/api/workspace/clients/${clientA.id}/measurements`)
          .send({ type: 'weight', value: 80, measuredAt: '2026-07-01' })
      ).status,
    ).toBe(404);
  });

  it("trainer B cannot touch A's notes, invites, gyms, bookings", async () => {
    const note = await trainerA.agent
      .post(`/api/workspace/clients/${clientA.id}/notes`)
      .send({ category: 'health', body: 'knee pain' });
    expect(note.status).toBe(201);
    expect(
      (await trainerB.agent.patch(`/api/workspace/notes/${note.body.id}`).send({ body: 'x' }))
        .status,
    ).toBe(404);
    expect((await trainerB.agent.delete(`/api/workspace/notes/${note.body.id}`)).status).toBe(404);

    const invite = await trainerA.agent.post('/api/workspace/invites').send({});
    expect((await trainerB.agent.delete(`/api/workspace/invites/${invite.body.id}`)).status).toBe(
      404,
    );

    const gym = await trainerA.agent
      .post('/api/workspace/gyms')
      .send({ name: 'Aqua Hall', address: 'Lenina 12' });
    expect(gym.status).toBe(201);
    expect((await trainerB.agent.delete(`/api/workspace/gyms/${gym.body.id}`)).status).toBe(404);

    const bookingId = await bookingForA();
    expect(
      (
        await trainerB.agent
          .patch(`/api/workspace/bookings/${bookingId}`)
          .send({ startsAt: hoursFromNow(72) })
      ).status,
    ).toBe(404);
    expect((await trainerB.agent.delete(`/api/workspace/bookings/${bookingId}`)).status).toBe(404);
    expect(
      (
        await trainerB.agent
          .patch(`/api/workspace/bookings/${bookingId}/participants/${clientA.id}`)
          .send({ status: 'attended' })
      ).status,
    ).toBe(404);

    // A's booking never shows in B's calendar.
    const calendar = await trainerB.agent.get(
      `/api/workspace/calendar?from=${hoursFromNow(0)}&to=${hoursFromNow(96)}`,
    );
    expect(calendar.body).toEqual([]);
  });

  it("plans and their items are invisible to other trainers and non-participants", async () => {
    const bookingId = await bookingForA();
    const exercise = await trainerA.agent
      .post('/api/exercises')
      .send({ name: 'Private Squat', baseSets: 3, baseReps: 10, baseWeightKg: 60 });
    expect(exercise.status).toBe(201);
    const exerciseId = exercise.body.id as string;
    expect(
      (await trainerA.agent.post(`/api/plans/${bookingId}/items`).send({ exerciseId })).status,
    ).toBe(204);
    const plan = await trainerA.agent.get(`/api/plans/${bookingId}`);
    const itemId = plan.body.items[0].id as string;

    // Trainer B: no plan access, no item mutation, no fact recording.
    expect((await trainerB.agent.get(`/api/plans/${bookingId}`)).status).toBe(404);
    expect(
      (await trainerB.agent.post(`/api/plans/${bookingId}/items`).send({ exerciseId })).status,
    ).toBe(404);
    expect(
      (await trainerB.agent.patch(`/api/plans/items/${itemId}`).send({ restSec: 30 })).status,
    ).toBe(404);
    expect((await trainerB.agent.delete(`/api/plans/items/${itemId}`)).status).toBe(404);
    expect(
      (
        await trainerB.agent
          .put(`/api/plans/items/${itemId}/adaptation`)
          .send({ clientId: clientA.id, sets: 5, reps: 5, weightKg: 100, note: 'leak' })
      ).status,
    ).toBe(404);
    expect(
      (
        await trainerB.agent
          .post(`/api/plans/items/${itemId}/facts`)
          .send({ clientId: clientA.id, setIndex: 0, weightKg: 60, reps: 10 })
      ).status,
    ).toBe(404);

    // A's private exercise: invisible to B, not attachable to B's plans.
    expect((await trainerB.agent.get(`/api/exercises/${exerciseId}`)).status).toBe(404);
    const bList = await trainerB.agent.get('/api/exercises');
    expect(bList.body.items.some((row: { id: string }) => row.id === exerciseId)).toBe(false);
    const bBooking = await trainerB.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [clientB.id], startsAt: hoursFromNow(49), durationMin: 60 });
    expect(
      (await trainerB.agent.post(`/api/plans/${bBooking.body.id}/items`).send({ exerciseId }))
        .status,
    ).toBe(404);

    // Foreign client: not a participant — no plan, no cancel, no facts.
    expect((await clientB.agent.get(`/api/plans/${bookingId}`)).status).toBe(404);
    expect((await clientB.agent.post(`/api/me/bookings/${bookingId}/cancel`)).status).toBe(404);
    expect(
      (
        await clientB.agent
          .post(`/api/plans/items/${itemId}/facts`)
          .send({ clientId: clientB.id, setIndex: 0, weightKg: 60, reps: 10 })
      ).status,
    ).toBe(403);
    // Even the actual participant cannot log facts — trainer-only by product decision.
    expect(
      (
        await clientA.agent
          .post(`/api/plans/items/${itemId}/facts`)
          .send({ clientId: clientA.id, setIndex: 0, weightKg: 60, reps: 10 })
      ).status,
    ).toBe(403);

    // The participant does see the plan read-only.
    const clientPlan = await clientA.agent.get(`/api/plans/${bookingId}`);
    expect(clientPlan.status).toBe(200);
    expect(clientPlan.body.editable).toBe(false);
  });

  it('cancel requests and events do not leak between users', async () => {
    const bookingId = await bookingForA();
    // Move the booking close (2h) so the client's cancel becomes a request.
    await h.pool.query(
      `UPDATE booking SET starts_at = $1, ends_at = $2 WHERE id = $3`,
      [new Date(Date.now() + 2 * 3_600_000), new Date(Date.now() + 3 * 3_600_000), bookingId],
    );
    const cancel = await clientA.agent.post(`/api/me/bookings/${bookingId}/cancel`);
    expect(cancel.status).toBe(201);
    expect(cancel.body.canceled).toBe(false);

    const aRequests = await trainerA.agent.get('/api/workspace/cancel-requests');
    expect(aRequests.body).toHaveLength(1);
    const requestId = aRequests.body[0].id as string;

    const bRequests = await trainerB.agent.get('/api/workspace/cancel-requests');
    expect(bRequests.body).toEqual([]);
    expect(
      (
        await trainerB.agent
          .post(`/api/workspace/cancel-requests/${requestId}/resolve`)
          .send({ action: 'approve' })
      ).status,
    ).toBe(404);

    // A's events (none yet for in-window path here) never appear in B's feed.
    const bEvents = await trainerB.agent.get('/api/me/events');
    expect(bEvents.body).toEqual([]);
  });

  it("measurements: trainer B cannot delete what A entered; A cannot act on B's client", async () => {
    const added = await trainerA.agent
      .post(`/api/workspace/clients/${clientA.id}/measurements`)
      .send({ type: 'weight', value: 82.5, measuredAt: '2026-07-10' });
    expect(added.status).toBe(201);
    expect(
      (
        await trainerB.agent.delete(
          `/api/workspace/clients/${clientA.id}/measurements/${added.body.id}`,
        )
      ).status,
    ).toBe(404);
    expect(
      (await trainerA.agent.get(`/api/workspace/clients/${clientB.id}/progress`)).status,
    ).toBe(404);
  });
});
