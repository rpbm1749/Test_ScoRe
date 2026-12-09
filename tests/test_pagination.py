"""The pagination hint (score/env.py: pagination_notes), read from the API docs alone."""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from score.env import ApiCatalog, pagination_notes  # noqa: E402

CAT = ApiCatalog({
    "phone": {
        "search_contacts": {"parameters": [
            {"name": "access_token", "type": "string", "required": True},
            {"name": "query", "type": "string", "required": False, "default": ""},
            {"name": "page_index", "type": "integer", "required": False, "default": 0},
            {"name": "page_limit", "type": "integer", "required": False, "default": 5},
        ]},
        "login": {"parameters": [{"name": "username", "type": "string", "required": True}]},
    }
})


def test_single_full_page_gets_a_note():
    ns = {"contacts": [1, 2, 3, 4, 5]}
    note = pagination_notes("contacts = apis.phone.search_contacts(access_token=t)", CAT, ns)
    assert "phone.search_contacts returns results in pages (page_limit 5)" in note and "`contacts` holds 5 items" in note


def test_partial_page_or_proper_loop_or_unpaginated_api_gets_none():
    assert pagination_notes("c = apis.phone.search_contacts(access_token=t)", CAT, {"c": [1, 2]}) == ""
    loop = "out=[]\npage_index=0\nwhile True:\n    p = apis.phone.search_contacts(access_token=t, page_index=page_index)\n    if not p: break\n    out += p\n    page_index += 1"
    assert pagination_notes(loop, CAT, {"p": []}) == ""
    assert pagination_notes("tok = apis.phone.login(username='x')", CAT, {}) == ""


def test_printed_single_page_and_constant_index_in_loop():
    assert "fetched only one page" in pagination_notes("print(apis.phone.search_contacts(access_token=t))", CAT, {})
    code = "for q in ['a','b']:\n    r = apis.phone.search_contacts(access_token=t, query=q, page_index=0)"
    assert "fetched only one page" in pagination_notes(code, CAT, {"r": "x"})


def test_explicit_limit_is_respected():
    ns = {"c": list(range(10))}
    assert "page_limit 20" not in pagination_notes("c = apis.phone.search_contacts(access_token=t, page_limit=20)", CAT, ns)
    assert pagination_notes("c = apis.phone.search_contacts(access_token=t, page_limit=20)", CAT, ns) == ""
