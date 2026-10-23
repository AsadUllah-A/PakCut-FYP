import unittest
from pathlib import Path
from unittest.mock import patch

from app.schemas.video import CaptionExportStyle, ExportCaptionSegment, ExportCaptionWord
from app.services.video_export_service import VideoExportError, build_ass, render_captioned_video


class VideoExportServiceTests(unittest.TestCase):
    def test_build_ass_preserves_timing_and_active_word_colors(self):
        style = CaptionExportStyle()
        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=2,
                    text="Mujhe project",
                    words=[
                        ExportCaptionWord(word="Mujhe", start=0, end=1),
                        ExportCaptionWord(word="project", start=1, end=2),
                    ],
                )
            ],
            style,
            1920,
            1080,
        )

        self.assertIn("0:00:00.00,0:00:01.00", ass)
        self.assertIn("0:00:01.00,0:00:02.00", ass)
        self.assertIn("&H5ec522&", ass)
        self.assertIn("Mujhe ", ass)
        self.assertIn("project", ass)
        self.assertIn("PlayResX: 1920", ass)
        black_ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="Black",
                    words=[ExportCaptionWord(word="Black", start=0, end=1)],
                )
            ],
            style.model_copy(update={"font_weight": 900}),
            1920,
            1080,
        )
        self.assertIn("\\fnArial Black", black_ass)

    @patch("app.services.video_export_service.subprocess.run")
    def test_render_requires_a_real_output_file(self, run):
        run.return_value = None
        with self.assertRaisesRegex(RuntimeError, "produced no output"):
            render_captioned_video(Path("input.mp4"), Path("captions.ass"), Path("output.mp4"))

    def test_build_ass_preserves_roman_order_without_rtl_reversal(self):
        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=2,
                    text="mera naam",
                    words=[
                        ExportCaptionWord(word="mera", start=0, end=1),
                        ExportCaptionWord(word="naam", start=1, end=2),
                    ],
                )
            ],
            CaptionExportStyle(),
            1920,
            1080,
        )
        self.assertIn("mera ", ass)
        self.assertIn("naam", ass)
        self.assertNotIn("\u200f", ass)

    def test_build_ass_keeps_urdu_reading_order_support(self):
        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=2,
                    text="میرا نام",
                    words=[
                        ExportCaptionWord(word="میرا", start=0, end=1),
                        ExportCaptionWord(word="نام", start=1, end=2),
                    ],
                )
            ],
            CaptionExportStyle(),
            1920,
            1080,
        )
        self.assertIn("\u200f", ass)

    def test_build_ass_rejects_invalid_word_timing(self):
        with self.assertRaisesRegex(VideoExportError, "word timing"):
            build_ass(
                [
                    ExportCaptionSegment(
                        start=0,
                        end=2,
                        text="word",
                        words=[ExportCaptionWord(word="word", start=3, end=4)],
                    )
                ],
                CaptionExportStyle(),
                1920,
                1080,
            )


if __name__ == "__main__":
    unittest.main()
