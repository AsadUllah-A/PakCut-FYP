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

    def test_build_ass_uses_word_position_over_segment_position(self):
        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="word",
                    position_x=20,
                    position_y=30,
                    words=[
                        ExportCaptionWord(
                            word="word",
                            start=0,
                            end=1,
                            position_x=75,
                            position_y=25,
                        )
                    ],
                )
            ],
            CaptionExportStyle(),
            1000,
            800,
        )

        self.assertIn(r"\pos(750,200)", ass)
        self.assertNotIn(r"\pos(200,240)", ass)

    def test_build_ass_applies_requested_style_and_resolution_scaling(self):
        style = CaptionExportStyle(
            font_family="monospace",
            font_weight=400,
            text_size=48,
            letter_spacing=3,
            text_align="right",
            primary_color="#112233",
            emphasis_color="#AABBCC",
        )
        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="styled",
                    words=[ExportCaptionWord(word="styled", start=0, end=1)],
                )
            ],
            style,
            1080,
            1920,
        )

        self.assertIn("PlayResX: 1080", ass)
        self.assertIn("PlayResY: 1920", ass)
        self.assertIn("Style: Default,Courier New,85.33", ass)
        self.assertIn(r"\fnCourier New\fs85.33", ass)
        self.assertIn(r"\fsp5.33\b0\1c&H332211&", ass)
        self.assertIn(r"\an6", ass)
        self.assertIn(r"\1c&HCCBBAA&", ass)

    def test_build_ass_supports_square_resolution_and_keeps_position_inside_frame(self):
        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="square",
                    position_x=100,
                    position_y=0,
                )
            ],
            CaptionExportStyle(),
            1080,
            1080,
        )

        self.assertIn("PlayResX: 1080", ass)
        self.assertIn("PlayResY: 1080", ass)
        self.assertIn(r"\pos(1014,21)", ass)


if __name__ == "__main__":
    unittest.main()
