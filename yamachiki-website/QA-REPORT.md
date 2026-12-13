# YamaChiki — QA report (development, 13 Dec 2026)

Tested locally in headless Chromium (Playwright). Real-device and cross-browser checks (Safari iOS, Samsung
Internet, Firefox) are still recommended on the live hosting.

## Responsive and functional checks: all passed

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
| Mobile menu | Opens, closes on link click and Esc, traps focus, scrolls to the section |
| Sticky Order CTA (< 1024 px) | Hidden at the top, shown after the hero buttons scroll away, hidden over the footer |
| Config-driven content | Verified: Deliveroo URL, mailto, wa.me link, social icons, partner going live, founder photo swap, hiding temporary tags |
| Reduced motion | Animations, ticker, steam and reveals disabled under `prefers-reduced-motion` |

## Lighthouse (mobile, simulated throttling, Lighthouse 12)

| Server | Performance | Accessibility | Best Practices | SEO | FCP | LCP | CLS | TBT |
|---|---|---|---|---|---|---|---|---|
| Plain local server (no gzip/caching) | 95 | 100 | 100 | 100 | 1.7 s | 2.8 s | 0 | 0–20 ms |
| Local server with gzip and cache headers (same as `.htaccess`) | 99 | 100 | 100 | 100 | 1.2 s | 2.2 s | 0 | 20–30 ms |

These are **lab results on localhost with temporary illustrations**. They are not field data. Re-measure on
the real hosting with the final photography, using PageSpeed Insights. Real photos are usually heavier than
the current illustrations, so keep each under about 150 KB.

## Known limitations

- Arabic content is rendered client-side on the same URL. Indexing of Arabic content is not guaranteed
  (see README → SEO).
- All imagery and the logo are temporary placeholders (see CLIENT-CHECKLIST.md).
