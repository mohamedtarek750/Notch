# Session Page: Editorial Studio

The Session Page uses the approved Editorial Studio direction: a warm, low contrast canvas; open central lesson column; quiet side panels; and restrained violet accents. Georgia is reserved for lesson headings, while system sans-serif carries teaching text and monospace labels identify course context and progress. Cards and controls use subtle borders, rounded corners, visible keyboard focus, and reduced-motion support. Light and dark themes share the same token structure.

## Responsive behavior

- Wide screens keep the roadmap and support tools alongside the lesson. Related teaching primitives place the plot beside its expression and table; other canvas content flows in readable cards.
- At 851–1200px, the roadmap stays alongside the lesson and support moves below it.
- At 850px and below, the existing Roadmap, Learning, and Chat / Content tabs show one panel at a time. The teaching canvas becomes one column, the personalization panel moves to a bottom sheet position, and navigation and course context wrap to fit narrow widths.
- Short desktop viewports reduce heading, explanation, and plot height to keep the teaching content in view.

## Turbopack boundary resolution

The original Next.js 16.4.6 Turbopack failure came from the frontend importing the teaching canvas module from `engine/`, outside the configured `turbopack.root` (`Notch-Demo`). Integration now keeps the pure, browser-safe teaching-canvas contract and evaluator in one neutral `Notch-Demo/shared` module inside the configured Turbopack root; the frontend and engine entry points re-export that same implementation. The frontend no longer imports engine files, and server validation/authorization still runs through the engine entry point. No warning filter or suppression was added, and `next.config.ts` remains unchanged.
## Unresolved development warning

During `next dev`, Next.js reports that `/student/courses/[courseId]/[[...section]]` is rendering with server caches disabled. The message says React DevTools Component Metadata may not accurately describe static prerenderability and runtime prefetchability for that navigation. The page works in the deterministic browser regressions and both production bundlers are being verified; the development-only metadata warning remains unresolved. It has not been filtered or suppressed.

## Integration run notes

Run the frontend from `Notch-Demo/frontend` with `npm run dev`, then open `/student/courses/<courseId>/lectures/<lectureKey>` in the authenticated student portal. The live teacher requires the existing Django teaching endpoints, published course sources, and academic authorization; the browser regressions use deterministic API fixtures. Real teaching actions can enqueue the existing tutor job, so do not trigger them when working under a no-model-request constraint.
