import {
  readLibrary,
  saveLocal,
  deleteLocal,
  readDraft,
  saveDraft,
} from "./local-templates";
import type { Branding } from "./customer";
import { useEffect, useState } from "react";
import {
  Button,
  Card,
  FormField,
  TextField,
  Select,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@accord360/ui";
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
const drafts = new Map<string, { draft: EmailTemplate; values: string }>();
export function TemplateEditor({
  workspaceId,
  signal,
  branding,
  draftScope = "local",
  canSave = true,
}: {
  workspaceId?: string;
  branding?: Branding;
  draftScope?: string;
  canSave?: boolean;
  signal: AbortSignal;
}) {
  const [library, setLibrary] = useState<"local" | "workspace">(() => {
    try {
      return workspaceId &&
        localStorage.getItem("relay360.template-library.v1") !== "local"
        ? "workspace"
        : "local";
    } catch {
      return workspaceId ? "workspace" : "local";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("relay360.template-library.v1", library);
    } catch {}
  }, [library]);
  const local = library === "local";
  const scope = local ? "local" : draftScope;
  const [initial] = useState(() => {
    if (drafts.has(scope)) return drafts.get(scope)!;
    if (local) {
      try {
        return readDraft();
      } catch {}
    }
    return null;
  });
  const [draft, setDraft] = useState<EmailTemplate>(
    () => initial?.draft || blank,
  );
  const [items, setItems] = useState<EmailTemplate[]>([]);
  const [values, setValues] = useState(
    () => initial?.values || '{"name":"Alex"}',
  );
  const [tab, setTab] = useState<"build" | "preview" | "request">("build");
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    drafts.set(scope, { draft, values });
    if (local) {
      try {
        saveDraft(draft, values);
      } catch {
        setError(
          "Browser storage is unavailable or full. Keep a copy of your draft; it has not been saved locally.",
        );
      }
    }
  }, [scope, draft, values, local]);
  useEffect(() => {
    if (local) {
      try {
        setItems(readLibrary());
      } catch {
        setError(
          "The local template library is unavailable. Existing browser data has been preserved.",
        );
      }
    } else setItems([]);
  }, [local]);
  const previewKey = JSON.stringify([draft, values, refresh, branding]);
  const currentPreview = preview?.key === previewKey ? preview : null;

  useEffect(() => {
    if (tab === "build" || signal.aborted) return;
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
          credentials: "same-origin",
          cache: "no-store",
          signal: previewSignal,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            template: { ...draft, name: draft.name || "draft" },
            values: parsed,
            ...(branding ? { branding } : {}),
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
  }, [tab, draft, values, previewKey, signal, branding]);

  async function request(payload?: unknown) {
    const response = await fetch("/api/v1/email-templates", {
      method: payload ? "POST" : "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal,
      headers: {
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
      if (!local && !workspaceId)
        throw Error(
          "Select a signed-in workspace to manage workspace templates.",
        );
      if (!local && action === "save" && !canSave)
        throw Error(
          "Your workspace role can read templates but cannot save them.",
        );
      const result = local
        ? action === "save"
          ? saveLocal(draft)
          : readLibrary()
        : action === "save"
          ? (await request(draft), await request())
          : await request();
      if (!signal.aborted) {
        setItems(result);
        setNotice(
          action === "save"
            ? local
              ? "Template saved in this browser. It stays here after reload; it is not published to a workspace."
              : "Template saved to workspace. Future saved-template sends use this version."
            : local
              ? "Browser templates loaded."
              : "Workspace templates loaded.",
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
      <p>Build, save and preview templates without a sending key.</p>
      <p>
        {local
          ? "Saved in this browser on this device. Local templates are not shared with a workspace or registered with the API. Clearing browser data removes them."
          : "Saved privately in the selected workspace using your sign-in session. Your workspace role controls editing."}
      </p>
      {!local && !canSave && (
        <p>
          Your workspace role is read only. You can preview or save a separate
          copy in this browser.
        </p>
      )}
      <Card>
        <Tabs
          value={tab}
          onValueChange={(value) => {
            setTab(value as "build" | "preview" | "request");
            setPreview(null);
          }}
        >
          <TabsList aria-label="Template editor">
            <TabsTrigger value="build">Build</TabsTrigger>
            <TabsTrigger value="preview">Preview</TabsTrigger>
            <TabsTrigger value="request">Request body</TabsTrigger>
          </TabsList>
          <div className="template-fields">
            {workspaceId && (
              <FormField label="Template library">
                <Select
                  disabled={busy}
                  value={library}
                  onChange={(event) => {
                    setLibrary(event.target.value as "local" | "workspace");
                    setNotice("");
                    setError("");
                  }}
                >
                  <option value="workspace">Selected workspace</option>
                  <option value="local">This browser</option>
                </Select>
              </FormField>
            )}
            <div>
              <Button disabled={busy} onClick={() => run("load")}>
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
          <TabsContent value="build" forceMount hidden={tab !== "build"}>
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
                <Button
                  disabled={(!local && !canSave) || busy}
                  onClick={() => run("save")}
                >
                  Save template
                </Button>
                {local && (
                  <Button
                    variant="secondary"
                    disabled={busy || !items.some((t) => t.name === draft.name)}
                    onClick={() => {
                      try {
                        setItems(deleteLocal(draft.name));
                        setNotice(
                          "Template removed from this browser library. Your open draft is preserved.",
                        );
                      } catch {
                        setError(
                          "The template could not be removed. Browser data was preserved.",
                        );
                      }
                    }}
                  >
                    Delete local template
                  </Button>
                )}
              </div>
            </div>
          </TabsContent>
          <TabsContent value="preview" forceMount hidden={tab !== "preview"}>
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
                aria-busy={
                  !currentPreview || currentPreview.status === "loading"
                }
              >
                {(!currentPreview || currentPreview.status === "loading") && (
                  <p role="status">Rendering preview…</p>
                )}
                {currentPreview?.status === "error" && (
                  <p role="alert">{currentPreview.error}</p>
                )}
                {currentPreview?.status === "ready" &&
                  currentPreview.result && (
                    <>
                      <h2>Preview</h2>
                      <strong>{currentPreview.result.subject}</strong>
                      {branding && (
                        <div className="email-brand-preview">
                          <p>
                            From:{" "}
                            {branding.default_sender ||
                              "Set a default sender in workspace settings"}
                          </p>
                        </div>
                      )}
                      {currentPreview.result.content.type === "html" ? (
                        <iframe
                          title="Email preview"
                          sandbox=""
                          referrerPolicy="no-referrer"
                          srcDoc={`<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">${currentPreview.result.content.body}`}
                        />
                      ) : (
                        <pre>{currentPreview.result.content.body}</pre>
                      )}
                    </>
                  )}
              </div>
            </div>
          </TabsContent>
          <TabsContent value="request" forceMount hidden={tab !== "request"}>
            <div className="template-fields">
              <p>
                This request uses your current unsaved draft and example values
                as inline email content
                {local
                  ? ". Browser-local templates do not exist in the API's saved-template library"
                  : ". To reference a saved workspace template by name, save it to your workspace first"}
                . Sending requires an authorized workspace session or a sending
                key, an approved sender and a unique Idempotency-Key header.
              </p>
              {(!currentPreview || currentPreview.status === "loading") && (
                <p role="status">Rendering request body…</p>
              )}
              {currentPreview?.status === "error" && (
                <p role="alert">{currentPreview.error}</p>
              )}
              {currentPreview?.status === "ready" && currentPreview.result && (
                <pre aria-label="Email request body">
                  {JSON.stringify(
                    {
                      channel: "email",
                      sender_id: "your-sender-id",
                      to: "recipient@example.com",
                      purpose: "transactional",
                      subject: currentPreview.result.subject,
                      content: currentPreview.result.content,
                    },
                    null,
                    2,
                  )}
                </pre>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </Card>
    </div>
  );
}
