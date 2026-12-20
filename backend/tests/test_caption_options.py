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

    @patch("app.services.caption_service.convert_urdu_to_roman")
    def test_english_route_does_not_call_groq(self, convert):
        self.assertEqual(
            format_caption_text("Hello world", CaptionLanguage.ENGLISH),
            "Hello world",
        )
        convert.assert_not_called()

    def test_caption_language_maps_to_method(self):
        self.assertEqual(
            resolve_caption_options(None, CaptionLanguage.URDU)[0],
            "direct",
        )
        self.assertEqual(
            resolve_caption_options(None, CaptionLanguage.ENGLISH)[0],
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
        self.assertEqual(
            groq_client.return_value.chat.completions.create.call_count,
            2,
        )

    @patch.dict("os.environ", {"GROQ_API_KEY": "test-key"})
    @patch("groq.Groq")
    def test_alignment_failure_is_retried(self, groq_client):
        valid_response = SimpleNamespace(
            choices=[
                SimpleNamespace(
                    message=SimpleNamespace(
                        content=json.dumps(
                            {
                                "words": [
                                    {
                                        "corrected_urdu": "گلت",
                                        "roman_urdu": "ghalat",
                                    }
                                ]
                            },
                            ensure_ascii=False,
                        )
                    )
                )
            ]
        )
        groq_client.return_value.chat.completions.create.side_effect = [
            SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(content='{"words":[]}')
                    )
                ]
            ),
            valid_response,
        ]

        text, converted = transliterate_caption_words(
            "یہ گلت ہے",
            (CaptionWord("گلت", 1, 2),),
        )

        self.assertEqual(text, "ghalat")
        self.assertEqual(converted[0].start, 1)
        self.assertEqual(
            groq_client.return_value.chat.completions.create.call_count,
            2,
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

    @patch.dict("os.environ", {"GROQ_API_KEY": "test-key"})
    @patch("groq.Groq")
    def test_roman_words_preserve_english_code_switching(self, groq_client):
        groq_client.return_value.chat.completions.create.return_value = (
            SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(
                            content=json.dumps(
                                {
                                    "words": [
                                        {"corrected_urdu": "Yaar", "roman_urdu": "Yaar"},
                                        {"corrected_urdu": "project", "roman_urdu": "project"},
                                        {"corrected_urdu": "complete", "roman_urdu": "complete"},
                                        {"corrected_urdu": "karna", "roman_urdu": "karna"},
                                    ]
                                }
                            )
                        )
                    )
                ]
            )
        )
        words = tuple(
            CaptionWord(word, index, index + 1)
            for index, word in enumerate(("Yaar", "project", "complete", "کرنا"))
        )
        text, converted = transliterate_caption_words(
            "Yaar project complete کرنا",
            words,
        )
        self.assertEqual(text, "Yaar project complete karna")
        self.assertEqual(
            [(word.start, word.end) for word in converted],
            [(0, 1), (1, 2), (2, 3), (3, 4)],
        )

    @patch.dict("os.environ", {}, clear=True)
    def test_missing_groq_key_fails_without_character_transliteration(self):
        with self.assertRaisesRegex(RuntimeError, "GROQ_API_KEY"):
            transliterate_caption_words(
                "سلام",
                (CaptionWord("سلام", 0, 1),),
            )

    @patch.dict("os.environ", {"GROQ_API_KEY": "test-key"})
    @patch("groq.Groq")
    def test_urdu_script_in_roman_output_is_rejected(self, groq_client):
        groq_client.return_value.chat.completions.create.return_value = (
            SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(
                            content=json.dumps(
                                {
                                    "words": [
                                        {"corrected_urdu": "سلام", "roman_urdu": "سلام"}
                                    ]
                                },
                                ensure_ascii=False,
                            )
                        )
                    )
                ]
            )
        )
        with self.assertRaisesRegex(RuntimeError, "Urdu script"):
            transliterate_caption_words(
                "سلام",
                (CaptionWord("سلام", 0, 1),),
            )

    @patch.dict("os.environ", {"GROQ_API_KEY": "test-key"})
    @patch("groq.Groq")
    def test_long_transcript_is_batched_without_losing_alignment(self, groq_client):
        def response_for_request(*_args, **kwargs):
            request = json.loads(kwargs["messages"][1]["content"])
            self.assertEqual(kwargs["max_completion_tokens"], 4096)
            self.assertEqual(request["words"], request["segment"].split())
            self.assertGreaterEqual(len(request["context"].split()), len(request["words"]))
            return SimpleNamespace(
                choices=[
                    SimpleNamespace(
                        message=SimpleNamespace(
                            content=json.dumps(
                                {
                                    "words": [
                                        {
                                            "corrected_urdu": word,
                                            "roman_urdu": word,
                                        }
                                        for word in request["words"]
                                    ]
                                }
                            )
                        )
                    )
                ]
            )

        groq_client.return_value.chat.completions.create.side_effect = (
            response_for_request
        )
        words = tuple(
            CaptionWord(f"word{index}", index, index + 1)
            for index in range(81)
        )
        text, converted = transliterate_caption_words(
            " ".join(word.word for word in words),
            words,
        )
        self.assertEqual(len(converted), 81)
        self.assertEqual(text.split(), [word.word for word in words])
        self.assertEqual(
            [word.start for word in converted],
            [word.start for word in words],
        )
        self.assertEqual(
            groq_client.return_value.chat.completions.create.call_count,
            2,
        )


if __name__ == "__main__":
    unittest.main()
