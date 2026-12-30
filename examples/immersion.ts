import type { Lesson } from '../shared/lesson.ts';

/** A short authoring example. Reuse the recorded clips and their original credits. */
export const immersionExample = (source: Lesson): Lesson => {
  const ids = ['yi', 'er', 'san'];
  const descriptions = ['一个苹果', '两个苹果', '三个苹果'];
  const cards = source.cards.filter(({ id }) => ids.includes(id)).map((card) => ({
    ...card, picture: card.picture && { ...card.picture, alt: descriptions[ids.indexOf(card.id)] },
  }));
  return {
    format: 'lingua-lesson/1', id: 'orchard', version: 1, title: '苹果', locale: 'zh-CN', course: '果园',
    immersion: { labels: {
      listen: '听', slow: '慢慢听', next: '下一个', check: '确认', hint: '提示', speak: '说好了',
      question: '问题', progress: '进度', correct: '对了', retry: '再试试',
      pause: '暂停', exit: '退出试学', previous: '上一个', skip: '跳过', answer: '答案', pronunciation: '读音',
    } },
    cards, assets: source.assets.filter((file) => cards.some((card) => card.audio === file.id)),
    steps: [
      { id: 'listen', item: 'er', skill: 'listen', answer: 'er', view: [
        { type: 'Listen', card: 'er' }, { type: 'Choose', mode: 'picture', cards: ids },
        { type: 'Reveal', card: 'er', mode: 'word' },
      ] },
      { id: 'pair', item: 'san', skill: 'listen', controls: 'labels', answer: 'san', view: [
        { type: 'Listen', card: 'san' }, { type: 'Choose', mode: 'picture-word', cards: ids, when: 'heard' },
        { type: 'Reveal', card: 'san', mode: 'reading' },
      ] },
      { id: 'match', item: 'yi', skill: 'recognize', controls: 'labels', prompt: '选一选', answer: 'yi', retry: '再试试', correct: '对了', view: [
        { type: 'Picture', card: 'yi' }, { type: 'Choose', mode: 'word', cards: ids },
        { type: 'Hint', card: 'yi', mode: 'reading' },
      ] },
      { id: 'read', item: 'er', skill: 'observe', view: [
        { type: 'Picture', card: 'er' }, { type: 'Listen', card: 'er' }, { type: 'Word', card: 'er', reading: 'shown' },
      ] },
      { id: 'recall', item: 'er', skill: 'type', answer: 'er', view: [
        { type: 'Picture', card: 'er' }, { type: 'Type' }, { type: 'Hint', card: 'er', mode: 'word-reading', when: 'missed' },
      ] },
    ],
  };
};
