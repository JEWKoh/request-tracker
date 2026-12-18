from fastapi import Request

from workflow.routes.errors import payload_too_large

MAX_BODY_BYTES = 10 * 1024


async def read_body(request: Request, limit: int = MAX_BODY_BYTES) -> bytes:
    """Read the request body. Stops and raises 413 as soon as the declared or the received size is over the limit."""
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > limit:
        raise payload_too_large()

    chunks: list[bytes] = []
    received = 0
    async for chunk in request.stream():
        received += len(chunk)
        if received > limit:
            raise payload_too_large()
        chunks.append(chunk)
    return b"".join(chunks)
