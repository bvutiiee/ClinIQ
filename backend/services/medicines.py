"""CliniQ Medicine Repository
==========================
Fast, offline, verified medicine identity for prescription autocomplete.

DESIGN:
- Source of truth: `backend/data/medicines_in.json` (curated Indian formulary)
- Fast in-memory search: prefix + substring + fuzzy (Levenshtein via difflib)
- Repository pattern → swappable for RxNorm, CDSCO, or clinic formulary later
- NO LLM used for medicine identity (safety-critical)

Returned shape (stable API):
  { id, generic, brand, strength, form, route,
    aliases, common_indications, common_adult_dose,
    common_frequency, common_duration, food_instruction }
"""
from __future__ import annotations

import json
import logging
from difflib import SequenceMatcher
from pathlib import Path
from typing import List, Optional

log = logging.getLogger(__name__)

_DATA_PATH = Path(__file__).parent.parent / "data" / "medicines_in.json"

# Loaded once at module import — for a ~1000-entry list this is < 1MB in RAM.
_MEDS: List[dict] = []
_INDEX: List[dict] = []  # flattened search entries (one per brand + generic)


def _load() -> None:
    """Load and flatten the medicine data for fast search."""
    global _MEDS, _INDEX
    if _MEDS:
        return
    try:
        with open(_DATA_PATH, "r", encoding="utf-8") as f:
            _MEDS = json.load(f)
    except FileNotFoundError:
        log.warning("medicines_in.json not found at %s — empty repo", _DATA_PATH)
        _MEDS = []
        _INDEX = []
        return
    # Build search index: one entry per (brand + generic) with lowered keys
    idx: List[dict] = []
    for m in _MEDS:
        generic = (m.get("generic") or "").strip()
        strength = (m.get("strength") or "").strip()
        form = (m.get("form") or "").strip()
        base = {
            "id": m["id"],
            "generic": generic,
            "strength": strength,
            "form": form,
            "route": m.get("route") or "Oral",
            "aliases": m.get("aliases") or [],
            "common_indications": m.get("common_indications") or [],
            "common_adult_dose": m.get("common_adult_dose"),
            "common_frequency": m.get("common_frequency"),
            "common_duration": m.get("common_duration"),
            "food_instruction": m.get("food_instruction"),
        }
        brands = m.get("brand_names") or []
        # Add one entry per brand
        for b in brands:
            entry = dict(base)
            entry["brand"] = b
            entry["display"] = f"{b} ({generic} {strength} {form})".strip()
            entry["_search"] = " ".join([b, generic, strength] + entry["aliases"]).lower()
            idx.append(entry)
        # Also add a generic-only entry (so "Paracetamol" matches even without brand)
        entry = dict(base)
        entry["brand"] = None
        entry["display"] = f"{generic} {strength} {form}".strip()
        entry["_search"] = " ".join([generic, strength] + entry["aliases"]).lower()
        idx.append(entry)
    _INDEX = idx
    log.info("medicine repo loaded: %d meds, %d indexed entries", len(_MEDS), len(_INDEX))


def _score(query: str, entry: dict) -> float:
    """Higher = better match. Combines prefix, substring, and fuzzy signals."""
    q = query.lower().strip()
    hay = entry["_search"]
    if not q or not hay:
        return 0.0
    score = 0.0
    # Exact prefix on brand or generic → best
    if entry.get("brand") and entry["brand"].lower().startswith(q):
        score += 100
    if entry["generic"].lower().startswith(q):
        score += 80
    for al in entry["aliases"]:
        if al.lower().startswith(q):
            score += 50
            break
    # Substring anywhere
    if q in hay:
        score += 30
    # Fuzzy ratio (0..1) — catches typos like "Silacar" → "Silacare"
    ratio = SequenceMatcher(None, q, hay[: len(q) * 2 or 20]).ratio()
    score += 20 * ratio
    return score


def search(query: str, limit: int = 12, context_tokens: Optional[List[str]] = None) -> List[dict]:
    """Fast medicine search.

    Args:
        query: user's typed text (min 1 char)
        limit: max results
        context_tokens: optional lowercased tokens from current consultation
            (symptoms, diagnosis) — used for a small ranking boost only.
            Medicine identity is NEVER inferred from context.

    Returns:
        List of medicine dicts (sorted by relevance, deduped by id+brand).
    """
    _load()
    if not query or len(query.strip()) < 1:
        return []
    q = query.strip()
    scored = []
    ctx = set((context_tokens or []))
    for entry in _INDEX:
        s = _score(q, entry)
        if s <= 0:
            continue
        # Context boost: +10 if any indication overlaps with symptom tokens
        if ctx:
            inds = {(i or "").lower() for i in entry.get("common_indications", [])}
            if inds & ctx:
                s += 15
        scored.append((s, entry))
    scored.sort(key=lambda x: -x[0])
    # Dedupe: prefer branded entry over generic-only for same drug
    seen = set()
    out = []
    for s, entry in scored:
        key = (entry["id"], entry.get("brand") or "")
        if key in seen:
            continue
        seen.add(key)
        # Strip internal fields
        e = {k: v for k, v in entry.items() if not k.startswith("_")}
        e["match_score"] = round(s, 1)
        out.append(e)
        if len(out) >= limit:
            break
    return out


def get_by_id(med_id: str) -> Optional[dict]:
    """Return raw medicine record (with all brands) by id."""
    _load()
    for m in _MEDS:
        if m.get("id") == med_id:
            return dict(m)
    return None


def all_meds() -> List[dict]:
    """For admin listing / debugging."""
    _load()
    return list(_MEDS)
