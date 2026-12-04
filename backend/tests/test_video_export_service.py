import unittest
import re
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from pydantic import ValidationError

from app.schemas.video import CaptionExportStyle, ExportCaptionSegment, ExportCaptionWord
from app.services.video_export_service import (
    VideoExportError,
    _font_name,
    _render_style,
    _word_line_indices,
    build_ass,
    probe_video_dimensions,
    render_captioned_video,
)


class VideoExportServiceTests(unittest.TestCase):
    @patch("app.services.video_export_service.subprocess.run")
    def test_probe_video_dimensions_reads_ffprobe_json(self, run):
        run.return_value.stdout = json.dumps({
            "streams": [{"width": 1920, "height": 1080}]
        })
        with TemporaryDirectory() as temp_dir:
            source = Path(temp_dir) / "source.mp4"
            source.write_bytes(b"video")

            self.assertEqual(probe_video_dimensions(source), (1920, 1080))

            command = run.call_args.args[0]
            self.assertIn("json", command)

    def test_probe_video_dimensions_rejects_empty_source_file(self):
        with TemporaryDirectory() as temp_dir:
            source = Path(temp_dir) / "source.mp4"
            source.touch()

            with self.assertRaisesRegex(VideoExportError, "Source video file is empty"):
                probe_video_dimensions(source)

    def test_google_font_families_are_written_to_ass_by_family_name(self):
        for family in (
            "Roboto",
            "Merriweather",
            "Dancing Script",
            "Abril Fatface",
            "Anton",
        ):
            with self.subTest(family=family):
                self.assertEqual(_font_name(family, 700), family)
                ass = build_ass(
                    [
                        ExportCaptionSegment(
                            start=0,
                            end=1,
                            text="Sample",
                            words=[ExportCaptionWord(word="Sample", start=0, end=1)],
                        )
                    ],
                    CaptionExportStyle(font_family=family),
                    1920,
                    1080,
                )
                self.assertIn(f"\\fn{family}", ass)

    def test_rtl_caption_uses_packaged_noto_sans_arabic_without_changing_english(self):
        english = CaptionExportStyle()
        urdu = _render_style(english, "میرا نام ہے")

        self.assertEqual(urdu.font_family, "Noto Sans Arabic")
        self.assertEqual(_render_style(english, "mera naam").font_family, "sans-serif")

        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="میرا project ہے",
                    words=[
                        ExportCaptionWord(word="میرا", start=0, end=0.3),
                        ExportCaptionWord(word="project", start=0.3, end=0.7),
                        ExportCaptionWord(word="ہے", start=0.7, end=1),
                    ],
                )
            ],
            english,
            1920,
            1080,
        )
        self.assertIn(r"\fnNoto Sans Arabic", ass)

    def test_explicit_caption_direction_controls_ass_base_direction(self):
        rtl_style = CaptionExportStyle(caption_direction="rtl")
        rtl_ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="i just wana tell you jana تیری اداؤں کے قطرے شبنمی",
                    words=[
                        ExportCaptionWord(word="i", start=0, end=0.1),
                        ExportCaptionWord(word="just", start=0.1, end=0.2),
                        ExportCaptionWord(word="wana", start=0.2, end=0.3),
                        ExportCaptionWord(word="tell", start=0.3, end=0.4),
                        ExportCaptionWord(word="you", start=0.4, end=0.5),
                        ExportCaptionWord(word="jana", start=0.5, end=0.6),
                        ExportCaptionWord(word="تیری", start=0.6, end=0.7),
                        ExportCaptionWord(word="اداؤں", start=0.7, end=0.8),
                        ExportCaptionWord(word="کے", start=0.8, end=0.9),
                        ExportCaptionWord(word="قطرے", start=0.9, end=1),
                    ],
                )
            ],
            rtl_style,
            1920,
            1080,
        )
        self.assertIn("\u200f", rtl_ass)
        self.assertNotIn("\u2066", rtl_ass)
        self.assertNotIn("\u2067", rtl_ass)
        self.assertNotIn("\u2069", rtl_ass)
        self.assertIn("i ", rtl_ass)
        self.assertIn("tell ", rtl_ass)
        self.assertIn("jana", rtl_ass)
        self.assertIn("تیری", rtl_ass)

        ltr_ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="میرا project ہے",
                    words=[
                        ExportCaptionWord(word="میرا", start=0, end=0.3),
                        ExportCaptionWord(word="project", start=0.3, end=0.7),
                        ExportCaptionWord(word="ہے", start=0.7, end=1),
                    ],
                )
            ],
            CaptionExportStyle(caption_direction="ltr"),
            1920,
            1080,
        )
        self.assertNotIn("\u200f", ltr_ass)

    def test_export_style_preserves_independent_layout_fields(self):
        style = CaptionExportStyle(words_per_line=2, words_per_page=8)

        self.assertEqual(style.words_per_line, 2)
        self.assertEqual(style.words_per_page, 8)

    def test_explicit_word_split_and_word_style_are_rendered(self):
        words = [
            ExportCaptionWord(word="آج", start=0, end=0.3),
            ExportCaptionWord(
                word="پاکستان",
                start=0.3,
                end=0.7,
                line_break_before=True,
                line_break_after=True,
                font_family="Roboto",
                font_weight=600,
                text_size=48,
                color="#123456",
            ),
            ExportCaptionWord(word="جا", start=0.7, end=1),
        ]

        self.assertEqual(_word_line_indices(words, 3, rtl=True), [[1], [0, 2]])

        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="آج پاکستان جا",
                    words=words,
                )
            ],
            CaptionExportStyle(caption_direction="rtl", words_per_line=3),
            1920,
            1080,
        )

        self.assertIn(r"\fnRoboto", ass)
        self.assertIn(r"\b-1", ass)
        self.assertIn(r"\1c&H563412&", ass)
        self.assertIn("پاکستان", ass)

    def test_rtl_word_split_places_selected_word_above_remaining_words(self):
        words = [
            ExportCaptionWord(
                word=f"لفظ{index}",
                start=index / 12,
                end=(index + 1) / 12,
            )
            for index in range(9)
        ]
        words.extend(
            [
                ExportCaptionWord(word="دل", start=0.75, end=0.83),
                ExportCaptionWord(word="پہ", start=0.83, end=0.91),
                ExportCaptionWord(
                    word="چلے",
                    start=0.91,
                    end=1,
                    line_break_before=True,
                    line_break_after=True,
                ),
            ]
        )
        self.assertEqual(
            _word_line_indices(words, 3, rtl=True),
            [[0, 1, 2], [3, 4, 5], [6, 7, 8], [11], [9, 10]],
        )

        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="لفظوں کے ساتھ دل پہ چلے",
                    words=words,
                )
            ],
            CaptionExportStyle(
                caption_direction="rtl", words_per_line=3, words_per_page=12
            ),
            1920,
            1080,
        )
        dialogue_lines = [
            line for line in ass.splitlines() if line.startswith("Dialogue:")
        ]
        self.assertEqual(len(dialogue_lines[:5]), 5)
        self.assertIn("لفظ0", dialogue_lines[0])
        self.assertIn("لفظ3", dialogue_lines[1])
        self.assertIn("لفظ6", dialogue_lines[2])
        self.assertIn("چلے", dialogue_lines[3])
        self.assertNotIn("دل", dialogue_lines[3])
        self.assertIn("دل", dialogue_lines[4])
        self.assertIn("پہ", dialogue_lines[4])

    def test_export_style_validates_extended_template_properties(self):
        style = CaptionExportStyle(
            word_layout="staggered",
            background_color="#102030",
            background_opacity=55,
            outline_color="#abcdef",
            outline_width=4,
            shadow_color="#000001",
            shadow_blur=8,
            border_radius=12,
            text_shadow=True,
            caption_position_x=25,
            caption_position_y=70,
            active_transition="Slide L/R",
        )

        self.assertEqual(style.word_layout, "staggered")
        self.assertEqual(style.background_opacity, 55)
        self.assertEqual(style.active_transition, "Slide L/R")

    def test_export_style_rejects_invalid_new_layout_values(self):
        with self.assertRaises(ValidationError):
            CaptionExportStyle(words_per_line=0)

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
        self.assertIn("Mujhe", ass)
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

    @patch("app.services.video_export_service.subprocess.run")
    def test_render_adds_fontsdir_when_export_fonts_are_available(self, run):
        with TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            ass_path = root / "captions.ass"
            fonts_dir = root / "fonts"
            output_path = root / "output.mp4"
            ass_path.touch()
            fonts_dir.mkdir()
            fonts_dir.joinpath("custom.ttf").touch()

            def create_output(*args, **kwargs):
                output_path.write_bytes(b"video")

            run.side_effect = create_output
            render_captioned_video(Path("input.mp4"), ass_path, output_path)

            command = run.call_args.args[0]
            filter_index = command.index("-vf") + 1
            self.assertIn("fontsdir=", command[filter_index])

    @patch("app.services.video_export_service.subprocess.run")
    def test_render_without_captions_omits_subtitle_filter(self, run):
        with TemporaryDirectory() as temp_dir:
            output_path = Path(temp_dir) / "output.mp4"

            def create_output(*args, **kwargs):
                output_path.write_bytes(b"video")

            run.side_effect = create_output
            render_captioned_video(Path("input.mp4"), None, output_path)

            command = run.call_args.args[0]
            self.assertNotIn("-vf", command)
            self.assertIn("-map", command)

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
        self.assertIn("mera", ass)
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
        self.assertNotIn("\u2066", ass)
        self.assertNotIn("\u2067", ass)
        self.assertNotIn("\u2069", ass)

    def test_pure_urdu_and_mixed_urdu_sequences_remain_in_logical_order(self):
        cases = (
            ("q", "قابل تعریف", ("قابل", "تعریف")),
            ("u", "جیسی ہو بہو", ("جیسی", "ہو", "بہو")),
            ("u", "تیری اداؤں کے قطرے شبنمی", ("تیری", "اداؤں", "کے", "قطرے", "شبنمی")),
            ("u", "پاکستان ایک خوبصورت ملک ہے", ("پاکستان", "ایک", "خوبصورت", "ملک", "ہے")),
            ("m", "آج ہم Python سیکھیں گے", ("آج", "ہم", "Python", "سیکھیں", "گے")),
            ("m", "JANA تیری اداؤں کے قطرے", ("JANA", "تیری", "اداؤں", "کے", "قطرے")),
            ("m", "یہ video بہت اچھی ہے", ("یہ", "video", "بہت", "اچھی", "ہے")),
        )
        for _, text, expected_words in cases:
            with self.subTest(text=text):
                words = [
                    ExportCaptionWord(
                        word=word,
                        start=index,
                        end=index + 1,
                    )
                    for index, word in enumerate(expected_words)
                ]
                segment = ExportCaptionSegment(
                    start=0,
                    end=float(len(words)),
                    text=text,
                    words=words,
                )
                direction = "rtl" if any("\u0590" <= char <= "\u08ff" for char in text) else "ltr"
                ass = build_ass(
                    [segment],
                    CaptionExportStyle(caption_direction=direction),
                    360,
                    640,
                )
                positions = [ass.find(word) for word in expected_words]
                self.assertTrue(all(position >= 0 for position in positions))
                self.assertEqual(positions, sorted(positions))
                self.assertNotIn("\u2066", ass)
                self.assertNotIn("\u2067", ass)
                self.assertNotIn("\u2069", ass)

    def test_roman_urdu_word_sequences_remain_ltr(self):
        for text, expected_words in (
            ("Aaj hum Python seekhain ge", ("Aaj", "hum", "Python", "seekhain", "ge")),
            ("Ye video bohat achi hai", ("Ye", "video", "bohat", "achi", "hai")),
        ):
            with self.subTest(text=text):
                words = [
                    ExportCaptionWord(word=word, start=index, end=index + 1)
                    for index, word in enumerate(expected_words)
                ]
                ass = build_ass(
                    [
                        ExportCaptionSegment(
                            start=0,
                            end=float(len(words)),
                            text=text,
                            words=words,
                        )
                    ],
                    CaptionExportStyle(caption_direction="ltr"),
                    360,
                    640,
                )
                positions = [ass.find(word) for word in expected_words]
                self.assertTrue(all(position >= 0 for position in positions))
                self.assertEqual(positions, sorted(positions))
                self.assertNotIn("\u200f", ass)

    def test_build_ass_rejects_invalid_word_timing(self):
        with self.assertRaisesRegex(ValidationError, "ends after its caption"):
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
        self.assertIn(r"\pos(200,240)", ass)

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

    def test_build_ass_applies_wrapping_and_decoration_style(self):
        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="one two three four",
                    words=[
                        ExportCaptionWord(word="one", start=0, end=0.25),
                        ExportCaptionWord(word="two", start=0.25, end=0.5),
                        ExportCaptionWord(word="three", start=0.5, end=0.75),
                        ExportCaptionWord(word="four", start=0.75, end=1),
                    ],
                )
            ],
            CaptionExportStyle(
                words_per_line=2,
                word_layout="center-pop",
                background_color="#102030",
                background_opacity=50,
                outline_color="#abcdef",
                outline_width=4,
                shadow_color="#000001",
                shadow_blur=8,
                text_shadow=True,
            ),
            1920,
            1080,
        )

        self.assertIn(r"\N", ass)
        self.assertIn(r"\bord4.00", ass)
        self.assertIn(r"\3c&Hefcdab&", ass)
        self.assertIn(r"\shad2.00", ass)
        self.assertIn(r"\4c&H80302010&", ass)
        self.assertIn(r"\blur8.00", ass)
        self.assertIn(r"\fscx140\fscy140", ass)
        dialogue_lines = [line for line in ass.splitlines() if line.startswith("Dialogue:")]
        self.assertTrue(any(r"\blur8.00" in line and r"\1c&H010000&" in line for line in dialogue_lines))
        self.assertTrue(any(r"\blur0" in line and r"\1c&HFFFFFF&" in line for line in dialogue_lines))

    def test_build_ass_isolates_shadow_from_foreground(self):
        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="shadow",
                    words=[ExportCaptionWord(word="shadow", start=0, end=1)],
                )
            ],
            CaptionExportStyle(text_shadow=True, shadow_color="#112233", shadow_blur=6),
            1920,
            1080,
        )
        dialogue_lines = [line for line in ass.splitlines() if line.startswith("Dialogue:")]
        self.assertEqual(len(dialogue_lines), 2)
        self.assertIn(r"\1c&H332211&", dialogue_lines[0])
        self.assertIn(r"\blur6.00", dialogue_lines[0])
        self.assertIn(r"\3a&HFF&\4a&HFF&", dialogue_lines[0])
        self.assertIn(r"\1c&HFFFFFF&", dialogue_lines[1])
        self.assertIn(r"\blur0", dialogue_lines[1])
        self.assertNotIn(r"\blur6.00", dialogue_lines[1])
        self.assertEqual(dialogue_lines[0].split(",", 3)[1:3], dialogue_lines[1].split(",", 3)[1:3])

    def test_build_ass_disables_only_background_fill_at_zero_opacity(self):
        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="outline",
                    words=[ExportCaptionWord(word="outline", start=0, end=1)],
                )
            ],
            CaptionExportStyle(background_opacity=0, outline_width=4),
            1920,
            1080,
        )
        self.assertIn("Style: Default,", ass)
        self.assertIn(",0,1,4.00,0.00,", ass)
        self.assertIn(r"\3c&H000000&\bord4.00\4a&HFF&", ass)
        self.assertNotIn(r"\4c&HFF000000&", ass)

    def test_build_ass_preserves_requested_position_at_frame_edges(self):
        cases = (("left", 0, 50), ("right", 100, 50), ("top", 50, 0), ("bottom", 50, 100))
        for name, position_x, position_y in cases:
            with self.subTest(edge=name):
                ass = build_ass(
                    [
                        ExportCaptionSegment(
                            start=0,
                            end=1,
                            text="a long caption that needs containment",
                            words=[
                                ExportCaptionWord(word="a", start=0, end=1),
                                ExportCaptionWord(word="long", start=0, end=1),
                                ExportCaptionWord(word="caption", start=0, end=1),
                                ExportCaptionWord(word="that", start=0, end=1),
                                ExportCaptionWord(word="needs", start=0, end=1),
                                ExportCaptionWord(word="containment", start=0, end=1),
                            ],
                            position_x=position_x,
                            position_y=position_y,
                        )
                    ],
                    CaptionExportStyle(words_per_line=2),
                    1920,
                    1080,
                )
                match = re.search(r"\\pos\((\d+),(\d+)\)", ass)
                self.assertIsNotNone(match)
                x, y = (int(value) for value in match.groups())
                self.assertEqual(x, round(position_x / 100 * 1920))
                self.assertEqual(y, round(position_y / 100 * 1080))

    def test_build_ass_contains_portrait_multiline_caption(self):
        ass = build_ass(
            [
                ExportCaptionSegment(
                    start=0,
                    end=1,
                    text="one two three four five six",
                    words=[
                        ExportCaptionWord(word=value, start=0, end=1)
                        for value in ("one", "two", "three", "four", "five", "six")
                    ],
                    position_x=98,
                    position_y=98,
                )
            ],
            CaptionExportStyle(words_per_line=2),
            1080,
            1920,
        )
        self.assertIn(r"\pos(1058,1882)", ass)
        self.assertIn(r"\pos(", ass)

    def test_build_ass_supports_additional_transitions(self):
        for transition, expected in (
            ("Bounce", r"\fscx75\fscy75"),
            ("Word Pop", r"\fscx70\fscy70"),
        ):
            with self.subTest(transition=transition):
                ass = build_ass(
                    [
                        ExportCaptionSegment(
                            start=0,
                            end=1,
                            text="word",
                            words=[ExportCaptionWord(word="word", start=0, end=1)],
                        )
                    ],
                    CaptionExportStyle(active_transition=transition),
                    1920,
                    1080,
                )
                self.assertIn(expected, ass)

    def test_build_ass_matches_all_word_layouts(self):
        words = [
            ExportCaptionWord(word="one", start=0, end=0.25),
            ExportCaptionWord(word="two", start=0.25, end=0.5),
            ExportCaptionWord(word="three", start=0.5, end=0.75),
            ExportCaptionWord(word="four", start=0.75, end=1),
        ]
        segment = ExportCaptionSegment(start=0, end=1, text="one two three four", words=words)

        expectations = {
            "uniform": (r"\fscx140\fscy140", False),
            "center-pop": (r"\fscx140\fscy140", True),
            "first-pop": (r"\fscx140\fscy140", True),
            "last-pop": (r"\fscx140\fscy140", True),
            "alternate-color": (r"\fscx120\fscy120", True),
            "staggered": (r"\fscx120\fscy120", True),
        }
        for layout, (scale_tag, has_emphasis) in expectations.items():
            with self.subTest(layout=layout):
                ass = build_ass([segment], CaptionExportStyle(word_layout=layout), 1920, 1080)
                if layout == "uniform":
                    self.assertNotIn(scale_tag, ass)
                else:
                    self.assertIn(scale_tag, ass)
                if has_emphasis:
                    self.assertIn(r"\1c&H5ec522&", ass)

    def test_build_ass_uses_word_pop_for_each_active_word_and_half_open_boundaries(self):
        segment = ExportCaptionSegment(
            start=0,
            end=2,
            text="one two",
            words=[
                ExportCaptionWord(word="one", start=0, end=1),
                ExportCaptionWord(word="two", start=1, end=2),
            ],
        )
        ass = build_ass([segment], CaptionExportStyle(active_transition="Word Pop"), 1920, 1080)

        self.assertEqual(ass.count(r"\fscx70\fscy70"), 2)
        self.assertEqual(ass.count(r"\1c&H5ec522&"), 2)

    def test_build_ass_does_not_overlap_moved_word_highlights_at_boundaries(self):
        segment = ExportCaptionSegment(
            start=0,
            end=2,
            text="one two",
            words=[
                ExportCaptionWord(word="one", start=0, end=1, position_x=25, position_y=50),
                ExportCaptionWord(word="two", start=1, end=2, position_x=75, position_y=50),
            ],
        )
        dialogue_lines = [
            line
            for line in build_ass([segment], CaptionExportStyle(), 1920, 1080).splitlines()
            if line.startswith("Dialogue:")
        ]

        self.assertEqual(len(dialogue_lines), 6)
        emphasis = r"\1c&H5ec522&"
        self.assertEqual([line.count(emphasis) for line in dialogue_lines[:3]], [0, 1, 0])
        self.assertEqual([line.count(emphasis) for line in dialogue_lines[3:]], [0, 0, 1])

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
        self.assertIn(r"\pos(1080,0)", ass)


if __name__ == "__main__":
    unittest.main()