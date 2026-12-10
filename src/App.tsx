import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { OfflineProvider } from "@/context/OfflineContext";
import { AppShell } from "@/components/layout/AppShell";
import { LoadingState } from "@/components/ui/StateViews";
import { LoginPage } from "@/pages/LoginPage";
import { JobsPage } from "@/pages/JobsPage";
import { NewJobPage } from "@/pages/NewJobPage";
import { JobDetailPage } from "@/pages/JobDetailPage";
import { CollectionPage } from "@/pages/CollectionPage";
import { RefundsPage } from "@/pages/RefundsPage";
import { CustomersPage } from "@/pages/CustomersPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { StaffAdminPage } from "@/pages/StaffAdminPage";

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { staff, loading } = useAuth();
  if (loading) return <LoadingState message="Checking staff session..." />;
  if (!staff) return <Navigate to="/login" replace />;
  return <AppShell>{children}</AppShell>;
}

export function App() {
  return (
    <AuthProvider>
      <OfflineProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/jobs" element={<ProtectedRoute><JobsPage /></ProtectedRoute>} />
            <Route path="/jobs/new" element={<ProtectedRoute><NewJobPage /></ProtectedRoute>} />
            <Route path="/jobs/:id" element={<ProtectedRoute><JobDetailPage /></ProtectedRoute>} />
            <Route path="/collection" element={<ProtectedRoute><CollectionPage /></ProtectedRoute>} />
            <Route path="/refunds" element={<ProtectedRoute><RefundsPage /></ProtectedRoute>} />
            <Route path="/customers" element={<ProtectedRoute><CustomersPage /></ProtectedRoute>} />
            <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute><StaffAdminPage /></ProtectedRoute>} />
            <Route path="*" element={<Navigate to="/jobs" replace />} />
          </Routes>
        </BrowserRouter>
      </OfflineProvider>
    </AuthProvider>
  );
}

export default App;
