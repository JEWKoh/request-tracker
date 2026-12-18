import hashlib
import hmac

SCHEME = "Bearer "


def _digest(value: str) -> bytes:
    return hashlib.sha256(value.encode()).digest()


def is_authorized(header: str | None, token: str) -> bool:
    """True only for the exact header `Bearer <token>`.

    Both tokens are hashed first, so the digests have the same length and the comparison takes the same
    time for any input.
    """
    if not token or not header or not header.startswith(SCHEME):
        return False
    presented = header[len(SCHEME):]
    if not presented:
        return False
    return hmac.compare_digest(_digest(presented), _digest(token))
