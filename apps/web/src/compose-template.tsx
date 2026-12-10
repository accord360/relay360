import { t, useLocale } from "./i18n";
import { useQuery } from "@tanstack/react-query";
import { Button, FormField, Select, TextField } from "@accord360/ui";
import { Link } from "@tanstack/react-router";
import { RefreshCw, FileText } from "lucide-react";
import type { EmailTemplate } from "./templates";
import type { Branding } from "./customer";

export type TemplateRender = {
  subject: string;
  content: { type: "text" | "html"; body: string };
};
// Discover input names only. Validation, URL checks, escaping and rendering belong to the server.
export function valueFields(template?: EmailTemplate) {
  const fields = new Map<string, boolean>();
  for (const match of (template
    ? template.subject + "\n" + template.body
    : ""
  ).matchAll(/\{\{(url:)?([A-Za-z0-9_]{1,64})\}\}/g)) {
    fields.set(match[2], fields.get(match[2]) === true || !!match[1]);
  }
  return [...fields].map(([name, url]) => ({ name, url }));
}
async function json<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    credentials: "same-origin",
    cache: "no-store",
  });
  const result = await response.json();
  if (!response.ok)
    throw Error(
      result.message ||
        "Workspace templates are unavailable. Try refreshing the library.",
    );
  return result;
}
export function useComposeTemplate({
  workspace,
  enabled,
  name,
  values,
  branding,
  signal,
}: {
  workspace?: string;
  enabled: boolean;
  name: string;
  values: Record<string, string>;
  branding?: Branding;
  signal: AbortSignal;
}) {
  const library = useQuery({
    queryKey: ["compose-templates", workspace],
    enabled: enabled && !!workspace,
    queryFn: ({ signal: querySignal }) =>
      json<EmailTemplate[]>("/api/v1/email-templates", {
        signal: AbortSignal.any([signal, querySignal]),
      }),
  });
  const template = library.data?.find((item) => item.name === name);
  const fields = valueFields(template);
  const complete =
    !!template && fields.every(({ name }) => Object.hasOwn(values, name));
  const rendered = useQuery({
    queryKey: [
      "compose-template-preview",
      workspace,
      template,
      values,
      branding,
    ],
    enabled: enabled && complete,
    queryFn: ({ signal: querySignal }) =>
      json<TemplateRender>("/api/v1/email-templates/preview", {
        method: "POST",
        signal: AbortSignal.any([signal, querySignal]),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          template,
          values,
          ...(branding ? { branding } : {}),
        }),
      }),
  });
  return { library, template, fields, rendered, complete };
}
export function SavedTemplateFields({
  state,
  name,
  values,
  select,
  change,
  locked,
  workspaceName,
  localSmtp,
}: {
  state: ReturnType<typeof useComposeTemplate>;
  name: string;
  values: Record<string, string>;
  select: (name: string) => void;
  change: (name: string, value: string) => void;
  locked: boolean;
  workspaceName: string;
  localSmtp: boolean;
}) {
  useLocale();
  const { library, template, fields, rendered } = state;
  return (
    <div className="saved-compose-template">
      <div className="saved-template-heading">
        <FileText size={17} />
        <div>
          <strong>{t("Workspace email template")}</strong>
          <p>
            {t(
              "Saved in {workspace}. Browser-local drafts must be saved to this workspace first.",
              { workspace: workspaceName },
            )}
          </p>
        </div>
      </div>
      {library.isPending ? (
        <p role="status">{t("Loading workspace templates…")}</p>
      ) : library.error ? (
        <div className="notice danger" role="alert">
          <div>
            <strong>{t("Couldn’t load workspace templates")}</strong>
            <p>{t(library.error.message)}</p>
          </div>
        </div>
      ) : !library.data?.length ? (
        <div className="notice subtle">
          <div>
            <strong>{t("No saved workspace templates yet")}</strong>
            <p>
              {t(
                "Save your account-confirmation template to this workspace, then refresh this library.",
              )}
            </p>
            <Link to="/dashboard/templates">{t("Open email templates →")}</Link>
          </div>
        </div>
      ) : (
        <FormField label={t("Saved workspace template")}>
          <Select
            value={name}
            disabled={locked || library.isFetching}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">{t("Choose a saved template")}</option>
            {library.data.map((item) => (
              <option key={item.name} value={item.name}>
                {item.name}
              </option>
            ))}
          </Select>
        </FormField>
      )}
      <div className="template-source-actions">
        <Link to="/dashboard/templates">{t("Manage templates")}</Link>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={locked || library.isFetching}
          onClick={() => void library.refetch()}
        >
          <RefreshCw size={14} />
          {t("Refresh templates")}
        </Button>
      </div>
      {name && !template && !library.isPending && !library.error && (
        <p role="alert">
          {t(
            "This template is no longer available in this workspace. Refresh and select a saved template.",
          )}
        </p>
      )}
      {template && (
        <>
          <div className="saved-subject">
            <span className="eyebrow">{t("SUBJECT FROM SAVED TEMPLATE")}</span>
            <strong>{rendered.data?.subject || template.subject}</strong>
            <p>
              {t(
                "The saved subject is rendered with your values. Edit the template to change it; Compose does not override it.",
              )}
            </p>
          </div>
          {fields.length ? (
            <div className="template-value-fields">
              <h4>{t("Template values")}</h4>
              {fields.map(({ name, url }) => (
                <FormField key={name} label={name}>
                  <TextField
                    required
                    type={url ? "url" : "text"}
                    value={values[name] ?? ""}
                    placeholder={
                      url
                        ? "https://your-app.example/confirm"
                        : t("Value for {name}", { name })
                    }
                    onChange={(e) => change(name, e.target.value)}
                  />
                  <small>
                    {url
                      ? t("An HTTP or HTTPS link, validated by the server.")
                      : t(
                          "Inserted as text; HTML values are escaped by the server.",
                        )}
                  </small>
                </FormField>
              ))}
            </div>
          ) : (
            <p>{t("This template has no variable values.")}</p>
          )}
          <p className="template-send-note">
            {localSmtp
              ? t(
                  "Local SMTP: Relay360 renders this saved template into transactional text or HTML before dispatch. Only your configured local mailbox policy is used.",
                )
              : t(
                  "Relay360 renders and snapshots the saved template when the message is accepted.",
                )}
          </p>
          {!state.complete ? (
            <p className="preview-prompt">
              {t("Enter the template values to render a preview.")}
            </p>
          ) : rendered.isPending || rendered.isFetching ? (
            <p role="status">{t("Rendering email preview…")}</p>
          ) : rendered.error ? (
            <div className="notice danger" role="alert">
              <div>
                <strong>{t("Check your template values")}</strong>
                <p>{t(rendered.error.message)}</p>
              </div>
            </div>
          ) : (
            rendered.data && (
              <section
                className="compose-rendered-email"
                aria-label={t("Rendered template preview")}
              >
                <div>
                  <span className="eyebrow">{t("EMAIL PREVIEW")}</span>
                  <h4>{rendered.data.subject}</h4>
                </div>
                {rendered.data.content.type === "html" ? (
                  <iframe
                    title={t("Saved template email preview")}
                    sandbox=""
                    referrerPolicy="no-referrer"
                    srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">${rendered.data.content.body}`}
                  />
                ) : (
                  <pre>{rendered.data.content.body}</pre>
                )}
                <small>
                  {t(
                    "The saved version at acceptance is authoritative. Previewing never sends email.",
                  )}
                </small>
              </section>
            )
          )}
        </>
      )}
    </div>
  );
}
