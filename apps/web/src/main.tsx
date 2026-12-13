import { RoutingArt } from "./routing-art";
import { EditorDrawer } from "./editor-drawer";
import {
  t,
  useLocale,
  sourceText,
  LocalePicker,
  LocaleEffects,
  formatNumber,
  formatInstant,
} from "./i18n";
import {
  StrictMode,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  useRouterState,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  createLink,
  Link,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import {
  QueryClient,
  QueryClientProvider,
  useMutation,
  useQuery,
} from "@tanstack/react-query";
import {
  FileText,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleHelp,
  Code2,
  Copy,
  KeyRound,
  Layers,
  Mail,
  Menu,
  Monitor,
  MessageCircle,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Unplug,
  X,
} from "lucide-react";
import {
  api,
  ApiError,
  errorHelp,
  statusInfo,
  type Channel,
  type MessageStatus,
  type Receipt,
  type SendRequest,
} from "./api";
import {
  ThemeRoot,
  HeaderActions,
  productPalettes,
  useDarkArtwork,
  useTheme,
  AppearancePicker,
  ConsoleShell,
  NavItem,
  NavGroup,
  Card,
  CardHeader,
  PageHeader,
  StatusBadge,
  Button,
  TextField,
  Select,
  FormField,
  type StatusTone,
} from "@accord360/ui";
import "@accord360/ui/theme.css";
import { SharedUIProvider } from "./shared-ui";
import "./styles.css";
import {
  CustomerProvider,
  useCustomer,
  WorkspaceSettings,
  workspacePages,
  workspacePagesFor,
  SenderReadiness,
} from "./customer";
import { TemplateEditor } from "./templates";
import { SavedTemplateFields, useComposeTemplate } from "./compose-template";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false, gcTime: 0 },
    mutations: { retry: false, gcTime: 0 },
  },
});
type Session = {
  key: string;
  canWrite: boolean;
  epoch: number;
  setKey: (key: string) => void;
  mode: string;
  channels: Record<Channel, boolean>;
  signal: AbortSignal;
  openConnection: () => void;
};
const SessionContext = createContext<Session>(null!);
const useSession = () => useContext(SessionContext);
const NavLink = createLink(NavItem);
const channels = {
  email: { label: "Email", Icon: Mail, detail: "Transactional & promotional" },
  whatsapp: {
    label: "WhatsApp",
    Icon: MessageCircle,
    detail: "Approved business templates",
  },
  sms: { label: "SMS", Icon: Smartphone, detail: "Text messages" },
};
function Failure({ error }: { error: Error }) {
  useLocale();
  return (
    <div className="notice danger" role="alert">
      <CircleHelp size={18} />
      <div>
        <strong>{t(error.message)}</strong>
        {errorHelp(error) && <p>{t(errorHelp(error))}</p>}
      </div>
    </div>
  );
}
function Badge({ status }: { status: MessageStatus["status"] }) {
  useLocale();
  const info = statusInfo[status];
  return (
    <StatusBadge tone={info.tone as StatusTone}>{t(info.label)}</StatusBadge>
  );
}
function CopyButton({
  text,
  label = "Copy",
}: {
  text: string;
  label?: string;
}) {
  useLocale();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check size={14} /> : <Copy size={14} />}{" "}
      {copied ? t("Copied") : t(label)}
    </Button>
  );
}
function ConnectionDialog({
  close,
  connect,
}: {
  close: () => void;
  connect: (key: string) => void;
}) {
  useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    dialog.current?.showModal();
    return () => {
      abort.current?.abort();
    };
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const key = draft.trim();
    if (!/^[A-Za-z0-9._~-]+$/.test(key)) {
      setError(new Error("Enter a valid Relay360 API key."));
      return;
    }
    abort.current = new AbortController();
    setPending(true);
    try {
      try {
        await api(key, "/msg_connection_probe", {
          signal: abort.current.signal,
        });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
      if (!abort.current.signal.aborted) {
        connect(key);
        setDraft("");
        close();
      }
    } catch (error) {
      if (!abort.current?.signal.aborted) setError(error as Error);
    } finally {
      setPending(false);
    }
  }
  return (
    <dialog ref={dialog} onCancel={close} className="connection-dialog">
      <form onSubmit={submit}>
        <div className="dialog-heading">
          <span className="icon-box">
            <KeyRound size={22} />
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="icon-action"
            aria-label={t("Close connection dialog")}
            onClick={close}
          >
            <X size={20} />
          </Button>
        </div>
        <h2>{t("Connect to your API")}</h2>
        <p>
          {t(
            "Use the Relay360 key for the stack behind this dashboard. This connects an API, not a user account.",
          )}
        </p>
        <FormField label={t("Relay360 API key")}>
          <TextField
            autoFocus
            required
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t("Paste your API key")}
          />
        </FormField>
        <div className="notice subtle">
          <ShieldCheck size={18} />
          <p>
            {t(
              "Your key stays in this tab’s memory. Disconnect or reload to clear it. It is never saved in browser storage.",
            )}
          </p>
        </div>
        {error && <Failure error={error} />}
        <Button
          type="submit"
          variant="primary"
          className="wide"
          disabled={pending || !draft.trim()}
        >
          {pending ? t("Checking API key…") : t("Connect API")}
          <ArrowRight size={16} />
        </Button>
      </form>
    </dialog>
  );
}
function Shell() {
  useLocale();
  const [key, updateKey] = useState("");
  const requests = useRef(new AbortController());
  const [epoch, setEpoch] = useState(0);
  const [connectionOpen, setConnectionOpen] = useState(false);
  const customer = useCustomer();
  const pathname = useRouterState({
    select: (state) => state.location.pathname.replace(/\/$/, ""),
  });
  const section =
    workspacePages.find((page) => page.path === pathname)?.label ??
    (pathname.endsWith("/templates")
      ? "Email templates"
      : pathname.endsWith("/lookup")
        ? "Message lookup"
        : pathname.endsWith("/settings")
          ? "Workspace settings"
          : pathname.endsWith("/guide")
            ? "API guide"
            : "Compose message");
  const [switching, setSwitching] = useState(false);
  const [switchError, setSwitchError] = useState("");
  useEffect(() => {
    if (customer.ready && !customer.session.authenticated)
      window.location.replace("/");
  }, [customer.ready, customer.session.authenticated]);
  useEffect(() => {
    setKey(
      customer.session.authenticated && customer.session.workspace
        ? "__dashboard__"
        : "",
    );
  }, [customer.session.authenticated, customer.session.workspace]);
  const modeQuery = useQuery({
    queryKey: ["configuration"],
    queryFn: async () => {
      const response = await fetch("/api/config", { cache: "no-store" });
      if (!response.ok) throw Error("Configuration unavailable");
      return response.json() as Promise<{
        mode: string;
        channels?: Partial<Record<Channel, boolean>>;
      }>;
    },
  });
  const mode = modeQuery.data?.mode ?? "unknown";
  const availableChannels: Record<Channel, boolean> = {
    email: true,
    sms: modeQuery.data?.channels?.sms === true,
    whatsapp: modeQuery.data?.channels?.whatsapp === true,
  };
  function setKey(value: string) {
    requests.current.abort();
    requests.current = new AbortController();
    void queryClient.cancelQueries({
      predicate: (query) => query.queryKey[0] !== "configuration",
    });
    queryClient.removeQueries({
      predicate: (query) => query.queryKey[0] !== "configuration",
    });
    queryClient.getMutationCache().clear();
    updateKey(value);
    setEpoch((old) => old + 1);
  }
  const navigation = (
    <>
      <div className="relay-context">
        <label className="eyebrow" htmlFor="workspace-switcher">
          {t("ACTIVE WORKSPACE")}
        </label>
        <Select
          id="workspace-switcher"
          aria-label={t("Switch workspace")}
          value={customer.session.workspace || ""}
          disabled={switching}
          onChange={async (event) => {
            setSwitching(true);
            setSwitchError("");
            try {
              await customer.select(event.target.value);
            } catch (error) {
              setSwitchError((error as Error).message);
            } finally {
              setSwitching(false);
            }
          }}
        >
          {!customer.session.workspace && (
            <option value="">{t("Choose a workspace")}</option>
          )}
          {customer.session.workspaces?.map((workspace) => (
            <option key={workspace.id} value={workspace.id}>
              {workspace.name}
            </option>
          ))}
        </Select>
        <small>
          {switching
            ? t("Switching workspace…")
            : t("{role} access", {
                role: t(customer.detail?.role || "Member"),
              })}
        </small>
        {switchError && <p role="alert">{t(switchError)}</p>}
      </div>
      <NavGroup label={t("Messaging")}>
        <NavLink
          to="/dashboard"
          active={pathname === "/dashboard"}
          activeOptions={{ exact: true }}
          icon={<Send size={17} />}
        >
          {t("Compose message")}
        </NavLink>
        <NavLink
          to="/dashboard/lookup"
          active={pathname === "/dashboard/lookup"}
          search={{ id: "" }}
          icon={<Search size={17} />}
        >
          {t("Message lookup")}
        </NavLink>
        <NavLink
          to="/dashboard/templates"
          active={pathname === "/dashboard/templates"}
          icon={<Mail size={17} />}
        >
          {t("Email templates")}
        </NavLink>
      </NavGroup>
      <NavGroup label={t("Workspace")}>
        <NavLink
          to="/dashboard/settings"
          active={pathname === "/dashboard/settings"}
          activeOptions={{ exact: true }}
          icon={<ShieldCheck size={17} />}
        >
          {t("Workspace settings")}
        </NavLink>
        {customer.detail &&
          workspacePagesFor(customer.detail.role).map(
            ({ path, label, icon: Icon }) => (
              <NavLink
                key={path}
                to={path}
                active={pathname === path}
                icon={<Icon size={17} />}
              >
                {t(label)}
              </NavLink>
            ),
          )}
      </NavGroup>
      <NavGroup label={t("Resources")}>
        <NavLink
          to="/dashboard/guide"
          active={pathname === "/dashboard/guide"}
          icon={<BookOpen size={17} />}
        >
          {t("API guide")}
        </NavLink>
      </NavGroup>
    </>
  );
  const sidebarFooter = (
    <>
      <div className="relay-key-note">
        <ShieldCheck size={18} />
        <div>
          <strong>
            {customer.session.authenticated
              ? t("Workspace access")
              : t("Keys stay with you")}
          </strong>
          <p>
            {customer.session.authenticated
              ? t("{email} · {role}", {
                  email: customer.session.email || "",
                  role: t(customer.detail?.role || "Onboarding"),
                })
              : t("API access is held only for this tab.")}
          </p>
        </div>
      </div>
      {!customer.session.authenticated && !!key && (
        <Button
          variant="ghost"
          className="relay-connection"
          onClick={() => (key ? setKey("") : setConnectionOpen(true))}
        >
          {key ? <Unplug size={18} /> : <KeyRound size={18} />}
          <span>
            {key ? t("Disconnect API") : t("Connect API")}
            <small>
              {key
                ? t("Clear key and session data")
                : t("Use your Relay360 API key")}
            </small>
          </span>
        </Button>
      )}
    </>
  );
  const actions = (
    <>
      <StatusBadge
        className="relay-mode"
        tone={mode === "live" ? "warning" : "neutral"}
      >
        <Radio size={12} />
        {mode === "simulate"
          ? t("Simulation")
          : mode === "local_smtp"
            ? t("Local SMTP")
            : mode === "live"
              ? t("Live dispatch")
              : t("Mode not declared")}
      </StatusBadge>
      <RelayHeaderActions
        action={
          customer.session.authenticated ? (
            <Button
              variant="ghost"
              onClick={async () => {
                await fetch("/auth/logout", {
                  method: "POST",
                  credentials: "same-origin",
                });
                await customer.refresh();
              }}
            >
              {t("Sign out")}
            </Button>
          ) : customer.session.enabled ? (
            <a href="/auth/login">{t("Sign in")}</a>
          ) : null
        }
      />
    </>
  );
  return (
    <SessionContext.Provider
      value={{
        key,
        canWrite: customer.detail?.role !== "viewer",
        epoch,
        setKey,
        mode,
        channels: availableChannels,
        signal: requests.current.signal,
        openConnection: () => setConnectionOpen(true),
      }}
    >
      <ThemeRoot
        defaultTheme="system"
        data-product-ui=""
        palettes={productPalettes}
        defaultPalette="accord360"
        storageKey="relay360-theme"
        paletteStorageKey="relay360-palette"
        className="relay-app a360-dashboard"
      >
        <ConsoleShell
          navigationLabel={t("Main navigation")}
          mainLabel={t("Main content")}
          brand={
            <Link to="/dashboard" className="relay-brand">
              <span>
                <RelayBrand />
              </span>
              <span>
                Relay360<small>{t("An Accord360 product")}</small>
              </span>
            </Link>
          }
          navigation={navigation}
          header={
            <span className="relay-breadcrumb">
              <span>{customer.detail?.name || "Relay360"}</span>{" "}
              <ChevronRight size={14} /> <strong>{t(section)}</strong>
            </span>
          }
          headerActions={<div className="relay-header-actions">{actions}</div>}
          sidebarFooter={sidebarFooter}
        >
          <div className="relay-content" key={epoch}>
            {customer.error && <p role="alert">{t(customer.error)}</p>}
            {!customer.session.authenticated ? (
              <p role="status">{t("Checking your workspace session…")}</p>
            ) : !customer.session.workspace ? (
              <WorkspaceSettings />
            ) : (
              <Outlet />
            )}
          </div>
          <footer className="relay-footer">
            <span>{t("An Accord360 product")}</span>
            <span>{t("Single-recipient messaging · API v1")}</span>
          </footer>
        </ConsoleShell>
        {connectionOpen && (
          <ConnectionDialog
            close={() => setConnectionOpen(false)}
            connect={setKey}
          />
        )}
      </ThemeRoot>
    </SessionContext.Provider>
  );
}
function ModeNotice() {
  useLocale();
  const { mode } = useSession();
  return (
    <div
      className={`notice mode-notice ${mode === "live" ? "warning" : "subtle"}`}
    >
      <ShieldCheck size={19} />
      <div>
        <strong>
          {mode === "simulate"
            ? t("A safe place to test your messages")
            : mode === "local_smtp"
              ? t("Real SMTP, local delivery only")
              : mode === "live"
                ? t("Live provider dispatch is configured")
                : t("Confirm your API’s delivery mode before sending")}
        </strong>
        <p>
          {mode === "simulate"
            ? t(
                "Simulation records acceptance without contacting a provider. Submitted does not mean delivered.",
              )
            : mode === "local_smtp"
              ? t(
                  "Email goes through the local Postfix server into a test mailbox. Public delivery is disabled. Use fixture@relay360.test with sender local-email; transactional text or HTML only.",
                )
              : mode === "live"
                ? t(
                    "Sending can contact a real provider. Use only authorized recipients and approved senders/templates.",
                  )
                : t(
                    "The dashboard cannot confirm simulation. Check the stack configuration with your operator.",
                  )}
        </p>
      </div>
    </div>
  );
}
function PageHeading({
  eyebrow,
  title,
  description,
  children,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  useLocale();
  return (
    <>
      <span className="eyebrow page-eyebrow">{eyebrow}</span>
      <PageHeader title={title} description={description} actions={children} />
    </>
  );
}
const presets: Record<string, { label: string; fields: string[] }> = {
  order: { label: "Utility · order", fields: ["order_number", "name"] },
  otp: { label: "Authentication · otp", fields: ["code"] },
  sale: { label: "Marketing · sale", fields: ["offer"] },
  custom: { label: "Custom approved template", fields: [] },
};
const initial = () => ({
  channel: "email" as Channel,
  sender: "",
  to: "",
  purpose: "transactional" as "transactional" | "promotional",
  subject: "",
  content: "text" as "text" | "html" | "template" | "saved_template",
  savedTemplate: "",
  templateValues: {} as Record<string, string>,
  body: "",
  template: "welcome",
  parameters: "{}",
  preset: "order",
  values: {} as Record<string, string>,
  customTemplate: "",
  idempotency: crypto.randomUUID() as string,
});
function Compose() {
  useLocale();
  const session = useSession();
  const customer = useCustomer();
  const [draft, setDraft] = useState(initial);
  const [validation, setValidation] = useState<Error | null>(null);
  const [attempt, setAttempt] = useState<{
    payload: SendRequest;
    key: string;
  } | null>(null);
  const requestPanel = useRef<HTMLDialogElement>(null);
  const [copiedRequest, setCopiedRequest] = useState(false);
  const field = <K extends keyof typeof draft>(
    key: K,
    value: (typeof draft)[K],
  ) => setDraft((old) => ({ ...old, [key]: value }));
  const mutation = useMutation({
    mutationFn: (frozen: { payload: SendRequest; key: string }) =>
      api<Receipt>(
        frozen.payload.channel === "email" &&
          frozen.payload.content.type === "saved_template"
          ? "__dashboard__"
          : session.key,
        "",
        {
          payload: frozen.payload,
          idempotency: frozen.key,
          signal: session.signal,
        },
      ),
  });
  const locked = !!attempt;
  const savedEmail =
    draft.channel === "email" && draft.content === "saved_template";
  const savedState = useComposeTemplate({
    workspace: customer.session.workspace,
    enabled: savedEmail,
    name: draft.savedTemplate,
    values: draft.templateValues,
    branding: customer.detail?.branding,
    signal: session.signal,
  });
  const savedReady =
    !!savedState.template &&
    savedState.complete &&
    savedState.rendered.isSuccess &&
    !savedState.rendered.isFetching &&
    !savedState.library.isFetching &&
    !savedState.library.error;
  function useSavedTemplate() {
    setDraft((old) => ({
      ...old,
      content: "saved_template",
      purpose: "transactional",
    }));
    setValidation(null);
  }
  function parameters(value: string) {
    const parsed: unknown = JSON.parse(value);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      Array.isArray(parsed) ||
      Object.values(parsed).some((v) => typeof v !== "string")
    )
      throw Error(
        "Template parameters must be a JSON object with string values.",
      );
    return parsed as Record<string, string>;
  }
  function validateDraft() {
    if (savedEmail && (!savedReady || draft.purpose !== "transactional"))
      throw Error(
        "Select a saved workspace template and resolve its preview values before sending transactional email.",
      );
    if (!session.channels[draft.channel])
      throw Error("This channel is disabled by the operator.");
    if (
      draft.channel === "email" &&
      !savedEmail &&
      (!draft.subject.trim() ||
        /[\r\n]/.test(draft.subject) ||
        [...draft.subject].length > 998)
    )
      throw Error(
        "Use a non-empty, single-line subject of at most 998 characters.",
      );
    if (
      draft.channel === "sms" ||
      (draft.channel === "email" && draft.content !== "template" && !savedEmail)
    ) {
      const limit = draft.channel === "sms" ? 1600 : 262144;
      if (!draft.body.trim() || [...draft.body].length > limit)
        throw Error(
          sourceText(
            "Message body must contain text and be at most {limit} characters.",
            { limit: formatNumber(limit) },
          ),
        );
    }
  }
  function payload(): SendRequest {
    const base = { sender_id: draft.sender.trim(), to: draft.to.trim() };
    if (draft.channel === "email" && savedEmail)
      return {
        channel: "email",
        ...base,
        purpose: "transactional",
        content: {
          type: "saved_template",
          name: draft.savedTemplate,
          values: draft.templateValues,
        },
      };
    if (draft.channel === "email")
      return {
        channel: "email",
        ...base,
        purpose: draft.purpose,
        subject: draft.subject,
        content:
          draft.content === "template"
            ? {
                type: "template",
                template_id: draft.template.trim(),
                parameters: parameters(draft.parameters),
              }
            : { type: draft.content as "text" | "html", body: draft.body },
      };
    if (draft.channel === "whatsapp")
      return {
        channel: "whatsapp",
        ...base,
        template_id:
          draft.preset === "custom"
            ? draft.customTemplate.trim()
            : draft.preset,
        parameters:
          draft.preset === "custom"
            ? parameters(draft.parameters)
            : Object.fromEntries(
                presets[draft.preset].fields.map((name) => [
                  name,
                  draft.values[name] ?? "",
                ]),
              ),
      };
    return { channel: "sms", ...base, body: draft.body };
  }
  let preview: SendRequest | null = null;
  try {
    preview = attempt?.payload ?? payload();
  } catch {
    /* Invalid JSON is reported on submission; never sent. */
  }
  function reset() {
    setDraft(initial());
    setAttempt(null);
    mutation.reset();
    setValidation(null);
  }
  function example() {
    const channel = draft.channel;
    setDraft({
      ...initial(),
      channel,
      sender: `local-${channel}`,
      to: channel === "email" ? "fixture@relay360.test" : "+15555550101",
      subject: "Your order is confirmed",
      body:
        channel === "email"
          ? "Hello Ada,\n\nThanks for your order. We’ll let you know when it’s on its way.\n\nThe team"
          : "Your order is confirmed. We’ll let you know when it ships.",
      parameters: '{"name":"Ada"}',
      values: {
        order_number: "ORDER-1042",
        name: "Ada",
        code: "123456",
        offer: "A little something for you",
      },
    });
    setValidation(null);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    setValidation(null);
    if (!session.key) {
      session.openConnection();
      return;
    }
    try {
      if (!session.channels[draft.channel])
        throw Error("This channel is disabled by the operator.");
      if (!attempt) validateDraft();
      const frozen = attempt ?? { payload: payload(), key: draft.idempotency };
      if (!/^[!-~]{1,128}$/.test(frozen.key))
        throw Error(
          "Use 1–128 visible ASCII characters without spaces for the idempotency key.",
        );
      setAttempt(frozen);
      mutation.mutate(frozen);
    } catch (error) {
      setValidation(error as Error);
    }
  }
  const hasTemplate =
    draft.channel === "whatsapp" ||
    (draft.channel === "email" && draft.content === "template");
  return (
    <>
      <PageHeading
        eyebrow={t("MESSAGING")}
        title={t("Compose a message")}
        description={t(
          "Send a transactional email with a traceable acceptance receipt.",
        )}
      >
        <Button
          type="button"
          variant="secondary"
          aria-haspopup="dialog"
          onClick={() => requestPanel.current?.showModal()}
        >
          <Code2 size={16} />
          {t("Request preview")}
        </Button>
      </PageHeading>
      <SenderReadiness compact />
      <ModeNotice />
      <div className="composer-grid">
        <Card className="composer">
          <CardHeader className="panel-heading">
            <div>
              <h2>{t("New message")}</h2>
              <p>{t("Choose a channel and add your content.")}</p>
            </div>
            {(session.mode === "simulate" || session.mode === "local_smtp") && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-action"
                disabled={locked}
                onClick={example}
              >
                {t("Load local example")}
                <ArrowRight size={14} />
              </Button>
            )}
          </CardHeader>
          {draft.channel === "email" && !savedEmail && (
            <div className="compose-template-entry">
              <FileText size={17} />
              <div>
                <strong>{t("Start with a saved email")}</strong>
                <p>
                  {t("Choose a workspace template and fill in its values.")}
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={locked}
                onClick={useSavedTemplate}
              >
                {t("Use saved template")}
              </Button>
            </div>
          )}
          <form onSubmit={submit}>
            <fieldset disabled={locked}>
              <legend className="sr-only">{t("Message content")}</legend>
              <div className="form-section">
                <h3>
                  <span className="step">1</span>
                  {t("Choose a channel")}
                </h3>
                <div className="channel-picker">
                  {(
                    Object.entries(channels) as [
                      Channel,
                      typeof channels.email,
                    ][]
                  )
                    .filter(([name]) => session.channels[name])
                    .map(([name, { label, Icon, detail }]) => (
                      <Button
                        key={name}
                        type="button"
                        variant="secondary"
                        aria-pressed={draft.channel === name}
                        className={draft.channel === name ? "selected" : ""}
                        onClick={() => {
                          field("channel", name);
                          setValidation(null);
                        }}
                      >
                        <Icon size={21} />
                        <strong>{t(label)}</strong>
                        <small>{t(detail)}</small>
                        {draft.channel === name && (
                          <CheckCircle2 className="channel-check" size={15} />
                        )}
                      </Button>
                    ))}
                </div>
              </div>
              <div className="form-section">
                <h3>
                  <span className="step">2</span>
                  {t("Sender & recipient")}
                </h3>
                <div className="two-fields">
                  <FormField label={t("Sender ID")}>
                    <TextField
                      required
                      pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,127}"
                      value={draft.sender}
                      onChange={(e) => field("sender", e.target.value)}
                      placeholder={t("e.g. {sender}", {
                        sender: `local-${draft.channel}`,
                      })}
                    />
                    <small>{t("Your configured sender alias")}</small>
                  </FormField>
                  <label>
                    {draft.channel === "email"
                      ? t("Recipient email")
                      : t("Recipient phone")}
                    <TextField
                      required
                      type={draft.channel === "email" ? "email" : "tel"}
                      pattern={
                        draft.channel !== "email"
                          ? "\+[1-9][0-9]{1,14}"
                          : undefined
                      }
                      value={draft.to}
                      onChange={(e) => field("to", e.target.value)}
                      placeholder={
                        draft.channel === "email"
                          ? "recipient@example.com"
                          : "+15555550101"
                      }
                    />
                    <small>
                      {draft.channel === "email"
                        ? t("One email address per message")
                        : t("Include country code (E.164)")}
                    </small>
                  </label>
                </div>
                {draft.channel === "email" && (
                  <FormField label={t("Message purpose")}>
                    <Select
                      value={draft.purpose}
                      disabled={savedEmail}
                      onChange={(e) =>
                        field("purpose", e.target.value as typeof draft.purpose)
                      }
                    >
                      <option value="transactional">
                        {t("Transactional")}
                      </option>
                      <option value="promotional">{t("Promotional")}</option>
                    </Select>
                    <small>
                      {draft.purpose === "promotional"
                        ? t(
                            "Requires recorded consent, no suppression and an unsubscribe group.",
                          )
                        : t(
                            "Receipts, order updates and account notifications.",
                          )}
                    </small>
                  </FormField>
                )}
              </div>
              <div className="form-section">
                <h3>
                  <span className="step">3</span>
                  {draft.channel === "whatsapp"
                    ? t("Approved template")
                    : t("Message content")}
                </h3>
                {draft.channel === "email" && (
                  <>
                    {!savedEmail && (
                      <FormField label={t("Subject")}>
                        <TextField
                          required
                          value={draft.subject}
                          onChange={(e) => field("subject", e.target.value)}
                          placeholder={t("Give your message a subject")}
                        />
                      </FormField>
                    )}
                    <FormField label={t("Content format")}>
                      <Select
                        value={draft.content}
                        onChange={(e) => {
                          if (e.target.value === "saved_template")
                            useSavedTemplate();
                          else
                            field(
                              "content",
                              e.target.value as typeof draft.content,
                            );
                        }}
                      >
                        <option value="text">{t("Plain text")}</option>
                        <option value="html">HTML</option>
                        <option value="saved_template">
                          {t("Saved workspace template")}
                        </option>
                        <option value="template">
                          {t("Configured API template alias")}
                        </option>
                      </Select>
                    </FormField>
                  </>
                )}
                {draft.channel === "whatsapp" && (
                  <>
                    <FormField label={t("Template preset")}>
                      <Select
                        value={draft.preset}
                        onChange={(e) => field("preset", e.target.value)}
                      >
                        {Object.entries(presets).map(([id, preset]) => (
                          <option key={id} value={id}>
                            {t(preset.label)}
                          </option>
                        ))}
                      </Select>
                      <small>
                        {t(
                          "Presets match the bundled simulation policy. They are not a list of your server’s templates.",
                        )}
                      </small>
                    </FormField>
                    <div className="inline-info">
                      <CircleHelp size={15} />
                      <p>
                        {draft.preset === "sale"
                          ? t(
                              "Marketing needs WhatsApp opt-in and promotional permission.",
                            )
                          : draft.preset === "otp"
                            ? t(
                                "Authentication needs opt-in. The adapter maps your code to the message and OTP button.",
                              )
                            : t(
                                "WhatsApp needs opt-in and an approved template. Purpose is determined by its server-side category.",
                              )}
                      </p>
                    </div>
                  </>
                )}
                {savedEmail ? (
                  <SavedTemplateFields
                    state={savedState}
                    name={draft.savedTemplate}
                    values={draft.templateValues}
                    locked={locked}
                    workspaceName={customer.detail?.name || "your workspace"}
                    localSmtp={session.mode === "local_smtp"}
                    select={(name) => {
                      setDraft((old) => ({
                        ...old,
                        savedTemplate: name,
                        templateValues: {},
                      }));
                      setValidation(null);
                    }}
                    change={(name, value) => {
                      field("templateValues", {
                        ...draft.templateValues,
                        [name]: value,
                      });
                      setValidation(null);
                    }}
                  />
                ) : hasTemplate ? (
                  <>
                    {(draft.channel === "email" ||
                      draft.preset === "custom") && (
                      <>
                        <FormField label={t("Template ID")}>
                          <TextField
                            required
                            pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,127}"
                            value={
                              draft.channel === "email"
                                ? draft.template
                                : draft.customTemplate
                            }
                            onChange={(e) =>
                              field(
                                draft.channel === "email"
                                  ? "template"
                                  : "customTemplate",
                                e.target.value,
                              )
                            }
                            placeholder={t("Configured template alias")}
                          />
                          {draft.channel === "email" && (
                            <small>
                              {session.mode === "local_smtp"
                                ? t(
                                    "Local SMTP renders saved workspace templates or inline text/HTML. Configured API aliases require a compatible provider policy.",
                                  )
                                : t(
                                    "An operator-configured provider alias; separate from the saved workspace library.",
                                  )}
                            </small>
                          )}
                        </FormField>
                        <label>
                          {t("Named parameters (JSON)")}
                          <textarea
                            className="a360-control code-input"
                            required
                            rows={5}
                            spellCheck={false}
                            value={draft.parameters}
                            onChange={(e) =>
                              field("parameters", e.target.value)
                            }
                          />
                          <small>
                            {t(
                              "A JSON object with string values, matching the configured names.",
                            )}
                          </small>
                        </label>
                      </>
                    )}
                    {draft.channel === "whatsapp" &&
                      draft.preset !== "custom" && (
                        <div className="two-fields">
                          {presets[draft.preset].fields.map((name) => (
                            <label key={name}>
                              {name.replaceAll("_", " ")}
                              <TextField
                                required
                                value={draft.values[name] ?? ""}
                                onChange={(e) =>
                                  field("values", {
                                    ...draft.values,
                                    [name]: e.target.value,
                                  })
                                }
                                placeholder={t("Enter {field}", {
                                  field: name.replaceAll("_", " "),
                                })}
                              />
                            </label>
                          ))}
                        </div>
                      )}
                  </>
                ) : (
                  <label>
                    {draft.content === "html" && draft.channel === "email"
                      ? t("HTML body")
                      : t("Message body")}
                    <textarea
                      required
                      rows={7}
                      className={
                        draft.content === "html"
                          ? "a360-control code-input"
                          : "a360-control"
                      }
                      value={draft.body}
                      onChange={(e) => field("body", e.target.value)}
                      placeholder={
                        draft.channel === "sms"
                          ? t("Write your text message…")
                          : t("Write your message…")
                      }
                    />
                    <span className="field-footer">
                      <small>
                        {draft.channel === "sms"
                          ? t(
                              "Up to 1,600 characters. Provider segmentation may apply.",
                            )
                          : t(
                              "HTML is sent as source and is never rendered by this console.",
                            )}
                      </small>
                      <small>
                        {t("{count} characters", {
                          count: formatNumber([...draft.body].length),
                        })}
                      </small>
                    </span>
                  </label>
                )}
              </div>
              <div className="form-section last">
                <label className="key-label">
                  {t("Idempotency key")}
                  <small>{t("Safe retries")}</small>
                  <TextField
                    required
                    maxLength={128}
                    pattern="[!-~]{1,128}"
                    className="code-input"
                    value={draft.idempotency}
                    onChange={(e) => field("idempotency", e.target.value)}
                  />
                  <small>
                    {t(
                      "The same request and key returns the original acceptance receipt.",
                    )}
                  </small>
                </label>
              </div>
            </fieldset>
            {validation && (
              <div className="form-feedback">
                <Failure error={validation} />
              </div>
            )}
            {mutation.error && (
              <div className="form-feedback">
                <Failure error={mutation.error} />
                {savedEmail &&
                  session.mode === "local_smtp" &&
                  mutation.error instanceof ApiError &&
                  mutation.error.status === 403 && (
                    <p className="template-send-note">
                      {t(
                        "Local SMTP still requires an operator-provisioned sender for this workspace, matching its default sender and verified domain. Ask your operator to provision the local fixture policy; connecting a key for another tenant will not grant workspace template access.",
                      )}
                    </p>
                  )}
              </div>
            )}
            {locked && !mutation.isPending && (
              <div className="locked-note">
                <ShieldCheck size={15} />
                {t(
                  "This request is locked for safe retries. Start a new message to edit it.",
                )}
              </div>
            )}
            <div className="form-actions">
              <span>
                <ShieldCheck size={15} />
                {savedEmail
                  ? t("Using your workspace session")
                  : session.key
                    ? session.key === t("__dashboard__")
                      ? t("Using your workspace session")
                      : t("Connected to your API")
                    : t("Connect your API to send")}
              </span>
              {!savedEmail && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={session.openConnection}
                >
                  {session.key && session.key !== t("__dashboard__")
                    ? t("API connected")
                    : t("Connect API")}
                </Button>
              )}
              {locked && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={reset}
                  disabled={mutation.isPending || !session.canWrite}
                >
                  <Plus size={15} />
                  {t("New message")}
                </Button>
              )}
              {!mutation.isSuccess && (
                <Button
                  type="submit"
                  variant="primary"
                  disabled={
                    mutation.isPending ||
                    !session.canWrite ||
                    (!locked && savedEmail && !savedReady)
                  }
                >
                  {mutation.isPending
                    ? t("Submitting…")
                    : locked
                      ? t("Retry same request")
                      : t("Queue message")}
                  <Send size={15} />
                </Button>
              )}
            </div>
          </form>
        </Card>
        <EditorDrawer panel={requestPanel} title={t("Request preview")}>
          <p className="drawer-caption">
            {t("Exactly what your API receives.")}
          </p>
          <div className="request-meta">
            <span className="method">POST</span>
            <code>/v1/messages</code>
          </div>
          <pre aria-label={t("Request preview")}>
            {preview
              ? JSON.stringify(preview, null, 2)
              : t("Complete valid template parameters to preview the request.")}
          </pre>
          <div className="preview-footer">
            <span>{t("Authorization is sent separately.")}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="icon-action"
              aria-label={t("Copy request JSON")}
              disabled={!preview}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    JSON.stringify(preview, null, 2),
                  );
                  setCopiedRequest(true);
                  setTimeout(() => setCopiedRequest(false), 1800);
                } catch {
                  setValidation(
                    new Error(
                      "Clipboard is unavailable. Select the preview text to copy it.",
                    ),
                  );
                }
              }}
            >
              {copiedRequest ? <Check size={15} /> : <Copy size={15} />}
            </Button>
          </div>
        </EditorDrawer>
        {mutation.data && (
          <Card className="receipt" aria-live="polite">
            <div className="receipt-title">
              <CheckCircle2 size={21} />
              <h2>{t("Message accepted")}</h2>
              <Badge status="queued" />
            </div>
            <p>
              {t(
                "This is your original acceptance receipt. Check the current status to see what happened next.",
              )}
            </p>
            <label>
              {t("Message ID")}
              <code className="message-id">{mutation.data.message_id}</code>
            </label>
            <div className="receipt-actions">
              <CopyButton
                text={mutation.data.message_id}
                label={t("Copy ID")}
              />
              <Link
                className="a360-button a360-button--primary"
                to="/dashboard/lookup"
                search={{ id: mutation.data.message_id }}
              >
                {t("Look up status")}
                <ArrowRight size={14} />
              </Link>
            </div>
          </Card>
        )}
        <div className="delivery-note">
          <span className="icon-box">
            <Radio size={19} />
          </span>
          <h3>{t("Acceptance is the first step")}</h3>
          <p>
            <strong>{t("Queued")}</strong>
            {t("means Relay360 has accepted your request.")}{" "}
            <strong>{t("Submitted")}</strong>
            {t(
              "means provider acceptance—or simulated acceptance in your local stack.",
            )}
          </p>
          <p>{t("Neither confirms delivery to the recipient.")}</p>
          <Link to="/dashboard/guide">
            {t("Understand delivery statuses")}
            <ArrowUpRight size={14} />
          </Link>
        </div>
      </div>
    </>
  );
}
function Lookup() {
  useLocale();
  const session = useSession();
  const search = lookupRoute.useSearch();
  const [input, setInput] = useState(search.id);
  const [id, setId] = useState(
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(search.id) ? search.id : "",
  );
  const [validation, setValidation] = useState<Error | null>(null);
  const [polls, setPolls] = useState(0);
  const result = useQuery({
    queryKey: ["message", session.epoch, id],
    enabled: !!id,
    queryFn: ({ signal }) =>
      api<MessageStatus>("__dashboard__", `/${encodeURIComponent(id)}`, {
        signal,
      }),
    refetchInterval: (query) =>
      polls < 10 &&
      ["queued", "delivery_unknown"].includes(query.state.data?.status ?? "")
        ? 2000
        : false,
  });
  useEffect(() => {
    if (result.dataUpdatedAt) setPolls((v) => v + 1);
  }, [result.dataUpdatedAt]);
  function submit(event: FormEvent) {
    event.preventDefault();
    const value = input.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(value)) {
      setValidation(new Error("Enter a valid Relay360 message ID."));
      return;
    }
    setValidation(null);
    setPolls(0);
    if (value === id) void result.refetch();
    else setId(value);
  }
  return (
    <>
      <PageHeading
        eyebrow={t("MESSAGING")}
        title={t("Message lookup")}
        description={t(
          "Follow a message from acceptance to its latest known status.",
        )}
      />
      <Card className="lookup-panel">
        <CardHeader className="panel-heading">
          <div>
            <h2>{t("Find a message")}</h2>
            <p>{t("Use the message ID returned by your send request.")}</p>
          </div>
          <Search size={20} />
        </CardHeader>
        <form className="lookup-form" onSubmit={submit}>
          <FormField label={t("Message ID")}>
            <TextField
              required
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="msg_…"
              className="code-input"
            />
          </FormField>
          <Button type="submit" variant="primary" disabled={result.isFetching}>
            <Search size={16} />
            {result.isFetching ? t("Looking up…") : t("Look up message")}
          </Button>
        </form>
        {validation && <Failure error={validation} />}{" "}
        {result.error && <Failure error={result.error} />}{" "}
        {result.data ? (
          <div className="status-result" aria-live="polite">
            <div className="status-result-heading">
              <span className="icon-box">
                <CheckCircle2 size={23} />
              </span>
              <div>
                <span className="eyebrow">{t("CURRENT API STATUS")}</span>
                <h2>{t(statusInfo[result.data.status].label)}</h2>
              </div>
              <Badge status={result.data.status} />
            </div>
            <p>{t(statusInfo[result.data.status].detail)}</p>
            <dl>
              <div>
                <dt>{t("Message ID")}</dt>
                <dd>
                  <code>{result.data.message_id}</code>
                  <CopyButton text={result.data.message_id} />
                </dd>
              </div>
              <div>
                <dt>{t("Channel")}</dt>
                <dd>{t(channels[result.data.channel].label)}</dd>
              </div>
              <div>
                <dt>{t("Last checked")}</dt>
                <dd>
                  <time
                    dateTime={new Date(result.dataUpdatedAt).toISOString()}
                    data-testid="last-checked"
                  >
                    {formatInstant(result.dataUpdatedAt)}
                  </time>
                </dd>
              </div>
            </dl>
            <div className="result-footer">
              <small>
                {polls < 10 &&
                ["queued", "delivery_unknown"].includes(result.data.status)
                  ? t(
                      "Checking for updates every 2 seconds, up to 10 times. No message is resent.",
                    )
                  : t(
                      "Status is read from the API. Refresh does not resend the message.",
                    )}
              </small>
              <Button
                type="button"
                variant="secondary"
                disabled={result.isFetching}
                onClick={() => void result.refetch()}
              >
                <RefreshCw size={14} />
                {t("Refresh status")}
              </Button>
            </div>
          </div>
        ) : (
          !result.isFetching &&
          !result.error && (
            <div className="empty-state">
              <span className="empty-icon">
                <Search size={28} />
              </span>
              <h3>{t("Every message has a reference")}</h3>
              <p>
                {t("Paste an ID above to see its latest status.")}
                <br />
                {t("Only messages owned by your API key’s tenant are visible.")}
              </p>
              <Link to="/dashboard" className="relay-text-link">
                {t("Compose your first message")}
                <ArrowRight size={14} />
              </Link>
            </div>
          )
        )}
      </Card>
      <div className="lookup-footnote">
        <ShieldCheck size={16} />
        <p>
          {t(
            "There is no message listing endpoint yet. This console looks up one known ID; it does not invent a send history.",
          )}
        </p>
      </div>
    </>
  );
}
function Guide() {
  useLocale();
  return (
    <>
      <PageHeading
        eyebrow={t("RESOURCES")}
        title={t("A clear path for every message")}
        description={t("The essentials for working with your Relay360 API.")}
      />
      <div className="guide-grid">
        <Card className="guide-panel">
          <h2>{t("Send. Keep the ID. Check the status.")}</h2>
          <ol className="guide-steps">
            <li>
              <span className="step">1</span>
              <div>
                <h3>{t("Connect your API")}</h3>
                <p>
                  {t(
                    "Use your Relay360 API key. Your tenant is resolved by the server; there are no user accounts or team roles in this console.",
                  )}
                </p>
              </div>
            </li>
            <li>
              <span className="step">2</span>
              <div>
                <h3>{t("Queue a single message")}</h3>
                <p>
                  {t(
                    "Choose a configured sender and one recipient. Keep the same payload and idempotency key for any retry after an uncertain response.",
                  )}
                </p>
              </div>
            </li>
            <li>
              <span className="step">3</span>
              <div>
                <h3>{t("Look up its reference")}</h3>
                <p>
                  {t(
                    "The queued receipt is immutable. Use the returned message ID to read current status; acceptance does not prove recipient delivery.",
                  )}
                </p>
              </div>
            </li>
          </ol>
          <div className="endpoint">
            <span className="method">POST</span>
            <code>/v1/messages</code>
            <span>{t("Idempotency-Key required")}</span>
          </div>
          <div className="endpoint">
            <span className="method read">GET</span>
            <code>/v1/messages/{"{messageId}"}</code>
          </div>
        </Card>
        <Card className="guide-panel">
          <h2>{t("Match the channel’s requirements")}</h2>
          <div className="requirements">
            <h3>
              <Mail size={17} />
              {t("Email")}
            </h3>
            <p>
              {t(
                "Transactional or promotional, with plain text, HTML source or a configured dynamic template. Promotional email needs consent, no suppression and an unsubscribe group/link.",
              )}
            </p>
            <h3>
              <MessageCircle size={17} />
              WhatsApp
            </h3>
            <p>
              {t(
                "Use an approved Business template with exact named parameters. Category comes from server configuration: utility/authentication need opt-in; marketing also needs promotional permission.",
              )}
            </p>
            <h3>
              <Smartphone size={17} />
              SMS
            </h3>
            <p>
              {t(
                "A configured sender, an E.164 phone number and a text body up to 1,600 characters. There is no promotional-purpose field for SMS.",
              )}
            </p>
          </div>
        </Card>
      </div>
      <Card className="guide-panel status-guide">
        <h2>{t("What the statuses actually mean")}</h2>
        <div className="status-list">
          {Object.entries(statusInfo).map(([status, info]) => (
            <div key={status}>
              <Badge status={status as MessageStatus["status"]} />
              <p>{t(info.detail)}</p>
            </div>
          ))}
        </div>
      </Card>
      <div className="notice subtle">
        <CircleHelp size={19} />
        <p>
          {t(
            "Workspace settings provide team access, branding, domains and API keys. Message lists, usage metrics and billing remain unavailable. Provider callbacks and automatic reconciliation are not implemented.",
          )}
        </p>
      </div>
    </>
  );
}
function RelayHeaderActions({ action }: { action: ReactNode }) {
  const { theme, setTheme } = useTheme();
  const label = t("Use system appearance");
  return (
    <HeaderActions
      language={<LocalePicker />}
      appearance={<AppearancePicker label={t("Appearance")} />}
      system={
        <Button
          variant="ghost"
          aria-pressed={theme === "system"}
          aria-label={label}
          title={label}
          onClick={() => setTheme("system")}
        >
          <Monitor size={16} />
        </Button>
      }
      action={action}
    />
  );
}

function RelayBrand({ hero = false }: { hero?: boolean }) {
  const dark = useDarkArtwork();
  const src = dark ? "/favicon-dark.svg" : "/favicon.svg";
  useEffect(() => {
    if (!hero)
      document
        .querySelector<HTMLLinkElement>('link[rel="icon"]')
        ?.setAttribute("href", src);
  }, [src, hero]);
  return (
    <img src={src} alt="" width={hero ? 180 : 39} height={hero ? 180 : 39} />
  );
}

function Landing() {
  useLocale();
  const customer = useCustomer();
  return (
    <ThemeRoot
      defaultTheme="system"
      data-product-ui=""
      palettes={productPalettes}
      defaultPalette="accord360"
      storageKey="relay360-theme"
      paletteStorageKey="relay360-palette"
      className="relay-landing a360-product-landing"
    >
      <header>
        <strong className="relay-brand">
          <RelayBrand />
          <span>
            Relay360<small>{t("An Accord360 product")}</small>
          </span>
        </strong>
        <RelayHeaderActions
          action={
            customer.session.authenticated ? (
              <Link to="/dashboard">{t("Open dashboard")}</Link>
            ) : (
              <a href="/auth/login">{t("Sign in")}</a>
            )
          }
        />
      </header>
      <main>
        <section className="a360-product-hero">
          <div>
            <span className="eyebrow">
              {t("TRANSACTIONAL EMAIL FOR YOUR TEAM")}
            </span>
            <h1>
              {t("Your application email.")}
              <br />
              <span>{t("One shared workspace.")}</span>
            </h1>
            <p>
              {t(
                "Build reusable email templates, preview every detail, and send with confidence from your verified domain.",
              )}
            </p>
            <a
              className="landing-cta"
              href={
                customer.session.authenticated ? "/dashboard" : "/auth/login"
              }
            >
              {customer.session.authenticated
                ? t("Open your dashboard")
                : t("Get started")}
            </a>
          </div>
          <div className="a360-product-art" aria-hidden="true">
            <RoutingArt />
            <RelayBrand hero />
          </div>
        </section>
        <div className="landing-features a360-landing-features">
          <Card>
            <Mail aria-hidden="true" size={24} />
            <h2>{t("Welcome new users")}</h2>
            <p>
              {t(
                "Save a welcome email as a workspace template. Preview it with a sample name before your team reuses it for the next signup.",
              )}
            </p>
          </Card>
          <Card>
            <FileText aria-hidden="true" size={24} />
            <h2>{t("Send branded receipts")}</h2>
            <p>
              {t(
                "Add your logo, colors and footer to order receipts. Choose a verified sender so customers recognize who sent the email.",
              )}
            </p>
          </Card>
          <Card>
            <Search aria-hidden="true" size={24} />
            <h2>{t("Trace a password reset")}</h2>
            <p>
              {t(
                "Send a reset email from your app with a workspace API key. Look up the message ID to check whether the provider accepted it. Acceptance does not confirm inbox delivery.",
              )}
            </p>
          </Card>
        </div>
      </main>
      <footer>{t("Relay360 · Transactional messaging")}</footer>
    </ThemeRoot>
  );
}
function UnknownRoute() {
  useLocale();
  const customer = useCustomer();
  useEffect(() => {
    if (customer.ready)
      window.location.replace(
        customer.session.authenticated ? "/dashboard" : "/",
      );
  }, [customer.ready, customer.session.authenticated]);
  return null;
}
const rootRoute = createRootRoute({
  component: Outlet,
  notFoundComponent: UnknownRoute,
});
const landingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: Landing,
});
const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/dashboard",
  component: Shell,
  beforeLoad: async () => {
    try {
      const response = await fetch("/auth/session", {
        credentials: "same-origin",
        cache: "no-store",
      });
      const session = await response.json();
      if (!response.ok || !session.authenticated) throw Error();
    } catch {
      throw redirect({ to: "/" });
    }
  },
});
const composeRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/",
  component: Compose,
});
const lookupRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/lookup",
  validateSearch: (search: Record<string, unknown>) => ({
    id: typeof search.id === "string" ? search.id : "",
  }),
  component: Lookup,
});
const guideRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/guide",
  component: Guide,
});
const templatesRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/templates",
  component: Templates,
});
function Templates() {
  useLocale();
  const session = useSession();
  const customer = useCustomer();
  return (
    <TemplateEditor
      key={`${customer.session.workspace || "local"}:${session.epoch}`}
      workspaceName={customer.detail?.name}
      branding={customer.detail?.branding}
      draftScope={customer.session.workspace || "local"}
      canSave={customer.detail?.role !== "viewer"}
      workspaceId={
        customer.session.authenticated ? customer.session.workspace : undefined
      }
      signal={session.signal}
    />
  );
}
const settingsRoute = createRoute({
  getParentRoute: () => dashboardRoute,
  path: "/settings",
  component: () => <WorkspaceSettings />,
});
const router = createRouter({
  routeTree: rootRoute.addChildren([
    landingRoute,
    dashboardRoute.addChildren([
      settingsRoute,
      createRoute({
        getParentRoute: () => dashboardRoute,
        path: "/settings/members",
        component: () => <WorkspaceSettings page="members" />,
      }),
      createRoute({
        getParentRoute: () => dashboardRoute,
        path: "/settings/branding",
        component: () => <WorkspaceSettings page="branding" />,
      }),
      createRoute({
        getParentRoute: () => dashboardRoute,
        path: "/settings/domains",
        component: () => <WorkspaceSettings page="domains" />,
      }),
      createRoute({
        getParentRoute: () => dashboardRoute,
        path: "/settings/keys",
        component: () => <WorkspaceSettings page="keys" />,
      }),

      composeRoute,
      lookupRoute,
      guideRoute,
      templatesRoute,
    ]),
  ]),
  defaultPreload: "intent",
  scrollRestoration: false,
});
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <SharedUIProvider>
      <QueryClientProvider client={queryClient}>
        <LocaleEffects />
        <CustomerProvider>
          <RouterProvider router={router} />
        </CustomerProvider>
      </QueryClientProvider>
    </SharedUIProvider>
  </StrictMode>,
);
