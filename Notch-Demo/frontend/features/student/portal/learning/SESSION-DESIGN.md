# Session Page: Editorial Studio

The Session Page uses the approved Editorial Studio direction: a warm, low contrast canvas; open central lesson column; quiet side panels; and restrained violet accents. Georgia is reserved for lesson headings, while system sans-serif carries teaching text and monospace labels identify course context and progress. Cards and controls use subtle borders, rounded corners, visible keyboard focus, and reduced-motion support. Light and dark themes share the same token structure.

## Responsive behavior

- Wide screens keep the roadmap and support tools alongside the lesson. Related teaching primitives place the plot beside its expression and table; other canvas content flows in readable cards.
- At 851–1200px, the roadmap stays alongside the lesson and support moves below it.
- At 850px and below, the existing Roadmap, Learning, and Chat / Content tabs show one panel at a time. The teaching canvas becomes one column, the personalization panel moves to a bottom sheet position, and navigation and course context wrap to fit narrow widths.
- Short desktop viewports reduce heading, explanation, and plot height to keep the teaching content in view.

## Unresolved Next.js development warning

With Next.js 16.4.6 and the configured Turbopack bundler, the dev server starts, but requesting the existing Session Page route returns HTTP 500 during compilation. Turbopack reports that it cannot resolve `../../../engine/src/teaching-canvas` from `frontend/services/teaching-canvas.ts`. The file exists at the repository's `engine/src/teaching-canvas.ts`, outside the configured `turbopack.root` (`Notch-Demo`). Next.js's Turbopack guide says linked/direct files outside the root are not resolved by default. The default Turbopack production build reports the same issue. No warning filter or suppression was added, and `next.config.ts` was left unchanged. The supported webpack production build compiles successfully; the Turbopack development resolution remains open for follow-up.