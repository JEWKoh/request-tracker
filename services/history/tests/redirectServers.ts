import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

export type RedirectServers = {
  // Answers every request with 307 and a Location on the target server.
  redirectorUrl: string
  // The requests that the target server received. A redirect that was followed shows up here.
  targetHits: Array<{ method: string | undefined; url: string | undefined; authorization: string | undefined }>
  close(): Promise<void>
}

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)))
}

// Two local servers on free ports: one that redirects, and the one it redirects to.
export async function startRedirectServers(): Promise<RedirectServers> {
  const targetHits: RedirectServers['targetHits'] = []
  const target = createServer((req, res) => {
    targetHits.push({ method: req.method, url: req.url, authorization: req.headers.authorization })
    req.resume()
    res.writeHead(202).end()
  })
  const targetPort = await listen(target)
  const redirector = createServer((req, res) => {
    req.resume()
    res.writeHead(307, { location: `http://127.0.0.1:${targetPort}${req.url ?? '/'}` }).end()
  })
  const redirectorPort = await listen(redirector)

  const stop = (server: Server) =>
    new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections()
    })
  return {
    redirectorUrl: `http://127.0.0.1:${redirectorPort}`,
    targetHits,
    close: async () => {
      await Promise.all([stop(redirector), stop(target)])
    },
  }
}
