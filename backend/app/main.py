import asyncio
import logging
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Response, status
from fastapi.middleware.cors import CORSMiddleware
from supabase import create_client

from app.api.routes.auth import router as auth_router
from app.api.routes.video import router as videos_router
from app.api.routes.caption import router as captions_router
from app.core.config import get_settings

logger = logging.getLogger(__name__)

# Time given to the worker to finish on shutdown. Render sends SIGKILL after 30 seconds.
WORKER_SHUTDOWN_TIMEOUT_SECONDS = 20.0


def _run_embedded_worker(stop_event: threading.Event) -> None:
    """Thread target: run the caption worker inside the API process."""
    try:
        from app.workers.caption_worker import run_worker

        settings = get_settings()
        # The worker gets its own Supabase client so that it does not share
        # connections with the API requests running in other threads.
        client = create_client(
            settings.supabase_url,
            settings.supabase_service_role_key,
        )
        run_worker(stop_event, client)
    except Exception:
        logger.exception("Embedded caption worker stopped unexpectedly")


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.caption_worker_thread = None
    if not get_settings().run_worker_in_api:
        yield
        return

    from app.workers.caption_worker import configure_logging

    configure_logging()
    # httpx logs every Supabase poll at INFO, which would bury the useful logs.
    logging.getLogger("httpx").setLevel(logging.WARNING)

    stop_event = threading.Event()
    worker_thread = threading.Thread(
        target=_run_embedded_worker,
        args=(stop_event,),
        name="caption-worker",
        daemon=True,
    )
    app.state.caption_worker_thread = worker_thread
    worker_thread.start()
    try:
        yield
    finally:
        stop_event.set()
        await asyncio.to_thread(worker_thread.join, WORKER_SHUTDOWN_TIMEOUT_SECONDS)
        if worker_thread.is_alive():
            logger.warning("Caption worker was still busy when the API shut down")


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="PakCut API",
        version="1.0.0",
        lifespan=lifespan,
    )

    # CORS configuration for local development and production
    configured_origins = (
        list(settings.cors_origins_list)
        if hasattr(settings, "cors_origins_list")
        else []
    )

    # Remove wildcard because credentials are enabled
    cors_origins = [
        origin.strip().rstrip("/")
        for origin in configured_origins
        if origin.strip() != "*"
    ]

    # Allowed frontend origins
    cors_origins.extend([
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://192.168.56.1:3000",
        "https://pakcut.vercel.app",
        "https://pakcut-fyp-frontend-git-main-pak-cut.vercel.app",
    ])

    # Remove duplicate origins
    cors_origins = list(dict.fromkeys(cors_origins))

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cors_origins,
        allow_credentials=True,
        allow_methods=[
            "GET",
            "POST",
            "PUT",
            "DELETE",
            "OPTIONS",
            "PATCH",
        ],
        allow_headers=["*"],
        expose_headers=["*"],
    )

    @app.get("/")
    async def root():
        return {"message": "PakCut API is running"}

    @app.get("/health")
    async def health(response: Response) -> dict[str, str]:
        if not settings.run_worker_in_api:
            return {"status": "ok", "worker": "disabled"}
        worker_thread = getattr(app.state, "caption_worker_thread", None)
        if worker_thread is not None and worker_thread.is_alive():
            return {"status": "ok", "worker": "running"}
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return {"status": "error", "worker": "stopped"}

    # Register API routers
    app.include_router(auth_router)
    app.include_router(videos_router)
    app.include_router(captions_router)

    return app


app = create_app()