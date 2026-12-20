
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.auth import router as auth_router
from app.api.routes.video import router as videos_router
from app.api.routes.caption import router as captions_router
from app.core.config import get_settings


def create_app() -> FastAPI:
    settings = get_settings()

    app = FastAPI(
        title="PakCut API",
        version="1.0.0",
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

    # Register API routers
    app.include_router(auth_router)
    app.include_router(videos_router)
    app.include_router(captions_router)

    return app


app = create_app()
