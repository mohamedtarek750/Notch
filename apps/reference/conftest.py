import pytest

from apps.core.middleware import tenant_context


@pytest.fixture
def tenant_ctx():
    with tenant_context():
        yield
