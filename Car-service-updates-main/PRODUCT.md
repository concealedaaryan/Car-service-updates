# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two roles, one shared studio phone.

- **Worker (technician).** Standing in a spray-bay doorway or at the car, phone in one hand,
  often with the other hand wet, gloved or holding a cloth. Their job: finish a car and tell
  the customer it is done. Restricted to picking the customer, taking the photo, choosing the
  service and marking it complete.
- **Owner (admin).** Sees the whole app: the day's state, every job, the message log, customers,
  services, WhatsApp configuration, team PINs. Uses it in two different situations — in the
  studio during the day, and at night from home to check what happened.

The customer never opens the app. They receive a WhatsApp message.

## Product Purpose

Send the customer a WhatsApp update at the moment their car is finished, from the same phone
that just photographed it. The product exists because the studio forgets, or sends nothing at
all, and the customer is left ringing to ask whether the car is ready.

Success is a day where every finished car produced a message, and the owner can prove it
without asking anyone.

## Positioning

The update is sent by the person who finished the car, at the moment they finish it, inside the
same four steps that record the job. A studio could not copy this with a messaging tool bolted
next to a job sheet: there is no separate sending step to forget, and no second person to
notify.

It also never loses an update. With no connection the job is queued on the phone and goes out
by itself when the connection returns, so a dead spot in the bay cannot cost the studio a
customer.

## Operating Context

- A working detailing studio in India: number plates like `MH 12 AB 3456`, phone numbers like
  `+91 98200 12345`, services like ceramic coating, interior deep clean, paint correction.
- One phone, many hands. Each person signs in with a 4-digit PIN and signs out at the end of a
  shift, so every job is attributable to whoever finished it.
- Photographs are of the actual car, taken in the bay under work lamps: gloss, clearcoat,
  water beading, the finish the customer paid for.
- WhatsApp is the only channel that reaches the customer. Until a business number and an
  approved template exist, the app runs in simulator mode and records the message without
  sending it.
- Connectivity in the bay is unreliable. Queued work is normal, not an error state.

## Capabilities and Constraints

Confirmed and in use: PIN sign-in with sessions; admin and worker roles; worker restriction to
customer → photo → service → complete; jobs with photo, service, status and timestamps;
WhatsApp template send with simulator and live modes; offline queue with automatic flush;
customers; services with prices; team accounts with PIN management; message log; installable
PWA with a service worker; Express + SQLite server with tests.

Constraints carried into any redesign:

- **This redesign is visual only.** Flows, copy, roles, endpoints, queue behaviour, simulator
  default and data model must not change.
- Mobile-first, one-handed, on a phone in a workshop. Desktop is not a target.
- No stock photography presented as studio work; car imagery is whatever the studio shoots.

## Brand Commitments

The studio name is configured in-app by the owner and must remain configurable; the app ships a
small car mark used as the icon. No fixed palette, typeface or logo commitment was confirmed —
the visual world is open to replacement.

## Evidence on Hand

- Working product: `server/` (Express + SQLite, auth and API tests) and `web/` (React + Vite PWA).
- Seeded demo data: Owner (PIN 1234), Ravi (1111), Suresh (2222) and example customers, services
  and jobs. Seeded data is demonstration only.
- No customer testimonials, no press, no benchmarks, no real message history, no real studio
  photography on hand. Nothing of the kind may be invented for the interface.

## Product Principles

1. The message leaves when the car is done, sent by the hand that finished it.
2. A technician's loop is the product: pick the car, shoot it, choose the service, send.
3. "Sent" is a fact the app can prove, not a hope. Queued is a normal state, never a failure.
4. One phone, many hands: the app always knows whose hand it is.
5. The owner reads state, not reports: how many cars, how many messages, what did not go out.

## Accessibility & Inclusion

- Must stay readable in a lit workshop in daylight, and for users in their forties and older:
  generous type sizes and strong contrast are requirements, not preferences.
- Tap targets must work one-handed, with gloves or wet hands.
- Costs of failure are concrete: a missed update is a customer ringing the studio, so feedback
  for "sent", "queued" and "failed" must be unmistakable.
