# DOMSI – měření dronem (dron.domsi.cz)

Web služby měření z dronu s mapou, která ukáže zeměpisné zóny pro drony v kliknutém místě.

- `site/` – web (index.html, obrázky, CNAME pro dron.domsi.cz)
- `scripts/build_zones.py` – stáhne zóny z AIM ŘLP ČR (geozones_geojson.zip) a rozřeže je na dlaždice 0,1° do `site/zony/`
- `.github/workflows/build.yml` – při každé změně a každé pondělí znovu stáhne zóny a nasadí web na GitHub Pages

Zóny se do repozitáře neukládají, vznikají při každém nasazení. Poptávky z formuláře chodí přes FormSubmit na info@domsi.cz
(první poptávka pošle na tu adresu potvrzovací e-mail, je potřeba ho jednou odkliknout).

Vyhodnocení je orientační. Závazné jsou podmínky vyhlášených zón (opatření obecné povahy ÚCL) a před letem se lokalita vždy ověřuje.
