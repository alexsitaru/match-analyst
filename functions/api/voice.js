// Match Analyst – comentariul vocal al analistului → evenimente (Cloudflare Pages Function: POST /api/voice)
// Primește o bucată audio (WAV, ~5 min) + loturile; Gemini transcrie și întoarce evenimentele cu secunda din audio.
const MODELS = ["gemini-3.6-flash", "gemini-3-flash-preview", "gemini-2.5-flash"];
const ALLOWED = /^https:\/\/(match-analyst\.aplicatii-utile\.ro|([a-z0-9-]+\.)?match-analyst\.pages\.dev)$/;
const TYPES = `goal (gol) · pen_goal (gol din penalty) · own_goal (autogol) · pen_miss (penalty ratat) · yellow (galben, cartonaș galben) · red (roșu, eliminat) ·
sub (schimbare: "iese X intră Y" → no = X, in_no = Y) · shot (șut; outcome: on = pe poartă, off = pe lângă, blocked = blocat, post = bară) · save (paradă, apărare portar) ·
corner · free_kick (lovitură liberă) · foul (fault) · offside (ofsaid) · pass (pasă; outcome: ok = reușită / pasă cheie / pasă bună, fail = pasă greșită) ·
cross (centrare; ok / fail) · dribble (dribling; okm = reușit, failm = ratat) · tackle (tackling, deposedare; okm = reușit, failm = ratat) ·
interception (interceptare) · clearance (degajare) · loss (minge pierdută, a pierdut mingea) ·
handball (henț) · offside_won (ofsaid provocat) · key_pass (pasă cheie, pasă decisivă) · through_pass (pasă printre, în adâncime) ·
press_pass (pasă sub presiune) · wrong_pass (pasă greșită) · recovery (recuperare, a câștigat mingea) · duel (duel; okm = câștigat, failm = pierdut) ·
pen_won (penalty câștigat, faultat în careu) · pen_comm (penalty comis, a făcut penalty)
Prefer the specific pass types (key_pass, through_pass, press_pass, wrong_pass) over "pass" when the analyst says them.`;

const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "content-type": "application/json" } });
const squad = t => `${t?.name || "?"}: ${(Array.isArray(t?.players) ? t.players : []).slice(0, 40).map(p => `#${String(p.no).slice(0, 3)} ${String(p.name).slice(0, 40)}`).join(", ")}`;

export async function onRequestPost({ request, env }) {
  if (!env.GEMINI_API_KEY) return json({ error: "no_key" }, 500);
  const origin = request.headers.get("Origin") || "";
  if (origin && !ALLOWED.test(origin)) return json({ error: "origin" }, 403);
  if ((+request.headers.get("content-length") || 0) > 19e6) return json({ error: "too_big" }, 413);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  const a = body.audio;
  if (!a || typeof a.data !== "string" || !/^audio\/(wav|x-wav|mpeg|mp3|aac|ogg|flac|webm|mp4)$/.test(a.type)) return json({ error: "empty" }, 400);
  const prompt = `You turn a football analyst's spoken notes into match events. The audio was recorded during a match, usually in Romanian.
Background noise, crowd and TV / stream / stadium commentary may be audible: IGNORE every voice that is not the analyst giving short notes.
The analyst speaks in this pattern: "[ei] [shirt number], [event] [details]", e.g. "10, pasă greșită", "45 șut pe poartă", "gol 45 assist 10", "ei 9 galben", "ei, gol".
Without "ei" (or "adversar"; in English "they" / "opponent") the event belongs to the OWN team; with that word it belongs to the OPPONENT.
OWN team — ${squad(body.own)}
OPPONENT — ${squad(body.opp)}
Allowed event types (code, then words the analyst may use):
${TYPES}
Return ONLY JSON: {"events":[{"t":0,"team":"own|opp","no":"","type":"","outcome":"","assist_no":"","in_no":"","text":""}]}
- t = seconds from the start of THIS audio when the analyst starts saying that note (decimals allowed).
- no = the shirt number said; if a player name is said instead, use that player's number from the squad; empty if none.
- outcome only where listed above, otherwise "".
- text = the exact words said for that note.
- "ei, gol" = goal for the opponent with no number. "gol primit" = same.
- Never invent events; skip anything you could not hear clearly.`;
  const parts = [{ text: prompt }, { inline_data: { mime_type: a.type === "audio/x-wav" ? "audio/wav" : a.type, data: a.data } }];
  const tried = [];
  for (const model of MODELS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0, responseMimeType: "application/json" } })
    });
    const j = await r.json().catch(() => null);
    if (r.status === 404 || r.status === 429 || r.status >= 500) { tried.push(`${model}: ${r.status}`); continue; }
    if (!r.ok) return json({ error: "gemini", status: r.status, detail: j?.error?.message || "" }, 200); // 200: Cloudflare înlocuiește răspunsurile 502 cu pagina lui de eroare
    const txt = (j?.candidates?.[0]?.content?.parts || []).map(p => p.text || "").join("");
    try {
      return json({ model, data: JSON.parse(txt.replace(/^\s*```(json)?/, "").replace(/```\s*$/, "")) });
    } catch { return json({ error: "parse", raw: txt.slice(0, 400) }, 200); // 200: Cloudflare înlocuiește răspunsurile 502 cu pagina lui de eroare }
  }
  return json({ error: tried.some(x => x.endsWith("429")) ? "quota" : tried.some(x => /: 5\d\d$/.test(x)) ? "busy" : "no_model", detail: tried.join(", ") }, 200); // 200: Cloudflare înlocuiește răspunsurile 502 cu pagina lui de eroare
}
