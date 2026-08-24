import { Routes, Route } from 'react-router';
import { AppLayout } from '@/components/AppLayout';
import { GuestOnly } from '@/components/GuestOnly';
import { RequireAuth, TrainerOnly } from '@/components/RequireAuth';
import { useActiveRole } from '@/lib/role';
import BookClientPage from '@/pages/BookClientPage';
import CalendarPage from '@/pages/CalendarPage';
import ClientCalendarPage from '@/pages/ClientCalendarPage';
import ClientDetailPage from '@/pages/ClientDetailPage';
import ClientsPage from '@/pages/ClientsPage';
import ExerciseDetailPage from '@/pages/ExerciseDetailPage';
import HomePage from '@/pages/HomePage';
import InvitePage from '@/pages/InvitePage';
import LibraryPage from '@/pages/LibraryPage';
import LoginPage from '@/pages/LoginPage';
import MorePage from '@/pages/MorePage';
import PlanPage from '@/pages/PlanPage';
import ProfilePage from '@/pages/ProfilePage';
import ProgressPage from '@/pages/ProgressPage';
import RegisterPage from '@/pages/RegisterPage';
import WorkHoursPage from '@/pages/WorkHoursPage';

function RoleCalendar() {
  const { isTrainer } = useActiveRole();
  return isTrainer ? <CalendarPage /> : <ClientCalendarPage />;
}

export default function App() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <GuestOnly>
            <LoginPage />
          </GuestOnly>
        }
      />
      <Route
        path="/register"
        element={
          <GuestOnly>
            <RegisterPage />
          </GuestOnly>
        }
      />
      <Route path="/invite/:token" element={<InvitePage />} />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route index path="/" element={<HomePage />} />
        <Route path="/calendar" element={<RoleCalendar />} />
        <Route path="/more" element={<MorePage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/progress" element={<ProgressPage />} />
        <Route path="/plan/:bookingId" element={<PlanPage />} />
        <Route
          path="/exercises"
          element={
            <TrainerOnly>
              <LibraryPage />
            </TrainerOnly>
          }
        />
        <Route
          path="/exercises/:id"
          element={
            <TrainerOnly>
              <ExerciseDetailPage />
            </TrainerOnly>
          }
        />
        <Route
          path="/work-hours"
          element={
            <TrainerOnly>
              <WorkHoursPage />
            </TrainerOnly>
          }
        />
        <Route
          path="/clients"
          element={
            <TrainerOnly>
              <ClientsPage />
            </TrainerOnly>
          }
        />
        <Route
          path="/clients/:clientId"
          element={
            <TrainerOnly>
              <ClientDetailPage />
            </TrainerOnly>
          }
        />
        <Route
          path="/clients/:clientId/book"
          element={
            <TrainerOnly>
              <BookClientPage />
            </TrainerOnly>
          }
        />
      </Route>
    </Routes>
  );
}
