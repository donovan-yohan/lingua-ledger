import { createContext, useContext } from 'react';
import type { Lesson, Step, Strokes } from '../../../shared/lesson.ts';
import type { Sound } from '../../lib/sound';

interface Desk {
  lesson: Lesson;
  step: Step;
  sound: Sound;
  heard: boolean;
  onHeard: () => void;
  hinted: boolean;
  correct: boolean;
  hint: () => void;
  disabled: boolean;
  response: string;
  respond: (value: string) => void;
  confirm: () => void;
  ink: Strokes;
  draw: (value: Strokes) => void;
  reading: boolean;
  toggleReading: () => void;
}
export const deskContext = createContext<Desk | null>(null);
export const useDesk = () => {
  const desk = useContext(deskContext);
  if (!desk) throw new Error('Open the lesson first.');
  return desk;
};

export type Label = Exclude<keyof NonNullable<NonNullable<Lesson['immersion']>['labels']>, 'question' | 'progress' | 'correct' | 'retry'>;
const names = {
  listen: 'Listen', slow: 'Listen slowly', next: 'Next', check: 'Check', speak: 'I said it', hint: 'Hint', undo: 'Undo',
  record: 'Record', retake: 'Retake', stop: 'Stop', cancel: 'Cancel', playBack: 'Play back', deleteRecording: 'Delete recording',
  previous: 'Previous', skip: 'Skip', pause: 'Pause lesson', exit: 'Exit sample', replay: 'Replay strokes', clear: 'Clear', pronunciation: 'Pronunciation', answer: 'Answer',
} satisfies Record<Label, string>;
export const useAction = (action: Label) => {
  const { lesson, step } = useDesk();
  const name = lesson.immersion?.labels?.[action];
  const text = lesson.immersion ? step.controls === 'labels' && name : names[action];
  return { name: name ?? names[action], text, lang: name ? lesson.locale : 'en' };
};
