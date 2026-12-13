/**
 * YamaChiki — central site configuration
 * ------------------------------------------------------------------
 * This is the ONLY file you need to edit to change links, contact
 * details, partner availability and image paths. No build step:
 * save the file, upload it, refresh the browser.
 *
 * Rules that the site follows automatically:
 *  - An empty string ("") means "not supplied yet".
 *  - Contact cards with no value are shown as "Details coming soon"
 *    status cards, never as clickable buttons.
 *  - Delivery partners only become links when `available: true`
 *    AND a `url` is set. Otherwise they show "Coming Soon".
 *  - Social icons only appear in the footer when a URL is set.
 *
 * Search for "TODO(client)" to find every value awaiting the client.
 */
window.YC_CONFIG = {
  /* Official domain, no trailing slash. TODO(client): e.g. "https://www.example.ae".
     Also update the canonical/OG tags in index.html, robots.txt and sitemap.xml. */
  domain: "",

  /* Official YamaChiki Deliveroo restaurant URL. TODO(client)
     While empty, every "Order" button opens Deliveroo UAE's home page
     (deliveryFallbackUrl) so no button is ever broken. */
  deliverooUrl: "",
  deliveryFallbackUrl: "https://deliveroo.ae/",

  /* Delivery partners, in display order. `logo` is optional: drop the
     official logo file into assets/images/partners/ and set the path. */
  partners: [
    { id: "deliveroo", name: "Deliveroo", available: true,  url: "", primary: true, logo: "" }, // url falls back to deliverooUrl
    { id: "talabat",   name: "Talabat",   available: false, url: "", logo: "" },
    { id: "careem",    name: "Careem",    available: false, url: "", logo: "" },
    { id: "noon",      name: "Noon",      available: false, url: "", logo: "" },
    { id: "keeta",     name: "Keeta",     available: false, url: "", logo: "" }
  ],

  contact: {
    /* TODO(client): official email, e.g. "hello@example.ae" */
    email: "",
    /* TODO(client): official Dubai WhatsApp number in international format,
       digits only, no "+" or spaces, e.g. "9715XXXXXXXX" */
    whatsapp: "",
    /* Optional pre-filled WhatsApp message */
    whatsappMessage: "Hello YamaChiki!"
  },

  /* Footer social icons — leave "" to hide. TODO(client) */
  social: {
    instagram: "",
    tiktok: "",
    facebook: "",
    x: ""
  },

  /* Shows a small "Temporary illustration" tag on placeholder images.
     Set to false once the official photography has been dropped in. */
  labelTemporaryImages: true,

  /* Image paths. Replace the files (keep the same names and sizes) or
     point these at new files. Each responsive image lists its widths. */
  images: {
    logo: "assets/images/logo.svg",                 // TODO(client): replace with the official logo (dark-on-light use)
    logoLight: "assets/images/logo-light.svg",      // TODO(client): official logo for dark backgrounds (footer)
    heroBackground: "assets/images/tokyo-street",   // -800 / -1440 / -2400 .webp
    heroFood: "assets/images/karaage-hero",         // -600 / -900 / -1400 .webp (transparent background)
    intro: "assets/images/kitchen-noren",           // -600 / -900 / -1400 .webp
    momo: "assets/images/cut-momo",                 // -600 / -900 / -1400 .webp
    mune: "assets/images/cut-mune",                 // -600 / -900 / -1400 .webp
    founder: "",                                    // TODO(client): e.g. "assets/images/yama-san.webp"
    packaging: ""                                   // TODO(client): e.g. "assets/images/packaging.webp"
  }
};
