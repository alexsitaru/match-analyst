// Prețurile Match Analyst (în bani: 5000 = 50,00 lei). Plată unică pe 1 lună sau 1 an.
// Aceleași prețuri sunt afișate în aplicație (PRET în public/index.html).
export const APP = { cod: "match", nume: "Match Analyst", url: "https://match-analyst.aplicatii-utile.ro" };
export const PLANURI: Record<string, { nume: string; pret: Record<number, number> }> = {
  antrenor: { nume: "Antrenor", pret: { 1: 5000, 12: 40000 } },
  club:     { nume: "Club",     pret: { 1: 19900, 12: 160000 } },
};
// perioada în formatul comun al plăților (AutoLaZi, Caietul): luna, an
export const PERIOADA: Record<number, { cod: string; text: string }> = { 1: { cod: "luna", text: "1 lună" }, 12: { cod: "an", text: "1 an" } };
