/** Edge Function `sync-classroom`: Google Classroom, solo lectura (docs/05 §2.3). Ver _shared/sync/handler.ts. */
import { classroomAdapter } from '../_shared/sync/adapters/classroom.ts'
import { serveSync } from '../_shared/sync/handler.ts'

serveSync(classroomAdapter)
