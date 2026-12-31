import { useRef, useState } from 'react';
import { here, type Progress } from '../../../shared/learning.ts';
import { bookId, openReview, reviewQuestion, savePage, type ReviewItem } from '../../lib/classroom';
import { Question } from './Question';
import { TimedExercise } from './TimedExercise';

export interface Round {
  items: ReviewItem[];
  first: Awaited<ReturnType<typeof openReview>>;
}

export const DailyReview = ({ owner, round, close }: {
  owner: string; round: Round; close: (message?: string) => void;
}) => {
  const [current, setCurrent] = useState(round.first);
  const [index, setIndex] = useState(0);
  const [due, setDue] = useState(0);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const { volume, progress } = current;
  const { lesson } = volume;
  const step = lesson.steps.find((one) => one.id === progress.current)!;
  const change = async (next: Progress) => {
    if (pending.current) return false;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      // Keep the lesson's run, queue and cursor. Only the new answers belong in its notebook.
      const added = next.events.slice(progress.events.length).map((event) => ({ ...event, review: true as const }));
      let saved = volume;
      if (added.length) {
        const events = [...volume.progress.events, ...added];
        saved = await savePage(owner, volume, { ...volume.progress, events });
        setCurrent({ volume: saved, progress: { ...progress, events } });
      }
      if (next.current !== null) return true;
      const attempted = here({ ...progress, events: saved.progress.events });
      const remaining = due + Number(attempted.some((event) => event.result !== 'correct'));
      const upcoming = round.items[index + 1];
      if (!upcoming) {
        close(`Review finished · ${remaining ? `${remaining} still due` : `${round.items.length} recalled without help`}`);
        return true;
      }
      const same = bookId(upcoming.book) === bookId(round.items[index].book);
      setCurrent(same ? reviewQuestion(saved, upcoming) : await openReview(owner, upcoming));
      setDue(remaining);
      setReading(false);
      setIndex(index + 1);
      return true;
    } catch (e) {
      setError(e instanceof Error && !(e instanceof DOMException) ? e.message : 'Can’t save on this device.');
      return false;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  };
  return (
    <div className="page classroom">
      {error && <p role="alert">{error}</p>}
      <TimedExercise volume={round.first.volume} review close={() => close()}>
        <Question key={progress.run} lesson={lesson} progress={progress} step={step} mode="practice"
          round={{ index, total: round.items.length }} saving={saving} change={change} close={() => close()}
          reading={reading} toggleReading={() => setReading(!reading)} />
      </TimedExercise>
    </div>
  );
};
