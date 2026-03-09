import { useEffect, useState } from "react";
import "@/App.css";
import { ThemeProvider } from "next-themes";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster, toast } from "@/components/ui/sonner";
import AuthPage from "@/pages/AuthPage";
import DashboardPage from "@/pages/DashboardPage";
import StudioPage from "@/pages/StudioPage";
import { clearAuthToken, fetchCurrentUser, getStoredToken, setAuthToken } from "@/lib/api";

const LoadingScreen = () => (
  <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
    <div className="studio-surface flex w-full max-w-md flex-col gap-3 rounded-3xl p-8 text-center">
      <div className="h-2 w-full overflow-hidden rounded-full bg-secondary" data-testid="app-loading-progress-track">
        <div className="h-full w-1/2 animate-pulse rounded-full bg-primary" data-testid="app-loading-progress-value" />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight" data-testid="app-loading-title">CineGlot Studio</h1>
      <p className="text-sm text-muted-foreground" data-testid="app-loading-message">
        Preparing your video localization workspace.
      </p>
    </div>
  </div>
);

const ProtectedRoute = ({ user, loading, children }) => {
  if (loading) {
    return <LoadingScreen />;
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  return children;
};

function AppShell() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const bootstrap = async () => {
      const token = getStoredToken();
      if (!token) {
        setLoading(false);
        return;
      }

      setAuthToken(token);
      try {
        const response = await fetchCurrentUser();
        setUser(response.user);
      } catch (error) {
        clearAuthToken();
      } finally {
        setLoading(false);
      }
    };

    bootstrap();
  }, []);

  const handleAuthSuccess = ({ token, user: nextUser }) => {
    setAuthToken(token);
    setUser(nextUser);
  };

  const handleLogout = () => {
    clearAuthToken();
    setUser(null);
    toast.success("Signed out successfully.");
  };

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/auth"
          element={loading ? <LoadingScreen /> : user ? <Navigate to="/dashboard" replace /> : <AuthPage onAuthSuccess={handleAuthSuccess} />}
        />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute user={user} loading={loading}>
              <DashboardPage user={user} onLogout={handleLogout} />
            </ProtectedRoute>
          }
        />
        <Route
          path="/studio/:projectId"
          element={
            <ProtectedRoute user={user} loading={loading}>
              <StudioPage user={user} onLogout={handleLogout} />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to={user ? "/dashboard" : "/auth"} replace />} />
      </Routes>
      <Toaster richColors closeButton position="top-right" />
    </BrowserRouter>
  );
}

function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" forcedTheme="dark" enableSystem={false}>
      <AppShell />
    </ThemeProvider>
  );
}

export default App;
