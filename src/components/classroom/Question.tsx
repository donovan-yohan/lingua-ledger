import { Renderer } from '@openuidev/react-lang';
import { useLayoutEffect, useRef, useState } from 'react';
import type { Activity } from '../../../shared/docket.ts';
import { here, note, settled, strokeProblem, type Progress } from '../../../shared/learning.ts';
import { comparableText, openUI, typingTarget, type Lesson, type Step, type Strokes } from '../../../shared/lesson.ts';
import { Icon, Spot } from '../art';
import { Bar, IconButton } from '../controls';
import { Action } from './Actions';
import { library } from './catalog';
import { deskContext as Desk } from './useDesk';
import { fileBlob, useSound } from '../../lib/sound';

const spots: Record<Step['skill'], Activity> = {
  listen: 'listening', recognize: 'reading', observe: 'watching', write: 'writing', speak: 'speaking', type: 'writing',
};
interface Props {
  lesson: Lesson;
  progress: Progress;
  step: Step;
  mode: 'preview' | 'practice';
  round?: { index: number; total: number };
  saving: boolean;
  change: (progress: Progress) => Promise<boolean>;
  close: () => void;
  reading: boolean;
  toggleReading: () => void;
}

export const Question = ({ lesson, progress, step, mode, round, saving, change, close, reading, toggleReading }: Props) => {
  const preview = mode === 'preview';
  const history = here(progress);
  const done = history.find(settled);
  const hinted = history.some((event) => event.result === 'hint');
  const last = history.findLast((event) => event.result !== 'hint');
  const feedback = last?.stroke && lesson.strokeFeedback?.[last.stroke];
  const [showReading, setShowReading] = useState(false);
  const [response, respond] = useState(done?.choice ?? '');
  const [ink, draw] = useState<Strokes>([]);
  const model = step.view.find((part) => part.type === 'Listen');
  const [heard, setHeard] = useState(!model || !!done);
  const sound = useSound();
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  const exercise = useRef<HTMLDivElement>(null);
  const latest = history.at(-1)?.id;
  const focused = useRef(latest);
  useLayoutEffect(() => {
    if (saving || focused.current === latest) return;
    focused.current = latest;
    const sheet = exercise.current;
    if (!sheet) return;
    const primary = sheet.querySelector<HTMLElement>('footer .primary');
    const input = sheet.querySelector<HTMLElement>('.typed');
    const active = document.activeElement;
    if (active !== document.body && active !== primary && active !== input) return;
    const choice = sheet.querySelector<HTMLElement>('.choice[aria-checked="true"]') ?? sheet.querySelector<HTMLElement>('.choice');
    (done ? primary : input ?? choice)?.focus();
  }, [latest, done, saving]);
  const index = progress.queue.indexOf(step.id);
  const position = round ?? { index, total: progress.queue.length };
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
      ? comparableText(response) === typingTarget(lesson, step).text
      : choice === step.answer;
    const attempt = note(progress, step, right ? 'correct' : 'wrong', stroke ? { stroke } : choice);
    const saved = await change(attempt);
    if (!saved || right) return;
    respond('');
    if (model) {
      const id = lesson.cards.find((card) => card.id === model.card)?.audio;
      sound.play(fileBlob(lesson.assets.find((file) => file.id === id)!), 1, () => setHeard(true));
    }
  };
  const action = done || isModel ? (step.skill === 'speak' && !done ? 'speak' : 'next') : 'check';
  const immersive = !!lesson.immersion;
  const labels = lesson.immersion?.labels;
  const retry = feedback ?? step.retry;
  return (
    <Desk.Provider value={{
      lesson, step, sound, heard, onHeard: () => setHeard(true), hinted, hint: () => void change(note(progress, step, 'hint')),
      disabled: !heard || saving || !!done, correct: done?.result === 'correct', response, respond, confirm: () => void answer(), ink, draw,
      reading: immersive ? showReading : reading, toggleReading: immersive ? () => setShowReading(!showReading) : toggleReading,
    }}>
      <div className={`question${immersive ? ' immersive' : ''}`} data-listen-first={!heard || undefined}>
        <header className="lesson-head line">
          {preview ? <IconButton name="Close preview" icon="close" disabled={saving} onClick={close} /> :
            <Action compact action="pause" icon="close" disabled={saving} onClick={close} />}
          {preview && <b className="live">Preview</b>}
          <Bar to={position.index / position.total} label={labels?.progress ?? (round ? 'Review progress' : 'Lesson progress')} />
          {preview ? (
            <select aria-label="Preview step" value={step.id} onChange={(event) => void change({ ...progress, current: event.target.value })}>
              {lesson.steps.map((one, i) => <option value={one.id} key={one.id}>{i + 1}{one.prompt && ` · ${one.prompt}`}</option>)}
            </select>
          ) : !immersive && <small>{position.index + 1} / {position.total}</small>}
        </header>
        <div ref={exercise} className={`sheet exercise ${step.skill}`}>
          <h1 lang={step.prompt || labels?.question ? lesson.locale : 'en'} tabIndex={-1} ref={heading}
            className={step.prompt || step.sticker ? '' : 'silent'} aria-label={step.prompt ? undefined : `${labels?.question ?? 'Question'} ${position.index + 1}`}>
            {(!immersive || step.sticker) && <Spot activity={step.sticker ?? spots[step.skill]} />}{step.prompt}
          </h1>
          <Renderer response={openUI(step, done?.result === 'correct')} library={library} isStreaming={false} publishObservability={false} />
          <div className="feedback" role="status">
            {sound.error || (last?.result === 'wrong' ? (
              <span className="line retry" lang={retry || labels?.retry ? lesson.locale : 'en'} role={retry || !immersive ? undefined : 'img'}
                aria-label={retry || !immersive ? undefined : labels?.retry ?? 'Try again'}>
                <Icon name="retry" />{retry ?? (!immersive && 'Try again')}
              </span>
            ) : done?.result === 'correct' ? (
              <span className="line right" lang={step.correct || labels?.correct ? lesson.locale : 'en'} role={step.correct || !immersive ? undefined : 'img'}
                aria-label={step.correct || !immersive ? undefined : labels?.correct ?? 'Correct'}>
                <Icon name="check" />{step.correct ?? (!immersive && 'That’s it!')}
              </span>
            ) : null)}
          </div>
          <footer className="spread">
            {round ? <span /> : <Action compact action="previous" icon="prev" disabled={index === 0 || saving}
              onClick={() => change({ ...progress, current: progress.queue[index - 1] })} />}
            <Action action={action} icon={action === 'check' ? 'check' : 'next'} look="primary" onClick={answer}
              onKeyDown={(event) => { if (event.key === 'Enter' && event.repeat) event.preventDefault(); }}
              disabled={saving || sound.capture !== 'off' || (!done && !canCheck)} />
            <Action compact action="skip" icon="skip" disabled={saving || !!done} onClick={() => next(note(progress, step, 'skipped'))} />
          </footer>
        </div>
      </div>
    </Desk.Provider>
  );
};
