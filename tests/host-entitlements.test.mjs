import test from 'node:test'
import assert from 'node:assert/strict'

function isHostPremiumActive(entitlements) {
  if (!entitlements?.hostPremium) return false
  const expires = entitlements.hostPremiumExpiresAt
  if (expires?.toMillis) {
    if (expires.toMillis() <= Date.now()) return false
  }
  return true
}

test('host premium active when flag set', () => {
  assert.equal(isHostPremiumActive({ hostPremium: true }), true)
})

test('host premium inactive when expired', () => {
  assert.equal(
    isHostPremiumActive({
      hostPremium: true,
      hostPremiumExpiresAt: { toMillis: () => Date.now() - 1000 },
    }),
    false
  )
})