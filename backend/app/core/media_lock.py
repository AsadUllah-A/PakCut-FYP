"""Process-wide lock for memory-heavy media work.

A caption job and a video export each run FFmpeg. On a small host (512 MB RAM) they
must not overlap when the caption worker shares the API process.
"""

from threading import Lock

media_work_lock = Lock()