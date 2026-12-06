"""Isolated real Auth360 + Relay360 browser verification. Never touches running project services.
Requires built Auth360 API binary, built hosted UI, uv, Docker and Chrome.
"""
import argparse
import asyncio
import json
import os
from pathlib import Path
import signal
import subprocess
import tempfile
import threading
import time
import urllib.request
import uuid

ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--auth360-source',type=Path,default=ROOT.parent/'auth360')
parser.add_argument('--auth360-binary',type=Path,required=True)
parser.add_argument('--postgres-container',default='relay360-saas-verification')
parser.add_argument('--postgres-port',type=int,default=55439)
parser.add_argument('--dist',default='/tmp/relay360-saas-dist')
parser.add_argument('--template-smtp-container')
parser.add_argument('--template-smtp-port',type=int)
args=parser.parse_args()
state=Path(tempfile.mkdtemp(prefix='relay360-saas-identity-'));processes=[]
# Deliberately no inheritance of project .env or CUSTOMER_/RELAY360_ secrets.
base={k:v for k,v in os.environ.items() if not k.startswith(('CUSTOMER_','RELAY360_','OTEL_'))}
base['UV_CACHE_DIR']='/tmp/relay360-uv-cache'
messages=[]
async def smtp(reader,writer):
    writer.write(b'220 local-fixture ESMTP\r\n');await writer.drain()
    while line:=await reader.readline():
        command=line.upper()
        if command.startswith(b'EHLO'):writer.write(b'250-local-fixture\r\n250 8BITMIME\r\n')
        elif command.startswith(b'DATA'):
            writer.write(b'354 End with dot\r\n');await writer.drain();data=[]
            while (part:=await reader.readline()) not in (b'.\r\n',b''):
                data.append(part)
            messages.append(b''.join(data).decode(errors='replace'));(state/'mail.json').write_text(json.dumps(messages));writer.write(b'250 captured locally\r\n')
        elif command.startswith(b'QUIT'):writer.write(b'221 bye\r\n');await writer.drain();break
        else:writer.write(b'250 OK\r\n')
        await writer.drain()
    writer.close()
def capture():
    async def serve():
        server=await asyncio.start_server(smtp,'127.0.0.1',35425)
        async with server:await server.serve_forever()
    asyncio.run(serve())
threading.Thread(target=capture,daemon=True).start()
def sql(statement):
    subprocess.run(['docker','exec',args.postgres_container,'psql','-U','postgres','-v','ON_ERROR_STOP=1','-c',statement],check=True,capture_output=True)
def envfile(path):
    result={}
    for line in path.read_text().splitlines():
        key,value=line.split('=',1);result[key]=value.strip("'")
    return result
def start(command,cwd,env,name):
    log=(state/(name+'.log')).open('w');process=subprocess.Popen(command,cwd=cwd,env={**base,**env},stdout=log,stderr=log);processes.append(process);return process
def ready(url,process):
    for _ in range(300):
        if process.poll() is not None:raise RuntimeError('Verification service exited; logs in '+str(state))
        try:
            with urllib.request.urlopen(url,timeout=1) as response:
                if response.status==200:return
        except Exception:pass
        time.sleep(.1)
    raise RuntimeError('Verification startup timed out; logs in '+str(state))
identity_db='identity_fixture_'+uuid.uuid4().hex
relay_db='relay_fixture_'+uuid.uuid4().hex
try:
    sql('CREATE DATABASE '+identity_db);sql('CREATE DATABASE '+relay_db)
    subprocess.run(['uv','run','--with','argon2-cffi==25.1.0','python',str(ROOT/'infra/identity/initialize.py')],env={**base,'RELAY360_IDENTITY_STATE_DIR':str(state/'identity')},check=True,capture_output=True)
    private=state/'identity'
    api_env=envfile(private/'identity-api.env');api_env.update(CUSTOMER_DATABASE_URL=f'postgres://postgres:fixture-only@127.0.0.1:{args.postgres_port}/{identity_db}',CUSTOMER_BIND_ADDRESS='127.0.0.1:35402',CUSTOMER_PUBLIC_ORIGIN='http://localhost:35402',CUSTOMER_AUTH_UI_ORIGIN='http://localhost:35412',CUSTOMER_SMTP_PORT='35425')
    api=start([str(args.auth360_binary)],args.auth360_source,api_env,'identity-api');ready('http://localhost:35402/health/ready',api)
    ui_env=envfile(private/'identity-ui.env');ui_env.update(CUSTOMER_UI_PUBLIC_ORIGIN='http://localhost:35412',API_URL='http://localhost:35402',HOST='127.0.0.1',PORT='35412')
    ui=start(['node','scripts/start.mjs'],args.auth360_source/'apps/customer-identity-ui',ui_env,'identity-ui');ready('http://localhost:35412/health/ready',ui)
    subprocess.run(['python3',str(ROOT/'infra/identity/configure.py')],env={**base,'RELAY360_IDENTITY_STATE_DIR':str(private),'RELAY360_IDENTITY_SETUP_API':'http://localhost:35402','RELAY360_IDENTITY_PUBLIC_API':'http://localhost:35402','RELAY360_IDENTITY_RELAY_ORIGIN':'http://localhost:35170'},check=True)
    relay_env=envfile(private/'relay-api.env');relay_env.update(RELAY360_BIND='127.0.0.1:35808',RELAY360_API_KEY='fixture-local-operator-key',RELAY360_TENANT='local',RELAY360_DATABASE_URL=f'postgres://postgres:fixture-only@127.0.0.1:{args.postgres_port}/{relay_db}',RELAY360_DELIVERY_MODE='simulate',RELAY360_DELIVERY_CONFIG=str(ROOT/'config/simulation.json'))
    fixture_config = None
    if args.template_smtp_container:
        assert args.postgres_container.startswith('relay360-template-check-')
        assert args.template_smtp_container.startswith('relay360-template-mail-')
        assert args.template_smtp_port and 1 <= args.template_smtp_port <= 65535
        policy=state/'operator-smtp.json'
        policy.write_text(json.dumps({'senders':[{'tenant':'local','id':'local-email','verified':True,'provider':{'type':'smtp','host':'127.0.0.1','port':args.template_smtp_port,'from':'fixture@relay360.test','tls':'none'}}]}))
        relay_env.update(RELAY360_DELIVERY_MODE='live',RELAY360_DELIVERY_CONFIG=str(policy))
        fixture_config=state/'template-smtp.json'
        fixture_config.write_text(json.dumps({'postgres':args.postgres_container,'database':relay_db,'smtp':args.template_smtp_container,'smtp_port':args.template_smtp_port,'binary':str(ROOT/'target/debug/relay360-api'),'env':{**base,**relay_env}}))
        fixture_config.chmod(0o600)
    relay=start([str(ROOT/'target/debug/relay360-api')],ROOT,relay_env,'relay-api')
    # The API deliberately exposes no public readiness path; startup migration is checked by dashboard session.
    time.sleep(1)
    web_env=envfile(private/'relay.env');web_env.update(RELAY360_API_ORIGIN='http://localhost:35808',RELAY360_OIDC_INTERNAL_ORIGIN='http://localhost:35402',HOST='127.0.0.1',PORT='35170',RELAY360_WEB_DIST=args.dist,RELAY360_DELIVERY_MODE='simulate')
    if fixture_config: web_env['RELAY360_DELIVERY_MODE']='local_smtp'
    web=start(['node','server/index.mjs'],ROOT/'apps/web',web_env,'relay-web');ready('http://localhost:35170/healthz',web)
    result=subprocess.run(['npx','playwright','test','tests/saas-live.spec.ts','--output','/tmp/relay360-saas-live-results'],cwd=ROOT/'apps/web',env={**base,'RELAY360_E2E_URL':'http://localhost:35170','RELAY360_SAAS_LIVE':'true','RELAY360_CAPTURE_MAIL_FILE':str(state/'mail.json'),'RELAY360_IDENTITY_DIRECTORY':relay_env['RELAY360_OIDC_ISSUER'].rsplit('/',1)[1],'RELAY360_FIXTURE_OPERATOR_FILE':str(private/'operator.json'),**({'RELAY360_TEMPLATE_SMTP_CONFIG':str(fixture_config)} if fixture_config else {})})
    if result.returncode:raise RuntimeError('SaaS browser verification failed; logs in '+str(state))
    # Prove recovery mail is independent while both isolated Relay360 processes are unavailable.
    web.terminate(); web.wait(timeout=15); relay.terminate(); relay.wait(timeout=15)
    before=len(messages)
    directory=relay_env['RELAY360_OIDC_ISSUER'].rsplit('/',1)[1]
    recovery=urllib.request.Request('http://localhost:35402/v1/identity-directories/'+directory+'/auth/recovery',data=json.dumps({'identifier':'workspace-owner@example.test'}).encode(),headers={'Content-Type':'application/json'},method='POST')
    with urllib.request.urlopen(recovery,timeout=5) as response:
        assert response.status in (200,202,204)
    for _ in range(100):
        if len(messages)>before:break
        time.sleep(.1)
    assert len(messages)>before, 'Independent Auth360 recovery mail was not captured'
    print('Real hosted identity, workspace browser journey and independent recovery mail passed. Logs: '+str(state))
finally:
    for process in reversed(processes):
        process.terminate()
    for process in processes:
        try:process.wait(timeout=15)
        except subprocess.TimeoutExpired:process.kill()
    for database in [identity_db,relay_db]:
        try:sql('DROP DATABASE IF EXISTS '+database+' WITH (FORCE)')
        except Exception:pass
