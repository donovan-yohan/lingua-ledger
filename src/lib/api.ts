export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let learnerId: string | null = null;
/** Every later request is made for this person, or refused if someone else has signed in. */
export const actAs = (id: string | null): void => { learnerId = id; };
export const learnerHeader = (id: string | null = learnerId): Record<string, string> => (id ? { 'X-Ledger-User': id } : {});
export const backupUrl = (): string => `/api/backup?user=${encodeURIComponent(learnerId ?? '')}`;

/** A connection that is there but silent counts as none after `patience` milliseconds. */
export const api = async <Result>(path: string, method = 'GET', body?: unknown, patience = 30_000, owner = learnerId): Promise<Result> => {
  let response: Response;
  let value: unknown;
  try {
    response = await fetch(path, {
      method,
      headers: { ...learnerHeader(owner), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(patience),
    });
    value = response.headers.get('content-type')?.includes('json') ? await response.json() : null;
  } catch {
    throw new ApiError(0, 'You seem to be offline. Try again in a moment.');
  }
  if (!response.ok) {
    const message = (value as { error?: string } | null)?.error ?? 'Something went wrong. Please try again.';
    throw new ApiError(response.status, message);
  }
  return value as Result;
};
