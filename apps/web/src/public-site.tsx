import { createRoot } from "react-dom/client";
import "@accord360/ui/theme.css";
import "./styles.css";
import { LandingPage } from "./landing";
import { LocaleEffects, t, useLocale } from "./i18n";
import { SharedUIProvider } from "./shared-ui";

const interest = "https://accord360cloud.com/interest?product=Relay360";

function PublicSite() {
  useLocale();
  return (
    <>
      <LocaleEffects
        title={t("Relay360 · Transactional messaging")}
        description={t(
          "Explore Relay360 for welcome emails, order receipts and password resets.",
        )}
      />
      <LandingPage
        headerAction={
          <a href="https://accord360cloud.com/">{t("Accord360")}</a>
        }
        href={interest}
        label={t("Register interest")}
      />
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <SharedUIProvider>
    <PublicSite />
  </SharedUIProvider>,
);
