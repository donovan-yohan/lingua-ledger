import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import TimerModal from '../../src/components/TimerModal';
import { createSeedState } from '../../src/lib/seed';
import type { ActivityLog, AppState } from '../../src/lib/types';

const TimerHarness = () => {
  const initial = createSeedState();
  initial.activeTimer = {
    id: 'timer-regression',
    // oxlint-disable-next-line react/purity -- the fixture timer starts now
    startedAt: new Date().toISOString(),
    accumulatedSeconds: 120,
    languageIds: ['lang-es'],
    category: 'speaking',
    action: 'Timed Spanish conversation',
  };

  const [state, setState] = useState<AppState>(initial);
  const [open, setOpen] = useState(true);
  const [savedLogs, setSavedLogs] = useState<ActivityLog[]>([]);

  return (
    <>
      <TimerModal
        open={open}
        state={state}
        onClose={() => setOpen(false)}
        onSetTimer={(activeTimer) =>
          setState((current) => ({ ...current, activeTimer }))
        }
        onSave={(log) => setSavedLogs((current) => [...current, log])}
      />
      <output aria-label="Saved timer logs">{JSON.stringify(savedLogs)}</output>
      <output aria-label="Active timer id">{state.activeTimer?.id ?? 'none'}</output>
    </>
  );
};

describe('timer review regression', () => {
  it('keeps review open after updating the same timer and saves exactly one log', async () => {
    window.localStorage.clear();
    const user = userEvent.setup();
    render(<TimerHarness />);

    await user.click(
      await screen.findByRole('button', { name: 'Finish & review' }),
    );
    expect(
      await screen.findByText(/Timer finished\. Confirm action, duration, and allocation split/),
    ).toBeVisible();

    const save = screen.getByRole('button', { name: 'Save session' });
    await waitFor(() => expect(save).toBeEnabled());
    await user.click(save);

    await waitFor(() => {
      const logs = JSON.parse(
        screen.getByLabelText('Saved timer logs').textContent ?? '[]',
      ) as ActivityLog[];
      expect(logs).toHaveLength(1);
      expect(logs[0]).toMatchObject({
        action: 'Timed Spanish conversation',
        source: 'timer',
        durationMinutes: 2,
        languageAllocations: [{ languageId: 'lang-es', minutes: 2 }],
      });
      expect(screen.getByLabelText('Active timer id')).toHaveTextContent('none');
    });
  });
});
