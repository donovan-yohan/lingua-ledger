import { createLibrary, defineComponent } from '@openuidev/react-lang';
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio';
import { createContext, useContext, useState } from 'react';
import { z } from 'zod';
import { components, lessonId, type Lesson, type Step, type Strokes } from '../../../shared/lesson.ts';
import type { Sound } from '../../lib/sound';
import { Icon } from '../art';
import { Button } from '../controls';
import { Picture } from './illustrations';
import { Player, Recorder } from './SoundControls';
import { Writing } from './Writing';

interface Desk {
  lesson: Lesson;
  step: Step;
  sound: Sound;
  heard: boolean;
  onHeard: () => void;
  hinted: boolean;
  hint: () => void;
  disabled: boolean;
  response: string;
  respond: (value: string) => void;
  ink: Strokes;
  draw: (value: Strokes) => void;
  reading: boolean;
  toggleReading: () => void;
}
export const deskContext = createContext<Desk | null>(null);
const useDesk = () => {
  const desk = useContext(deskContext);
  if (!desk) throw new Error('Open the lesson first.');
  return desk;
};
const cardIn = (lesson: Lesson, id: string) => lesson.cards.find((one) => one.id === id)!;

const face = z.enum(['picture', 'word']);
// OpenUI names components by schema identity, even when the fields are identical.
const single = () => z.object({ card: lessonId });
const Illustration = defineComponent({
  name: 'Picture', description: components.Picture, props: single(),
  component: function ShowPicture({ props }) {
    const { lesson } = useDesk();
    return <Picture picture={cardIn(lesson, props.card).picture!} assets={lesson.assets} />;
  },
});
const Listen = defineComponent({
  name: 'Listen', description: components.Listen, props: single(),
  component: function Hear({ props }) {
    const { lesson, sound, onHeard } = useDesk();
    const id = cardIn(lesson, props.card).audio;
    return <Player asset={lesson.assets.find((file) => file.id === id)!} sound={sound} onHeard={onHeard} />;
  },
});
const Word = defineComponent({
  name: 'Word', description: components.Word, props: single(),
  component: function Reveal({ props }) {
    const { lesson, heard, reading, toggleReading } = useDesk();
    if (!heard) return <div className="word waiting" aria-hidden="true"><Icon name="dots" /></div>;
    const card = cardIn(lesson, props.card);
    return (
      <div className="word" lang={lesson.locale}>
        <b className={Array.from(card.text!).length > 5 ? 'phrase' : ''}>{card.text}</b>
        {card.reading && <Button className="reading" title="Pronunciation" aria-label="Pronunciation" aria-pressed={reading} onClick={toggleReading}>
          {reading ? card.reading : <Icon name="reading" />}
        </Button>}
      </div>
    );
  },
});

const shuffled = (values: string[]) => {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};
const Choose = defineComponent({
  name: 'Choose', description: components.Choose, props: z.object({ mode: face, cards: z.array(lessonId) }),
  component: function Options({ props }) {
    const { lesson, response, respond, disabled, step } = useDesk();
    const [order] = useState(() => shuffled(props.cards));
    return (
      <RadioGroup className={`answers count-${order.length}`} aria-label={step.prompt} value={response || null}
        onValueChange={(value) => respond(value ?? '')} disabled={disabled}>
        {order.map((id) => {
          const card = cardIn(lesson, id);
          return (
            <Radio key={id} value={id} className="tool choice" lang={props.mode === 'word' ? lesson.locale : undefined}
              aria-label={props.mode === 'picture' ? card.picture!.alt : card.text}>
              {props.mode === 'picture' ? <Picture picture={card.picture!} assets={lesson.assets} grouped /> :
                <b className={Array.from(card.text!).length > 3 ? 'phrase' : ''}>{card.text}</b>}
              <RadioIndicator className="chosen"><Icon name="check" /></RadioIndicator>
            </Radio>
          );
        })}
      </RadioGroup>
    );
  },
});
const Write = defineComponent({
  name: 'Write', description: components.Write, props: z.object({ guided: z.boolean() }),
  component: function Pen({ props }) {
    const { lesson, step, ink, draw, disabled } = useDesk();
    return <Writing model={props.guided ? cardIn(lesson, step.item).strokes : undefined} ink={ink} draw={draw} disabled={disabled} />;
  },
});
const Type = defineComponent({
  name: 'Type', description: components.Type, props: z.object({}),
  component: function Keyboard() {
    const { response, respond, disabled, lesson } = useDesk();
    return <input className="typed" aria-label="Answer" lang={lesson.locale} value={response} maxLength={120} autoComplete="off"
      autoCorrect="off" spellCheck={false} disabled={disabled} onChange={(e) => respond(e.target.value)} />;
  },
});
const RecordVoice = defineComponent({
  name: 'Record', description: components.Record, props: z.object({}),
  component: function Voice() {
    const { sound, disabled } = useDesk();
    return <Recorder sound={sound} disabled={disabled} />;
  },
});
const Hint = defineComponent({
  name: 'Hint', description: components.Hint, props: z.object({ card: lessonId, mode: face }),
  component: function Help({ props }) {
    const { lesson, hint, heard, hinted, disabled } = useDesk();
    const card = cardIn(lesson, props.card);
    return hinted && heard ? (
      <div className="hint" role="status" lang={lesson.locale}>
        <Icon name="bulb" />
        {props.mode === 'picture' ? <Picture picture={card.picture!} assets={lesson.assets} /> : <b>{card.text}</b>}
      </div>
    ) : <Button icon="bulb" className="hint-button" disabled={disabled} onClick={hint}>Hint</Button>;
  },
});
const Exercise = defineComponent({
  name: 'Exercise', description: 'One question. Keep the blocks in the teacher’s order.',
  props: z.object({ blocks: z.array(z.union([Illustration.ref, Listen.ref, Word.ref, Choose.ref, Write.ref, Type.ref, RecordVoice.ref, Hint.ref])) }),
  component: ({ props, renderNode }) => <div className="lesson-blocks">{renderNode(props.blocks)}</div>,
});
export const library = createLibrary({
  root: 'Exercise', components: [Exercise, Illustration, Listen, Word, Choose, Write, Type, RecordVoice, Hint],
});
