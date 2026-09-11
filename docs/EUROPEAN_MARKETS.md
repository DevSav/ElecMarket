# European wholesale coverage

Checked 11 September 2026 against the [Energy-Charts OpenAPI](https://api.energy-charts.info/openapi.json) and live delivery-day responses for 11 September. The following 15 current bidding zones are explicitly licensed **CC BY 4.0 from Bundesnetzagentur | SMARD.de** by the provider. All 15 live responses confirmed that license, EUR/MWh units and the native grid below. Historical DE-AT-LU is intentionally excluded.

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
| Norway | NO2 | 15 minutes | Partial; NO1, NO3, NO4, NO5 unavailable |
| Sweden | SE4 | 15 minutes | Partial; SE1, SE2, SE3 unavailable |
| Italy | IT-North | 15 minutes | Partial; other six zones unavailable |

Other areas of this provider are restricted to private/internal use. They are not requested or relabelled as commercially connected. Additional provider agreements or alternative reusable sources are needed to expand that coverage. A connected zone can still be temporarily unavailable or unpublished; the complete-day gate remains mandatory.

## Geography and interaction

Select a country once. A single-zone country opens its price view immediately; multi-zone countries require a bidding-area choice. The camera remains near the chosen country with neighbouring countries visible. Dragging, keyboard movement and zoom have country-specific limits. Neighbour clicks cannot switch country; Back to Europe returns to the full selection. Recenter preserves the current country. Named zone buttons provide an accessible alternative to the markers.

Map markers are approximate area locations, not boundary polygons or address-to-zone geocoding. Confirm the zone using the customer's contract or operator information. The map uses the existing Natural Earth country outlines; the unused Belgian administrative-region asset has been removed. Denmark, Norway and Sweden zone structure follows [Nord Pool's bidding-area explanation](https://www.nordpoolgroup.com/en/the-power-market/Bidding-areas/) and [Nordic publication area codes](https://publicationtool.jao.eu/nordic/Nordic_PublicationHandbook). Italy's seven-zone structure follows [Terna](https://lightbox.terna.it/en/insight/new-electricity-market-zones).

Italy's northern zonal price is not the national **PUN Index GME**, which is a separate reference index. The Italian view explicitly says so; no PUN-linked retail savings are inferred from a zonal curve. [GME index documentation](https://gme.mercatoelettrico.org/en-us/Home/Publications/Indexes-GME/PUNIndexGme).

## Data and household scope

`GET /api/markets` supplies the same catalogue used by the backend allowlist. `GET /api/prices?date=YYYY-MM-DD&zone=CODE` supplies the selected curve. Unknown, disconnected and historical zone codes return 422 without fetching. Cached curves are keyed by zone and date, while the 31-second upstream gate is shared across all zones. The UI retries a rate-limited request after its cooldown only while that selection remains current.

Display/scheduling intervals remain 15 minutes. For CH, each published hourly value is held constant over four quarters, with native-resolution labels and native interval counts; these are not independently published quarter-hour prices. Missing native hours remain missing. All dates are validated against the zone's local midnight-to-midnight UTC grid, including DST. Snapshot identity includes the bidding zone and native resolution.

Only the optional detailed Belgian household planner asks for administrative region, supplier, contract and equipment. Other countries receive free wholesale timing advice, without Belgian taxes, supplier formulas or household cost claims. Known prices need no ML forecast.
