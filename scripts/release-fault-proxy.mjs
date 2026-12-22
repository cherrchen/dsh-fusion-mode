/**
 * release-fault-proxy — the controlled failure injector.
 *
 * The hardest recovery question of the design is "the server performed
 * the mutation but the response never arrived" — a publish that actually
 * happened yet looks like a network failure to the client. No mock can
 * answer that honestly, because the point is the exact TCP-level timing.
 * This proxy sits between the real client and the real registry as a
 * request-logging HTTP forwarder with one programmable evil trick per
 * rule: forward the request honestly, wait for the upstream response, and
 * then destroy the client connection instead of delivering it. From the
 * server's side the mutation is complete; from the client's side the
 * publish simply vanished — which is precisely the state the bounded
 * read-back classification exists to resolve.
 *
 * @module scripts/release-fault-proxy
 */

import { createServer, request as httpRequest } from 'node:http'

/** Match one rule against a request: method exact, path prefix match. */
export function ruleMatches(rule, method, path) {
  if (rule.method !== undefined && rule.method !== method) return false
  return rule.pathPrefix === undefined || path.startsWith(rule.pathPrefix)
}

/**
 * Start the proxy. `upstream` is the real server's base URL; `rules` are
 * evaluated in order, first match wins:
 *   { action: 'drop-response' } — forward, let upstream answer, destroy
 *   { action: 'drop-request' }  — never forward, destroy immediately
 *   { action: 'pass' }          — explicit pass-through (documentation)
 * Every request is recorded in `log` either way — the mutation accounting
 * of the evidence matrix reads what actually reached the upstream.
 */
export async function startFaultProxy(options) {
  const upstream = new URL(options.upstream)
  const log = []
  const server = createServer((clientRequest, clientResponse) => {
    void (async () => {
      // node guarantees method and url on every valid HTTP request.
      const method = clientRequest.method
      const path = clientRequest.url
      const chunks = []
      for await (const chunk of clientRequest) chunks.push(chunk)
      const body = Buffer.concat(chunks)
      const rule = (options.rules() ?? []).find(candidate => ruleMatches(candidate, method, path))
      const entry = { method, path, rule: rule?.action ?? 'pass', bytes: body.length }
      log.push(entry)
      if (rule?.action === 'drop-request') {
        clientResponse.destroy()
        return
      }
      const forward = httpRequest({
        hostname: upstream.hostname,
        port: upstream.port,
        path,
        method,
        headers: { ...clientRequest.headers, host: upstream.host },
      }, upstreamResponse => {
        const upstreamChunks = []
        upstreamResponse.on('data', chunk => upstreamChunks.push(chunk))
        upstreamResponse.on('end', () => {
          const upstreamBody = Buffer.concat(upstreamChunks)
          entry.upstreamStatus = upstreamResponse.statusCode
          if (rule?.action === 'drop-response') {
            clientResponse.destroy()
            return
          }
          clientResponse.writeHead(upstreamResponse.statusCode, upstreamResponse.headers)
          clientResponse.end(upstreamBody)
        })
      })
      forward.on('error', () => {
        // A client that already hung up makes these writes silent no-ops —
        // there is nothing to guard.
        clientResponse.writeHead(502)
        clientResponse.end('upstream error')
      })
      forward.end(body)
    })()
  })
  await new Promise(resolvePromise => server.listen(0, '127.0.0.1', resolvePromise))
  const address = server.address()
  return {
    base: `http://127.0.0.1:${String(address.port)}`,
    port: address.port,
    log,
    server,
    async stop() {
      await new Promise(resolvePromise => server.close(resolvePromise))
    },
  }
}
