import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  Button,
  Card,
  FormField,
  TextField,
  Select,
  PageHeader,
} from "@accord360/ui";
import { Link } from "@tanstack/react-router";
import { ArrowRight, ShieldCheck } from "lucide-react";

export type Branding = {
  logo_url: string;
  primary_color: string;
  footer: string;
  default_sender: string;
};
type Workspace = {
  id: string;
  name: string;
  role: "owner" | "admin" | "editor" | "viewer";
};
type CustomerSession = {
  enabled: boolean;
  authenticated: boolean;
  email?: string;
  workspace?: string;
  workspaces?: Workspace[];
};
type Details = Workspace & {
  branding: Branding;
  members?: { user_id: string; email: string; role: string }[];
  keys?: { id: string; name: string; revoked: boolean }[];
  domains?: {
    domain: string;
    record_name: string;
    record_type: string;
    record_value: string;
    verified: boolean;
  }[];
};
export async function customerRequest<T>(
  path: string,
  payload?: unknown,
): Promise<T> {
  const response = await fetch(path, {
    method: payload === undefined ? "GET" : "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers:
      payload === undefined ? {} : { "Content-Type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.message || "Request failed.");
  return result;
}
const Context = createContext<{
  ready: boolean;
  session: CustomerSession;
  detail: Details | null;
  refresh: () => Promise<void>;
  select: (id: string) => Promise<void>;
  error: string;
}>({
  ready: false,
  session: { enabled: false, authenticated: false },
  detail: null,
  refresh: async () => {},
  select: async () => {},
  error: "",
});
export const useCustomer = () => useContext(Context);
export function CustomerProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<CustomerSession>({
    enabled: false,
    authenticated: false,
  });
  const [detail, setDetail] = useState<Details | null>(null);
  const [error, setError] = useState("");
  const refreshVersion = useRef(0);
  async function refresh() {
    const version = ++refreshVersion.current;
    try {
      const next = await customerRequest<CustomerSession>("/auth/session");
      const nextDetail =
        next.authenticated && next.workspace
          ? await customerRequest<Details>(
              "/api/dashboard/workspaces/" + next.workspace,
            )
          : null;
      if (version !== refreshVersion.current) return;
      setSession(next);
      setDetail(nextDetail);
      setError("");
    } catch (e) {
      if (version !== refreshVersion.current) return;
      setDetail(null);
      setSession({ enabled: true, authenticated: false });
      setError((e as Error).message);
    } finally {
      if (version === refreshVersion.current) setReady(true);
    }
  }
  async function select(id: string) {
    await customerRequest("/auth/workspace", { workspace: id });
    await refresh();
  }
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 60000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Context.Provider
      value={{ ready, session, detail, refresh, select, error }}
    >
      {children}
    </Context.Provider>
  );
}
export function SenderReadiness({ compact = false }: { compact?: boolean }) {
  const { detail } = useCustomer();
  if (!detail) return null;
  const canManage = detail.role === "owner" || detail.role === "admin";
  const sender = detail.branding.default_sender;
  const domain = sender.split("@")[1]?.toLowerCase();
  const verified =
    !!domain &&
    !!detail.domains?.some(
      (d) => d.domain.toLowerCase() === domain && d.verified,
    );
  return (
    <section
      className={`sender-readiness ${compact ? "compact" : ""}`}
      aria-label="Sending identity"
    >
      <div className="readiness-icon">
        <ShieldCheck size={19} />
      </div>
      <div>
        <span className="eyebrow">SENDING IDENTITY</span>
        <h2>
          {!sender
            ? "Set up your sending identity"
            : !verified
              ? "Verify your sender’s domain"
              : "Domain ownership verified"}
        </h2>
        <p>
          {!sender
            ? canManage
              ? "Add a default sender and connect its domain to prepare workspace email."
              : "Ask a workspace admin to add a default sender and verify its domain."
            : !verified
              ? `${sender} · Domain ownership still needs verification.`
              : `${sender} · Live sending also requires an operator-approved transport and sender.`}
        </p>
      </div>
      <Link
        to="/dashboard/settings"
        hash="sending-identity"
        className="readiness-action"
      >
        {!canManage
          ? "View setup"
          : !sender
            ? "Set up sender"
            : !verified
              ? "Verify domain"
              : "Review setup"}
        <ArrowRight size={14} />
      </Link>
    </section>
  );
}

export function WorkspaceSettings() {
  const {
    session,
    detail,
    refresh,
    select,
    error: sessionError,
  } = useCustomer();
  const [name, setName] = useState("");
  const [invitation, setInvitation] = useState(
    () => new URLSearchParams(window.location.search).get("invitation") || "",
  );
  const [brand, setBrand] = useState<Branding>({
    logo_url: "",
    primary_color: "#2563eb",
    footer: "",
    default_sender: "",
  });
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [domain, setDomain] = useState("");
  const [keyName, setKeyName] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (detail) setBrand(detail.branding);
    setNotice("");
    setError("");
  }, [detail?.id]);
  const manage = detail?.role === "owner" || detail?.role === "admin";
  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function action(payload: unknown) {
    if (!detail) throw Error("Choose a workspace.");
    return customerRequest<Record<string, unknown>>(
      "/api/dashboard/workspaces/" + detail.id,
      payload,
    );
  }
  if (!session.authenticated)
    return (
      <>
        <PageHeader
          title="Your Relay360 workspace"
          description="Sign in to set up transactional email with your team."
        />
        {sessionError && <p role="alert">{sessionError}</p>}
        <Card>
          <p>
            Customer sign-in handles signup, email verification and account
            recovery through Auth360.
          </p>
          {session.enabled ? (
            <a href="/auth/login">Sign in or create an account</a>
          ) : (
            <p>
              Customer sign-in needs operator configuration. You can still build
              and preview drafts.
            </p>
          )}
        </Card>
      </>
    );
  return (
    <div className="workspace-settings">
      <PageHeader
        title={
          detail
            ? `${detail.name} settings`
            : session.workspaces?.length
              ? "Choose your workspace"
              : "Welcome to Relay360"
        }
        description={
          detail
            ? "Manage your team and transactional email identity."
            : session.workspaces?.length
              ? "Select a workspace, create another, or join your team."
              : "Create your first workspace or accept a team invitation."
        }
      />
      {error && <p role="alert">{error}</p>}
      {notice && (
        <pre role="status" className="workspace-secret">
          {notice}
        </pre>
      )}
      <Card className="workspace-management">
        <details open={!detail}>
          <summary>
            Workspace access
            <span>
              {detail
                ? `${detail.name} · ${detail.role}`
                : "Create or join a workspace"}
            </span>
          </summary>
          <div className="workspace-management-body">
            <h2>Workspaces</h2>
            <p>Signed in as {session.email}</p>
            <FormField label="Active workspace">
              <Select
                value={session.workspace || ""}
                disabled={busy}
                onChange={(e) => void run(() => select(e.target.value))}
              >
                <option value="">Choose a workspace</option>
                {session.workspaces?.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} · {w.role}
                  </option>
                ))}
              </Select>
            </FormField>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  const created = await customerRequest<Workspace>(
                    "/api/dashboard/workspaces",
                    { name },
                  );
                  await select(created.id);
                  setName("");
                });
              }}
            >
              <FormField label="New workspace name">
                <TextField
                  value={name}
                  maxLength={100}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </FormField>
              <Button type="submit" disabled={busy || !name.trim()}>
                Create workspace
              </Button>
            </form>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  const result = await customerRequest<{ workspace: string }>(
                    "/api/dashboard/invitations/accept",
                    { invitation },
                  );
                  await select(result.workspace);
                  setInvitation("");
                  window.history.replaceState(null, "", "/dashboard/settings");
                });
              }}
            >
              <FormField label="Team invitation code">
                <TextField
                  value={invitation}
                  onChange={(e) => setInvitation(e.target.value)}
                  required
                  autoComplete="off"
                />
              </FormField>
              <Button type="submit" disabled={busy || !invitation}>
                Join workspace
              </Button>
            </form>
          </div>
        </details>
      </Card>
      {detail && (
        <>
          <SenderReadiness />
          <Card id="sending-identity">
            <span className="eyebrow">SENDER & APPEARANCE</span>
            <h2>Email branding</h2>
            <p>
              Your role: {detail.role}. Branding is reused in email preview.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await action({ action: "branding", branding: brand });
                  await refresh();
                  setNotice("Branding saved.");
                });
              }}
            >
              {(
                [
                  "logo_url",
                  "primary_color",
                  "default_sender",
                  "footer",
                ] as const
              ).map((field) => (
                <FormField
                  key={field}
                  label={
                    {
                      logo_url: "Logo URL (HTTPS)",
                      primary_color: "Primary color",
                      default_sender: "Default sender email",
                      footer: "Email footer",
                    }[field]
                  }
                >
                  <TextField
                    value={brand[field]}
                    disabled={!manage || busy}
                    onChange={(e) =>
                      setBrand({ ...brand, [field]: e.target.value })
                    }
                  />
                </FormField>
              ))}
              <Button type="submit" disabled={!manage || busy}>
                Save branding
              </Button>
            </form>
          </Card>
          {manage && (
            <>
              <Card>
                <span className="eyebrow">DOMAIN OWNERSHIP</span>
                <h2>Sending domains</h2>
                <p>
                  Connect a domain you already own. Add the TXT record at your
                  authoritative DNS host, then verify. Verification lasts seven
                  days; refresh it before it expires.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      await action({ action: "connect_domain", domain });
                      setDomain("");
                      await refresh();
                    });
                  }}
                >
                  <FormField label="Existing domain">
                    <TextField
                      value={domain}
                      placeholder="example.com"
                      onChange={(e) => setDomain(e.target.value)}
                      required
                    />
                  </FormField>
                  <Button type="submit" disabled={busy}>
                    Connect domain
                  </Button>
                </form>
                {detail.domains?.map((d) => (
                  <div key={d.domain}>
                    <h3>
                      {d.domain} ·{" "}
                      {d.verified ? "Verified" : "Needs verification"}
                    </h3>
                    <pre>{`${d.record_name}  ${d.record_type}  ${d.record_value}`}</pre>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          const result = await action({
                            action: "verify_domain",
                            domain: d.domain,
                          });
                          await refresh();
                          setNotice(
                            result.verified
                              ? "Domain verified for seven days."
                              : "TXT proof not found at authoritative DNS. Check the record and allow time for propagation.",
                          );
                        })
                      }
                    >
                      Verify DNS
                    </Button>
                  </div>
                ))}
                <p>
                  Ask your email operator for the exact SPF and DKIM records for
                  your sending provider. Publish DMARC at _dmarc with a policy
                  appropriate for your domain. Keep one SPF record and merge
                  authorized senders. Ownership verification alone does not
                  configure delivery.
                </p>
                <p>
                  Live sends also require an operator-provisioned sender
                  matching your default sender. No domain purchase or registrar
                  connection is needed.
                </p>
              </Card>
              <Card>
                <h2>Programmatic API keys</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      const result = await action({
                        action: "create_key",
                        name: keyName,
                      });
                      await refresh();
                      setNotice(
                        `Copy this API key now. It will not be shown again.\n${result.key}`,
                      );
                      setKeyName("");
                    });
                  }}
                >
                  <FormField label="Key name">
                    <TextField
                      value={keyName}
                      onChange={(e) => setKeyName(e.target.value)}
                      required
                    />
                  </FormField>
                  <Button type="submit" disabled={busy}>
                    Create API key
                  </Button>
                </form>
                {detail.keys?.map((k) => (
                  <div key={k.id}>
                    <span>
                      {k.name} · {k.revoked ? "Revoked" : "Active"}{" "}
                    </span>
                    <Button
                      disabled={busy || k.revoked}
                      onClick={() =>
                        void run(async () => {
                          await action({ action: "revoke_key", key_id: k.id });
                          await refresh();
                        })
                      }
                    >
                      Revoke {k.name}
                    </Button>
                  </div>
                ))}
              </Card>
              <Card>
                <h2>Workspace members</h2>
                {detail.members?.map((m) => (
                  <div key={m.user_id}>
                    <span>
                      {m.email} · {m.role}{" "}
                    </span>
                    {detail.role === "owner" && m.role !== "owner" && (
                      <Button
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await action({
                              action: "remove_member",
                              user_id: m.user_id,
                            });
                            await refresh();
                          })
                        }
                      >
                        Remove {m.email}
                      </Button>
                    )}
                  </div>
                ))}
                {detail.role === "owner" && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(async () => {
                        const result = await action({
                          action: "invite",
                          email,
                          role,
                        });
                        setNotice(
                          `Share this invitation privately with ${email}. It expires in 48 hours.\n${window.location.origin}/settings?invitation=${result.invitation}`,
                        );
                        setEmail("");
                      });
                    }}
                  >
                    <FormField label="Teammate verified email">
                      <TextField
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                      />
                    </FormField>
                    <FormField label="Workspace role">
                      <Select
                        value={role}
                        onChange={(e) => setRole(e.target.value)}
                      >
                        <option value="admin">Admin — settings and keys</option>
                        <option value="editor">
                          Editor — templates and sending
                        </option>
                        <option value="viewer">Viewer — read only</option>
                      </Select>
                    </FormField>
                    <Button type="submit" disabled={busy}>
                      Create invitation
                    </Button>
                  </form>
                )}
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
