# Match Analyst

Date și clipuri video din meciuri, pentru antrenori și analiști — https://match-analyst.aplicatii-utile.ro
Parte din aplicatii-utile.ro · ASE FOOTBALL MANAGEMENT SRL

## Ce face acum (prototip)
- **Date** (fost Match Logger): teren cu jucători, cronometru cu prelungiri, niveluri de acoperire 1–4, validări, assist sugerat, jurnal, export CSV și rezumat text, română/engleză.
- **Video**: sursă YouTube, Facebook (video public) sau fișier de pe dispozitiv; marcare pe video; sincronizare cu startul reprizelor; listă de clipuri cu filtre (echipă, fază, jucător), „Rulează toate”, ajustare început/final pe clip.
- Datele stau în browserul dispozitivului (fără cont deocamdată).

## Structură
- `public/` – aplicația (ce se publică pe site). Cloudflare Pages publică DOAR acest folder.

## Cloudflare Pages
- Framework preset: None
- Build command: (gol)
- Build output directory: `public`
- Domeniu: match-analyst.aplicatii-utile.ro

## Urmează
Tăiere și salvare de clipuri din MP4 local, conturi (Supabase), stocare clipuri în cloud (Cloudflare R2), plăți Stripe + facturare Oblio.
