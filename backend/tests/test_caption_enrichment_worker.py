import unittest
from unittest.mock import patch

from app.services.caption_enrichment import EnrichedCaption
from app.workers.caption_worker import process_enrichment_job


class FakeEnrichmentRepository:
    def __init__(self):
        self.applied = None
        self.failed = None

    def renew_lease(self, *_args):
        return None

    def apply_results(self, job_id, worker_id, results):
        self.applied = (job_id, worker_id, results)

    def fail(self, job_id, worker_id, error):
        self.failed = (job_id, worker_id, error)


class CaptionEnrichmentWorkerTests(unittest.TestCase):
    @patch("app.workers.caption_worker.enrich_captions")
    def test_worker_applies_complete_enrichment_results(self, enrich):
        enrich.return_value = [
            EnrichedCaption(
                id="segment-1",
                source_text="کباب",
                roman_text="Kabab",
                urdu_text="کباب",
                emphasis="Kabab",
            )
        ]
        repository = FakeEnrichmentRepository()
        job = {
            "id": "enrichment-1",
            "worker_id": "worker-1",
            "captions": [{"id": "segment-1", "text": "کباب"}],
        }

        process_enrichment_job(job, repository)

        self.assertEqual(repository.applied[0:2], ("enrichment-1", "worker-1"))
        self.assertEqual(repository.applied[2][0]["source_text"], "کباب")
        self.assertIsNone(repository.failed)

    @patch(
        "app.workers.caption_worker.enrich_captions",
        side_effect=RuntimeError("malformed response"),
    )
    def test_worker_marks_failed_without_applying_partial_results(self, _enrich):
        repository = FakeEnrichmentRepository()
        job = {
            "id": "enrichment-1",
            "worker_id": "worker-1",
            "captions": [{"id": "segment-1", "text": "کباب"}],
        }

        process_enrichment_job(job, repository)

        self.assertIsNone(repository.applied)
        self.assertEqual(repository.failed[0:2], ("enrichment-1", "worker-1"))

    def test_worker_rejects_malformed_queued_input(self):
        repository = FakeEnrichmentRepository()
        job = {
            "id": "enrichment-1",
            "worker_id": "worker-1",
            "captions": [{"id": "segment-1"}],
        }

        process_enrichment_job(job, repository)

        self.assertIsNone(repository.applied)
        self.assertIsNotNone(repository.failed)


if __name__ == "__main__":
    unittest.main()
