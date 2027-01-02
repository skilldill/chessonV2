import { preloadPieces } from "../../utils/pieceSets";
import { ReactNode } from "react";
import { useTranslation } from "react-i18next";

type ChessboardThemeModalProps = {
  isOpen: boolean;
  selectedTheme: string;
  availableThemes: string[];
  onSelectTheme: (theme: string) => void;
  onClose: () => void;
  onConfirm: () => void;
};

export const ChessboardThemeModal = ({
  isOpen,
  selectedTheme,
  availableThemes,
  onSelectTheme,
  onClose,
  onConfirm,
}: ChessboardThemeModalProps) => {
  const { t } = useTranslation();
  const themeLabels: Record<string, ReactNode> = {
    default: t("profile.defaultTheme"),
    green: t("profile.greenTheme"),
    brown: t("profile.woodTheme"),
    blue: t("profile.blueTheme"),
    dagestan: t("profile.dagestanTheme"),
    magic: <span>{t("profile.magicTheme")} <span className="font-extrabold bg-gradient-to-r from-[#10D6E8] to-[#D079DF] bg-clip-text text-transparent">
      {t("theme.newTheme")}
    </span></span>,
  };
  if (!isOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center px-4">
      <button
        type="button"
        aria-label={t("common.close")}
        onClick={onClose}
        className="absolute inset-0 bg-black/70 backdrop-blur-[2px] cursor-default"
      />
      <div
        className="relative w-full max-w-[390px] border border-white/15 bg-[#121217] shadow-2xl"
        style={{ borderRadius: 28, padding: 32 }}
      >
        <h4 className="text-white text-xl font-semibold text-center">
          {t("theme.title")}
        </h4>
        <p className="text-white/60 text-sm text-center mt-2">
          {t("theme.nextGame")}
        </p>

        <div className="mt-8 grid grid-cols-1 gap-4">
          {availableThemes.map((theme) => (
            <button
              key={theme}
              type="button"
              onClick={() => { preloadPieces(theme); onSelectTheme(theme); }}
              className={`btn-client w-full text-left border transition-all duration-200 active:scale-[0.98] focus:outline-none touch-manipulation overflow-hidden ${selectedTheme === theme
                  ? 'bg-[#4F39F6]/22 text-white border-[#555ab9]/70 shadow-[0_0_0_1px_rgba(45,122,79,0.35)_inset]'
                  : 'btn-client-preset text-white/90 border-white/15'
                }`}
              style={{ borderRadius: 20, padding: '18px 20px', minHeight: 86 }}
            >
              <div className="font-semibold text-[18px] leading-tight">{themeLabels[theme] ?? theme}</div>
            </button>
          ))}
        </div>

        <div className="mt-8 grid grid-cols-2 gap-4">
          <button
            type="button"
            onClick={onClose}
            className="btn-client btn-client-preset text-white font-semibold text-[18px] transition-all duration-200 active:scale-[0.98] focus:outline-none touch-manipulation"
            style={{ borderRadius: 20, minHeight: 66, padding: '14px 20px' }}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="btn-client bg-[#4F39F6] #4F39F6 text-white font-semibold text-[18px] hover:bg-[#4F39F6] transition-all duration-200 active:scale-[0.98] focus:outline-none touch-manipulation"
            style={{ borderRadius: 20, minHeight: 66, padding: '14px 20px' }}
          >
            {t("common.save")}
          </button>
        </div>
      </div>
    </div>
  );
};
