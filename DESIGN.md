# Design System: Detailing Studio — Paint Bay

The contract for what is actually built. **Light theme only: there is no dark mode and no dark
surface anywhere in this app.** Hierarchy between sections is the point — every section owns a
colour, so a glance tells you which part of the studio you are looking at.

## 0. Configuration

| Dial | Level | Why |
| --- | --- | --- |
| Creativity | 6 | Colour does real jobs: state, zone, priority |
| Variance | 3 | A working tool: same control, same place, every time |
| Density | 6 | Six to ten real facts per screen, never cramped |
| Motion | 6 | One signature move; everything else is a spring |

## 1. Visual Theme & Atmosphere

The studio's colour deck in daylight. The page is a cool paper bench; each section is a flat tinted
band of its own colour, like a paint chip laid on the bench, holding white panels that carry the
content. Colour is never decoration: a section's colour is its identity and its family of states.
Type is dark and generous, contrast is high, and every surface has a defined edge — this is read in
a lit workshop, in daylight, by people in their forties and older, often one-handed, often with
gloves on.

## 2. Colour Palette & Roles

Declared once as tokens in `src/index.css` and mirrored in `tailwind.config.js`.

**Structure**

- **Bench** `--bench` `#edf0f5` — the page ground
- **Pure** `#ffffff` — every content surface; there is no other content ground
- **Ink** `--ink` `#0b1220` — text, and the primary action. 16:1 on white
- **Ink secondary** `--ink-2` `#4a5468` — descriptions, metadata. 7.5:1 on white
- **Hairline** `--hairline` `rgba(11,18,32,0.10)` — the only divider, 1px

**The colour deck** — each hue has a deep for labels, swatches and actions, and a tint for its zone
band and its wells. A hue is applied with `data-hue="…"`, which sets `var(--hue)` and
`var(--hue-tint)` for that element and its children:

| Hue | Deep | Tint | The job it does |
| --- | --- | --- | --- |
| teal | `#0f766e` | `#e4f3f0` | sent, committed, the studio itself |
| blue | `#1d4ed8` | `#e8eefc` | work in hand, in progress, in the bay |
| amber | `#b45309` | `#fbf0e0` | waiting, queued on this phone, needs a person |
| emerald | `#047857` | `#e6f4ec` | delivered, paid, closed |
| rose | `#be123c` | `#fbe9ee` | failed, not delivered, refused |

Ink is the one dark object the app allows itself, and only as the primary action pill, the active
nav pill, or the account avatar.

## 3. Typography Rules

- **Display & UI:** Archivo (400–900), loaded from Google Fonts in `index.html`. Weight and colour
  carry hierarchy, not size alone. Tracking −0.03em to −0.05em on display sizes, +0.14em to +0.16em
  on uppercase labels
- **Data:** JetBrains Mono for plates, times, counts, phone numbers and section numbers, with
  `tabular-nums`, so a number never reflows as it changes
- **Body:** 14–16px, leading ~1.55; nothing below 11px; labels 11px uppercase tracked

## 4. Component Stylings

- **Zone** (`.zone`, the `Section` component) — one section: a full-bleed band in its hue's tint,
  1.4rem radius, holding a white `.panel`. Sections are numbered automatically by a CSS counter
  (`.zone-index`), so the order is real and never hand-typed
- **Zone header** (`.zone-head`) — a filled swatch chip in the hue, the mono section number, the
  title in 11px uppercase tracked in the deep hue, and an optional right-aligned mono meta
  (`LIVE`, `3 SENT`), separated from the rows by the panel edge
- **Panel** (`.panel`) — white, 1rem radius, soft shadow falling away. The only content surface.
  `.panel-inset` is a tinted well inside it
- **Hairline** (`.hairline > * + *`) — one panel split by 1px lines, never a card per row.
  `.rows-in` cascades rows in at 45ms
- **Rows** — at least 56px tall, generous padding, 56px rounded-square thumbnail with a hairline
  ring, plate in Archivo 800, service line beneath in ink secondary, a state chip, and a trailing
  `RowArrow` disc in the zone's hue that fills on hover
- **Status chips** (`.chip` / `.chip-solid`, `StatusChip`) — a filled or tinted pill in the state's
  own colour: SENT, QUEUED, FAILED, DELIVERED, READ. State is never a bare dot
- **Swatch** (`.swatch`) and **rail** (`.row-rail`) — the marking a job carries, driven by
  `data-state` / `data-state-row`
- **Buttons** — `btn-primary` is an ink pill; `btn-secondary` a raised white key; `btn-hue` a
  tinted key in the local hue; `btn-danger` rose; `btn-ghost` a quiet grey. `CTA` is the primary
  action shape: 56px, label on the left, glyph nested in its own island at the right
- **Inputs** — white, 0.85rem radius, hairline ring, 2px hue focus ring
- **Sheet** — white bottom sheet on a scrim, drag from the header only, exits on the mirrored curve
- **Loaders** — skeletons in the exact geometry of the rows that are coming, tinted with the zone's
  hue. Never a spinner for content
- **Empty states** — a white panel with a dashed edge naming the thing and its next action

## 5. Layout Principles

One column, max 32rem, centred, on a single 20px vertical stack (`.stack`). Every section is a
tinted zone; two adjacent zones never share a hue. Numbers lead: today's figure is the loudest
object on the page, then the state chips, then the list. The floating header island and the bottom
nav island are `glass` (white, blurred) — the active destination is an ink pill. Touch targets are
44px minimum (`.hit`), and everything tappable looks tappable.

## 6. Motion & Interaction

**The signature move: the swatch fills.** Every job row carries a small colour chip and a left
rail. When that car's update is sent, the chip fills from hollow to solid teal in ~420ms and the
rail turns teal — the studio's own gesture of marking a car off the board. This is the app's only
flourish.

Everything else is spring motion (damping 1.0, response 0.3s) on transform and opacity only: zones
lift into place (`.reveal`), rows cascade at 45ms, pages enter with `animate-page-in`, sheets slide
and exit on the mirrored curve, presses register at 90ms, and haptics fire on the commit frame.
Every animation has a `prefers-reduced-motion` path, the glass goes solid under
`prefers-reduced-transparency`, seams thicken under `prefers-contrast: more`, and focus rings are
always visible in the hue of whatever is focused.

## 7. Anti-Patterns (Banned)

- No dark theme, no dark mode, no near-black panels or sections
- No grey page with a single accent colour; no colour without a job; never more than four hues on
  one screen; no purple or violet
- No gradient text, no neon, no decorative gradients
- No card-per-row lists; no spinners for content; no emoji
- No invented data: plates are `MH 12 AB 3456`, times are `14 min ago`
- Nothing that does not exist in this product: no charts, feeds, analytics, sensors or settings
