from fastapi import APIRouter, Depends

from app.api.dependencies import get_current_user
from app.schemas.user import CurrentUser, SessionResponse

router = APIRouter(
    prefix="/api/auth",
    tags=["Auth"],
)


@router.get("/session", response_model=SessionResponse)
async def get_session(
    current_user: CurrentUser = Depends(get_current_user),
) -> SessionResponse:
    return SessionResponse(user_id=current_user.id)
