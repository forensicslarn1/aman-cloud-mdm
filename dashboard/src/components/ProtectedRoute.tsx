import { Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { Loader2, ShieldAlert } from "lucide-react";
import { isSupabaseConfigured } from "../lib/supabase";
import { useAuth } from "../contexts/AuthContext";
import { useI18n } from "../lib/i18n";

export function ConfigRequiredScreen() {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
      <div className="card-surface w-full max-w-lg p-8">
        <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700">
          <ShieldAlert className="h-5 w-5" />
        </div>
        <h1 className="text-xl font-semibold text-[#0F172A]">
          {t("Supabase Configuration Required", "مطلوب إعداد متغيرات Supabase")}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {t(
            "Set the required Vite environment variables in Vercel or your local .env file before signing in to the MDM console:",
            "قم بتعيين متغيرات البيئة المطلوبة في Vercel أو في ملف .env المحلي قبل تسجيل الدخول:",
          )}
        </p>
        <ul className="mt-4 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs text-slate-800" dir="ltr">
          <li>VITE_SUPABASE_URL</li>
          <li>VITE_SUPABASE_ANON_KEY</li>
        </ul>
      </div>
    </div>
  );
}

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const location = useLocation();

  if (!isSupabaseConfigured) {
    return <ConfigRequiredScreen />;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC]">
        <Loader2 className="h-6 w-6 animate-spin text-slate-500" />
      </div>
    );
  }

  if (!session) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return <>{children}</>;
}
