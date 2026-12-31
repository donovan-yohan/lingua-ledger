import { createParser } from '@openuidev/react-lang';
import { expect, it } from 'vitest';
import dayOne from '../../examples/xiaoxuetang-day-1.json';
import parts from '../../examples/parts.json';
import { immersionExample } from '../../examples/immersion.ts';
import { components, lessonSchema, openUI, type Step } from '../../shared/lesson.ts';
import { library } from '../../src/components/classroom/catalog';

it('renders every allowed part through OpenUI without losing, reordering or evaluating teacher data', () => {
  const parse = createParser(library.toJSONSchema());
  const lesson = lessonSchema.parse(dayOne);
  const typed: Step = { id: 'text', skill: 'type', item: 'yi', prompt: '输入', answer: 'yi', view: [{ type: 'Picture', card: 'yi' }, { type: 'Type' }] };
  const seen = new Set<string>();
  const immersive = lessonSchema.parse(immersionExample(lesson));
  for (const step of [...lesson.steps, ...immersive.steps, ...lessonSchema.parse(parts).steps, typed]) {
    const program = parse.parse(openUI(step));
    expect(program.meta.errors).toEqual([]);
    expect(program.queryStatements).toEqual([]);
    expect(program.mutationStatements).toEqual([]);
    expect(program.root).toMatchObject({ typeName: 'Exercise', props: { blocks: step.view.map(({ type, ...props }) => {
      seen.add(type);
      return { typeName: type, props };
    }) } });
  }
  expect(seen).toEqual(new Set(Object.keys(components)));
  expect(Object.keys(library.components).sort()).toEqual(['Exercise', ...seen].sort());
});
