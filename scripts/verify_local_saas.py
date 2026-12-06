"""Exercise the running local identity/dashboard using fresh .test accounts and browser contexts.

No real email is sent. Fixture accounts/workspaces remain in the local databases.
The user's browser tabs and existing records are not touched.
"""
from pathlib import Path
import os
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]
state = ROOT / 'infra/identity/.local'
values = dict(line.split('=', 1) for line in (state / 'relay.env').read_text().splitlines() if '=' in line)
subprocess.run(
    ['npx', 'playwright', 'test', 'tests/saas-live.spec.ts', '--output', '/tmp/relay360-operational-browser-results'],
    cwd=ROOT / 'apps/web',
    env={**os.environ,
         'RELAY360_E2E_URL': values['RELAY360_PUBLIC_ORIGIN'],
         'RELAY360_SAAS_LIVE': 'true',
         'RELAY360_LIVE_IDENTITY_API': 'http://localhost:3402',
         'RELAY360_LIVE_IDENTITY_UI': 'http://localhost:3412',
         'RELAY360_LIVE_RELAY_API': 'http://localhost:8080',
         'RELAY360_MAILPIT_ORIGIN': 'http://localhost:3425',
         'RELAY360_IDENTITY_DIRECTORY': values['RELAY360_OIDC_ISSUER'].rsplit('/', 1)[1],
         'RELAY360_FIXTURE_OPERATOR_FILE': str(state / 'operator.json'),
         'RELAY360_FIXTURE_EMAIL': f'relay-browser-check-{time.time_ns()}@example.test'},
    check=True,
)
