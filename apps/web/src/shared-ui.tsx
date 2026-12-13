import { type ReactNode } from "react";
import { I18nProvider, type MessageOverrides } from "@accord360/ui";
import { useLocale } from "./i18n";

const hindiMessages: MessageOverrides = {
  "appearance.label": "दिखावट",
  "appearance.title": "रंग मोड",
  "appearance.darkMode": "डार्क मोड",
  "appearance.accent": "मुख्य रंग",
  "appearance.hint": "सिस्टम आपके डिवाइस की सेटिंग अपनाता है।",
  "appearance.close": "दिखावट बंद करें",
  "mode.system": "सिस्टम",
  "mode.light": "लाइट",
  "mode.dark": "डार्क",
  "palette.label": "रंग पैलेट",
  "palette.hint": "मुख्य और सहायक रंग। लाइट या डार्क मोड नहीं बदलेगा।",
  "palette.emerald": "पन्ना हरा",
  "palette.indigo": "नील और फ़िरोज़ी",
  "palette.amber": "अंबर",
  "palette.slate": "स्लेटी",
  close: "बंद करें",
  "navigation.label": "मुख्य नेविगेशन",
  "navigation.main": "मुख्य सामग्री",
  "navigation.skip": "सीधे सामग्री पर जाएँ",
  "navigation.open": "नेविगेशन खोलें",
  "navigation.close": "नेविगेशन बंद करें",
  "navigation.menu": "मेन्यू",
  "sidebar.title": "नेविगेशन",
  "sidebar.description": "कार्यस्थान का पेज चुनें।",
  "sidebar.toggle": "साइडबार खोलें या बंद करें",
  "account.subtitle": "खाता और सुरक्षा",
  "account.signOut": "साइन आउट करें",
  "copy.value": "मान कॉपी करें",
  "copy.label": "{label} कॉपी करें",
  "copy.native": "कॉपी करने का मान",
  "copy.action": "कॉपी करें",
  "copy.copied": "कॉपी हो गया",
  "copy.fallback": "कॉपी करने के लिए चुनें",
  "copy.failed": "कॉपी नहीं हुआ",
  "secret.show": "{label} दिखाएँ",
  "secret.hide": "{label} छिपाएँ",
  "toast.label": "सूचनाएँ",
  "time.pending": "स्थानीय समय उपलब्ध नहीं है",
  "time.invalid": "अमान्य तिथि",
};
export function SharedUIProvider({ children }: { children: ReactNode }) {
  const locale = useLocale();
  return (
    <I18nProvider
      locale={locale}
      direction="ltr"
      messages={locale === "hi" ? hindiMessages : undefined}
    >
      {children}
    </I18nProvider>
  );
}
