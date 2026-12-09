import { TZ, ALV, parseSpotHinta, tunneiksi, jaksoiksi, nykyinen, tilasto, halvinJakso,
  taso, hki, kello } from "./hinnat.js";
import { lueAsetukset, tallennaAsetukset } from "./asetukset.js";

const API = "https://api.spot-hinta.fi/TodayAndDayForward";
const VALIMUISTI = "hinnat.cache.v1";
const REFRESH_MS = 15 * 60 * 1000;

let asetukset = lueAsetukset();
let slots = [];
let haettu = 0;
const auki = new Set();
const $ = id => document.getElementById(id);

const fmt = c => c.toLocaleString("fi-FI", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const paivaFmt = new Intl.DateTimeFormat("fi-FI", { timeZone: TZ, weekday: "short", day: "numeric", month: "numeric" });
const pad = n => String(n).padStart(2, "0");

// ---------- Data ----------

function lueValimuisti() {
  try {
    const c = JSON.parse(localStorage.getItem(VALIMUISTI));
    if (c?.rows?.length) { slots = parseSpotHinta(c.rows); haettu = c.haettu; return true; }
  } catch { /* rikkinäinen välimuisti ohitetaan */ }
  return false;
}

async function lataa() {
  try {
    const res = await fetch(API, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const rows = await res.json();
    slots = parseSpotHinta(rows);
    haettu = Date.now();
    localStorage.setItem(VALIMUISTI, JSON.stringify({ rows, haettu }));
    $("virhe").hidden = true;
  } catch (e) {
    const v = $("virhe");
    v.hidden = false;
    v.textContent = `Hintojen haku epäonnistui (${e.message}). ` +
      (slots.length ? "Näytetään viimeksi haetut hinnat." : "Yritetään uudelleen pian.");
  }
  piirra();
}

// ---------- Näkymä ----------

function piirra() {
  if (!slots.length) return;
  const a = asetukset;
  const now = new Date();
  const tanaan = hki(now).day;
  const tunnit = tunneiksi(slots, a);
  const vartit = jaksoiksi(slots, a);
  const rivit = a.tarkkuus === "vartti" ? vartit : tunnit;
  const curT = nykyinen(tunnit, now);
  const curV = nykyinen(vartit, now);
  const cur = a.tarkkuus === "vartti" ? curV : curT;
  const tulevat = rivit.filter(r => r.end > now);
  const seuraava = tulevat.find(r => r.start >= now) || null;
  const jakso = halvinJakso(vartit, a.jaksoTunnit, now);
  const alvTeksti = a.alv ? `sis. ALV ${fmt0(ALV * 100)} %` : "ALV 0 %";

  // Nyt-kortti
  const nowEl = $("now");
  if (cur) {
    const vali = a.tarkkuus === "vartti" ? `${kello(cur.start)}–${kello(cur.end)}` : `${pad(cur.hour)}–${pad((cur.hour + 1) % 24)}`;
    const lisa = a.tarkkuus === "vartti"
      ? (curT ? `tunnin keskihinta ${fmt(curT.hinta)} c` : "")
      : (curV ? `tämä vartti ${fmt(curV.hinta)} c` : "");
    nowEl.className = "now lvl-" + taso(cur.hinta, a);
    nowEl.innerHTML = `
      <div class="label">NYT ${vali}</div>
      <div class="price">${fmt(cur.hinta)} <span class="unit">c/kWh</span></div>
      <div class="sub">${a.tarkkuus === "vartti" ? "Vartin hinta" : "Tunnin keskihinta"}, ${alvTeksti}${lisa ? " · " + lisa : ""}</div>
      ${seuraava ? `<div class="next">Seuraava ${a.tarkkuus === "vartti" ? kello(seuraava.start) : pad(seuraava.hour)}: <b>${fmt(seuraava.hinta)} c</b> <i class="dot bg-${taso(seuraava.hinta, a)}"></i></div>` : ""}`;
    nowEl.hidden = false;
  } else {
    nowEl.hidden = true;
  }

  // Tunnusluvut
  const tanaanRivit = tunnit.filter(t => t.day === tanaan);
  const s = tilasto(tanaanRivit);
  const sv = tilasto(vartit.filter(v => v.day === tanaan));
  $("tilasto").innerHTML = s ? `
    <div class="chip"><span>Päivän keskihinta</span><b>${fmt(s.ka)} c</b></div>
    <div class="chip"><span>Halvin tunti</span><b>${pad(s.min.hour)}–${pad((s.min.hour + 1) % 24)} · ${fmt(s.min.hinta)} c</b></div>
    <div class="chip"><span>Kallein tunti</span><b>${pad(s.max.hour)}–${pad((s.max.hour + 1) % 24)} · ${fmt(s.max.hinta)} c</b></div>
    <div class="chip"><span>Vaihteluväli (vartit)</span><b>${fmt(sv.min.hinta)} … ${fmt(sv.max.hinta)} c</b></div>
    ${jakso ? `<div class="chip wide jakso-chip"><span>Halvin tuleva ${a.jaksoTunnit} h jakso</span>
      <b>${jakso.start <= now ? "nyt" : paivanNimi(jakso.start, tanaan) + kello(jakso.start)}–${kello(jakso.end)} · keskihinta ${fmt(jakso.ka)} c</b></div>` : ""}
  ` : "";

  // Lista
  const max = Math.max(...tulevat.map(r => Math.abs(r.hinta)), 1);
  let html = "", edellinen = null;
  for (const r of tulevat) {
    if (r.day !== edellinen) {
      const ka = tilasto(tunnit.filter(t => t.day === r.day))?.ka;
      html += `<div class="day"><span>${r.day === tanaan ? "Tänään" : "Huomenna"} ${paivaFmt.format(r.start)}</span>${ka != null ? `<span class="day-ka">ka ${fmt(ka)} c</span>` : ""}</div>`;
      edellinen = r.day;
    }
    const lv = taso(r.hinta, a);
    const w = Math.abs(r.hinta) / max * 100;
    const onJakso = jakso && r.start < jakso.end && r.end > jakso.start;
    const nimi = a.tarkkuus === "vartti" ? kello(r.start) : pad(r.hour);
    const avoin = auki.has(r.key);
    html += `
      <div class="row ${r === cur ? "current" : ""} ${onJakso ? "jakso" : ""} ${a.tarkkuus}" data-key="${r.key}">
        <span class="h">${nimi}</span>
        <span class="bar-wrap"><div class="bar bg-${lv} ${r.hinta < 0 ? "neg" : ""}" style="width:${w}%"></div></span>
        <span class="v">${fmt(r.hinta)}</span>
        <span class="dot bg-${lv}"></span>
      </div>`;
    if (r.jaksot) {
      html += `<div class="quarters ${avoin ? "open" : ""}">
        ${r.jaksot.map(q => `<span>:${pad(q.min)} <b class="t-${taso(q.hinta, a)}">${fmt(q.hinta)}</b></span>`).join("")}
      </div>`;
    }
  }
  $("list").innerHTML = html;

  // Selite ja huomautukset
  $("legend").innerHTML = `
    <span><i class="bg-green"></i>alle ${fmt0(a.vihreaAlle)} c</span>
    <span><i class="bg-yellow"></i>${fmt0(a.vihreaAlle)}–${fmt0(a.punainenYli)} c</span>
    <span><i class="bg-red"></i>yli ${fmt0(a.punainenYli)} c</span>
    ${jakso ? `<span><i class="jakso-mark"></i>halvin ${a.jaksoTunnit} h</span>` : ""}`;
  const huomenna = slots.some(x => hki(x.start).day > tanaan);
  $("note").hidden = huomenna;
  $("note").textContent = "Huomisen hinnat julkaistaan yleensä noin klo 14.";

  const upd = new Date(haettu).toLocaleTimeString("fi-FI", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
  const marg = a.marginaali ? ` + marginaali ${fmt(a.marginaali)} c` : "";
  $("foot").textContent = `Spot-hinta${marg}, ${alvTeksti}, c/kWh · päivitetty ${upd} · lähde spot-hinta.fi` +
    (a.tarkkuus === "tunti" ? " · napauta tuntia nähdäksesi vartit" : "");
}

const fmt0 = n => n.toLocaleString("fi-FI", { maximumFractionDigits: 2 });
const paivanNimi = (d, tanaan) => (hki(d).day === tanaan ? "" : "huom. ");

// ---------- Vuorovaikutus ----------

$("list").addEventListener("click", e => {
  const row = e.target.closest(".row");
  if (!row || !row.nextElementSibling?.classList.contains("quarters")) return;
  const k = row.dataset.key;
  auki.has(k) ? auki.delete(k) : auki.add(k);
  row.nextElementSibling.classList.toggle("open");
});

// Asetukset
const dlg = $("asetukset");
$("btn-asetukset").addEventListener("click", () => {
  const f = dlg.querySelector("form");
  f.alv.checked = asetukset.alv;
  const pilkku = n => String(n).replace(".", ",");
  f.marginaali.value = pilkku(asetukset.marginaali);
  f.vihreaAlle.value = pilkku(asetukset.vihreaAlle);
  f.punainenYli.value = pilkku(asetukset.punainenYli);
  f.tarkkuus.value = asetukset.tarkkuus;
  f.jaksoTunnit.value = asetukset.jaksoTunnit;
  dlg.showModal();
});
dlg.querySelector("form").addEventListener("submit", e => {
  if (e.submitter?.value !== "tallenna") return;
  const f = e.target;
  asetukset = tallennaAsetukset({
    alv: f.alv.checked, marginaali: f.marginaali.value, vihreaAlle: f.vihreaAlle.value,
    punainenYli: f.punainenYli.value, tarkkuus: f.tarkkuus.value, jaksoTunnit: f.jaksoTunnit.value,
  });
  auki.clear();
  piirra();
});
$("btn-palauta").addEventListener("click", () => {
  localStorage.removeItem("asetukset.v1");
  asetukset = lueAsetukset();
  dlg.close();
  piirra();
});

// Näyttötila (iPad hintanäyttönä): isot luvut, näyttö pysyy päällä
let wakeLock = null;
async function nayttotila(paalle) {
  document.body.classList.toggle("kiosk", paalle);
  localStorage.setItem("naytto", paalle ? "1" : "");
  try {
    if (paalle && "wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
    else if (!paalle && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* ei tuettu tai estetty: näyttötila toimii silti */ }
}
$("btn-naytto").addEventListener("click", () => nayttotila(!document.body.classList.contains("kiosk")));

export function kaynnista() {
  // Päivitys: näkymä minuutin välein, data 15 min välein ja kun sovellus palaa näkyviin
  setInterval(() => (Date.now() - haettu > REFRESH_MS ? lataa() : piirra()), 60 * 1000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (document.body.classList.contains("kiosk")) nayttotila(true); // wake lock vapautuu taustalla
    Date.now() - haettu > 5 * 60 * 1000 ? lataa() : piirra();
  });
  if (localStorage.getItem("naytto")) nayttotila(true);
  if (lueValimuisti()) piirra();
  lataa();
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
}
