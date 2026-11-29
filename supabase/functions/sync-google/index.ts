/** Edge Function `sync-google`: Google Calendar (docs/05 §2.2). Ver _shared/sync/handler.ts. */
import { googleCalendarAdapter } from '../_shared/sync/adapters/google.ts'
import { serveSync } from '../_shared/sync/handler.ts'

serveSync(googleCalendarAdapter)
