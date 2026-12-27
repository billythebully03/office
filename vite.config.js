import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

function officeApi() {
  const url = pathToFileURL(resolve(process.cwd(), 'api/office.js')).href
  let handler
  const install = (server) => { server.middlewares.use('/api/office', (req, res, next) => { (handler ||= import(url)).then((module) => module.default(req, res)).catch(next) }) }
  return { name: 'office-api', configureServer: install, configurePreviewServer: install }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  for (const [key, value] of Object.entries(env)) if (key.startsWith('OFFICE_') || key.startsWith('GEMINI_') || key.startsWith('SUPABASE_') || key.startsWith('GROQ_') || key.startsWith('TAVILY_') || key === 'GOOGLE_API_KEY') process.env[key] = value
  return {
    plugins: [react(), officeApi()],
    server: { host: '0.0.0.0', allowedHosts: ['.e2b.app'], watch: { ignored: ['**/vite.config.js.timestamp-*'] } },
    preview: { host: '0.0.0.0', allowedHosts: ['.e2b.app'] },
  }
})
