from fastapi import APIRouter, Depends

from app.api.dependencies import get_current_user
from app.schemas.user import CurrentUser


router = APIRouter(
    prefix="/api/videos",
    tags=["Videos"],
)


@router.get("/health")
async def videos_health(
    current_user: CurrentUser = Depends(get_current_user),
):
    return {"message": "Video API is working"}