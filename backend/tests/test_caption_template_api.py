import unittest
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import Mock, patch

from fastapi import HTTPException

from app.api.routes.caption import get_caption_template_status, select_caption_template
from app.schemas.caption import CaptionTemplateSelectionRequest


class CaptionTemplateApiTests(unittest.IsolatedAsyncioTestCase):
    @patch("app.api.routes.caption.supabase")
    @patch("app.api.routes.caption.CaptionEnrichmentRepository")
    @patch("app.api.routes.caption.CaptionJobRepository")
    @patch("app.api.routes.caption.get_settings")
    async def test_selecting_noun_pop_owner_filters_and_queues_current_text(
        self, get_settings, caption_repository_class, enrichment_repository_class, db
    ):
        query = Mock()
        query.update.return_value = query
        query.eq.return_value = query
        query.select.return_value = query
        query.execute.return_value = SimpleNamespace(
            data=[{"id": "video-1", "template_id": "noun_pop"}]
        )
        db.table.return_value = query
        get_settings.return_value.caption_max_duration_seconds = 7200

        captions = caption_repository_class.return_value
        captions.latest.return_value = {
            "id": "caption-job-1",
            "status": "completed",
        }
        captions.get_timeline_edits.return_value = None
        captions.segments.return_value = [
            {"start": 0.0, "end": 1.0, "text": "کباب", "words": []}
        ]
        enrichment = enrichment_repository_class.return_value
        enrichment.find_active.return_value = None
        enrichment.create.return_value = {
            "id": "enrichment-1",
            "status": "queued",
            "attempts": 0,
            "updated_at": datetime.now(timezone.utc),
        }

        response = await select_caption_template(
            "video-1",
            CaptionTemplateSelectionRequest(template_id="noun_pop"),
            SimpleNamespace(id="user-1"),
        )

        self.assertEqual(response.template_id, "noun_pop")
        self.assertEqual(response.status, "queued")
        self.assertEqual(
            enrichment.create.call_args.kwargs["captions"],
            [{"id": "segment-1", "text": "کباب"}],
        )
        self.assertEqual(
            [call.args for call in query.eq.call_args_list],
            [
                ("id", "video-1"),
                ("user_id", "user-1"),
                ("id", "video-1"),
                ("user_id", "user-1"),
            ],
        )

    @patch("app.api.routes.caption.supabase")
    async def test_unknown_template_is_rejected_before_database_update(self, db):
        with self.assertRaises(HTTPException) as raised:
            await select_caption_template(
                "video-1",
                CaptionTemplateSelectionRequest(template_id="not-a-template"),
                SimpleNamespace(id="user-1"),
            )

        self.assertEqual(raised.exception.status_code, 422)
        db.table.assert_not_called()

    @patch("app.api.routes.caption.supabase")
    @patch("app.api.routes.caption.CaptionEnrichmentRepository")
    @patch("app.api.routes.caption.CaptionJobRepository")
    async def test_status_requeues_captions_changed_during_completed_job(
        self, caption_repository_class, enrichment_repository_class, db
    ):
        query = Mock()
        query.eq.return_value = query
        query.select.return_value = query
        query.maybe_single.return_value.execute.return_value = SimpleNamespace(
            data={"id": "video-1", "template_id": "noun_pop"}
        )
        db.table.return_value = query

        enrichment = enrichment_repository_class.return_value
        enrichment.find_active.return_value = None
        enrichment.latest.return_value = {
            "id": "enrichment-1",
            "status": "completed",
            "attempts": 1,
        }
        enrichment.create.return_value = {
            "id": "enrichment-2",
            "status": "queued",
            "attempts": 0,
        }

        captions = caption_repository_class.return_value
        captions.latest.return_value = {"id": "caption-job-1", "status": "completed"}
        captions.get_timeline_edits.return_value = {
            "version": 4,
            "segments": [
                {"id": "segment-1", "text": "کباب بدل گیا", "enriched_from": "کباب"}
            ],
        }

        response = await get_caption_template_status(
            "video-1",
            SimpleNamespace(id="user-1"),
        )

        self.assertEqual(response.status, "queued")
        self.assertEqual(
            enrichment.create.call_args.kwargs["captions"],
            [{"id": "segment-1", "text": "کباب بدل گیا"}],
        )


if __name__ == "__main__":
    unittest.main()
