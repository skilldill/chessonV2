import { getAppLanguage, type AppLanguage } from "../../i18n";
import { SIGNUP_CONSENT_VERSION } from "../../constants/privacy";
import { PrivacyLinks } from "../../components/PrivacyLinks";
import { useState, useEffect } from "react";
import { useHistory, Link } from "react-router-dom";
import { API_PREFIX } from "../../constants/api";
import { useTranslation } from "react-i18next";

export const SignupScreen = () => {
  const { t } = useTranslation();
  const history = useHistory();
  const language = getAppLanguage();
  const [acceptedLanguage, setAcceptedLanguage] = useState<AppLanguage | null>(null);
  const accepted = acceptedLanguage === language;
  const [login, setLogin] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  // Проверка авторизации при загрузке
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const response = await fetch(`${API_PREFIX}/auth/me`, {
          credentials: "include",
        });
        const data = await response.json();
        if (data.success) {
          history.push("/");
        }
      } catch (err) {
        // Не авторизован, продолжаем показывать форму
      }
    };
    checkAuth();
  }, [history]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accepted || loading) return;
    setError("");

    if (password !== confirmPassword) {
      setError(t("auth.passwordsDontMatch"));
      return;
    }

    if (password.length < 6) {
      setError(t("auth.passwordMinLength"));
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${API_PREFIX}/auth/signup`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "include",
        body: JSON.stringify({
          login, email, password,
          signupConsent: { accepted, version: SIGNUP_CONSENT_VERSION, language: "ru" },
        }),
      });

      const data = await response.json();

      if (data.success) {
        // Редирект на страницу с сообщением о подтверждении email
        history.push("/signup-success");
      } else if (data.code === "SIGNUP_CONSENT_REQUIRED") {
        setAcceptedLanguage(null);
        setError(t("auth.consentRequired"));
      } else {
        setError(data.error || t("auth.signupErrorDefault"));
      }
    } catch (err) {
      console.error("Signup error:", err);
      setError(t("auth.signupErrorGeneric"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full min-h-[calc(100vh-77px)] px-4 py-6 flex justify-center items-center">
      <div className="w-full max-w-[432px] relative border-[1px] border-[#364153] rounded-3xl overflow-hidden select-none fadeIn">
        <div className="w-[348px] h-[348px] rounded-full absolute top-[-174px] left-[-104px] bg-[#155DFC] z-30 blur-[200px]" />
        
        <div className="w-full flex flex-col items-center relative gap-[24px] z-40 py-[32px]">
          <h3 className="text-white text-center text-3xl font-semibold">
            {t("auth.signupTitle")}
          </h3>

          <form onSubmit={handleSubmit} className="w-full flex flex-col items-center gap-[20px] px-5 sm:px-8">
            <div className="relative w-full">
              <input
                type="text"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                required
                minLength={3}
                maxLength={20}
                placeholder={t("auth.usernamePlaceholder")}
                className="bg-white/4 w-full h-[40px] px-[12px] py-[10px] border border-white/10 border-solid rounded-md focus:border-indigo-700 focus:outline-none transition-all duration-200 placeholder-[#99A1AF] text-white"
              />
            </div>

            <div className="relative w-full">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder={t("auth.emailPlaceholder")}
                className="bg-white/4 w-full h-[40px] px-[12px] py-[10px] border border-white/10 border-solid rounded-md focus:border-indigo-700 focus:outline-none transition-all duration-200 placeholder-[#99A1AF] text-white"
              />
            </div>

            <div className="relative w-full">
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                placeholder={t("auth.newPasswordPlaceholder")}
                className="bg-white/4 w-full h-[40px] px-[12px] py-[10px] border border-white/10 border-solid rounded-md focus:border-indigo-700 focus:outline-none transition-all duration-200 placeholder-[#99A1AF] text-white"
              />
            </div>

            <div className="relative w-full">
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                placeholder={t("auth.confirmPasswordPlaceholder")}
                className="bg-white/4 w-full h-[40px] px-[12px] py-[10px] border border-white/10 border-solid rounded-md focus:border-indigo-700 focus:outline-none transition-all duration-200 placeholder-[#99A1AF] text-white"
              />
            </div>

            <div className="w-full space-y-3">
              <label className="flex cursor-pointer items-start gap-3 text-sm leading-5 text-white/85">
                <input
                  type="checkbox"
                  name="signupConsent"
                  checked={accepted}
                  onChange={(e) => setAcceptedLanguage(e.target.checked ? language : null)}
                  required
                  disabled={loading}
                  className="mt-0.5 size-5 shrink-0 cursor-pointer accent-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2"
                />
                {t("auth.signupConsent")}
              </label>
              <PrivacyLinks showConsent />
            </div>

            {error && (
              <div className="bg-red-500/20 border border-red-500 text-red-300 px-4 py-3 rounded-lg text-sm w-full">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !accepted}
              className="rounded-md text-sm font-semibold px-4 py-2 bg-[#4F39F6] text-white min-w-[126px] cursor-pointer transition-all duration-300 active:scale-95 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? t("auth.signingUp") : t("auth.signUp")}
            </button>
          </form>

          <div className="text-center">
            <Link
              to="/login"
              className="text-white/70 hover:text-white transition-colors text-sm"
            >
              {t("auth.haveAccount")}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
