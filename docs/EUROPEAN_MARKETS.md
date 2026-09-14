# European wholesale coverage

Checked 14 September 2026 against the [ENTSO-E Transparency Platform legal/open-data notice](https://transparencyplatform.zendesk.com/hc/en-us/articles/40921911218961-Legal-Terms-and-Conditions), A44 day-ahead-price API, and bidding-zone EIC mappings. All connected zones use direct ENTSO-E requests with `ENTSOE_SECURITY_TOKEN` loaded from local `.env`. Historical DE-AT-LU is intentionally excluded.

| Country | Connected bidding zone(s) | Native price interval | Coverage |
| --- | --- | --- | --- |
| Austria | AT | 15 minutes | Whole zone |
| Belgium | BE | 15 minutes | Whole country; no regional wholesale selection |
| Switzerland | CH | 60 minutes | Whole zone |
| Czechia | CZ | 15 minutes | Whole zone |
| Germany | DE-LU | 15 minutes | Shared with Luxembourg |
| Luxembourg | DE-LU | 15 minutes | Shared with Germany |
| France | FR | 15 minutes | Wholesale bidding zone; not separate island systems |
| Hungary | HU | 15 minutes | Whole zone |
| Netherlands | NL | 15 minutes | Whole zone |
| Poland | PL | 15 minutes | Whole zone |
| Slovenia | SI | 15 minutes | Whole zone |
| Denmark | DK1, DK2 | 15 minutes | West / East |
| Norway | NO1, NO2, NO3, NO4, NO5 | 15 minutes | Full bidding-zone set |
| Sweden | SE1, SE2, SE3, SE4 | 15 minutes | Full bidding-zone set |
| Italy | IT-North, IT-Centre-North, IT-Centre-South, IT-South, IT-Calabria, IT-Sicily, IT-Sardinia | 15 minutes | Current zonal set |
| Bulgaria | BG | 15 minutes | Whole zone |
| Croatia | HR | 15 minutes | Whole zone |
| Cyprus | CY | Not observed | Configured; API returned no matching A44 data on 14 September |
| Estonia | EE | 15 minutes | Whole zone |
| Finland | FI | 15 minutes | Whole zone |
| Greece | GR | 15 minutes | Whole zone |
| Ireland | IE(SEM) | 60 minutes observed | Single electricity market zone |
| Latvia | LV | 15 minutes | Whole zone |
| Lithuania | LT | 15 minutes | Whole zone |
| Malta | MT | Not observed | Configured; API returned no matching A44 data on 14 September |
| Portugal | PT | 15 minutes | Whole zone |
| Romania | RO | 15 minutes | Whole zone |
| Slovakia | SK | 15 minutes | Whole zone |
| Spain | ES | 15 minutes | Whole zone |

The catalogue is the backend allowlist: unknown, disconnected and historical zone codes return 422 before any upstream request. A connected zone can still be temporarily unavailable or unpublished; the complete-day gate remains mandatory.

## Geography and interaction

Select a country once. A single-zone country opens its price view immediately; multi-zone countries require a bidding-area choice. The camera remains near the chosen country with neighbouring countries visible. Dragging, keyboard movement and zoom have country-specific limits. Another visible connected country can be selected directly; Back to Europe returns to the full selection. Recenter preserves the current country. Named zone buttons provide an accessible alternative to the markers.

Map markers are approximate area locations, not boundary polygons or address-to-zone geocoding. Confirm the zone using the customer's contract or operator information. The map uses the existing Natural Earth country outlines; the unused Belgian administrative-region asset has been removed. Denmark, Norway and Sweden zone structure follows [Nord Pool's bidding-area explanation](https://www.nordpoolgroup.com/en/the-power-market/Bidding-areas/) and [Nordic publication area codes](https://publicationtool.jao.eu/nordic/Nordic_PublicationHandbook). Italy's seven-zone structure follows [Terna](https://lightbox.terna.it/en/insight/new-electricity-market-zones).

Italy's northern zonal price is not the national **PUN Index GME**, which is a separate reference index. The Italian view explicitly says so; no PUN-linked retail savings are inferred from a zonal curve. [GME index documentation](https://gme.mercatoelettrico.org/en-us/Home/Publications/Indexes-GME/PUNIndexGme).

## Data and household scope

`GET /api/markets` supplies the same catalogue used by the backend allowlist. `GET /api/prices?date=YYYY-MM-DD&zone=CODE` supplies the selected curve. Unknown, disconnected and historical zone codes return 422 without fetching. Cached curves are keyed by provider, zone and date, while upstream 429 cooldowns are tracked for ENTSO-E. The UI retries a rate-limited request after its cooldown only while that selection remains current.

Display/scheduling intervals remain 15 minutes. For CH and IE in the live check, each published hourly value is held constant over four quarters, with native-resolution labels and native interval counts; these are not independently published quarter-hour prices. Missing native hours remain missing. Market dates use the CET/CEST publication day, independently of the local display timezone. Actual UTC timestamps and DST boundaries are preserved; the interface shows the delivery period in local time. Native resolution is read from each XML Period. Snapshot identity includes the bidding zone and native resolution.

Only the optional detailed Belgian household planner asks for administrative region, supplier, contract and equipment. Other countries receive free wholesale timing advice, without Belgian taxes, supplier formulas or household cost claims. Known prices need no ML forecast.
