import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api } from '../lib/api';
import type { BootstrapData, Service } from '../lib/types';

interface AppContextValue {
  studioName: string;
  whatsapp: BootstrapData['whatsapp'] | null;
  services: Service[];
  /** Active services only — what the worker picks from. */
  activeServices: Service[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<BootstrapData | null>;
  setServices: (services: Service[]) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<BootstrapData | null>(null);
  const [services, setServicesState] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const bootstrap = await api.bootstrap();
      setData(bootstrap);
      setServicesState(bootstrap.services);
      setError(null);
      return bootstrap;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the app');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setServices = useCallback((next: Service[]) => setServicesState(next), []);

  const value = useMemo<AppContextValue>(
    () => ({
      studioName: data?.studio.name ?? 'Detailing Studio',
      whatsapp: data?.whatsapp ?? null,
      services,
      activeServices: services.filter((service) => service.active),
      loading,
      error,
      refresh,
      setServices,
    }),
    [data, services, loading, error, refresh, setServices],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
