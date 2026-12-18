import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineIndicator } from './components/OfflineIndicator';
import { ToastProvider } from './components/ToastProvider';
import { AppLayout } from './layouts/AppLayout';
import { AboutPage } from './pages/AboutPage';
import { AlertsPage } from './pages/AlertsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AssistantPage } from './pages/AssistantPage';
import { CommunityPage } from './pages/CommunityPage';
import { DashboardPage } from './pages/DashboardPage';
import { DriveModePage } from './pages/DriveModePage';
import { LandingPage } from './pages/LandingPage';
import { MapPage } from './pages/MapPage';
import { RiskAssessmentPage } from './pages/RiskAssessmentPage';

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <OfflineIndicator />
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route
              path="/dashboard"
              element={
                <AppLayout>
                  <DashboardPage />
                </AppLayout>
              }
            />
            <Route
              path="/risk-assessment"
              element={
                <AppLayout>
                  <RiskAssessmentPage />
                </AppLayout>
              }
            />
            <Route
              path="/map"
              element={
                <AppLayout>
                  <MapPage />
                </AppLayout>
              }
            />
            <Route
              path="/drive-mode"
              element={
                <AppLayout>
                  <DriveModePage />
                </AppLayout>
              }
            />
            <Route
              path="/community"
              element={
                <AppLayout>
                  <CommunityPage />
                </AppLayout>
              }
            />
            <Route
              path="/assistant"
              element={
                <AppLayout>
                  <AssistantPage />
                </AppLayout>
              }
            />
            <Route
              path="/alerts"
              element={
                <AppLayout>
                  <AlertsPage />
                </AppLayout>
              }
            />
            <Route
              path="/analytics"
              element={
                <AppLayout>
                  <AnalyticsPage />
                </AppLayout>
              }
            />
            <Route
              path="/about"
              element={
                <AppLayout>
                  <AboutPage />
                </AppLayout>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </ErrorBoundary>
  );
}
