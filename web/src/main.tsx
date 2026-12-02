import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { Toaster } from 'sonner'
import { Layout } from './components/Layout'
import { Skeleton } from './components/ui'
import { EventBusProvider } from './lib/stream'
import './index.css'

const Dashboard = lazy(() => import('./pages/Dashboard'))
const NewRun = lazy(() => import('./pages/NewRun'))
const Cases = lazy(() => import('./pages/Cases'))
const Runs = lazy(() => import('./pages/Runs'))
const RunDetail = lazy(() => import('./pages/RunDetail'))
const Approvals = lazy(() => import('./pages/Approvals'))
const Knowledge = lazy(() => import('./pages/Knowledge'))
const Memory = lazy(() => import('./pages/Memory'))
const Governance = lazy(() => import('./pages/Governance'))
const Evaluation = lazy(() => import('./pages/Evaluation'))
const System = lazy(() => import('./pages/System'))

const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: false, retry: 1 } },
})

function Fallback() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-40" />
      <Skeleton className="h-64" />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <EventBusProvider>
      <BrowserRouter>
        <Layout>
          <Suspense fallback={<Fallback />}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/new" element={<NewRun />} />
              <Route path="/cases" element={<Cases />} />
              <Route path="/runs" element={<Runs />} />
              <Route path="/runs/:id" element={<RunDetail />} />
              <Route path="/approvals" element={<Approvals />} />
              <Route path="/knowledge" element={<Knowledge />} />
              <Route path="/memory" element={<Memory />} />
              <Route path="/governance" element={<Governance />} />
              <Route path="/evaluation" element={<Evaluation />} />
              <Route path="/system" element={<System />} />
              <Route path="*" element={<Dashboard />} />
            </Routes>
          </Suspense>
        </Layout>
      </BrowserRouter>
      </EventBusProvider>
      <Toaster position="bottom-right" richColors closeButton theme="system" />
    </QueryClientProvider>
  </StrictMode>,
)
