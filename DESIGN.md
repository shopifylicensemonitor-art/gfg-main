# Peak Xender: how it looks

The look agreed in [docs/redesign-plan.md](docs/redesign-plan.md) (section 5), with the exact values the code uses.
Colours and corners are set in `gfg-main/src/index.css`, sizes and fonts in `gfg-main/tailwind.config.ts`.

People use this app to send email, mostly from a phone. So: phone first, quiet screens, and one clear next step on each.

The look follows Apple's approach (chosen by the owner on 2026-12-27): plain grey layers, one accent colour used sparingly, big titles, grouped lists without outlines, and rounded buttons. The colours come from an "Ocean" palette made with Colormind.

## Colour

The theme follows the device until someone picks Dark or Light in Settings, Layout. Both use the same roles.

| Role | Dark | Light | Used for |
|---|---|---|---|
| Background (dominant) | `#000000` | `#f2f2f7` | The page |
| Panel | `#1c1c1e` | `#ffffff` | Lists, cards, fields |
| Sheet and what's in it | `#1c1c1e`, panels `#2c2c2e` | `#f2f2f7`, panels white | One step lighter than the page behind |
| Quiet fill | `#2c2c2e` | `#e5e5ea` | Second buttons, notices |
| Text | `#ffffff` | `#000000` | What you read |
| Quiet text | `#aeaeb2` | `#5f5f64` | The line under it |
| Line | `#38383a` | `#d8d8dc` | Between rows, never around a panel |
| Accent (Ocean) | `#6abbcc`, dark text on it | `#0b3550`, white text on it | The main button, links, the current tab, progress |

- Green only means it worked, amber only means "check this", red only means it failed or deletes something.
- A chosen filter is black on light and white on dark, so the accent stays with the main action.
- No gradients, except the mist in the mountains behind the page.
- A panel has a hairline of light along its top edge on dark, and a barely visible shadow on light. That edge is all that lifts it off the page.
- The accent is the person's choice (Settings, Layout): nine ready-made colours or their own, Ocean by default. `lib/look.ts` makes it darker on light and lighter on dark until words on it, and words in it, reach 4.5 to 1.
- Eye care swaps the greys for warm ones: page `#f3ead6` and panels `#fbf5e7` on light, page `#16120e` and panels `#2a231b` on dark. Any accent works with it.
- Behind every page, at the bottom of the screen: a mountain range from the logo, in the accent. Three natural ridgelines, each strongest at its crest and fading into mist, so the near one stands clear of the far one (`src/assets/ridge-*.svg`, one file each; 15% of the accent on light, 27% on dark). They drift sideways, the near one most, and don’t scroll with the page, and quiet text still reads at 4.5 to 1 over it.
- No glows, no glass, no coloured boxes for decoration.

## Type

Apple's own font on iPhones and Macs (it can't be shipped to other devices), and its close match Geist everywhere else. Code uses the device's own code font.

| | Phone and tablet | Desktop (from 1024px) |
|---|---|---|
| Page title | 34, bold | 28, bold |
| Section title | 22, semibold | 16 to 20 |
| What you read, fields | 16 to 17 | 14 |
| The line under it | 14 | 12 |
| Buttons, tabs | 15, medium | 14, medium |
| Status pills | 13, medium | 12, medium |

On phones the top bar names the page only once its large title has scrolled away. Nothing is smaller than 12.

Normal case everywhere: no small capitals above headings, no labels in capitals.

## Space and shape

- Steps of 4, 8, 16, 24, 32, 48 and 64px, with 12px inside cards and rows.
- Page edges: 16px on phones, 24 to 32px from tablet up. Content is at most 1200px wide.
- Corners: 20px on panels, 28px on sheets, 12px on fields, and fully round for buttons, pills and chips.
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
- Three things move by themselves: the mountains behind the page drift slowly, the dot of something that is sending pulses, and grey placeholders while a page loads. Settings, Layout has a switch that stops the first two on that device.
- Movement shows something: bars fill to their number, a chart grows from its base, a drawing on the home page plays once when you reach it. No numbers that count up, nothing that bounces or glows.
- The home page's first screen comes up in four steps, within a second. Other pages only fade in.
- Only `transform` and `opacity` move, except a bar gliding to a new number. The rules are together in `index.css`.
- With "reduce motion" switched on, nothing moves.
- Hover looks exist only where there's a mouse.

## Logo

The mountain, the X and the arrow, drawn flat in one colour: white on dark or navy, navy on light. It is code (`LogoMark.tsx`); `favicon.svg` is a simpler drawing for the browser tab. The share picture is `share.png`.

One line describes the app everywhere: "One email and its follow-ups, sent at your pace."

## Words

- Say what happens: "Launch to 35 people", not "Submit".
- An action keeps its name: the "Pause" button leads to "… paused".
- An error says what went wrong and what to do about it.
