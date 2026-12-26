/**
 * KFW Data Studio — Host entry.
 *
 * Registers the owner-only RPC channel, owns workspace state and exposes the
 * Data Studio operations to the DSH chat through agent tools.
 */

import { StudioService } from './src/host/studio-service.js'
import { registerStudioTools } from './src/host/tools.js'

export const inject = ['connection', 'sessions', 'workingDirectory', 'sessionController', 'tools', 'workspaceRegistry']

const CHANNEL = '/dsh-data-studio'

function publicError(error) {
  const kind = String(error?.kind ?? 'error')
  return {
    code: `kds/${kind}`,
    message: String(error?.message ?? error ?? 'Data Studio operation failed').slice(0, 4000),
    details: { kind },
  }
}

export function apply(ctx, config = {}) {
  const service = new StudioService(ctx, config ?? {})
  ctx.effect(() => () => service.dispose(), 'dsh-data-studio: dispose service')

  ctx.connection.rpc.handle(CHANNEL, async (endpoint, payload, signal, peer) => {
    if (peer?.principal?.kind !== 'owner') {
      return { ok: false, error: { code: 'kds/forbidden', message: 'Only the local workspace owner may use Data Studio.', details: {} } }
    }
    if (config?.enabled === false) {
      return { ok: false, error: { code: 'kds/disabled', message: 'Data Studio is disabled in this profile.', details: {} } }
    }
    try {
      if (endpoint === 'bootstrap') {
        return { ok: true, value: await service.bootstrap(payload?.sessionId) }
      }
      if (endpoint === 'revision') {
        return { ok: true, value: await service.revision(payload?.sessionId) }
      }
      if (endpoint === 'workspaces') {
        return { ok: true, value: await service.listWorkspaces() }
      }
      if (endpoint === 'invoke') {
        return { ok: true, value: await service.invoke(payload?.sessionId, payload?.operation, payload?.args ?? {}, signal) }
      }
      return { ok: false, error: { code: 'kds/not-found', message: `Unknown Data Studio endpoint: ${endpoint}`, details: {} } }
    } catch (error) {
      return { ok: false, error: publicError(error) }
    }
  })

  try {
    registerStudioTools(ctx, service)
  } catch (error) {
    // A failure to register tools must never take down the Data Studio page.
    ctx.logger?.warn?.(`[dsh-data-studio] tool registration failed: ${String(error?.message ?? error)}`)
  }
}
