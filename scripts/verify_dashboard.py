#!/usr/bin/env python3
"""Build and verify an isolated simulated dashboard/API/PostgreSQL stack."""
import json
import ipaddress
import os
from pathlib import Path
import subprocess
import tempfile
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]
project = 'relay360-dashboard-check-' + uuid.uuid4().hex[:10]
env = dict(os.environ, RELAY360_PORT='0', RELAY360_WEB_PORT='0', RELAY360_TENANT='local', RELAY360_DELIVERY_MODE='simulate', RELAY360_CONSOLE_MODE='simulate', RELAY360_ENABLE_SMS='false', RELAY360_ENABLE_WHATSAPP='false', RELAY360_BOOTSTRAP_POLICY=str(ROOT / 'config/simulation.json'), SENDGRID_API_KEY='', GUPSHUP_API_KEY='', TWILIO_AUTH_TOKEN='')
override = tempfile.NamedTemporaryFile(mode='w', suffix='.yml', prefix='relay360-check-', delete=False)
# Explicit unused small subnets keep verification usable when Docker's default pools are exhausted.
network_ids = subprocess.check_output(['docker', 'network', 'ls', '-q'], text=True).split()
networks = json.loads(subprocess.check_output(['docker', 'network', 'inspect', *network_ids], text=True)) if network_ids else []
used = [ipaddress.ip_network(config['Subnet']) for network in networks for config in (network['IPAM'].get('Config') or []) if config.get('Subnet')]
pool = ipaddress.ip_network(os.environ.get('RELAY360_CHECK_NETWORK_POOL', '10.253.0.0/16'))
subnets = [str(candidate) for candidate in pool.subnets(new_prefix=28) if not any(candidate.version == existing.version and candidate.overlaps(existing) for existing in used)][:2]
if len(subnets) != 2: raise RuntimeError('No free verification subnets in RELAY360_CHECK_NETWORK_POOL')
override.write('services:\n  db:\n    ports: !override ["127.0.0.1::5432"]\nnetworks:\n  default:\n    ipam:\n      config: [{subnet: "'+subnets[0]+'"}]\n  local-mail:\n    ipam:\n      config: [{subnet: "'+subnets[1]+'"}]\n')
override.close()
base = ['docker', 'compose', '-f', str(ROOT/'docker-compose.yml'), '-f', override.name, '-p', project, '--profile', 'full']
def compose(*args, check=True):
    return subprocess.run(base + list(args), cwd=ROOT, env=env, check=check, capture_output=True, text=True, timeout=300)

resolved = json.loads(compose('config', '--format', 'json').stdout)
api_key = resolved['services']['api']['environment']['RELAY360_API_KEY']
database_password = resolved['services']['db']['environment']['POSTGRES_PASSWORD']
def redact(value):
    return value.replace(api_key, '[redacted]').replace(database_password, '[redacted]')

print('Isolated dashboard project:', project, flush=True)
created = False
try:
    compose('config', '--quiet')
    compose('build')
    created = True
    compose('up', '-d', '--no-build', '--wait')
    port = compose('port', 'web', '3000').stdout.strip().rsplit(':', 1)[1]
    url = 'http://127.0.0.1:' + port
    config = json.load(urllib.request.urlopen(url + '/api/config'))
    assert config == {'mode': 'simulate', 'channels': {'email': True, 'sms': False, 'whatsapp': False}}
    html = urllib.request.urlopen(url).read().decode()
    assert 'Relay360' in html and api_key not in html
    web_id = compose('ps', '-q', 'web').stdout.strip()
    inspected = json.loads(subprocess.check_output(['docker', 'inspect', web_id], text=True))[0]
    variables = '\n'.join(inspected['Config']['Env'])
    assert 'RELAY360_API_KEY=' not in variables and 'SENDGRID_API_KEY=' not in variables and 'POSTGRES_PASSWORD=' not in variables
    test_env = dict(env, RELAY360_E2E_URL=url, RELAY360_E2E_STACK='1', RELAY360_E2E_KEY=api_key)
    test = subprocess.run(['npm', 'run', 'test:e2e', '--', 'tests/stack.spec.ts', '--trace=off'], cwd=ROOT / 'apps/web', env=test_env, capture_output=True, text=True, timeout=120)
    assert test.returncode == 0, redact(test.stdout + test.stderr)
    # Real database evidence distinguishes simulation from recipient delivery.
    query = "SELECT json_build_object('count',count(*),'simulated',bool_and(provider_id LIKE 'simulated_%'),'submitted',bool_and(status='\"submitted\"')) FROM messages"
    evidence = json.loads(compose('exec', '-T', 'db', 'psql', '-U', 'relay360', '-d', 'relay360', '-At', '-c', query).stdout)
    assert evidence == {'count': 1, 'simulated': True, 'submitted': True}, evidence
    print('PASS: public dashboard guard; web/API/PostgreSQL healthy; authenticated programmatic proxy submission and lookup; PostgreSQL confirms one simulated email. No recipient delivery claimed.', flush=True)
    print(compose('ps').stdout, flush=True)
except Exception as error:
    if isinstance(error, subprocess.CalledProcessError):
        print(redact(error.stderr or ""), flush=True)
    if created:
        print(compose('logs', '--no-color', '--tail', '40', check=False).stdout, flush=True)
    raise
finally:
    if created:
        compose('down', '--volumes', '--remove-orphans')
        print('Removed only isolated dashboard test containers/network/database volume.', flush=True)

    Path(override.name).unlink(missing_ok=True)
