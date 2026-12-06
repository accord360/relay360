//! Customer workspace policy and validated reusable email branding.
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum WorkspaceRole {
    Owner,
    Admin,
    Editor,
    Viewer,
}
impl WorkspaceRole {
    pub fn can_manage(self) -> bool {
        matches!(self, Self::Owner | Self::Admin)
    }
    pub fn can_write(self) -> bool {
        self != Self::Viewer
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Admin => "admin",
            Self::Editor => "editor",
            Self::Viewer => "viewer",
        }
    }
}
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Branding {
    pub logo_url: String,
    pub primary_color: String,
    pub footer: String,
    pub default_sender: String,
}
impl Default for Branding {
    fn default() -> Self {
        Self {
            logo_url: String::new(),
            primary_color: "#2563eb".into(),
            footer: String::new(),
            default_sender: String::new(),
        }
    }
}
impl Branding {
    pub fn valid(&self) -> bool {
        (self.logo_url.is_empty()
            || (self.logo_url.starts_with("https://")
                && self.logo_url.len() <= 2048
                && !self
                    .logo_url
                    .chars()
                    .any(|c| c.is_control() || c.is_whitespace())))
            && self.primary_color.len() == 7
            && self.primary_color.starts_with('#')
            && self.primary_color[1..]
                .bytes()
                .all(|b| b.is_ascii_hexdigit())
            && self.footer.len() <= 2000
            && !self.footer.contains('\0')
            && (self.default_sender.is_empty()
                || (self.default_sender.len() <= 254
                    && self
                        .default_sender
                        .split_once('@')
                        .is_some_and(|(local, domain)| !local.is_empty() && valid_domain(domain))
                    && !self
                        .default_sender
                        .chars()
                        .any(|c| c.is_control() || c.is_whitespace() || "<>\"(),;:".contains(c))))
    }
}
pub fn valid_domain(value: &str) -> bool {
    value.len() <= 253
        && value.contains('.')
        && value.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}
#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub enum WorkspaceAction {
    Branding { branding: Branding },
    Invite { email: String, role: WorkspaceRole },
    RemoveMember { user_id: String },
    CreateKey { name: String },
    RevokeKey { key_id: String },
    ConnectDomain { domain: String },
    VerifyDomain { domain: String },
}

impl Branding {
    /// Apply branding to a rendered saved-template snapshot; raw API content stays caller-owned.
    pub fn apply(
        &self,
        email: &mut crate::templates::RenderedEmail,
    ) -> Result<(), crate::message::ValidationError> {
        use crate::message::{EmailContent, ValidationError};
        if !self.valid() {
            return Err(ValidationError {
                field: "branding",
                reason: "has invalid logo, color, footer or sender",
            });
        }
        let escape = |value: &str| {
            value
                .replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;")
                .replace('"', "&quot;")
                .replace('\'', "&#39;")
        };
        match &mut email.content {
            EmailContent::Text { body } => {
                if !self.footer.is_empty() {
                    body.push_str("\n\n");
                    body.push_str(&self.footer);
                }
            }
            EmailContent::Html { body } => {
                let logo = if self.logo_url.is_empty() {
                    String::new()
                } else {
                    format!(
                        "<img src=\"{}\" alt=\"Workspace logo\" width=\"120\">",
                        escape(&self.logo_url)
                    )
                };
                let footer = if self.footer.is_empty() {
                    String::new()
                } else {
                    format!("<p>{}</p>", escape(&self.footer).replace('\n', "<br>"))
                };
                *body = format!(
                    "<div style=\"border-top:4px solid {};padding:24px\">{}{}{}</div>",
                    self.primary_color, logo, body, footer
                );
            }
            _ => {
                return Err(ValidationError {
                    field: "branding",
                    reason: "requires rendered text or HTML",
                });
            }
        }
        Ok(())
    }
}
