"""Build and check dashboard runtime packaging without touching project services."""
import argparse
import json
import os
import subprocess
import time
import urllib.request
import uuid
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--image',default='relay360-web:saas-runtime-check')
parser.add_argument('--skip-build',action='store_true')
parser.add_argument('--npmrc-file',type=Path,default=Path(os.environ.get('RELAY360_NPMRC_FILE',Path.home()/'.npmrc')))
args=parser.parse_args()
if not args.skip_build:
    secret='id=npm_token,env=NODE_AUTH_TOKEN' if os.environ.get('NODE_AUTH_TOKEN') else 'id=npmrc,src='+str(args.npmrc_file)
    subprocess.run(['docker','build','--secret',secret,'-f','apps/web/Dockerfile','-t',args.image,'.'],cwd=ROOT,check=True)
for configured in [False,True]:
    name='relay360-web-runtime-check-'+uuid.uuid4().hex[:10]
    command=['docker','run','-d','--name',name,'-p','127.0.0.1::3000']
    if configured:
        # Fixture-only values exercise configured startup without contacting an identity provider.
        settings={'RELAY360_AUTH_ENVIRONMENT':'local','RELAY360_PUBLIC_ORIGIN':'http://localhost:3000','RELAY360_OIDC_ISSUER':'http://localhost:3402/directories/fixture','RELAY360_OIDC_CLIENT_ID':'fixture-client','RELAY360_OIDC_CLIENT_SECRET':'fixture-secret','RELAY360_DASHBOARD_GATEWAY_SECRET':'g'*64}
        for key,value in settings.items():command.extend(['-e',key+'='+value])
    command.append(args.image)
    subprocess.run(command,check=True,capture_output=True)
    try:
        address=subprocess.check_output(['docker','port',name,'3000/tcp'],text=True).strip()
        origin='http://'+address
        for _ in range(100):
            try:
                with urllib.request.urlopen(origin+'/healthz',timeout=1) as response:
                    if response.status==200:break
            except Exception:time.sleep(.1)
        else:raise RuntimeError('Dashboard image did not become ready')
        with urllib.request.urlopen(origin+'/auth/session',timeout=2) as response:
            session=json.load(response)
            assert session=={'enabled':configured,'authenticated':False}
        if configured:
            # Regular server entry point: stale/missing cookies can be cleared without identity.
            logout=urllib.request.Request(origin+'/auth/logout',data=b'',method='POST',headers={'Origin':'http://localhost:3000'})
            with urllib.request.urlopen(logout,timeout=2) as response:
                assert json.load(response)=={'ok':True}
                assert 'Max-Age=0' in response.headers['Set-Cookie']
        with urllib.request.urlopen(origin+'/templates',timeout=2) as response:
            assert response.status==200 and response.url==origin+'/' and b'<div id="root">' in response.read()
        # Missing either transitive module would have crashed before these requests.
        subprocess.run(['docker','exec',name,'node','--input-type=module','-e',"await import('./server/auth.mjs'); await import('./server/dns.mjs')"],check=True,capture_output=True)
        print(('Configured SaaS' if configured else 'Default')+' dashboard image starts and serves requests without source mounts.')
    finally:
        subprocess.run(['docker','rm','-f',name],check=True,capture_output=True)
