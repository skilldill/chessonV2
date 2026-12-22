import { useTranslation } from "react-i18next";
import { getAppLanguage } from "../i18n";

export function PrivacyLinks({ showConsent = false }: { showConsent?: boolean }) {
  const { t } = useTranslation();
  const base = getAppLanguage() === "ru" ? "https://chesson.me" : "https://chesson.me/en";
  const linkStyle = "text-indigo-300 underline underline-offset-4 hover:text-indigo-200 focus-visible:outline-2";

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[13px] leading-5">
      {showConsent && (
        <a className={linkStyle} href={`${base}/signup-consent/`} target="_blank" rel="noopener noreferrer">
          {t("auth.consentLink")}
        </a>
      )}
      <a className={linkStyle} href={`${base}/privacy-policy/`} target="_blank" rel="noopener noreferrer">
        {t("auth.privacyPolicy")}
      </a>
    </div>
  );
}
