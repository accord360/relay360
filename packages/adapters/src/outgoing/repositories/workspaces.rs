//! Durable workspace authority. Every operation derives its scope from current membership.
use super::PostgresStore;
use relay360_core::{
    ports::StorageError,
    workspaces::{Branding, WorkspaceAction, WorkspaceRole},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio_postgres::Transaction;

pub fn secret() -> Result<String, StorageError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}
pub fn fingerprint(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))
}
#[derive(Clone)]
pub struct CustomerIdentity {
    pub issuer: String,
    pub subject: String,
    pub email: String,
}
#[derive(Debug)]
pub enum WorkspaceError {
    Forbidden,
    Invalid,
    Unavailable,
}
impl From<StorageError> for WorkspaceError {
    fn from(_: StorageError) -> Self {
        Self::Unavailable
    }
}
impl From<tokio_postgres::Error> for WorkspaceError {
    fn from(_: tokio_postgres::Error) -> Self {
        Self::Unavailable
    }
}
impl From<serde_json::Error> for WorkspaceError {
    fn from(_: serde_json::Error) -> Self {
        Self::Unavailable
    }
}
async fn user(tx: &Transaction<'_>, identity: &CustomerIdentity) -> Result<String, WorkspaceError> {
    let id = secret()?;
    Ok(tx.query_one("INSERT INTO workspace_users(id,issuer,subject,email) VALUES($1,$2,$3,$4) ON CONFLICT(issuer,subject) DO UPDATE SET email=excluded.email RETURNING id", &[&id,&identity.issuer,&identity.subject,&identity.email]).await?.get(0))
}
async fn role(
    tx: &Transaction<'_>,
    identity: &CustomerIdentity,
    workspace: &str,
) -> Result<(String, WorkspaceRole), WorkspaceError> {
    // Serialize workspace authority changes across replicas; owner cannot be removed.
    tx.query_opt(
        "SELECT id FROM workspaces WHERE id=$1 FOR UPDATE",
        &[&workspace],
    )
    .await?
    .ok_or(WorkspaceError::Forbidden)?;
    let row=tx.query_opt("SELECT u.id,m.role FROM workspace_users u JOIN workspace_members m ON m.user_id=u.id WHERE u.issuer=$1 AND u.subject=$2 AND m.workspace=$3", &[&identity.issuer,&identity.subject,&workspace]).await?.ok_or(WorkspaceError::Forbidden)?;
    Ok((
        row.get(0),
        serde_json::from_value(json!(row.get::<_, String>(1)))?,
    ))
}
async fn insert_workspace(
    tx: &Transaction<'_>,
    user: &str,
    name: &str,
) -> Result<String, WorkspaceError> {
    let id = format!("ws_{}", secret()?);
    tx.execute(
        "INSERT INTO workspaces(id,name,branding) VALUES($1,$2,$3)",
        &[&id, &name, &serde_json::to_string(&Branding::default())?],
    )
    .await?;
    tx.execute(
        "INSERT INTO workspace_members(workspace,user_id,role) VALUES($1,$2,'owner')",
        &[&id, &user],
    )
    .await?;
    Ok(id)
}
impl PostgresStore {
    pub async fn customer_me(&self, identity: &CustomerIdentity) -> Result<Value, WorkspaceError> {
        let mut client = self.client().await?;
        let tx = client.transaction().await?;
        // The identity upsert locks this user until commit, including across API replicas.
        let id = user(&tx, identity).await?;
        let personal: String = match tx
            .query_opt(
                "SELECT workspace FROM personal_workspaces WHERE user_id=$1",
                &[&id],
            )
            .await?
        {
            Some(row) => row.get(0),
            None => {
                let workspace = insert_workspace(&tx, &id, "Personal Workspace").await?;
                tx.execute(
                    "INSERT INTO personal_workspaces(user_id,workspace) VALUES($1,$2)",
                    &[&id, &workspace],
                )
                .await?;
                workspace
            }
        };
        let rows=tx.query("SELECT w.id,w.name,m.role FROM workspaces w JOIN workspace_members m ON m.workspace=w.id WHERE m.user_id=$1 ORDER BY w.name,w.id", &[&id]).await?;
        let workspaces:Vec<Value>=rows.iter().map(|r|json!({"id":r.get::<_,String>(0),"name":r.get::<_,String>(1),"role":r.get::<_,String>(2)})).collect();
        tx.commit().await?;
        Ok(
            json!({"user_id":id,"email":identity.email,"workspaces":workspaces,"personal_workspace":personal}),
        )
    }
    pub async fn create_workspace(
        &self,
        identity: &CustomerIdentity,
        name: &str,
    ) -> Result<Value, WorkspaceError> {
        if name.trim().is_empty() || name.len() > 100 || name.chars().any(char::is_control) {
            return Err(WorkspaceError::Invalid);
        }
        let mut client = self.client().await?;
        let tx = client.transaction().await?;
        let user = user(&tx, identity).await?;
        let id = insert_workspace(&tx, &user, name.trim()).await?;
        tx.commit().await?;
        Ok(json!({"id":id,"name":name.trim(),"role":"owner"}))
    }
    pub async fn workspace_role(
        &self,
        identity: &CustomerIdentity,
        workspace: &str,
    ) -> Result<WorkspaceRole, WorkspaceError> {
        let mut client = self.client().await?;
        let tx = client.transaction().await?;
        let (_, role) = role(&tx, identity, workspace).await?;
        tx.commit().await?;
        Ok(role)
    }
    pub async fn workspace_details(
        &self,
        identity: &CustomerIdentity,
        workspace: &str,
    ) -> Result<Value, WorkspaceError> {
        let mut client = self.client().await?;
        let tx = client.transaction().await?;
        let (_, role) = role(&tx, identity, workspace).await?;
        let row = tx
            .query_one(
                "SELECT name,branding FROM workspaces WHERE id=$1",
                &[&workspace],
            )
            .await?;
        let branding: Value = serde_json::from_str(row.get(1))?;
        let mut result =
            json!({"id":workspace,"name":row.get::<_,String>(0),"role":role,"branding":branding});
        if role.can_manage() {
            result["members"]=json!(tx.query("SELECT u.id,u.email,m.role FROM workspace_members m JOIN workspace_users u ON m.user_id=u.id WHERE m.workspace=$1 ORDER BY u.email", &[&workspace]).await?.iter().map(|r|json!({"user_id":r.get::<_,String>(0),"email":r.get::<_,String>(1),"role":r.get::<_,String>(2)})).collect::<Vec<_>>());
            result["keys"]=json!(tx.query("SELECT id,name,revoked FROM workspace_keys WHERE workspace=$1 ORDER BY created_at", &[&workspace]).await?.iter().map(|r|json!({"id":r.get::<_,String>(0),"name":r.get::<_,String>(1),"revoked":r.get::<_,bool>(2)})).collect::<Vec<_>>());
            result["domains"]=json!(tx.query("SELECT domain,challenge,coalesce(verified_until>now(),false) FROM workspace_domains WHERE workspace=$1 ORDER BY domain", &[&workspace]).await?.iter().map(|r|json!({"domain":r.get::<_,String>(0),"record_name":format!("_relay360.{}",r.get::<_,String>(0)),"record_type":"TXT","record_value":r.get::<_,String>(1),"verified":r.get::<_,bool>(2)})).collect::<Vec<_>>());
        }
        tx.commit().await?;
        Ok(result)
    }
    pub async fn workspace_action(
        &self,
        identity: &CustomerIdentity,
        workspace: &str,
        action: WorkspaceAction,
    ) -> Result<Value, WorkspaceError> {
        let mut client = self.client().await?;
        let tx = client.transaction().await?;
        let (_, role) = role(&tx, identity, workspace).await?;
        if !role.can_manage() {
            return Err(WorkspaceError::Forbidden);
        }
        let mut result = json!({"ok":true});
        match action {
            WorkspaceAction::Branding { branding } => {
                if !branding.valid() {
                    return Err(WorkspaceError::Invalid);
                }
                tx.execute(
                    "UPDATE workspaces SET branding=$2 WHERE id=$1",
                    &[&workspace, &serde_json::to_string(&branding)?],
                )
                .await?;
            }
            WorkspaceAction::Invite {
                email,
                role: invited_role,
            } => {
                if role != WorkspaceRole::Owner {
                    return Err(WorkspaceError::Forbidden);
                }
                if invited_role == WorkspaceRole::Owner
                    || email.len() > 254
                    || !email.contains('@')
                    || email.chars().any(|c| c.is_control() || c.is_whitespace())
                {
                    return Err(WorkspaceError::Invalid);
                }
                let token = secret()?;
                tx.execute("INSERT INTO workspace_invites(fingerprint,workspace,email,role,expires_at) VALUES($1,$2,$3,$4,now()+interval '48 hours')", &[&fingerprint(&token),&workspace,&email.to_lowercase(),&invited_role.as_str()]).await?;
                result = json!({"invitation":token,"expires_in":172800});
            }
            WorkspaceAction::RemoveMember { user_id } => {
                if role != WorkspaceRole::Owner {
                    return Err(WorkspaceError::Forbidden);
                }
                let count=tx.execute("DELETE FROM workspace_members WHERE workspace=$1 AND user_id=$2 AND role<>'owner'", &[&workspace,&user_id]).await?;
                if count == 0 {
                    return Err(WorkspaceError::Invalid);
                }
            }
            WorkspaceAction::CreateKey { name } => {
                if name.trim().is_empty() || name.len() > 100 {
                    return Err(WorkspaceError::Invalid);
                }
                let key = format!("relay_{}", secret()?);
                let id = secret()?;
                tx.execute(
                    "INSERT INTO workspace_keys(id,workspace,name,fingerprint) VALUES($1,$2,$3,$4)",
                    &[&id, &workspace, &name, &fingerprint(&key)],
                )
                .await?;
                result = json!({"id":id,"key":key});
            }
            WorkspaceAction::RevokeKey { key_id } => {
                if tx
                    .execute(
                        "UPDATE workspace_keys SET revoked=true WHERE workspace=$1 AND id=$2",
                        &[&workspace, &key_id],
                    )
                    .await?
                    == 0
                {
                    return Err(WorkspaceError::Invalid);
                }
            }
            WorkspaceAction::ConnectDomain { domain } => {
                let domain = domain.to_lowercase();
                if !relay360_core::workspaces::valid_domain(&domain) {
                    return Err(WorkspaceError::Invalid);
                }
                let challenge = format!("relay360-verification={}", secret()?);
                tx.execute("INSERT INTO workspace_domains(workspace,domain,challenge) VALUES($1,$2,$3) ON CONFLICT(workspace,domain) DO NOTHING", &[&workspace,&domain,&challenge]).await?;
            }
            WorkspaceAction::VerifyDomain { .. } => return Err(WorkspaceError::Invalid),
        }
        tx.commit().await?;
        Ok(result)
    }
    pub async fn accept_invitation(
        &self,
        identity: &CustomerIdentity,
        token: &str,
    ) -> Result<Value, WorkspaceError> {
        let mut client = self.client().await?;
        let tx = client.transaction().await?;
        let id = user(&tx, identity).await?;
        let row=tx.query_opt("DELETE FROM workspace_invites WHERE fingerprint=$1 AND email=$2 AND expires_at>now() RETURNING workspace,role", &[&fingerprint(token),&identity.email.to_lowercase()]).await?.ok_or(WorkspaceError::Forbidden)?;
        let workspace: String = row.get(0);
        let role: String = row.get(1);
        tx.execute("INSERT INTO workspace_members(workspace,user_id,role) VALUES($1,$2,$3) ON CONFLICT(workspace,user_id) DO NOTHING", &[&workspace,&id,&role]).await?;
        tx.commit().await?;
        Ok(json!({"workspace":workspace}))
    }
    pub async fn workspace_key_tenant(&self, key: &str) -> Result<Option<String>, StorageError> {
        Ok(self
            .client()
            .await?
            .query_opt(
                "SELECT workspace FROM workspace_keys WHERE fingerprint=$1 AND NOT revoked",
                &[&fingerprint(key)],
            )
            .await?
            .map(|r| r.get(0)))
    }
    pub async fn domain_challenge(
        &self,
        identity: &CustomerIdentity,
        workspace: &str,
        domain: &str,
    ) -> Result<String, WorkspaceError> {
        let mut client = self.client().await?;
        let tx = client.transaction().await?;
        let (_, role) = role(&tx, identity, workspace).await?;
        if !role.can_manage() {
            return Err(WorkspaceError::Forbidden);
        }
        let challenge = tx
            .query_opt(
                "SELECT challenge FROM workspace_domains WHERE workspace=$1 AND domain=$2",
                &[&workspace, &domain],
            )
            .await?
            .ok_or(WorkspaceError::Invalid)?
            .get(0);
        tx.commit().await?;
        Ok(challenge)
    }
    pub async fn record_domain_verification(
        &self,
        identity: &CustomerIdentity,
        workspace: &str,
        domain: &str,
        challenge: &str,
        verified: bool,
    ) -> Result<Value, WorkspaceError> {
        let mut client = self.client().await?;
        let tx = client.transaction().await?;
        let (_, role) = role(&tx, identity, workspace).await?;
        if !role.can_manage() {
            return Err(WorkspaceError::Forbidden);
        }
        tx.execute("UPDATE workspace_domains SET verified_until=CASE WHEN $4 THEN now()+interval '7 days' ELSE NULL END WHERE workspace=$1 AND domain=$2 AND challenge=$3", &[&workspace,&domain,&challenge,&verified]).await?;
        tx.commit().await?;
        Ok(json!({"verified":verified}))
    }
    /// Legacy operator tenants are unaffected; SaaS workspace tenants always need current DNS evidence.
    pub async fn workspace_sender_allowed(
        &self,
        tenant: &str,
        from: &str,
    ) -> Result<bool, StorageError> {
        let client = self.client().await?;
        let row = client
            .query_opt("SELECT branding FROM workspaces WHERE id=$1", &[&tenant])
            .await?;
        let Some(row) = row else {
            return Ok(!tenant.starts_with("ws_"));
        };
        let branding: Branding = serde_json::from_str(row.get(0))?;
        if from != branding.default_sender {
            return Ok(false);
        }
        let Some((_, domain)) = from.rsplit_once('@') else {
            return Ok(false);
        };
        Ok(client.query_opt("SELECT domain FROM workspace_domains WHERE workspace=$1 AND domain=$2 AND verified_until>now()", &[&tenant,&domain.to_lowercase()]).await?.is_some())
    }
}
