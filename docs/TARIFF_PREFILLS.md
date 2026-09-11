# Dated tariff prefills

## Verified September 2026 example

The catalogue now includes **Luminus Dynamic Online, Flanders, September 2026**, checked on 7 September 2026 against the [official tariff card](https://www.luminus.be/api-next/get-pricelist/?documentSlug=dynamic&energyType=electricity&language=nl&tabValue=Flanders). The document's SHA256 is `c51fb49b7f1a40416586eece49588db8fb63c6ac4cd21e7cbb614bf3d3bb5a54`. The live URL can change its document; this hash identifies the retrieved version. Only extracted tariff facts are bundled, not the full PDF.

The prefill appears only for the matching supplier, plan, region and contract month. It requires the customer's grid operator and confirmation of eligibility: a communicating digital meter with SMR3, no exclusive-night meter, and annual consumption below 50 MWh. Luminus's template is now restricted to Flanders following the explicit eligibility conditions in this card. Other regions retain custom-contract entry.

The card gives buying energy in cents/kWh, excluding VAT: `0.1019 × wholesale EUR/MWh + 1.9591`. Conversion to our EUR/kWh convention, including 6% buying VAT, gives multiplier `1.08014` and energy adder `0.02076646`. Add the card's VAT-inclusive green/WKK charges (`0.0117 + 0.0039 EUR/kWh`), excise (`0.04876 EUR/kWh`) and selected normal network import charge. Eight Flemish operators are listed in the catalogue. Export uses multiplier `1.019` and adder `-0.012737 EUR/kWh`, with 0% VAT for the described household export arrangement. Both sides settle hourly.

For Fluvius Antwerpen, the network component is `0.0535 EUR/kWh`; the resulting buying adder is `0.13862646 EUR/kWh`. At a wholesale price of EUR 100/MWh, buying is EUR 0.24664046/kWh and export is EUR 0.089163/kWh. This conversion is a regression fixture.

The EUR 75 annual supplier fee, fixed charges, capacity billing and conditional cashback are excluded from daily estimates. This is not a complete annual bill or supplier-comparison service. The actual customer's tariff card and eligibility still take precedence.

## Expiry and provenance

The network/tax snapshot is conservatively valid only through 30 September 2026. This does not mean the customer's energy contract expires that day. The UI stops offering expired prefills, and the backend rejects a request beyond its `tariff.rate_valid_until` before fetching prices or running the solver. The saved `rate_source` includes card ID, grid operator and document hash. The field records provenance supplied by the client; it is not server attestation of the customer's contract.

Manual edits are labelled as user inputs. Editing the buying adder removes the old snapshot validity because the user has supplied a replacement value; unrelated edits retain the expiry guard. A future catalogue refresh must check the actual document date and formula, not just download whatever is now behind the same URL and attach an old label.

Other suppliers and contract versions still use verified interval templates where available and user-supplied rates. No tariff is guessed from supplier name or region alone.

## Low-input price exploration

Selecting Belgium directly opens published wholesale prices, with today/tomorrow choices and an interactive quarter-hour graph and duration/availability-based charging recommendations. No supplier, home equipment or tariff entry is required. Users can inspect cheap wholesale periods and then choose to personalise a home plan, selecting their Belgian region only at that point. The view explicitly distinguishes wholesale from retail prices and cautions that fixed/time-band contracts can have different cheap times. It does not generate a household cost or savings claim from wholesale data alone.

Personalisation reuses saved equipment, priority and compatible contract details from this browser. Region changes do not reuse an old region's tariff. The exact Luminus prefill replaces manual formula entry with grid-operator selection. Contract confirmation is still required.
