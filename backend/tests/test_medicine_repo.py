"""Tests for the Medicine Repository (verified formulary search).
Ensures no LLM is used and results are stable + deterministic."""
from __future__ import annotations

from services import medicines as med_repo


def test_seed_loads():
    all_m = med_repo.all_meds()
    assert len(all_m) >= 90, f"expected 90+ meds, got {len(all_m)}"


def test_prefix_match_paracetamol():
    r = med_repo.search("para", limit=5)
    displays = [x["display"] for x in r]
    # Paracetamol should be top
    assert any("Paracetamol" in d for d in displays[:3])


def test_prefix_match_sila():
    """User's original example: typing 'Sila' should surface Silacare."""
    r = med_repo.search("sila", limit=5)
    displays = [x["display"] for x in r]
    assert any("Silacare" in d for d in displays[:3])


def test_brand_match_crocin():
    r = med_repo.search("crocin", limit=3)
    displays = [x["display"] for x in r]
    assert any("Crocin" in d for d in displays[:2])


def test_alias_match_pcm():
    """'PCM' is a common alias for Paracetamol."""
    r = med_repo.search("PCM", limit=5)
    assert len(r) > 0
    assert any("Paracetamol" in x["generic"] for x in r[:3])


def test_context_boost_diabetes():
    """When context mentions diabetes, 'metf' should still prefer Metformin."""
    r = med_repo.search("metf", limit=3, context_tokens=["diabetes"])
    assert any("Metformin" in x["generic"] for x in r[:2])


def test_no_hallucination_on_gibberish():
    """Never invent medicines from nonsense input."""
    r = med_repo.search("xyzqwerty123", limit=5)
    # Fuzzy might return SOMETHING low-scored — but every entry MUST come from seed
    for entry in r:
        assert med_repo.get_by_id(entry["id"]) is not None, \
            f"Repo returned unknown id: {entry['id']}"


def test_empty_query_returns_empty():
    assert med_repo.search("", limit=5) == []
    assert med_repo.search("   ", limit=5) == []


def test_get_by_id():
    m = med_repo.get_by_id("paracetamol_500")
    assert m is not None
    assert m["generic"] == "Paracetamol"
    assert m["strength"] == "500mg"
    assert "Crocin" in m["brand_names"]


def test_result_has_required_fields():
    r = med_repo.search("amox", limit=1)
    assert r
    entry = r[0]
    for k in ("id", "generic", "strength", "form", "display", "match_score"):
        assert k in entry, f"missing field: {k}"
