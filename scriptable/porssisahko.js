// Pörssisähkö-widget Scriptable-sovellukseen (iPhone/iPad).
// Toimii lukitusnäytöllä (suorakaide, pyöreä, rivi kellon yllä) ja kotinäytöllä.
// Hinnat: spot-hinta.fi, tunnin keskihinta c/kWh, kuten Pörssisähkö-sivulla.
//
// Widgetin "Parameter"-kenttään voi kirjoittaa sivun avaimen: silloin widgetin
// napautus avaa sivun suoraan. Ilman sitä avautuu sivu ilman avainta, ja se
// toimii, jos olet avannut avainlinkin Safarissa aiemmin.

// ---- Asetukset (samat oletukset kuin sivulla) ----
const ALV_MUKAAN = false;  // true = hinnat sis. ALV 25,5 %
const MARGINAALI = 0;      // myyjän marginaali, c/kWh ALV 0 %
const VIHREA_ALLE = 5;     // c/kWh
const PUNAINEN_YLI = 15;   // c/kWh
const SIVU = "https://ylijuh.github.io/porssisahko/";
// ---------------------------------------------------

const API = "https://api.spot-hinta.fi/TodayAndDayForward";
const HOUR = 3600 * 1000;
const VARIT = { green: "#2fbf71", yellow: "#f2c230", red: "#e5484d" };

const fm = FileManager.local();
const valimuisti = fm.joinPath(fm.cacheDirectory(), "porssisahko-hinnat.json");

async function haeRivit() {
  try {
    const req = new Request(API);
    req.timeoutInterval = 15;
    const rows = await req.loadJSON();
    if (!Array.isArray(rows) || !rows.length) throw new Error("tyhjä vastaus");
    fm.writeString(valimuisti, JSON.stringify(rows));
    return rows;
  } catch (e) {
    // Ei verkkoa: käytetään viimeksi haettuja hintoja.
    if (fm.fileExists(valimuisti)) return JSON.parse(fm.readString(valimuisti));
    return [];
  }
}

const hinta = spot => {
  const p = spot + MARGINAALI;
  return ALV_MUKAAN && p > 0 ? p * 1.255 : p;
};
const taso = p => (p < VIHREA_ALLE ? "green" : p <= PUNAINEN_YLI ? "yellow" : "red");
const fmt = p => p.toFixed(2).replace(".", ",").replace("-", "−");
const pad = n => String(n).padStart(2, "0");

// Vartit tunneiksi: avaimena UTC-tunti, joten kellojen siirtopäivät toimivat.
function tunneiksi(rows) {
  const map = new Map();
  for (const r of rows) {
    const t = new Date(r.DateTime).getTime();
    const c = r.PriceNoTax * 100;
    if (!Number.isFinite(t) || !Number.isFinite(c)) continue;
    const k = Math.floor(t / HOUR);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(hinta(c));
  }
  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([k, v]) => ({ start: new Date(k * HOUR), hinta: v.reduce((s, x) => s + x, 0) / v.length }));
}

const rows = await haeRivit();
const now = new Date();
const tunnit = tunneiksi(rows);
const i = tunnit.findIndex(t => t.start <= now && now < new Date(t.start.getTime() + HOUR));
const nyt = i >= 0 ? tunnit[i] : null;
const tulevat = i >= 0 ? tunnit.slice(i + 1) : [];

const w = new ListWidget();
const avain = (args.widgetParameter || "").trim();
w.url = SIVU + (avain ? "?k=" + encodeURIComponent(avain) : "");
// Päivitys seuraavan tunnin alussa (iOS päättää lopullisen ajan).
const seuraavaTunti = new Date(Math.floor(now.getTime() / HOUR + 1) * HOUR + 30 * 1000);
// Jos hintoja ei saatu, yritetään uudelleen 15 minuutin päästä.
w.refreshAfterDate = nyt ? seuraavaTunti : new Date(now.getTime() + 15 * 60 * 1000);

const perhe = config.widgetFamily || "small";

function teksti(stack, s, koko, paksu = false, vari = null) {
  const t = stack.addText(s);
  t.font = paksu ? Font.boldRoundedSystemFont(koko) : Font.systemFont(koko);
  if (vari) t.textColor = vari;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.5;
  return t;
}

if (!nyt) {
  if (perhe === "accessoryInline") teksti(w, "⚡ Ei hintoja", 12);
  else {
    if (perhe.startsWith("accessory")) w.addAccessoryWidgetBackground = perhe === "accessoryCircular";
    teksti(w, "⚡", 14, true);
    teksti(w, "Ei hintoja", 12);
  }
} else if (perhe === "accessoryInline") {
  // Rivi lukitusnäytön kellon yläpuolella.
  const seur = tulevat[0];
  teksti(w, `⚡ ${fmt(nyt.hinta)} c${seur ? ` · ${pad(seur.start.getHours())}: ${fmt(seur.hinta)}` : ""}`, 12);
} else if (perhe === "accessoryCircular") {
  w.addAccessoryWidgetBackground = true;
  const s = w.addStack();
  s.layoutVertically();
  s.centerAlignContent();
  const a = teksti(s, fmt(nyt.hinta), 16, true);
  a.centerAlignText();
  const b = teksti(s, "c/kWh", 9);
  b.centerAlignText();
} else if (perhe === "accessoryRectangular") {
  teksti(w, `⚡ NYT ${pad(nyt.start.getHours())}–${pad((nyt.start.getHours() + 1) % 24)}`, 11);
  teksti(w, `${fmt(nyt.hinta)} c/kWh`, 20, true);
  const seur = tulevat.slice(0, 2).map(t => `${pad(t.start.getHours())}: ${fmt(t.hinta)}`).join(" · ");
  if (seur) teksti(w, seur, 11);
} else {
  // Kotinäytön widget: värikoodattu kuten sivun nyt-kortti.
  const lv = taso(nyt.hinta);
  const tumma = lv === "yellow";
  const fg = new Color(tumma ? "#111418" : "#ffffff");
  const fg2 = new Color(tumma ? "#111418" : "#ffffff", 0.75);
  w.backgroundColor = new Color(VARIT[lv]);
  w.setPadding(12, 14, 12, 14);
  const pieni = perhe === "small";
  // Pieni: kaikki allekkain. Keskikokoinen ja iso: nykyhinta vasemmalla, tulevat tunnit oikealla.
  const rivi = pieni ? w : w.addStack();
  const vasen = pieni ? w : rivi.addStack();
  if (!pieni) {
    // Tumma pohja kuten sivulla, nykyhinta värikortissa, tulevilla tunneilla väripallo.
    w.backgroundColor = new Color("#111418");
    w.setPadding(10, 10, 10, 14);
    vasen.layoutVertically();
    vasen.backgroundColor = new Color(VARIT[lv]);
    vasen.cornerRadius = 16;
    vasen.setPadding(10, 12, 10, 12);
    vasen.size = new Size(150, 0);
  }
  teksti(vasen, `NYT ${pad(nyt.start.getHours())}–${pad((nyt.start.getHours() + 1) % 24)}`, 13, false, fg2);
  vasen.addSpacer(2);
  teksti(vasen, fmt(nyt.hinta), pieni ? 40 : 46, true, fg);
  teksti(vasen, "c/kWh", 12, false, fg2);
  if (pieni) {
    w.addSpacer();
    const seur = tulevat[0];
    if (seur) teksti(w, `Seuraava ${pad(seur.start.getHours())}: ${fmt(seur.hinta)} c`, 12, true, fg);
  } else {
    rivi.addSpacer();
    const oikea = rivi.addStack();
    oikea.layoutVertically();
    for (const t of tulevat.slice(0, perhe === "medium" ? 6 : 16)) {
      const r = oikea.addStack();
      r.centerAlignContent();
      teksti(r, pad(t.start.getHours()), 12, false, new Color("#8b95a1"));
      r.addSpacer(8);
      teksti(r, fmt(t.hinta), 13, true, Color.white());
      r.addSpacer(5);
      const pallo = r.addText("●");
      pallo.font = Font.systemFont(9);
      pallo.textColor = new Color(VARIT[taso(t.hinta)]);
    }
  }
}

if (config.runsInWidget) {
  Script.setWidget(w);
} else {
  await w.presentSmall();
}
Script.complete();
