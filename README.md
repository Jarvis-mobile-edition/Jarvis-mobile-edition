# J.A.R.V.I.S — Cobalt Blue Edition (v11 · Image Editing & Realistic Photos)

A personal AI web application powered by Google Gemini with image editing (`responseModalities: ['TEXT', 'IMAGE']`), realistic photography display, live web search, and a Gemini-style `+` action drawer.


## Cloudflare free image generation setup

This version tries Cloudflare Workers AI with `@cf/black-forest-labs/flux-1-schnell` first, then falls back to your existing OpenRouter image model. Cloudflare's free allowance and model availability are subject to Cloudflare account limits and may change. This integration generates new images; it does not perform image-to-image editing.

1. In the Cloudflare dashboard, create an API token with permission to run Workers AI on your account. Copy your Account ID from the dashboard.
2. Install Wrangler and log in: `npm install -g wrangler` then `wrangler login`.
3. From this folder run `wrangler secret put CLOUDFLARE_ACCOUNT_ID` and paste your Account ID. Run `wrangler secret put CLOUDFLARE_API_TOKEN` and paste your API token. These secrets stay on Cloudflare and must never be placed in `Script.js`.
4. Deploy with `wrangler deploy`. Copy the resulting `https://...workers.dev` URL.
5. Open J.A.R.V.I.S and request an image. When prompted, paste the Worker URL. It is saved in this browser.
6. Keep your OpenRouter key for text chat and as an image fallback.

If your API token was pasted into a public file or chat, revoke it and create a new one.
