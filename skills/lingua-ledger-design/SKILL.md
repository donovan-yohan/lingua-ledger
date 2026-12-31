---
name: lingua-ledger-design
description: "Use when designing Lingua Ledger exercises or UI."
version: 0.2.0
author: "Donovan Yohan, Hermes Agent"
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [lingua-ledger, openui, design, classroom]
    related_skills: [lingua-ledger-teacher]
---

# Lingua Ledger design

## When to use

Use for lesson layout, artwork, prompts, or changes to the shared controls. For a design pass, start with [the design prompt](templates/design.md).

## Procedure

1. From the Lingua Ledger checkout, run `node cli/ll.ts catalog` and `node cli/ll.ts schema`. Choose a cue and one response. Put them in `view` in reading order. Place optional `Hint` and `Reveal` blocks below the response. Omit empty blocks.
2. For picture-first practice, start with `node cli/ll.ts example immersion`. Set `immersion: {}` and omit the prompt and written feedback. Set `immersion.labels` for accessible names in the lesson language. On steps with `controls: "labels"`, the main actions show these words. For other steps, write the shortest natural prompt in the teaching language. Prefer a single action, such as `听一听` or `Quale immagine?`. Use `correct` and `retry` for brief feedback. Remove the preamble, mechanics, and praise paragraphs. Keep teacher notes out of the prompt.
3. Use `step.sticker` only to change the default activity illustration. Use `card.picture.sticker` for an illustrated cue or option. The catalog also lists small countable objects. Give each picture a distinct `alt` describing what a sighted learner sees, never the answer key. Use real selectable text for words.
4. Use similar weight, size, and contrast across choices. A different count should be the clue, not a different color. Pick each `Choose.mode` deliberately: `picture`, `picture-word`, then `word` is one path. Delay the choices with `when: "heard"` if the learner should hear the clip first. Readings can be part of the face, a `Hint` on request or after a miss, or a `Reveal` on success. Keep them off screen during unaided recall.
5. Validate and render the document with `node cli/ll.ts validate FILE` and `node cli/ll.ts render FILE`. Check **Classroom → Open file → Preview** at narrow and desktop widths in both themes. Run the question once wrong, once with help, and once fresh. Check the order after shuffling.

## Show how parts fit

Run `node cli/ll.ts example parts`. Use a `Parts` block with `card` set to the whole and a `mode` that includes `word`. Set each part’s own face mode. Choose a short `label` for its contribution and `meaning` for the whole only if the learner needs those cues. Check the pictures at phone size. Keep text and highlights out of the images.

- For a word, use `composition.kind: "text"`. Lay out the parts in reading order. Set `form` only where the written piece differs from its card, including spaces. Keep joined letters and accents intact.
- Use `composition.readings` to highlight the sounds in a word alongside the spelling. Supply one run per part, matching the whole reading exactly. For Japanese 火山, use `["か", "ざん"]` even if the separate cards read ひ and やま. Omit the split if it would be misleading.
- For one character or syllable block, use `kind: "strokes"`. Supply the whole card’s stroke model. List the stroke numbers for each part, starting at 1. Check the model against the written form. Never guess the split from a font.
- Tap each part, then tap it again to see the whole. Check that a listening step waits for playback and a graded step waits for a correct answer.

## When changing the app

- Use the warm lakeside colors from `src/styles.css`. Paper, cocoa, and one primary action. Use the rounded sans and the right `lang`. Draw original solid shapes with one shadow and one highlight, no outlines. Match `src/components/art.tsx` and `src/components/classroom/illustrations.tsx`.
- Reuse `Button`, `IconButton`, `Tile`, `Bar`, and `Dialog` from `src/components/controls.tsx`. Use the UI SDK primitives for behavior. Keep icon-only targets named and at least 44 px. Check keyboard focus, reduced motion, and long text.
- Add new agent-facing blocks in `shared/lesson.ts` and `src/components/classroom/catalog.tsx` together. Use a **new Zod props object for each OpenUI component**, even when two have identical fields. The parser uses schema identity. Cover the compiled block in `tests/unit/catalog.test.tsx` and drive it with Ardia in `./scripts/practice-day`.

## Pitfalls

Do not send JSX, HTML, CSS, arbitrary OpenUI, tool calls, network URLs, or a new theme in a lesson. A heading sticker must not give away a choice. Do not hide necessary information in English explanations or in color alone.

## Verification

The first screen shows the cue and the action without a tutorial. No clipping, unexplained icons, baked-in words, or leaked answers. The same lesson renders in preview and practice. Report missing media and any untested viewport instead of claiming a visual check.
