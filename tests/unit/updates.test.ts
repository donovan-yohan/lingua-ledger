import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { keepOffline, useSiteUpdate } from '../../src/lib/updates';

afterEach(() => { vi.unstubAllGlobals(); });

it('checks the new copy once it has replaced the old one, not while both are cached', async () => {
  const script = document.createElement('script');
  script.type = 'module';
  script.src = '/old.js';
  document.head.append(script);
  const controller = Object.assign(new EventTarget(), { state: 'activating' });
  const worker = Object.assign(new EventTarget(), { controller, register: () => Promise.reject() });
  vi.stubGlobal('navigator', { serviceWorker: worker });
  vi.stubGlobal('caches', { match: async () => new Response(controller.state === 'activated' ? '/new.js' : '/old.js') });
  try {
    const { result } = renderHook(useSiteUpdate);
    keepOffline();
    await act(async () => { worker.dispatchEvent(new Event('controllerchange')); });
    expect(result.current).toBe(false);
    controller.state = 'activated';
    await act(async () => { controller.dispatchEvent(new Event('statechange')); });
    await waitFor(() => expect(result.current).toBe(true));
  } finally {
    script.remove();
  }
});
