import { useState, type ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  Smartphone,
  QrCode,
  ShieldCheck,
  Terminal,
  Package,
  LogOut,
  Menu,
  X,
  Languages,
  AlertTriangle,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useI18n } from "../lib/i18n";

export function Layout({ children }: { children: ReactNode }) {
  const { user, isAdmin, signOut } = useAuth();
  const { locale, setLocale, t } = useI18n();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems = [
    { to: "/", label: t("Devices", "الأجهزة"), icon: Smartphone, end: true },
    { to: "/tokens", label: t("Enrollment Tokens", "رموز التسجيل"), icon: QrCode, end: false },
    { to: "/policies", label: t("Policies", "السياسات"), icon: ShieldCheck, end: false },
    { to: "/commands", label: t("Commands", "الأوامر"), icon: Terminal, end: false },
    { to: "/apps", label: t("Apps Repository", "مستودع التطبيقات"), icon: Package, end: false },
  ];

  const handleSignOut = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  const toggleLocale = () => {
    setLocale(locale === "en" ? "ar" : "en");
  };

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F172A] text-white">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <p className="text-sm font-semibold tracking-tight text-[#0F172A]">
              aman-cloud-mdm
            </p>
            <p className="text-[11px] text-slate-500">
              {t("Enterprise Console", "لوحة الإدارة المؤسسية")}
            </p>
          </div>
        </div>
        <button
          type="button"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 p-3" aria-label="Main navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  isActive
                    ? "bg-slate-100 text-[#0F172A]"
                    : "text-slate-600 hover:bg-slate-50 hover:text-[#0F172A]"
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-3">
        <div className="mb-2 px-3 py-1.5">
          <p className="truncate text-xs font-medium text-[#0F172A]" dir="ltr">
            {user?.email ?? "—"}
          </p>
          <p className="text-[11px] text-slate-500">
            {isAdmin
              ? t("Administrator", "مسؤول النظام")
              : t("Standard user (no admin claim)", "مستخدم بدون صلاحية admin")}
          </p>
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={toggleLocale}
            className="btn-secondary flex-1 px-2.5 py-1.5 text-xs"
            title={t("Switch to Arabic (RTL)", "Switch to English (LTR)")}
          >
            <Languages className="h-3.5 w-3.5" />
            <span>{locale === "en" ? "العربية" : "English"}</span>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="btn-secondary px-2.5 py-1.5 text-xs text-red-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
            title={t("Sign out", "تسجيل الخروج")}
            aria-label={t("Sign out", "تسجيل الخروج")}
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0F172A]">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 start-0 z-30 hidden w-64 border-e border-slate-200 bg-white lg:block">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-slate-900/40 lg:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <aside className="h-full w-64 border-e border-slate-200 bg-white shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="lg:ps-64">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-semibold text-[#0F172A]">
              aman-cloud-mdm
            </span>
          </div>
          <button
            type="button"
            onClick={toggleLocale}
            className="btn-secondary px-2.5 py-1 text-xs"
          >
            {locale === "en" ? "العربية" : "EN"}
          </button>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {!isAdmin && (
            <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div>
                <p className="font-medium">
                  {t(
                    "Administrator role claim missing",
                    "صلاحية المسؤول (admin) غير مفعلة لهذا الحساب",
                  )}
                </p>
                <p className="mt-0.5 text-xs text-amber-800">
                  {t(
                    'Supabase Row-Level Security requires app_metadata.role = "admin" on your account. Queries will return empty results or permission errors until assigned.',
                    'تتطلب سياسات RLS وجود app_metadata.role = "admin" على حسابك للوصول إلى البيانات وتعديلها.',
                  )}
                </p>
              </div>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
