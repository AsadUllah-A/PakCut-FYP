from app.services.caption_service import (
    _validate_grouped_roman_response,
    RomanUrduAlignmentError,
)

ok = {"groups": [
    {"text": "mera", "source_start": 0, "source_end": 0},
    {"text": "GPA 4.0", "source_start": 1, "source_end": 6},
    {"text": "I\u2019m", "source_start": 7, "source_end": 7},
]}
print([g.text for g in _validate_grouped_roman_response(ok, 8)])

bad = {"groups": [{"text": "R&D", "source_start": 0, "source_end": 0}]}
try:
    _validate_grouped_roman_response(bad, 1)
except RomanUrduAlignmentError as exc:
    print("rejected as expected:", exc)
