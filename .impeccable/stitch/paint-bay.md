# Design System: Detailing Studio — Paint Bay

Generation brief for Stitch. Light theme only: this app has no dark mode and no dark surfaces.
Hierarchy between sections is the point: every section owns a colour, so a glance tells you
which part of the studio you are looking at.

## 0. Configuration

| Dial | Level | Why |
| --- | --- | --- |
| Creativity | 6 | Colour does real jobs: state, zone, priority |
| Variance | 3 | A working tool: same control, same place, every time |
| Density | 6 | Six to ten real facts per screen, never cramped |
| Motion | 6 | One signature move; everything else is a spring |

## 1. Visual Theme & Atmosphere

The studio's colour deck in daylight. The page is a cool paper bench; each section is a flat
tinted band of its own colour, like a paint chip laid on the bench, holding white panels that
carry the actual content. Colour is never decoration: a section's colour is its identity and its
family of states. Type is dark and generous, contrast is high, and every surface has a defined
edge — this is read in a lit workshop, in daylight, by people in their forties and older.

## 2. Colour Palette & Roles

**Structure**

- **Bench** `#EDF0F5` — the page ground
- **Pure **`#FFFFFF` — every content panel
- **Ink** `#0B1220` — primary text and the primary action. 16:1 on white
- **Ink Secondary** `#4A5468` — descriptions, metadata. 7.5:1 on white
- **Hairline** `rgba(11,18,32,0.10)` — the only divider. 1px

**The colour deck** — each hue has a deep (labels, swatches, actions) and a tint (its zone band
and its wells):

- **Teal** deep `#0F766E`, tint `#E4F3F0` — the studio's own colour: sent, committed, live
- **Blue** deep `#1D4ED8`, tint `#E8EEFC` — work in hand, in progress, in the bay
- **Amber** deep `#B45309`, tint `#FBF0E0` — waiting, queued on this phone, needs a person
- **Emerald** deep `#047857`, tint `#E6F4EC` — delivered, paid, closed
- **Rose** deep `#BE123C`, tint `#FBE9EE` — failed, not delivered, refused

Banned: a grey page with one accent (the category default); more than four hues on one screen;
purple or violet; colour used as decoration with no job; low-contrast pastel text; any dark
surface or dark mode.

## 3. Typography Rules

- **Display & UI:** Archivo (400–800). Weight and colour carry hierarchy, not size alone.
  Tracking -0.03em at 32px, -0.015em at 17px, +0.14em on uppercase labels
- **Data:** JetBrains Mono 11–13px for plates, times, counts, phone numbers, section numbers.
  Tabular figures, so a number never reflows as it changes
- **Body:** 14–16px, leading 1.55. Nothing below 11px
- **Banned:** Inter, Roboto, DM Sans, Outfit, Space Grotesk, any serif, any weight below 400
  under 14px

## 4. Component Stylings

- **Zone** — a section: a full-bleed band in its hue's tint, 20px radius, holding a white panel
- **Zone header** — a filled swatch chip in the hue's deep, the section number in mono
  (`01`, `02`), the title in 11px uppercase tracked +0.14em in the deep hue, and an optional
  right-aligned mono meta (`3 SENT`). A hairline in the hue separates it from the rows
- **Panel** — white, 16px radius, hairline border, soft shadow falling away. The only content
  surface
- **Rows** — full-bleed in the panel, split by hairlines, at least 56px tall: 44px rounded-square
  thumbnail, plate in JetBrains Mono bold, service name beneath in ink secondary, a status chip
  in the section's colour, and a chevron in a 32px tinted disc at the end of every tappable row
- **Status chips** — small filled pills in the state's colour, white or deep text on the tint,
  reading `SENT`, `QUEUED`, `FAILED`, `DELIVERED`. State is never only a dot
- **Buttons** — standard web shapes. Primary is a 56px ink pill with white text and its glyph in
  a white disc nested at the right (button-in-button). Secondary is a white raised key. Tertiary
  actions are deep-hue text on the hue's tint. Pressed = 0.97 scale within 90ms of touch-down
- **Inputs** — white, 14px radius, 2px focus ring in the active hue
- **Sheets** — white bottom sheet, 24px top radius, drag from the header only
- **Loaders** — skeletal rows in the exact geometry of the rows that are coming, tinted to the
  zone's hue. Never a spinner for content
- **Empty and error states** — a panel in the relevant hue naming the thing and its next action

## 5. Layout Principles

One column, maximum 32rem, centred, on a single 20px stack. Every section is a tinted zone; no
two adjacent sections share a hue. Numbers lead: the day's figures are the loudest object on the
page, then status, then the list. The primary action is pinned in a bar at the bottom of the
phone whose top edge fades into the bench, never a line. Navigation is a floating island; the
active destination is an ink pill.

## 6. Motion & Interaction — the signature move

**The swatch fills.** Every job row carries a small colour chip. When that car's update is sent,
the chip fills from hollow to solid teal in about 400ms and the row's left rail turns teal — the
studio's own gesture of marking a car off the board. This is the app's only flourish. Everything
else is spring motion (damping 1.0, response 0.3s) on transform and opacity only; zones lift into
place on entry, rows cascade at 45ms, haptics fire on the commit frame, and every animation has a
`prefers-reduced-motion` path.

## 7. Anti-Patterns (Banned)

- No dark theme, no dark mode, no near-black panels
- No grey page with one accent colour; no colour without a job
- No purple or violet; no gradient text; no neon
- No card-per-row lists — one panel split by hairlines inside its zone
- No spinners for content, no "Scroll to explore", no bouncing chevrons, no emoji
- No fake round data: plates are `MH 12 AB 3456`, times are `14 min ago`, numbers are full
- Nothing that does not exist in this product: no charts, feeds, analytics, sensors or settings
