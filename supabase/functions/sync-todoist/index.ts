/** Edge Function `sync-todoist`: Todoist (docs/05 §5). Ver _shared/sync/handler.ts. */
import { todoistAdapter } from '../_shared/sync/adapters/todoist.ts'
import { serveSync } from '../_shared/sync/handler.ts'

serveSync(todoistAdapter)
