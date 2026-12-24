import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ShieldCheck, Loader2, Languages, AlertCircle } from "lucide-react";
import { isSupabaseConfigured } from "../lib/supabase";
import { useAuth } from "../contexts/AuthContext";
import { useI18n } from "../lib/i18n";
import { ConfigRequiredScreen } from "../components/ProtectedRoute";

export function LoginPage() {
  const { session, loading, signIn } = useAuth();
  const { locale, setLocale, t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isSupabaseConfigured) {
    return <ConfigRequiredScreen />;
  }

  if (!loading && session) {
    const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname;
    return <Navigate to={from || "/"} replace />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const result = await signIn(email, password);
    setSubmitting(false);

    if (result.error) {
      setError(result.error);
      return;
    }
    navigate("/", { replace: true });
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8FAFC] px-4 py-12">
      <div className="absolute end-4 top-4">
        <button
          type="button"
          onClick={() => setLocale(locale === "en" ? "ar" : "en")}
          className="btn-secondary px-3 py-1.5 text-xs"
        >
          <Languages className="h-3.5 w-3.5" />
          <span>{locale === "en" ? "العربية" : "English"}</span>
        </button>
      </div>

      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F172A] text-white shadow-sm">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-[#0F172A]">
            aman-cloud-mdm
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {t(
              "Sign in to the enterprise MDM console",
              "سجّل الدخول إلى لوحة إدارة الأجهزة المؤسسية",
            )}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="card-surface space-y-4 p-6">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="login-email" className="block text-sm font-medium text-[#0F172A]">
              {t("Email address", "البريد الإلكتروني")}
            </label>
            <input
              id="login-email"
              type="email"
              dir="ltr"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input-field"
              placeholder="admin@company.com"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="login-password" className="block text-sm font-medium text-[#0F172A]">
              {t("Password", "كلمة المرور")}
            </label>
            <input
              id="login-password"
              type="password"
              dir="ltr"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="input-field"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="btn-primary w-full py-2.5"
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{t("Sign in", "تسجيل الدخول")}</span>
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-slate-500">
          {t(
            "Access requires an authorized Supabase Auth administrator account.",
            "يتطلب الوصول حساب مسؤول مصرح به عبر Supabase Auth.",
          )}
        </p>
      </div>
    </div>
  );
}
