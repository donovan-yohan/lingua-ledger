import { fields, openUI, partsFor, readingFor, typingTarget, type Face, type Lesson, type Step } from '../shared/lesson.ts';

/** Show exactly which spellings and readings the teacher is putting on screen, without embedding the media. */
export const presentation = (lesson: Lesson, step: Step) => {
  const cards = new Map(lesson.cards.map((card) => [card.id, card]));
  const face = (id: string, mode: Face) => {
    const card = cards.get(id)!;
    return { id, ...Object.fromEntries(fields[mode].map((key) => [key, card[key]])) };
  };
  const listen = step.view.some((part) => part.type === 'Listen');
  const blocks = step.view.map((part) => {
    switch (part.type) {
      case 'Picture': return { type: part.type, when: 'start', face: face(part.card, 'picture') };
      case 'Listen': return { type: part.type, when: 'start', audio: cards.get(part.card)?.audio };
      case 'Word': {
        const reading = readingFor(lesson, part);
        return { type: part.type, when: listen ? 'heard' : 'start', face: face(part.card, reading === 'shown' ? 'word-reading' : 'word'),
          onRequest: reading === 'toggle' ? cards.get(part.card)?.reading : undefined };
      }
      case 'Parts': {
        const { kind, meaning, parts, readings } = partsFor(lesson, part.card, part.mode);
        const when = step.skill !== 'observe' ? 'correct' : listen ? 'heard' : 'start';
        return { type: part.type, when, kind, face: face(part.card, part.mode), meaning, readings,
          parts: parts.map(({ card, mode, ...place }) => ({ face: face(card.id, mode), ...place })) };
      }
      case 'Choose': return { type: part.type, when: part.when ?? 'start', choices: part.cards.map((id) => face(id, part.mode)) };
      case 'Hint': return { type: part.type, when: part.when ?? 'asked', face: face(part.card, part.mode) };
      case 'Reveal': return { type: part.type, when: 'correct', face: face(part.card, part.mode) };
      case 'Type': return typingTarget(lesson, step).multiline ? { ...part, multiline: true } : part;
      case 'Write': case 'Record': return part;
    }
  });
  const program = openUI(step);
  const confirmation = openUI(step, true);
  return {
    id: step.id, openUI: program, onCorrect: program === confirmation ? undefined : confirmation, prompt: step.prompt,
    controls: lesson.immersion ? step.controls ?? 'icons' : 'standard', blocks, correct: step.correct, retry: step.retry,
  };
};
