# 09 · Anatomical & clinical illustrations

Source: `frontend/src/components/illustrations/MedicalIllustrations.tsx`.
All drawings are original local inline SVG line art (monochrome `currentColor`),
so there are no external image requests, tracking, or runtime dependencies.

| Kind | Subject | Typical placements |
|---|---|---|
| `figure` | Full human figure with anatomical guide lines | Public landing journey panel, design gallery |
| `heart` | Heart | Cardiology service card, gallery |
| `brain` | Brain with sulci | Design gallery, anatomical studies |
| `lungs` | Lungs | Pulmonology service card, gallery |
| `kidney` | Paired kidneys | Design gallery, anatomical studies |
| `digestive` | Stomach and digestive tract | Design gallery, anatomical studies |
| `eye` | Eye | Ophthalmology service card, gallery |
| `tooth` | Tooth | Dentistry service card, gallery |
| `bone` | Long bone | Orthopedics department card, gallery |
| `stethoscope` | Stethoscope | General medicine / department cards, gallery |

| `frontend/public/images/` | Locally bundled consultation engraving and care-team editorial images | Original project artwork; see [frontend/public/README.md](../../frontend/public/README.md) |
| `frontend/public/avatars/` | Editorial doctor/staff avatar SVGs | Original project artwork |

Additional editorial engravings appear inline on the login page
(`ClassicalCareEngraving`, two standing figures with leader lines) and in the
public footer (single seated classical figure). The landing hero uses
`frontend/public/images/vita-hero-engraving.png`, a larger two-figure
classical engraving with a fern extracted from the supplied reference video,
authored as transparent black line art. The four service-section diagrams
(`anatomy-heart.png`, `anatomy-eye.png`, `anatomy-lungs.png`,
`anatomy-tooth.png`) are the high-resolution monochrome engravings from the
supplied anatomical asset collection, likewise converted to transparent line art.

## Usage rules

- Decorative illustrations use `aria-hidden="true"` and never carry clinical
  claims or patient data.
- Stroke uses `currentColor` (ink `#18181b` on paper/peach/mint surfaces) so
  line art stays legible in both light cards and dark bands where styled.
- Department cards select a kind from the local department store data; missing
  or unknown kinds fall back to the `stethoscope` illustration.
- New illustrations go in the same component file (or local `public/images/`
  SVG assets) and are listed in this table; no unlicensed stock imagery or
  commercial fonts are introduced.
