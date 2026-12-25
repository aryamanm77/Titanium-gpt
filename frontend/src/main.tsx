import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
const root = createRoot(document.getElementById('root')!)
import('./App')
  .then(({ default: App }) =>
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  )
  .catch(() =>
    root.render(
      <main className="shell py-20">
        <h2>Unable to reach the conversion engine</h2>
        <p className="my-4 muted">Check your connection and retry loading the format catalog.</p>
        <button className="primary" onClick={() => location.reload()}>
          Retry
        </button>
      </main>,
    ),
  )
