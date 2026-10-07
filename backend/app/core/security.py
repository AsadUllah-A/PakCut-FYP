from functools import lru_cache
from typing import Any

import jwt
from jwt import PyJWKClient

from app.core.config import get_settings


@lru_cache
def get_jwks_client() -> PyJWKClient:
    settings = get_settings()
    supabase_url = settings.supabase_url.rstrip("/")
    jwks_url = f"{supabase_url}/auth/v1/.well-known/jwks.json"

    return PyJWKClient(jwks_url, cache_keys=True)


def verify_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    supabase_url = settings.supabase_url.rstrip("/")

    try:
        jwks_client = get_jwks_client()
        signing_key = jwks_client.get_signing_key_from_jwt(token)

        payload = jwt.decode(
            token,
            signing_key.key,
            algorithms=["ES256"],
            audience="authenticated",
            issuer=f"{supabase_url}/auth/v1",
            options={
                "require": ["exp", "iss", "aud", "sub"],
                "verify_exp": True,
                "verify_iss": True,
                "verify_aud": True,
            },
        )

        user_id = payload.get("sub")
        if not user_id:
            raise ValueError("Token does not contain a user ID")

        return payload

    except jwt.ExpiredSignatureError as exc:
        raise ValueError("Authentication token has expired") from exc

    except (jwt.InvalidTokenError, jwt.PyJWKClientError) as exc:
        raise ValueError("Invalid authentication token") from exc

    except Exception as exc:
        raise ValueError("Unable to verify authentication token") from exc