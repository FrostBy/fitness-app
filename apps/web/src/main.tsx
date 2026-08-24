import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import App from './App';
import { applyTheme, getTheme } from '@/lib/theme';
import './index.css';
import './i18n';

applyTheme(getTheme());

const queryClient = new QueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <Toaster position="bottom-center" richColors mobileOffset={{ bottom: 76 }} />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
