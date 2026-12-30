import { getAppLanguage, type AppLanguage } from "../../i18n";
import { SIGNUP_CONSENT_VERSION } from "../../constants/privacy";
import { PrivacyLinks } from "../../components/PrivacyLinks";
import { useState, useEffect } from 'react';
import { API_PREFIX } from '../../constants/api';
import { useTranslation } from 'react-i18next';

const SignupScreen: React.FC = () => {
  const { t } = useTranslation();
  const language = getAppLanguage();
  const [acceptedLanguage, setAcceptedLanguage] = useState<AppLanguage | null>(null);
  const accepted = acceptedLanguage === language;
  const [login, setLogin] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const checkAuth = async () => {
      try {
        const response = await fetch(`${API_PREFIX}/auth/me`, {
          credentials: "include",
        });
        const data = await response.json();
        if (data.success) {
          window.location.href = "/";
        }
      } catch {
        // Не авторизован
      }
    };
    checkAuth();
  }, []);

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
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          login, email, password,
          signupConsent: { accepted, version: SIGNUP_CONSENT_VERSION, language: "ru" },
        }),
      });
      const data = await response.json();

      if (data.success) {
        window.location.href = "/signup-success";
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
    <div className="w-full h-dvh flex flex-col items-center py-6 px-4 overflow-y-auto">
      <div className="auth-card relative my-auto flex flex-col items-center fadeIn">
        <div className="auth-card-blur" />
        <div className="w-full flex flex-col items-center relative z-10 gap-5 py-8 px-5">
          <h3 className="text-white text-center text-2xl font-semibold">
            {t("auth.signupTitle")}
          </h3>

          <form onSubmit={handleSubmit} className="w-full flex flex-col items-center gap-4">
            <input
              type="text"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              required
              minLength={3}
              maxLength={20}
              placeholder={t("auth.usernamePlaceholder")}
              className="auth-input"
              autoComplete="username"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder={t("auth.emailPlaceholder")}
              className="auth-input"
              autoComplete="email"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={6}
              placeholder={t("auth.newPasswordPlaceholder")}
              className="auth-input"
              autoComplete="new-password"
            />
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              placeholder={t("auth.confirmPasswordPlaceholder")}
              className="auth-input"
              autoComplete="new-password"
            />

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
              className="auth-btn-primary w-full"
            >
              {loading ? t("auth.signingUp") : t("auth.signUp")}
            </button>
          </form>

          <button
            type="button"
            onClick={() => window.location.href = "/login"}
            className="text-white/70 active:text-white text-sm py-2 touch-manipulation"
          >
            {t("auth.haveAccount")}
          </button>
        </div>
      </div>
    </div>
  );
};

export default SignupScreen;
