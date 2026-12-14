// Poptávka z dron.domsi.cz: uloží do tabulky poptavky a pošle e-maily přes Resend.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const OWNER = "vitburil@domsi.cz";
const FROM = "Vít Buřil – měření dronem <poptavky@domsi.cz>";
const ORIGINS = ["https://dron.domsi.cz", "http://dron.domsi.cz", "https://vitburil.github.io"];

const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, apikey, authorization",
  "Vary": "Origin",
});

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const clip = (s: unknown, n: number) => String(s ?? "").trim().slice(0, n);

function shell(title: string, body: string) {
  return `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title></head>
<body style="margin:0;background:#f4f5f6;font-family:Inter,Segoe UI,Arial,sans-serif;color:#14191c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f6;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e3e6e8">
<tr><td style="background:#0d1113;padding:22px 28px;color:#ffffff">
<span style="font-family:Georgia,serif;font-size:22px;font-weight:600">Vít Buřil</span>
<span style="color:#9aa3a8;font-size:13px;padding-left:10px">Měření dronem</span></td></tr>
${body}
<tr><td style="padding:18px 28px;background:#f4f5f6;font-size:12px;color:#5d676d;line-height:1.6">
Vít Buřil · +420 775 205 125 · <a href="mailto:${OWNER}" style="color:#5d676d">${OWNER}</a> · <a href="https://dron.domsi.cz" style="color:#5d676d">dron.domsi.cz</a><br>
Fakturace: DOMSI, s.r.o., IČO 23862416, Branická 69/66, 147 00 Praha 4</td></tr>
</table></td></tr></table></body></html>`;
}

const row = (k: string, v: string) =>
  `<tr><td style="padding:9px 0;border-bottom:1px solid #e3e6e8;color:#5d676d;font-size:14px;width:42%;vertical-align:top">${esc(k)}</td>
<td style="padding:9px 0;border-bottom:1px solid #e3e6e8;font-size:14px;font-weight:600;vertical-align:top">${v}</td></tr>`;

const color = (v: string) => /individuální/i.test(v) ? "#d64541" : /souhlasu/i.test(v) ? "#e08a1e" : "#2e9d5b";

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const h = { ...cors(origin), "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  if (req.method !== "POST") return new Response(JSON.stringify({ error: "method" }), { status: 405, headers: h });

  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return new Response(JSON.stringify({ error: "json" }), { status: 400, headers: h }); }
  if (b.web) return new Response(JSON.stringify({ ok: true }), { headers: h }); // honeypot pro roboty

  const p = {
    sluzba: clip(b.sluzba, 80), kontakt: clip(b.kontakt, 120), poznamka: clip(b.poznamka, 2000),
    lat: Number(b.lat), lng: Number(b.lng), vysledek: clip(b.vysledek, 80), max_vyska: clip(b.max_vyska, 40),
    zony: clip(b.zony, 600),
  };
  if (!p.sluzba || p.kontakt.length < 5 || !(p.lat > 48 && p.lat < 51.5 && p.lng > 11.5 && p.lng < 19.5))
    return new Response(JSON.stringify({ error: "data" }), { status: 400, headers: h });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  // jednoduchá ochrana proti zahlcení: max 5 poptávek z jednoho kontaktu za hodinu
  const since = new Date(Date.now() - 3600e3).toISOString();
  const { count } = await db.from("poptavky").select("id", { count: "exact", head: true }).eq("kontakt", p.kontakt).gte("created_at", since);
  if ((count ?? 0) >= 5) return new Response(JSON.stringify({ error: "limit" }), { status: 429, headers: h });

  const { data: ins, error } = await db.from("poptavky").insert(p).select("id").single();
  if (error) return new Response(JSON.stringify({ error: "db" }), { status: 500, headers: h });

  const isMail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.kontakt);
  const ll = `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
  const map = `https://mapy.cz/zakladni?x=${p.lng.toFixed(6)}&y=${p.lat.toFixed(6)}&z=17&source=coor&id=${p.lng.toFixed(6)}%2C${p.lat.toFixed(6)}`;
  const badge = `<span style="display:inline-block;padding:4px 10px;border-radius:999px;background:${color(p.vysledek)};color:#fff;font-size:13px">${esc(p.vysledek || "—")}</span>`;
  const btn = (href: string, t: string) =>
    `<a href="${esc(href)}" style="display:inline-block;background:#e9d8a6;color:#0d1113;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:999px">${t}</a>`;

  const ownerHtml = shell("Nová poptávka", `
<tr><td style="padding:28px 28px 8px"><div style="font-size:13px;color:#5d676d">Nová poptávka č. ${ins.id}</div>
<h1 style="margin:6px 0 14px;font-size:24px;line-height:1.2">${esc(p.sluzba)}</h1>${badge}</td></tr>
<tr><td style="padding:8px 28px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${row("Kontakt", isMail ? `<a href="mailto:${esc(p.kontakt)}" style="color:#14191c">${esc(p.kontakt)}</a>` : `<a href="tel:${esc(p.kontakt.replace(/\s/g, ""))}" style="color:#14191c">${esc(p.kontakt)}</a>`)}
${row("Poznámka", esc(p.poznamka || "—").replace(/\n/g, "<br>"))}
${row("Max. výška letu", esc(p.max_vyska || "—"))}
${row("Zóny v místě", esc(p.zony || "žádné"))}
${row("Souřadnice", esc(ll))}
</table></td></tr>
<tr><td style="padding:22px 28px 28px">${btn(map, "Zobrazit místo na mapě")}</td></tr>`);

  const send = (payload: Record<string, unknown>) =>
    fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, ...payload }),
    }).then((r) => r.ok);

  const sends = [send({
    to: [OWNER], subject: `Nová poptávka: ${p.sluzba} (${p.vysledek || "bez ověření"})`, html: ownerHtml,
    ...(isMail ? { reply_to: p.kontakt } : {}),
  })];

  if (isMail) {
    const custHtml = shell("Poptávka přijata", `
<tr><td style="padding:30px 28px 6px"><h1 style="margin:0 0 12px;font-size:24px;line-height:1.2">Děkuji za poptávku</h1>
<p style="margin:0;font-size:16px;line-height:1.6;color:#3a4247">Poptávku mám evidovanou pod číslem <b>${ins.id}</b>. Do dvou pracovních dnů se vám ozvu s postupem, termínem a cenou.</p></td></tr>
<tr><td style="padding:18px 28px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${row("Služba", esc(p.sluzba))}
${row("Předběžné ověření místa", badge)}
${p.poznamka ? row("Vaše poznámka", esc(p.poznamka).replace(/\n/g, "<br>")) : ""}
</table></td></tr>
<tr><td style="padding:20px 28px 8px">${btn(map, "Místo měření na mapě")}</td></tr>
<tr><td style="padding:12px 28px 26px;font-size:13px;color:#5d676d;line-height:1.6">Předběžné ověření vychází ze zeměpisných zón ŘLP ČR a je orientační. Před letem lokalitu vždy ověřím. Na tento e-mail můžete rovnou odpovědět.</td></tr>`);
    sends.push(send({ to: [p.kontakt], reply_to: OWNER, subject: `Poptávka přijata: ${p.sluzba}`, html: custHtml }));
  }

  const res = await Promise.all(sends);
  if (res[0]) await db.from("poptavky").update({ email_odeslan: true }).eq("id", ins.id);
  return new Response(JSON.stringify({ ok: true, id: ins.id, mail: res[0], potvrzeni: isMail ? res[1] : null }), { headers: h });
});
