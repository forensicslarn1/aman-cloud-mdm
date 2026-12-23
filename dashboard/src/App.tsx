import { isSupabaseConfigured } from "./lib/supabase";

export function App() {
  return (
    <main className="shell">
      <header className="header">
        <h1>aman-cloud-mdm</h1>
        <p>Enterprise Android MDM Console — Phase 1 Scaffold</p>
      </header>

      <section className="card">
        <h2>Backend Configuration</h2>
        {isSupabaseConfigured ? (
          <p className="status status-ok">
            Supabase environment variables are configured. Authentication and
            fleet management views will connect to this project.
          </p>
        ) : (
          <p className="status status-warn">
            Missing required environment variables:{" "}
            <code>VITE_SUPABASE_URL</code> and{" "}
            <code>VITE_SUPABASE_ANON_KEY</code>. Configure them in Vercel or a
            local <code>.env</code> file before running console views.
          </p>
        )}
      </section>

      <section className="card">
        <h2>Deployed Backend Modules</h2>
        <ul>
          <li>
            <code>device-enroll</code> — one-time token validation and device
            registration
          </li>
          <li>
            <code>device-sync</code> — active policy delivery and command queue
            claim
          </li>
          <li>
            <code>device-report</code> — telemetry, command results, and{" "}
            <code>security_state</code> ingestion
          </li>
          <li>
            <code>apps-manifest</code> — active APK manifest with HTTPS URL and{" "}
            <code>sha256</code>
          </li>
        </ul>
      </section>
    </main>
  );
}

export default App;
