import { loadConfig } from './config/loadConfig.js'
import { createApp } from './routes/createApp.js'

const HOST = '127.0.0.1'
const PORT = 3001

try {
  const config = loadConfig(process.env)
  const app = await createApp({ webOrigin: config.webOrigin })
  app.listen(PORT, HOST, () => console.log(`history listening on http://${HOST}:${PORT}`))
} catch (error) {
  console.error('history failed to start:', error instanceof Error ? error.message : error)
  process.exit(1)
}
