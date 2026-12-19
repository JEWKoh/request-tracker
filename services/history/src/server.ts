import { loadConfig } from './config/loadConfig.js'
import { consoleLogger } from './config/logger.js'
import { parseArgs } from './config/parseArgs.js'
import { createApp } from './routes/createApp.js'
import { HttpEventPublisher } from './services/HttpEventPublisher.js'
import { HttpWorkflowDelivery } from './services/HttpWorkflowDelivery.js'

const HOST = '127.0.0.1'
const PORT = 3001

try {
  const config = loadConfig(process.env)
  const dataPaths = parseArgs(process.argv.slice(2))
  const publisher = new HttpEventPublisher(config.realtimeUrl, config.historyToRealtimeToken, fetch, consoleLogger)
  const delivery = new HttpWorkflowDelivery(config.workflowUrl, config.historyToWorkflowToken, fetch)
  const app = await createApp({
    webOrigin: config.webOrigin,
    workflowToHistoryToken: config.workflowToHistoryToken,
    publisher,
    delivery,
    ...dataPaths,
  })
  app.listen(PORT, HOST, () => console.log(`history listening on http://${HOST}:${PORT}`))
} catch (error) {
  console.error('history failed to start:', error instanceof Error ? error.message : error)
  process.exit(1)
}
