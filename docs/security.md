# Security review (documentation-based)

## Verified controls

- Protected API routes require an HTTP Bearer token.
- The token `sub` claim is parsed as a UUID.
- Video and caption queries include authenticated user ownership.
- R2 credentials are read server-side; the browser receives presigned URLs.
- Caption request models constrain method values and numeric fields.
- Caption tables have migration-defined owner triggers and RLS read policies.
- CORS origins are configurable rather than universally hard-coded.

## Potential risks and unverified controls

- The service-role key bypasses RLS, making application ownership checks critical; no penetration test verified every route.
- Upload type/content validation and R2 object size enforcement are not established by the backend evidence inspected here; browser extension checks are not a security boundary.
- Credentials, signed URL expiry, bucket policy, and key rotation are deployment concerns not verified in this repository.
- Worker logs and exception handling should be reviewed for sensitive media paths or provider details before production logging.
- Dependency and model provenance are pinned/partly constrained, but no supply-chain scanning or model checksum process is documented.
- CORS, rate limiting, request-body limits, and abuse controls have not been verified in a deployed environment.

This is not an exploitability finding or penetration test. Treat each unverified item as requiring safe manual review.
