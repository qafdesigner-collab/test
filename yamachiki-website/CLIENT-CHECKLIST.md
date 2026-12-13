# YamaChiki — Missing client assets & approvals

Everything below is required before public launch. Each item names the file or setting it unlocks.

## Brand

- [x] **Official logo received** (PNG badge, 598×650) and used unchanged in the header, footer, favicon,
      touch icon and social-sharing image.
- [ ] Optional: the logo as vector SVG or a larger PNG (at least 1200 px) for sharper large prints and OG images.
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

## Photography

The site now uses the six images supplied by the client. They are still tagged "Temporary image" because
they are stock photos, not YamaChiki's own food, kitchen or team.

- [ ] **Written confirmation of usage rights** for every supplied photo (street, kitchen, three karaage images).
- [ ] **Tokyo street photo (hero background):** it shows a real, identifiable Ameyoko business
      (オクヨシ精肉所, including its phone number) and an awning reading 酒場 ("tavern"). It is darkened and
      partly covered, but please confirm you are happy with this, or supply another street image.
- [ ] **Kitchen photo (Welcome section):** it shows a Hong Kong dim-sum kitchen with a Chinese sign and bamboo
      steamers. Consider replacing it with a Japanese kitchen or, ideally, YamaChiki's own kitchen.
- [ ] **MOMO card image:** cropped from a small cut-out, so it is upscaled and slightly soft on large screens.
      A real MOMO photo (at least 1400×1050) is recommended.
- [ ] Real YamaChiki product photos for the hero, MOMO and MUNE (when available), then set
      `labelTemporaryImages: false`.
- [ ] **Founder portrait of Yama-san** (4:5, at least 800×1000) → `config.js › images.founder`
- [ ] **Packaging photo** (actual ventilated box, 4:3) → `config.js › images.packaging`
- [ ] Approve the social-sharing image (1200×630), which now uses the badge and the supplied karaage photo.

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
