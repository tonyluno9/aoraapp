import { useEffect, useState } from 'react'
import { subscribeSpeaking } from './speechLevel'

/** true mientras AORA está hablando (grabación o voz generada). */
export function useSpeaking(): boolean {
  const [speaking, setSpeaking] = useState(false)
  useEffect(() => subscribeSpeaking(setSpeaking), [])
  return speaking
}
