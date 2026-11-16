import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { Alert, Button } from './components/ui';
import { AppProvider, useApp } from './context/AppContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import Customers from './pages/Customers';
import Counts from './pages/Counts';
import Home from './pages/Home';
import JobDetail from './pages/JobDetail';
import Jobs from './pages/Jobs';
import Login from './pages/Login';
import Messages from './pages/Messages';
import NewJob from './pages/NewJob';
import Settings from './pages/Settings';

function Splash() {
  return (
    <div className="grid min-h-[100dvh] place-items-center">
      <div className="flex flex-col items-center gap-5">
        <span className="grid h-16 w-16 place-items-center rounded-[1.6rem] bg-white shadow-[0_22px_44px_-30px_rgba(11,18,32,0.6)] ring-1 ring-[rgba(11,18,32,0.06)]">
          <img src="/favicon.svg" alt="" className="h-9 w-9 rounded-[0.9rem]" />
        </span>
        <span className="skeleton h-2.5 w-36 rounded-full" />
      </div>
    </div>
  );
}

/** Everything behind the lock screen. */
function SignedIn() {
  const { user } = useAuth();
  const { loading, error, refresh } = useApp();

  if (loading) return <Splash />;

  if (error) {
    return (
      <div className="grid min-h-[100dvh] place-items-center p-6">
        <div className="w-full max-w-sm space-y-3">
          <Alert
            tone="error"
            title="Could not reach the studio server"
            action={
              <Button size="sm" variant="secondary" onClick={() => void refresh()}>
                Retry
              </Button>
            }
          >
            {error}
          </Alert>
          <p className="px-1 text-center text-sm text-[#4a5468]">
            Check that the server is running and the phone is on the studio Wi-Fi.
          </p>
        </div>
      </div>
    );
  }

  // Floor staff get two screens — the update they are sending and the count
  // sheet for the car in hand. Nothing else.
  if (user?.role === 'worker') {
    return (
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<NewJob />} />
          <Route path="/counts" element={<Counts />} />
          <Route path="/messages" element={<Messages />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    );
  }

  // The owner sees everything.
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Home />} />
        <Route path="/jobs" element={<Jobs />} />
        <Route path="/jobs/:id" element={<JobDetail />} />
        <Route path="/new" element={<NewJob />} />
        <Route path="/counts" element={<Counts />} />
        <Route path="/messages" element={<Messages />} />
        <Route path="/customers" element={<Customers />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function AuthGate() {
  const { user, checking } = useAuth();

  if (checking) return <Splash />;
  if (!user) return <Login />;

  // Re-mounting per account keeps one person's data out of the next one's screen.
  return (
    <AppProvider key={user.id}>
      <SignedIn />
    </AppProvider>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AuthGate />
      </AuthProvider>
    </ToastProvider>
  );
}
