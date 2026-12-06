"""Generate development-only independent identity configuration once. Never overwrites state."""
import json
import os
from pathlib import Path
import secrets
from argon2 import PasswordHasher

root = Path(os.environ.get('RELAY360_IDENTITY_STATE_DIR', Path(__file__).resolve().parent / '.local'))
root.mkdir(mode=0o700, exist_ok=True)
if any(root.iterdir()):
    raise SystemExit('Identity files already exist; preserve them. No values were changed.')
def save(name, value):
    fd = os.open(root / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, 'w') as output:
        output.write(value)
def env(name, values):
    save(name, ''.join(f'{k}={v}\n' for k,v in values.items()))
password = secrets.token_urlsafe(32)
bootstrap_password = secrets.token_urlsafe(32)
database = secrets.token_urlsafe(32)
keys = {name: secrets.token_urlsafe(32) for name in ['admin','user','challenge','delivery','signing','ui']}
save('operator.json', json.dumps({'identifier':'operator@relay360.local','password':password}))
save('bootstrap-password',bootstrap_password)
env('postgres.env', {'POSTGRES_USER':'customer','POSTGRES_DB':'relay360_identity','POSTGRES_PASSWORD':database})
env('identity-api.env', {
 'CUSTOMER_DATABASE_URL':f'postgres://customer:{database}@identity-db:5432/relay360_identity',
 'CUSTOMER_BIND_ADDRESS':'0.0.0.0:3002','CUSTOMER_ENVIRONMENT':'local',
 'CUSTOMER_PUBLIC_ORIGIN':'http://localhost:3402','CUSTOMER_AUTH_UI_ORIGIN':'http://localhost:3412',
 'CUSTOMER_BOOTSTRAP_ADMIN_IDENTIFIER':'operator@relay360.local',
 # Compose env-file syntax expands $, so single-quote PHC values.
 'CUSTOMER_BOOTSTRAP_ADMIN_PASSWORD_VERIFIER':"'"+PasswordHasher(time_cost=2,memory_cost=19456,parallelism=1).hash(bootstrap_password)+"'",
 'CUSTOMER_ADMIN_SESSION_KEY':keys['admin'],'CUSTOMER_USER_SESSION_KEY':keys['user'],
 'CUSTOMER_MAIL_TRANSPORT':'smtp','CUSTOMER_CHALLENGE_KEY':keys['challenge'],
 'CUSTOMER_DELIVERY_ENCRYPTION_KEY':keys['delivery'],'CUSTOMER_SMTP_HOST':'127.0.0.1',
 'CUSTOMER_SMTP_SECURITY':'local_fixture','CUSTOMER_SMTP_PORT':'1025','CUSTOMER_SMTP_FROM':'identity@relay360.test',
 'CUSTOMER_SIGNING_BACKEND':'local_dev','CUSTOMER_SIGNING_ENCRYPTION_KEY':keys['signing'],
 'CUSTOMER_TELEMETRY_ENABLED':'false'})
env('identity-ui.env', {'CUSTOMER_UI_ENVIRONMENT':'local','CUSTOMER_UI_PUBLIC_ORIGIN':'http://localhost:3412','API_URL':'http://identity-mail:3002','CUSTOMER_UI_SESSION_KEYS':keys['ui'],'HOST':'0.0.0.0','PORT':'3012','CUSTOMER_UI_TELEMETRY_ENABLED':'false'})
print('Independent local identity configuration created. Private values were not printed.')
