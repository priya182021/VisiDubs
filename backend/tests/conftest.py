import os
import uuid

import pytest
import requests


@pytest.fixture(scope="session")
def base_url():
    value = os.environ.get("REACT_APP_BACKEND_URL")
    if not value:
        pytest.skip("REACT_APP_BACKEND_URL is not set")
    return value.rstrip("/")


@pytest.fixture(scope="session")
def api_client():
    session = requests.Session()
    session.headers.update({"Accept": "application/json"})
    return session


@pytest.fixture(scope="session")
def auth_context(api_client, base_url):
    """Register and authenticate a throwaway test user for protected API flows."""
    email = f"test_api_{uuid.uuid4().hex[:10]}@example.com"
    password = "Pass1234!"
    register_payload = {
        "name": "TEST_API_User",
        "email": email,
        "password": password,
    }

    register_response = api_client.post(f"{base_url}/api/auth/register", json=register_payload, timeout=40)
    assert register_response.status_code == 200
    register_data = register_response.json()
    assert isinstance(register_data.get("token"), str) and register_data["token"]
    assert register_data["user"]["email"] == email

    token = register_data["token"]
    api_client.headers.update({"Authorization": f"Bearer {token}"})

    return {
        "email": email,
        "password": password,
        "token": token,
        "user": register_data["user"],
    }
