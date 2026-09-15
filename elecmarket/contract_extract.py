"""Conservative contract text extraction for user-reviewed tariff drafts."""
from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
import io
import re
import unicodedata


MAX_TEXT_CHARS = 80_000


class ContractExtractionError(ValueError):
    """Raised when a contract file cannot be safely extracted."""


@dataclass(frozen=True)
class ExtractedField:
    value: str
    confidence: str
    evidence: str


def extract_pdf_text(content: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError as exc:
        raise ContractExtractionError(
            "PDF extraction needs the pypdf package. Reinstall project dependencies and retry.",
        ) from exc

    try:
        reader = PdfReader(stream=io.BytesIO(content))
        if reader.is_encrypted:
            raise ContractExtractionError("This PDF is password-protected. Export an unlocked tariff card before uploading.")
        page_count = len(reader.pages)
    except ContractExtractionError:
        raise
    except Exception as exc:  # pypdf raises several parser-specific exceptions.
        raise ContractExtractionError("This PDF could not be read.") from exc

    if page_count > 8:
        raise ContractExtractionError("Upload only the tariff card or relevant contract pages, up to 8 pages.")

    pages: list[str] = []
    try:
        for page in reader.pages:
            text = page.extract_text() or ""
            pages.append(text)
            if sum(len(p) for p in pages) > MAX_TEXT_CHARS:
                raise ContractExtractionError("The contract contains too much text. Upload just the relevant tariff pages.")
    except ContractExtractionError:
        raise
    except Exception as exc:
        raise ContractExtractionError("One of the PDF pages could not be read. Try exporting a new copy.") from exc
    text = "\n".join(pages)
    if not text.strip():
        raise ContractExtractionError(
            "No selectable text was found. Use assisted extraction for a scan, or upload a text PDF.",
        )
    return text[:MAX_TEXT_CHARS]


def extract_plain_text(content: bytes) -> str:
    for encoding in ("utf-8", "cp1252", "latin-1"):
        try:
            text = content.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ContractExtractionError("This document text could not be decoded.")
    text = text.strip()
    if not text:
        raise ContractExtractionError("No readable text was found.")
    return text[:MAX_TEXT_CHARS]


def parse_contract_text(text: str) -> dict:
    # Keep line boundaries: rates on import/export rows must never bleed together.
    text = text.replace("\u00a0", " ")
    text = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))
    normalized = re.sub(r"[^\S\n]+", " ", text)
    warnings = []
    fields: dict[str, ExtractedField] = {}

    _line_field(fields, text, "supplier", r"(?:supplier|leverancier|fournisseur|fornitore|provider|anbieter|lieferant|comercializadora|fornecedor)")
    _line_field(fields, text, "plan_name", r"(?:plan|product|tariff|tarif|tariffa|contract|produkt|vertragsname)")
    month_match = _first_match(text, [
        r"\b(?:start|effective|from|valid from|contract start)\s*[:\-]?\s*(20\d{2})[-/. ](0?[1-9]|1[0-2])",
        r"\b(20\d{2})[-/. ](0?[1-9]|1[0-2])\b",
    ])
    if month_match:
        fields["contract_month"] = ExtractedField(_month_value(month_match), "medium", _evidence(normalized, month_match))

    lower = normalized.lower()
    dynamic_words = ("day-ahead", "spot", "dynamic", "dynamisch", "dynamique", "dinamico")
    if any(word in lower for word in dynamic_words):
        fields["buy_kind"] = ExtractedField("dynamic", "medium", _keyword_evidence(normalized, dynamic_words))
    elif any(word in lower for word in ("variable", "variabel", "indexed", "indexe", "variabile")):
        warnings.append("Variable or indexed pricing does not necessarily track day-ahead prices. Confirm the applicable daily rate or index formula manually.")
    elif any(word in lower for word in ("fixed", "constant", "vast", "fixe", "fisso", "festpreis", "fijo", "fixo")):
        fields["buy_kind"] = ExtractedField("fixed", "low", _keyword_evidence(normalized, ("fixed", "vast", "fixe", "fisso", "festpreis", "fijo", "fixo")))

    interval = _first_match(normalized, [r"\b(15|30|60)\s*(?:min|minutes|minute)", r"\bquarter-hour\b", r"\b(?:hourly|horaire|uurtarief|stundlich|orario)\b"])
    if interval:
        raw = interval.group(0).lower()
        value = "15" if "quarter" in raw else "60" if not re.search(r"\d", raw) else interval.group(1)
        if value in {"15", "60"}:
            fields["buy_interval"] = ExtractedField(value, "medium", _evidence(normalized, interval))

    multiplier = _first_match(normalized, [
        r"(?:multiplier|coefficient|factor|coef(?:ficient)?)\s*[:=]?\s*([0-9]+(?:[,.][0-9]+)?)",
        r"(?:spot|belpex|market|day-ahead)[^.;]{0,40}[x×*]\s*([0-9]+(?:[,.][0-9]+)?)",
    ])
    if multiplier:
        fields["buy_multiplier"] = ExtractedField(_decimal_string(multiplier.group(1)), "medium", _evidence(normalized, multiplier))

    import_rate = _rate_match(normalized, ("import", "buy", "purchase", "consumption", "afname", "prelevement", "prelievo", "consommation", "verbrauch", "bezug", "consumo"))
    if import_rate:
        fields["buy_rate"] = ExtractedField(import_rate[0], import_rate[2], import_rate[1])

    export_rate = _rate_match(normalized, ("export", "injection", "injectie", "sell", "feed-in", "teruglever", "iniezione", "einspeisung", "excedentes", "injecao"))
    if export_rate and not any(k in export_rate[1].lower() for k in ("spot", "belpex", "day-ahead", "epex")):
        fields["sell_rate"] = ExtractedField(export_rate[0], export_rate[2], export_rate[1])
        fields["sell_kind"] = ExtractedField("fixed", "low", export_rate[1])

    return {
        "fields": {k: field.__dict__ for k, field in fields.items()},
        "summary": _summary(fields),
        "warnings": warnings + ["Confirm whether the extracted energy rate includes taxes and network charges. Missing charges are not inferred."],
        "snippets": _snippets(normalized),
    }


def _first_match(text: str, patterns: list[str]) -> re.Match[str] | None:
    for pattern in patterns:
        match = re.search(pattern, text, flags=re.IGNORECASE)
        if match:
            return match
    return None


def _clean_value(value: str) -> str:
    return re.sub(r"\s+", " ", value).strip(" .:-")


def _line_field(fields: dict[str, ExtractedField], text: str, key: str, label_pattern: str) -> None:
    pattern = re.compile(rf"^\s*{label_pattern}\s*[:\-]\s*(.+?)\s*$", flags=re.IGNORECASE)
    for line in text.splitlines():
        match = pattern.search(line)
        if match:
            value = _clean_value(match.group(1))
            if value:
                fields[key] = ExtractedField(value, "medium", line.strip())
            return


def _month_value(match: re.Match[str]) -> str:
    year, month = match.group(1), match.group(2)
    return f"{year}-{int(month):02d}"


def _decimal_string(raw: str) -> str:
    return str(Decimal(raw.replace(",", ".")).normalize())


def _rate_match(text: str, labels: tuple[str, ...]) -> tuple[str, str, str] | None:
    label = "|".join(re.escape(v) for v in labels)
    patterns = [
        rf"(?:{label})[^;\n]{{0,80}}?([+-]?\d+(?:[,.]\d+)?)\s*(cents?|ct|eurocent|€/kwh|eur/kwh|euro/kwh)",
        rf"([+-]?\d+(?:[,.]\d+)?)\s*(cents?|ct|eurocent|€/kwh|eur/kwh|euro/kwh)[^;\n]{{0,80}}(?:{label})",
    ]
    match = _first_match(text, patterns)
    if not match:
        return None
    try:
        value = Decimal(match.group(1).replace(",", "."))
    except (InvalidOperation, IndexError):
        return None
    unit = match.group(2).lower()
    if unit in {"cent", "cents", "ct", "eurocent"}:
        value = value / Decimal("100")
    return (format(value, "f"), match.group(0).strip(), "medium")


def _evidence(text: str, match: re.Match[str]) -> str:
    start = max(0, match.start() - 70)
    end = min(len(text), match.end() + 70)
    return text[start:end].strip()


def _keyword_evidence(text: str, keywords: tuple[str, ...]) -> str:
    lower = text.lower()
    positions = [lower.find(k.lower()) for k in keywords if lower.find(k.lower()) >= 0]
    if not positions:
        return ""
    pos = min(positions)
    return text[max(0, pos - 70):min(len(text), pos + 100)].strip()


def _snippets(text: str) -> list[str]:
    words = ("tariff", "tarif", "tariffa", "import", "export", "dynamic", "spot", "kwh", "€/kwh", "eur/kwh")
    snippets: list[str] = []
    lower = text.lower()
    for word in words:
        pos = lower.find(word)
        if pos >= 0:
            snippet = text[max(0, pos - 90):min(len(text), pos + 180)].strip()
            if snippet not in snippets:
                snippets.append(snippet)
        if len(snippets) == 4:
            break
    return snippets


def _summary(fields: dict[str, ExtractedField]) -> str:
    if not fields:
        return "Text was extracted, but no tariff values were recognised confidently."
    return f"Found {len(fields)} possible contract field{'s' if len(fields) != 1 else ''}. Review every value before using it."
