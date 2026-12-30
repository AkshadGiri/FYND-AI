import React, { lazy } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/jetbrains-mono/wght.css";
import "./index.css";
import { Layout } from "@/components/Layout";
import Dashboard from "@/pages/Dashboard";
import Documents from "@/pages/Documents";
import Chat from "@/pages/Chat";
import Inspector from "@/pages/Inspector";
import Login from "@/pages/Login";
import Settings from "@/pages/Settings";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { AuthProvider, RequireAuth } from "@/lib/auth";

// Admin-only pages, one of them with the charts, are fetched when first opened.
const Evaluation = lazy(() => import("@/pages/Evaluation"));
const Admin = lazy(() => import("@/pages/Admin"));
const AdminUser = lazy(() => import("@/pages/AdminUser"));

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="login" element={<Login />} />
          <Route element={<RequireAuth />}>
            <Route element={<Layout />}>
              <Route index element={<Dashboard />} />
              <Route path="chat/:id?" element={<Chat />} />
              <Route path="inspector" element={<Inspector />} />
              <Route path="documents" element={<Documents />} />
              <Route path="settings" element={<Settings />} />
              <Route element={<RequireAuth admin />}>
                <Route path="evaluation" element={<Evaluation />} />
                <Route path="admin" element={<Admin />} />
                <Route path="admin/users/:id" element={<AdminUser />} />
              </Route>
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
    </ErrorBoundary>
  </React.StrictMode>,
);
