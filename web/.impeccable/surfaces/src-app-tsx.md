---
version: 1
slug: "src-app-tsx"
primary_target: "src/App.tsx"
related_targets: ["src/pages/ValidacionPage.tsx","src/pages/CronoPage.tsx","src/pages/ExposicionPage.tsx"]
---

# Surface brief: Cronoauga web app (all surfaces)

- Scope: secretaría shell + pages, Toma de tempos (/validacion + ReviewWizard), Crono móbil (/crono), Exposición, Login.
- Mode: Operate (Exposición: Read, projected).
- Audience/job: see PRODUCT.md. Galician only.
- Constraints: keep data-testid, print styles (octavillas A7, resultados), keyboard shortcuts in the wizard.
- User steer: chose "Corcheras"; remove the red float-dot rule under each lane.

## Direction contract

THESIS: Cronoauga reads like the pool itself: lane ropes, water-tinted ground and condensed scoreboard numerals. It refuses the grey admin dashboard with one blue accent.

OWN-WORLD: Water ground #eef6f8, deep-teal shell #073f50, teal #0b5d74 for primary action and validated state, float yellow #f2c230 for selection and pending, ink #0d1b24. Red appears only for rejected/danger. Barlow for UI, Barlow Condensed for titles, lane numbers and times. Pill buttons, 12px rows, 1px water-line borders.

STORY: The secretaría sees which lanes are done, pending or missing in one glance, validates them and approves the heat. Timekeepers know their lane and send one time. The stands read results.

FIRST VIEWPORT: Deep-teal top bar with brand and horizontal nav (active link underlined in float yellow). Page head: condensed title "50 m Libre Feminino · Serie 3/6" left, "Revisar con fotos" + "Aprobar serie e seguir" right. Below, the rope; below that, one row per lane: number, swimmer, source, time right-aligned, state pill, actions.

FORM: Lane rope as the signature move: the heat's progress is a rope of eight float pills coloured by lane state (teal validated, yellow pending, red rejected, pale empty/waiting), shown in Toma de tempos, the crono header and the review wizard. Position 7 of the ordered grounded list was assigned; the user chose the pick (position 1). seed:8dd8d776b1c01341

FINISH: "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
