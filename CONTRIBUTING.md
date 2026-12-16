# Contributing to Crafted Notion - Studio CRM

Before adding or editing any feature, read [GEMINI.md](./GEMINI.md) and `/docs/PRD.md`.

## UX & Performance Rules (Required on All Changes)

1. **Bundle Budget**: Keep first-route initial JS strictly under **200 KB gzipped** (enforced in CI via `npm run budget:check`). Route-split pages and dynamically `import()` heavy libraries (`@react-pdf/renderer`, `recharts`, `@fullcalendar/react`, CSV mappers, modals).
2. **Perceived Speed & Caching**:
   - Use optimistic updates (`onMutate` / `onError` rollback + calm toast / `onSettled`) on common writes (stage moves, status ticks, timers, delivery receiving, notes, notification reads).
   - Prefetch detail routes and heavy chunks on `onMouseEnter`, `onFocus`, and `onTouchStart`.
   - Use `QUERY_STALE` tiers (`REFERENCE`: 15 min, `OPERATIONAL`: 30 s, `LIVE`: 15 s) and `keepPreviousData`; rely on Supabase Realtime + invalidation instead of polling.
   - Autosave freeform edits with `useDebouncedSave` (~400 ms) and `<SaveIndicator />`; debounce search inputs at 150 ms (`useDebouncedValue`).
3. **Motion & Layout Stability**:
   - Animate **only `transform` and `opacity`** (120–220 ms, `ease-out` enter, `ease-in` exit). Never animate `width`, `height`, `top`, or `left`.
   - Match skeleton dimensions to loaded cards/rows (`CLS < 0.05`); never show full-screen spinners.
   - Respect `prefers-reduced-motion`, preserve `touch-action: manipulation`, and keep active press scale (`0.98`) + focus rings visible.
   - Use `navigateWithTransition` (View Transitions API with graceful fallback) for route & list-to-detail transitions.
4. **Rendering & Images**:
   - Paginate lists at 50 rows server-side and virtualize with `<VirtualList />` (`@tanstack/react-virtual`) when >30 items render.
   - Compress uploads to <=1600 px WebP (~300 KB) and use `<StorageImage />` (cached signed URLs, `loading="lazy"`, `decoding="async"`, explicit width/height, blurred placeholder).
   - Self-host Latin fonts (`public/fonts/*.woff2`, `font-display: swap`), preloading only main body weights (`400` and `600`).
5. **Mobile & PWA**:
   - Maintain `>= 16 px` body text, `>= 44 px` tap targets, zero hover-only actions, zero horizontal overflow, safe-area insets, and explicit `inputMode` (`tel`, `email`, `decimal`) on mobile inputs.
   - Keep `vite-plugin-pwa` in `prompt` mode with `<PwaUpdateToast />` so updates never interrupt unsaved or offline work.
