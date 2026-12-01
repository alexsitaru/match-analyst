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
- score = the final score if shown, otherwise count the goals.
HANDWRITTEN COACH NOTES (photo of a notebook / paper, or typed lines) are also possible, often short and messy, e.g.
"23 gol 10 cap", "35' galben 4 ei", "60 sch 7 iese 15 intra", "67 pierdere centru", "72", "81 faza buna dreapta".
- One event per line. The number at the start is the minute. "ei"/"adv"/"lor" = the opponent (team "away"); otherwise team "home".
- Map the words to the closest type (gol=goal, galben=yellow, rosu=red, sch/schimbare=sub, sut=shot, parada=save, corner/colt=corner,
  lovitura libera/fault=free_kick, ofsaid=offside, pierdere/minge pierduta=loss, recuperare=recovery, centrare=cross, henț=handball,
  pasa cheie=key_pass, pasa gresita=wrong_pass, duel=duel, penalty castigat=pen_won, penalty comis=pen_comm).
- If you cannot understand the words, or there is only a minute, still return the line as type "note" with the minute and
  "text" = the words you could read (empty if none). Never drop a line that has a minute.
- For notes, players and teams may be missing: leave "players" empty.
- IMPORTANT for notes: every line that starts with a minute MUST give exactly one event, in the same order. Do not skip lines.
  Example input "31 pierdere centru\n44\n67 faza buna dreapta 11\n81 xqz" gives:
  {"type":"loss","team":"home","min":31,"text":"centru"}, {"type":"note","team":"home","min":44,"text":""},
  {"type":"note","team":"home","min":67,"no":"11","text":"faza buna dreapta"}, {"type":"note","team":"home","min":81,"text":"xqz"}.`;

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
  const parts = [{ text: PROMPT + (text.trim() ? "\n\nPASTED TEXT:\n" + text : "") },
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
    } catch { return json({ error: "parse", raw: txt.slice(0, 400) }, 200); // 200: Cloudflare înlocuiește răspunsurile 502 cu pagina lui de eroare }
  }
  return json({ error: tried.some(x => x.endsWith("429")) ? "quota" : tried.some(x => /: 5\d\d$/.test(x)) ? "busy" : "no_model", detail: tried.join(", ") }, 200); // 200: Cloudflare înlocuiește răspunsurile 502 cu pagina lui de eroare
}
