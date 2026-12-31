import { createReadStream, readFileSync, statSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { MAX_LESSON_BYTES, art, assetSchema, components, fields, lessonId, lessonSchema, problems, skill, stickers, wholeMode } from '../shared/lesson.ts';

import { immersionExample } from '../examples/immersion.ts';
import { MAX_PROGRESS_BYTES, reportCursor } from '../shared/learning.ts';
import { siteOrigin } from './connection.ts';
import { presentation } from './presentation.ts';
import { ReviewError, reviewPlan, revisionLesson } from './review.ts';

const help = {
  local: ['plan COMMAND [ARGS]', 'catalog', 'schema', 'prompt teach|draft|design|review', 'example [immersion|parts]', 'asset ID FILE MIME --source TEXT --license TEXT', 'validate FILE', 'render FILE'],
  lessons: ['access', 'lessons', 'get ID [draft|VERSION]', 'draft FILE --rev N', 'preview ID', 'publish ID --reviewed --rev N [--day YYYY-MM-DD] [--position N]',
    'assign ID --rev N [--day YYYY-MM-DD] [--position N]', 'withdraw ID --rev N', 'discard ID --rev N'],
  goals: ['goals', 'goal FILE --rev N', 'pin ID --rev N', 'unpin --rev N', 'remove-goal ID --rev N'],
  review: ['reports [ID]', 'reports --time', 'reports --next CURSOR', 'review REPORTS', 'revise SOURCE REPORTS NEW_ID TITLE',
    'Use - for reports on standard input. When an edition spans pages, run review or revise with --more PAGE for each additional part.'],
  publication: 'Drafts stay out of Classroom. Check your work, then publish the saved revision to queue it now or on --day. --reviewed is your check as the teacher. See ll prompt teach.',
  connection: 'LL_URL and LL_TOKEN. Use --rev 0 for a new draft. Read the current revision before editing.',
};

const fail = (error: string, details: object = {}): never => {
  throw Object.assign(new Error(error), { details });
};
const file = (path: string) => {
  const info = statSync(path);
  if (!info.isFile() || info.size > MAX_LESSON_BYTES) fail('Choose a file up to 8 MiB.');
  return readFileSync(path);
};
const json = (bytes: Buffer): unknown => {
  try { return JSON.parse(bytes.toString('utf8')); } catch { return fail('Invalid JSON.'); }
};
// Allow the page envelope and continuation on a full-size notebook.
const readPage = async (path: string) => {
  const limit = MAX_PROGRESS_BYTES + 1024;
  if (path !== '-' && !statSync(path).isFile()) return fail('Choose a report file or use - for standard input.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of path === '-' ? process.stdin : createReadStream(path)) {
    size += chunk.length;
    if (size > limit) return fail('Use a smaller report export.');
    chunks.push(chunk);
  }
  return json(Buffer.concat(chunks));
};
const reports = async (path: string, more: string[] = []) => {
  if (!more.length) return readPage(path);
  const parts: unknown[] = [];
  for (const source of [path, ...more]) {
    const page = await readPage(source);
    if (!Array.isArray(page) || page.length !== 1 || !page[0]?.part) return fail('Use --more only for parts of one edition.');
    parts.push(page[0]);
  }
  return parts;
};
const parse = <T>(schema: z.ZodType<T>, data: unknown): T => {
  const result = schema.safeParse(data);
  return result.success ? result.data : fail('Validation failed.', { issues: problems(result.error) });
};
const number = (value: string | undefined, flag: string) => {
  if (!value || !/^\d{1,10}$/.test(value)) return fail(`Use ${flag} with a nonnegative integer.`);
  return Number(value);
};
const origin = () => siteOrigin(process.env.LL_URL ?? '') ?? fail('Set LL_URL to the HTTPS site origin or a loopback test server.');
const request = async (path: string, method = 'GET', body?: unknown): Promise<unknown> => {
  const site = origin();
  const token = process.env.LL_TOKEN;
  if (!token || !/^ll_[\w-]{43}$/.test(token)) return fail('Set LL_TOKEN to an active teaching key.');
  const response = await fetch(`${site}/api/agent/${path}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(30_000),
    headers: { Authorization: `Bearer ${token}`, Origin: site, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => fail('No confirmed response. Read the current revision before retrying.'));
  const value = await response.json().catch(() => fail('Expected a JSON response.'));
  if (!response.ok) fail(value.error ?? 'Request failed.', { status: response.status, issues: value.issues });
  return value;
};

const run = async () => {
  const plan = process.argv[2] === 'plan';
  const { positionals: [command = 'help', ...args], values } = parseArgs({
    args: process.argv.slice(plan ? 3 : 2), allowPositionals: true, options: {
      rev: { type: 'string' }, day: { type: 'string' }, position: { type: 'string' }, reviewed: { type: 'boolean' },
      time: { type: 'boolean' }, next: { type: 'string' }, more: { type: 'string', multiple: true },
      source: { type: 'string' }, license: { type: 'string' }, help: { type: 'boolean' },
    },
  });
  const check = (min: number, max = min, flags: string[] = []) => {
    if (args.length < min || args.length > max || Object.keys(values).some((key) => !flags.includes(key))) fail('Check arguments with ll help.');
  };
  const revision = () => number(values.rev, '--rev');
  const [first, second] = args;
  const send = async (path: string, method = 'GET', body?: unknown) => {
    if (plan) return { method, path, body };
    const reply = await request(path, method, body);
    if (command === 'draft') {
      const receipt = parse(z.looseObject({ preview: z.uuid() }), reply);
      return { ...receipt, preview: `${origin()}/classroom/preview/${receipt.preview}` };
    }
    if (path !== 'lessons') return reply;
    const rows = parse(z.array(z.looseObject({
      id: lessonId, revision: z.int(), preview: z.uuid().nullable(), publisher: z.object({ directPublishing: z.boolean().optional(), approvalRequired: z.boolean() }),
    })), reply);
    if (command === 'lessons') return rows;
    const row = rows.find(({ id }) => id === first);
    if (!row?.preview) return fail('No current draft.');
    return { id: first, revision: row.revision, preview: `${origin()}/classroom/preview/${row.preview}` };
  };
  if (values.help || command === 'help') return help;
  switch (command) {
    case 'catalog': return { format: 'lingua-lesson/1', components, skills: skill.options, stickers, art,
      faces: fields, immersion: {
        start: 'Set immersion: {}. Omit prompt, retry and correct for icons only. Add native immersion.labels and opt in per step with controls: labels.',
        timing: 'Choose.when: start or heard. Hint.when: asked or missed. Reveal: after a correct answer. Word.reading: hidden, toggle or shown.',
        example: 'll example immersion',
      },
      parts: {
        example: 'll example parts', modes: wholeMode.options,
        start: 'Give the whole card a composition with 2–6 parts. Each names a card, face mode and optional label. Use Parts only when teaching or confirming the whole.',
        text: 'Join each part’s form (default: card text) to spell the whole exactly. Keep spaces and whole graphemes. Optional readings give one run per part and must join to the whole reading.',
        strokes: 'For parts inside a glyph, assign every numbered stroke of the whole to one part. Start at 1.',
      },
      pictures: [{ sticker: 'reading', alt: 'An open book' }, { art: 'apple', count: 2, alt: 'Two apples' }, { asset: 'garden', alt: 'A garden' }],
      style: 'One cue, one action. Short prompts, no explanations. See ll prompt design.' };
    case 'prompt': {
      check(1);
      const task = parse(z.enum(['teach', 'draft', 'design', 'review']), first);
      const folder = task === 'design' ? 'lingua-ledger-design' : 'lingua-ledger-teacher';
      const file = new URL(`../skills/${folder}/templates/${task}.md`, import.meta.url);
      return { task, prompt: readFileSync(file, 'utf8').trim() };
    }
    case 'schema': return z.toJSONSchema(lessonSchema);
    case 'example': {
      check(0, 1);
      if (first === 'parts') return parse(lessonSchema, json(readFileSync(new URL('../examples/parts.json', import.meta.url))));
      const example = parse(lessonSchema, json(readFileSync(new URL('../examples/xiaoxuetang-day-1.json', import.meta.url))));
      if (!args.length) return example;
      parse(z.literal('immersion'), first);
      return parse(lessonSchema, immersionExample(example));
    }
    case 'asset': {
      check(3, 3, ['source', 'license']);
      return parse(assetSchema, { id: first, mime: args[2], data: file(second).toString('base64'), source: values.source, license: values.license });
    }
    case 'review': check(1, 1, ['more']); return reviewPlan(await reports(first, values.more));
    case 'revise': {
      check(4, 4, ['more']);
      const source = parse(lessonSchema, json(file(first)));
      return parse(lessonSchema, revisionLesson(source, await reports(second, values.more), args[2], args[3]));
    }
    case 'validate': case 'render': case 'draft': {
      check(1, 1, command === 'draft' ? ['rev'] : []);
      const lesson = parse(lessonSchema, json(file(first)));
      if (command === 'validate') return { valid: true, id: lesson.id, version: lesson.version, steps: lesson.steps.length, assets: lesson.assets.length };
      if (command === 'render') return lesson.steps.map((step) => presentation(lesson, step));
      return send(`lessons/${lesson.id}`, 'PUT', { lesson, revision: revision() });
    }
    case 'lessons': case 'goals': case 'access': check(0); return send(command);
    case 'preview': check(1); parse(lessonId, first); return send('lessons');
    case 'reports': {
      if (values.time) { check(0, 0, ['time']); return send('reports?id=_time'); }
      if (values.next !== undefined) {
        check(0, 0, ['next']);
        return send(`reports?id=${parse(z.string().regex(reportCursor), values.next)}`);
      }
      check(0, 1);
      return send(first ? `reports?id=${parse(lessonId, first)}` : 'reports');
    }
    case 'get': {
      check(1, 2);
      const suffix = second === undefined ? '' : `?version=${second === 'draft' ? second : number(second, 'VERSION')}`;
      return send(`lessons/${parse(lessonId, first)}${suffix}`);
    }
    case 'publish': case 'assign': {
      check(1, 1, command === 'publish' ? ['rev', 'day', 'position', 'reviewed'] : ['rev', 'day', 'position']);
      if (command === 'publish' && !values.reviewed) fail('Check the saved revision as the teacher, then pass --reviewed.');
      return send(`lessons/${parse(lessonId, first)}/${command}`, 'POST', {
        revision: revision(), reviewed: values.reviewed, startDay: values.day === undefined ? null : parse(z.iso.date(), values.day),
        position: number(values.position ?? '0', '--position'),
      });
    }
    case 'withdraw': case 'discard':
      check(1, 1, ['rev']);
      return send(`lessons/${parse(lessonId, first)}/${command}`, 'POST', { revision: revision() });
    case 'goal': case 'pin': case 'unpin': case 'remove-goal': {
      const count = command === 'unpin' ? 0 : 1;
      check(count, count, ['rev']);
      const change = command === 'goal' ? { put: json(file(first)) } : command === 'remove-goal' ? { remove: first } : { pin: first ?? null };
      return send('goals', 'PUT', { revision: revision(), ...change });
    }
    default: return fail('Unknown command. Run ll help.');
  }
};

try {
  const result = await run();
  if (process.stdout.isTTY) console.log(JSON.stringify(result, null, 2));
  else process.stdout.write(JSON.stringify(result));
} catch (error) {
  const problem = error instanceof Error && 'details' in error && typeof error.details === 'object'
    ? { error: error.message, ...error.details }
    : { error: error instanceof ReviewError ? error.message : 'Check the arguments and file path. Run ll help.' };
  console.error(JSON.stringify(problem));
  process.exitCode = 1;
}
