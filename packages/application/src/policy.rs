use relay360_core::{
    message::{EmailPurpose, SendRequest, TenantId},
    ports::{PromotionalPermission, SendPolicyStore},
};

use crate::ApplicationError;

pub(crate) async fn check(
    store: &dyn SendPolicyStore,
    tenant: &TenantId,
    request: &SendRequest,
) -> Result<(), ApplicationError> {
    if !store.submission_is_allowed(tenant, request).await? {
        return Err(ApplicationError::SenderUnavailable);
    }
    if !store
        .sender_is_enabled(tenant, request.sender_id(), request.channel())
        .await?
    {
        return Err(ApplicationError::SenderUnavailable);
    }

    if let SendRequest::Email { to, .. } = request
        && store.email_unsubscribed(tenant, to).await?
    {
        return Err(ApplicationError::RecipientSuppressed);
    }

    if let SendRequest::Email {
        to,
        purpose: EmailPurpose::Promotional,
        ..
    } = request
    {
        match store.promotional_permission(tenant, to).await? {
            PromotionalPermission::Consented => {}
            PromotionalPermission::NoConsent => {
                return Err(ApplicationError::PromotionalConsentRequired);
            }
            PromotionalPermission::Suppressed => return Err(ApplicationError::RecipientSuppressed),
        }
    }
    Ok(())
}
