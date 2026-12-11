import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ThemeProvider } from '@/context/ThemeContext'
import './index.css'
import './tema-claro-contraste.css' // tema claro: textos de color legibles (scripts/generar-tema-claro.mjs)
import { iniciarActualizacionAutomatica } from '@/lib/actualizarApp'

iniciarActualizacionAutomatica()

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </React.StrictMode>,
)
