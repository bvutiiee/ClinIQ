"""Tests for speaker-attributed clinical facts."""
from services.clinical_ai import _sanitize_attribution, _apply_attribution_defaults, VALID_ATTR_ROLES


def test_all_valid_roles_recognized():
    for role in VALID_ATTR_ROLES:
        r = _sanitize_attribution({"role": role, "label": "X"})
        assert r["role"] == role


def test_invalid_role_coerced_to_unknown():
    r = _sanitize_attribution({"role": "martian", "label": "Alien"})
    assert r["role"] == "unknown"
    assert r["label"] == "Alien"


def test_none_attribution_defaults_to_unknown():
    r = _sanitize_attribution(None)
    assert r == {"role": "unknown", "label": "Unknown", "quote": None}


def test_quote_truncated_to_200_chars():
    long_q = "x" * 500
    r = _sanitize_attribution({"role": "patient", "label": "P", "quote": long_q})
    assert len(r["quote"]) == 200


def test_string_allergies_get_coerced_with_attribution():
    d = {"symptoms": [], "prescribed_meds": [], "potential_concerns": [],
         "allergies": ["Penicillin", "Sulfa"]}
    r = _apply_attribution_defaults(d)
    assert len(r["allergies"]) == 2
    assert r["allergies"][0]["name"] == "Penicillin"
    assert r["allergies"][0]["attributed_to"]["role"] == "unknown"


def test_family_attribution_preserves_label_and_quote():
    d = {"symptoms": [{
        "name": "Sleep loss", "onset": "3 nights",
        "attributed_to": {"role": "family", "label": "Daughter",
                          "quote": "raat ko woh do baar utthin"},
    }], "prescribed_meds": [], "potential_concerns": [], "allergies": []}
    r = _apply_attribution_defaults(d)
    a = r["symptoms"][0]["attributed_to"]
    assert a["role"] == "family"
    assert a["label"] == "Daughter"
    assert "raat ko" in a["quote"]


def test_all_four_fact_types_get_attribution_defaults():
    d = {
        "symptoms": [{"name": "S"}],
        "prescribed_meds": [{"name": "M"}],
        "potential_concerns": [{"title": "C", "detail": "d"}],
        "allergies": [{"name": "A"}],
    }
    r = _apply_attribution_defaults(d)
    for key in ("symptoms", "prescribed_meds", "potential_concerns", "allergies"):
        assert r[key][0]["attributed_to"]["role"] == "unknown"
