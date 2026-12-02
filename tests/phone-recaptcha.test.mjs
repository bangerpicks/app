import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createInvisibleRecaptchaSession } from '../src/lib/phone-recaptcha.mjs'

function createFakeDom() {
  const host = {
    children: [],
    appendChild(node) {
      node.parentNode = host
      host.children.push(node)
      return node
    },
    removeChild(node) {
      const idx = host.children.indexOf(node)
      if (idx !== -1) {
        host.children.splice(idx, 1)
      }
      node.parentNode = null
      return node
    },
  }

  const doc = {
    body: host,
    createElement() {
      const attrs = {}
      return {
        attrs,
        style: {},
        parentNode: null,
        setAttribute(key, value) {
          attrs[key] = value
        },
      }
    },
  }

  return { doc, host }
}

describe('phone-recaptcha', () => {
  it('resets grecaptcha, clears verifier, and keeps container attached during grace delay', async () => {
    const { doc, host } = createFakeDom()
    const events = []
    const scheduled = []

    const session = createInvisibleRecaptchaSession({
      doc,
      host,
      getGrecaptcha: () => ({
        reset(id) {
          events.push(`reset:${id}:connected=${session.container.parentNode === host}`)
        },
      }),
      cleanupDelayMs: 1500,
      scheduleTimeout: (fn, delay) => {
        scheduled.push({ fn, delay })
        return 1
      },
      createVerifier: () => ({
        render: async () => 42,
        clear: () => {
          events.push(`clear:connected=${session.container.parentNode === host}`)
        },
      }),
    })

    assert.equal(host.children.length, 1)
    assert.equal(session.container.style.visibility, 'hidden')

    const widgetId = await session.render()
    assert.equal(widgetId, 42)

    session.dispose()
    session.dispose() // idempotent

    assert.deepEqual(events, ['reset:42:connected=true', 'clear:connected=true'])
    assert.equal(host.children.length, 1)
    assert.equal(scheduled.length, 1)
    assert.equal(scheduled[0].delay, 1500)

    scheduled[0].fn()
    assert.equal(host.children.length, 0)
  })

  it('keeps container attached until an in-flight render() settles before disposing', async () => {
    const { doc, host } = createFakeDom()
    const events = []
    let resolveRender
    let capturedContainer

    const session = createInvisibleRecaptchaSession({
      doc,
      host,
      cleanupDelayMs: 0,
      getGrecaptcha: () => ({
        reset(id) {
          events.push(`reset:${id}:connected=${capturedContainer.parentNode === host}`)
        },
      }),
      createVerifier: (container) => {
        capturedContainer = container
        return {
          render: () =>
            new Promise((resolve) => {
              resolveRender = resolve
            }),
          clear: () => {
            events.push(`clear:connected=${capturedContainer.parentNode === host}`)
          },
        }
      },
    })

    const renderPromise = session.render()
    session.dispose()

    // Must still be attached while render() has not yet settled.
    assert.equal(host.children.length, 1)
    assert.deepEqual(events, [])

    resolveRender(7)
    await renderPromise
    await Promise.resolve()

    assert.deepEqual(events, ['reset:7:connected=true', 'clear:connected=true'])
    assert.equal(host.children.length, 0)
  })

  it('ignores expired-callback after dispose()', () => {
    const { doc, host } = createFakeDom()
    let expiredCalls = 0
    let triggerExpired

    const session = createInvisibleRecaptchaSession({
      doc,
      host,
      cleanupDelayMs: 0,
      onExpired: () => {
        expiredCalls += 1
      },
      createVerifier: (_container, params) => {
        triggerExpired = params['expired-callback']
        return {
          render: async () => 1,
          clear: () => {},
        }
      },
    })

    triggerExpired()
    assert.equal(expiredCalls, 1)

    session.dispose()
    triggerExpired()
    assert.equal(expiredCalls, 1)
  })

  it('removes container if createVerifier throws', () => {
    const { doc, host } = createFakeDom()

    assert.throws(
      () =>
        createInvisibleRecaptchaSession({
          doc,
          host,
          createVerifier: () => {
            throw new Error('boom')
          },
        }),
      /boom/
    )

    assert.equal(host.children.length, 0)
  })
})
