import {
  readLibrary,
  saveLocal,
  deleteLocal,
  readDraft,
  saveDraft,
} from "./local-templates";
import type { Branding } from "./customer";
import {
  FileText,
  Plus,
  Save,
  RefreshCw,
  HardDrive,
  Users,
  Check,
  Trash2,
} from "lucide-react";
import { Link } from "@tanstack/react-router";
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
  workspaceName = "Workspace",
  signal,
  branding,
  draftScope = "local",
  canSave = true,
}: {
  workspaceId?: string;
  workspaceName?: string;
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
  const [pendingAction, setPendingAction] = useState<"load" | "save" | null>(
    null,
  );
  const busy = pendingAction !== null;
  const [filter, setFilter] = useState("");
  const [libraryExpanded, setLibraryExpanded] = useState(
    () => window.matchMedia("(min-width: 801px)").matches,
  );
  useEffect(() => {
    const media = window.matchMedia("(min-width: 801px)");
    const update = () => setLibraryExpanded(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [localDraftStored, setLocalDraftStored] = useState(false);
  useEffect(() => {
    drafts.set(scope, { draft, values });
    if (local) {
      try {
        saveDraft(draft, values);
        setLocalDraftStored(true);
      } catch {
        setLocalDraftStored(false);
        setError(
          "Browser storage is unavailable or full. Keep a copy of your draft; it has not been saved locally.",
        );
      }
    }
  }, [scope, draft, values, local]);
  useEffect(() => {
    const controller = new AbortController();
    const listSignal = AbortSignal.any([signal, controller.signal]);
    let active = true;
    setItems([]);
    setListError("");
    setLoading(true);
    async function load() {
      try {
        const result = local
          ? readLibrary()
          : await request(undefined, listSignal);
        if (active && !listSignal.aborted) setItems(result);
      } catch (e) {
        if (active && !listSignal.aborted)
          setListError(
            local
              ? "Browser storage is unavailable. Your existing data has been preserved."
              : (e as Error).message,
          );
      } finally {
        if (active && !listSignal.aborted) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [local, workspaceId, signal]);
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

  async function request(payload?: unknown, requestSignal = signal) {
    const response = await fetch("/api/v1/email-templates", {
      method: payload ? "POST" : "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: requestSignal,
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
    setPendingAction(action);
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
      if (!signal.aborted) setPendingAction(null);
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
  const saved = items.some(
    (item) =>
      item.name === draft.name &&
      item.subject === draft.subject &&
      item.format === draft.format &&
      item.body === draft.body,
  );
  const visibleItems = items.filter((item) =>
    (item.name + " " + item.subject)
      .toLowerCase()
      .includes(filter.toLowerCase()),
  );
  return (
    <div className="template-editor">
      <div className="workflow-heading">
        <div>
          <span className="eyebrow">CONTENT LIBRARY</span>
          <h1>Email templates</h1>
          <p>Create, preview and manage reusable email content.</p>
        </div>
        <Button onClick={() => openDraft(blank)} disabled={busy}>
          <Plus size={16} />
          New template
        </Button>
      </div>
      <div className="template-workbench">
        <Card className="template-library">
          <div className="library-heading">
            <h2>Your templates</h2>
            <span className="count-label">{items.length}</span>
          </div>
          {workspaceId && (
            <FormField label="Template library">
              <Select
                disabled={busy}
                value={library}
                onChange={(event) => {
                  drafts.set(scope, { draft, values });
                  const next = event.target.value as "local" | "workspace";
                  const nextScope = next === "local" ? "local" : draftScope;
                  let prior = drafts.get(nextScope);
                  if (!prior && next === "local") {
                    try {
                      prior = readDraft() || undefined;
                    } catch {}
                  }
                  setLibrary(next);
                  setNotice("");
                  setError("");
                  setFilter("");
                  if (prior) {
                    setDraft(prior.draft);
                    setValues(prior.values);
                    setPreview(null);
                  }
                }}
              >
                <option value="workspace">Workspace · {workspaceName}</option>
                <option value="local">This browser</option>
              </Select>
            </FormField>
          )}
          <div className="library-scope">
            {local ? <HardDrive size={15} /> : <Users size={15} />}
            <div>
              <strong>
                {local
                  ? "Private to this browser"
                  : "Shared with your workspace"}
              </strong>
              <p>
                {local
                  ? "Stored on this device only. Clearing browser data removes local copies."
                  : `Templates for ${workspaceName}. Your role controls editing.`}
              </p>
            </div>
          </div>
          <details
            className="library-disclosure"
            open={libraryExpanded}
            onToggle={(event) => setLibraryExpanded(event.currentTarget.open)}
          >
            <summary>
              Browse templates <span>{items.length} saved</span>
            </summary>
            <FormField label="Search templates">
              <TextField
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Search by name or subject"
              />
            </FormField>
            <div
              className="library-list"
              aria-label="Template list"
              aria-busy={loading}
            >
              {loading ? (
                <p className="library-empty" role="status">
                  Loading templates…
                </p>
              ) : listError ? (
                <div className="library-empty">
                  <p role="alert">{listError}</p>
                </div>
              ) : visibleItems.length ? (
                visibleItems.map((item) => (
                  <button
                    type="button"
                    key={item.name}
                    aria-pressed={draft.name === item.name}
                    className={`template-list-item ${draft.name === item.name ? "selected" : ""}`}
                    onClick={() => openDraft(item)}
                  >
                    <FileText size={17} />
                    <span>
                      <strong>{item.name}</strong>
                      <small>{item.subject}</small>
                    </span>
                    <span className="template-format">
                      {item.format === "html" ? "HTML" : "Text"}
                    </span>
                  </button>
                ))
              ) : (
                <div className="library-empty">
                  <FileText size={25} />
                  <h3>
                    {filter ? "No matching templates" : "No templates yet"}
                  </h3>
                  <p>
                    {filter
                      ? "Try another name or subject."
                      : "Create a reusable template, then find it here whenever you need it."}
                  </p>
                  {!filter && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openDraft(blank)}
                    >
                      Create a template
                    </Button>
                  )}
                </div>
              )}
            </div>
            <div className="library-tools">
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || loading}
                onClick={async () => {
                  setListError("");
                  await run("load");
                }}
              >
                <RefreshCw size={14} />
                Refresh library
              </Button>
            </div>
          </details>
        </Card>
        <div className="editor-column">
          <div className="editor-toolbar">
            <div>
              <span className="eyebrow">
                {local ? "BROWSER DRAFT" : "WORKSPACE DRAFT"}
              </span>
              <strong>{draft.name || "Untitled template"}</strong>
              <span className="draft-state">
                {saved ? (
                  <>
                    <Check size={13} />
                    Saved
                  </>
                ) : local ? (
                  "Draft autosaved on this device"
                ) : (
                  "Unsaved changes"
                )}
              </span>
            </div>
            <Button
              disabled={(!local && !canSave) || busy || loading}
              onClick={() => run("save")}
            >
              <Save size={15} />
              {pendingAction === "save" ? "Saving…" : "Save template"}
            </Button>
          </div>
          {error && (
            <div className="notice danger" role="alert">
              {error}
            </div>
          )}
          {notice && (
            <div className="notice subtle" role="status">
              {notice}
            </div>
          )}
          {!local && !canSave && (
            <div className="notice subtle">
              Your workspace role is read only. Preview freely, or save a
              separate copy in this browser.
            </div>
          )}
          <Card className="template-canvas">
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
                      onChange={(event) =>
                        change({ subject: event.target.value })
                      }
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
                    {local && (
                      <Button
                        variant="secondary"
                        disabled={
                          busy || !items.some((t) => t.name === draft.name)
                        }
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
                        <Trash2 size={14} />
                        Delete local template
                      </Button>
                    )}
                  </div>
                </div>
              </TabsContent>
              <TabsContent
                value="preview"
                forceMount
                hidden={tab !== "preview"}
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
                    Changes to example values update the preview automatically.
                    Your draft is not saved or sent.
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
                    {(!currentPreview ||
                      currentPreview.status === "loading") && (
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
              <TabsContent
                value="request"
                forceMount
                hidden={tab !== "request"}
              >
                <div className="template-fields">
                  <p>
                    This request uses your current unsaved draft and example
                    values as inline email content
                    {local
                      ? ". Browser-local templates do not exist in the API's saved-template library"
                      : ". To reference a saved workspace template by name, save it to your workspace first"}
                    . Sending requires an authorized workspace session or a
                    sending key, an approved sender and a unique Idempotency-Key
                    header.
                  </p>
                  {(!currentPreview || currentPreview.status === "loading") && (
                    <p role="status">Rendering request body…</p>
                  )}
                  {currentPreview?.status === "error" && (
                    <p role="alert">{currentPreview.error}</p>
                  )}
                  {currentPreview?.status === "ready" &&
                    currentPreview.result && (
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
          <div className="editor-footnote">
            <Check size={14} />
            <p>Preview uses your current draft. Saving never sends an email.</p>
            <Link to="/dashboard">Compose a message →</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
