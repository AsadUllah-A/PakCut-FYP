import re
import unittest
from pathlib import Path
from shutil import copy2
from tempfile import TemporaryDirectory

from app.schemas.video import CaptionExportStyle, ExportCaptionSegment
from app.services.font_metrics import (
    cell_height_ratio,
    libass_font_size,
    shaped_text_width_px,
)
from app.services.noun_pop_layout import NOUN_POP_CONFIG, wrap_and_fit_caption
from app.services.video_export_service import VideoExportError, build_ass


class NounPopRenderingTests(unittest.TestCase):
    def _caption(self, **overrides):
        values = {
            "start": 0.0,
            "end": 2.0,
            "text": "کباب پہ پگھل جاتے ہیں",
            "roman_text": "Kabab pe pighal jaate hain",
            "urdu_text": "کباب پہ پگھل جاتے ہیں",
            "emphasis": "Kabab",
            "enriched_from": "کباب پہ پگھل جاتے ہیں",
            "words": [
                {
                    "id": f"word-{index}",
                    "word": word,
                    "start": index * 0.4,
                    "end": (index + 1) * 0.4,
                }
                for index, word in enumerate("کباب پہ پگھل جاتے ہیں".split())
            ],
        }
        return ExportCaptionSegment(**{**values, **overrides})

    def _chunked_caption(self, **overrides):
        words = [
            {
                "id": f"word-{index}",
                "word": f"word{index}",
                "start": index * 0.5,
                "end": (index + 1) * 0.5,
            }
            for index in range(8)
        ]
        values = {
            "start": 0.0,
            "end": 4.0,
            "text": " ".join(word["word"] for word in words),
            "roman_text": " ".join(word["word"] for word in words),
            "urdu_text": " ".join("لفظ" for _ in words),
            "emphasis": "typed",
            "emphasis_source": "user",
            "emphasis_anchor_word_id": "word-5",
            "emphasis_anchor_time": 2.5,
            "enriched_from": " ".join(word["word"] for word in words),
            "words": words,
        }
        return ExportCaptionSegment(**{**values, **overrides})

    def test_noun_pop_uses_expected_fonts_colour_layers_and_regular_anton(self):
        ass = build_ass(
            [self._caption()],
            CaptionExportStyle(
                font_family="Noto Nastaliq Urdu",
                font_weight=400,
                text_size=NOUN_POP_CONFIG["default_text_size"],
                primary_color=NOUN_POP_CONFIG["urdu_color"],
                emphasis_color=NOUN_POP_CONFIG["keyword_color"],
            ),
            1080,
            1920,
            template_id="noun_pop",
        )

        self.assertIn("Dialogue: 0,", ass)
        self.assertIn("Dialogue: 1,", ass)
        self.assertIn("&H1212A8&", ass)
        self.assertIn(r"\fnAnton", ass)
        self.assertIn(r"\b0", ass)
        self.assertNotIn(r"\b-1", ass)
        self.assertIn(r"\fnNoto Nastaliq Urdu", ass)
        self.assertIn(r"\fs", ass)

    def test_nastaliq_wraps_long_text_and_long_keywords_fit_width(self):
        long_keyword = "K" + "ABAB" * 20
        roman = f"{long_keyword} is a noun today"
        urdu = "کباب پہ پگھل جاتے ہیں " * 8
        ass = build_ass(
            [
                self._caption(
                    roman_text=roman,
                    urdu_text=urdu,
                    emphasis=long_keyword,
                )
            ],
            CaptionExportStyle(),
            1080,
            1920,
            template_id="noun_pop",
        )

        keyword_line = next(line for line in ass.splitlines() if line.startswith("Dialogue: 0,"))
        keyword_scale = re.search(r"\\fscx([0-9.]+)", keyword_line)
        self.assertIsNotNone(keyword_scale)
        self.assertLess(float(keyword_scale.group(1)), 100)
        self.assertGreaterEqual(
            sum(line.startswith("Dialogue: 1,") for line in ass.splitlines()),
            2,
        )

    def test_noun_pop_rejects_stale_or_incomplete_captions(self):
        with self.assertRaisesRegex(VideoExportError, "fully enriched"):
            build_ass(
                [self._caption(enriched_from="older text")],
                CaptionExportStyle(),
                1080,
                1920,
                template_id="noun_pop",
            )

    def test_user_emphasis_is_chunk_anchored_and_not_filtered_by_transcript(self):
        caption = self._chunked_caption()
        three_word_chunks = build_ass(
            [caption],
            CaptionExportStyle(words_per_page=3, active_transition="None"),
            1080,
            1920,
            template_id="noun_pop",
        )
        four_word_chunks = build_ass(
            [caption],
            CaptionExportStyle(words_per_page=4, active_transition="None"),
            1080,
            1920,
            template_id="noun_pop",
        )
        three_word_emphasis = [
            line for line in three_word_chunks.splitlines()
            if line.startswith("Dialogue: 0,")
        ]
        four_word_emphasis = [
            line for line in four_word_chunks.splitlines()
            if line.startswith("Dialogue: 0,")
        ]

        self.assertEqual(len(three_word_emphasis), 1)
        self.assertEqual(len(four_word_emphasis), 1)
        self.assertIn("TYPED", three_word_emphasis[0])
        self.assertIn("TYPED", four_word_emphasis[0])
        self.assertIn("0:00:01.50", three_word_emphasis[0])
        self.assertIn("0:00:02.00", four_word_emphasis[0])

    def test_urdu_emphasis_uses_nastaliq_and_removal_suppresses_the_overlay(self):
        caption = self._chunked_caption(
            emphasis="کباب",
            emphasis_removed=False,
        )
        urdu_ass = build_ass(
            [caption],
            CaptionExportStyle(words_per_page=3, active_transition="None"),
            1080,
            1920,
            template_id="noun_pop",
        )
        removed_ass = build_ass(
            [caption.model_copy(update={"emphasis": None, "emphasis_removed": True})],
            CaptionExportStyle(words_per_page=3, active_transition="None"),
            1080,
            1920,
            template_id="noun_pop",
        )
        emphasis_line = next(
            line for line in urdu_ass.splitlines() if line.startswith("Dialogue: 0,")
        )

        self.assertIn(r"\fnNoto Nastaliq Urdu", emphasis_line)
        self.assertFalse(any(
            line.startswith("Dialogue: 0,") for line in removed_ass.splitlines()
        ))

    def test_noun_pop_slider_scales_keyword_from_shared_default(self):
        caption = self._chunked_caption()
        default_ass = build_ass(
            [caption],
            CaptionExportStyle(text_size=NOUN_POP_CONFIG["default_text_size"]),
            1080,
            1920,
            template_id="noun_pop",
        )
        doubled_ass = build_ass(
            [caption],
            CaptionExportStyle(text_size=NOUN_POP_CONFIG["default_text_size"] * 2),
            1080,
            1920,
            template_id="noun_pop",
        )
        default_line = next(
            line for line in default_ass.splitlines() if line.startswith("Dialogue: 0,")
        )
        doubled_line = next(
            line for line in doubled_ass.splitlines() if line.startswith("Dialogue: 0,")
        )
        default_size = float(re.search(r"\\fs([0-9.]+)", default_line).group(1))
        doubled_size = float(re.search(r"\\fs([0-9.]+)", doubled_line).group(1))

        self.assertAlmostEqual(doubled_size / default_size, 2, places=4)

    def test_ass_text_is_escaped_before_caption_output(self):
        ass = build_ass(
            [
                self._caption(
                    text="کباب",
                    roman_text="Kabab",
                    urdu_text=r"کباب {\an9}\\N",
                    emphasis="Kabab",
                    enriched_from="کباب",
                    words=[
                        {
                            "id": "word-1",
                            "word": r"کباب {\an9}\\N",
                            "start": 0,
                            "end": 2,
                        }
                    ],
                )
            ],
            CaptionExportStyle(),
            1080,
            1920,
            template_id="noun_pop",
        )

        self.assertIn(r"\{\\an9\}\\\\N", ass)

    def test_font_measurement_and_libass_size_use_bundled_nastaliq(self):
        config = NOUN_POP_CONFIG
        css_size = 1920 * config["urdu_font_size_height_ratio"]
        width = shaped_text_width_px(
            "کباب پہ پگھل جاتے ہیں",
            config["urdu_font_family"],
            css_size,
            direction="rtl",
            script="Arab",
            language="ur",
        )
        fitted = wrap_and_fit_caption(
            "کباب پہ پگھل جاتے ہیں " * 8,
            config["urdu_font_family"],
            css_size,
            1080 * config["max_width_ratio"],
            direction="rtl",
            script="Arab",
            language="ur",
        )

        self.assertGreater(width, 0)
        self.assertGreater(len(fitted), 1)
        font_dirs = (Path(__file__).resolve().parents[1] / "fonts",)
        ratio = cell_height_ratio(
            config["urdu_font_family"], bold=False, font_dirs=font_dirs
        )
        self.assertIsNotNone(ratio)
        self.assertAlmostEqual(
            libass_font_size(
                css_size,
                config["urdu_font_family"],
                bold=False,
                font_dirs=font_dirs,
            ),
            css_size * ratio,
        )

    def test_libass_font_size_reads_metrics_from_a_custom_font_directory(self):
        bundled_font = Path(__file__).resolve().parents[1] / "fonts" / "Roboto.ttf"
        with TemporaryDirectory() as temp_dir:
            custom_font = Path(temp_dir) / "uploaded-font.ttf"
            copy2(bundled_font, custom_font)
            font_dirs = (Path(temp_dir),)

            ratio = cell_height_ratio("Roboto", bold=False, font_dirs=font_dirs)
            self.assertIsNotNone(ratio)
            self.assertAlmostEqual(
                libass_font_size(43.5, "Roboto", bold=False, font_dirs=font_dirs),
                43.5 * ratio,
            )


if __name__ == "__main__":
    unittest.main()
