"""Provision/inspect ONLY the explicit disposable saved-template SMTP verification fixture."""
import argparse
import email
from email import policy
import json
from pathlib import Path
import re
import subprocess

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('config', type=Path)
parser.add_argument('action', choices=['provision', 'mail'])
parser.add_argument('value')
args = parser.parse_args()
config = json.loads(args.config.read_text())
assert args.config.resolve().parent.name.startswith('relay360-saas-identity-')
assert re.fullmatch(r'relay360-template-check-[a-f0-9]+', config['postgres'])
assert re.fullmatch(r'relay360-template-mail-[a-f0-9]+', config['smtp'])
assert re.fullmatch(r'relay_fixture_[a-f0-9]+', config['database'])
if args.action == 'provision':
    workspace = args.value
    assert re.fullmatch(r'ws_[a-f0-9]{64}', workspace)
    # Synthetic reserved-domain evidence is deliberately fixture-only, never real DNS attestation.
    sql = f"UPDATE workspace_domains SET verified_until=now()+interval '1 hour' WHERE workspace='{workspace}' AND domain='relay360.test';"
    subprocess.run(['docker','exec',config['postgres'],'psql','-U','postgres','-d',config['database'],'-v','ON_ERROR_STOP=1','-c',sql],check=True,capture_output=True)
    sender = {'tenant':workspace,'id':'local-email','verified':True,'provider':{'type':'smtp','host':'127.0.0.1','port':config['smtp_port'],'from':'fixture@relay360.test','tls':'none'}}
    path = args.config.parent/'workspace-smtp.json'
    path.write_text(json.dumps({'senders':[sender]}))
    subprocess.run([config['binary'],'--import-policy',str(path)],env=config['env'],check=True,capture_output=True)
    print('Provisioned only the disposable workspace fixture sender and reserved-domain evidence.')
else:
    assert re.fullmatch(r'msg_[a-f0-9]+',args.value)
    result=subprocess.run(['docker','exec',config['smtp'],'cat','/var/mail/fixture'],capture_output=True,check=False)
    # Postfix mbox records are split only at envelope separators, not MIME content.
    messages=[email.message_from_bytes(part,policy=policy.default) for part in re.split(br'(?m)^From [^\n]*\n',result.stdout) if part.strip()]
    matches=[m for m in messages if m.get('Message-ID')=='<attempt_'+args.value+'@relay360.invalid>']
    if not matches: raise SystemExit(1)
    assert len(matches)==1
    message=matches[0]
    content=message.get_body(preferencelist=('html','plain')) if message.is_multipart() else message
    body=content.get_content()
    assert message['Subject']=='Account confirmation for Alex'
    assert message['From']=='fixture@relay360.test' and message['To']=='fixture@relay360.test'
    assert '/relay-logo.svg' in body and '#224466' in body
    assert 'Confirm Alex' in body and 'https://example.test/confirm' in body and 'Verification footer' in body
    print(json.dumps({'matches':1,'subject':str(message['Subject']),'body_verified':True}))
