import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { randomToken, sha256 } from './auth.ts';
import type { LearnerEnv } from './classroom.ts';
import type { Db } from './db.ts';

export const keyLifetime = 90 * 24 * 60 * 60_000;
const target = z.strictObject({ replace: z.uuid(), directPublishing: z.literal(true) });
const renewal = z.strictObject({ renewal: z.uuid() });
const gone = { error: 'Open a current request for this account.' };
interface Source { owner: string; replace: string }
type Channel = 'access' | 'lessons';
const limited = bodyLimit({ maxSize: 1024 });

/** The teacher keeps the new secret. Only the learner can activate it, replacing one specific key. */
export const teacherConnections = (db: Db) => {
  const active = new Map<string, Source & { channel: Channel; until: number }>();
  const current = ({ owner, replace }: Source) => db.prepare('SELECT name, expires FROM teaching_keys WHERE user_id = ? AND id = ? AND expires > ?')
    .get(owner, replace, Date.now()) as { name: string; expires: number } | undefined;
  // A key's public ID is not proof of possession. Hand off a one-use ticket from the current reader.
  const register = (owner: string, key: string, channel: Channel) => {
    const now = Date.now();
    for (const [id, slot] of active) {
      if (slot.until <= now || (slot.owner === owner && slot.replace === key && slot.channel === channel)) active.delete(id);
    }
    const ticket = randomUUID();
    active.set(ticket, { owner, replace: key, channel, until: now + 60_000 });
    return ticket;
  };
  const pending = new Map<string, Source & { hash: string; expires: number }>();
  const start = new Hono();
  const owner = new Hono<LearnerEnv>();
  start.post('/', limited, async (c) => {
    if (c.req.header('Authorization') || c.req.header('Cookie')) return c.json(gone, 403);
    const request = renewal.safeParse(await c.req.json().catch(() => null));
    if (!request.success) return c.json(gone, 400);
    const now = Date.now();
    for (const [id, link] of pending) if (link.expires <= now) pending.delete(id);
    const slot = active.get(request.data.renewal);
    if (!slot || slot.until <= now) return c.json(gone, 404);
    active.delete(request.data.renewal);
    const source = current(slot);
    if (!source) return c.json(gone, 404);
    const { owner, replace } = slot;
    if (pending.size >= 256 || [...pending.values()].filter((link) => link.owner === owner && link.replace === replace).length >= 3) {
      return c.json({ error: 'Too many open requests. Try again later.' }, 429);
    }
    const id = randomUUID();
    const token = `ll_${randomToken()}`;
    const expires = Math.min(source.expires, now + 24 * 60 * 60_000);
    pending.set(id, { owner, hash: sha256(token), replace, expires });
    return c.json({ id, token, expires }, 201);
  });
  // A server restart can erase a pending request. Never offer an expired link as a working one.
  start.get('/:id', (c) => {
    const token = /^Bearer (ll_[\w-]{43})$/.exec(c.req.header('Authorization') ?? '')?.[1];
    const link = pending.get(c.req.param('id'));
    if (!token || c.req.header('Cookie') || !link || link.expires <= Date.now() || link.hash !== sha256(token) || !current(link)) return c.json(gone, 404);
    return c.json({ expires: link.expires });
  });
  owner.get('/:id', (c) => {
    const link = pending.get(c.req.param('id'));
    if (!link || link.owner !== c.get('user').id || link.expires <= Date.now()) return c.json(gone, 404);
    const row = current(link);
    return row ? c.json({ name: row.name, replace: link.replace, expires: link.expires }) : c.json(gone, 404);
  });
  owner.post('/:id', limited, async (c) => {
    const choice = target.safeParse(await c.req.json().catch(() => null));
    if (!c.get('stillSignedIn')()) return c.json({ error: 'Please sign in again.' }, 401);
    const request = c.req.param('id');
    const link = pending.get(request);
    if (!link || link.owner !== c.get('user').id || link.expires <= Date.now()) return c.json(gone, 404);
    if (!choice.success || choice.data.replace !== link.replace) return c.json(gone, 409);
    const id = randomUUID();
    const expires = Date.now() + keyLifetime;
    const row = db.prepare(`UPDATE teaching_keys SET id=?, token_hash=?, expires=?, goals=1, reports=1, approval_required=0
      WHERE user_id=? AND id=? AND expires>? RETURNING name`)
      .get(id, link.hash, expires, c.get('user').id, link.replace, Date.now());
    if (!row) return c.json(gone, 404);
    for (const [slot, other] of pending) if (other.owner === link.owner && other.replace === link.replace) pending.delete(slot);
    return c.json({ id, name: row.name, expires, goals: true, reports: true, approvalRequired: false, directPublishing: true });
  });
  return { start, owner, register };
};
