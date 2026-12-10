import { type ReactNode } from "react";
import {
  I18nProvider,
  englishMessages,
  type MessageOverrides,
} from "@accord360/ui";
import { useLocale } from "./i18n";
import { pseudo } from "./i18n-core.mjs";

// Shared controls own their message keys; Relay360 owns locale choice and persistence.
const pseudoMessages: MessageOverrides = Object.fromEntries(
  Object.entries(englishMessages).map(([key, value]) => [key, pseudo(value)]),
);
export function SharedUIProvider({ children }: { children: ReactNode }) {
  const locale = useLocale();
  return (
    <I18nProvider
      locale={locale}
      direction="ltr"
      messages={locale === "en-XA" ? pseudoMessages : undefined}
    >
      {children}
    </I18nProvider>
  );
}
