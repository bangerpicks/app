/**
 * Lifecycle helper for invisible Firebase Phone Auth RecaptchaVerifier instances.
 * Keep in sync with src/lib/phone-recaptcha.ts.
 *
 * Manages an imperative off-screen container attached to `document.body` outside React's
 * VDOM so conditional renders (such as switching to the SMS code step or closing the sign-in
 * modal) never detach the container while `recaptcha__en.js` still holds references to it.
 */

export const RECAPTCHA_CLEANUP_DELAY_MS = 1500

/**
 * @typedef {{
 *   render: () => Promise<number>,
 *   clear: () => void,
 * }} VerifierLike
 */

/**
 * @param {{
 *   createVerifier: (container: HTMLElement, parameters: Record<string, unknown>) => VerifierLike,
 *   onExpired?: () => void,
 *   doc?: Document | null,
 *   host?: HTMLElement | null,
 *   getGrecaptcha?: () => { reset?: (widgetId?: number) => void } | undefined,
 *   cleanupDelayMs?: number,
 *   scheduleTimeout?: typeof setTimeout,
 *   cancelTimeout?: typeof clearTimeout,
 * }} options
 */
export function createInvisibleRecaptchaSession({
  createVerifier,
  onExpired,
  doc = typeof document !== 'undefined' ? document : null,
  host = doc?.body ?? null,
  getGrecaptcha = () =>
    typeof window !== 'undefined' ? window.grecaptcha : undefined,
  cleanupDelayMs = RECAPTCHA_CLEANUP_DELAY_MS,
  scheduleTimeout = setTimeout,
}) {
  if (!doc || !host) {
    throw new Error('reCAPTCHA container host is unavailable')
  }

  const container = doc.createElement('div')
  container.setAttribute('aria-hidden', 'true')
  container.setAttribute('data-recaptcha-host', 'phone-auth')
  container.style.position = 'fixed'
  container.style.top = '-9999px'
  container.style.left = '-9999px'
  container.style.visibility = 'hidden'
  container.style.pointerEvents = 'none'
  host.appendChild(container)

  let disposed = false
  let cleanupStarted = false
  let widgetId = null
  let renderPromise = null

  const removeContainer = () => {
    if (container.parentNode) {
      container.parentNode.removeChild(container)
    }
  }

  let verifier
  try {
    verifier = createVerifier(container, {
      size: 'invisible',
      callback: () => {},
      'expired-callback': () => {
        if (!disposed && typeof onExpired === 'function') {
          onExpired()
        }
      },
    })
  } catch (err) {
    removeContainer()
    throw err
  }

  const finalizeCleanup = (resolvedWidgetId) => {
    if (resolvedWidgetId !== null && resolvedWidgetId !== undefined) {
      try {
        const grecaptcha = getGrecaptcha()
        if (typeof grecaptcha?.reset === 'function') {
          grecaptcha.reset(resolvedWidgetId)
        }
      } catch {
        // Ignore reCAPTCHA reset failures during teardown.
      }
    }

    try {
      verifier.clear()
    } catch {
      // Ignore Firebase clear() failures if already destroyed.
    }

    if (cleanupDelayMs <= 0) {
      removeContainer()
    } else {
      scheduleTimeout(removeContainer, cleanupDelayMs)
    }
  }

  return {
    verifier,
    container,
    isDisposed: () => disposed,
    render: () => {
      if (disposed) {
        return Promise.reject(new Error('reCAPTCHA session disposed'))
      }
      if (!renderPromise) {
        try {
          renderPromise = Promise.resolve(verifier.render()).then((id) => {
            widgetId = id
            return id
          })
        } catch (err) {
          renderPromise = Promise.reject(err)
        }
      }
      return renderPromise
    },
    dispose: () => {
      if (cleanupStarted) return
      cleanupStarted = true
      disposed = true

      if (widgetId !== null || !renderPromise) {
        finalizeCleanup(widgetId)
        return
      }

      // Wait for an in-flight render() to settle while `container` stays attached to the DOM,
      // preventing `recaptcha__en.js` from rendering into or styling a detached node.
      renderPromise.then(
        (id) => finalizeCleanup(id),
        () => finalizeCleanup(null)
      )
    },
  }
}
