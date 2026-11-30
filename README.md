# Match Analyst

Notare de meci, clipuri video, tabla tactică și analiză pentru antrenori.
Site: https://match-analyst.aplicatii-utile.ro · Parte din aplicatii-utile.ro · ASE FOOTBALL MANAGEMENT SRL

## Structură
- `public/` – aplicația (ce se publică pe site). Cloudflare Pages publică DOAR acest folder.
- `functions/api/` – funcțiile Cloudflare pentru AI (foaia de joc, comentariul vocal), cheia `GEMINI_API_KEY`.
- `supabase/` – scripturile bazei de date. NU se publică.
  - `01_match_baza.sql` – cluburi (staff-ul), membri, meciuri, invitații (aplicat 30 nov 2026)

## Conturi
Același proiect Supabase ca AutoLaZi și Caietul Meseriaș (cont unic, e-mail și parolă).
Un cont = un club (antrenorul + staff-ul lui). Meciurile, echipele salvate și situațiile de pe tablă sunt ale clubului.
Planuri (aplicația `match` în `app_subscriptions`): `antrenor` (1 om), `club` (până la 6). Fără abonament: `free` (planul Date).
PERIOADA DE TEST: `PERIOADA_TEST=true` în `public/index.html` și planul implicit `'club'` în `_ma_plan` (SQL).
La lansare: `PERIOADA_TEST=false` și `'free'` în `_ma_plan`.
Acces gratuit la un plan: `select acorda_plan('email', 'match', 'club', 365);`

La fiecare actualizare a aplicației se schimbă `CACHE` din `public/sw.js`.
