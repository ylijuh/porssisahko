// Hintalogiikka ilman DOMia. Sama moduuli toimii selaimessa, Node-testeissä
// ja myöhemmin taustapalvelussa (Deno / Supabase Edge Functions), jotta
// sivu, ilmoitukset ja widgetit laskevat hinnat samalla tavalla.

export const TZ = "Europe/Helsinki";
export const ALV = 0.255;           // Suomen yleinen ALV-kanta 1.9.2024 alkaen
export const HOUR_MS = 3600 * 1000;

export const OLETUSASETUKSET = {
  alv: false,          // näytetäänkö hinnat ALV:n kanssa
  marginaali: 0,       // sähkönmyyjän marginaali, c/kWh ALV 0 %
  vihreaAlle: 5,       // c/kWh: alle tämän vihreä
  punainenYli: 15,     // c/kWh: yli tämän punainen
  tarkkuus: "tunti",   // "tunti" tai "vartti"
  jaksoTunnit: 3,      // halvimman yhtenäisen jakson pituus
};

/** spot-hinta.fi -vastaus -> [{start, end, spot}] (spot = c/kWh ALV 0 %), aikajärjestyksessä. */
export function parseSpotHinta(rows) {
  const slots = rows
    .map(r => ({ start: new Date(r.DateTime), spot: r.PriceNoTax * 100 }))
    .filter(s => !isNaN(s.start) && Number.isFinite(s.spot))
    .sort((a, b) => a.start - b.start);
  // Jakson pituus seuraavan alusta; viimeiselle sama kuin edellisellä (oletus 15 min).
  for (let i = 0; i < slots.length; i++) {
    const next = slots[i + 1];
    const len = next ? next.start - slots[i].start : (i > 0 ? slots[i].start - slots[i - 1].start : 15 * 60000);
    slots[i].end = new Date(slots[i].start.getTime() + Math.min(len, HOUR_MS));
  }
  return slots;
}

/** Käyttäjälle näytettävä hinta c/kWh: spot + marginaali, ALV vain positiiviseen hintaan. */
export function hinta(spot, a = OLETUSASETUKSET) {
  const p = spot + (Number(a.marginaali) || 0);
  return a.alv && p > 0 ? p * (1 + ALV) : p;
}

export function taso(p, a = OLETUSASETUKSET) {
  if (p < a.vihreaAlle) return "green";
  if (p <= a.punainenYli) return "yellow";
  return "red";
}

const partsFmt = new Intl.DateTimeFormat("fi-FI", {
  timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
/** Helsingin paikallinen aika: {day: "2026-12-09", hour, min}. Kesä- ja talviaika huomioitu. */
export function hki(d) {
  const p = Object.fromEntries(partsFmt.formatToParts(d).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, min: +p.minute };
}

export const kello = d => {
  const t = hki(d);
  return `${String(t.hour).padStart(2, "0")}.${String(t.min).padStart(2, "0")}`;
};

/**
 * Ryhmittelee jaksot tunneiksi. Avaimena UTC-tunti: Suomen aikaero on aina
 * täysiä tunteja, joten tämä vastaa paikallisia tunteja ja toimii myös
 * kellojen siirtopäivinä (23 tai 25 tunnin vuorokausi).
 */
export function tunneiksi(slots, a = OLETUSASETUKSET) {
  const map = new Map();
  for (const s of slots) {
    const key = Math.floor(s.start.getTime() / HOUR_MS);
    if (!map.has(key)) {
      const start = new Date(key * HOUR_MS);
      const t = hki(start);
      map.set(key, { key: String(key), start, end: new Date(start.getTime() + HOUR_MS),
        day: t.day, hour: t.hour, jaksot: [] });
    }
    map.get(key).jaksot.push({ ...s, hinta: hinta(s.spot, a), min: hki(s.start).min });
  }
  const hours = [...map.values()].sort((x, y) => x.start - y.start);
  for (const h of hours) {
    h.hinta = h.jaksot.reduce((sum, j) => sum + j.hinta, 0) / h.jaksot.length;
  }
  return hours;
}

/** Jaksot käyttäjän hinnalla: [{start, end, spot, hinta, key, day, hour, min}]. */
export function jaksoiksi(slots, a = OLETUSASETUKSET) {
  return slots.map(s => {
    const t = hki(s.start);
    return { ...s, key: String(s.start.getTime()), hinta: hinta(s.spot, a), day: t.day, hour: t.hour, min: t.min };
  });
}

/** Jakso, joka on käynnissä hetkellä `now`. */
export const nykyinen = (items, now) => items.find(i => i.start <= now && now < i.end) || null;

/** Päivän tunnusluvut annetuista riveistä (tunnit tai vartit). */
export function tilasto(items) {
  if (!items.length) return null;
  const kesto = i => i.end - i.start;
  const total = items.reduce((s, i) => s + kesto(i), 0);
  const ka = items.reduce((s, i) => s + i.hinta * kesto(i), 0) / total;
  let min = items[0], max = items[0];
  for (const i of items) {
    if (i.hinta < min.hinta) min = i;
    if (i.hinta > max.hinta) max = i;
  }
  return { ka, min, max };
}

/**
 * Halvin yhtenäinen jakso, jonka pituus on `tunnit`, alkaen aikaisintaan `alkaen`.
 * Käyttää vartteja, joten jakso voi alkaa myös kesken tunnin. Palauttaa
 * {start, end, ka} tai null, jos tulevia hintoja ei ole tarpeeksi.
 */
export function halvinJakso(jaksot, tunnit, alkaen) {
  const tulevat = jaksot.filter(j => j.end > alkaen);
  const pituus = tunnit * HOUR_MS;
  let best = null;
  for (let i = 0; i < tulevat.length; i++) {
    let aika = 0, summa = 0, j = i;
    const start = tulevat[i].start;   // käynnissä oleva jakso kelpaa: jakson voi aloittaa heti
    while (j < tulevat.length && aika < pituus) {
      if (j > i && tulevat[j].start.getTime() !== tulevat[j - 1].end.getTime()) break; // aukko datassa
      const d = tulevat[j].end - tulevat[j].start;
      summa += tulevat[j].hinta * d;
      aika += d;
      j++;
    }
    if (aika < pituus) break;
    const ka = summa / aika;
    if (!best || ka < best.ka) best = { start, end: new Date(start.getTime() + aika), ka };
  }
  return best;
}
