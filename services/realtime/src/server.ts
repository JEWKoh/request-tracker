import { loadConfig } from './config/loadConfig.js'
import { consoleLogger } from './config/logger.js'
import { createRealtimeServer } from './routes/createRealtimeServer.js'

const HOST = '127.0.0.1'
const PORT = 3002

function fail(error: unknown): never {
  console.error('realtime failed to start:', error instanceof Error ? error.message : error)
  process.exit(1)
}

try {
  const config = loadConfig(process.env)
  const server = createRealtimeServer({ webOrigin: config.webOrigin, token: config.token, logger: consoleLogger })
  server.on('error', fail)
  server.listen(PORT, HOST, () => console.log(`realtime listening on http://${HOST}:${PORT}`))
} catch (error) {
  fail(error)
}
