import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import LanguageGoalsManager from '../../src/components/LanguageGoalsManager';
import { createSeedState } from '../../src/lib/seed';
import type { AppState } from '../../src/lib/types';

afterEach(cleanup);

const ManagerHarness = ({ initialState }: { initialState?: AppState }) => {
  const [state, setState] = useState<AppState>(() => initialState ?? createSeedState());

  return (
    <LanguageGoalsManager
      state={state}
      onAddLanguage={(language) =>
        setState((current) => ({
          ...current,
          languages: [...current.languages, language],
          profiles: current.profiles.map((profile) =>
            profile.id === current.currentProfileId
              ? {
                  ...profile,
                  languageIds: [...profile.languageIds, language.id],
                }
              : profile,
          ),
          preferences: {
            ...current.preferences,
            defaultLanguageIds: [
              ...current.preferences.defaultLanguageIds,
              language.id,
            ],
          },
        }))
      }
      onUpdateLanguage={(languageId, patch) =>
        setState((current) => ({
          ...current,
          languages: current.languages.map((language) =>
            language.id === languageId
              ? { ...language, ...patch, id: language.id }
              : language,
          ),
        }))
      }
      onCreateGoal={(goal) =>
        setState((current) => ({
          ...current,
          goals: [...current.goals, goal],
        }))
      }
      onDeleteGoal={(goalId) =>
        setState((current) => ({
          ...current,
          goals: current.goals.filter((goal) => goal.id !== goalId),
        }))
      }
    />
  );
};

describe('language and goal management', () => {
  it('searches a broad catalog and fills a language without limiting additions', async () => {
    const user = userEvent.setup();
    render(<ManagerHarness />);

    await user.type(screen.getByLabelText('Find a language'), 'Korean');
    await user.click(screen.getByRole('button', { name: /Korean.*한국어.*ko/i }));

    expect(screen.getByLabelText('Language name')).toHaveValue('Korean');
    expect(screen.getByLabelText('Native name')).toHaveValue('한국어');
    expect(screen.getByLabelText('Language code')).toHaveValue('ko');
    await user.click(screen.getByRole('button', { name: 'Add language' }));
    expect(await screen.findByRole('heading', { name: 'Korean' })).toBeVisible();
  });

  it('adds a fourth language, edits its weekly target, and creates/deletes a multi-language goal', async () => {
    const user = userEvent.setup();
    render(<ManagerHarness />);

    expect(screen.getByRole('heading', { name: 'Spanish' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Japanese' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'French' })).toBeVisible();

    await user.type(screen.getByLabelText('Language name'), 'German');
    await user.type(screen.getByLabelText('Native name'), 'Deutsch');
    await user.type(screen.getByLabelText('Language code'), 'de');
    await user.selectOptions(screen.getByLabelText('Starting level'), 'A1');
    const startingTarget = screen.getByLabelText('Weekly target (minutes)');
    await user.clear(startingTarget);
    await user.type(startingTarget, '180');
    await user.click(screen.getByRole('button', { name: 'Add language' }));

    expect(await screen.findByRole('heading', { name: 'German' })).toBeVisible();
    const germanTarget = screen.getByRole('spinbutton', {
      name: 'Weekly target for German',
    });
    expect(germanTarget).toHaveValue(180);
    await user.clear(germanTarget);
    await user.type(germanTarget, '240');
    await waitFor(() => expect(germanTarget).toHaveValue(240));

    const title = 'Spanish and German speaking week';
    await user.type(screen.getByLabelText('Goal title'), title);
    await user.type(
      screen.getByLabelText('Goal description'),
      'Share one weekly target across both active languages.',
    );
    const goalTarget = screen.getByLabelText('Goal target');
    await user.clear(goalTarget);
    await user.type(goalTarget, '300');
    await user.selectOptions(
      screen.getByLabelText('Activity category (optional)'),
      'speaking',
    );
    await user.selectOptions(screen.getByLabelText('Goal visibility'), 'followers');
    const germanGoalLanguage = screen.getByRole('checkbox', {
      name: 'Goal language German',
    });
    await user.click(germanGoalLanguage);
    expect(screen.getByRole('checkbox', { name: 'Goal language Spanish' })).toBeChecked();
    expect(germanGoalLanguage).toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Create goal' }));

    const goalHeading = await screen.findByRole('heading', { name: title });
    const goalCard = goalHeading.closest('article');
    expect(goalCard).not.toBeNull();
    expect(within(goalCard!).getByText('Spanish')).toBeVisible();
    expect(within(goalCard!).getByText('German')).toBeVisible();
    expect(within(goalCard!).getByText(/300 Minutes/)).toBeVisible();

    await user.click(within(goalCard!).getByRole('button', { name: `Delete ${title}` }));
    expect(within(goalCard!).getByText(new RegExp(`Delete “${title}”`))).toBeVisible();
    await user.click(
      within(goalCard!).getByRole('button', {
        name: `Confirm delete ${title}`,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('heading', { name: title })).not.toBeInTheDocument(),
    );
  });

  it('rejects duplicate language identity and reversed goal dates', async () => {
    const user = userEvent.setup();
    render(<ManagerHarness />);

    await user.type(screen.getByLabelText('Language name'), 'German');
    await user.type(screen.getByLabelText('Native name'), 'Deutsch');
    await user.type(screen.getByLabelText('Language code'), 'es');
    await user.click(screen.getByRole('button', { name: 'Add language' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Language code es already exists.',
    );

    await user.type(screen.getByLabelText('Goal title'), 'Impossible timeline');
    await user.type(
      screen.getByLabelText('Goal description'),
      'This should be rejected until its dates are corrected.',
    );
    fireEvent.change(screen.getByLabelText('Start date'), {
      target: { value: '2026-07-10' },
    });
    fireEvent.change(screen.getByLabelText('End date'), {
      target: { value: '2026-07-09' },
    });
    await user.click(screen.getByRole('button', { name: 'Create goal' }));
    expect(screen.getAllByRole('alert').at(-1)).toHaveTextContent(
      'Goal end date cannot be before its start date.',
    );
  });

  it('does not allow the final active language to be deactivated', () => {
    const state = createSeedState();
    state.languages = state.languages.map((language, index) => ({
      ...language,
      active: index === 0,
    }));
    render(<ManagerHarness initialState={state} />);

    expect(screen.getByRole('checkbox', { name: 'Active Spanish' })).toBeDisabled();
    expect(screen.getByText('At least one language must remain active.')).toBeVisible();
    expect(screen.getByRole('checkbox', { name: 'Active Japanese' })).toBeEnabled();
  });
});
