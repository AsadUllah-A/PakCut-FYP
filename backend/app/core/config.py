from functools import lru_cache

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict  # type: ignore[import-not-found]


class Settings(BaseSettings):
    supabase_url: str
    supabase_service_role_key: str
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    
    # Deepgram Configuration
    deepgram_api_key: str = ""
    deepgram_model: str = "nova-3"
    deepgram_timeout_seconds: float = Field(default=120.0, gt=0)

    # Legacy Caption Settings (Maintained for DB constraint and schema compatibility)
    caption_model_name: str = "nova-3-general"
    caption_device: str = "cpu"
    caption_compute_type: str = "int8"
    caption_language: str = "auto"
    caption_method: str = "transliterate"
    caption_max_duration_seconds: float = 7200.0
    caption_max_file_size_bytes: int = 524288000
    custom_font_max_file_size_bytes: int = 10485760
    caption_max_concurrent_jobs: int = 1
    caption_job_timeout_seconds: int = 1800
    caption_max_attempts: int = 3
    caption_retry_delay_seconds: int = 30
    caption_worker_poll_seconds: int = 5
    # Keep worker liveness detection bounded; the heartbeat renews this lease.
    caption_worker_lease_seconds: int = 60
    # Run the caption worker as a background thread of the API process (used on Render).
    # Keep this false wherever the worker is started as its own process.
    run_worker_in_api: bool = False
    ffmpeg_binary: str = "ffmpeg"
    ffprobe_binary: str = "ffprobe"

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()