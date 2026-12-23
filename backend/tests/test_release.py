"""No host configuration or network. Only the checked-in scripts are real."""

import json
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from checks.certificates import certificate

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def host(tmp_path):
    (tmp_path / "backend").mkdir()
    (tmp_path / "backend/.env").touch()
    (tmp_path / "scripts").mkdir()
    shutil.copy(ROOT / "deploy.sh", tmp_path)
    shutil.copy(ROOT / "scripts/release_check.py", tmp_path / "scripts")
    tls = tmp_path / "tls/live/api.exammaster.tech"
    tls.mkdir(parents=True)
    certificate(tls, "127.0.0.1")
    bin_dir = tmp_path / "commands"
    bin_dir.mkdir()
    (bin_dir / "python3").symlink_to(sys.executable)
    (bin_dir / "dirname").symlink_to(shutil.which("dirname"))
    for command, body in {
        "docker": """
echo "$@" >> commands.log
if [[ "$*" = 'compose config --format json' ]]; then printf '%s' "$CONFIG"; fi
if [[ "$*" = "$FAIL" ]]; then exit 4; fi
""",
        "sleep": "exit 0",
        "curl": """echo "probe" >>commands.log; printf '%s' "$HEALTH" """,
    }.items():
        entry = bin_dir / command
        entry.write_text("#!/bin/bash\n" + body)
        entry.chmod(0o700)
    settings = dict.fromkeys(
        ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY", "JWT_SECRET", "ADMIN_SECRET"],
        "secret-example",
    )
    settings.update(APP_ENV="production", SUPABASE_URL="https://database.invalid")
    config = {
        "services": {
            "backend": {"environment": settings},
            "nginx": {
                "volumes": [
                    {
                        "type": "bind",
                        "source": str(tmp_path / "tls"),
                        "target": "/etc/letsencrypt",
                        "read_only": True,
                    }
                ]
            },
        }
    }

    def run(*args, health="connected", fail=""):
        # The subprocess has no access to any real docker, curl, git, certbot or systemctl via PATH.
        outcome = subprocess.run(
            ["/bin/bash", str(tmp_path / "deploy.sh"), *args],
            cwd=tmp_path,
            timeout=15,
            env={
                "PATH": str(bin_dir),
                "CONFIG": json.dumps(config),
                "FAIL": fail,
                "HEALTH": json.dumps(
                    {"status": "ok", "supabase": health, "details": "secret-example"}
                ),
            },
            capture_output=True,
            text=True,
        )
        assert "secret-example" not in outcome.stdout + outcome.stderr
        return outcome, (tmp_path / "commands.log").read_text().splitlines()

    return run, settings, tls


def test_preflight_is_default_and_does_not_start_or_probe_the_stack(host):
    run, _, _ = host
    result, commands = run()
    assert result.returncode == 0, result.stderr
    assert commands == ["compose version", "compose config --format json"]


@pytest.mark.parametrize(
    "key", ["ADMIN_SECRET", "JWT_SECRET", "SUPABASE_SERVICE_ROLE_KEY", "APP_ENV"]
)
def test_release_stops_before_build_on_invalid_settings(host, key):
    run, settings, _ = host
    del settings[key]
    result, commands = run("--deploy")
    assert result.returncode and key in result.stderr
    assert not any("build" in cmd for cmd in commands)


def test_release_needs_both_matching_certificate_files(host):
    run, _, tls = host
    (tls / "privkey.pem").rename(tls / "not-here.pem")
    result, commands = run("--deploy")
    assert result.returncode and "certificate" in result.stderr
    assert not any("build" in cmd for cmd in commands)


@pytest.mark.parametrize(
    "fail",
    [
        "compose up -d --wait --wait-timeout 180 backend",
        "compose run --rm --no-deps -T nginx nginx -t",
    ],
)
def test_failed_start_or_proxy_check_does_not_recreate_gateway(host, fail):
    run, _, _ = host
    result, commands = run("--deploy", fail=fail)
    assert result.returncode and commands[-1] == fail


def test_disconnected_database_is_not_a_successful_release(host):
    run, _, _ = host
    result, commands = run("--deploy", health="error")
    assert result.returncode and commands.count("probe") == 15
    assert "checks passed" not in result.stdout


def test_successful_release_checks_https_after_proxy_recreation(host):
    run, _, _ = host
    result, commands = run("--deploy")
    assert result.returncode == 0 and "checks passed" in result.stdout
    assert commands[-2:] == ["compose up -d --no-deps --force-recreate nginx", "probe"]
