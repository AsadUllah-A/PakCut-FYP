import unittest
import json
from types import SimpleNamespace
from unittest.mock import patch

from app.core.caption_options import CaptionLanguage, resolve_caption_options
from app.services.caption_service import (
    CaptionWord,
    format_caption_text,
    transliterate_caption_words,
)


class CaptionOptionTests(unittest.TestCase):
    @patch("app.services.caption_service.convert_urdu_to_roman")
    def test_urdu_route_does_not_call_groq(self, convert):
        self.assertEqual(format_caption_text("اردو", CaptionLanguage.URDU), "اردو")
        convert.assert_not_called()

    @patch(
        "app.services.caption_service.convert_urdu_to_roman",
        return_value="roman",
    )
    def test_roman_route_calls_groq_once(self, convert):
        self.assertEqual(
            format_caption_text("اردو", CaptionLanguage.ROMAN_URDU),
            "roman",
        )
        convert.assert_called_once_with("اردو")

    def test_invalid_caption_language_raises_error(self):
        with self.assertRaises(ValueError):
            format_caption_text("اردو", "invalid")

    def test_caption_language_maps_to_method(self):
        self.assertEqual(
            resolve_caption_options(None, CaptionLanguage.URDU)[0],
            "direct",
        )
        self.assertEqual(
            resolve_caption_options(None, CaptionLanguage.ROMAN_URDU)[0],
            "transliterate",
        )

    def test_conflicting_method_and_caption_language_raises_error(self):
        with self.assertRaises(ValueError):
            resolve_caption_options("direct", CaptionLanguage.ROMAN_URDU)

    @patch.dict("os.environ", {"GROQ_API_KEY": "test-key"})
    @patch("groq.Groq")
    def test_roman_words_correct_spelling_and_preserve_timestamps(self, groq_client):
        groq_client.return_value.chat.completions.create.return_value = (
            SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(
                            content=json.dumps(
                                {
                                    "words": [
                                        {
                                            "corrected_urdu": "غلط",
                                            "roman_urdu": "ghalat",
                                        }
                                    ],
                                    },
                                ensure_ascii=False,
                            )
                        )
                    )
                ]
            )
        )
        words = (CaptionWord("گلت", 1.25, 1.75),)
        text, converted = transliterate_caption_words("یہ گلت ہے", words)
        self.assertEqual(text, "ghalat")
        self.assertEqual(converted, (CaptionWord("ghalat", 1.25, 1.75),))

    @patch.dict("os.environ", {"GROQ_API_KEY": "test-key"})
    @patch("groq.Groq")
    def test_malformed_roman_word_response_raises(self, groq_client):
        groq_client.return_value.chat.completions.create.return_value = (
            SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(content='{"words":[]}')
                    )
                ]
            )
        )
        with self.assertRaisesRegex(RuntimeError, "unaligned"):
            transliterate_caption_words(
                "یہ گلت ہے", (CaptionWord("گلت", 1, 2),)
            )

    @patch.dict("os.environ", {"GROQ_API_KEY": "test-key"})
    @patch("groq.Groq")
    def test_roman_word_order_and_count_are_preserved(self, groq_client):
        groq_client.return_value.chat.completions.create.return_value = (
            SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(
                            content=json.dumps(
                                {
                                    "words": [
                                        {"corrected_urdu": "میرا", "roman_urdu": "mera"},
                                        {"corrected_urdu": "نام", "roman_urdu": "naam"},
                                    ]
                                },
                                ensure_ascii=False,
                            )
                        )
                    )
                ]
            )
        )
        words = (
            CaptionWord("میرا", 0, 1),
            CaptionWord("نام", 1, 2),
        )
        text, converted = transliterate_caption_words("میرا نام", words)
        self.assertEqual(text, "mera naam")
        self.assertEqual([word.word for word in converted], ["mera", "naam"])
        self.assertEqual([(word.start, word.end) for word in converted], [(0, 1), (1, 2)])


if __name__ == "__main__":
    unittest.main()
