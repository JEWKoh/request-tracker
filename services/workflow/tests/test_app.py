from fastapi.testclient import TestClient

from support import make_config
from workflow.routes.create_app import create_app


def test_T_3_2_health_returns_200_with_only_status_ok():
    client = TestClient(create_app(make_config()))

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_T_3_3_responses_carry_the_four_security_headers():
    client = TestClient(create_app(make_config()))

    response = client.get("/health")

    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert response.headers["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"
