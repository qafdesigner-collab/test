# YamaChiki — QA report (development, 13 Dec 2026)

Tested locally in headless Chromium (Playwright). Real-device and cross-browser checks (Safari iOS, Samsung
Internet, Firefox) are still recommended on the live hosting.

## Website 1 (recommended): responsive and functional checks, all passed

At 320 / 375 / 390 / 430 / 768 / 1024 / 1440 / 1920 px, in both English (LTR) and Arabic (RTL):

| Check | Result |
|---|---|
| Horizontal overflow | None at any width, either language |
| JavaScript console errors / failed requests / 4xx | None |
| Broken images / images without `alt` | None |
| Headings | Exactly one `h1`; logical h2/h3 order |
| Anchor links (`#home`, `#about`, `#contact`, …) | All targets exist |
| Touch targets | All visible links/buttons ≥ 44×44 px |
| Language switch | Instant, no page reload; `lang`/`dir`, title and meta description update |
| Language persistence | Saved in localStorage, restored after reload; `?lang=ar` supported |
| Arabic coverage | No untranslated English UI strings in Arabic mode |
| Mobile menu | Opens as a full-screen panel (also after scrolling), closes on link click and Esc, traps focus, scrolls to the section |
| Sticky Order CTA (< 1024 px) | Slim floating button (44 px). Hidden at the top, hidden while scrolling down, shown when scrolling up past the hero, hidden over the footer |
| Config-driven content | Verified: Deliveroo URL, mailto, wa.me link, social icons, partner going live, contact cards and partners rendered from config |
| Reduced motion | Animations, ticker, steam and reveals disabled under `prefers-reduced-motion` |

## Websites 2–4 (Tokyo After Dark, Craft & Minimalism, Street Gourmet): all passed

At the same 8 widths: no horizontal overflow, no console errors or failed requests, no broken images, no
`#` or dead anchor links (Order buttons open Deliveroo), all links and buttons ≥ 44×44 px, and no
"temporary", "concept", "placeholder" or founder text anywhere on the page. Two issues found and fixed during
this pass: the delivery-partner grid overflowed at 768 px on websites 2 and 4, and the desktop nav links were
under 44 px tall.

## Lighthouse (mobile, simulated throttling, Lighthouse 12)

| Server | Performance | Accessibility | Best Practices | SEO | FCP | LCP | CLS | TBT |
|---|---|---|---|---|---|---|---|---|
| Plain local server (no gzip/caching) | 92 | 100 | 100 | 100 | 1.7 s | 3.3 s | 0 | 0–20 ms |
| Local server with gzip and cache headers (same as `.htaccess`) | 97 | 100 | 100 | 100 | 1.2 s | 2.6 s | 0 | 30 ms |

Measured after switching to the client-supplied photos and official logo (two runs each, same results). These
are **lab results on localhost**, not field data. Re-measure on the real hosting with PageSpeed Insights.
The mobile LCP element is the large vertical 唐揚げ text in the hero. The hero background photo loads at low
priority so that it does not delay the fonts and the food image. Keep every replacement photo under about 150 KB.

## Known limitations

- Arabic content is rendered client-side on the same URL. Indexing of Arabic content is not guaranteed
  (see README → SEO).
- The logo is official. The photos are client-supplied stock images; their usage rights still need confirming
  (see CLIENT-CHECKLIST.md).
