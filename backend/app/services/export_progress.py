"""Progress of running video exports, kept in memory.

The API runs as a single process, so the request that renders a video and the requests that
ask for its progress share this memory. Nothing is stored after an export ends.
"""

from __future__ import annotations

from threading import Lock

# Share of the progress bar for each stage. Rendering takes almost all of the time.
PREPARING_START = 1
RENDERING_START = 8
SAVING_START = 92
SAVING_END = 99


class ExportProgress:
    """Progress of one export. The percentage never goes backwards."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._stage = "queued"
        self._percent = 0
        self._uploaded_bytes = 0

    def snapshot(self) -> tuple[str, int]:
        with self._lock:
            return self._stage, self._percent

    def _set(self, stage: str, percent: float) -> None:
        with self._lock:
            self._stage = stage
            self._percent = max(self._percent, min(SAVING_END, int(percent)))

    def preparing(self, fraction: float = 0.0) -> None:
        self._set("preparing", PREPARING_START + (RENDERING_START - PREPARING_START) * fraction)

    def rendering(self, fraction: float = 0.0) -> None:
        self._set("rendering", RENDERING_START + (SAVING_START - RENDERING_START) * fraction)

    def saving(self, fraction: float = 0.0) -> None:
        self._set("saving", SAVING_START + (SAVING_END - SAVING_START) * fraction)

    def add_uploaded_bytes(self, count: int, total: int) -> None:
        """Upload callback. May be called from several threads."""
        with self._lock:
            self._uploaded_bytes += count
            uploaded = self._uploaded_bytes
        self.saving(min(1.0, uploaded / total) if total > 0 else 1.0)


_running: dict[tuple[str, str], ExportProgress] = {}
_running_guard = Lock()


def start_export_progress(user_id: str, video_id: str) -> ExportProgress:
    progress = ExportProgress()
    with _running_guard:
        _running[(user_id, video_id)] = progress
    return progress


def finish_export_progress(user_id: str, video_id: str) -> None:
    with _running_guard:
        _running.pop((user_id, video_id), None)


def get_export_progress(user_id: str, video_id: str) -> tuple[str, int]:
    """Stage and percentage, or ``("idle", 0)`` when this user is not exporting this video."""
    with _running_guard:
        progress = _running.get((user_id, video_id))
    return progress.snapshot() if progress else ("idle", 0)