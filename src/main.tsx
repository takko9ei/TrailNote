import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { registerTrailnoteOffline } from './offline'
import './styles.css'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)

void registerTrailnoteOffline()
