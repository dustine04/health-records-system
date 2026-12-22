import { BrowserRouter, Routes, Route } from "react-router-dom";

import Login from "./pages/Login";
import Register from "./pages/Register";

import AdminDashboard from "./pages/AdminDashboard";
import ItDashboard from "./pages/it_admin/ItDashboard";
import UserManagement from "./pages/it_admin/UserManagement";
import DataExports from "./pages/it_admin/DataExports";
import AuditLogs from "./pages/it_admin/AuditLogs";
import ArchivedRecords from "./pages/it_admin/ArchivedRecords";
import NurseDashboard from "./pages/NurseDashboard";
import MidwifeDashboard from "./pages/MidwifeDashboard";
import BnsDashboard from "./pages/BnsDashboard";
import BhwDashboard from "./pages/BhwDashboard";
import MidwifeMonthlyReports from "./pages/midwife/MidwifeMonthlyReports";
import MidwifeMonthlyReportDetails from "./pages/midwife/MidwifeMonthlyReportDetails";
import Users from "./pages/admin/Users";
import Workers from "./pages/midwife/Workers";
import District from "./pages/admin/District";
import Barangay from "./pages/admin/Barangay";
import NurseFhsisReports from "./pages/nurse/NurseFhsisReports";
import NursePregnancyMonitoring from "./pages/nurse/NursePregnancyMonitoring";
import NurseChildMonitoring from "./pages/nurse/NurseChildMonitoring";
import NurseDistrictCoverage from "./pages/nurse/NurseDistrictCoverage";
import ProtectedRoute from "./components/ProtectedRoute";

import BnsChildMonthlyReports from "./pages/midwife/BnsChildMonthlyReports";
import BhwHousehold from "./pages/bhw/BhwHousehold";
import BnsHousehold from "./pages/bns/BnsHousehold";
import BnsChildMonthlyReport from "./pages/bns/BnsChildMonthlyReport";
import ChildMonitoring from "./pages/bns/ChildMonitoring";
import ChildRegistration from "./pages/bns/ChildRegistration";
import ChoFhsisReports from "./pages/admin/ChoFhsisReports";
import BhwPregnantWomen from "./pages/bhw/BhwPregnantWomen";
import BhwPregnantMonitoring from "./pages/bhw/BhwPregnantMonitoring";
import BhwCommunityHealthActivities from "./pages/bhw/BhwCommunityHealthActivities";
import BhwMonthlyReport from "./pages/bhw/BhwMonthlyReport";

import MidwifeNurseFhsisReport from "./pages/midwife/MidwifeNurseFhsisReport";
import Profile from "./pages/Profile";
import PregnancyMonitoring from "./pages/midwife/PregnancyMonitoring";
import MidwifeChildMonitoring from "./pages/midwife/MidwifeChildMonitoring";
import MidwifeOralHealthMonitoring from "./pages/midwife/midwifeOralHealthMonitoring";
import MidwifeFamilyPlanning from "./pages/midwife/midwifeFamilyPlanning";
import ForgotPassword from "./pages/ForgotPassword";
function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* =====================================================
            LOGIN
        ===================================================== */}

        <Route path="/" element={<Login />} />
        <Route path="/Register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        {/* =====================================================
            ADMIN
        ===================================================== */}

        <Route
          path="/dashboard/admin"
          element={
            <ProtectedRoute allowedRoles={["cho_admin"]}>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/admin/users"
          element={
            <ProtectedRoute allowedRoles={["cho_admin"]}>
              <Users />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/admin/districts"
          element={
            <ProtectedRoute allowedRoles={["cho_admin"]}>
              <District />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/admin/barangays"
          element={
            <ProtectedRoute allowedRoles={["cho_admin"]}>
              <Barangay />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/admin/fhsis-reports"
          element={
            <ProtectedRoute allowedRoles={["cho_admin"]}>
              <ChoFhsisReports />
            </ProtectedRoute>
          }
        />

        {/* Admin Profile */}
        <Route
          path="/dashboard/admin/profile"
          element={
            <ProtectedRoute allowedRoles={["cho_admin"]}>
              <Profile />
            </ProtectedRoute>
          }
        />

        {/* =====================================================
            IT ADMINISTRATOR (separate from CHO Admin)
        ===================================================== */}
        <Route
          path="/dashboard/it-admin"
          element={
            <ProtectedRoute allowedRoles={["it_admin"]}>
              <ItDashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/it-admin/users"
          element={
            <ProtectedRoute allowedRoles={["it_admin"]}>
              <UserManagement />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/it-admin/exports"
          element={
            <ProtectedRoute allowedRoles={["it_admin"]}>
              <DataExports />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/it-admin/audit-logs"
          element={
            <ProtectedRoute allowedRoles={["it_admin"]}>
              <AuditLogs />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/it-admin/archived-records"
          element={
            <ProtectedRoute allowedRoles={["it_admin"]}>
              <ArchivedRecords />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/it-admin/profile"
          element={
            <ProtectedRoute allowedRoles={["it_admin"]}>
              <Profile />
            </ProtectedRoute>
          }
        />

        {/* =====================================================
            NURSE
        ===================================================== */}

        <Route
          path="/dashboard/nurse"
          element={
            <ProtectedRoute allowedRoles={["nurse"]}>
              <NurseDashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/nurse/pregnancy-monitoring"
          element={
            <ProtectedRoute allowedRoles={["nurse"]}>
              <NursePregnancyMonitoring />
            </ProtectedRoute>
          }
        />

        {/* Nurse Child Monitoring - Midwife authorization required */}
        <Route
          path="/dashboard/nurse/oral-health"
          element={
            <ProtectedRoute allowedRoles={["nurse"]}>
              <MidwifeOralHealthMonitoring />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/nurse/child-monitoring"
          element={
            <ProtectedRoute allowedRoles={["nurse"]}>
              <NurseChildMonitoring />
            </ProtectedRoute>
          }
        />

        {/* Nurse Profile */}
        <Route
          path="/dashboard/nurse/profile"
          element={
            <ProtectedRoute allowedRoles={["nurse"]}>
              <Profile />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/nurse/fhsis-reports"
          element={
            <ProtectedRoute allowedRoles={["nurse"]}>
              <NurseFhsisReports />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/nurse/district-coverage"
          element={
            <ProtectedRoute allowedRoles={["nurse"]}>
              <NurseDistrictCoverage />
            </ProtectedRoute>
          }
        />

        {/* =====================================================
            MIDWIFE
        ===================================================== */}

        <Route
          path="/dashboard/midwife"
          element={
            <ProtectedRoute allowedRoles={["midwife"]}>
              <MidwifeDashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/midwife/workers"
          element={
            <ProtectedRoute allowedRoles={["midwife"]}>
              <Workers />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/midwife/pregnancy-monitoring"
          element={
            <ProtectedRoute allowedRoles={["midwife"]}>
              <PregnancyMonitoring />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/midwife/oral-health"
          element={
            <ProtectedRoute allowedRoles={["midwife"]}>
              <MidwifeOralHealthMonitoring />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/midwife/child-monitoring"
          element={
            <ProtectedRoute allowedRoles={["midwife"]}>
              <MidwifeChildMonitoring />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/midwife/family-planning"
          element={
            <ProtectedRoute allowedRoles={["midwife"]}>
              <MidwifeFamilyPlanning />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/midwife/monthly-reports"
          element={
            <ProtectedRoute allowedRoles={["midwife"]}>
              <MidwifeMonthlyReports />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/midwife/monthly-reports/:id"
          element={
            <ProtectedRoute allowedRoles={["midwife"]}>
              <MidwifeMonthlyReportDetails />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/midwife/bns-reports"
          element={
            <ProtectedRoute allowedRoles={["midwife"]}>
              <BnsChildMonthlyReports />
            </ProtectedRoute>
          }
        />
        {/* Midwife Profile */}
        <Route
          path="/dashboard/midwife/profile"
          element={
            <ProtectedRoute allowedRoles={["midwife"]}>
              <Profile />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/midwife/fhsis-report"
          element={
            <ProtectedRoute allowedRoles={["midwife"]}>
              <MidwifeNurseFhsisReport />
            </ProtectedRoute>
          }
        />

        {/* =====================================================
            BNS
        ===================================================== */}

        <Route
          path="/dashboard/bns"
          element={
            <ProtectedRoute allowedRoles={["bns"]}>
              <BnsDashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/bns/households"
          element={
            <ProtectedRoute allowedRoles={["bns"]}>
              <BnsHousehold />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/bns/child-registration"
          element={
            <ProtectedRoute allowedRoles={["bns"]}>
              <ChildRegistration />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/bns/child-monitoring"
          element={
            <ProtectedRoute allowedRoles={["bns"]}>
              <ChildMonitoring />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/bns/monthly-report"
          element={
            <ProtectedRoute allowedRoles={["bns"]}>
              <BnsChildMonthlyReport />
            </ProtectedRoute>
          }
        />

        {/* BNS Profile */}
        <Route
          path="/dashboard/bns/profile"
          element={
            <ProtectedRoute allowedRoles={["bns"]}>
              <Profile />
            </ProtectedRoute>
          }
        />

        {/* =====================================================
            BHW
        ===================================================== */}

        <Route
          path="/dashboard/bhw"
          element={
            <ProtectedRoute allowedRoles={["bhw"]}>
              <BhwDashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/bhw/households"
          element={
            <ProtectedRoute allowedRoles={["bhw"]}>
              <BhwHousehold />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/bhw/pregnant-women"
          element={
            <ProtectedRoute allowedRoles={["bhw"]}>
              <BhwPregnantWomen />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/bhw/community-health-activities"
          element={
            <ProtectedRoute allowedRoles={["bhw"]}>
              <BhwCommunityHealthActivities />
            </ProtectedRoute>
          }
        />

        <Route
          path="/dashboard/bhw/pregnant-monitoring"
          element={
            <ProtectedRoute allowedRoles={["bhw"]}>
              <BhwPregnantMonitoring />
            </ProtectedRoute>
          }
        />
        <Route
          path="/dashboard/bhw/monthly-report"
          element={
            <ProtectedRoute allowedRoles={["bhw"]}>
              <BhwMonthlyReport />
            </ProtectedRoute>
          }
        />
        {/* BHW Profile */}
        <Route
          path="/dashboard/bhw/profile"
          element={
            <ProtectedRoute allowedRoles={["bhw"]}>
              <Profile />
            </ProtectedRoute>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
