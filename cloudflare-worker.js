// Cloudflare Worker proxy for J.A.R.V.I.S image generation.
// Store CLOUDFLARE_API_TOKEN as a Worker secret; never put it in Script.js.
// Required token permission: Account > Workers AI > Read/Run (Workers AI:Run).
const MODEL = "@cf/black-forest-labs/flux-1-schnell";

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": origin || "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "*";
    const headers = cors(origin);
    if (request.method === "OPTIONS") return new Response(null, { headers });
    const url = new URL(request.url);
    if (url.pathname !== "/generate" || request.method !== "POST") {
      return Response.json({ error: "Use POST /generate" }, { status: 404, headers });
    }
    if (!env.CLOUDFLARE_ACCOUNT_ID || !env.CLOUDFLARE_API_TOKEN) {
      return Response.json({ error: "Worker is missing CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN secrets." }, { status: 500, headers });
    }
    try {
      const body = await request.json();
      const prompt = String(body.prompt || "").trim().slice(0, 2000);
      if (!prompt) return Response.json({ error: "Prompt is required." }, { status: 400, headers });
      const api = `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${MODEL}`;
      const upstream = await fetch(api, {
        method: "POST",
        headers: { "Authorization": `Bearer ${env.CLOUDFLARE_API_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt })
      });
      if (!upstream.ok) {
        const detail = await upstream.text();
        return Response.json({ error: `Cloudflare Workers AI (${upstream.status}): ${detail.slice(0, 900)}` }, { status: upstream.status, headers });
      }
      const bytes = new Uint8Array(await upstream.arrayBuffer());
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      return Response.json({ image: btoa(binary), mimeType: upstream.headers.get("content-type") || "image/png" }, { headers });
    } catch (error) {
      return Response.json({ error: error.message || "Image generation failed." }, { status: 500, headers });
    }
  }
};
