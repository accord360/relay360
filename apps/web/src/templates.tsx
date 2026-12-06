import { useEffect, useId, useRef, useState } from "react";
import { Button, Card, FormField, TextField, Select } from "@accord360/ui";
export type EmailTemplate = {
  name: string;
  subject: string;
  format: "text" | "html";
  body: string;
};
type RenderedEmail = {
  subject: string;
  content: { type: string; body: string };
};
type PreviewState = {
  key: string;
  status: "loading" | "ready" | "error";
  result?: RenderedEmail;
  error?: string;
};
const blank: EmailTemplate = {
  name: "",
  subject: "Hello {{name}}",
  format: "text",
  body: "Hello {{name}},\nWelcome to our app.",
};
export function TemplateEditor({
  apiKey,
  signal,
}: {
  apiKey: string;
  signal: AbortSignal;
}) {
  const [draft, setDraft] = useState<EmailTemplate>(blank);
  const [items, setItems] = useState<EmailTemplate[]>([]);
  const [values, setValues] = useState('{"name":"Alex"}');
  const [tab, setTab] = useState<"build" | "preview">("build");
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const id = useId();
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const previewKey = JSON.stringify([draft, values, refresh]);
  const currentPreview = preview?.key === previewKey ? preview : null;

  useEffect(() => {
    if (tab !== "preview" || signal.aborted) return;
    const controller = new AbortController();
    const previewSignal = AbortSignal.any([signal, controller.signal]);
    let active = true;
    setPreview({ key: previewKey, status: "loading" });
    async function render() {
      try {
        const parsed: unknown = JSON.parse(values);
        if (
          !parsed ||
          Array.isArray(parsed) ||
          typeof parsed !== "object" ||
          Object.values(parsed).some((value) => typeof value !== "string")
        )
          throw new Error("Example values must be a JSON object of strings.");
        const response = await fetch("/api/v1/email-templates/preview", {
          method: "POST",
          credentials: "omit",
          cache: "no-store",
          signal: previewSignal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            template: { ...draft, name: draft.name || "draft" },
            values: parsed,
          }),
        });
        const result = await response.json();
        if (!response.ok)
          throw new Error(result.message || "Template preview failed");
        if (active && !previewSignal.aborted)
          setPreview({ key: previewKey, status: "ready", result });
      } catch (error) {
        if (active && !previewSignal.aborted)
          setPreview({
            key: previewKey,
            status: "error",
            error: (error as Error).message,
          });
      }
    }
    void render();
    return () => {
      active = false;
      controller.abort();
    };
  }, [tab, draft, values, previewKey, signal]);

  async function request(payload?: unknown) {
    const response = await fetch("/api/v1/email-templates", {
      method: payload ? "POST" : "GET",
      credentials: "omit",
      cache: "no-store",
      signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(payload ? { "Content-Type": "application/json" } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
    if (response.status === 204) return;
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.message || "Template request failed");
    return result;
  }
  async function run(action: "load" | "save") {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      if (action === "save") await request(draft);
      const result = await request();
      if (!signal.aborted) {
        setItems(result);
        setNotice(
          action === "save"
            ? "Template saved. Future sends use this version."
            : "Templates loaded.",
        );
      }
    } catch (error) {
      if (!signal.aborted) setError((error as Error).message);
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  function change(update: Partial<EmailTemplate>) {
    setDraft({ ...draft, ...update });
    setPreview(null);
    setNotice("");
    setError("");
  }
  function openDraft(next: EmailTemplate) {
    setDraft(next);
    setPreview(null);
    setNotice("");
    setError("");
    setTab("build");
  }
  return (
    <div className="template-editor">
      <h1>Email templates</h1>
      <p>
        Create reusable transactional email for your connected tenant. Preview
        drafts without an API key. Previewing never sends mail.
      </p>
      {!apiKey && (
        <p role="status">Connect your API key to manage templates.</p>
      )}
      <Card>
        <div
          className="template-tabs"
          role="tablist"
          aria-label="Template editor"
        >
          {(["build", "preview"] as const).map((value, index) => (
            <Button
              key={value}
              ref={(node) => {
                tabs.current[index] = node;
              }}
              id={`${id}-${value}-tab`}
              role="tab"
              aria-selected={tab === value}
              aria-controls={`${id}-${value}-panel`}
              tabIndex={tab === value ? 0 : -1}
              variant={tab === value ? "primary" : "ghost"}
              onClick={() => {
                if (tab !== value) setPreview(null);
                setTab(value);
              }}
              onKeyDown={(event) => {
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? 1
                      : event.key === "ArrowRight" || event.key === "ArrowLeft"
                        ? 1 - index
                        : null;
                if (next !== null) {
                  event.preventDefault();
                  setPreview(null);
                  setTab(next === 0 ? "build" : "preview");
                  tabs.current[next]?.focus();
                }
              }}
            >
              {value === "build" ? "Build" : "Preview"}
            </Button>
          ))}
        </div>
        <div className="template-fields">
          <div>
            <Button disabled={!apiKey || busy} onClick={() => run("load")}>
              Load templates
            </Button>{" "}
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => openDraft(blank)}
            >
              New template
            </Button>
          </div>
          <FormField label="Saved template">
            <Select
              value=""
              disabled={busy}
              onChange={(event) => {
                const item = items.find(
                  (template) => template.name === event.target.value,
                );
                if (item) openDraft(item);
              }}
            >
              <option value="">Choose a template to edit</option>
              {items.map((item) => (
                <option key={item.name} value={item.name}>
                  {item.name}
                </option>
              ))}
            </Select>
          </FormField>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
        </div>
        <div
          id={`${id}-build-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-build-tab`}
          hidden={tab !== "build"}
          tabIndex={0}
        >
          <div className="template-fields">
            <FormField label="Template name">
              <TextField
                value={draft.name}
                onChange={(event) => change({ name: event.target.value })}
                placeholder="account-confirmation"
              />
            </FormField>
            <FormField label="Subject">
              <TextField
                value={draft.subject}
                onChange={(event) => change({ subject: event.target.value })}
              />
            </FormField>
            <FormField label="Body format">
              <Select
                value={draft.format}
                onChange={(event) =>
                  change({
                    format: event.target.value as EmailTemplate["format"],
                  })
                }
              >
                <option value="text">Text</option>
                <option value="html">HTML</option>
              </Select>
            </FormField>
            <FormField label="Template body">
              <textarea
                aria-label="Template body"
                rows={10}
                value={draft.body}
                onChange={(event) => change({ body: event.target.value })}
              />
            </FormField>
            <p>
              Use {"{{name}}"} for text values. In HTML, links use{" "}
              {`<a href="{{url:confirmation_link}}">Confirm</a>`}. Other
              attribute substitutions are rejected.
            </p>
            <div>
              <Button disabled={!apiKey || busy} onClick={() => run("save")}>
                Save template
              </Button>
            </div>
          </div>
        </div>
        <div
          id={`${id}-preview-panel`}
          role="tabpanel"
          aria-labelledby={`${id}-preview-tab`}
          hidden={tab !== "preview"}
          tabIndex={0}
        >
          <div className="template-fields">
            <FormField label="Example values (JSON)">
              <textarea
                aria-label="Example values (JSON)"
                rows={5}
                value={values}
                onChange={(event) => setValues(event.target.value)}
              />
            </FormField>
            <p>
              Changes to example values update the preview automatically. Your
              draft is not saved or sent.
            </p>
            <div>
              <Button
                variant="secondary"
                onClick={() => setRefresh((value) => value + 1)}
              >
                Refresh preview
              </Button>
            </div>
            <div
              aria-busy={!currentPreview || currentPreview.status === "loading"}
            >
              {(!currentPreview || currentPreview.status === "loading") && (
                <p role="status">Rendering preview…</p>
              )}
              {currentPreview?.status === "error" && (
                <p role="alert">{currentPreview.error}</p>
              )}
              {currentPreview?.status === "ready" && currentPreview.result && (
                <>
                  <h2>Preview</h2>
                  <strong>{currentPreview.result.subject}</strong>
                  {currentPreview.result.content.type === "html" ? (
                    <iframe
                      title="Email preview"
                      sandbox=""
                      referrerPolicy="no-referrer"
                      srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">${currentPreview.result.content.body}`}
                    />
                  ) : (
                    <pre>{currentPreview.result.content.body}</pre>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </Card>
      <h2>Use from your app</h2>
      <p>
        Submit to POST /v1/messages with your sender and recipient,
        transactional purpose, and this content. Omit subject; the saved
        template supplies it.
      </p>
      <pre>
        {JSON.stringify(
          {
            type: "saved_template",
            name: draft.name || "account-confirmation",
            values: { name: "Alex" },
          },
          null,
          2,
        )}
      </pre>
    </div>
  );
}
