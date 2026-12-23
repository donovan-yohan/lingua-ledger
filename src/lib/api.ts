export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const api = async <Result>(path: string, method = 'GET', body?: unknown): Promise<Result> => {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, 'You seem to be offline. Try again in a moment.');
  }
  const value: unknown = response.headers.get('content-type')?.includes('json') ? await response.json() : null;
  if (!response.ok) {
    const message = (value as { error?: string } | null)?.error ?? 'Something went wrong. Please try again.';
    throw new ApiError(response.status, message);
  }
  return value as Result;
};
