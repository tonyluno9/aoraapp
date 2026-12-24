import type { Category, PlaceKind } from '../types'

const BY_KIND: Partial<Record<PlaceKind, Category>> = { escuela: 'escuela', trabajo: 'trabajo', gimnasio: 'deporte' }

export const inferCategory = (kind: PlaceKind): Category => BY_KIND[kind] ?? 'personal'
