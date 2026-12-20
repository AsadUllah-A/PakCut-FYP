import unittest
from uuid import uuid4

from pydantic import ValidationError

from app.schemas.caption import TimelineSegmentEdit
from app.services.caption_timeline import build_timeline_segments


class CaptionTimelineTests(unittest.TestCase):
    def test_enrichment_fields_persist_only_for_the_caption_text_they_describe(self):
        matching = TimelineSegmentEdit(
            id="caption-1",
            start=0,
            end=1,
            text="کباب",
            roman_text="Kabab",
            urdu_text="کباب",
            emphasis="Kabab",
            enriched_from="کباب",
        )
        stale = TimelineSegmentEdit(
            id="caption-2",
            start=1,
            end=2,
            text="چکن",
            roman_text="Kabab",
            urdu_text="کباب",
            emphasis="Kabab",
            enriched_from="کباب",
        )

        saved = build_timeline_segments([matching, stale])

        self.assertEqual(saved[0]["roman_text"], "Kabab")
        self.assertEqual(saved[0]["enriched_from"], "کباب")
        self.assertNotIn("roman_text", saved[1])
        self.assertNotIn("urdu_text", saved[1])
        self.assertNotIn("emphasis", saved[1])
        self.assertNotIn("enriched_from", saved[1])

    def test_user_emphasis_survives_text_edits_and_removed_state_round_trips(self):
        edited = TimelineSegmentEdit(
            id="edited",
            start=0,
            end=1,
            text="new caption",
            roman_text="stale",
            urdu_text="پرانا",
            emphasis="typed word",
            enriched_from="old caption",
            emphasis_source="user",
            emphasis_anchor_word_id="word-1",
            emphasis_anchor_time=0.25,
            words=[
                {
                    "id": "word-1",
                    "word": "new",
                    "start": 0,
                    "end": 0.5,
                },
                {
                    "id": "word-2",
                    "word": "caption",
                    "start": 0.5,
                    "end": 1,
                },
            ],
        )
        removed = TimelineSegmentEdit(
            id="removed",
            start=1,
            end=2,
            text="removed noun",
            emphasis=None,
            emphasis_source="user",
            emphasis_removed=True,
            emphasis_anchor_word_id="word-3",
            emphasis_anchor_time=1,
            words=[
                {
                    "id": "word-3",
                    "word": "removed",
                    "start": 1,
                    "end": 1.5,
                },
                {
                    "id": "word-4",
                    "word": "noun",
                    "start": 1.5,
                    "end": 2,
                },
            ],
        )

        saved = build_timeline_segments([edited, removed])

        self.assertEqual(saved[0]["emphasis"], "typed word")
        self.assertEqual(saved[0]["emphasis_source"], "user")
        self.assertEqual(saved[0]["emphasis_anchor_word_id"], "word-1")
        self.assertEqual(saved[0]["emphasis_anchor_time"], 0.25)
        self.assertNotIn("urdu_text", saved[0])
        self.assertIsNone(saved[1]["emphasis"])
        self.assertTrue(saved[1]["emphasis_removed"])
        self.assertEqual(saved[1]["emphasis_source"], "user")

    def test_split_caption_segments_persist_as_adjacent_distinct_segments(self):
        segments = [
            TimelineSegmentEdit(
                id="caption-first",
                start=1,
                end=2,
                text="دھڑکن",
                words=[
                    {
                        "id": "word-dharkan",
                        "word": "دھڑکن",
                        "start": 1,
                        "end": 2,
                    }
                ],
            ),
            TimelineSegmentEdit(
                id="caption-original",
                start=0,
                end=1,
                text="نہیں",
                words=[
                    {
                        "id": "word-nahi",
                        "word": "نہیں",
                        "start": 0,
                        "end": 1,
                    }
                ],
            ),
        ]

        saved = build_timeline_segments(segments)

        saved_segments = [
            (segment["id"], segment["text"], segment["start"], segment["end"])
            for segment in saved
        ]
        self.assertEqual(
            saved_segments,
            [
                ("caption-original", "نہیں", 0, 1),
                ("caption-first", "دھڑکن", 1, 2),
            ],
        )
        self.assertEqual(
            [segment["words"][0]["id"] for segment in saved],
            ["word-nahi", "word-dharkan"],
        )

    def test_build_timeline_persists_word_styles_and_split_boundaries(self):
        font_asset_id = uuid4()
        segment = TimelineSegmentEdit(
            id="segment-1",
            start=0,
            end=3,
            text="آج پاکستان جا رہے",
            words=[
                {
                    "id": "word-1",
                    "word": "آج",
                    "start": 0,
                    "end": 0.5,
                },
                {
                    "id": "word-2",
                    "word": "پاکستان",
                    "start": 0.5,
                    "end": 1.5,
                    "line_break_before": True,
                    "line_break_after": True,
                    "font_family": "Noto Sans Arabic",
                    "font_weight": 600,
                    "text_size": 48,
                    "color": "#12abef",
                    "font_asset_id": font_asset_id,
                },
                {
                    "id": "word-3",
                    "word": "جا",
                    "start": 1.5,
                    "end": 2,
                },
            ],
        )

        saved = build_timeline_segments([segment])[0]
        selected_word = saved["words"][1]

        self.assertEqual(selected_word["id"], "word-2")
        self.assertEqual(selected_word["word"], "پاکستان")
        self.assertEqual((selected_word["start"], selected_word["end"]), (0.5, 1.5))
        self.assertTrue(selected_word["line_break_before"])
        self.assertTrue(selected_word["line_break_after"])
        self.assertEqual(selected_word["font_family"], "Noto Sans Arabic")
        self.assertEqual(selected_word["font_weight"], 600)
        self.assertEqual(selected_word["text_size"], 48)
        self.assertEqual(selected_word["color"], "#12abef")
        self.assertEqual(selected_word["font_asset_id"], str(font_asset_id))

    def test_word_style_values_are_validated(self):
        with self.assertRaises(ValidationError):
            TimelineSegmentEdit(
                id="segment-1",
                start=0,
                end=1,
                text="word",
                words=[
                    {
                        "id": "word-1",
                        "word": "word",
                        "start": 0,
                        "end": 1,
                        "text_size": 0,
                    }
                ],
            )

        with self.assertRaises(ValidationError):
            TimelineSegmentEdit(
                id="segment-1",
                start=0,
                end=1,
                text="word",
                words=[
                    {
                        "id": "word-1",
                        "word": "word",
                        "start": 0,
                        "end": 1,
                        "color": "red",
                    }
                ],
            )


if __name__ == "__main__":
    unittest.main()
