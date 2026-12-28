import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { BottomNav } from './components/BottomNav';
import { AppShell, Spinner } from './components/ui';
import { useSession } from './lib/session';
import { homeForRole } from './lib/roles';
import SignIn from './pages/SignIn';
import VerifyPrescription from './pages/VerifyPrescription';
import Home from './pages/Home';
import MedicalHistory from './pages/MedicalHistory';
import Results from './pages/Results';
import ResultDetail from './pages/ResultDetail';
import MedicalProfile from './pages/MedicalProfile';
import Placeholder from './pages/Placeholder';
import MyAppointments from './pages/MyAppointments';
import MyBills from './pages/MyBills';
import Checkout from './pages/Checkout';
import PaymentResult from './pages/PaymentResult';
import Account from './pages/Account';
import NotificationSettings from './pages/NotificationSettings';
import Security from './pages/Security';
import BookingDirectory from './pages/BookingDirectory';
import BookingDoctor from './pages/BookingDoctor';
import BookingConfirm from './pages/BookingConfirm';
import BookingDone from './pages/BookingDone';
import AppointmentDetails from './pages/AppointmentDetails';
import Vitals from './pages/Vitals';
import Prescription from './pages/Prescription';
import RescheduleSettings from './pages/admin/RescheduleSettings';
import Reschedule from './pages/Reschedule';
import AdminAppointments from './pages/admin/Appointments';
import AdminDashboard from './pages/admin/Dashboard';
import AdminDoctors from './pages/admin/Doctors';
import AdminStaff from './pages/admin/Staff';
import AdminBranches from './pages/admin/Branches';
import AdminBilling from './pages/admin/Billing';
import AdminLabTests from './pages/admin/LabTests';
import AdminAudit from './pages/admin/AuditLog';
import LabWorkList from './pages/clinic/LabWorkList';
import ClinicToday from './pages/clinic/Today';
import ClinicVisit from './pages/clinic/VisitDetail';
import ClinicPatients from './pages/clinic/Patients';
import ClinicPatientRecord from './pages/clinic/PatientRecord';

function PatientOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useSession();
  const location = useLocation();
  if (loading) {
    return (
      <AppShell>
        <Spinner label="Opening your record" />
      </AppShell>
    );
  }
  if (!user) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  // Staff have their own workspace; the patient app would only answer them with 403s.
  if (user.role !== 'patient') return <Navigate to={homeForRole(user.role)} replace />;
  return <>{children}</>;
}

function AdminOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useSession();
  const location = useLocation();
  if (loading) return <Spinner label="Opening the clinic console" />;
  if (!user) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  if (user.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

/** Doctors and lab staff work the clinical list; admins can look at it too. */
function ClinicalOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useSession();
  const location = useLocation();
  if (loading) return <Spinner label="Opening the clinical workspace" />;
  if (!user) return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  if (!['doctor', 'lab', 'admin'].includes(user.role)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function NotFound() {
  return (
    <AppShell>
      <div className="flex-1 px-margin pt-24">
        <h1 className="font-title-lg text-title-lg">Page not found</h1>
      </div>
      <BottomNav />
    </AppShell>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignIn />} />
      {/* What the QR on a printed prescription resolves to; open to anyone. */}
      <Route path="/verify/rx/:code" element={<VerifyPrescription />} />
      <Route
        path="/"
        element={
          <PatientOnly>
            <Home />
          </PatientOnly>
        }
      />
      <Route
        path="/records"
        element={
          <PatientOnly>
            <MedicalHistory />
          </PatientOnly>
        }
      />
      <Route
        path="/records/profile"
        element={
          <PatientOnly>
            <MedicalProfile />
          </PatientOnly>
        }
      />
      <Route
        path="/records/vitals"
        element={
          <PatientOnly>
            <Vitals />
          </PatientOnly>
        }
      />
      <Route
        path="/results"
        element={
          <PatientOnly>
            <Results />
          </PatientOnly>
        }
      />
      <Route
        path="/results/:orderId/:testId"
        element={
          <PatientOnly>
            <ResultDetail />
          </PatientOnly>
        }
      />
      <Route
        path="/book"
        element={
          <PatientOnly>
            <BookingDirectory />
          </PatientOnly>
        }
      />
      <Route
        path="/book/done"
        element={
          <PatientOnly>
            <BookingDone />
          </PatientOnly>
        }
      />
      <Route
        path="/book/:doctorId"
        element={
          <PatientOnly>
            <BookingDoctor />
          </PatientOnly>
        }
      />
      <Route
        path="/book/:doctorId/confirm"
        element={
          <PatientOnly>
            <BookingConfirm />
          </PatientOnly>
        }
      />
      <Route
        path="/appointments"
        element={
          <PatientOnly>
            <MyAppointments />
          </PatientOnly>
        }
      />
      <Route
        path="/appointments/:id"
        element={
          <PatientOnly>
            <AppointmentDetails />
          </PatientOnly>
        }
      />
      <Route
        path="/bills"
        element={
          <PatientOnly>
            <MyBills />
          </PatientOnly>
        }
      />
      <Route
        path="/account/security"
        element={
          <PatientOnly>
            <Security />
          </PatientOnly>
        }
      />
      <Route
        path="/bills/:id/pay"
        element={
          <PatientOnly>
            <Checkout />
          </PatientOnly>
        }
      />
      <Route
        path="/payments/result"
        element={
          <PatientOnly>
            <PaymentResult />
          </PatientOnly>
        }
      />
      <Route
        path="/account"
        element={
          <PatientOnly>
            <Account />
          </PatientOnly>
        }
      />
      <Route
        path="/account/notifications"
        element={
          <PatientOnly>
            <NotificationSettings />
          </PatientOnly>
        }
      />
      {/* The booking flow used to live under /design/booking; old links land on the flow. */}
      <Route path="/design/booking/*" element={<Navigate to="/book" replace />} />
      <Route
        path="/records/prescriptions/:visitId"
        element={
          <PatientOnly>
            <Prescription />
          </PatientOnly>
        }
      />
      <Route
        path="/appointments/:id/reschedule"
        element={
          <PatientOnly>
            <Reschedule />
          </PatientOnly>
        }
      />
      <Route
        path="/clinic/today"
        element={
          <ClinicalOnly>
            <ClinicToday />
          </ClinicalOnly>
        }
      />
      <Route
        path="/clinic/patients"
        element={
          <ClinicalOnly>
            <ClinicPatients />
          </ClinicalOnly>
        }
      />
      <Route
        path="/clinic/patient/:patientId"
        element={
          <ClinicalOnly>
            <ClinicPatientRecord />
          </ClinicalOnly>
        }
      />
      <Route
        path="/clinic/visit/:id"
        element={
          <ClinicalOnly>
            <ClinicVisit />
          </ClinicalOnly>
        }
      />
      <Route
        path="/clinic/lab"
        element={
          <ClinicalOnly>
            <LabWorkList />
          </ClinicalOnly>
        }
      />
      <Route
        path="/admin/dashboard"
        element={
          <AdminOnly>
            <AdminDashboard />
          </AdminOnly>
        }
      />
      <Route
        path="/admin/appointments"
        element={
          <AdminOnly>
            <AdminAppointments />
          </AdminOnly>
        }
      />
      <Route
        path="/admin/doctors"
        element={
          <AdminOnly>
            <AdminDoctors />
          </AdminOnly>
        }
      />
      <Route
        path="/admin/staff"
        element={
          <AdminOnly>
            <AdminStaff />
          </AdminOnly>
        }
      />
      <Route
        path="/admin/branches"
        element={
          <AdminOnly>
            <AdminBranches />
          </AdminOnly>
        }
      />
      <Route
        path="/admin/billing"
        element={
          <AdminOnly>
            <AdminBilling />
          </AdminOnly>
        }
      />
      <Route
        path="/admin/lab-tests"
        element={
          <AdminOnly>
            <AdminLabTests />
          </AdminOnly>
        }
      />
      <Route
        path="/admin/audit"
        element={
          <AdminOnly>
            <AdminAudit />
          </AdminOnly>
        }
      />
      <Route
        path="/admin/settings/reschedule"
        element={
          <AdminOnly>
            <RescheduleSettings />
          </AdminOnly>
        }
      />
      <Route path="/register" element={<Placeholder title="Create an account" note="Self-registration is the next screen in this build." public />} />
      <Route path="/forgot-password" element={<Placeholder title="Reset password" note="Password reset is the next screen in this build." public />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
