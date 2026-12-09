// Aja: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseSpotHinta, hinta, taso, tunneiksi, jaksoiksi, nykyinen, tilasto, halvinJakso,
  OLETUSASETUKSET as O } from "../js/hinnat.js";

// Tekee spot-hinta.fi-muotoisia rivejä: 15 min välein alkaen UTC-hetkestä.
function rivit(alkuUtc, hinnatC) {
  const t0 = Date.parse(alkuUtc);
  return hinnatC.map((c, i) => ({ DateTime: new Date(t0 + i * 900000).toISOString(), PriceNoTax: c / 100 }));
}

test("ALV vain positiiviseen hintaan, marginaali ennen ALV:ia", () => {
  assert.equal(hinta(10, O), 10);
  assert.ok(Math.abs(hinta(10, { ...O, alv: true }) - 12.55) < 1e-9);
  assert.equal(hinta(-2, { ...O, alv: true }), -2);
  assert.ok(Math.abs(hinta(1, { ...O, alv: true, marginaali: 0.5 }) - 1.5 * 1.255) < 1e-9);
  assert.equal(hinta(-1, { ...O, alv: true, marginaali: 0.5 }), -0.5);
});

test("värirajat: alle 5 vihreä, 5–15 keltainen, yli 15 punainen", () => {
  assert.equal(taso(-3, O), "green");
  assert.equal(taso(4.99, O), "green");
  assert.equal(taso(5, O), "yellow");
  assert.equal(taso(15, O), "yellow");
  assert.equal(taso(15.01, O), "red");
});

test("tunnit ovat varttien keskiarvoja Suomen ajassa", () => {
  // 2026-12-09 00:00 Suomen aikaa = 2026-12-08T22:00Z (talviaika UTC+2)
  const s = parseSpotHinta(rivit("2026-12-08T22:00:00Z", [1, 2, 3, 4, 10, 10, 10, 10]));
  const h = tunneiksi(s, O);
  assert.equal(h.length, 2);
  assert.equal(h[0].hour, 0);
  assert.equal(h[0].day, "2026-12-09");
  assert.equal(h[0].hinta, 2.5);
  assert.equal(h[1].hour, 1);
  assert.deepEqual(h[0].jaksot.map(j => j.min), [0, 15, 30, 45]);
});

test("syksyn kellojen siirto: 25 tunnin vuorokausi, klo 03 kahdesti", () => {
  // 25.10.2026 klo 04 kesäaikaa -> 03 talviaikaa. Vuorokausi alkaa 24.10. 21:00Z.
  const s = parseSpotHinta(rivit("2026-10-24T21:00:00Z", Array(100).fill(1)));
  const h = tunneiksi(s, O).filter(x => x.day === "2026-10-25");
  assert.equal(h.length, 25);
  assert.equal(h.filter(x => x.hour === 3).length, 2);
  assert.ok(h.every(x => x.jaksot.length === 4));
});

test("kevään kellojen siirto: 23 tunnin vuorokausi, klo 03 puuttuu", () => {
  // 29.3.2026 klo 03 talviaikaa -> 04 kesäaikaa. Vuorokausi alkaa 28.3. 22:00Z.
  const s = parseSpotHinta(rivit("2026-03-28T22:00:00Z", Array(92).fill(1)));
  const h = tunneiksi(s, O).filter(x => x.day === "2026-03-29");
  assert.equal(h.length, 23);
  assert.ok(!h.some(x => x.hour === 3));
});

test("nykyinen jakso ja tilasto", () => {
  const s = parseSpotHinta(rivit("2026-12-08T22:00:00Z", [8, 8, 8, 8, -1, -1, -1, -1, 20, 20, 20, 20]));
  const h = tunneiksi(s, O);
  const cur = nykyinen(h, new Date("2026-12-08T23:30:00Z"));
  assert.equal(cur.hour, 1);
  const t = tilasto(h);
  assert.equal(t.min.hour, 1);
  assert.equal(t.max.hour, 2);
  assert.ok(Math.abs(t.ka - 9) < 1e-9);
});

test("halvin yhtenäinen jakso varttien tarkkuudella", () => {
  //            00:00 ...             01:00 ...         02:00 ...
  const c = [9, 9, 9, 9, 9, 9, 1, 1, 1, 1, 9, 9];
  const v = jaksoiksi(parseSpotHinta(rivit("2026-12-08T22:00:00Z", c)), O);
  const j = halvinJakso(v, 1, new Date("2026-12-08T22:00:00Z"));
  assert.equal(j.start.toISOString(), "2026-12-08T23:30:00.000Z");
  assert.equal(j.ka, 1);
  // Ei tarpeeksi tulevia hintoja -> null
  assert.equal(halvinJakso(v, 5, new Date("2026-12-08T22:00:00Z")), null);
  // Menneitä jaksoja ei huomioida
  const j2 = halvinJakso(v, 1, new Date("2026-12-08T23:50:00Z"));
  assert.equal(j2.start.toISOString(), "2026-12-08T23:45:00.000Z"); // käynnissä oleva vartti kelpaa
  assert.equal(j2.ka, 3);
});
