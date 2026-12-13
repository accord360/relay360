import { Link } from "@tanstack/react-router";
import { useCustomer } from "./customer";
import { useEffect, type ReactNode } from "react";
import {
  AppearancePicker,
  Button,
  Card,
  HeaderActions,
  ThemeRoot,
  productPalettes,
  useDarkArtwork,
  useTheme,
} from "@accord360/ui";
import { FileText, Mail, Monitor, Search } from "lucide-react";
import { RoutingArt } from "./routing-art";
import { LocalePicker, t, useLocale } from "./i18n";

export function RelayHeaderActions({ action }: { action: ReactNode }) {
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

export function RelayBrand({ hero = false }: { hero?: boolean }) {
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

export function LandingPage() {
  const { authenticated } = useCustomer().session;
  useLocale();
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
            authenticated ? (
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
            {authenticated ? (
              <Link className="landing-cta" to="/dashboard">
                {t("Open your dashboard")}
              </Link>
            ) : (
              <a className="landing-cta" href="/auth/login">
                {t("Get started")}
              </a>
            )}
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
