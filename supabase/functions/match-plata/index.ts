// Match Analyst – pornește plata unui abonament (Stripe Checkout, plată unică, fără reînnoire).
// Confirmarea o primește funcția comună aplicatii-stripe-webhook (activează planul),
// iar factura o emite automat integrarea Oblio–Stripe, cu numele produsului de mai jos.
// Se apelează din aplicație: POST { plan, luni }  (luni = 1 sau 12)
import { createClient } from "jsr:@supabase/supabase-js@2";
import { APP, PLANURI, PERIOADA } from "./preturi.ts";

const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const URL_SB = Deno.env.get("SUPABASE_URL")!;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Metodă nepermisă" }, 405);
  if (!STRIPE_KEY) return json({ error: "Plățile nu sunt încă pornite." }, 503);

  const auth = req.headers.get("Authorization") ?? "";
  const admin = createClient(URL_SB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: u, error: ue } = await admin.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  if (ue || !u?.user) return json({ error: "Intră întâi în cont." }, 401);
  const user = u.user;

  // deno-lint-ignore no-explicit-any
  let b: any = {};
  try { b = await req.json(); } catch { /* gol */ }
  const plan = PLANURI[String(b.plan ?? "")];
  const luni = Number(b.luni);
  const per = PERIOADA[luni];
  if (!plan || !per) return json({ error: "Plan sau perioadă necunoscută." }, 400);

  // abonamentul e al clubului, deci îl cumpără cel care a făcut clubul
  const eu = createClient(URL_SB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const { data: info } = await eu.rpc("ma_info");
  if (!info) return json({ error: "Contul nu are încă un club în Match Analyst." }, 400);
  if (info.rol !== "patron") return json({ error: "Abonamentul îl cumpără cel care a făcut clubul." }, 403);

  const label = `${APP.nume} ${plan.nume} – ${per.text}`;
  const f = new URLSearchParams();
  f.set("mode", "payment");
  f.set("locale", "ro");
  f.set("success_url", `${APP.url}/?plata=ok`);
  f.set("cancel_url", `${APP.url}/?plata=anulat`);
  f.set("client_reference_id", user.id);
  if (user.email) f.set("customer_email", user.email);
  f.set("billing_address_collection", "required");
  f.set("customer_creation", "always");
  f.set("tax_id_collection[enabled]", "true");
  f.set("line_items[0][quantity]", "1");
  f.set("line_items[0][price_data][currency]", "ron");
  f.set("line_items[0][price_data][unit_amount]", String(plan.pret[luni]));
  f.set("line_items[0][price_data][product_data][name]", label);
  f.set("metadata[app]", APP.cod);
  f.set("metadata[plan]", String(b.plan));
  f.set("metadata[period]", per.cod);
  f.set("metadata[user_id]", user.id);
  f.set("metadata[label]", label);
  f.set("payment_intent_data[description]", label);

  const r = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST", headers: { Authorization: `Bearer ${STRIPE_KEY}`, "Content-Type": "application/x-www-form-urlencoded" }, body: f,
  });
  const s = await r.json();
  if (!r.ok) { console.error("stripe", JSON.stringify(s).slice(0, 500)); return json({ error: "Nu am putut porni plata. Încearcă din nou." }, 502); }
  return json({ url: s.url });
});
