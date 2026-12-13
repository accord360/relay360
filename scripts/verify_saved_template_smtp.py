"""Run real hosted saved-template Compose delivery in disposable PostgreSQL/Postfix fixtures only."""
import argparse
import os
import signal
from pathlib import Path
import subprocess
import tempfile
import time
import uuid

ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--auth360-binary',type=Path,required=True)
parser.add_argument('--auth360-source',type=Path,default=ROOT.parent/'auth360')
args=parser.parse_args()
suffix=uuid.uuid4().hex[:12]
postgres='relay360-template-check-'+suffix
smtp='relay360-template-mail-'+suffix
image='relay360-template-postfix-check:'+suffix
logs=Path(tempfile.mkdtemp(prefix='relay360-template-verification-'))
created=[]
def run(command,**kwargs):return subprocess.run(command,check=True,capture_output=True,text=True,**kwargs)
def port(name,number):return int(run(['docker','port',name,str(number)]).stdout.strip().rsplit(':',1)[1])
before=set(run(['docker','ps','-aq']).stdout.split())
try:
    run(['docker','build','-f',str(ROOT/'config/postfix/Dockerfile'),'-t',image,str(ROOT)])
    created.append(postgres)
    run(['docker','run','-d','--name',postgres,'-e','POSTGRES_PASSWORD=fixture-only','-p','127.0.0.1:0:5432','postgres:17-alpine'])
    created.append(smtp)
    run(['docker','run','-d','--name',smtp,'-p','127.0.0.1:0:25',image])
    for _ in range(100):
        if subprocess.run(['docker','exec',postgres,'pg_isready','-h','127.0.0.1','-U','postgres'],capture_output=True).returncode==0 and subprocess.run(['docker','exec',smtp,'postfix','status'],capture_output=True).returncode==0:break
        time.sleep(.2)
    else:raise RuntimeError('Disposable database/mailbox startup timed out')
    command=['python3',str(ROOT/'scripts/verify_saas.py'),'--auth360-binary',str(args.auth360_binary.resolve()),'--auth360-source',str(args.auth360_source.resolve()),'--postgres-container',postgres,'--postgres-port',str(port(postgres,5432)),'--dist',str(ROOT/'apps/web/dist'),'--template-smtp-container',smtp,'--template-smtp-port',str(port(smtp,25))]
    process=subprocess.Popen(command,cwd=ROOT,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,start_new_session=True)
    try:
        stdout,stderr=process.communicate(timeout=240)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid,signal.SIGINT)
        try: stdout,stderr=process.communicate(timeout=60)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid,signal.SIGKILL)
            stdout,stderr=process.communicate()
        (logs/'verification.log').write_text(stdout+stderr)
        raise RuntimeError('Disposable browser fixture timed out; private diagnostics: '+str(logs)) from None
    (logs/'verification.log').write_text(stdout+stderr)
    if process.returncode:raise RuntimeError('Hosted SMTP browser fixture failed; private diagnostics: '+str(logs))
    current=set(run(['docker','ps','-aq']).stdout.split())
    assert before<=current, 'An existing container disappeared during verification'
    print('PASS: real hosted sign-in, workspace template selection/values/server preview, policy denial, durable acceptance, one restricted Postfix mailbox delivery, and exact replay after template editing.')
    print('Existing containers preserved. Private fixture diagnostics: '+str(logs))
finally:
    for name in reversed(created):subprocess.run(['docker','rm','-fv',name],capture_output=True)
    subprocess.run(['docker','image','rm',image],capture_output=True)
