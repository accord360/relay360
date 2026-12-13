import { t, useLocale, sourceText } from "./i18n";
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
import {
  ArrowRight,
  ShieldCheck,
  Users,
  Palette,
  Globe,
  KeyRound,
} from "lucide-react";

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
  useLocale();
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
  useLocale();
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
      aria-label={t("Sending identity")}
    >
      <div className="readiness-icon">
        <ShieldCheck size={19} />
      </div>
      <div>
        <span className="eyebrow">{t("SENDING IDENTITY")}</span>
        <h2>
          {!sender
            ? t("Set up your sending identity")
            : !verified
              ? t("Verify your sender’s domain")
              : t("Domain ownership verified")}
        </h2>
        <p>
          {!sender
            ? canManage
              ? t(
                  "Add a default sender and connect its domain to prepare workspace email.",
                )
              : t(
                  "Ask a workspace admin to add a default sender and verify its domain.",
                )
            : !verified
              ? t("{sender} · Domain ownership still needs verification.", {
                  sender,
                })
              : t(
                  "{sender} · Live sending also requires an operator-approved transport and sender.",
                  { sender },
                )}
        </p>
      </div>
      <Link
        to={
          canManage && sender && !verified
            ? "/dashboard/settings/domains"
            : "/dashboard/settings/branding"
        }
        className="readiness-action"
      >
        {!canManage
          ? t("View setup")
          : !sender
            ? t("Set up sender")
            : !verified
              ? t("Verify domain")
              : t("Review setup")}
        <ArrowRight size={14} />
      </Link>
    </section>
  );
}

export const workspacePages = [
  {
    id: "members",
    path: "/dashboard/settings/members",
    label: "Workspace members",
    icon: Users,
    restricted: true,
    description: "View team members and their roles.",
  },
  {
    id: "branding",
    path: "/dashboard/settings/branding",
    label: "Email branding",
    icon: Palette,
    restricted: false,
    description: "Set the default sender, logo, color and email footer.",
  },
  {
    id: "domains",
    path: "/dashboard/settings/domains",
    label: "Sending domains",
    icon: Globe,
    restricted: true,
    description: "Connect domains and verify ownership with DNS.",
  },
  {
    id: "keys",
    path: "/dashboard/settings/keys",
    label: "Programmatic API keys",
    icon: KeyRound,
    restricted: true,
    description: "Create and revoke keys for your applications.",
  },
] as const;

export function workspacePagesFor(role?: Workspace["role"]) {
  return workspacePages.filter(
    (page) => !page.restricted || role === "owner" || role === "admin",
  );
}

type WorkspacePage = (typeof workspacePages)[number]["id"];
export function WorkspaceSettings({ page }: { page?: WorkspacePage } = {}) {
  useLocale();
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
          title={t("Your Relay360 workspace")}
          description={t(
            "Sign in to set up transactional email with your team.",
          )}
        />
        {sessionError && <p role="alert">{t(sessionError)}</p>}
        <Card>
          <p>
            {t(
              "Customer sign-in handles signup, email verification and account recovery through Auth360.",
            )}
          </p>
          {session.enabled ? (
            <a href="/auth/login">{t("Sign in or create an account")}</a>
          ) : (
            <p>
              {t(
                "Customer sign-in needs operator configuration. You can still build and preview drafts.",
              )}
            </p>
          )}
        </Card>
      </>
    );
  const pages = workspacePagesFor(detail?.role);
  const current = pages.find((item) => item.id === page);
  if (page && !current)
    return (
      <div className="workspace-settings">
        <p role="alert">{t("Workspace access is not permitted.")}</p>
        <Link to="/dashboard/settings">{t("Workspace settings")}</Link>
      </div>
    );
  return (
    <div className="workspace-settings">
      <PageHeader
        title={
          current
            ? t(current.label)
            : detail
              ? t("{workspace} settings", { workspace: detail.name })
              : session.workspaces?.length
                ? t("Choose your workspace")
                : t("Welcome to Relay360")
        }
        description={
          current
            ? t(current.description)
            : detail
              ? t("Manage your team and transactional email identity.")
              : session.workspaces?.length
                ? t("Select a workspace, create another, or join your team.")
                : t("Create your first workspace or accept a team invitation.")
        }
      />
      {error && <p role="alert">{t(error)}</p>}
      {notice && (
        <pre role="status" className="workspace-secret">
          {t(notice)}
        </pre>
      )}
      {!page && (
        <>
          {detail && (
            <div className="workspace-tiles">
              {pages.map(({ path, label, icon: Icon, description }) => (
                <Link key={path} to={path} className="workspace-tile">
                  <span className="icon-box">
                    <Icon size={19} />
                  </span>
                  <span>
                    <strong>{t(label)}</strong>
                    <small>{t(description)}</small>
                  </span>
                  <ArrowRight size={16} />
                </Link>
              ))}
            </div>
          )}
          <Card className="workspace-management">
            <details open={!detail || !!invitation}>
              <summary>
                {t("Workspace access")}
                <span>
                  {detail
                    ? t("{workspace} · {role}", {
                        workspace: detail.name,
                        role: t(detail.role),
                      })
                    : t("Create or join a workspace")}
                </span>
              </summary>
              <div className="workspace-management-body">
                <h2>{t("Workspaces")}</h2>
                <p>
                  {t("Signed in as {email}", { email: session.email || "" })}
                </p>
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
                  <FormField label={t("New workspace name")}>
                    <TextField
                      value={name}
                      maxLength={100}
                      onChange={(e) => setName(e.target.value)}
                      required
                    />
                  </FormField>
                  <Button type="submit" disabled={busy || !name.trim()}>
                    {t("Create workspace")}
                  </Button>
                </form>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run(async () => {
                      const result = await customerRequest<{
                        workspace: string;
                      }>("/api/dashboard/invitations/accept", { invitation });
                      await select(result.workspace);
                      setInvitation("");
                      window.history.replaceState(
                        null,
                        "",
                        "/dashboard/settings",
                      );
                    });
                  }}
                >
                  <FormField label={t("Team invitation code")}>
                    <TextField
                      value={invitation}
                      onChange={(e) => setInvitation(e.target.value)}
                      required
                      autoComplete="off"
                    />
                  </FormField>
                  <Button type="submit" disabled={busy || !invitation}>
                    {t("Join workspace")}
                  </Button>
                </form>
              </div>
            </details>
          </Card>
          {detail && <SenderReadiness />}
        </>
      )}
      {detail && page === "branding" && (
        <Card id="sending-identity">
          <span className="eyebrow">{t("SENDER & APPEARANCE")}</span>

          <p>
            {t("Your role: {role}. Branding is reused in email preview.", {
              role: t(detail.role),
            })}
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
              ["logo_url", "primary_color", "default_sender", "footer"] as const
            ).map((field) => (
              <FormField
                key={field}
                label={
                  {
                    logo_url: t("Logo URL (HTTPS)"),
                    primary_color: t("Primary color"),
                    default_sender: t("Default sender email"),
                    footer: t("Email footer"),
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
              {t("Save branding")}
            </Button>
          </form>
        </Card>
      )}
      {detail && manage && page === "domains" && (
        <Card>
          <span className="eyebrow">{t("DOMAIN OWNERSHIP")}</span>

          <p>
            {t(
              "Connect a domain you already own. Add the TXT record at your authoritative DNS host, then verify. Verification lasts seven days; refresh it before it expires.",
            )}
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
            <FormField label={t("Existing domain")}>
              <TextField
                value={domain}
                placeholder="example.com"
                onChange={(e) => setDomain(e.target.value)}
                required
              />
            </FormField>
            <Button type="submit" disabled={busy}>
              {t("Connect domain")}
            </Button>
          </form>
          {detail.domains?.map((d) => (
            <div key={d.domain}>
              <h3>
                {d.domain} ·{" "}
                {d.verified ? t("Verified") : t("Needs verification")}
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
                {t("Verify DNS")}
              </Button>
            </div>
          ))}
          <p>
            {t(
              "Ask your email operator for the exact SPF and DKIM records for your sending provider. Publish DMARC at _dmarc with a policy appropriate for your domain. Keep one SPF record and merge authorized senders. Ownership verification alone does not configure delivery.",
            )}
          </p>
          <p>
            {t(
              "Live sends also require an operator-provisioned sender matching your default sender. No domain purchase or registrar connection is needed.",
            )}
          </p>
        </Card>
      )}
      {detail && manage && page === "keys" && (
        <Card>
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
                  sourceText(
                    "Copy this API key now. It will not be shown again.\n{key}",
                    { key: String(result.key) },
                  ),
                );
                setKeyName("");
              });
            }}
          >
            <FormField label={t("Key name")}>
              <TextField
                value={keyName}
                onChange={(e) => setKeyName(e.target.value)}
                required
              />
            </FormField>
            <Button type="submit" disabled={busy}>
              {t("Create API key")}
            </Button>
          </form>
          {detail.keys?.map((k) => (
            <div key={k.id}>
              <span>
                {k.name} · {k.revoked ? t("Revoked") : t("Active")}{" "}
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
                {t("Revoke {name}", { name: k.name })}
              </Button>
            </div>
          ))}
        </Card>
      )}
      {detail && manage && page === "members" && (
        <Card>
          {detail.members?.map((m) => (
            <div key={m.user_id}>
              <span>
                {t("{email} · {role}", {
                  email: m.email,
                  role: t(m.role),
                })}{" "}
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
                  {t("Remove {email}", { email: m.email })}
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
                    sourceText(
                      "Share this invitation privately with {email}. It expires in 48 hours.\n{url}",
                      {
                        email,
                        url: `${window.location.origin}/settings?invitation=${result.invitation}`,
                      },
                    ),
                  );
                  setEmail("");
                });
              }}
            >
              <FormField label={t("Teammate verified email")}>
                <TextField
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </FormField>
              <FormField label={t("Workspace role")}>
                <Select value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="admin">
                    {t("Admin — settings and keys")}
                  </option>
                  <option value="editor">
                    {t("Editor — templates and sending")}
                  </option>
                  <option value="viewer">{t("Viewer — read only")}</option>
                </Select>
              </FormField>
              <Button type="submit" disabled={busy}>
                {t("Create invitation")}
              </Button>
            </form>
          )}
        </Card>
      )}
    </div>
  );
}
