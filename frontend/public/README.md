# Bundled visual assets & credits

All visual assets are served locally so the app makes no third-party image,
font, or model requests and never ships secrets.

| Path | Contents | Source / licence |
|---|---|---|
| `avatars/*.svg` | Editorial doctor and staff portrait avatars | Original project SVG illustrations |
| `images/hero-consultation.jpg` | Monochrome consultation engraving used on the public landing page | Local project artwork generated for this project; no stock-photo licence dependency |
| `images/vita-hero-engraving.png` | Replaced with `01_tulsi_offering_consultation.png` from `doc-images/indian_historical_human_sketches/` | User-supplied Indian historical human sketch |
| `images/sketches/*.png` | 20 Indian historical human sketches used across the welcome page, public pages, patient portal, login, display board, and staff shell | Copied, trimmed, and resized from `doc-images/indian_historical_human_sketches/` |
| `images/anatomy-heart.png` | Cardiology engraving | Original project artwork extracted from the user-supplied anatomical asset reference; transparent line art |
| `images/anatomy-eye.png` | Ophthalmology engraving | Original project artwork extracted from the user-supplied anatomical asset reference; transparent line art |
| `images/anatomy-lungs.png` | Pulmonology engraving | Original project artwork extracted from the user-supplied anatomical asset reference; transparent line art |
| `images/anatomy-tooth.png` | Dentistry engraving | Original project artwork extracted from the user-supplied anatomical asset reference; transparent line art |
| `images/services/*.png` | Nine service engraving illustrations shown in full on the welcome page | User-supplied engravings in `doc-images/medical_services_engravings/medical_services/`, background-removed and resized to 512x512 for web |
| `images/collage-left.jpg` | Left tilted team photo | Original project artwork extracted from the supplied reference frame |
| `images/collage-center.jpg` | Centre tilted team photo | Original project artwork extracted from the supplied reference frame |
| `images/collage-right.jpg` | Right tilted team photo | Original project artwork extracted from the supplied reference frame |
| `images/doctors/*.jpg` | All 124 named clinician portraits | User-supplied doctor asset collection in `doc-images/synthetic_doctors_roster_124/`, mapped to profile IDs |
| `images/specialists/*.jpg` | 124 clinician portraits for the welcome-page auto-scroll marquee | Copied 1:1 from `doc-images/no_names/` (manifest order matches the `/all-specialists` directory), same filenames as `images/doctors/` |
| `images/specialist-anatomy.svg` | Anatomical figure with organ callouts on the all-specialists page | Original project SVG diagram |
| `images/specialist-doctor.jpg` | Legacy featured clinician portrait (no longer referenced by the welcome page) | Original project artwork extracted from the supplied reference frame |
| `images/specialist-1.jpg` … `images/specialist-5.jpg` | Legacy featured clinician portraits (no longer referenced by the welcome page) | Original project artwork cropped from the bundled local care-team image |
| `images/healthcare-team.jpg` | Care-team editorial image used in public story/team sections | Local project artwork generated for this project; no stock-photo licence dependency |
| `models/*.glb` | Generic Live 3D clinician and patient avatars | CC0 1.0 Universal — see [models/README.md](models/README.md) |
| `favicon.svg` | App icon | Original project SVG |

Inline anatomical and clinical line art lives in
`frontend/src/components/illustrations/MedicalIllustrations.tsx` and on the
login page; it is original SVG authored for this repository.

## Fonts

Fonts are self-hosted at build time with Vite from the `@fontsource` packages:

- **Instrument Serif** (`@fontsource/instrument-serif`) — display serif, SIL Open Font License 1.1.
- **Inter Variable** (`@fontsource-variable/inter`) — UI sans, SIL Open Font License 1.1.
- **JetBrains Mono Variable** (`@fontsource-variable/jetbrains-mono`) — data mono, SIL Open Font License 1.1.

No Google Fonts CDN or other remote font host is contacted at runtime.
