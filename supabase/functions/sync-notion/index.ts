/** Edge Function `sync-notion`: Notion (docs/05 §4). Ver _shared/sync/handler.ts. */
import { notionAdapter } from '../_shared/sync/adapters/notion.ts'
import { serveSync } from '../_shared/sync/handler.ts'

serveSync(notionAdapter)
