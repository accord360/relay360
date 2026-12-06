"""Start dedicated local identity, provision Relay360 sign-in and reload only API/web config."""
import argparse
import os
from pathlib import Path
import subprocess
from urllib.parse import urlsplit
ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--origin',default='http://localhost:3000')
parser.add_argument('--skip-build',action='store_true')
args=parser.parse_args()
origin=urlsplit(args.origin)
if origin.scheme!='http' or origin.hostname not in ['localhost','127.0.0.1'] or origin.path or origin.query or origin.fragment or origin.username or origin.password:
    raise SystemExit('Use the exact loopback HTTP dashboard origin, without a trailing slash.')
state=ROOT/'infra/identity/.local'
def run(command,**kwargs):subprocess.run(command,cwd=ROOT,check=True,**kwargs)
if not (state/'identity-api.env').exists():
    run(['uv','run','--with','argon2-cffi==25.1.0','python','infra/identity/initialize.py'])
identity=['docker','compose','-f','infra/identity/compose.yml']
if not args.skip_build:run(identity+['build','identity-api','identity-ui'])
run(identity+['up','-d','--wait','--wait-timeout','180'])
if not (state/'relay.env').exists():
    run(['python3','infra/identity/configure.py'],env={**os.environ,'RELAY360_IDENTITY_RELAY_ORIGIN':args.origin})
else:
    public=next((line.split('=',1)[1] for line in (state/'relay.env').read_text().splitlines() if line.startswith('RELAY360_PUBLIC_ORIGIN=')),None)
    if public!=args.origin:raise SystemExit('The existing relying-party origin differs. Preserve it or deliberately update the registered client before changing origins.')
relay=['docker','compose','-f','docker-compose.yml','-f','docker-compose.saas.yml','--profile','full']
if not args.skip_build:run(relay+['build','web'])
run(relay+['up','-d','--no-deps','--wait','--wait-timeout','90','api','web'])
print('Local customer sign-in active at '+args.origin+'. Identity mailbox: http://localhost:3425. Existing browser tabs were not refreshed.')
