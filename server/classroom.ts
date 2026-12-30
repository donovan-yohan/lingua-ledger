import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { fits, MAX_PROGRESS_BYTES, progressSchema, report } from '../shared/learning.ts';
import { MAX_LESSON_BYTES, lessonId, lessonSchema, problems, type Lesson } from '../shared/lesson.ts';
import { deleteGoal, putGoal } from '../shared/settings.ts';
import { randomToken, sha256, type User } from './auth.ts';
import { goal, readSettings, settingsSchema, writeSettings } from './backup.ts';
import { transaction, type Db } from './db.ts';
import { day, id } from './docket.ts';
import { keyLifetime, type teacherConnections } from './teacherConnections.ts';

const missing = { error: 'Not found.' };
const conflict = { error: 'This changed. Read the latest revision before saving.' };
const keyOptions = z.strictObject({
  name: z.string().trim().min(1).max(48), goals: z.boolean(), reports: z.boolean(), approvalRequired: z.boolean().default(false),
});
const revision = z.int().nonnegative();
const approval = z.strictObject({ revision, approved: z.boolean() });
const share = z.strictObject({ revision, progress: progressSchema });
const draft = z.strictObject({ revision, lesson: lessonSchema });
const schedule = z.strictObject({ revision, startDay: day.nullable(), position: z.int().min(0).max(100_000) });
const publish = schedule.extend({ reviewed: z.literal(true) });
const lessonChange = z.discriminatedUnion('action', [
  z.object({ action: z.literal('publish'), body: publish }),
  z.object({ action: z.literal('assign'), body: schedule }),
  z.object({ action: z.enum(['withdraw', 'discard']), body: z.strictObject({ revision }) }),
]);
const goalChange = z.union([
  z.strictObject({ revision, put: goal }), z.strictObject({ revision, remove: id }), z.strictObject({ revision, pin: id.nullable() }),
]);

const shelf = `SELECT l.id, l.published AS version, l.start_day AS startDay, l.position,
  json_extract(e.content, '$.course') AS course, json_extract(e.content, '$.title') AS title,
  json_extract(e.content, '$.locale') AS locale, json_array_length(e.content, '$.steps') AS steps`;
const editions = `FROM lessons l LEFT JOIN editions e
  ON e.user_id = l.user_id AND e.lesson_id = l.id AND e.version = l.published
  WHERE l.user_id = ?`;
const order = 'ORDER BY l.position, l.start_day, l.id';
const edition = (db: Db, owner: string, lesson: string, version: number): Lesson | null => {
  const row = db.prepare('SELECT content FROM editions WHERE user_id = ? AND lesson_id = ? AND version = ?')
    .get(owner, lesson, version) as { content: string } | undefined;
  return row ? JSON.parse(row.content) as Lesson : null;
};

export type LearnerEnv = { Variables: { user: User; stillSignedIn: () => boolean } };

type Key = { id: string; name: string; expires: number; goals: number; reports: number; approval_required: number };
const access = ({ id, name, expires, goals, reports, approval_required }: Key) => ({
  id, name, expires, goals: Boolean(goals), reports: Boolean(reports), approvalRequired: Boolean(approval_required),
});

/** This side requires the learner's browser session. A teaching key cannot mint keys or submit evidence. */
export const classroomRoutes = (db: Db) => {
  const app = new Hono<LearnerEnv>();
  app.get('/keys', (c) => {
    const keys = db.prepare(`SELECT id, name, goals, reports, approval_required, expires FROM teaching_keys
      WHERE user_id = ? AND expires > ? ORDER BY expires`).all(c.get('user').id, Date.now()) as Key[];
    return c.json(keys.map(access));
  });
  app.post('/keys', bodyLimit({ maxSize: 2048 }), async (c) => {
    const parsed = keyOptions.safeParse(await c.req.json().catch(() => null));
    if (!c.get('stillSignedIn')()) return c.json({ error: 'Please sign in again.' }, 401);
    if (!parsed.success) return c.json({ error: 'Name your teaching agent.' }, 400);
    const owner = c.get('user').id;
    const { name, goals, reports, approvalRequired } = parsed.data;
    const token = `ll_${randomToken()}`;
    const key = randomUUID();
    const expires = Date.now() + keyLifetime;
    db.prepare('DELETE FROM teaching_keys WHERE user_id = ? AND expires <= ?').run(owner, Date.now());
    const result = db.prepare(`INSERT INTO teaching_keys (user_id, id, name, token_hash, expires, goals, reports, approval_required)
      SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM teaching_keys WHERE user_id = ?) < 12`)
      .run(owner, key, name, sha256(token), expires, Number(goals), Number(reports), Number(approvalRequired), owner);
    if (!result.changes) return c.json({ error: 'Remove an old key first.' }, 409);
    return c.json({ ...parsed.data, id: key, token, expires }, 201);
  });
  app.delete('/keys/:id', (c) => {
    const result = db.prepare('DELETE FROM teaching_keys WHERE user_id = ? AND id = ?').run(c.get('user').id, c.req.param('id'));
    return result.changes ? c.body(null, 204) : c.json(missing, 404);
  });
  app.get('/lessons', (c) => c.json(db.prepare(`${shelf} ${editions} AND l.visible = 1 ${order}`).all(c.get('user').id)));
  app.get('/lessons/:id/:version', (c) => {
    const row = db.prepare(`SELECT e.content ${editions} AND l.id = ? AND l.visible = 1 AND e.version = ?`)
      .get(c.get('user').id, c.req.param('id'), c.req.param('version')) as { content: string } | undefined;
    return row ? c.json(JSON.parse(row.content)) : c.json(missing, 404);
  });
  app.get('/drafts', (c) => {
    const rows = db.prepare(`SELECT id, revision, preview_id AS preview, approved_revision = revision AS approved,
      json_extract(draft, '$.title') AS title, json_extract(draft, '$.locale') AS locale, json_extract(draft, '$.version') AS version
      FROM lessons WHERE user_id = ? AND draft IS NOT NULL ORDER BY position, id`).all(c.get('user').id);
    return c.json(rows.map((row) => ({ ...row, approved: Boolean(row.approved) })));
  });
  app.get('/preview/:preview', (c) => {
    const row = db.prepare(`SELECT draft, revision, approved_revision = revision AS approved FROM lessons
      WHERE user_id = ? AND preview_id = ? AND draft IS NOT NULL`).get(c.get('user').id, c.req.param('preview'));
    return row ? c.json({ lesson: JSON.parse(String(row.draft)), revision: row.revision, approved: Boolean(row.approved) }) : c.json(missing, 404);
  });
  app.put('/preview/:preview', bodyLimit({ maxSize: 1024 }), async (c) => {
    const body = approval.safeParse(await c.req.json().catch(() => null));
    if (!c.get('stillSignedIn')()) return c.json({ error: 'Please sign in again.' }, 401);
    if (!body.success) return c.json({ error: 'Check the draft and its revision.' }, 400);
    const { revision, approved } = body.data;
    const target = [c.get('user').id, c.req.param('preview')];
    // Withdrawing approval also retires any earlier approval still in flight.
    const row = db.prepare(`UPDATE lessons SET approved_revision = ?, revision = revision + ?
      WHERE user_id = ? AND preview_id = ? AND draft IS NOT NULL AND revision = ? RETURNING revision`)
      .get(approved ? revision : null, approved ? 0 : 1, ...target, revision);
    if (row) return c.json({ revision: row.revision, approved });
    const current = db.prepare('SELECT 1 FROM lessons WHERE user_id = ? AND preview_id = ?').get(...target);
    return current ? c.json({ error: 'The draft changed. Open it again to review.' }, 409) : c.json(missing, 404);
  });
  app.get('/reports', (c) => c.json(db.prepare(`SELECT lesson_id AS lesson, version, shared_at AS sharedAt,
    json_extract(value, '$.title') AS title FROM shared_reports WHERE user_id = ? ORDER BY shared_at DESC`).all(c.get('user').id)));
  app.get('/reports/:id/:version', (c) => {
    const row = db.prepare(`SELECT e.report_revision AS revision, r.shared_at FROM editions e
      LEFT JOIN shared_reports r USING (user_id, lesson_id, version)
      WHERE e.user_id = ? AND e.lesson_id = ? AND e.version = ?`)
      .get(c.get('user').id, c.req.param('id'), c.req.param('version'));
    return row ? c.json({ revision: row.revision, shared: row.shared_at !== null }) : c.json(missing, 404);
  });
  app.post('/reports', bodyLimit({ maxSize: MAX_PROGRESS_BYTES }), async (c) => {
    const body = share.safeParse(await c.req.json().catch(() => null));
    if (!c.get('stillSignedIn')()) return c.json({ error: 'Please sign in again.' }, 401);
    if (!body.success) return c.json({ error: 'Invalid report.' }, 400);
    const owner = c.get('user').id;
    const { progress, revision } = body.data;
    const { lesson, version } = progress;
    const content = edition(db, owner, lesson, version);
    if (!content) return c.json(missing, 404);
    if (!fits(content, progress)) return c.json({ error: 'This report belongs to another lesson.' }, 422);
    const value = JSON.stringify(report(content, progress));
    const saved = transaction(db, () => {
      const result = db.prepare(`UPDATE editions SET report_revision = report_revision + 1
        WHERE user_id = ? AND lesson_id = ? AND version = ? AND report_revision = ?`).run(owner, lesson, version, revision);
      if (!result.changes) return false;
      db.prepare(`INSERT INTO shared_reports (user_id, lesson_id, version, shared_at, value) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(user_id, lesson_id, version) DO UPDATE SET shared_at=excluded.shared_at, value=excluded.value`)
        .run(owner, lesson, version, Date.now(), value);
      return true;
    });
    return saved ? c.body(null, 204) : c.json({ error: 'Sharing changed. Choose Share report again to send this copy.' }, 409);
  });
  app.delete('/reports/:id/:version', (c) => {
    const target = [c.get('user').id, c.req.param('id'), c.req.param('version')];
    transaction(db, () => {
      // Cancel outstanding approvals even if the first upload hasn't arrived yet.
      db.prepare('UPDATE editions SET report_revision = report_revision + 1 WHERE user_id = ? AND lesson_id = ? AND version = ?')
        .run(...target);
      db.prepare('DELETE FROM shared_reports WHERE user_id = ? AND lesson_id = ? AND version = ?').run(...target);
    });
    return c.body(null, 204);
  });
  return app;
};

interface Grant extends Key { owner: string; email: string }
interface Head { revision: number; draft: string | null; published: number | null; approved_revision: number | null }
const head = (db: Db, owner: string, lesson: string) => db.prepare(
  'SELECT revision, draft, published, approved_revision FROM lessons WHERE user_id = ? AND id = ?',
).get(owner, lesson) as Head | undefined;

/** A bearer credential selects exactly one learner. No session fallback or user ID in a command. */
export const teacherRoutes = (db: Db, mayEnter: (user: { email: string }) => boolean, register: ReturnType<typeof teacherConnections>['register']) => {
  const app = new Hono<{ Variables: { grant: Grant; body: unknown } }>();
  app.use('*', bodyLimit({ maxSize: MAX_LESSON_BYTES + 1024 }), async (c, next) => {
    const token = /^Bearer (ll_[\w-]{43})$/.exec(c.req.header('Authorization') ?? '')?.[1];
    const refused = { error: 'A current teaching key is required.' };
    if (!token || c.req.header('Cookie')) return c.json(refused, 401);
    const grant = () => db.prepare(`SELECT k.user_id AS owner, u.email, k.id, k.name, k.expires, k.goals, k.reports, k.approval_required FROM teaching_keys k
      JOIN users u ON u.id = k.user_id WHERE k.token_hash = ? AND k.expires > ?`)
      .get(sha256(token), Date.now()) as Grant | undefined;
    if (!grant()) return c.json(refused, 401);
    if (c.req.method !== 'GET') c.set('body', await c.req.json().catch(() => null));
    // A key can be revoked while a recording is still uploading.
    const active = grant();
    if (!active || !mayEnter(active)) return c.json(refused, 401);
    c.set('grant', active);
    return next();
  });
  app.get('/access', (c) => {
    const grant = c.get('grant');
    if (c.req.query('renew') !== '1') return c.json(access(grant));
    return c.json({ ...access(grant), renewal: register(grant.owner, grant.id, 'access') });
  });
  app.get('/lessons', (c) => {
    const grant = c.get('grant');
    const rows = db.prepare(`${shelf}, l.revision, l.visible, l.preview_id AS preview, l.approved_revision = l.revision AS approved,
      json_extract(l.draft, '$.version') AS draft, json_extract(l.draft, '$.title') AS draftTitle ${editions} ${order}`).all(grant.owner);
    if (!rows.length) return c.json([]);
    // Older signed readers can only request the shelf. Don't interrupt a newer client's handoff.
    const publisher = { renewal: register(grant.owner, grant.id, 'lessons'), approvalRequired: Boolean(grant.approval_required) };
    return c.json(rows.map((row) => ({ ...row, publisher, approved: Boolean(row.approved) })));
  });
  app.get('/lessons/:id', (c) => {
    const { owner } = c.get('grant');
    const lesson = c.req.param('id');
    const row = head(db, owner, lesson);
    const version = c.req.query('version');
    if (!row) return c.json(missing, 404);
    const content = version === 'draft' || (!version && row.draft) ? row.draft && JSON.parse(row.draft)
      : edition(db, owner, lesson, Number(version ?? row.published));
    return content ? c.json(content) : c.json(missing, 404);
  });
  app.put('/lessons/:id', (c) => {
    const parsed = draft.safeParse(c.get('body'));
    if (!parsed.success) return c.json({ error: 'Invalid lesson.', issues: problems(parsed.error) }, 422);
    const { revision, lesson } = parsed.data;
    const { owner } = c.get('grant');
    if (lesson.id !== c.req.param('id')) return c.json({ error: 'Lesson ID does not match the address.' }, 422);
    const value = JSON.stringify(lesson);
    if (Buffer.byteLength(value) > MAX_LESSON_BYTES) return c.json({ error: 'Lesson exceeds 8 MiB.' }, 413);
    return transaction(db, () => {
      const row = head(db, owner, lesson.id);
      if ((row?.revision ?? 0) !== revision) return c.json(conflict, 409);
      if (lesson.version <= (row?.published ?? 0)) return c.json({ error: `Use a version above ${row?.published}.` }, 409);
      const preview = randomUUID();
      db.prepare(`INSERT INTO lessons (user_id, id, revision, draft, preview_id) VALUES (?, ?, 1, ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET revision=revision+1, draft=excluded.draft, preview_id=excluded.preview_id, approved_revision=NULL`)
        .run(owner, lesson.id, value, preview);
      return c.json({ id: lesson.id, version: lesson.version, revision: revision + 1, preview });
    });
  });
  app.post('/lessons/:id/:action{publish|assign|withdraw|discard}', (c) => {
    const { owner } = c.get('grant');
    const lesson = c.req.param('id');
    const parsed = lessonChange.safeParse({ action: c.req.param('action'), body: c.get('body') });
    if (!parsed.success || !lessonId.safeParse(lesson).success) return c.json({ error: 'Check the revision, review and schedule.' }, 422);
    const { action, body } = parsed.data;
    return transaction(db, () => {
      const row = head(db, owner, lesson);
      if (!row) return c.json(missing, 404);
      if (row.revision !== body.revision) return c.json(conflict, 409);
      let version = row.published;
      if (action === 'publish' || action === 'discard') {
        if (!row.draft) return c.json({ error: 'No draft to review.' }, 409);
        if (action === 'publish') {
          if (c.get('grant').approval_required && row.approved_revision !== row.revision) {
            return c.json({ error: 'The learner needs to approve this draft in Classroom first.' }, 409);
          }
          version = lessonSchema.parse(JSON.parse(row.draft)).version;
          db.prepare('INSERT INTO editions (user_id, lesson_id, version, content) VALUES (?, ?, ?, ?)')
            .run(owner, lesson, version, row.draft);
        }
        db.prepare('UPDATE lessons SET draft=NULL, preview_id=NULL, published=? WHERE user_id=? AND id=?').run(version, owner, lesson);
      }
      if (action === 'publish' || action === 'assign') {
        if (!version) return c.json({ error: 'Publish a version first.' }, 409);
        db.prepare('UPDATE lessons SET visible=1, start_day=?, position=? WHERE user_id=? AND id=?')
          .run(body.startDay, body.position, owner, lesson);
      } else if (action === 'withdraw') {
        db.prepare('UPDATE lessons SET visible=0 WHERE user_id=? AND id=?').run(owner, lesson);
      }
      db.prepare('UPDATE lessons SET revision=revision+1, approved_revision=NULL WHERE user_id=? AND id=?').run(owner, lesson);
      return c.json({ id: lesson, version, revision: row.revision + 1 });
    });
  });
  app.get('/reports', (c) => {
    const { owner, reports } = c.get('grant');
    if (!reports) return c.json({ error: 'Reports are not enabled for this key.' }, 403);
    const id = c.req.query('id') ?? null;
    const rows = db.prepare(`WITH recent AS (
      SELECT rowid, shared_at, octet_length(value) AS bytes FROM shared_reports
      WHERE user_id = ? AND (? IS NULL OR lesson_id = ?) ORDER BY shared_at DESC, rowid DESC LIMIT 20
    ) SELECT shared_at, value FROM shared_reports WHERE user_id = ? AND rowid IN (
      SELECT rowid FROM (SELECT rowid, sum(bytes) OVER (ORDER BY shared_at DESC, rowid DESC) AS total FROM recent) WHERE total <= ?
    ) ORDER BY shared_at DESC, rowid DESC`).all(owner, id, id, owner, MAX_PROGRESS_BYTES);
    return c.json(rows.map(({ shared_at, value }) => ({ sharedAt: shared_at, ...JSON.parse(String(value)) })));
  });
  app.get('/goals', (c) => {
    const { owner, goals } = c.get('grant');
    if (!goals) return c.json({ error: 'Goals are not enabled for this key.' }, 403);
    const { settings, revision } = readSettings(db, owner);
    const languages = settings?.languages.map(({ id, name, tags }) => ({ id, name, tags: tags.filter((tag) => !tag.removed) }));
    return c.json({ revision, goals: settings?.goals ?? [], pinnedGoal: settings?.pinnedGoal ?? null, languages: languages ?? [] });
  });
  app.put('/goals', (c) => {
    const { owner, goals } = c.get('grant');
    if (!goals) return c.json({ error: 'Goals are not enabled for this key.' }, 403);
    const parsed = goalChange.safeParse(c.get('body'));
    if (!parsed.success) return c.json({ error: 'Invalid goal.', issues: problems(parsed.error) }, 422);
    const change = parsed.data;
    const { settings, revision } = readSettings(db, owner);
    if (!settings) return c.json({ error: 'Set up your ledger first.' }, 409);
    if (revision !== change.revision) return c.json(conflict, 409);
    if ('put' in change) {
      const { language, kind } = change.put;
      const pool = settings.languages.filter((one) => language === 'all' || language === one.id);
      if (!pool.length || (kind.startsWith('tag:') && !pool.some((one) => one.tags.some((tag) => !tag.removed && `tag:${tag.id}` === kind)))) {
        return c.json({ error: 'Choose a language or tag from goals.' }, 422);
      }
    } else {
      const target = 'remove' in change ? change.remove : change.pin;
      if (target && !settings.goals.some((one) => one.id === target)) return c.json(missing, 404);
    }
    const next = 'put' in change ? putGoal(settings, change.put) : 'remove' in change ? deleteGoal(settings, change.remove)
      : { ...settings, pinnedGoal: change.pin };
    if (!settingsSchema.safeParse(next).success) return c.json({ error: 'Check your goal limit.' }, 422);
    const saved = writeSettings(db, owner, revision, next);
    return saved ? c.json({ ...saved, goals: next.goals, pinnedGoal: next.pinnedGoal }) : c.json(conflict, 409);
  });
  app.all('*', (c) => c.json(missing, 404));
  return app;
};