import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildHarness, type Harness } from './harness';

const ORIGIN = process.env.WEB_URL ?? 'http://localhost:5173';

describe('auth & roles', () => {
  let h: Harness;

  beforeAll(async () => {
    h = await buildHarness();
  });
  beforeEach(() => h.reset());
  afterAll(() => h.close());

  it('signs up a trainer and a client with their chosen roles', async () => {
    const trainer = await h.signupTrainer('Coach A');
    const client = await h.signupClient('Client A');

    const ts = await trainer.agent.get('/api/auth/get-session');
    expect(ts.body.user.role).toBe('trainer');
    const cs = await client.agent.get('/api/auth/get-session');
    expect(cs.body.user.role).toBe('client');
  });

  it('logs in with email/password and keeps the session', async () => {
    const trainer = await h.signupTrainer();
    const fresh = h.anon();
    const login = await fresh
      .post('/api/auth/sign-in/email')
      .set('Origin', ORIGIN)
      .send({ email: trainer.email, password: 'password1234' });
    expect(login.status).toBe(200);
    const session = await fresh.get('/api/auth/get-session');
    expect(session.body.user.email).toBe(trainer.email);
  });

  it('allows updating the name but rejects role escalation via update-user', async () => {
    const client = await h.signupClient('Before Rename');

    const nameUpdate = await client.agent
      .post('/api/auth/update-user')
      .set('Origin', ORIGIN)
      .send({ name: 'After Rename' });
    expect(nameUpdate.status).toBe(200);

    const roleUpdate = await client.agent
      .post('/api/auth/update-user')
      .set('Origin', ORIGIN)
      .send({ role: 'trainer' });
    expect(roleUpdate.status).toBe(400);
    expect(roleUpdate.body.message).toBe('ROLE_IMMUTABLE');

    const session = await client.agent.get('/api/auth/get-session');
    expect(session.body.user.name).toBe('After Rename');
    expect(session.body.user.role).toBe('client');

    // Even with the role smuggled next to a legit field, the whole update is rejected.
    const mixed = await client.agent
      .post('/api/auth/update-user')
      .set('Origin', ORIGIN)
      .send({ name: 'Sneaky', role: 'trainer' });
    expect(mixed.status).toBe(400);
    const after = await client.agent.get('/api/auth/get-session');
    expect(after.body.user.role).toBe('client');
    expect(after.body.user.name).toBe('After Rename');
  });

  it("upgrading to 'both' unlocks the trainer capability while client access stays", async () => {
    const client = await h.signupClient('Ambitious Client');
    expect((await client.agent.get('/api/workspace/clients')).status).toBe(403);

    const upgrade = await client.agent
      .post('/api/auth/update-user')
      .set('Origin', ORIGIN)
      .send({ role: 'both' });
    expect(upgrade.status).toBe(200);
    const session = await client.agent.get('/api/auth/get-session');
    expect(session.body.user.role).toBe('both');

    // Trainer routes now open; client-side /me endpoints still work.
    expect((await client.agent.get('/api/workspace/clients')).status).toBe(200);
    expect((await client.agent.get('/api/me/trainers')).status).toBe(200);

    // Arbitrary role changes remain rejected — only the 'both' upgrade is allowed.
    const downgrade = await client.agent
      .post('/api/auth/update-user')
      .set('Origin', ORIGIN)
      .send({ role: 'client' });
    expect(downgrade.status).toBe(400);
    expect((await client.agent.get('/api/auth/get-session')).body.user.role).toBe('both');
  });

  it('guards: anonymous gets 401, client gets 403 on trainer routes', async () => {
    const anonRes = await h.anon().get('/api/workspace/clients');
    expect(anonRes.status).toBe(401);

    const client = await h.signupClient();
    const forbidden = await client.agent.get('/api/workspace/clients');
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.message).toBe('TRAINER_ROLE_REQUIRED');

    const anonMe = await h.anon().get('/api/me/trainers');
    expect(anonMe.status).toBe(401);

    const trainer = await h.signupTrainer();
    const allowed = await trainer.agent.get('/api/workspace/clients');
    expect(allowed.status).toBe(200);
    expect(allowed.body).toEqual([]);
  });
});
