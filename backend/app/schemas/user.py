from uuid import UUID

from pydantic import BaseModel


class CurrentUser(BaseModel):
    id: UUID


class SessionResponse(BaseModel):
    user_id: UUID