import * as admin from 'firebase-admin'
import type { APIFootballFixture } from './api-football-types'

function asFixture(raw: Record<string, unknown>): APIFootballFixture | null {
  const fixture = raw as unknown as APIFootballFixture
  if (
    !fixture?.fixture?.id ||
    !fixture?.teams?.home ||
    !fixture?.teams?.away ||
    !fixture?.league
  ) {
    return null
  }
  return fixture
}

export async function writeGameweekFixturesAdmin(
  db: admin.firestore.Firestore,
  gameweekId: string,
  fixturePayloads: Array<Record<string, unknown>>,
  addedBy: string
): Promise<number[]> {
  const fixtures = fixturePayloads.map(asFixture).filter((f): f is APIFootballFixture => Boolean(f))
  if (fixtures.length === 0) {
    throw new Error('At least one valid fixture is required')
  }
  if (fixtures.length > 10) {
    throw new Error('Maximum 10 fixtures per round')
  }

  const fixturesRef = db.collection('gameweeks').doc(gameweekId).collection('fixtures')
  const existing = await fixturesRef.get()
  const newIds = new Set(fixtures.map((f) => f.fixture.id))
  const batch = db.batch()
  const now = admin.firestore.Timestamp.now()

  for (const docSnap of existing.docs) {
    const fixtureId = docSnap.data().fixtureId as number
    if (!newIds.has(fixtureId)) {
      batch.delete(docSnap.ref)
    }
  }

  for (const fixture of fixtures) {
    const fixtureId = fixture.fixture.id
    const fixtureData = {
      fixtureId,
      fixture,
      teams: {
        home: {
          id: fixture.teams.home.id,
          name: fixture.teams.home.name,
          logo: fixture.teams.home.logo,
        },
        away: {
          id: fixture.teams.away.id,
          name: fixture.teams.away.name,
          logo: fixture.teams.away.logo,
        },
      },
      league: {
        id: fixture.league.id,
        name: fixture.league.name,
        country: fixture.league.country,
        logo: fixture.league.logo,
      },
      addedBy,
      addedAt: now,
    }
    const ref = fixturesRef.doc(String(fixtureId))
    batch.set(ref, fixtureData)
  }

  await batch.commit()
  return fixtures.map((f) => f.fixture.id)
}