import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { EXERCISE_CHECKPOINT } from '../../../shared/docket.ts';
import type { Language } from '../../../shared/settings.ts';
import { bookId, cover, type Volume } from '../../lib/classroom';
import { classroomTags, exerciseKey, lessonLanguage, prepareClassroom, suggestedLanguage } from '../../lib/classroomTime';
import { useOptionalPractice, type Practice } from '../../lib/practice';
import { Button } from '../controls';

interface Props {
  volume: Volume;
  preview?: boolean;
  review: boolean;
  close: () => void;
  children: ReactNode;
}

/** The clock belongs to the visit, not the question that remounts after each answer. */
export const TimedExercise = ({ volume, review, preview, close, children }: Props) => {
  const practice = useOptionalPractice();
  const { lesson, source } = volume;
  const [chosen, choose] = useState(() => !preview && practice ? lessonLanguage(practice.languages, lesson.locale) : undefined);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const scope = review ? 'review' : bookId(cover(lesson, source));
  const start = useEffectEvent((key: string, language: Language) => {
    if (!practice) return;
    const settings = prepareClassroom(practice.settings, language);
    if (settings !== practice.settings) {
      void practice.saveSettings((latest) => prepareClassroom(latest, language))
        .catch(() => setError('Couldn’t save the language or tags. Check Settings.'));
    }
    const target = settings.languages.find(({ id }) => id === language.id)!;
    return practice.exercise({
      key, activity: review ? 'vocabulary' : 'lesson', title: review ? 'Vocabulary review' : lesson.title,
      language: target.id, tags: classroomTags(target, review),
    });
  });
  useEffect(() => {
    if (!chosen) return;
    let active = true;
    let away = false;
    let key: string | undefined;
    let update: ReturnType<Practice['exercise']> | undefined;
    const show = () => {
      if (!active || !key || away) return;
      if (update) update(!document.hidden);
      else if (!document.hidden) update = start(key, chosen);
    };
    const hide = () => { away = true; update?.(false); };
    const restore = () => { away = false; show(); };
    const interact = (event: Event) => {
      if (!away && !document.hidden && event.target instanceof Element && event.target.closest('.question')) update?.(true, true);
    };
    void exerciseKey(scope).then((id) => { if (active) { key = id; show(); setReady(true); } })
      .catch(() => { if (active) setError('Couldn’t start timing this exercise.'); });
    const timer = window.setInterval(show, EXERCISE_CHECKPOINT);
    document.addEventListener('visibilitychange', show);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restore);
    const inputs = ['pointerdown', 'keydown', 'input', 'click'];
    for (const type of inputs) document.addEventListener(type, interact, true);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', show);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restore);
      for (const type of inputs) document.removeEventListener(type, interact, true);
      hide();
    };
  }, [chosen, scope]);

  if (practice && !preview && !chosen) {
    const { languages } = practice.settings;
    const option = suggestedLanguage(languages, lesson.locale);
    return (
      <section className="sheet face time-language">
        <h1>Which language are you practising?</h1>
        <p className="sub">Your time will count towards this language.</p>
        {(languages.length < 100 || !option.active) && <Button look="primary" onClick={() => choose(option)}>
          {option.active ? 'Add' : 'Turn on'} {option.name}
        </Button>}
        <select aria-label="Use a language from your ledger" value="" onChange={(event) => choose(practice.languages.find(({ id }) => id === event.target.value))}>
          <option disabled value="">Use a language from your ledger</option>
          {practice.languages.map(({ name, id }) => <option key={id} value={id}>{name}</option>)}
        </select>
        <Button onClick={close}>Back to classroom</Button>
      </section>
    );
  }
  if (chosen && !ready && !error) return <div aria-busy="true" />;
  return <>{error && <p role="alert">{error}</p>}{children}</>;
};
