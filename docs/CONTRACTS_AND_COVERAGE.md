# Location, suppliers and contract coverage

Checked 6 September 2026. The landing page is `/`; the planner is `/planner`. Old `/?plan=…` browser links redirect to the planner.

## Geography

The landing page projects geographic coordinates onto a 3D hollow sphere using a local canvas renderer. It opens focused on Europe, supports capped drag rotation and zoom, and animates into Belgium and its regions. Countries highlight yellow and lift on hover. Longitude is capped at -2 to 26 degrees, latitude at 46 to 61 degrees; reset restores the starting view. Country and region polygons are clickable; an expandable location select supports keyboards and assistive technology. Arrow keys rotate the focused map. Reduced-motion preferences disable the zoom animation. No third-party map requests, analytics or graphics libraries run in the visitor's browser.

Green means **published wholesale-price coverage**, not complete retail-bill coverage. Belgium is the only supported country. Flanders, Wallonia and Brussels share the Belgian wholesale bidding zone. Their supplier availability, distribution charges, taxes, meter regimes and export eligibility still require regional/customer-specific treatment. Region alone cannot determine the customer's DSO or complete bill.

Map data, bundled locally:

- European country subset: Natural Earth 1:110m admin-0, [maintainer GeoJSON](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_admin_0_countries.geojson), [public domain terms](https://www.naturalearthdata.com/about/terms-of-use/). Only name, continent and geometry retained. Coarse outlines are for navigation, not cadastral use.
- Belgian regions: [geoBoundaries gbOpen BEL ADM1](https://www.geoboundaries.org/api/current/gbOpen/BEL/ADM1/), boundary ID `BEL-ADM1-27649430`, Eurostat / European Commission, represented year 2022, simplified geometry. CC BY 4.0. Names mapped to the product's three region IDs. Source boundaries remain unmodified; rendering is an orthographic projection. Attribution appears in the page footer.

## Supplier directory versus a verified tariff

`elecmarket/static/suppliers.json` is a dated directory and a small billing-interval template catalogue. It is deliberately explicit about its scope:

| Region   | Directory entries | Official source                                                                                                                                                                                    | Meaning                                                                                             |
| -------- | ----------------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Flanders |                38 | [Vlaamse Nutsregulator electricity licences](https://www.vlaamsenutsregulator.be/elektriciteit-en-aardgas/energiecontracten-en-leveranciers/overzicht-energieleveranciers-met-leveringsvergunning) | All electricity licence holders on the retrieved list; includes businesses without household offers |
| Wallonia |                14 | [CWaPE residential directory](https://www.cwape.be/node/163)                                                                                                                                       | Residential list, including entries with availability caveats                                       |
| Brussels |                 7 | [BRUGEL residential directory](https://brugel.brussels/themes/les-acteurs-du-marche-10/liste-des-fournisseurs-28)                                                                                  | Residential list; Eneco is listed for existing customers only                                       |

These counts are regional entries, not distinct suppliers or available offers. Names are normalised for display. The UI links to the regulator's directory and official comparison service. A custom-contract option covers an unlisted supplier or legacy plan. Directory membership must never be presented as a guaranteed offer or a supplier integration.

Verified billing-interval templates:

- [ENGIE Dynamic](https://www.engie.be/nl/dynamic-pricing/): contracts through September 2025 use an hourly basis; contracts from October 2025 use a quarter-hour basis. The selected template must match the customer's actual contract version.
- [Luminus Dynamic Online](https://www.luminus.be/nl/prive/energietarieven/dynamic/): the supplier describes hourly billing. This differs from the native quarter-hour wholesale curve. Confirm separately if the customer's export contract uses a different interval.

**One dated tariff prefill is now available:** Luminus Dynamic Online, September 2026, Flanders, with eight grid operators. See [prefill provenance and expiry](TARIFF_PREFILLS.md). Other templates contain billing-interval information only. The customer selects a compatible plan and contract month. Verified values are filled when the exact tariff is covered; other rates require their own contract. They confirm the values before completing onboarding. Those values and settlement intervals are persisted in plan inputs. This covers configurable formulas across suppliers; it is not automated ingestion of every supplier's current and legacy tariff cards.

For full commercial coverage, build a versioned tariff ledger keyed by supplier, product, region/DSO, meter regime, effective dates and contract cohort. Obtain supplier feeds or licensed tariff documents, store their hashes and provenance, review formula changes, and reconcile representative bills before marking any version verified. Refresh the regulator directory separately from the tariff ledger. Do not silently apply a newly advertised rate to an older contract. Unknown/expired versions must request the customer's tariff card rather than inherit another supplier's formula.

## Billing intervals

The optimizer always makes quarter-hour decisions. `tariff.import_interval_minutes` and `tariff.export_interval_minutes` independently select 15 or 60 minutes. Hourly contracts use the arithmetic mean of the four published quarter-hour prices in that UTC hour, repeated into its four device intervals, then apply the supplier multiplier and adder. Both occurrences of the autumn local clock hour are distinct. No incomplete hour is filled with guesses.

Fixed rates bypass the market feed when both buying and export are fixed. A monthly/quarterly variable contract can be entered as the applicable constant rate for the selected day; an unknown future index remains an estimate. Time-band contracts require imported interval prices and are explicitly excluded from guided setup rather than being treated as a single fixed rate.

The lowest-price-hour card finds the minimum average adjusted buying price across every continuous four-interval window. It assumes a constant load over that hour; it does not replace the full constrained battery/EV/solar plan or claim realised savings.

## Household inputs

Onboarding asks for location, home versus surplus-export use, supplier, plan, contract month, price mechanism, billing interval, buying/export formula, solar/battery/EV ownership and priority. It asks for explicit rates instead of preselecting an unverified supplier quote.

The planner then exposes daily consumption, grid limits, solar kWp, battery model and operating envelope, EV energy and availability, wear, and optional marginal peak charges. Unselected equipment stays disabled. Profiles are clearly illustrative until customer forecasts are imported. Browser-local preferences are convenience settings, not an authenticated customer account.

The business selection is an explanation of a separate future product, not a working trading terminal. See [business model design](BUSINESS_MODEL.md).
