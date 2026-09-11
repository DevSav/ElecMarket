# A free-first energy platform

## Product ladder

| Audience | Useful outcome | Current status |
| --- | --- | --- |
| Household, free | Published prices, interactive chart, cheapest contiguous available charging window | Implemented for 15 European countries with partial zone coverage; wholesale timing, no bill estimate |
| Personalised household | Reviewed contract upload, solar/EV/battery coordination, measured savings and eventual automation | Manual detailed planner preview exists; upload, automation and paid offering are planned; pricing undecided |
| Business | Site and meter portfolios, demand constraints, contract reconciliation, operational schedules | Discovery/design stage |
| Trading / aggregator | Probabilistic forecasts, pre-auction bidding, imbalance exposure and risk-constrained optimisation | Research/design stage; no execution or ML trading service |

Keep the free result genuinely useful without an account or supplier coefficients. Constant positive affine tariff transformations preserve timing order for steady consumption. Billing aggregation, time bands and storage/export economics can change decisions. Do not label wholesale differences as household savings.

## What should make this successful

Focus acquisition on Belgian dynamic-tariff households with flexible demand. Validate weekly return use, recommendation follow-through and device compatibility before expanding geographically. The paid value hypothesis is reduced effort and demonstrable savings through reliable automation, not hiding the same price chart behind a paywall. Test willingness to pay before setting a price.

Build trust with published-source provenance, explicit missing-data states, contract versioning and reconciliation to actual bills. Establish consented meter/device integrations and measured baselines before making savings claims. Treat supplier coverage, active household offers and verified tariff formulas as different things.

Use known prices directly; ML is unnecessary for tomorrow once prices are published. Prioritise physical optimisation and accurate load/PV forecasts. For trading, evaluate probabilistic forecasts out of sample together with fees, imbalance costs and downside risk. A household exporting through its supplier does not need to place exchange bids. See BUSINESS_MODEL.md for the separate trading design.

## Design direction

Inspiration: [Apple's product hierarchy](https://www.apple.com/watch/) and [environment storytelling](https://www.apple.com/environment/). Adapt the principles of generous spacing, clear typographic hierarchy, rounded quiet surfaces and progressive disclosure; retain ElecMarket's own green palette, European map and original graphics. No Apple assets or product copy are reused.

Implemented interactions include capped Europe rotation, green raised country hover, country zoom with neighbours, locked selection and bidding-area controls, price-point hover/tap/keyboard exploration, adjustable duration/availability and subtle result entrance animations. Reduced-motion preferences disable animation. The quarter-hour chart preserves negative values, labels units and zero, highlights the chosen window and offers a full text table. The free timing engine uses elapsed UTC duration across DST and Brussels local availability, excluding already-started intervals. Windows remain within the selected delivery day; multi-day availability is future work.

Commercial release still requires authenticated account/storage design, privacy operations, monitored data-provider reliability, production tariff coverage and real household validation. The current application remains an advisory pilot, not unattended hardware control.
