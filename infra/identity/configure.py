"""Register one Relay360 customer directory and code-only client through Auth360 APIs."""
import fcntl
import json
import os
from pathlib import Path
import secrets
import urllib.request
import urllib.error

root=Path(os.environ.get('RELAY360_IDENTITY_STATE_DIR',Path(__file__).resolve().parent/'.local'))
api=os.environ.get('RELAY360_IDENTITY_SETUP_API','http://localhost:3402')
public_api=os.environ.get('RELAY360_IDENTITY_PUBLIC_API','http://localhost:3402')
origin=os.environ.get('RELAY360_IDENTITY_RELAY_ORIGIN','http://localhost:3000')
lock=(root/'.configure.lock').open('a')
fcntl.flock(lock,fcntl.LOCK_EX)
operator=json.loads((root/'operator.json').read_text())
def save(name,value):
    fd=os.open(root/name,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w') as output: output.write(value)
token=None
class IdentityFailure(Exception):
    def __init__(self,status): self.status=status
def request(method,path,body=None):
    headers={'Content-Type':'application/json'}
    if token: headers['Authorization']='Bearer '+token
    req=urllib.request.Request(api+path,data=json.dumps(body).encode() if body is not None else None,headers=headers,method=method)
    try:
        with urllib.request.urlopen(req,timeout=20) as response:
            data=response.read(1024*1024)
            return json.loads(data) if data else None
    except urllib.error.HTTPError as e: raise IdentityFailure(e.code) from None
def items(path):
    result=[];cursor=None
    for _ in range(100):
        page=request('GET',path+('?cursor='+cursor if cursor else ''));result.extend(page['items']);cursor=page.get('next_cursor')
        if not cursor:return result
    raise SystemExit('Identity inventory exceeded limit.')
if (root/'relay.env').exists(): raise SystemExit('Relay360 identity configuration already exists; preserve it.')
if (root/'client-secret-pending').exists(): raise SystemExit('An earlier secret issuance may have completed. Recover the client secret before retrying.')
try:
    token=request('POST','/v1/admin/auth/login',operator)['access_token']
except IdentityFailure as error:
    if error.status!=401: raise SystemExit(f'Identity login failed ({error.status}).') from None
    initial=(root/'bootstrap-password').read_text()
    token=request('POST','/v1/admin/auth/login',{'identifier':operator['identifier'],'password':initial})['access_token']
    request('POST','/v1/admin/me/password',{'current_password':initial,'new_password':operator['password']})
    token=request('POST','/v1/admin/auth/login',operator)['access_token']
directories=[d for d in items('/v1/admin/identity-directories') if d['name']=='Relay360 customers']
if len(directories)>1:raise SystemExit('Ambiguous Relay360 directory; inspect with the identity administrator.')
directory=directories[0] if directories else request('POST','/v1/admin/identity-directories',{'name':'Relay360 customers'})
path='/v1/admin/identity-directories/'+directory['id']
if directory['signup_policy']!='open':
    request('PUT',path+'/settings',{'expected_revision':directory['revision'],'signup_policy':'open','allow_organization_creation':False,'allow_agent_delegation':False})
directory=request('GET',path)
if directory['issuer']!=public_api+'/directories/'+directory['id']:raise SystemExit('Unexpected directory issuer; inspect public origin settings.')
keys=items(path+'/signing-keys')
if not any(k['status']=='active' for k in keys):
    staged=[k for k in keys if k['status']=='staged']
    if len(staged)>1:raise SystemExit('Ambiguous signing key initialization.')
    key=staged[0] if staged else request('POST',path+'/signing-keys',{})
    request('POST',path+'/signing-keys/'+key['id']+'/activate',{'expected_revision':key['revision']})
clients=[c for c in items(path+'/clients') if c['name']=='Relay360 dashboard']
if len(clients)>1:raise SystemExit('Ambiguous Relay360 client.')
client=clients[0] if clients else request('POST',path+'/clients',{'name':'Relay360 dashboard','enabled':True,'token_endpoint_auth_method':'client_secret_basic','admission':'verified_directory_members','authorization_code':True,'refresh_token':False,'client_credentials':False,'require_pkce':True,'require_dpop':False,'require_organization':False,'redirect_uris':[origin+'/auth/callback'],'post_logout_redirect_uris':[origin+'/'],'oidc_scopes':['openid','profile','email'],'scope_ids':[]})
if client['redirect_uris']!=[origin+'/auth/callback'] or client['admission']!='verified_directory_members' or not client['require_pkce']:raise SystemExit('Client configuration drift; inspect before issuing secrets.')
save('client-secret-pending',client['id'])
issued=request('POST',path+'/clients/'+client['id']+'/secret',{'expected_revision':client['revision']})
gateway=secrets.token_hex(32)
shared=f"RELAY360_OIDC_ISSUER={directory['issuer']}\nRELAY360_DASHBOARD_GATEWAY_SECRET={gateway}\n"
save('relay-api.env',shared)
save('relay.env',shared+f"RELAY360_PUBLIC_ORIGIN={origin}\nRELAY360_AUTH_ENVIRONMENT=local\nRELAY360_OIDC_CLIENT_ID={client['id']}\nRELAY360_OIDC_CLIENT_SECRET={issued['client_secret']}\nRELAY360_OIDC_INTERNAL_ORIGIN=http://host.docker.internal:3402\n")
(root/'client-secret-pending').unlink()
print('Relay360 customer directory and confidential client configured. Private settings saved locally.')
