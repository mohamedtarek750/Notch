"""Helpers for tests that connect as the engine role or run the engine process (T-07).

They need the cluster role `notch_engine` (db/sql/engine-role.sql) and its password in
NOTCH_ENGINE_DB_PASSWORD; without them those tests are skipped with that reason.
"""

import os
import shutil
import subprocess
from pathlib import Path
from urllib.parse import quote

import psycopg
import pytest
from django.conf import settings
from django.db import connection

ENGINE_DIR = Path(os.environ.get("NOTCH_TEST_ENGINE_DIR", Path(settings.BASE_DIR) / "engine"))


def engine_password():
    password = os.environ.get("NOTCH_ENGINE_DB_PASSWORD")
    if not password:
        pytest.skip("NOTCH_ENGINE_DB_PASSWORD is not set (engine role, db/sql/engine-role.sql)")
    return password


def engine_params():
    db = connection.settings_dict
    return {"host": db["HOST"], "port": db["PORT"], "dbname": db["NAME"], "user": "notch_engine",
            "password": engine_password()}


@pytest.fixture
def engine_conn():
    with psycopg.connect(**engine_params(), autocommit=True) as conn:
        yield conn


def run_engine_once(timeout=120, upload_dir=None):
    params = engine_params()
    if not shutil.which("node") or not (ENGINE_DIR / "node_modules").is_dir():
        pytest.skip("node or engine/node_modules missing (run npm ci in engine/)")
    url = (f"postgresql://{params['user']}:{quote(params['password'], safe='')}@{params['host']}:{params['port']}/"
           f"{params['dbname']}")
    env = {**os.environ, "ENGINE_DATABASE_URL": url, "LLM_PROVIDER": "fake",
           "NOTCH_TENANT_ID": settings.NOTCH_TENANT_ID, "CONSENT_VERSION": settings.CONSENT_VERSION}
    if upload_dir is not None:
        env["MATERIAL_UPLOAD_DIR"] = str(upload_dir)
    for key in ("GEMINI_API_KEY", "OPENAI_API_KEY"):
        env.pop(key, None)
    done = subprocess.run(
        ["node", "--import", "tsx", "--import", "./src/hooks/register.mjs", "src/main.ts", "--once"],
        cwd=ENGINE_DIR, env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=timeout,
    )
    assert done.returncode == 0, done.stderr[-2000:]
    return done

