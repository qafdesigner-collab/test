# YamaChiki (やまチキ) — Website

Craft Japanese Chicken Karaage · Dubai, United Arab Emirates

A single-page, bilingual (English / Arabic RTL) brand showcase and delivery-referral website.
It is static HTML, CSS and vanilla JavaScript: no frameworks, no database, no build step, and
no Node.js needed to host it.

```
yamachiki-website/
├── index.html                 Production site (single page: Home · About · Contact)
├── favicon.svg
├── robots.txt
├── sitemap.xml
├── .htaccess                  Apache/cPanel caching, compression and security headers
├── README.md                  This file
├── CLIENT-CHECKLIST.md        Everything still needed from YamaChiki before launch
├── assets/
│   ├── css/style.css          Base, mobile-first styles and design tokens
│   ├── css/responsive.css     Tablet / desktop / large-screen breakpoints
│   ├── js/config.js           ← EDIT THIS: links, contact details, partners, image paths
│   ├── js/translations.js     English + Arabic copy
│   ├── js/main.js             Language switching, navigation, animations, sticky CTA
│   ├── images/                WebP photos (temporary stock), official logo, OG image, touch icon
│   └── fonts/                 Self-hosted WOFF2 fonts (SIL Open Font License)
├── concepts/                  The three design concepts (not linked from the live site, noindex)
│   ├── index.html             Presentation page with desktop + mobile previews
│   ├── concept-a-tokyo-after-dark.html
│   ├── concept-b-craft-minimalism.html
│   └── concept-c-street-gourmet.html
└── tools/                     Optional developer scripts (not needed for hosting)
```

---

## 1. Design concepts

Open `concepts/index.html` to compare the three directions side by side:

| Concept | Direction |
|---|---|
| **A — Tokyo After Dark** | Charcoal, neon-red glow, cinematic street photography, bold type |
| **B — Japanese Craft & Minimalism** | Washi-cream paper, brown editorial type, thin rules, numbered chapters |
| **C — Modern Street Gourmet** | Gold / charcoal / red, outlined type, stickers, hard shadows, mascot slot |

**The production site (`index.html`) uses the recommended direction:** Concept A's cinematic hero
combined with Concept B's minimal editorial content sections. The concepts are kept separate
and are blocked from search engines (`robots.txt` and `noindex`). Delete the `concepts/` folder
before launch if you prefer not to host it.

---

## 2. Editing content (no coding needed)

### Links, contact details, partners — `assets/js/config.js`

| Setting | What it does |
|---|---|
| `deliverooUrl` | Official YamaChiki Deliveroo listing. Every "Order" button uses it. While empty, buttons open `https://deliveroo.ae/` so nothing is broken. |
| `partners[]` | Set `available: true` and a `url` to turn a "Coming Soon" partner into a live link. Optional `logo` path for official logo files. |
| `contact.email` | Turns the "Email Us" card into a working `mailto:` link. |
| `contact.whatsapp` | International format, digits only (e.g. `9715XXXXXXXX`). Turns the WhatsApp card into a `wa.me` link. |
| `social.*` | Footer social icons appear only for the networks that have a URL. |
| `images.*` | Image paths: logo, hero, cuts, founder portrait, packaging photo. |
| `labelTemporaryImages` | Set to `false` once the real photography is in, to remove the "Temporary image" tags and the footer notice. |

Until an email or WhatsApp number is supplied, the contact cards show **"Details coming soon"** as
non-clickable status cards, so the public site never has a dead button.

Search the project for `TODO(client)` to find every placeholder.

### Text — `assets/js/translations.js`

Each English and Arabic string is keyed. The English copy matches the client-approved text.
English is also written directly into `index.html` so search engines and visitors without JavaScript
still see the full content. **If you change an English string, change it in both places.**

> **The Arabic translation is a professional draft that still needs client approval before launch.**
> Terms to confirm: كاراآغي (Karaage), أوموتيناشي (Omotenashi), ياما-سان (Yama-san).
> Brand and platform names stay in Latin script on purpose.

### Replacing photography

The street, kitchen and karaage photos are **temporary stock images supplied by the client**. They are
tagged "Temporary image" on the page and the footer states that they do not show YamaChiki's actual
products, kitchen or people. Before launch, confirm the usage rights for each one (see CLIENT-CHECKLIST.md).
To replace them:

1. Export each photo as WebP in three widths with the **same file names**:

   | File base name | Widths | Ratio | Use |
   |---|---|---|---|
   | `tokyo-street` | 800 / 1440 / 2000 | 1:1 (any ratio works; it is cropped with `object-fit: cover`) | Hero background (darkened by an overlay) |
   | `karaage-hero` | 600 / 900 / 1336 | about 1.38:1, **transparent background** | Hero food (cut-out) |
   | `kitchen` | 600 / 900 / 1333 | 4:3 | Welcome section |
   | `cut-momo` | 600 / 900 / 1400 | 4:3 | MOMO card (rich golden thigh) |
   | `cut-mune` | 600 / 900 / 1400 | 4:3 | MUNE card (light golden breast) |

   For example: `cut-momo-600.webp`, `cut-momo-900.webp`, `cut-momo-1400.webp`.
   If a new photo has different widths or proportions, update `config.js › images` (path and `widths`)
   and the `width`/`height` attributes on the matching `<img>` in `index.html`.
   Aim for under 150 KB at the largest size (WebP quality about 65–80).
2. Upload them over the old files in `assets/images/`.
3. **Founder portrait / packaging photo:** upload e.g. `yama-san.webp` (4:5) and `packaging.webp` (4:3),
   then set `images.founder` and `images.packaging` in `config.js`. The placeholders swap automatically.
4. Set `labelTemporaryImages: false` once every photo shows the real YamaChiki food and kitchen.
5. Regenerate `assets/images/og-image.jpg` (1200×630) with real photography for social sharing.

Free tools such as [Squoosh](https://squoosh.app) export WebP and AVIF in the browser.

### Logo

The **official YamaChiki badge** (supplied PNG, 598×650) is used unchanged. It was trimmed to a square
and exported, without redrawing, as `logo-96`, `logo-192` and `logo-384` (`.webp` and `.png`), plus
`logo-original.png`, `apple-touch-icon.png` and `favicon.svg`, which embeds a 128 px PNG of the badge.
If a vector (SVG) or higher-resolution master becomes available, export it at the same sizes and upload it
under the same names.

---

## 3. Deploying to cPanel / shared hosting

1. Log in to cPanel and open **File Manager**.
2. Go to `public_html/` (or the domain's document root).
3. Upload the ZIP (`yamachiki-website.zip`) and choose **Extract**. Make sure `index.html` ends up directly
   inside `public_html/`, not in a sub-folder. Enable **Show Hidden Files** to confirm `.htaccess` was extracted.
4. Edit `assets/js/config.js` in File Manager (**Edit** button) to add the Deliveroo URL and contact details.
5. Replace `YOUR-DOMAIN` in `robots.txt` and `sitemap.xml`, and enable the canonical/OG lines in `index.html`
   (see *SEO* below).
6. In cPanel, enable **SSL/TLS** (AutoSSL / Let's Encrypt), then uncomment the HTTPS redirect in `.htaccess`.
7. Visit the site on a phone and a desktop. Test both languages and every button.

Any static host works the same way (Netlify, Vercel, GitHub Pages, S3/CloudFront): upload the folder as-is.
On hosts other than Apache, `.htaccess` is ignored; set the equivalent caching headers in that host's settings.

**Cache busting:** static files are cached for a long time. After replacing `style.css`, `main.js` or an image,
either rename it or add a version to its URL in `index.html` (e.g. `style.css?v=2`).

---

## 4. SEO

Already implemented:

- Title, meta description, semantic heading hierarchy (one `h1`), descriptive `alt` text
- Open Graph and Twitter card tags with a 1200×630 sharing image
- `Restaurant` structured data (JSON-LD) using **only verified facts**: name, alternate name,
  cuisine, Dubai/AE, slogan, founder
- `robots.txt`, `sitemap.xml`, favicon, Apple touch icon, `theme-color`
- Fast, self-hosted fonts and images (no third-party requests)

**To do once the domain is confirmed:**

1. Uncomment `<link rel="canonical">` in `index.html` and set the domain.
2. Change `og:image` to an absolute URL (`https://YOUR-DOMAIN/assets/images/og-image.jpg`) and add `og:url`.
3. Add `"url"`, `"logo"`, `"image"`, and when supplied `"telephone"`, `"email"`, `"sameAs"` (social URLs)
   to the JSON-LD block.
4. Submit `sitemap.xml` in Google Search Console.

**About Arabic indexing (please read):** the Arabic version is generated in the browser by JavaScript on the
same URL. Google can render JavaScript, but client-side translation alone **does not guarantee** that the Arabic
content is indexed or ranked for Arabic searches. For dedicated Arabic SEO, the recommended next step is a
static `/ar/` page (a pre-rendered copy of the page with `lang="ar" dir="rtl"`) plus `hreflang` links between
the two URLs. The page already supports `?lang=ar` (for example `https://YOUR-DOMAIN/?lang=ar`) for sharing a
direct Arabic link.

---

## 5. Performance and accessibility

- Mobile-first CSS, two small stylesheets, about 13 KB of JavaScript, no frameworks
- Responsive WebP images with `srcset`/`sizes`, explicit dimensions (no layout shift), lazy loading below the fold
- The hero food image is preloaded with `fetchpriority="high"`; the two above-the-fold fonts are preloaded
- Japanese font subset to only the characters used (about 22 KB, see `tools/build_jp_font.py`)
- Animations use CSS and IntersectionObserver only, and are disabled under `prefers-reduced-motion`
- Skip link, visible focus states, ≥44px touch targets, `aria-expanded` mobile menu with focus trap and Esc,
  `aria-current` on the active section, sticky CTA respects `safe-area-inset-bottom`

The Core Web Vitals targets (LCP ≤ 2.5 s, CLS ≤ 0.1, INP ≤ 200 ms) and a Lighthouse mobile score above 90 must
be **measured on the real hosting** with the final photography. See `QA-REPORT.md` for what was measured during
development and under which conditions.

---

## 6. Developer tools (optional)

Only needed if you change the Japanese text. Requires Python 3 and
`pip install fonttools brotli`, plus the `@fontsource/noto-sans-jp` package (`npm pack @fontsource/noto-sans-jp`).

```bash
python3 tools/build_jp_font.py path/to/fontsource-noto-sans-jp/package/files 700
```

`tools/og.html` is the layout used to render `og-image.jpg` (open it via a local web server and screenshot it at 1200×630).

---

## 7. Credits and licences

- Fonts: Barlow Condensed, Manrope, Tajawal, Noto Sans JP. All are SIL Open Font License 1.1, self-hosted.
- YamaChiki logo: supplied by the client.
- Photographs: temporary stock images supplied by the client. Usage rights must be confirmed before launch.
- Icons: original work created for this project.
- Deliveroo, Talabat, Careem, Noon and Keeta are trademarks of their owners. They appear here as plain text
  names. Add official logo files only from each partner's approved brand resources.
