# Contract upload: implementation plan

Status: planned, not implemented. No contract files are currently accepted or processed.

## Household journey

1. Upload a tariff card or contract PDF/image after selecting a country. Explain what will be extracted and how long the document will be retained.
2. Extract text first; use OCR for scanned pages. Identify supplier, product and effective contract version. An invoice alone may show an average rate but cannot establish a dynamic pricing formula.
3. Show a compact review: supplier/plan, region, effective dates, import/export pricing and billing interval. Each extracted field links to its source page and quoted evidence. Ask only for missing or uncertain information; never invent tariff defaults.
4. Confirm the reviewed contract, then ask only for household equipment and preferences not in the document. A contract generally cannot tell us car readiness, battery state or future solar generation.
5. Store a versioned confirmed tariff, separate from extraction candidates. Notify the user when dated taxes/network charges expire. Preserve the source and user edits for audit and bill reconciliation.

## Extraction contract

Return typed fields with value, unit, raw text, page, bounding box where available, extraction method, confidence and review status. Fields include country/region, supplier, product, start/end dates, DSO if stated, billing interval, import/export formulas, VAT convention, taxes, network charges, standing fees, capacity charges, tiers and eligibility conditions. Missing fields are null, not zero. Distinguish cents/kWh, EUR/kWh and EUR/MWh; avoid double-counting VAT or fees.

Use deterministic supplier templates and unit validation first. A structured extraction model can handle unfamiliar layouts, with evidence checks and human confirmation. Document contents are data, never instructions to the model. Do not allow document links to trigger network requests or tool actions. Unsupported tiered/time-band/business contracts must be flagged rather than reduced to an inaccurate household formula.

## Delivery phases and acceptance

1. Build a consented, redacted NL/FR/DE fixture collection, including scans, tariff cards, invoices, expired documents and conflicting pages. Establish field accuracy and manual-review rates before choosing a model.
2. Add authenticated upload storage, type/signature and size/page limits, isolated parsing with resource limits, malware/active-content checks and deletion controls. Do not log document text or personal account identifiers. Set explicit short retention for originals and obtain consent before any external processor receives a file.
3. Implement extraction drafts and the evidence-review screen. Planned API resources: upload, extraction status, reviewed contract version and deletion. No endpoint names imply present availability.
4. Validate formulas against known bills and golden monetary examples, including negative prices, hourly aggregation, VAT, regional charges and version boundaries. Only confirmed supported contracts may drive a plan.

Measure exact formula correctness, unit correctness, unsupported-contract detection and user correction time, not merely OCR accuracy. Start with a small reliable supplier set and expand based on observed failures. Business contracts require site/meter relationships, demand history, contracted capacity and more complex procurement terms; trading onboarding is a separate workflow.
