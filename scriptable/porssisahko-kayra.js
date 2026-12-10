// Pörssisähkö-käyrä: Scriptable-widget, joka näyttää kaikki tiedossa olevat
// tulevat tunnit pylväinä. Mitä korkeampi pylväs, sitä kalliimpi tunti.
// Värit: vihreä alle 5 c, keltainen 5–15 c, punainen yli 15 c.
// Paras kotinäytöllä (keskikokoinen tai iso). Lukitusnäytöllä iOS näyttää sen yksivärisenä.
//
// Widgetin "Parameter"-kenttään voi kirjoittaa sivun avaimen: silloin
// napautus avaa Pörssisähkö-sivun suoraan.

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
const TAUSTA = "#111418", TEKSTI = "#eef1f4", HIMMEA = "#8b95a1", VIIVA = "#2a313a";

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
const PV = ["su", "ma", "ti", "ke", "to", "pe", "la"];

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

const perhe = config.widgetFamily || "medium";
const lukitus = perhe.startsWith("accessory");
// Widgetin koko pisteinä (iPhonen 6,1" ja 6,7" näytöillä lähes sama).
const KOOT = {
  small: [158, 158], medium: [338, 158], large: [338, 354],
  accessoryRectangular: [160, 72], accessoryCircular: [72, 72], accessoryInline: [160, 20],
};
const [W, H] = KOOT[perhe] || KOOT.medium;

const rows = await haeRivit();
const now = new Date();
const kaikki = tunneiksi(rows);
const i0 = kaikki.findIndex(t => t.start <= now && now < new Date(t.start.getTime() + HOUR));
let tunnit = i0 >= 0 ? kaikki.slice(i0) : [];
if (perhe === "small" || lukitus) tunnit = tunnit.slice(0, 12);
const nyt = tunnit[0] || null;

function piirra() {
  const ctx = new DrawContext();
  ctx.size = new Size(W, H);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const c = s => new Color(s);
  // Lukitusnäyttö on yksivärinen: hintataso näkyy kirkkautena
  // (halpa himmein, keskihintainen puolikirkas, kallis täysin valkoinen).
  const KIRKKAUS = { green: 0.35, yellow: 0.65, red: 1 };
  const vari = p => (lukitus ? new Color("#ffffff", KIRKKAUS[taso(p)]) : c(VARIT[taso(p)]));

  // Yläotsikko: nykyhinta.
  // Lukitusnäytöllä ei otsikkoa: nykyhinta näkyy viereisessä Sähkö-widgetissä.
  let yla = 0;
  if (!lukitus) {
    const pad0 = 12;
    ctx.setFont(Font.boldRoundedSystemFont(perhe === "small" ? 22 : 24));
    ctx.setTextColor(nyt ? vari(nyt.hinta) : c(TEKSTI));
    ctx.drawText(nyt ? fmt(nyt.hinta) : "–", new Point(pad0, 8));
    ctx.setFont(Font.systemFont(11));
    ctx.setTextColor(c(HIMMEA));
    const otsikko = nyt ? `c/kWh · nyt ${pad(nyt.start.getHours())}–${pad((nyt.start.getHours() + 1) % 24)}` : "Ei hintoja";
    ctx.drawText(otsikko, new Point(pad0, perhe === "small" ? 36 : 38));
    if (nyt && perhe !== "small") {
      const viim = tunnit[tunnit.length - 1];
      ctx.setTextAlignedRight();
      ctx.drawTextInRect(`hinnat ${PV[viim.start.getDay()]} klo ${viim.start.getHours() + 1} asti`,
        new Rect(W / 2, 12, W / 2 - pad0, 14));
      ctx.setTextAlignedLeft();
    }
    yla = perhe === "small" ? 56 : 58;
  }
  if (!tunnit.length) return ctx.getImage();

  // Kaavioalue.
  const vasen = lukitus ? 2 : 12, oikea = lukitus ? 14 : 30;
  const alaTekstit = lukitus ? 12 : 16;
  const x0 = vasen, x1 = W - oikea;
  const y0 = yla + (lukitus ? 2 : 6), y1 = H - alaTekstit - (lukitus ? 2 : 8);
  // Lukitusnäytöllä asteikko ulottuu aina 15 c:n yli, jotta molemmat rajaviivat näkyvät.
  const maxP = Math.max(...tunnit.map(t => t.hinta), lukitus ? PUNAINEN_YLI * 1.15 : VIHREA_ALLE * 1.2);
  const minP = Math.min(0, ...tunnit.map(t => t.hinta));
  const yOf = p => y1 - (p - minP) / (maxP - minP) * (y1 - y0);
  const nolla = yOf(0);

  // Ohjeviivat värirajoille (vain jos kaavion alueella).
  // Lukitusnäytöllä rajat katkoviivoina.
  ctx.setFont(Font.systemFont(9));
  for (const raja of [VIHREA_ALLE, PUNAINEN_YLI]) {
    if (raja > maxP || raja < minP) continue;
    const y = yOf(raja);
    if (lukitus) {
      ctx.setFillColor(new Color("#ffffff", 0.8));
      for (let x = x0; x < x1; x += 5) ctx.fillRect(new Rect(x, y - 0.5, 3, 1));
      ctx.setTextColor(Color.white());
      ctx.drawText(String(raja), new Point(x1 + 2, y - 6));
    } else {
      ctx.setFillColor(c(VIIVA));
      ctx.fillRect(new Rect(x0, y - 0.5, x1 - x0, 1));
      ctx.setTextColor(c(HIMMEA));
      ctx.drawText(String(raja), new Point(x1 + 4, y - 6));
    }
  }

  // Pylväät.
  const n = tunnit.length;
  const askel = (x1 - x0) / n;
  const leveys = Math.max(2, askel * 0.72);
  tunnit.forEach((t, i) => {
    const x = x0 + i * askel + (askel - leveys) / 2;
    const y = yOf(t.hinta);
    const yla2 = Math.min(y, nolla), kork = Math.max(1.5, Math.abs(nolla - y));
    const p = new Path();
    p.addRoundedRect(new Rect(x, yla2, leveys, kork), Math.min(2, leveys / 2), Math.min(2, leveys / 2));
    ctx.addPath(p);
    ctx.setFillColor(vari(t.hinta));
    ctx.fillPath();
  });
  // Nykyisen tunnin merkki pylvään alle.
  if (!lukitus) {
    ctx.setFillColor(c(TEKSTI));
    ctx.fillRect(new Rect(x0 + (askel - leveys) / 2, y1 + 3, leveys, 2));
  }

  // Tuntimerkinnät ja keskiyön viiva.
  ctx.setFont(Font.systemFont(lukitus ? 9 : 10));
  ctx.setTextColor(lukitus ? Color.white() : c(HIMMEA));
  ctx.setTextAlignedCenter();
  const vali = n > 24 ? 6 : n > 12 ? 3 : 2;
  tunnit.forEach((t, i) => {
    const h = t.start.getHours();
    const xk = x0 + i * askel + askel / 2;
    if (h === 0 && i > 0 && !lukitus) {
      ctx.setFillColor(c(HIMMEA));
      ctx.fillRect(new Rect(x0 + i * askel - 0.5, y0, 1, y1 - y0));
    }
    // Keskiyöllä viikonpäivä, muuten tunti.
    const merkki = h === 0 && i > 0 ? PV[t.start.getDay()] : h % vali === 0 ? pad(h) : null;
    if (merkki) ctx.drawTextInRect(merkki, new Rect(xk - 12, H - alaTekstit, 24, alaTekstit));
  });
  return ctx.getImage();
}

const w = new ListWidget();
const avain = (args.widgetParameter || "").trim();
w.url = SIVU + (avain ? "?k=" + encodeURIComponent(avain) : "");
w.setPadding(0, 0, 0, 0);
if (!lukitus) w.backgroundColor = new Color(TAUSTA);
if (lukitus) {
  w.addImage(piirra()).imageSize = new Size(W, H);
} else {
  w.backgroundImage = piirra();
  w.addSpacer();
}
const seuraavaTunti = new Date(Math.floor(now.getTime() / HOUR + 1) * HOUR + 30 * 1000);
w.refreshAfterDate = nyt ? seuraavaTunti : new Date(now.getTime() + 15 * 60 * 1000);

if (config.runsInWidget) {
  Script.setWidget(w);
} else {
  await w.presentMedium();
}
Script.complete();
