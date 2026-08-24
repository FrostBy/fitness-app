import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildHarness, hoursFromNow, type Actor, type Harness } from './harness';

describe('cancellations & pack accounting', () => {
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
    await h.linkViaInvite(trainer, client, { packSize: 8 });
  });

  async function packOf(clientId: string): Promise<{ remaining: number; status: string }> {
    const res = await trainer.agent.get('/api/workspace/clients');
    const row = res.body.find((entry: { clientId: string }) => entry.clientId === clientId);
    return { remaining: row.packRemaining, status: row.status };
  }

  async function book(hours: number, extra: Record<string, unknown> = {}): Promise<string> {
    const res = await trainer.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [client.id], startsAt: hoursFromNow(hours), durationMin: 60, ...extra });
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  it('booking debits the pack, deleting refunds it; one-off never debits', async () => {
    expect((await packOf(client.id)).remaining).toBe(8);
    const bookingId = await book(48);
    expect((await packOf(client.id)).remaining).toBe(7);

    const oneOffId = await book(72, { oneOff: true });
    expect((await packOf(client.id)).remaining).toBe(7);

    await trainer.agent.delete(`/api/workspace/bookings/${bookingId}`);
    expect((await packOf(client.id)).remaining).toBe(8);
    await trainer.agent.delete(`/api/workspace/bookings/${oneOffId}`);
    expect((await packOf(client.id)).remaining).toBe(8);
  });

  it('an ended client is debited into debt symmetrically (no free credits)', async () => {
    // Drain the pack to zero → status flips to ended.
    await trainer.agent.patch(`/api/workspace/clients/${client.id}`).send({ packRemaining: 0 });
    expect((await packOf(client.id)).status).toBe('ended');

    const bookingId = await book(48);
    // Debt: -1, not an un-debited booking.
    expect((await packOf(client.id)).remaining).toBe(-1);

    await trainer.agent.delete(`/api/workspace/bookings/${bookingId}`);
    // Symmetric refund lands back at exactly zero — no credits out of thin air.
    expect((await packOf(client.id)).remaining).toBe(0);
    expect((await packOf(client.id)).status).toBe('ended');
  });

  it('client cancels inside the window: immediate cancel + refund + trainer event', async () => {
    const bookingId = await book(48); // window default is 12h — 48h is inside
    expect((await packOf(client.id)).remaining).toBe(7);

    const cancel = await client.agent.post(`/api/me/bookings/${bookingId}/cancel`);
    expect(cancel.body.canceled).toBe(true);
    expect((await packOf(client.id)).remaining).toBe(8);

    const mine = await client.agent.get(
      `/api/me/bookings?from=${hoursFromNow(0)}&to=${hoursFromNow(96)}`,
    );
    expect(mine.body).toEqual([]);

    const events = await trainer.agent.get('/api/me/events');
    expect(events.body.some((e: { kind: string }) => e.kind === 'client_canceled')).toBe(true);
  });

  it('outside the window: request → approve refunds, reject charges, reschedule keeps', async () => {
    const ids = [await book(2), await book(3), await book(4)];
    expect((await packOf(client.id)).remaining).toBe(5);

    for (const id of ids) {
      const res = await client.agent.post(`/api/me/bookings/${id}/cancel`);
      expect(res.body.canceled).toBe(false);
    }
    // Pending request marks the booking for the client.
    const mine = await client.agent.get(
      `/api/me/bookings?from=${hoursFromNow(0)}&to=${hoursFromNow(96)}`,
    );
    expect(mine.body.every((b: { canceling: boolean }) => b.canceling)).toBe(true);

    const requests = (await trainer.agent.get('/api/workspace/cancel-requests')).body;
    expect(requests).toHaveLength(3);
    const byBooking = new Map(requests.map((r: { bookingId: string; id: string }) => [r.bookingId, r.id]));

    await trainer.agent
      .post(`/api/workspace/cancel-requests/${byBooking.get(ids[0])}/resolve`)
      .send({ action: 'approve' });
    expect((await packOf(client.id)).remaining).toBe(6); // refunded

    await trainer.agent
      .post(`/api/workspace/cancel-requests/${byBooking.get(ids[1])}/resolve`)
      .send({ action: 'reject' });
    expect((await packOf(client.id)).remaining).toBe(6); // stays charged

    await trainer.agent
      .post(`/api/workspace/cancel-requests/${byBooking.get(ids[2])}/resolve`)
      .send({ action: 'reschedule' });
    expect((await packOf(client.id)).remaining).toBe(6); // not charged twice

    // Client got one event per resolution.
    const kinds = (await client.agent.get('/api/me/events')).body.map(
      (e: { kind: string }) => e.kind,
    );
    expect(kinds).toContain('cancel_approved');
    expect(kinds).toContain('cancel_rejected');
    expect(kinds).toContain('cancel_rescheduled');

    // Participant statuses reflect the outcomes.
    const { rows } = await h.pool.query(
      `SELECT booking_id, status FROM booking_participant WHERE client_id = $1`,
      [client.id],
    );
    const statusBy = new Map(rows.map((r: { booking_id: string; status: string }) => [r.booking_id, r.status]));
    expect(statusBy.get(ids[0])).toBe('canceled');
    expect(statusBy.get(ids[1])).toBe('late_canceled');
    expect(statusBy.get(ids[2])).toBe('booked');
  });

  it('a draft booking cannot be canceled by the client (and never refunds)', async () => {
    const bookingId = await book(48);
    await h.pool.query(`UPDATE booking SET draft = true WHERE id = $1`, [bookingId]);
    expect((await client.agent.post(`/api/me/bookings/${bookingId}/cancel`)).status).toBe(404);
    expect((await packOf(client.id)).remaining).toBe(7); // unchanged
  });

  it('pack_low events fire exactly at the 2-left and empty thresholds', async () => {
    await trainer.agent.patch(`/api/workspace/clients/${client.id}`).send({ packTotal: 3 });

    await book(48); // 3 → 2: warning
    let kinds = (await client.agent.get('/api/me/events')).body.filter(
      (e: { kind: string }) => e.kind === 'pack_low',
    );
    expect(kinds).toHaveLength(1);
    expect(kinds[0].payload.remaining).toBe(2);

    await book(72); // 2 → 1: silent
    kinds = (await client.agent.get('/api/me/events')).body.filter(
      (e: { kind: string }) => e.kind === 'pack_low',
    );
    expect(kinds).toHaveLength(1);

    await book(96); // 1 → 0: empty warning
    kinds = (await client.agent.get('/api/me/events')).body.filter(
      (e: { kind: string }) => e.kind === 'pack_low',
    );
    expect(kinds).toHaveLength(2);
    expect(kinds.map((e: { payload: { remaining: number } }) => e.payload.remaining).sort()).toEqual(
      [0, 2],
    );
  });

  it('trainer cycles participant status', async () => {
    const bookingId = await book(48);
    const set = await trainer.agent
      .patch(`/api/workspace/bookings/${bookingId}/participants/${client.id}`)
      .send({ status: 'attended' });
    expect(set.status).toBe(204);
    const { rows } = await h.pool.query(
      `SELECT status FROM booking_participant WHERE booking_id = $1 AND client_id = $2`,
      [bookingId, client.id],
    );
    expect(rows[0].status).toBe('attended');
  });
});
