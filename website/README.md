# Showframe website

The landing page, privacy policy (`/privacy`) and help page (`/support`) that the App Store listing links to.
Plain HTML and CSS, no build step. The fonts are the app's own (Instrument Serif and Inter, OFL), served from
`fonts/` so the site makes no third-party requests.

- **Preview**: `npx serve website` and open the address it prints.
- **Deploy**: from this folder, `npx vercel@latest` (a preview) or `npx vercel@latest --prod`. `vercel.json`
  turns on clean URLs (`/privacy` serves `privacy/index.html`).
- **Before the first deploy**: replace `[[EMAIL]]` (support address) and `[[OPERATOR]]` (who runs the app, for
  the privacy policy) in `privacy/index.html` and `support/index.html`.
- **The address** is also in the app (`src/constants/site.ts`, opened from Settings → About): keep the two in step.
