//! Small, context-aware interpolation for tenant-owned transactional email.
use crate::message::{EmailContent, ValidationError};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    sync::LazyLock,
};

static HTML_TAG: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?i)^</?(?:a|p|div|span|strong|em|b|i|u|br|hr|table|thead|tbody|tfoot|tr|td|th|h1|h2|h3|h4|h5|h6|ul|ol|li|img|blockquote|pre|code|small|center)(?:\s+[a-z][a-z0-9-]*(?:\s*=\s*(?:"[^"<>]*"|'[^'<>]*'))?)*\s*/?>"#).unwrap()
});

static HTML_ATTRIBUTE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"\s+([a-zA-Z][a-zA-Z0-9-]*)(?:\s*=\s*("[^"<>]*"|'[^'<>]*'))?"#).unwrap()
});

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EmailTemplate {
    pub name: String,
    pub subject: String,
    pub format: TemplateFormat,
    pub body: String,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TemplateFormat {
    Text,
    Html,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TemplatePreview {
    #[serde(default)]
    pub branding: Option<crate::workspaces::Branding>,
    pub template: EmailTemplate,
    pub values: BTreeMap<String, String>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RenderedEmail {
    pub subject: String,
    pub content: EmailContent,
}
fn invalid() -> ValidationError {
    ValidationError {
        field: "template",
        reason: "has invalid syntax, context, values or size",
    }
}
fn identifier(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}
fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}
impl EmailTemplate {
    pub fn validate(&self) -> Result<(), ValidationError> {
        crate::message::validate_reference("template.name", &self.name)?;
        if self.subject.trim().is_empty()
            || self.subject.len() > 998
            || self.subject.contains(['\r', '\n'])
            || self.subject.contains('\0')
            || self.body.contains('\0')
            || self.body.trim().is_empty()
            || self.body.len() > 262_144
        {
            return Err(invalid());
        }
        // A deliberately small HTML-fragment grammar keeps placeholder contexts unambiguous.
        // Static attributes are authored by trusted callers; interpolation never creates markup.
        if self.format == TemplateFormat::Html {
            let mut remaining = self.body.as_str();
            while let Some(index) = remaining.find('<') {
                remaining = &remaining[index..];
                let tag = HTML_TAG.find(remaining).ok_or_else(invalid)?;
                for attribute in HTML_ATTRIBUTE.captures_iter(tag.as_str()) {
                    if let Some(value) = attribute.get(2) {
                        let value = value.as_str();
                        if value.contains("{{") || value.contains("}}") {
                            let name = value
                                .strip_prefix("\"{{url:")
                                .and_then(|s| s.strip_suffix("}}\""));
                            if &attribute[1] != "href" || !name.is_some_and(identifier) {
                                return Err(invalid());
                            }
                        }
                    }
                }
                remaining = &remaining[tag.end()..];
            }
        }
        let mut used = BTreeSet::new();
        self.interpolate(&self.subject, false, None, &mut used)?;
        self.interpolate(
            &self.body,
            self.format == TemplateFormat::Html,
            None,
            &mut used,
        )?;
        if used.len() > 64 {
            return Err(invalid());
        }
        Ok(())
    }
    fn interpolate(
        &self,
        source: &str,
        html: bool,
        values: Option<&BTreeMap<String, String>>,
        used: &mut BTreeSet<String>,
    ) -> Result<String, ValidationError> {
        let mut out = String::new();
        let mut offset = 0;
        let mut in_tag = false;
        while let Some(start) = source[offset..].find("{{") {
            let start = offset + start;
            if source[offset..start].contains("}}") {
                return Err(invalid());
            }
            let literal = &source[offset..start];
            if html {
                for ch in literal.chars() {
                    match ch {
                        '<' => in_tag = true,
                        '>' => in_tag = false,
                        _ => {}
                    }
                }
            }
            out.push_str(literal);
            let end = source[start + 2..]
                .find("}}")
                .map(|n| n + start + 2)
                .ok_or_else(invalid)?;
            let token = &source[start + 2..end];
            let (url, name) = token
                .strip_prefix("url:")
                .map_or((false, token), |n| (true, n));
            if !identifier(name) {
                return Err(invalid());
            }
            if html {
                let prefix = &source[..start];
                if url {
                    if !in_tag
                        || !prefix.ends_with(" href=\"")
                        || !source[end + 2..].starts_with('"')
                    {
                        return Err(invalid());
                    }
                } else if in_tag {
                    return Err(invalid());
                }
            } else if url {
                return Err(invalid());
            }
            used.insert(name.to_owned());
            let value = match values {
                Some(v) => v.get(name).ok_or_else(invalid)?.as_str(),
                None => "example",
            };
            if values.is_some()
                && url
                && (!(value.starts_with("https://") || value.starts_with("http://"))
                    || value.chars().any(|c| c.is_control() || c.is_whitespace())
                    || value
                        .split_once("://")
                        .is_none_or(|(_, host)| host.is_empty() || host.starts_with('/')))
            {
                return Err(invalid());
            }
            out.push_str(&if html {
                escape(value)
            } else {
                value.to_owned()
            });
            if out.len() > 262_144 {
                return Err(invalid());
            }
            offset = end + 2;
        }
        if source[offset..].contains("}}") {
            return Err(invalid());
        }
        out.push_str(&source[offset..]);
        if out.len() > 262_144 {
            return Err(invalid());
        }
        Ok(out)
    }
    pub fn render(
        &self,
        values: &BTreeMap<String, String>,
    ) -> Result<RenderedEmail, ValidationError> {
        self.validate()?;
        if values.len() > 64
            || values
                .iter()
                .any(|(k, v)| !identifier(k) || v.len() > 65_536 || v.contains('\0'))
        {
            return Err(invalid());
        }
        let mut used = BTreeSet::new();
        let subject = self.interpolate(&self.subject, false, Some(values), &mut used)?;
        let body = self.interpolate(
            &self.body,
            self.format == TemplateFormat::Html,
            Some(values),
            &mut used,
        )?;
        if body.trim().is_empty()
            || used.len() != values.len()
            || subject.trim().is_empty()
            || subject.len() > 998
            || subject.contains(['\r', '\n'])
        {
            return Err(invalid());
        }
        Ok(RenderedEmail {
            subject,
            content: match self.format {
                TemplateFormat::Text => EmailContent::Text { body },
                TemplateFormat::Html => EmailContent::Html { body },
            },
        })
    }
}
