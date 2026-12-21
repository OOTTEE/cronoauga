---
name: Cronoauga
description: Xestión de competicións de natación, da inscrición á pantalla de resultados.
colors:
  deep-shell: '#073f50'
  deep-night: '#052f3c'
  lane-teal: '#0b5d74'
  lane-teal-press: '#094d61'
  teal-mist: '#e0f0f4'
  float-yellow: '#f2c230'
  float-yellow-press: '#dcae1c'
  float-cream: '#fdf1c8'
  pool-water: '#eef6f8'
  surface: '#ffffff'
  surface-soft: '#f5fafb'
  line: '#cfe2e8'
  line-strong: '#a9c7d0'
  ink: '#0d1b24'
  ink-muted: '#46606b'
  ink-faint: '#7d97a1'
  pending-ink: '#6b4e00'
  waiting-ink: '#46606b'
  rejected: '#d23a26'
  rejected-ink: '#8f1d14'
  danger: '#b3261e'
typography:
  display:
    fontFamily: 'Barlow Condensed, Barlow, system-ui, sans-serif'
    fontSize: '2rem'
    fontWeight: 700
    lineHeight: 1.1
  headline:
    fontFamily: 'Barlow Condensed, Barlow, system-ui, sans-serif'
    fontSize: '1.375rem'
    fontWeight: 700
    lineHeight: 1.1
  time:
    fontFamily: 'Barlow Condensed, Barlow, system-ui, sans-serif'
    fontSize: '1.9rem'
    fontWeight: 700
    lineHeight: 1
    fontFeature: 'tnum'
  body:
    fontFamily: 'Barlow, system-ui, sans-serif'
    fontSize: '1rem'
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: 'Barlow, system-ui, sans-serif'
    fontSize: '0.78rem'
    fontWeight: 700
    letterSpacing: '0.05em'
rounded:
  sm: '8px'
  md: '12px'
  lg: '14px'
  pill: '999px'
spacing:
  xs: '0.25rem'
  sm: '0.5rem'
  md: '1rem'
  lg: '1.5rem'
  xl: '2.5rem'
components:
  button-primary:
    backgroundColor: '{colors.lane-teal}'
    textColor: '{colors.surface}'
    rounded: '{rounded.pill}'
    padding: '0.4rem 1.1rem'
    height: '2.75rem'
  button-primary-hover:
    backgroundColor: '{colors.lane-teal-press}'
  button-accent:
    backgroundColor: '{colors.float-yellow}'
    textColor: '{colors.ink}'
    rounded: '{rounded.pill}'
  button-secondary:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.lane-teal}'
    rounded: '{rounded.pill}'
  button-crono:
    backgroundColor: '{colors.lane-teal}'
    textColor: '{colors.surface}'
    rounded: '{rounded.pill}'
    height: '3.5rem'
  status-pending:
    backgroundColor: '{colors.float-cream}'
    textColor: '{colors.pending-ink}'
    rounded: '{rounded.pill}'
  status-validated:
    backgroundColor: '#d9eef3'
    textColor: '{colors.deep-shell}'
    rounded: '{rounded.pill}'
  nav-bar:
    backgroundColor: '{colors.deep-shell}'
    textColor: '#d3e9ef'
    height: '4rem'
---

# Design System: Cronoauga

## Overview

**Creative North Star: "Corcheras"**

Cronoauga reads like the pool it serves. The ground is pool water: a pale, cool tint of blue-green. The shell is the deep teal of the water at the deep end. Float yellow marks what is selected and what is waiting for a decision, the way the coloured floats of a lane rope mark the 5 m and 15 m points. Titles, lane numbers and times are set in Barlow Condensed, the voice of a pool scoreboard. Everything else uses plain Barlow.

It is a working tool used under pressure: a secretary on a laptop, volunteers with wet phones, a projector facing the stands. The world contributes only type, colour, density and one signature move: **the lane rope**. A heat's progress is drawn as a rope of floats, one per lane, filled by state. Navigation, forms and tables stay the standard ones.

Rejected on purpose: the grey admin panel with a single blue accent; decorative red floats (removed at the user's request); emoji used as icons.

**Key Characteristics:**

- A deep-teal top bar with horizontal navigation; the active section is underlined in float yellow.
- Pill buttons everywhere; teal for the main action, yellow for "review/attention".
- Times and lane numbers in condensed figures, always tabular and right-aligned.
- Lane states share one vocabulary: validated, pending, waiting, rejected, empty.

## Colors

Cool water tones for the base, one warm yellow for attention, and red reserved for errors and rejections.

### Primary

- **Lane teal** (#0b5d74): primary actions, the validated state, links, lane numbers.
- **Deep shell** (#073f50): navigation bar, the crono header, the h1/h2 headings.
- **Deep night** (#052f3c): exposición background and the review wizard.

### Secondary

- **Float yellow** (#f2c230): selection (active nav underline, focus ring at 75 %), the pending state, the "Revisar serie" button, the exposición board header. Always with ink text (#0d1b24), never white.

### Neutral

- **Pool water** (#eef6f8): page background.
- **Surface** (#ffffff) and **soft surface** (#f5fafb): cards, tables, table headers.
- **Line** (#cfe2e8) and **strong line** (#a9c7d0): borders and input outlines.
- **Ink** (#0d1b24), **muted ink** (#46606b), **faint ink** (#7d97a1, only for placeholders and empty lanes).

### Named Rules

**The Yellow Carries Ink Rule.** Float yellow never carries white text; on yellow, text is always ink.
**The Red Is News Rule.** Red appears only for rejected, error or destructive actions. It is never decoration.

## Typography

**Display font:** Barlow Condensed 600/700, for titles, lane numbers, times, the brand and the exposición.
**Body font:** Barlow 400–700, for interface, forms, tables and body text. Both are self-hosted (`web/public/fonts`).

### Hierarchy

- **Display** (700, 2rem, line-height 1.1): page h1.
- **Headline** (700, 1.375rem): h2, series and section titles.
- **Time** (700, 1.9rem in the panel, 2.75rem in crono, tabular): confirmed times.
- **Body** (400, 1rem, 1.5).
- **Label** (700, 0.78rem, uppercase, 0.05em): table headers and `dt` data labels only. Never as an eyebrow above a heading.

## Layout

A fixed rem scale; no fluid type. Content is capped at 1440px. Padding is 1rem on mobile, 1.5rem from 640px and 2rem 2.5rem from 1024px. Below 1024px the navigation is a drawer opened from a 3.5rem top bar; from 1024px it is a 4rem horizontal bar. In the Toma de tempos panel each lane is a card on mobile and a row on desktop (three columns: swimmer / reading and time / actions). `/crono` is a single 30rem-max column with the header band bleeding to both edges.

## Elevation & Depth

Flat with tonal layers: surfaces are separated by a 1px line border, not by shadows. Shadows appear only on floating elements: `--shadow-lg` (0 18px 40px rgb(5 47 60 / 22%)) for dialogs, the mobile drawer and toasts.

## Shapes

All buttons are pills (999px). Cards and panels use 14px, lane rows 12px, inputs 8px. Rope floats are pills. An empty lane is drawn with a dashed border.

## Components

**Buttons.** Teal outline with teal text (secondary), solid teal (primary), yellow with ink (accent), red outline (danger) or solid red (`danger solid`, inside confirmations). Hover darkens or tints teal-mist; `:active` drops 1px; disabled is 45 % opacity. The yellow ring appears on `:focus-visible`. In `/crono` they reach 3.5rem, and 4.5rem for "Facer foto ao crono".

**Lane rope (signature component).** `LaneRope`: one float per lane with its number. Validated is solid teal, pending is solid yellow, waiting is a pale fill with a border, empty is a dashed outline. A text summary sits beside it ("1 validada · 2 pendentes"). The same vocabulary appears in the wizard steps and, simplified, in the exposición page indicator.

**Status pills.** `panel-status`/`crono-status`: pill, 0.85rem, 700, background and text drawn from the state's `--st-*` pair.

**Inputs.** 1px strong-line border, 8px radius, min-height `--tap` (2.75rem on touch screens, 2.5rem with a fine pointer). On focus: teal border plus the yellow ring.

**Navigation.** A deep-shell bar. Links are light-teal text; the active link is white with a 3px yellow underline. Step numbers (1.–6.) are in condensed figures.

**Dialogs.** Native `<dialog>` (`confirmDialog`, `PhotoDialog`), 14px radius, deep translucent backdrop. A destructive action can require typing a word (BORRAR, REINICIAR).

**Icons.** `Icon`: single-stroke SVG on a 24px grid with a 2px stroke, round caps. Never emoji or Unicode glyphs.

## Do's and Don'ts

### Do:

- **Do** use the `--st-*` pairs for every lane or submission state, in every view.
- **Do** set times and lane numbers in Barlow Condensed with `tabular-nums`, right-aligned.
- **Do** use `confirmDialog` for any confirmation, with `danger: true` on destructive actions.
- **Do** keep touch targets at 3.5rem or more in `/crono`.

### Don't:

- **Don't** put white text on float yellow (#f2c230).
- **Don't** use red outside errors, rejections and destructive actions; no red floats as decoration.
- **Don't** use emoji or glyphs (✔ ▶ 🔒 ←) as icons; use `Icon`.
- **Don't** put small uppercase labels above headings (eyebrows).
- **Don't** add shadows to static cards; separate them with a line border.
