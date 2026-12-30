import { Renderer } from '@openuidev/react-lang';
import { useLayoutEffect, useRef, useState } from 'react';
import type { Activity } from '../../../shared/docket.ts';
import { here, note, settled, strokeProblem, type Progress } from '../../../shared/learning.ts';
import { openUI, type Lesson, type Step, type Strokes } from '../../../shared/lesson.ts';
import { Icon, Spot } from '../art';
import { Bar, Button, IconButton } from '../controls';
import { deskContext as Desk, library } from './catalog';
import { fileBlob, useSound } from '../../lib/sound';

const spots: Record<Step['skill'], Activity> = {
  listen: 'listening', recognize: 'reading', observe: 'watching', write: 'writing', speak: 'speaking', type: 'writing',
};
interface Props {
  lesson: Lesson;
  progress: Progress;
  step: Step;
  preview: boolean;
  saving: boolean;
  change: (progress: Progress) => Promise<boolean>;
  close: () => void;
  reading: boolean;
  toggleReading: () => void;
}

export const Question = ({ lesson, progress, step, preview, saving, change, close, reading, toggleReading }: Props) => {
  const history = here(progress);
  const done = history.find(settled);
  const hinted = history.some((event) => event.result === 'hint');
  const last = history.at(-1);
  const feedback = last?.stroke && lesson.strokeFeedback?.[last.stroke];
  const [response, respond] = useState(done?.choice ?? '');
  const [ink, draw] = useState<Strokes>([]);
  const model = step.view.find((part) => part.type === 'Listen');
  const [heard, setHeard] = useState(!model || !!done);
  const sound = useSound();
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const index = progress.queue.indexOf(step.id);
  const next = (updated: Progress) => change({ ...updated, current: progress.queue[index + 1] ?? null });
  const item = lesson.cards.find((card) => card.id === step.item)!;
  const isModel = step.skill === 'observe' || step.skill === 'speak';
  const canCheck = heard && (isModel || (step.skill === 'write' ? ink.length > 0 : response.trim().length > 0));
  const answer = async () => {
    if (saving) return;
    if (done) { await next(progress); return; }
    if (!canCheck || sound.capture !== 'off') return;
    if (isModel) {
      await next(note(progress, step, step.skill === 'speak' ? 'spoken' : 'seen'));
      return;
    }
    const choice = step.skill === 'listen' || step.skill === 'recognize' ? response : undefined;
    const stroke = step.skill === 'write' ? strokeProblem(item.strokes!, ink) : null;
    const right = step.skill === 'write' ? !stroke : step.skill === 'type'
      ? response.trim().normalize() === lesson.cards.find((card) => card.id === step.answer)?.text?.normalize()
      : choice === step.answer;
    const saved = await change(note(progress, step, right ? 'correct' : 'wrong', stroke ? { stroke } : choice));
    if (!saved || right) return;
    respond('');
    if (model) {
      const id = lesson.cards.find((card) => card.id === model.card)?.audio;
      sound.play(fileBlob(lesson.assets.find((file) => file.id === id)!), 1, () => setHeard(true));
    }
  };
  const action = done || isModel ? (step.skill === 'speak' && !done ? 'I said it' : 'Next') : 'Check';
  return (
    <div className="question">
      <header className="lesson-head line">
        <IconButton name={preview ? 'Close preview' : 'Pause lesson'} icon="close" disabled={saving} onClick={close} />
        {preview && <b className="live">Preview</b>}
        <Bar to={index / progress.queue.length} label="Lesson progress" />
        {preview ? (
          <select aria-label="Preview step" value={step.id} onChange={(event) => void change({ ...progress, current: event.target.value })}>
            {lesson.steps.map((one, i) => <option value={one.id} key={one.id}>{i + 1} · {one.prompt}</option>)}
          </select>
        ) : <small>{index + 1} / {progress.queue.length}</small>}
      </header>
      <div className={`sheet exercise ${step.skill}`}>
        <h1 lang={lesson.locale} tabIndex={-1} ref={heading}><Spot activity={step.sticker ?? spots[step.skill]} />{step.prompt}</h1>
        <Desk.Provider value={{
          lesson, step, sound, heard, onHeard: () => setHeard(true), hinted, hint: () => void change(note(progress, step, 'hint')),
          disabled: !heard || saving || !!done, response, respond, ink, draw, reading, toggleReading,
        }}>
          <Renderer response={openUI(step)} library={library} isStreaming={false} publishObservability={false} />
        </Desk.Provider>
        <div className="feedback" role="status">
          {sound.error || (last?.result === 'wrong' ? (
            <span className="line retry" lang={feedback || step.retry ? lesson.locale : 'en'}><Icon name="back" />{feedback ?? step.retry ?? 'Try again'}</span>
          ) : done?.result === 'correct' ? (
            <span className="line right" lang={step.correct ? lesson.locale : 'en'}><Icon name="check" />{step.correct ?? 'That’s it!'}</span>
          ) : null)}
        </div>
        <footer className="spread">
          <IconButton name="Previous" icon="prev" disabled={index === 0 || saving}
            onClick={() => change({ ...progress, current: progress.queue[index - 1] })} />
          <Button icon={action === 'Check' ? 'check' : 'next'} look="primary" onClick={answer}
            disabled={saving || sound.capture !== 'off' || (!done && !canCheck)}>{action}</Button>
          <IconButton name="Skip" icon="skip" disabled={saving || !!done} onClick={() => next(note(progress, step, 'skipped'))} />
        </footer>
      </div>
    </div>
  );
};
