import { createLibrary, defineComponent } from '@openuidev/react-lang';
import { Radio, RadioGroup, RadioIndicator } from '@ui-sdk/react/radio';
import { useState } from 'react';
import { z } from 'zod';
import { choiceTime, components, faceMode, faceName, hintTime, lessonId, pronunciation, readingFor, typingTarget, wholeMode, type Lesson } from '../../../shared/lesson.ts';
import { Icon } from '../art';
import { Button } from '../controls';
import { Action, FaceView } from './Actions';
import { Composition } from './Composition';
import { useAction, useDesk } from './useDesk';
import { Picture } from './illustrations';
import { Player, Recorder } from './SoundControls';
import { Writing } from './Writing';

const cardIn = (lesson: Lesson, id: string) => lesson.cards.find((one) => one.id === id)!;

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
  name: 'Word', description: components.Word, props: z.object({ card: lessonId, reading: pronunciation.optional() }),
  component: function Reveal({ props }) {
    const { lesson, heard, reading, toggleReading } = useDesk();
    const label = useAction('pronunciation');
    const mode = readingFor(lesson, { type: 'Word', ...props });
    if (!heard) return <div className="word waiting" aria-hidden="true"><Icon name="dots" /></div>;
    const card = cardIn(lesson, props.card);
    return (
      <div className="word" lang={lesson.locale}>
        <b className={Array.from(card.text!).length > 5 ? 'phrase' : ''}>{card.text}</b>
        {mode === 'shown' && <span className="phonetic">{card.reading}</span>}
        {mode === 'toggle' && card.reading && <Button className="reading" aria-label={label.name} aria-pressed={reading} onClick={toggleReading}>
          {reading ? card.reading : <Icon name="reading" />}
        </Button>}
      </div>
    );
  },
});

const Parts = defineComponent({
  name: 'Parts', description: components.Parts, props: z.object({ card: lessonId, mode: wholeMode }),
  component: function ShowParts({ props }) {
    const { lesson, step, heard, correct } = useDesk();
    if (step.skill === 'observe' ? !heard : !correct) return null;
    return <Composition lesson={lesson} {...props} />;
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
  name: 'Choose', description: components.Choose, props: z.object({ mode: faceMode, cards: z.array(lessonId), when: choiceTime.optional() }),
  component: function Options({ props }) {
    const { lesson, response, respond, disabled, step, heard } = useDesk();
    const label = useAction('answer');
    const [order] = useState(() => shuffled(props.cards));
    if (!heard && props.when === 'heard') return <div aria-hidden="true" className="waiting-choices"><Icon name="dots" /></div>;
    return (
      <RadioGroup className={`answers count-${order.length}`} aria-label={step.prompt ?? label.name} lang={step.prompt ? lesson.locale : label.lang} value={response || null}
        onValueChange={(value) => respond(value ?? '')} disabled={disabled}>
        {order.map((id) => {
          const card = cardIn(lesson, id);
          return (
            <Radio key={id} value={id} className={`tool choice mode-${props.mode}`} lang={lesson.locale} aria-label={faceName(props.mode, card)}>
              <FaceView mode={props.mode} card={card} lesson={lesson} option />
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
    const { response, respond, confirm, disabled, lesson, step } = useDesk();
    const label = useAction('answer');
    const { multiline } = typingTarget(lesson, step);
    const Field = multiline ? 'textarea' : 'input';
    return <Field className="typed" aria-label={label.name} lang={lesson.locale} value={response} maxLength={120} autoComplete="off"
      autoCorrect="off" spellCheck={false} disabled={disabled} onChange={(e) => respond(e.target.value)}
      onKeyDown={multiline ? undefined : (event) => {
        if (event.key !== 'Enter' || event.repeat || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        event.preventDefault();
        confirm();
      }} />;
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
  name: 'Hint', description: components.Hint, props: z.object({ card: lessonId, mode: faceMode, when: hintTime.optional() }),
  component: function Help({ props }) {
    const { lesson, hint, heard, hinted, disabled } = useDesk();
    const card = cardIn(lesson, props.card);
    return hinted && heard ? (
      <div className="hint" role="status" lang={lesson.locale}>
        <Icon name="bulb" />
        <FaceView mode={props.mode} card={card} lesson={lesson} />
      </div>
    ) : props.when === 'missed' ? null : <Action action="hint" icon="bulb" className="hint-button" disabled={disabled} onClick={hint} />;
  },
});
const Reveal = defineComponent({
  name: 'Reveal', description: components.Reveal, props: z.object({ card: lessonId, mode: faceMode }),
  component: function Confirmation({ props }) {
    const { lesson, correct } = useDesk();
    if (!correct) return null;
    return <div role="status" className="reveal" lang={lesson.locale}>
      <FaceView mode={props.mode} card={cardIn(lesson, props.card)} lesson={lesson} />
    </div>;
  },
});
const Exercise = defineComponent({
  name: 'Exercise', description: 'One question. Keep the blocks in the teacher’s order.',
  props: z.object({ blocks: z.array(z.union([Illustration.ref, Listen.ref, Word.ref, Parts.ref, Choose.ref, Write.ref, Type.ref, RecordVoice.ref, Hint.ref, Reveal.ref])) }),
  component: ({ props, renderNode }) => <div className="lesson-blocks">{renderNode(props.blocks)}</div>,
});
export const library = createLibrary({
  root: 'Exercise', components: [Exercise, Illustration, Listen, Word, Parts, Choose, Write, Type, RecordVoice, Hint, Reveal],
});
