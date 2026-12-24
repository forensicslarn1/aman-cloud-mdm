import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { I18nProvider } from "./lib/i18n";
import { AuthProvider } from "./contexts/AuthContext";
import { ProtectedRoute } from "./components/ProtectedRoute";
import { Layout } from "./components/Layout";
import { LoginPage } from "./pages/LoginPage";
import { DevicesPage } from "./pages/DevicesPage";
import { EnrollmentTokensPage } from "./pages/EnrollmentTokensPage";
import { PoliciesPage } from "./pages/PoliciesPage";
import { CommandsPage } from "./pages/CommandsPage";
import { AppsPage } from "./pages/AppsPage";

export function App() {
  return (
    <I18nProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/*"
              element={
                <ProtectedRoute>
                  <Layout>
                    <Routes>
                      <Route path="/" element={<DevicesPage />} />
                      <Route path="/tokens" element={<EnrollmentTokensPage />} />
                      <Route path="/policies" element={<PoliciesPage />} />
                      <Route path="/commands" element={<CommandsPage />} />
                      <Route path="/apps" element={<AppsPage />} />
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                  </Layout>
                </ProtectedRoute>
              }
            />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </I18nProvider>
  );
}

export default App;
