# 07 · Live 3D scene & camera

Implementation: `frontend/src/features/live/ClinicScene.tsx`,
`frontend/src/features/live/cameraMath.ts`, `frontend/src/features/live/LivePage.tsx`.

## Floor and furniture

- One clean neutral floor slab (`26.4 × 0.2 × 20.4`, `#f3f4f6`) at `y = 0`; no
  `GridHelper` and no coloured floor patches.
- Eight configured doctor rooms: pastel room bodies + cap roofs, door panels
  and handles, with 3D canvas-texture room labels showing the configured doctor
  name above each room.
- 24 waiting chairs in a 4 × 6 grid (`CHAIR_SPEC`): legs, seat, backrest and
  armrests with consistent dimensions.
- Chairs show triage colour on the cushion/backrest when occupied by a waiting
  ticket; rooms light with triage colour while a doctor holds an active entry.

## Characters

- Generic CC0 GLB avatars in `frontend/public/models/` (see `models/README.md`).
- Doctors are chosen from room id parity for visual variety.
- Waiting patients use a pre-articulated seated variant (`makeSeatedVariant`)
  selected by the synthetic `patient_gender` label (`FEMALE`/`MALE`/`OTHER`) and
  grounded on the chair (`placeSeatedCharacter`); no real patient data is shown.
- Room patients/doctors are grounded copies placed just outside/in front of the
  room door facing each other.

## Camera presets

| Preset | Position | Target |
|---|---|---|
| `overview` | `[18, 16, 18]` | `[0, 0, 0]` |
| `waiting` | `[7, 10, 12]` | `[-2, 0, 2]` |
| `doctors` | `[14, 10, -4]` | `[5, 0, -4]` |

- Preset transitions lerp camera position/target unless `prefers-reduced-motion`
  is set (instant snap).
- Any OrbitControls `start` (pointer/touch) or canvas `wheel` event cancels the
  preset transition immediately, and custom zoom actions cancel it as well, so
  preset animation never fights user camera control.
- `OrbitControls`: damping on, screen-space panning, pan mode toggled by the
  hand button (`LEFT = PAN` vs `ROTATE`), `minDistance = 3`, `maxDistance = 44`,
  `maxPolarAngle = π / 2.15`.

## Log-scale zoom

`cameraMath.ts` defines pure, tested helpers (`cameraMath.test.ts`):

- `clampDistance(d, min=3, max=44)`
- `dollyDistance(current, factor)` — zoom-in button factor `0.8`, zoom-out `1.25`
- `distanceToZoomPercent(d)` — `100 * ln(max/d) / ln(max/min)` (0 = farthest,
  100 = closest)
- `zoomPercentToDistance(p)` — `max * (min/max)^(p/100)`

The zoom slider (0–100) calls `ClinicSceneHandle.setZoom(percent)`, moving the
camera along the current target→camera offset. The scene emits rounded zoom
percent changes to update the slider as the user wheels, drags, selects presets
or resets the view. Reset returns to the `overview` preset.

## WebGL fallback

If WebGL context creation fails, `ClinicScene` calls `onFallback` and
`LivePage` renders the same waiting queue as a plain priority-ordered list.
