import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildHarness, hoursFromNow, type Actor, type Harness } from './harness';

describe('client management & invites', () => {
  let h: Harness;
  let trainer: Actor;
  let client: Actor;

  beforeAll(async () => {
    h = await buildHarness();
  });
  afterAll(() => h.close());

  beforeEach(async () => {
    await h.reset();
    trainer = await h.signupTrainer('Coach Main');
    client = await h.signupClient('Client Main');
  });

  it('invite lifecycle: revoke, double accept, contact binding, expiry, self-invite', async () => {
    // Revoked invite cannot be accepted; listed only while pending.
    const revokable = await trainer.agent.post('/api/workspace/invites').send({});
    await trainer.agent.delete(`/api/workspace/invites/${revokable.body.id}`);
    const revokedInfo = await h.anon().get(`/api/invites/${revokable.body.token}`);
    expect(revokedInfo.body.status).toBe('revoked');
    expect(
      (
        await client.agent
          .post(`/api/invites/${revokable.body.token}/accept`)
          .send({ intake: {} })
      ).status,
    ).toBe(400);

    // Contact-bound invite only accepts the matching email.
    const bound = await trainer.agent
      .post('/api/workspace/invites')
      .send({ contactEmail: 'someone.else@test.local' });
    const mismatch = await client.agent
      .post(`/api/invites/${bound.body.token}/accept`)
      .send({ intake: {} });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.message).toBe('CONTACT_MISMATCH');

    // Trainer accepting their own invite is rejected.
    const own = await trainer.agent.post('/api/workspace/invites').send({});
    const selfAccept = await trainer.agent
      .post(`/api/invites/${own.body.token}/accept`)
      .send({ intake: {} });
    expect(selfAccept.status).toBe(400);
    expect(selfAccept.body.message).toBe('SELF_INVITE');

    // Expired invite: public info says expired, accept fails.
    const expiring = await trainer.agent.post('/api/workspace/invites').send({});
    await h.pool.query(`UPDATE invite SET expires_at = now() - interval '1 day' WHERE id = $1`, [
      expiring.body.id,
    ]);
    expect((await h.anon().get(`/api/invites/${expiring.body.token}`)).body.status).toBe('expired');
    expect(
      (
        await client.agent
          .post(`/api/invites/${expiring.body.token}/accept`)
          .send({ intake: {} })
      ).status,
    ).toBe(400);

    // Happy path: accept marks the invite used; second accept fails; info shows alreadyLinked.
    const good = await trainer.agent.post('/api/workspace/invites').send({});
    expect(
      (
        await client.agent
          .post(`/api/invites/${good.body.token}/accept`)
          .send({ intake: { goals: 'Be strong', healthRestrictions: 'Knee', experienceLevel: 'beginner' } })
      ).status,
    ).toBe(204);
    expect(
      (await client.agent.post(`/api/invites/${good.body.token}/accept`).send({ intake: {} }))
        .status,
    ).toBe(400);
    const info = await client.agent.get(`/api/invites/${good.body.token}`);
    expect(info.body.alreadyLinked).toBe(true);
  });

  it('detail carries the intake, approve applies terms, updates manage the pack', async () => {
    await h.linkViaInvite(trainer, client, {
      approve: false,
      intake: { goals: 'Lose 5kg', healthRestrictions: 'Back pain', experienceLevel: 'intermediate' },
    });

    let detail = await trainer.agent.get(`/api/workspace/clients/${client.id}`);
    expect(detail.body.status).toBe('new');
    expect(detail.body.intake).toMatchObject({
      goals: 'Lose 5kg',
      healthRestrictions: 'Back pain',
      experienceLevel: 'intermediate',
    });
    expect(detail.body.goal).toBe('Lose 5kg'); // per-coach goal seeded from the intake

    await trainer.agent
      .post(`/api/workspace/clients/${client.id}/approve`)
      .send({ planPerWeek: 3, sessionDurationMin: 90, packSize: 10 });
    detail = await trainer.agent.get(`/api/workspace/clients/${client.id}`);
    expect(detail.body).toMatchObject({
      status: 'active',
      planPerWeek: 3,
      sessionDurationMin: 90,
      packTotal: 10,
      packRemaining: 10,
    });
    // Approve only works once (status must be `new`).
    expect(
      (
        await trainer.agent
          .post(`/api/workspace/clients/${client.id}/approve`)
          .send({ planPerWeek: 2, sessionDurationMin: 60, packSize: 5 })
      ).status,
    ).toBe(404);

    // Fresh pack via packTotal; corrections via packRemaining pull the total up if needed.
    await trainer.agent.patch(`/api/workspace/clients/${client.id}`).send({ packTotal: 4 });
    detail = await trainer.agent.get(`/api/workspace/clients/${client.id}`);
    expect(detail.body.packTotal).toBe(4);
    expect(detail.body.packRemaining).toBe(4);

    await trainer.agent.patch(`/api/workspace/clients/${client.id}`).send({ packRemaining: 6 });
    detail = await trainer.agent.get(`/api/workspace/clients/${client.id}`);
    expect(detail.body.packTotal).toBe(6);
    expect(detail.body.packRemaining).toBe(6);

    await trainer.agent.patch(`/api/workspace/clients/${client.id}`).send({ packRemaining: 0 });
    detail = await trainer.agent.get(`/api/workspace/clients/${client.id}`);
    expect(detail.body.status).toBe('ended');
  });

  it('kick removes the link AND the future sessions, past history stays', async () => {
    await h.linkViaInvite(trainer, client);
    const future = await trainer.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [client.id], startsAt: hoursFromNow(48), durationMin: 60 });
    // Craft a past session directly (create API rejects the past).
    await h.pool.query(
      `INSERT INTO booking (id, trainer_id, starts_at, ends_at) VALUES ('b-past', $1, now() - interval '3 day', now() - interval '3 day' + interval '1 hour')`,
      [trainer.id],
    );
    await h.pool.query(
      `INSERT INTO booking_participant (id, booking_id, client_id) VALUES ('bp-past', 'b-past', $1)`,
      [client.id],
    );

    expect((await trainer.agent.delete(`/api/workspace/clients/${client.id}`)).status).toBe(204);

    const list = await trainer.agent.get('/api/workspace/clients');
    expect(list.body).toEqual([]);
    const myTrainers = await client.agent.get('/api/me/trainers');
    expect(myTrainers.body).toEqual([]);

    // Future booking is gone entirely; the past one survived.
    const { rows } = await h.pool.query(`SELECT id FROM booking ORDER BY starts_at`);
    expect(rows.map((r: { id: string }) => r.id)).toEqual(['b-past']);
    expect(future.body.id).not.toBe('b-past');

    // Re-inviting after a kick relinks with a fresh `new` status.
    await h.linkViaInvite(trainer, client, { approve: false });
    const detail = await trainer.agent.get(`/api/workspace/clients/${client.id}`);
    expect(detail.body.status).toBe('new');
  });

  it("a trainer accepting a training invite becomes 'both' and trains as a client", async () => {
    const coach = await h.signupTrainer('Their Coach');
    const invite = await coach.agent.post('/api/workspace/invites').send({});

    // `trainer` here is the main trainer of the suite acting as an invitee.
    const accept = await trainer.agent
      .post(`/api/invites/${invite.body.token}/accept`)
      .send({ intake: { goals: 'Boxing basics' } });
    expect(accept.status).toBe(204);

    const session = await trainer.agent.get('/api/auth/get-session');
    expect(session.body.user.role).toBe('both');

    // Client side works: the coach sees them as a new client, they see the coach.
    await coach.agent
      .post(`/api/workspace/clients/${trainer.id}/approve`)
      .send({ planPerWeek: 1, sessionDurationMin: 60, packSize: 4 });
    const myTrainers = await trainer.agent.get('/api/me/trainers');
    expect(myTrainers.body).toHaveLength(1);
    expect(myTrainers.body[0].trainerId).toBe(coach.id);

    // Trainer side still works and stays isolated from the coach's workspace.
    expect((await trainer.agent.get('/api/workspace/clients')).status).toBe(200);
    const booking = await coach.agent
      .post('/api/workspace/bookings')
      .send({ clientIds: [trainer.id], startsAt: hoursFromNow(48), durationMin: 60 });
    expect(booking.status).toBe(201);
    // Their own trainer calendar does NOT show the session where they are the client.
    const ownCalendar = await trainer.agent.get(
      `/api/workspace/calendar?from=${hoursFromNow(0)}&to=${hoursFromNow(96)}`,
    );
    expect(ownCalendar.body).toEqual([]);
    // As a participant they get the read-only plan with self-cancel.
    const plan = await trainer.agent.get(`/api/plans/${booking.body.id}`);
    expect(plan.body.editable).toBe(false);
    expect(plan.body.cancelable).toBe(true);

    // Self-invite is still impossible.
    const own = await trainer.agent.post('/api/workspace/invites').send({});
    expect(
      (await trainer.agent.post(`/api/invites/${own.body.token}/accept`).send({ intake: {} }))
        .status,
    ).toBe(400);
  });

  it('notes CRUD stays within the trainer', async () => {
    await h.linkViaInvite(trainer, client);
    const note = await trainer.agent
      .post(`/api/workspace/clients/${client.id}/notes`)
      .send({ category: 'health', body: 'Left knee: no axial load' });
    expect(note.status).toBe(201);

    const updated = await trainer.agent
      .patch(`/api/workspace/notes/${note.body.id}`)
      .send({ body: 'Knee is fine now' });
    expect(updated.body.body).toBe('Knee is fine now');

    let detail = await trainer.agent.get(`/api/workspace/clients/${client.id}`);
    expect(detail.body.notes).toHaveLength(1);

    await trainer.agent.delete(`/api/workspace/notes/${note.body.id}`);
    detail = await trainer.agent.get(`/api/workspace/clients/${client.id}`);
    expect(detail.body.notes).toEqual([]);
  });

  it('client profile: trainers list with spec, shared health, per-coach goal, renew', async () => {
    await h.linkViaInvite(trainer, client);
    await trainer.agent
      .patch('/api/workspace/settings')
      .send({ spec: 'Strength & rehab' });

    let trainers = await client.agent.get('/api/me/trainers');
    expect(trainers.body).toHaveLength(1);
    expect(trainers.body[0].spec).toBe('Strength & rehab');

    await client.agent.patch('/api/me/health').send({ healthRestrictions: 'Shoulder pain' });
    await client.agent
      .patch(`/api/me/trainers/${trainer.id}/goal`)
      .send({ goal: 'Bench 100kg' });
    trainers = await client.agent.get('/api/me/trainers');
    expect(trainers.body[0].healthRestrictions).toBe('Shoulder pain');
    expect(trainers.body[0].goal).toBe('Bench 100kg');
    // The trainer sees the updated shared health in the intake.
    const detail = await trainer.agent.get(`/api/workspace/clients/${client.id}`);
    expect(detail.body.intake.healthRestrictions).toBe('Shoulder pain');

    await client.agent.post(`/api/me/trainers/${trainer.id}/renew`);
    const events = await trainer.agent.get('/api/me/events');
    const renew = events.body.find((e: { kind: string }) => e.kind === 'renew_requested');
    expect(renew).toBeDefined();
    expect(renew.read).toBe(false);

    // Mark-read wipes the unread flags.
    await trainer.agent.post('/api/me/events/read');
    const after = await trainer.agent.get('/api/me/events');
    expect(after.body.every((e: { read: boolean }) => e.read)).toBe(true);
  });
});
