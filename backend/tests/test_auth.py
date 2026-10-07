import time
import unittest
from unittest.mock import MagicMock, patch
from uuid import uuid4

import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app


class TestAuthFlow(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.settings = get_settings()
        cls.app = create_app()
        cls.client = TestClient(cls.app, raise_server_exceptions=False)

        # Generate EC P-256 keypair for ES256 tests
        cls.private_key = ec.generate_private_key(ec.SECP256R1())
        cls.public_key = cls.private_key.public_key()
        cls.kid = "test-key-id"

    def _create_token(
        self,
        sub: str,
        issuer: str | None = None,
        audience: str = "authenticated",
        expires_in: int = 3600,
        headers: dict | None = None,
        key=None,
    ) -> str:
        now = int(time.time())
        settings = get_settings()
        iss = issuer or f"{settings.supabase_url.rstrip('/')}/auth/v1"
        payload = {
            "sub": sub,
            "aud": audience,
            "iss": iss,
            "iat": now,
            "exp": now + expires_in,
        }
        token_headers = {"kid": self.kid}
        if headers:
            token_headers.update(headers)
        signing_key = key or self.private_key
        return jwt.encode(payload, signing_key, algorithm="ES256", headers=token_headers)

    def test_missing_token_returns_401(self):
        response = self.client.get("/api/auth/session")
        self.assertEqual(response.status_code, 401)
        data = response.json()
        self.assertIn("detail", data)

    def test_malformed_token_returns_401(self):
        response = self.client.get(
            "/api/auth/session",
            headers={"Authorization": "Bearer malformed.token.value"},
        )
        self.assertEqual(response.status_code, 401)
        data = response.json()
        self.assertEqual(data.get("detail"), "Invalid authentication token")

    def test_expired_token_returns_401(self):
        test_uuid = str(uuid4())
        expired_token = self._create_token(sub=test_uuid, expires_in=-300)

        # Mock PyJWKClient to return the matching public key
        mock_jwk_client = MagicMock()
        mock_signing_key = MagicMock()
        mock_signing_key.key = self.public_key
        mock_jwk_client.get_signing_key_from_jwt.return_value = mock_signing_key

        with patch("app.core.security.get_jwks_client", return_value=mock_jwk_client):
            response = self.client.get(
                "/api/auth/session",
                headers={"Authorization": f"Bearer {expired_token}"},
            )

        self.assertEqual(response.status_code, 401)
        data = response.json()
        self.assertEqual(data.get("detail"), "Authentication token has expired")

    def test_wrong_issuer_returns_401(self):
        test_uuid = str(uuid4())
        invalid_iss_token = self._create_token(
            sub=test_uuid,
            issuer="https://malicious-issuer.com/auth/v1",
        )

        mock_jwk_client = MagicMock()
        mock_signing_key = MagicMock()
        mock_signing_key.key = self.public_key
        mock_jwk_client.get_signing_key_from_jwt.return_value = mock_signing_key

        with patch("app.core.security.get_jwks_client", return_value=mock_jwk_client):
            response = self.client.get(
                "/api/auth/session",
                headers={"Authorization": f"Bearer {invalid_iss_token}"},
            )

        self.assertEqual(response.status_code, 401)
        data = response.json()
        self.assertEqual(data.get("detail"), "Invalid authentication token")

    def test_wrong_audience_returns_401(self):
        test_uuid = str(uuid4())
        invalid_aud_token = self._create_token(
            sub=test_uuid,
            audience="invalid_audience",
        )

        mock_jwk_client = MagicMock()
        mock_signing_key = MagicMock()
        mock_signing_key.key = self.public_key
        mock_jwk_client.get_signing_key_from_jwt.return_value = mock_signing_key

        with patch("app.core.security.get_jwks_client", return_value=mock_jwk_client):
            response = self.client.get(
                "/api/auth/session",
                headers={"Authorization": f"Bearer {invalid_aud_token}"},
            )

        self.assertEqual(response.status_code, 401)
        data = response.json()
        self.assertEqual(data.get("detail"), "Invalid authentication token")

    def test_valid_es256_token_returns_200_and_canonical_user_id(self):
        test_uuid = str(uuid4())
        valid_token = self._create_token(sub=test_uuid)

        mock_jwk_client = MagicMock()
        mock_signing_key = MagicMock()
        mock_signing_key.key = self.public_key
        mock_jwk_client.get_signing_key_from_jwt.return_value = mock_signing_key

        with patch("app.core.security.get_jwks_client", return_value=mock_jwk_client):
            response = self.client.get(
                "/api/auth/session",
                headers={"Authorization": f"Bearer {valid_token}"},
            )

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data.get("user_id"), test_uuid)

    def test_client_cannot_forge_identity_with_params(self):
        legitimate_uuid = str(uuid4())
        forged_uuid = str(uuid4())

        valid_token = self._create_token(sub=legitimate_uuid)

        mock_jwk_client = MagicMock()
        mock_signing_key = MagicMock()
        mock_signing_key.key = self.public_key
        mock_jwk_client.get_signing_key_from_jwt.return_value = mock_signing_key

        with patch("app.core.security.get_jwks_client", return_value=mock_jwk_client):
            # Attempt to pass query parameters pretending to be another user
            response = self.client.get(
                f"/api/auth/session?user_id={forged_uuid}",
                headers={"Authorization": f"Bearer {valid_token}"},
            )

        self.assertEqual(response.status_code, 200)
        data = response.json()
        # Identity MUST be the verified JWT sub, NOT the forged query param
        self.assertEqual(data.get("user_id"), legitimate_uuid)
        self.assertNotEqual(data.get("user_id"), forged_uuid)


if __name__ == "__main__":
    unittest.main()
