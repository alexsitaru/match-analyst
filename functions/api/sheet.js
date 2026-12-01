// Match Analyst – citirea foii de joc cu Gemini (Cloudflare Pages Function: POST /api/sheet)
// Cheia stă doar pe server, în variabila secretă GEMINI_API_KEY din Cloudflare.
const MODELS = ["gemini-4-hydrogen", "gemini-3.6-flash", "gemini-3-flash-preview", "gemini-2.5-flash"];
const ALLOWED = /^https:\/\/(match-analyst\.aplicatii-utile\.ro|([a-z0-9-]+\.)?match-analyst\.pages\.dev)$/;

const PROMPT = `You read football (soccer) match sheets OR a coach's short handwritten/typed notes: screenshots, photos, PDFs or pasted text, often in Romanian
(e.g. "Hai la fotbal", FRF, AJF websites). Extract ONLY what is clearly visible. Never invent players, numbers or minutes.
Return ONLY JSON with exactly this shape:
{"competition":"","date":"YYYY-MM-DD or empty","score":{"home":0,"away":0},
 "home":{"name":"","coach":"","players":[{"no":"10","name":"Surname Firstname","starter":true,"pos":"GK|DF|MF|FW|"}]},
 "away":{"name":"","coach":"","players":[]},
 "events":[{"type":"goal|pen_goal|own_goal|pen_miss|yellow|red|sub|shot|save|corner|free_kick|foul|handball|offside|pass|key_pass|wrong_pass|cross|dribble|tackle|interception|clearance|loss|recovery|duel|pen_won|pen_comm|note","team":"home|away","no":"","name":"","min":0,"add":0,"in_no":"","in_name":"","assist_no":"","text":""}]}
Rules:
- home = the team shown on the left / first; away = right / second. Keep the same side for every screenshot.
- Shirt numbers are strings. Names exactly as written (keep diacritics).
- starter = true for the starting XI ("Titulari"), false for substitutes ("Rezerve").
- pos: Portar = GK, Fundaș = DF, Mijlocaș = MF, Atacant = FW; empty if not shown.
- Goals listed under "Marcatori" are type "goal" (use "pen_goal" only if marked as penalty, "own_goal" if marked as own goal / autogol).
- For own_goal, team = the team of the player who scored it.
- "Cartonașe galbene" = yellow, "Cartonașe roșii" = red.
- Substitutions ("Schimbări"): no/name = player going OFF (red arrow / first listed), in_no/in_name = player coming ON (green arrow / second listed).
- Stoppage time "45+2" -> min 45, add 2. Otherwise add 0.
- If the same event appears in several screenshots, list it only once.
- score = the final score if shown, otherwise count the goals.`;

const NOTES_PROMPT = `You read a football coach's short notes taken on the bench: a photo of handwriting on paper, or typed lines.
Usually one line per moment: a minute, then maybe a few words and a shirt number, e.g. "23 gol 10 cap", "35' galben 4 ei", "60 sch 7 iese 15 intra", "67 pierdere centru", "72", "81 faza buna dreapta".
Return ONLY JSON: {"home":{"name":"","players":[]},"away":{"name":"","players":[]},"events":[{"type":"","team":"home|away","no":"","min":0,"add":0,"in_no":"","text":""}]}
Rules:
- EVERY line that starts with a minute gives EXACTLY ONE event, in the same order. Never skip a line. Count them.
- "ei", "adv", "lor", "ad" = the opponent: team "away". Otherwise team "home".
- type, from the words: gol=goal, penalty gol=pen_goal, autogol=own_goal, penalty ratat=pen_miss, galben=yellow, rosu=red, sch/schimbare=sub (no = player off, in_no = player on),
  sut=shot, parada=save, corner/colt=corner, lovitura libera/fault=free_kick, ofsaid=offside, henț/hent=handball, pierdere/minge pierduta=loss, recuperare=recovery,
  centrare=cross, dribling=dribble, deposedare/tackling=tackle, interceptare=interception, degajare=clearance, pasa cheie=key_pass, pasa gresita=wrong_pass,
  duel=duel, penalty castigat/obtinut=pen_won, penalty comis/dat=pen_comm.
- The notes may also be in Italian or English: "loro"/"avv"/"them"/"opp" = opponent (team "away"). gol=goal, rigore segnato=pen_goal, autogol/own goal=own_goal, rigore sbagliato=pen_miss,
  giallo/ammonito/yellow=yellow, rosso/espulso/red=red, cambio/sostituzione/sub=sub (esce=off, entra=on), tiro/shot=shot, parata/save=save, angolo/corner=corner, punizione/fallo/free kick=free_kick,
  fuorigioco/offside=offside, fallo di mano/handball=handball, palla persa/lost=loss, recupero/won=recovery, cross=cross, dribbling=dribble, contrasto/tackle=tackle, intercetto=interception,
  spazzata=clearance, passaggio chiave=key_pass, passaggio sbagliato=wrong_pass, duello=duel, rigore ottenuto=pen_won, rigore concesso=pen_comm.
- If the words do not clearly match a type, or there is only a minute: type "note".
- "text" = the remaining words you could read (place, idea), short. "no" = a shirt number if written. "45+2" -> min 45, add 2.`;

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });

export async function onRequestPost({ request, env }) {
  if (!env.GEMINI_API_KEY) return json({ error: "no_key" }, 500);
  const origin = request.headers.get("Origin") || "";
  if (origin && !ALLOWED.test(origin)) return json({ error: "origin" }, 403);
  if ((+request.headers.get("content-length") || 0) > 15e6) return json({ error: "too_big" }, 413);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const files = (Array.isArray(body.files) ? body.files : []).slice(0, 8)
    .filter(f => f && typeof f.data === "string" && /^(image\/(png|jpeg|webp)|application\/pdf)$/.test(f.type));
  const text = String(body.text || "").slice(0, 20000);
  if (!files.length && !text.trim()) return json({ error: "empty" }, 400);
  const notes = body.mode === "notes";
  const parts = [{ text: (notes ? NOTES_PROMPT : PROMPT) + (text.trim() ? "\n\nPASTED TEXT:\n" + text : "") },
    ...files.map(f => ({ inline_data: { mime_type: f.type, data: f.data } }))];
  const tried = [];
  for (const model of MODELS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0, responseMimeType: "application/json" } })
    });
    const j = await r.json().catch(() => null);
    if (r.status === 404 || r.status === 429 || r.status >= 500) { tried.push(`${model}: ${r.status}`); continue; } // model lipsă sau fără cotă: încerc următorul
    if (!r.ok) return json({ error: "gemini", status: r.status, detail: j?.error?.message || "" }, 200); // 200: Cloudflare înlocuiește răspunsurile 502 cu pagina lui de eroare
    const txt = (j?.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
    try {
      return json({ model, data: JSON.parse(txt.replace(/^\s*```(json)?/, "").replace(/```\s*$/, "")) });
    } catch { return json({ error: "parse", raw: txt.slice(0, 400) }, 200); }
  }
  return json({ error: tried.some(x => x.endsWith("429")) ? "quota" : tried.some(x => /: 5\d\d$/.test(x)) ? "busy" : "no_model", detail: tried.join(", ") }, 200); // 200: Cloudflare înlocuiește răspunsurile 502 cu pagina lui de eroare
}
