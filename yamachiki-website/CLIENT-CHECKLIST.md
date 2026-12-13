# YamaChiki — Missing client assets & approvals

Everything below is required before public launch. Each item names the file or setting it unlocks.

## Brand

- [ ] **Official logo files.** The logo PDF was not received during development, so an interim typographic
      placeholder is used and the mascot is **not** shown anywhere. Needed: SVG (outlined text) in a
      dark-on-light and a light-on-dark version. Optional: a mascot-only SVG for Concept C's sticker slot.
      → `assets/images/logo.svg`, `logo-light.svg`, `logo-on-gold.svg`, `favicon.svg`
- [ ] Confirm official brand colours from the logo (the site uses the suggested palette:
      #F5C52C, #FFF8E8, #633617, #D91C32, #1D1B19, #D8BA85).
- [ ] **Choose the design direction** (A, B, C, or the recommended A+B used in production).

## Links & contact

- [ ] **Official Deliveroo restaurant URL** → `config.js › deliverooUrl`
      (until then, Order buttons open deliveroo.ae)
- [ ] **Official email address** → `config.js › contact.email`
- [ ] **Official Dubai WhatsApp / customer-care number** → `config.js › contact.whatsapp`
- [ ] Talabat / Careem / Noon / Keeta listing URLs when each goes live → `config.js › partners`
- [ ] Social media URLs (Instagram, TikTok, Facebook, X), if any → `config.js › social`
- [ ] **Official domain** → `config.js › domain`, `robots.txt`, `sitemap.xml`, canonical + OG tags in `index.html`

## Photography (all current images are temporary illustrations)

- [ ] Hero karaage photo on a **transparent background** (cut-out), at least 1400×1400
- [ ] Tokyo street / atmosphere background (licensed), at least 2400 px wide. The client chose an image from
      the "related images" under the Unsplash reference. Please send the exact photo link so it can be
      downloaded and licence-checked. (Unsplash access was unavailable during development.)
- [ ] MOMO (thigh) product photo, at least 1400×1050
- [ ] MUNE (breast) product photo, at least 1400×1050
- [ ] Kitchen / brand atmosphere photo for the Welcome section, at least 1400×1050
- [ ] **Founder portrait of Yama-san** (4:5, at least 800×1000) → `config.js › images.founder`
- [ ] **Packaging photo** (actual ventilated box, 4:3) → `config.js › images.packaging`
- [ ] Final social-sharing image (1200×630), or approval to regenerate it from the new photos
- [ ] Written confirmation of usage rights for every supplied photo

## Delivery partner logos

- [ ] Official Deliveroo logo from Deliveroo's partner brand resources (optional; the site uses a text wordmark)
- [ ] Other partner logos only once they are live partners, from their approved brand kits

## Copy & approvals

- [ ] **Approve the Arabic translation** in `assets/js/translations.js`
      (key terms: كاراآغي, أوموتيناشي, ياما-سان; brand names kept in Latin script)
- [ ] Approve the short step descriptions in the "Precision" timeline. They are condensed from the approved
      paragraph: "Time-honored Japanese techniques and authentic seasonings" · "Locks in moisture for an
      ultra-crisp, light crust" · "Custom-engineered so the crust holds its texture" · "Arrives tasting just
      as it left our kitchen".
- [ ] Approve the small Japanese labels: ようこそ, ご注文, 物語, こだわり, 和の調味料, 平飼い鶏, 旨味, 温度管理,
      ノンアルコール, 二つの部位, 下ごしらえ, 二度揚げ, 通気性パッケージ, お届け, お問い合わせ, 東京生まれ
      ("born in Tokyo"). Ideally Yama-san reviews them.
- [ ] Confirm "fresh free-range chicken" and "alcohol-free marinades" are accurate for all suppliers.
      No halal, organic, nutrition or award claims have been made.

## Before go-live

- [ ] Set `labelTemporaryImages: false` once real photos are in
- [ ] Enable SSL and the HTTPS redirect in `.htaccess`
- [ ] Optionally delete `concepts/` and `tools/` from the server
- [ ] Run Lighthouse (mobile) and PageSpeed Insights on the live URL
