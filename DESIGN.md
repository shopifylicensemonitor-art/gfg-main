# Peak Xender: how it looks

The look agreed in [docs/redesign-plan.md](docs/redesign-plan.md) (section 5), with the exact values the code uses.
Colours and corners are set in `gfg-main/src/index.css`, sizes and fonts in `gfg-main/tailwind.config.ts`.

People use this app to send email, mostly from a phone. So: phone first, quiet screens, and one clear next step on each.

**Still open:** the font and the indigo below are the ones we agreed in the plan. The newer house rules ask for other fonts than Inter and no default indigo or purple gradient. Changing that is one decision for the whole app, not for a single page.

## Colour

Dark is the default; a light theme uses the same roles.

| Role | Dark | Light | Used for |
|---|---|---|---|
| Background (dominant) | `222 47% 3%` | `220 14% 96%` | The page |
| Card | `222 47% 6%` | white | Lists, panels, fields |
| Text | `210 40% 96%` | `222 47% 11%` | What you read |
| Quiet text | `215 20% 70%` | `215 16% 40%` | The line under it |
| Border | `217 33% 17%` | `220 13% 87%` | 1px, soft |
| Accent (indigo) | `239 84% 57%` | same | The one main button, the current choice, progress |
| Link | `239 84% 74%` | `239 84% 57%` | Words you can tap |

- Green only means it worked, amber only means "check this", red only means it failed or deletes something.
- One gradient, on the main button of a page.
- No glows, no glass, no coloured boxes for decoration.

## Type

Inter for headings and text (Fira Code only for code). Sizes: 12, 14, 16, 20, 24, 32. The public home page goes up to 48 for its headline.

| | Phone and tablet | Desktop (from 1024px) |
|---|---|---|
| Page title | 24, semibold | 24, semibold |
| Section title | 20 | 16 to 18 |
| What you read, fields | 16 | 14 |
| The line under it | 14 | 12 |
| Buttons, tabs | 14, medium | 14, medium |
| Status pills | 12, medium | 12, medium |

Normal case everywhere: no small capitals above headings, no labels in capitals.

## Space and shape

- Steps of 4, 8, 16, 24, 32, 48 and 64px, with 12px inside cards and rows.
- Page edges: 16px on phones, 24 to 32px from tablet up. Content is at most 1200px wide.
- Corners: 12px on cards, 10px on buttons and fields, round for pills and chips.
- Anything you tap is at least 44px high below 1024px.

## Building blocks

All in `gfg-main/src/components/ui`; use these before making something new.

| Block | Phone | Desktop |
|---|---|---|
| Page header | Title, one line about the page | The same, actions on the right |
| Data list | Cards | A table you can sort. A wide table waits until 1280px and shows cards two by two before that |
| List row | Main text, small second line, status, "⋯" | The same |
| Sheet | Slides up from the bottom | A pop-up in the middle |
| Stepper | One step per screen, Back and Next at the bottom | Steps on the left, form in the middle, preview on the right |
| Stat tile | Two per row | Four per row |
| Empty state | An icon, one sentence, one button | The same |

A card never sits inside another card. A list inside a panel is rows with lines between them.

## Movement

- Sheets, menus and toasts move for less than 300ms and only when you do something.
- Nothing moves by itself, except the grey placeholders while a page loads.
- With "reduce motion" switched on, nothing moves.
- Hover looks exist only where there's a mouse.

## Words

- Say what happens: "Launch to 35 people", not "Submit".
- An action keeps its name: the "Pause" button leads to "… paused".
- An error says what went wrong and what to do about it.
