import type { ComponentProps } from 'react';
import { shows, type Face, type Card, type Lesson } from '../../../shared/lesson.ts';
import { Picture } from './illustrations';
import { useAction, type Label } from './useDesk';
import { Button } from '../controls';
import type { IconName } from '../art';

export const FaceView = ({ mode, card, lesson, option }: { mode: Face; card: Card; lesson: Lesson; option?: boolean }) => (
  <>
    {shows(mode, 'picture') && <Picture picture={card.picture!} assets={lesson.assets} grouped={option} />}
    {shows(mode, 'text') && <b className={Array.from(card.text!).length > 3 ? 'phrase' : ''}>{card.text}</b>}
    {shows(mode, 'reading') && <span className="phonetic">{card.reading}</span>}
  </>
);

interface ActionProps extends Omit<ComponentProps<typeof Button>, 'children' | 'title'> {
  action: Label;
  icon: IconName;
  compact?: boolean;
}
export const Action = ({ action, compact, ...rest }: ActionProps) => {
  const { name, text, lang } = useAction(action);
  return <Button title={compact && text === name ? name : undefined} aria-label={name} lang={lang} {...rest}>{!compact && text}</Button>;
};
