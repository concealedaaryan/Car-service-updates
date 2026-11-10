# Design System: Detailing Studio — Night Bay

Generation brief for Stitch. This is the *new* visual world for the studio's service-update
app: dark-first, warm, lit from within. It replaces the pale-bench/graphite-frame world.

## 0. Configuration

| Dial | Level | Why |
| --- | --- | --- |
| Creativity | 5 | The world shows up as light and warmth, not as decoration |
| Variance | 3 | It is a working tool. Same control, same place, every time |
| Density | 6 | Warm dark surfaces can hold more facts without shouting |
| Motion | 6 | One signature move, everything else is a spring |

## 1. Visual Theme & Atmosphere

The studio after dark. The bench is unlit; the car is under the lamps. Everything you read is
*lit*: a surface is always lighter than the ground it sits on, never darker, and the light is
warm lamp-light, not screen-light. Charcoal ground, panels lifted by a lit top edge and a warm
shadow, sharp thin specular highlights as the only decoration. Nothing glows, nothing blooms,
no neon. Colour is a state, never a mood. This is a phone app in a workshop: it must stay
readable in daylight glare and for users in their forties and older.

## 2. Colour Palette & Roles

- **Ground** `#171614` — the page itself. Warm near-black, never #000000
- **Lifted Panel** `#232220` — every working surface: list cores, cards, panels
- **Raised Key** `#2C2A26` — controls inside a panel: chips, secondary buttons, nav
- **Lamp Light** `#F4EFE6` — primary text and icons. Warm white. ~15:1 on the ground
- **Warm Grey** `#A9A39A` — secondary text, metadata. ~7:1
- **Hairline** `rgba(244,239,230,0.10)` — the only divider. 1px, never a box
- **Signal Teal** `#2DBFAE` — sent, committed, live. Never decorative, never glowing
- **Work-Lamp Amber** `#E0A24A` — queued on this phone, waiting on you
- **Rose** `#FB7185` — failed only

Banned: pure black; blue-grey or cool dark greys anywhere (the dark is warm); neon, bloom or
outer glow; gradient text; purple or violet in any form; more than one accent doing one job.

## 3. Typography Rules

- **Display & UI:** Archivo (400–800) — industrial signage and motorsport lettering. Weight
  and colour carry hierarchy, not size alone. Tracking: -0.03em at 32px, -0.015em at 17px, and
  +0.14em on uppercase labels
- **Data:** JetBrains Mono 11–13px for plates, times, counts, phone numbers and step labels.
  Tabular figures, so a number never reflows as it changes
- **Body:** 13–16px, leading 1.55. Never below 11px anywhere
- **Banned:** Inter, Roboto, Plus Jakarta Sans, DM Sans, Outfit, Space Grotesk, any serif, and
  any weight below 400 under 14px

## 4. Component Stylings

- **Panel** — the working surface: `#232220`, 16px radius, hairline border, lit top edge
  (inset white at 8%), warm shadow falling away. This is the app's only surface
- **Section header** — 11px uppercase label, tracked +0.14em, in warm grey, with an optional
  right-aligned mono meta (`3 SENT`, `1 OF 1`). A hairline separates it from the rows
- **Rows** — full-bleed inside the panel, split by hairlines, at least 56px tall. 44px
  rounded-square thumbnail (12px radius), plate in mono bold, the service name under it in warm
  grey, and a chevron inside a 32px raised disc at the end of every tappable row
- **Buttons** — standard web shapes, no instrument costume. Primary is the brightest object on
  screen, like the lamp: a 56px pill in `#F4EFE6` with near-black text and its glyph in a 36px
  graphite disc nested at the right (button-in-button). Secondary is a raised key. Destructive
  is rose text on a raised key. Pressed = 0.97 scale felt within 90ms of touch-down
- **State is drawn as light, not as badges**: waiting is matte (dim plate, no highlight); sent
  has a thin white specular highlight along the top of the row and a teal dot; queued carries an
  amber dot; failed carries a rose left edge
- **Inputs** — raised panel `#2C2A26`, 14px radius, warm white text, 2px teal focus ring
- **Sheets** — bottom sheet on `#1D1C1A` with a lit top edge; drag from the header only
- **Loaders** — skeletal rows in the exact geometry of the rows that are coming, shimmering as a
  low-opacity light sweep. Never a spinner for content
- **Empty and error states** — a composed panel naming the thing and its next action

## 5. Layout Principles

One column, maximum 32rem, centred. A single 20px stack rhythm on every page. Sections are
separated by real space, each one a lifted panel against the unlit ground. Navigation is a
floating island of raised keys; the active destination is a lit pill. The commit action is
pinned to the bottom of the phone in a bar whose top edge is a fade to the ground, never a line.

## 6. Motion & Interaction — the signature move

**The light sweep.** When a car's update is sent, a specular highlight travels across that row
once, in about 450ms, and the row keeps a thin white highlight along its top edge afterwards.
Waiting rows stay matte. This is the app's only flourish, and it means: this one is finished.
Everything else is spring motion (damping 1.0, response 0.3s) on transform and opacity only.
Pages fade-lift on entry, rows cascade at 45ms, haptics fire on the commit frame. Every
animation has a `prefers-reduced-motion` path.

## 7. Anti-Patterns (Banned)

- No instrument costume: no bezels, bezelled screens, gauges, dials, function-key bars,
  terminal prompts, or fake hardware chrome
- No glow, bloom, neon, or outer light
- No pure black, no cool blue-grey dark surfaces
- No card-per-row lists — one panel split by hairlines
- No spinners for content, no "Scroll to explore", no bouncing chevrons, no emoji
- No fake round data: plates are `MH 12 AB 3456`, times are `14 min ago`, phone numbers are full
- Nothing that does not exist in this product: no charts, feeds, analytics, sensors or settings
