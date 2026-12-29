import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'

const queryClient=new QueryClient({defaultOptions:{queries:{staleTime:30_000,retry:1}}})

async function start(){
  if(import.meta.env.DEV&&import.meta.env.VITE_USE_MOCKS!=='false'){
    const {worker}=await import('./features/events/mocks/browser')
    await worker.start()
  }
  createRoot(document.getElementById('root')!).render(<StrictMode><QueryClientProvider client={queryClient}><App/></QueryClientProvider></StrictMode>)
}

void start()
