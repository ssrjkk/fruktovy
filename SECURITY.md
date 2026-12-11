# Security

Report a vulnerability privately through [GitHub Security Advisories](https://github.com/ssrjkk/fruktovy/security/advisories/new).

Do not open a public issue for sensitive details. Include the affected page or feature, reproduction steps, and the impact you observed. Never include live credentials, payment data, or customer information in a report.

## Storefront boundaries

- This static site does not accept payments, collect contact details or send orders in the background. The buyer reviews the draft and sends it in Telegram. Product prices and delivery are estimates until confirmed by the seller.
- Saved baskets, favorites and recently viewed products stay in browser storage. Stored basket entries are limited to known product IDs and bounded integer quantities.
- The storefront's CSP permits only exact script hashes and blocks inline event attributes, outbound script connections and form submission. CSS uses inline styling; GitHub Pages does not supply a custom response-level frame-ancestors policy for this site.
- After editing script blocks in index.html, regenerate their CSP hashes from their exact UTF-8 bytes and run node scripts/gate.mjs before publishing.
