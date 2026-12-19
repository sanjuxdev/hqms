# Design documentation

Editorial clinic UI and queue-behaviour diagrams for the HQMS SPA.

| Document | Contents |
|---|---|
| [01-tokens.md](01-tokens.md) | Colour, type, spacing, radius, motion and triage tokens |
| [02-layout-grid.md](02-layout-grid.md) | Hairline column grid, shell layout and responsive breakpoints |
| [03-wireframes.md](03-wireframes.md) | Page-level wireframes for public, staff and display surfaces |
| [04-components.md](04-components.md) | Primitives, editorial patterns and accessibility contracts |
| [05-priority-routing-flow.md](05-priority-routing-flow.md) | Emergency auto-routing, preemption and priority selection |
| [06-state-machine.md](06-state-machine.md) | Queue entry lifecycle including `CALLED -> WAITING` preemption |
| [07-live-3d-camera.md](07-live-3d-camera.md) | Live 3D floor, chairs, avatars, presets and log-scale zoom |
| [08-data-flow.md](08-data-flow.md) | Browser ↔ FastAPI ↔ database flow, polling/SSE and privacy boundary |
| [09-anatomical-illustrations.md](09-anatomical-illustrations.md) | Local anatomical/organ line-art library and placement |

The legacy dark `ops` surface is retired; every SPA page uses the light
`admin` editorial theme with inverted charcoal bands where contrast is needed.
