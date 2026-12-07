import importlib


def test_csrf_trusted_origins_are_environment_configured_in_base_and_inherited(monkeypatch):
    monkeypatch.setenv(
        "DJANGO_CSRF_TRUSTED_ORIGINS",
        "http://127.0.0.1:3008, https://portal.example",
    )
    from config.settings import base, dev, prod

    importlib.reload(base)
    importlib.reload(dev)
    importlib.reload(prod)

    expected = ["http://127.0.0.1:3008", "https://portal.example"]
    assert base.CSRF_TRUSTED_ORIGINS == expected
    assert dev.CSRF_TRUSTED_ORIGINS == expected
    assert prod.CSRF_TRUSTED_ORIGINS == expected


def test_csrf_trusted_origins_default_to_empty(monkeypatch):
    monkeypatch.delenv("DJANGO_CSRF_TRUSTED_ORIGINS", raising=False)
    from config.settings import base

    importlib.reload(base)
    assert base.CSRF_TRUSTED_ORIGINS == []
