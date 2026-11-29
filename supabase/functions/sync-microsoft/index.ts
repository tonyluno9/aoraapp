/** Edge Function `sync-microsoft`: Outlook / Microsoft 365 (docs/05 §3). Ver _shared/sync/handler.ts. */
import { microsoftAdapter } from '../_shared/sync/adapters/microsoft.ts'
import { serveSync } from '../_shared/sync/handler.ts'

serveSync(microsoftAdapter)
