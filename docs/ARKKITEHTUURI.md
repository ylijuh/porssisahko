# Pörssisähkö – arkkitehtuuri ja vaiheet

## Nykytila (vaihe 1, valmis)

Staattinen PWA GitHub Pagesissa, ei build-vaihetta.

| Tiedosto | Tehtävä |
|---|---|
| `js/hinnat.js` | Kaikki hintalogiikka ilman DOMia: ALV, marginaali, värit, tunnit/vartit, kesä-/talviaika, tilastot, halvin jakso. Toimii selaimessa, Nodessa ja Denossa. |
| `js/asetukset.js` | Käyttäjän asetukset (nyt localStorage). |
| `js/app.js` | Käyttöliittymä. |
| `sw.js` | Service worker: offline-käyttö, myöhemmin push-ilmoitukset. |
| `tests/` | `node --test tests/` |

Hintalähde: `api.spot-hinta.fi/TodayAndDayForward` (15 min jaksot, ALV 0 %, CORS sallittu).

## Kohdearkkitehtuuri

```
             spot-hinta.fi / ENTSO-E
                      │  (pg_cron 15 min välein)
                      ▼
┌──────────────── Supabase (ilmainen taso) ────────────────┐
│ Postgres: prices, profiles(asetukset), alerts,           │
│           push_subscriptions, sent_notifications         │
│ Auth: sähköposti-linkki + Sign in with Apple             │
│ Edge Functions (Deno):                                    │
│   fetch-prices   → tallentaa hinnat (yksi totuus)        │
│   check-alerts   → arvioi hälytykset, lähettää pushit    │
│                    (Web Push / VAPID ja APNs)            │
│   delete-account → käyttäjän tietojen poisto             │
│ RLS: jokainen näkee vain omat rivinsä                    │
└───────────────────────────────────────────────────────────┘
        ▲                         ▲                  ▲
   PWA (GitHub Pages)     iOS-sovellus (Capacitor)   WidgetKit-laajennus
   Web Push iOS 16.4+     + natiivi push (APNs)      lukee hinnat App Groupista
```

Perustelut:
- **Supabase**: Auth, tietokanta, ajastetut tehtävät ja Edge Functions samassa
  ilmaisessa palvelussa. Ei omaa palvelinta ylläpidettäväksi.
- **Hintalogiikka yhdessä moduulissa** (`js/hinnat.js`): sama koodi ajetaan
  Edge Functionissa, joten ilmoitukset ja sivu laskevat hinnat täsmälleen samoin.
  Widget (Swift) saa valmiiksi lasketut luvut, ettei logiikka haaraudu.
- **Capacitor** iOS-sovellukseen: nykyinen verkkosovellus toimii sovelluksen
  pohjana sellaisenaan; natiivia Swiftiä tarvitaan vain widgeteille ja pushille.
- **Toistuvien ilmoitusten esto**: `sent_notifications(alert_id, period_start)`
  -uniikkiavain; sama hälytys samasta jaksosta lähetetään vain kerran.

## Vaiheet

1. ✅ Hintanäkymän parannukset, asetukset, iPadin näyttötila, offline, testit.
2. Supabase: kirjautuminen, asetusten synkronointi, tilin poisto.
3. Hälytykset ja Web Push (toimii iPhonessa, kun sivu on lisätty Koti-valikkoon).
4. iOS-sovellus (Capacitor) + WidgetKit-widgetit (pieni, keskikokoinen, suuri,
   lukitusnäyttö) + APNs.
5. App Store -julkaisu (vain erillisellä hyväksynnällä).

## Mitä vaiheet 2–5 vaativat käyttäjältä

| Vaihe | Tarvitaan | Hinta |
|---|---|---|
| 2–3 | Supabase-tili ja projekti (EU-alue), projektin URL ja avaimet | 0 € (ilmainen taso) |
| 4 | Mac + Xcode **tai** pilvikäännös (GitHub Actions macOS) | 0 € |
| 4 | Apple Developer Program (push, widgetit omalla laitteella pysyvästi, TestFlight) | 99 $/v |
| 5 | Tietosuojaseloste, App Store -tiedot | 0 € |

## Avainlukko

Sivu toimii nyt vain osoitteella `?k=<avain>`. Kun sovellus avataan muille
käyttäjille, lukko poistetaan (`index.html`, `KEY_HASH`).
