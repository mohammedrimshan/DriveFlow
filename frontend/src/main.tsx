import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import App from '@/app/app'
import { AppProvider } from '@/app/providers/app-provider'
import '@/styles/index.css'

const rootElement = document.getElementById('root')

if (!rootElement) {
  throw new Error('Application root element not found')
}

createRoot(rootElement).render(
  <StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </StrictMode>,
)
