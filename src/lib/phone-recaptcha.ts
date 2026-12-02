import type { RecaptchaParameters, RecaptchaVerifier } from 'firebase/auth'
import {
  createInvisibleRecaptchaSession as createInvisibleRecaptchaSessionMjs,
  RECAPTCHA_CLEANUP_DELAY_MS,
} from '@/lib/phone-recaptcha.mjs'

export { RECAPTCHA_CLEANUP_DELAY_MS }

export interface InvisibleRecaptchaSession {
  verifier: RecaptchaVerifier
  container: HTMLElement
  isDisposed: () => boolean
  render: () => Promise<number>
  dispose: () => void
}

export interface CreateInvisibleRecaptchaSessionOptions {
  createVerifier: (
    container: HTMLElement,
    parameters: RecaptchaParameters
  ) => RecaptchaVerifier
  onExpired?: () => void
}

export function createInvisibleRecaptchaSession(
  options: CreateInvisibleRecaptchaSessionOptions
): InvisibleRecaptchaSession {
  return createInvisibleRecaptchaSessionMjs(
    options as unknown as Parameters<typeof createInvisibleRecaptchaSessionMjs>[0]
  ) as unknown as InvisibleRecaptchaSession
}
