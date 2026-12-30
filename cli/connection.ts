import { z } from 'zod';

export const siteOrigin = (url: string) => {
  const address = URL.parse(url);
  if (!address || address.username || address.password || address.pathname !== '/' || address.search || address.hash ||
      (address.protocol !== 'https:' && !(address.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname)))) return null;
  return address.origin;
};

const key = z.string().regex(/^ll_[\w-]{43}$/);
const candidate = z.strictObject({ id: z.uuid(), token: key, expires: z.int().positive() });

/** Called by a key manager, not a shell command. Keep the working key until the learner confirms. */
export async function requestReplacement(url: string, currentKey: string, savePending: (value: z.infer<typeof candidate>) => Promise<void>) {
  const site = siteOrigin(url);
  if (!site || !key.safeParse(currentKey).success) throw new Error('Check the site and current teaching key.');
  const options = { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(30_000) } as const;
  const access = await fetch(`${site}/api/agent/access?renew=1`, {
    ...options, headers: { Authorization: `Bearer ${currentKey}`, Origin: site },
  });
  if (!access.ok) throw new Error('Check the current teaching key.');
  const ticket = z.object({ renewal: z.uuid() }).safeParse(await access.json().catch(() => null));
  if (!ticket.success) throw new Error('A replacement link is not available.');
  const reply = await fetch(`${site}/api/teacher-requests`, {
    ...options, method: 'POST', headers: { Origin: site, 'Content-Type': 'application/json' }, body: JSON.stringify(ticket.data),
  });
  const pending = candidate.safeParse(await reply.json().catch(() => null));
  if (reply.status !== 201 || !pending.success || pending.data.expires <= Date.now()) throw new Error('Could not request a replacement key.');
  const { id, expires } = pending.data;
  await savePending(pending.data);
  return { approval: `${site}/teacher/${id}`, expires };
}
