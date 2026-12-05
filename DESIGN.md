---
name: Quran & Hadith Portal
description: A Tafheem volume that answers back: two sources, three scripts, every point cited.
colors:
  binding-green: "#123b2e"
  binding-deep: "#0d2c22"
  binding-ink: "#e9e4d2"
  gold-leaf: "#b08d3c"
  gold-text: "#8a6a22"
  ground: "#eef0ea"
  paper: "#fdfdfb"
  paper-2: "#f1f2ec"
  ink: "#1d1f1c"
  ink-2: "#4d534d"
  ink-3: "#6a706a"
  rule: "#d8dbd3"
  tafheem-ink: "#1f5a45"
  jami-oxblood: "#6e2a2e"
  error: "#9b2c22"
typography:
  body-en:
    fontFamily: "Literata, Amiri, Georgia, serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.65
  quran-ar:
    fontFamily: "Amiri Quran, Amiri, serif"
    fontSize: "1.6rem"
    fontWeight: 400
    lineHeight: 2.2
  hadith-ar:
    fontFamily: "Amiri, serif"
    fontSize: "1.4rem"
    fontWeight: 400
    lineHeight: 2.05
  urdu:
    fontFamily: "Noto Nastaliq Urdu, Amiri, serif"
    fontSize: "1.1875rem"
    fontWeight: 400
    lineHeight: 2.35
  title-ur:
    fontFamily: "Noto Nastaliq Urdu, serif"
    fontSize: "1.75rem"
    fontWeight: 400
    lineHeight: 1.9
  ui:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 500
    lineHeight: 1.5
  ui-sm:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.5
  ui-lg:
    fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.4
  heading-sm:
    fontFamily: "Literata, Georgia, serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.4
  answer-ur:
    fontFamily: "Noto Nastaliq Urdu, Amiri, serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 2.35
  answer-ar:
    fontFamily: "Amiri, serif"
    fontSize: "1.25rem"
    fontWeight: 400
    lineHeight: 2
  urdu-wide:
    fontFamily: "Noto Nastaliq Urdu, Amiri, serif"
    fontSize: "1.3rem"
    fontWeight: 400
    lineHeight: 2.35
  hadith-ar-wide:
    fontFamily: "Amiri, serif"
    fontSize: "1.55rem"
    fontWeight: 400
    lineHeight: 2.05
  quran-ar-wide:
    fontFamily: "Amiri Quran, Amiri, serif"
    fontSize: "1.85rem"
    fontWeight: 400
    lineHeight: 2.2
  title-ur-narrow:
    fontFamily: "Noto Nastaliq Urdu, serif"
    fontSize: "1.5rem"
    fontWeight: 400
    lineHeight: 1.9
  title-ur-wide:
    fontFamily: "Noto Nastaliq Urdu, serif"
    fontSize: "2.1rem"
    fontWeight: 400
    lineHeight: 1.9
rounded:
  xs: "3px"
  sm: "4px"
  badge: "6px"
  tool: "8px"
  md: "10px"
  sheet: "14px"
  pill: "999px"
spacing:
  gutter: "16px"
  gutter-wide: "24px"
  passage: "24px"
  measure: "44rem"
components:
  button-primary:
    backgroundColor: "{colors.binding-green}"
    textColor: "{colors.binding-ink}"
    rounded: "{rounded.md}"
    padding: "0 18px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.binding-deep}"
  input-question:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.body-en}"
    rounded: "{rounded.md}"
    padding: "14px"
  chip-example:
    backgroundColor: "{colors.paper-2}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    height: "40px"
  toggle-text-on:
    backgroundColor: "{colors.gold-leaf}"
    textColor: "{colors.binding-deep}"
    rounded: "{rounded.pill}"
---

# Design System: Quran & Hadith Portal

## Overview

The portal is a printed Tafheem-ul-Quran volume that answers back. The binding (bottle green, gold leaf) owns the masthead and the tab ribbon; inside, the page is paper and ink, and the sacred text is set large and left alone. The printed edition's apparatus is the interface: running heads over each passage, Maududi's note numbers as gold superscripts that unfold the note, and citations in the AI answer that jump to their passage and sweep a gold rule across its running head.

Mode: Read, with Operate controls (ask, open by reference, browse). The world owns the frame; the reading column stays calm. Light by default for daytime phone reading, with a night scheme where the binding becomes the ground.

## Colors

### Primary
- **Binding Green** `#123b2e`: masthead, tab ribbon, primary button, selected answer language. **Binding Deep** `#0d2c22` is its hover and the inset behind the text toggles.

### Secondary
- **Gold Leaf** `#b08d3c`: the stamped Nastaliq title, the active tab ribbon, the selected text toggles, focus rings and the caret. Never body text on paper. **Gold Text** `#8a6a22` is the paper-safe gold for note numerals and note labels (4.6:1).

### Tertiary
- **Tafheem Ink** `#1f5a45` and **Jami Oxblood** `#6e2a2e`: each source keeps one ink, for its section heading, passage reference numbers and citation chips. They never swap.

### Neutral
- **Ground** `#eef0ea` between sheets; **Paper** `#fdfdfb` for sheets and fields, **Paper Second** `#f1f2ec` for fields, the answer panel, chips and skeletons. **Ink** `#1d1f1c`, **Ink Secondary** `#4d534d`, **Ink Tertiary** `#6a706a` (labels, 5.0:1), **Rule** `#d8dbd3` hairlines.

### Named Rules
- **One ink per source.** Green is the Qur'an, oxblood is the hadith, everywhere.
- **Gold is leaf, not paint.** Gold marks the title, the active control and Maududi's notes; nothing else.
- **Night scheme:** ground `#111a16`, text `#e8e6df`, gold `#c9a55a`, Tafheem ink `#8cc4a8`, oxblood `#e0a2a0`; the primary button turns gold on green-black.

## Typography

English reads in Literata; the ayahs in Amiri Quran (it carries the Qur'anic marks); hadith Arabic in Amiri; Urdu in Noto Nastaliq Urdu, as Tafheem is printed. Interface labels, buttons and running heads use the system UI face. Amiri is the fallback for honorifics (ﷺ) inside English and Urdu.

### Hierarchy
- Qur'anic Arabic 1.6rem / 2.2 (1.85rem on 700px+), right aligned.
- Hadith Arabic 1.4rem / 2.05; Urdu 1.1875rem / 2.35 (1.3rem on 700px+).
- English body 1.0625rem / 1.65, measure at most 70ch.
- Running head reference 1rem bold, tabular numerals; labels 0.78 to 0.875rem UI face.

### Named Rules
- **Nastaliq needs air.** Never set Urdu below 1.05rem or under line-height 2.2.
- Inputs stay at 1.0625rem or more so iOS never zooms on focus.

## Layout

The page ground (`#eef0ea`, night `#0e1512`) holds white sheets: every passage and the answer is its own sheet (14px radius, hairline border, no shadow). One centred column, `max-width: 44rem`, gutter 16px (24px from 700px). The ribbon is sticky; passages carry `scroll-margin-top: 4rem` so a citation never lands under it. Passages are separated by hairline rules, not boxes. Phones under 420px stack the title above the text toggles and the answer-language switch below the field. Safe-area insets are respected top and bottom.

## Elevation & Depth

Flat. No shadows on passages or panels. The only depth is the focus ring (3px gold at 30% around the question field) and the binding's darker inset behind the toggles.

## Shapes

10px radius for fields, buttons and the answer panel; pills for toggles, the answer-language switch and example questions; 4px for citation chips.

## Components

### Buttons
Primary: Binding Green with Binding Ink text, 44px tall, a drawn arrow icon; while working it shows a turning arc and says what it is doing ("Searching", "Writing"). Tools under a passage (Copy, Share, source site) are quiet text buttons with drawn icons, 40px tall.

### Chips
Example questions: Paper Second pill with a hairline border that turns gold on hover; an Urdu example is set in Nastaliq.

### Inputs / Fields
One field with the action inside it; the border goes green (gold at night) with a soft gold ring on focus. `dir="auto"` so Urdu and Arabic questions run right to left.

### Navigation
The ribbon: three equal tabs (Ask, Qur'an, Hadith) on the binding; the open tab gets a 3px gold ribbon that scales in. The Hadith tab has an underlined sub-tab pair in oxblood.

### Sheets
Each passage is a sheet: running head with the reference in a tinted badge (source ink at 10%), the texts, then a tool row under a hairline. The answer sheet has a header band (green at 6%) with a book icon.

### Display preferences
Labelled segmented controls on every tab: "Show texts" (Arabic, English, Urdu, any mix) and, on Ask, "Answer in". Never unlabelled toggles in the masthead.

### Site language and About
The masthead carries two pills: About (opens an About view with the English and Urdu texts, the interface language first) and a gold language switch that turns the whole interface to Urdu (right to left, Nastaliq for interface text) or back to English. Passages keep their own scripts and directions in both.

### Hadith-Urdu warning
Every page ends with a bordered warning in English and Urdu (oxblood at 6% on paper) that the hadith Urdu is AI machine translation, unchecked by a scholar.

### Jump strip
After an answer, a solid strip stays under the ribbon with pills: Answer, Qur'an n, Hadith n.

### Running head and note apparatus (signature)
Each passage opens with a running head: reference in its source ink, surah or book name, then the text. `[n]` markers in a translation become gold superscript buttons; tapping unfolds Maududi's note under a 3rem gold rule. A citation tap sweeps a 2px gold rule across the target's running head (static at 60% under reduced motion).

## Do's and Don'ts

### Do:
- Do label every machine translation and every AI answer in plain words beside it.
- Do put `lang` and `dir` on every Arabic and Urdu block.
- Do keep motion to state: 150 to 250ms, the passage arrival, the note unfold and the citation sweep, all off under reduced motion.

### Don't:
- Don't put passages in cards or shadows; rules separate them.
- Don't use gold for body text on paper; use Gold Text.
- Don't add eyebrow labels above headings or decorative Islamic pattern borders.
