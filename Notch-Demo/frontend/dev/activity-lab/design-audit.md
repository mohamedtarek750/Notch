# Phase 5A.1 design consistency audit

Starting revision `826f71cdb8bc288285f4bc47e1d519db455520a4`.

## Repository reference

The instructor dashboard uses shared Card, Button and Progress components. It stacks cards on small viewports and expands to two or three columns. The student learning page uses a central section with a 15rem roadmap and 17rem support rail at the wide breakpoint. Below that breakpoint, its shared Sheet components offer navigation and context. The fixture workspace keeps its own responsive composition and uses the same semantic styling roles.

Tailwind v4 is configured via `@import "tailwindcss"` and `@theme inline` in `app/globals.css`. Component utility classes map to CSS variables from `app/notch-tokens.css`. The root layout reads the saved `notch-appearance` value and defaults to Midnight. The independent workspace keeps its existing Light default and local theme toggle, which applies the same `data-notch-theme` mechanism.

The lab and workspace load the shared typography stylesheet and bundled font files. Inter is the English font, IBM Plex Sans Arabic supplies Arabic text and fallback, and STIX Two Math supplies math notation in the shared stylesheet. The workspace uses the Notch heading and lesson classes. Default button sizing matches the shared 44px control height, 15px semibold label and 12px radius. The harness mirrors Card surfaces and native control styling through tokens. The Tailwind-dependent React components remain available to Person 3 in the application.

## Exact color values

All names below are prefixed with `--notch-`.

| Token | Light | Midnight |
|---|---|---|
| primary | #5B36C8 | #A78BFA |
| on-primary | #FFFFFF | #140F26 |
| hover | #4D2BAC | #BBA3FF |
| active | #40228E | #9C7BF2 |
| accent-soft (secondary surface) | #EEE8FF | #2B2250 |
| accent-text (secondary foreground) | #4D2BAC | #C4B0FF |
| canvas | #F7F6FB | #0D0C12 |
| surface | #FFFFFF | #17161F |
| raised | #FFFFFF | #1E1C28 |
| subtle | #F0EDF7 | #1E1C28 |
| ink | #19152B | #F1F0F7 |
| muted | #635F73 | #9591AB |
| line | #DDD9E7 | #2A2837 |
| control | #817A90 | #7D7893 |
| focus | #663FD8 | #BBA3FF |
| success / success-soft | #176653 / #DFF5ED | #8FE2CB / #182F2D |
| warning / warning-soft | #795004 / #FFF2D7 | #F3CA79 / #352B1D |
| error / error-soft | #AA304F / #FCE8ED | #FFABC1 / #392330 |
| info / info-soft | #265A91 / #E6F0FC | #A7CEFF / #202D41 |
| disabled-text / disabled-bg | #686373 / #E7E4ED | #B5ADC3 / #332E41 |

The brand signature violet remains `#8B58FF`; learning actions use the semantic primary role. Spacing uses the 4, 8, 12, 16, 24, 32 and 48px tokens. The small, control and card radii are 8, 12 and 16px, with a 999px pill. The small card shadow is `0 2px 8px` at 7% brand ink in Light and 18% black in Midnight. Focus follows the shared 2px outline and 2px offset.

## Findings and refinements

- Phase 5A already used the right primary, foreground, canvas, card and accent roles in the middle panel. The inherited lab stylesheet still owned green accents, system and serif typography, mismatched control corners, reduced-opacity disabled controls and several unscoped defaults. Both development surfaces now share one Notch-token-based stylesheet and the official font assets.
- The actual-positive row uses the accent role to mark the denominator, with written category names and “used in recall” text. Success is reserved for affirmative outcomes. Undefined recall and unavailable content use warning styling. Prediction feedback and mock checkpoint outcomes retain text labels. The refinement adds no visualization colors.
- Progress, headings, disclosure, worked steps and diagram nodes keep their structure. Pending, loading, unavailable and error states use semantic surfaces. Debugging remains in the separate collapsed development section and the Activity Lab.
- The remaining integration boundary is CSS ownership. The standalone stylesheet is scoped to the two harness documents by their entry points. Person 3 can use the existing Button, Card, Sheet and shell styles when composing the middle panel. Avoid importing the harness page stylesheet into a production route.

## Reproduce

Run `.venv/Scripts/python.exe -m scripts.activity_lab --port 3067` from the repository root. Open [workspace](http://127.0.0.1:3067/workspace) or [Activity Lab](http://127.0.0.1:3067/).

```powershell
$env:NOTCH_ACTIVITY_LAB_PORT = "3067"
$env:NOTCH_DESIGN_AUDIT = "1"
node Notch-Demo/frontend/dev/activity-lab/browser.mjs
node Notch-Demo/frontend/dev/activity-lab/workspace-browser.mjs
```

The audit screenshots are stored separately from the Phase 4 and 5A evidence. For production visual comparison, see the existing `Notch-Demo/shared/evidence/foundation-ui` student and instructor captures.
