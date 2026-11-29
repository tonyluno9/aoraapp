/** Edge Function `sync-apple`: Apple Calendar por CalDAV o calendario público (docs/05 §6). Ver _shared/sync/handler.ts. */
import { appleAdapter } from '../_shared/sync/adapters/apple.ts'
import { serveSync } from '../_shared/sync/handler.ts'

serveSync(appleAdapter)
