import { useTranslation } from "react-i18next";

export function PrivacyLinks({ showConsent = false }: { showConsent?: boolean }) {
  const { t } = useTranslation();
  const linkStyle = "text-indigo-300 underline underline-offset-4 hover:text-indigo-200 focus-visible:outline-2";

  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[13px] leading-5">
      {showConsent && (
        <a className={linkStyle} href="https://chesson.me/signup-consent/" hrefLang="ru" target="_blank" rel="noopener noreferrer">
          {t("auth.consentLink")}
        </a>
      )}
      <a className={linkStyle} href="https://chesson.me/privacy-policy/" hrefLang="ru" target="_blank" rel="noopener noreferrer">
        {t("auth.privacyPolicy")}
      </a>
    </div>
  );
}
