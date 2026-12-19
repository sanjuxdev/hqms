# 03 · Page wireframes

## Public landing (`/welcome`)

```text
[ Vita Clinic ]   [ About Us · Services · Specialists · Reviews ]   [ Sign in ] [ Sign up ] [ ≡ ]
──────────────────────────────────────────────────────────────────────────────────────
Hairline column grid over off-white → peach → pale-yellow → mint gradient wash
┌────────────────────────────────┬─────────────────────────────────────────────────┐
│ Serif hero (title case):       │ Original classical engraving: seated woman in  │
│ "Your Health                   │ an ornate chair facing a standing woman who    │
│  Our Priority"                │ holds a fern frond; black line art, transparent │
│ Small sans intro copy          │ background, filling the right half to the fold │
│ Peach/yellow patient access card (animated pop): │                              │
│   "New patient?" / Sign in or sign up             │                              │
│   [Sign In] [Create account]                      │                              │
│ Both open inline welcome-page modals (username + │                              │
│ password only) and route by account role          │                              │
└────────────────────────────────┴─────────────────────────────────────────────────┘
──────────────────────────────────────────────────────────────────────────────────────
Charcoal band (04 numbered principles in two columns):
  01 Experienced Professionals / 02 Patient-Centered Care
  03 State-of-the-Art Facilities / 04 Proven Results
Three tilted photo cards overlapping the band's lower edge
Our specialists: serif title + view-all (/all-specialists), horizontally
  scrollable doctor carousel with six distinct portraits, bold names above
  designations, left/right buttons, arrow keys and a peel transition
Our services: serif title + view-all, nine hairline-divided columns in a
  3-column grid (Cardiology, Ophthalmology, Orthopedics, General Medicine,
  Pulmonology, Emergency Medicine, Dressing & Procedures,
  Vaccination & Preventive, Dentistry), each with its own user-supplied sketch
  diagram from `doc-images/sketches-of-services/` + title + one-line copy
Review card: split image + charcoal panel, pale-yellow seal, 5 stars,
  "Excellent service and professional team at Vita Clinic. Highly recommend"
Booking: "Book a consultation" opens an in-page modal (department + time,
  demo confirmation) instead of navigating away.
Smooth anchor scrolling and scroll-linked section reveal animations.
Multi-column footer (icon socials) + giant "Vita Clinic" serif wordmark
```

## All specialists (`/all-specialists`)

- Search field filters by synthetic doctor name, title or category.
- Seven category sections (Primary & General Care through Supportive Care) list
  every requested high-end hospital title, each with 2–3 synthetic doctors.
- Every doctor uses a deterministic locally generated SVG portrait and a
  written description; the profile also records a synthetic gender and shows
  it on the card. No external image or patient data is used.

## Login (`/login`)

- Same public wordmark/nav; split hero: serif title + priority chips on the left.
- Staff sign-in card on the right, backed by the classical human-figure
  engraving. Form fields, primary ink pill, demo account chips (dev only),
  optional OAuth, privacy hint.
- Below: charcoal "Why Vita?" band, tilted specialist collage, specialist
  spotlight + filterable directory, 4-column services line art, review card.

## Staff dashboard (`/`)

- Header: eyebrow "Live operations", serif title "Queue command", connection
  status and "Open queue" action.
- Emergency / oldest-wait banners.
- KPI row: Waiting, In service, Mean wait, No-show rate.
- Automated simulation card (when `queue:register`).
- Two-column: **Next in priority order** list (server effective-priority order;
  ticket, triage badge, waited, status) and **Doctors** list.
- Bottom cards: register shortcut, priority rules, today's totals.

## Queue (`/queue`)

- Tabs: Live queue / History.
- Search, triage filter, status filter, "Register patient" dialog (triage
  cards + optional synthetic gender).
- Live list/table in server priority order with call/cancel/priority actions;
  single-flight action guard per action.
- Detail drawer with append-only event timeline.
- History paginated table with entry events drawer.

## Doctor console (`/console`)

- Current patient ticket card with next state action (single-flight "Call
  next" / Start / Complete / No-show).
- Priority-ordered waiting list preview; ticket codes and triage labels only.

## Live 3D (`/live`)

- Header with Simulation lab link (permission-gated).
- KPI row: Waiting / In rooms / Longest wait.
- Auto simulation panel (`queue:register` only): scenario select, Run / Stop /
  Reset buttons, status badge (Ready → Patients arriving → Assessing conditions
  → Allocating rooms → Completed), arrived/total progress bar, waiting-area and
  room occupancy plus emergency counts, and a compact activity log with
  highlighted emergencies. Simulated tickets carry a SIM badge in the queue.
- Clinic floor card: preset segmented control (Overview / Waiting / Rooms),
  WebGL canvas (`ClinicScene`), triage legend, camera controls (hand/pan,
  zoom in, zoom slider, zoom out, reset), room status strip.
- Waiting preview strip of ticket badges.
- Non-WebGL fallback renders a plain priority list.

## Analytics, audit, doctors, users, settings

- Shared page header + card/table primitives.
- Analytics: KPI + charts; Audit: filterable append-only event table with CSV
  export; Doctors/Departments: directory cards; Users: staff administration
  table/dialogs; Settings: validated clinic/queue-rules form.

## Public display (`/display`) and kiosk (`/kiosk.html`)

- Display: charcoal "Now serving" panel with oversized ticket codes, paper
  "Up next" list, clock and privacy footer.
- Kiosk: three large triage buttons with labels/hints, optional sound toggle,
  ticket result dialog.
