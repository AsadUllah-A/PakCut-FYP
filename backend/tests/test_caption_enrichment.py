import json
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from app.services.caption_enrichment import (
    CaptionEnrichmentError,
    CaptionEnrichmentInput,
    EnrichedCaption,
    _enrich_batch,
    enrich_captions,
    validate_enrichment_response,
)


def _payload(items):
    return {"captions": items}


def _item(caption_id="caption-1", **overrides):
    item = {
        "id": caption_id,
        "roman": "Kabab pe pighal jaate hain",
        "urdu": "کباب پہ پگھل جاتے ہیں",
        "emphasis": "Kabab",
    }
    return {**item, **overrides}


def _response(payload):
    return SimpleNamespace(
        choices=[
            SimpleNamespace(
                message=SimpleNamespace(content=json.dumps(payload, ensure_ascii=False))
            )
        ]
    )


class CaptionEnrichmentTests(unittest.TestCase):
    def test_validation_requires_exact_ids_and_validates_emphasis(self):
        requested = [CaptionEnrichmentInput("caption-1", "کباب پہ پگھل جاتے ہیں")]
        enriched = validate_enrichment_response(
            _payload([_item(emphasis="Kababpe")]), requested
        )

        self.assertEqual(len(enriched), 1)
        self.assertIsNone(enriched[0].emphasis)

        with self.assertRaises(CaptionEnrichmentError):
            validate_enrichment_response(_payload([]), requested)
        with self.assertRaises(CaptionEnrichmentError):
            validate_enrichment_response(
                _payload([_item(), _item()]), requested
            )
        with self.assertRaises(CaptionEnrichmentError):
            validate_enrichment_response(
                _payload([_item("extra")]), requested
            )

    def test_validation_rejects_empty_urdu_and_malformed_items(self):
        requested = [CaptionEnrichmentInput("caption-1", "اردو")]
        with self.assertRaises(CaptionEnrichmentError):
            validate_enrichment_response(
                _payload([_item(urdu="  ")]), requested
            )
        with self.assertRaises(CaptionEnrichmentError):
            validate_enrichment_response(
                _payload([{"id": "caption-1", "roman": "Kabab"}]), requested
            )

    def test_roman_input_is_preserved_exactly(self):
        source = "Kabab pe pighal jaate hain!"
        enriched = validate_enrichment_response(
            _payload([_item(roman="model changed this")]),
            [CaptionEnrichmentInput("caption-1", source)],
        )

        self.assertEqual(enriched[0].roman_text, source)

    @patch("app.services.caption_enrichment.time.sleep")
    def test_rate_limit_uses_retry_after_and_retries_with_bound(self, sleep):
        client = Mock()
        rate_limit = Exception("rate limited")
        rate_limit.status_code = 429
        rate_limit.response = SimpleNamespace(headers={"retry-after": "300"})
        client.chat.completions.create.side_effect = [
            rate_limit,
            _response(_payload([_item()])),
        ]

        result = _enrich_batch(
            client, [CaptionEnrichmentInput("caption-1", "اردو")]
        )

        self.assertEqual(result[0].emphasis, "Kabab")
        sleep.assert_called_once_with(30.0)
        call = client.chat.completions.create.call_args
        self.assertTrue(call.kwargs["response_format"]["json_schema"]["strict"])

    @patch("app.services.caption_enrichment.time.sleep")
    def test_rate_limit_retry_count_is_bounded(self, sleep):
        client = Mock()
        rate_limit = Exception("rate limited")
        rate_limit.status_code = 429
        rate_limit.response = SimpleNamespace(headers={"retry-after": "0"})
        client.chat.completions.create.side_effect = [rate_limit] * 3

        with self.assertRaises(CaptionEnrichmentError):
            _enrich_batch(client, [CaptionEnrichmentInput("caption-1", "اردو")])

        self.assertEqual(client.chat.completions.create.call_count, 3)
        self.assertEqual(sleep.call_count, 2)

    @patch("app.services.caption_enrichment._get_groq_client")
    def test_enrichment_batches_requests(self, get_client):
        client = get_client.return_value
        client.chat.completions.create.side_effect = [
            _response(
                _payload(
                    [
                        _item(f"caption-{index}", roman=f"word{index}")
                        for index in range(20)
                    ]
                )
            ),
            _response(
                _payload([_item("caption-20", roman="word20")])
            ),
        ]
        captions = [
            CaptionEnrichmentInput(f"caption-{index}", f"word{index}")
            for index in range(21)
        ]

        results = enrich_captions(captions)

        self.assertEqual(len(results), 21)
        self.assertEqual(client.chat.completions.create.call_count, 2)
        self.assertIsInstance(results[0], EnrichedCaption)


if __name__ == "__main__":
    unittest.main()
