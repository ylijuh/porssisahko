// Käyttäjän asetukset. Nyt laitteen localStorageen; kirjautumisen myötä
// samat asetukset synkronoidaan taustapalveluun (ks. docs/ARKKITEHTUURI.md).
import { OLETUSASETUKSET } from "./hinnat.js";

const AVAIN = "asetukset.v1";

export function lueAsetukset() {
  try {
    return { ...OLETUSASETUKSET, ...JSON.parse(localStorage.getItem(AVAIN) || "{}") };
  } catch {
    return { ...OLETUSASETUKSET };
  }
}

export function tallennaAsetukset(a) {
  const puhdas = {
    alv: !!a.alv,
    marginaali: luku(a.marginaali, 0, -50, 100),
    vihreaAlle: luku(a.vihreaAlle, 5, -100, 1000),
    punainenYli: luku(a.punainenYli, 15, -100, 1000),
    tarkkuus: a.tarkkuus === "vartti" ? "vartti" : "tunti",
    jaksoTunnit: Math.round(luku(a.jaksoTunnit, 3, 1, 12)),
  };
  if (puhdas.punainenYli < puhdas.vihreaAlle) puhdas.punainenYli = puhdas.vihreaAlle;
  localStorage.setItem(AVAIN, JSON.stringify(puhdas));
  return puhdas;
}

function luku(v, oletus, min, max) {
  const n = typeof v === "string" ? parseFloat(v.replace(",", ".")) : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : oletus;
}
