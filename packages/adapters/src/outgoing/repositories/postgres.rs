//! PostgreSQL connections, migrations and durable repository implementations.
use relay360_core::{
    delivery::{DeliveryAttempt, DeliveryStatus},
    message::{
        AcceptedStatus, IdempotencyKey, Message, MessageKey, SendAccepted, SendRequest, TenantId,
        ValidatedSubmission,
    },
    ports::{
        Acceptance, DispatchJob, DispatchStore, IdempotencyCheck, MessageStore, PortFuture,
        SettingsStore, StorageError,
    },
};
use std::{io, time::Duration};
use tokio::sync::{Mutex, MutexGuard};
use tokio_postgres::{Client, Config, NoTls, Row};

pub struct PostgresStore {
    client: Mutex<Client>,
    config: Config,
}
impl PostgresStore {
    pub async fn connect(url: &str) -> Result<Self, StorageError> {
        Self::connect_config(url.parse()?).await
    }
    /// Also permits isolated test schemas through the driver's connection options.
    pub async fn connect_config(mut config: Config) -> Result<Self, StorageError> {
        config.connect_timeout(Duration::from_secs(5));
        config.application_name("relay360");
        let mut client = Self::new_client(&config).await?;
        let tx = client.transaction().await?;
        // Serialize startup migration across API processes in this database/schema.
        tx.query_one("SELECT pg_advisory_xact_lock($1)", &[&360_000_001_i64])
            .await?;
        tx.batch_execute(include_str!("migrations/0001_messaging.sql"))
            .await?;
        tx.batch_execute(include_str!("migrations/0002_phone_opt_in.sql"))
            .await?;
        tx.batch_execute(include_str!("migrations/0003_email_templates.sql"))
            .await?;
        tx.batch_execute(include_str!("migrations/0004_workspaces.sql"))
            .await?;
        tx.batch_execute(include_str!("migrations/0005_email_preferences.sql"))
            .await?;
        tx.batch_execute(include_str!("migrations/0006_personal_workspaces.sql"))
            .await?;
        tx.commit().await?;
        Ok(Self {
            client: Mutex::new(client),
            config,
        })
    }
    pub(crate) async fn email_unsubscribed(
        &self,
        tenant: &str,
        recipient: &str,
    ) -> Result<bool, StorageError> {
        Ok(self.client().await?.query_opt(
            "SELECT 1 FROM email_preferences WHERE tenant_id=$1 AND recipient=$2 AND unsubscribed_at IS NOT NULL",
            &[&tenant, &recipient.to_ascii_lowercase()]
        ).await?.is_some())
    }

    pub(crate) async fn unsubscribe(&self, token: &str) -> Result<bool, StorageError> {
        Ok(self.client().await?.execute(
            "UPDATE email_preferences SET unsubscribed_at=COALESCE(unsubscribed_at, now()) WHERE token=$1",
            &[&token]
        ).await? == 1)
    }

    /// Never rotate previously mailed links or reset a concurrent opt-out.
    pub(crate) async fn email_token(
        &self,
        tenant: &str,
        recipient: &str,
    ) -> Result<Option<String>, StorageError> {
        let recipient = recipient.to_ascii_lowercase();
        let client = self.client().await?;
        let mut bytes = [0u8; 24];
        getrandom::fill(&mut bytes)?;
        let token = bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
        client.execute(
            "INSERT INTO email_preferences(tenant_id,recipient,token) VALUES($1,$2,$3) ON CONFLICT (tenant_id,recipient) DO NOTHING",
            &[&tenant, &recipient, &token]
        ).await?;
        Ok(client.query_opt(
            "SELECT token FROM email_preferences WHERE tenant_id=$1 AND recipient=$2 AND unsubscribed_at IS NULL",
            &[&tenant, &recipient]
        ).await?.map(|row| row.get(0)))
    }

    async fn new_client(config: &Config) -> Result<Client, StorageError> {
        let (client, connection) = config.connect(NoTls).await?;
        tokio::spawn(async move {
            if connection.await.is_err() {
                eprintln!(
                    "Relay360 PostgreSQL connection closed; the next operation will reconnect"
                );
            }
        });
        Ok(client)
    }
    pub(super) async fn client(&self) -> Result<MutexGuard<'_, Client>, StorageError> {
        let mut client = self.client.lock().await;
        if client.is_closed() {
            *client = Self::new_client(&self.config).await?;
        }
        Ok(client)
    }
    /// Readiness probe without schema changes or use of the application's cached connection.
    pub async fn probe(url: &str) -> Result<(), StorageError> {
        let mut config: Config = url.parse()?;
        config.connect_timeout(Duration::from_secs(2));
        Self::new_client(&config)
            .await?
            .simple_query("SELECT 1")
            .await?;
        Ok(())
    }
    pub async fn ping(&self) -> Result<(), StorageError> {
        self.client().await?.simple_query("SELECT 1").await?;
        Ok(())
    }
    fn check_row(
        row: Option<Row>,
        submission: &ValidatedSubmission,
    ) -> Result<IdempotencyCheck, StorageError> {
        let Some(row) = row else {
            return Ok(IdempotencyCheck::Unused);
        };
        let id: String = row.get("id");
        let payload: String = row.get("payload");
        let previous =
            ValidatedSubmission::try_from(serde_json::from_str::<SendRequest>(&payload)?)?;
        Ok(
            if previous.original_request() == submission.original_request() {
                IdempotencyCheck::Replayed(SendAccepted {
                    message_id: id,
                    status: AcceptedStatus::Queued,
                })
            } else {
                IdempotencyCheck::Conflict
            },
        )
    }
}
impl MessageStore for PostgresStore {
    fn check_idempotency<'a>(
        &'a self,
        tenant: &'a TenantId,
        key: &'a IdempotencyKey,
        submission: &'a ValidatedSubmission,
    ) -> PortFuture<'a, Result<IdempotencyCheck, StorageError>> {
        Box::pin(async move {
            let row = self
                .client()
                .await?
                .query_opt(
                    "SELECT id,payload FROM messages WHERE tenant=$1 AND idem=$2",
                    &[&tenant.as_str(), &key.as_str()],
                )
                .await?;
            Self::check_row(row, submission)
        })
    }
    fn accept<'a>(
        &'a self,
        key: &'a MessageKey,
        idem: &'a IdempotencyKey,
        submission: &'a ValidatedSubmission,
    ) -> PortFuture<'a, Result<Acceptance, StorageError>> {
        Box::pin(async move {
            let mut client = self.client().await?;
            let tx = client.transaction().await?;
            let payload = serde_json::to_string(submission.original_request())?;
            let delivery_payload = serde_json::to_string(submission.request())?;
            let phone_opt_in =
                submission.request().channel() != relay360_core::message::Channel::Email;
            let inserted=tx.query_opt("INSERT INTO messages(tenant,id,idem,payload,phone_opt_in,delivery_payload) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(tenant,idem) DO NOTHING RETURNING id", &[&key.tenant_id(),&key.message_id(),&idem.as_str(),&payload,&phone_opt_in,&delivery_payload]).await?;
            let result = if inserted.is_some() {
                Acceptance::Created(SendAccepted {
                    message_id: key.message_id().into(),
                    status: AcceptedStatus::Queued,
                })
            } else {
                let row = tx
                    .query_opt(
                        "SELECT id,payload FROM messages WHERE tenant=$1 AND idem=$2",
                        &[&key.tenant_id(), &idem.as_str()],
                    )
                    .await?;
                match Self::check_row(row, submission)? {
                    IdempotencyCheck::Replayed(receipt) => Acceptance::Replayed(receipt),
                    IdempotencyCheck::Conflict => Acceptance::IdempotencyConflict,
                    IdempotencyCheck::Unused => {
                        return Err(io::Error::other("acceptance receipt disappeared").into());
                    }
                }
            };
            tx.commit().await?;
            Ok(result)
        })
    }
    fn get<'a>(
        &'a self,
        key: &'a MessageKey,
    ) -> PortFuture<'a, Result<Option<Message>, StorageError>> {
        Box::pin(async move {
            let row = self
                .client()
                .await?
                .query_opt(
                    "SELECT payload,status FROM messages WHERE tenant=$1 AND id=$2",
                    &[&key.tenant_id(), &key.message_id()],
                )
                .await?;
            row.map(|row| {
                let payload: String = row.get(0);
                let status: String = row.get(1);
                Ok(Message::restore(
                    key.clone(),
                    ValidatedSubmission::try_from(serde_json::from_str::<SendRequest>(&payload)?)?,
                    serde_json::from_str(&status)?,
                ))
            })
            .transpose()
        })
    }
}
impl DispatchStore for PostgresStore {
    fn claim(&self) -> PortFuture<'_, Result<Option<DispatchJob>, StorageError>> {
        Box::pin(async move {
            let mut client = self.client().await?;
            let tx = client.transaction().await?;
            let row=tx.query_opt("SELECT tenant,id,COALESCE(delivery_payload,payload) FROM messages WHERE NOT claimed AND (payload::json->>'channel'='email' OR phone_opt_in) ORDER BY sequence LIMIT 1 FOR UPDATE SKIP LOCKED", &[]).await?;
            let job = if let Some(row) = row {
                let tenant: String = row.get(0);
                let id: String = row.get(1);
                let payload: String = row.get(2);
                tx.execute("UPDATE messages SET claimed=TRUE,status='\"delivery_unknown\"' WHERE tenant=$1 AND id=$2", &[&tenant,&id]).await?;
                Some(DispatchJob {
                    attempt: DeliveryAttempt {
                        attempt_id: format!("attempt_{id}"),
                        message_key: MessageKey::new(tenant, id)?,
                        integration_id: "configured".into(),
                    },
                    submission: ValidatedSubmission::try_from(
                        serde_json::from_str::<SendRequest>(&payload)?,
                    )?,
                })
            } else {
                None
            };
            tx.commit().await?;
            Ok(job)
        })
    }
    fn finish<'a>(
        &'a self,
        job: &'a DispatchJob,
        status: DeliveryStatus,
        provider_id: Option<&'a str>,
    ) -> PortFuture<'a, Result<(), StorageError>> {
        Box::pin(async move {
            let status_json = serde_json::to_string(&status)?;
            let claimed = status != DeliveryStatus::Queued;
            let key = &job.attempt.message_key;
            let count=self.client().await?.execute("UPDATE messages SET status=$1,provider_id=$2,claimed=$3 WHERE tenant=$4 AND id=$5 AND claimed AND status='\"delivery_unknown\"'", &[&status_json,&provider_id,&claimed,&key.tenant_id(),&key.message_id()]).await?;
            if count != 1 {
                return Err(io::Error::other("attempt is no longer current").into());
            }
            Ok(())
        })
    }
}
impl SettingsStore for PostgresStore {
    fn setting<'a>(&'a self, key: &'a str) -> PortFuture<'a, Result<Option<String>, StorageError>> {
        Box::pin(async move {
            Ok(self
                .client()
                .await?
                .query_opt("SELECT value FROM settings WHERE key=$1", &[&key])
                .await?
                .map(|row| row.get(0)))
        })
    }
    fn seed_setting<'a>(
        &'a self,
        key: &'a str,
        value: &'a str,
    ) -> PortFuture<'a, Result<String, StorageError>> {
        Box::pin(async move {
            let mut client = self.client().await?;
            let tx = client.transaction().await?;
            tx.execute(
                "INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING",
                &[&key, &value],
            )
            .await?;
            let stored = tx
                .query_one("SELECT value FROM settings WHERE key=$1", &[&key])
                .await?
                .get(0);
            tx.commit().await?;
            Ok(stored)
        })
    }
    fn replace_setting<'a>(
        &'a self,
        key: &'a str,
        value: &'a str,
    ) -> PortFuture<'a, Result<(), StorageError>> {
        Box::pin(async move {
            self.client().await?.execute("INSERT INTO settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", &[&key,&value]).await?;
            Ok(())
        })
    }
}

impl relay360_core::ports::TemplateStore for PostgresStore {
    fn template_branding<'a>(
        &'a self,
        tenant: &'a TenantId,
    ) -> PortFuture<'a, Result<Option<relay360_core::workspaces::Branding>, StorageError>> {
        Box::pin(async move {
            self.client()
                .await?
                .query_opt(
                    "SELECT branding FROM workspaces WHERE id=$1",
                    &[&tenant.as_str()],
                )
                .await?
                .map(|row| Ok(serde_json::from_str(row.get(0))?))
                .transpose()
        })
    }

    fn list_templates<'a>(
        &'a self,
        tenant: &'a TenantId,
    ) -> PortFuture<'a, Result<Vec<relay360_core::templates::EmailTemplate>, StorageError>> {
        Box::pin(async move {
            self.client()
                .await?
                .query(
                    "SELECT payload FROM email_templates WHERE tenant=$1 ORDER BY name",
                    &[&tenant.as_str()],
                )
                .await?
                .iter()
                .map(|r| Ok(serde_json::from_str(r.get::<_, &str>(0))?))
                .collect()
        })
    }
    fn get_template<'a>(
        &'a self,
        tenant: &'a TenantId,
        name: &'a str,
    ) -> PortFuture<'a, Result<Option<relay360_core::templates::EmailTemplate>, StorageError>> {
        Box::pin(async move {
            self.client()
                .await?
                .query_opt(
                    "SELECT payload FROM email_templates WHERE tenant=$1 AND name=$2",
                    &[&tenant.as_str(), &name],
                )
                .await?
                .map(|r| Ok(serde_json::from_str(r.get::<_, &str>(0))?))
                .transpose()
        })
    }
    fn save_template<'a>(
        &'a self,
        tenant: &'a TenantId,
        template: &'a relay360_core::templates::EmailTemplate,
    ) -> PortFuture<'a, Result<(), StorageError>> {
        Box::pin(async move {
            let payload = serde_json::to_string(template)?;
            self.client().await?.execute("INSERT INTO email_templates(tenant,name,payload) VALUES($1,$2,$3) ON CONFLICT(tenant,name) DO UPDATE SET payload=excluded.payload", &[&tenant.as_str(), &template.name, &payload]).await?;
            Ok(())
        })
    }
}
