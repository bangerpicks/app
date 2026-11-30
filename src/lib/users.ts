/**
 * User utility functions for Firestore operations
 */

import {
  doc,
  getDoc,
  getDocFromCache,
  setDoc,
  updateDoc,
  serverTimestamp,
  Timestamp,
  collection,
  query,
  orderBy,
  limit,
  getDocs,
  where,
  writeBatch,
  runTransaction,
} from 'firebase/firestore'
import {
  isPlaceholderDisplayName,
  normalizeDisplayNameKey,
  shouldReserveDisplayNameClaim,
} from './display-name-claim.mjs'
import {
  shouldApplyEnsureUserDisplayNameUpdate,
  shouldSkipEnsureUserProfileWrite,
} from './user-profile-save.mjs'
import { User } from 'firebase/auth'
import { coalesceProfilePhotoUrl } from './profile-photo.mjs'
import { db } from './firebase'
import { RankingEntry } from '@/types/dashboard'
import type { UserEntitlements } from '@/types/entitlements'
import { readWithTimeoutAndRetry, withTimeout } from './firestore-utils'

const USER_PROFILE_READ_TIMEOUT_MS = 12_000
const userDocInflight = new Map<string, Promise<UserDocument | null>>()

function logUserProfileReadError(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  if (/timed out/i.test(message)) {
    console.warn(
      'User profile read timed out; using Auth fallbacks. Check network, ad blockers, or VPN if this persists.'
    )
    return
  }
  console.error('Error loading user profile:', error)
}

async function fetchUserDocumentData(uid: string): Promise<UserDocument | null> {
  const userRef = doc(db, 'users', uid)
  try {
    const cached = await getDocFromCache(userRef)
    if (cached.exists()) {
      return cached.data() as UserDocument
    }
  } catch {
    // not in local cache yet
  }

  const userDoc = await readWithTimeoutAndRetry(() => getDoc(userRef), {
    timeoutMs: USER_PROFILE_READ_TIMEOUT_MS,
    timeoutMessage: 'Failed to load user profile - request timed out',
    maxRetries: 2,
    baseDelayMs: 800,
  })

  return userDoc.exists() ? (userDoc.data() as UserDocument) : null
}

/**
 * Single deduped users/{uid} read for header, onboarding, and display name.
 */
export async function getUserDocumentByUid(uid: string): Promise<UserDocument | null> {
  if (!uid) return null
  return fetchUserDocumentData(uid)
}

export async function loadUserDocument(
  user: User | null | undefined
): Promise<UserDocument | null> {
  if (!user?.uid) {
    return null
  }

  const { uid } = user
  const pending = userDocInflight.get(uid)
  if (pending) {
    return pending
  }

  const request = fetchUserDocumentData(uid)
    .catch((error) => {
      logUserProfileReadError(error)
      return null
    })
    .finally(() => {
      userDocInflight.delete(uid)
    })

  userDocInflight.set(uid, request)
  return request
}

/**
 * User document structure in Firestore
 */
export interface UserDocument {
  uid: string
  displayName: string
  photoURL: string | null
  points: number
  totalPredictions?: number
  correctPredictions?: number
  accuracy?: number
  favoriteTeam?: {
    id: number
    name: string
    logo: string
  } | null
  favoritePlayer?: {
    id: number
    name: string
    photo: string
  } | null
  language?: 'en' | 'es-MX'
  /** When false, Gaffer knowledge copy starts collapsed on match cards */
  gafferKnowledgeOpenOnLoad?: boolean
  /** When false, pre-match market odds bar starts collapsed on match cards */
  gafferPickOpenOnLoad?: boolean
  referralCode?: string
  referralPoints?: number
  // Shop spend counter. Balance = correctPredictions + referralPoints - pointsSpent.
  pointsSpent?: number
  lastShopRedemptionId?: string
  referredBy?: string | null
  hasSeenOnboardingIntro?: boolean
  // Weekly placement counts (1st / 2nd / 3rd in completed gameweeks)
  weekWins1st?: number
  weekWins2nd?: number
  weekWins3rd?: number
  // Most recently completed gameweek in which user placed 1/2/3
  lastWeekPlace?: 1 | 2 | 3 | null
  lastCompletedGameweekId?: string | null
  seasonTitles?: number
  seasonPodiums?: number
  entitlements?: UserEntitlements
  createdAt: Timestamp
  lastUpdated: Timestamp
}

/**
 * Gets the user's display name from Firestore, falling back to Auth displayName or 'Player'
 * 
 * @param user - The Firebase Auth user object
 * @returns Promise<string> - The user's display name
 */
export async function getUserDisplayName(user: User): Promise<string> {
  if (!user?.uid) {
    return user?.displayName || 'Player'
  }

  const data = await loadUserDocument(user)
  return data?.displayName || user.displayName || 'Player'
}

/**
 * Profile image for header / avatar chrome (favorite player redemption photo wins).
 */
export async function getUserHeaderPhotoURL(user: User): Promise<string | null> {
  if (!user?.uid) {
    return user?.photoURL ?? null
  }

  const data = await loadUserDocument(user)
  if (data) {
    return coalesceProfilePhotoUrl(
      data.favoritePlayer?.photo,
      data.photoURL,
      user.photoURL
    )
  }

  return coalesceProfilePhotoUrl(user.photoURL)
}

export class DisplayNameTakenError extends Error {
  constructor() {
    super('Display name is already taken')
    this.name = 'DisplayNameTakenError'
  }
}

export class RegistrationClosedError extends Error {
  constructor() {
    super('REGISTRATION_CLOSED')
    this.name = 'RegistrationClosedError'
  }
}

export function isRegistrationClosedError(error: unknown): boolean {
  return (
    error instanceof RegistrationClosedError ||
    (error instanceof Error && error.name === 'RegistrationClosedError')
  )
}

export type EnsureUserDocumentOptions = {
  /** When false, never overwrites displayName on an existing profile (e.g. pick auto-save). */
  allowRename?: boolean
}

/**
 * Atomically reserve `displayNames/{key}` and release the previous claim owned by the same user.
 * Placeholder names (e.g. Player) never create claims.
 */
export async function syncDisplayNameClaim(
  uid: string,
  displayName: string,
  previousDisplayName?: string | null
): Promise<void> {
  const normalized = normalizeDisplayNameKey(displayName)
  if (!shouldReserveDisplayNameClaim(normalized)) {
    return
  }

  const previousKey = previousDisplayName
    ? normalizeDisplayNameKey(previousDisplayName)
    : ''
  const releasePrevious =
    previousKey && shouldReserveDisplayNameClaim(previousKey) && previousKey !== normalized

  await runTransaction(db, async (transaction) => {
    const claimRef = doc(db, 'displayNames', normalized)
    const claimSnap = await transaction.get(claimRef)
    if (claimSnap.exists()) {
      const owner = claimSnap.data()?.uid as string | undefined
      if (owner && owner !== uid) {
        throw new DisplayNameTakenError()
      }
    } else {
      transaction.set(claimRef, { uid })
    }

    if (releasePrevious) {
      const oldRef = doc(db, 'displayNames', previousKey)
      const oldSnap = await transaction.get(oldRef)
      if (oldSnap.exists() && oldSnap.data()?.uid === uid) {
        transaction.delete(oldRef)
      }
    }
  })
}

/**
 * Updates Firestore displayName and the displayNames claim in one flow.
 */
export async function updateUserDisplayName(
  user: User,
  displayName: string,
  options?: { previousDisplayName?: string | null }
): Promise<void> {
  const trimmed = displayName.trim()
  if (isPlaceholderDisplayName(trimmed)) {
    throw new Error('Choose a display name other than the default placeholder.')
  }

  const previous =
    options?.previousDisplayName ??
    (await loadUserDocument(user))?.displayName ??
    user.displayName ??
  null

  await syncDisplayNameClaim(user.uid, trimmed, previous)

  const userRef = doc(db, 'users', user.uid)
  await setDoc(
    userRef,
    {
      displayName: trimmed,
      lastUpdated: serverTimestamp(),
    },
    { merge: true }
  )
}

/**
 * Checks if a display name is available (not already taken by another user).
 * Performs case-insensitive comparison (e.g., "John" and "john" are considered duplicates).
 * 
 * @param displayName - The display name to check
 * @param excludeUserId - Optional user ID to exclude from the check (for updates)
 * @returns Promise<boolean> - True if available, false if already taken
 */
export async function isDisplayNameAvailable(displayName: string, excludeUserId?: string): Promise<boolean> {
  try {
    if (!displayName || displayName.trim().length === 0) {
      return false
    }

    const normalizedName = normalizeDisplayNameKey(displayName)
    if (isPlaceholderDisplayName(displayName)) {
      return true
    }
    const claimRef = doc(db, 'displayNames', normalizedName)
    const claimSnap = await withTimeout(
      getDoc(claimRef),
      8000,
      'Failed to check display name availability - request timed out'
    )

    if (!claimSnap.exists()) {
      return true
    }

    const ownerUid = claimSnap.data()?.uid as string | undefined
    if (excludeUserId && ownerUid === excludeUserId) {
      return true
    }

    return false
  } catch (error) {
    console.error('Error checking display name availability:', error)
    // On error, return false to be safe (prevent duplicates)
    return false
  }
}

/**
 * Gets the user's points from Firestore, defaulting to 0 if not found
 * 
 * @param user - The Firebase Auth user object
 * @returns Promise<number> - The user's points
 */
export async function getUserPoints(user: User): Promise<number> {
  try {
    if (!user || !user.uid) {
      return 0
    }

    const userRef = doc(db, 'users', user.uid)
    const userDoc = await getDoc(userRef)

    if (userDoc.exists()) {
      const data = userDoc.data() as UserDocument
      return data.points || 0
    }

    // Return 0 if document doesn't exist
    return 0
  } catch (error) {
    console.error('Error fetching user points:', error)
    // Return 0 on error
    return 0
  }
}

/**
 * Generates a unique referral code (6-8 character alphanumeric)
 * 
 * @returns string - A random referral code
 */
function generateReferralCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // Excluding similar-looking characters
  let code = ''
  for (let i = 0; i < 7; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return code
}

/**
 * Gets the user's referral code from Firestore, generating one if it doesn't exist
 * 
 * @param user - The Firebase Auth user object
 * @returns Promise<string> - The user's referral code
 */
export async function getUserReferralCode(user: User): Promise<string> {
  try {
    if (!user || !user.uid) {
      throw new Error('Invalid user object')
    }

    const userRef = doc(db, 'users', user.uid)
    const userDoc = await getDoc(userRef)

    if (!userDoc.exists()) {
      // A referral-code-only merge is a create, which the rules reject.
      // Creating the full profile also assigns a code.
      await ensureUserDocument(user, user.displayName || 'Player')
      const created = await getDoc(userRef)
      const createdCode = (created.data() as UserDocument | undefined)?.referralCode
      if (!createdCode) {
        throw new Error('Failed to create referral code')
      }
      return createdCode
    }

    const data = userDoc.data() as UserDocument
    if (data.referralCode) {
      return data.referralCode
    }

    // Generate a new code and ensure uniqueness
    let code = generateReferralCode()
    let attempts = 0
    const maxAttempts = 10

    while (attempts < maxAttempts) {
      const codeQuery = query(collection(db, 'users'), where('referralCode', '==', code))
      const codeSnapshot = await getDocs(codeQuery)

      if (codeSnapshot.empty) {
        // Code is unique, save it
        await setDoc(userRef, { referralCode: code }, { merge: true })
        return code
      }

      // Code exists, generate a new one
      code = generateReferralCode()
      attempts++
    }

    throw new Error('Failed to generate unique referral code')
  } catch (error) {
    console.error('Error getting/creating referral code:', error)
    throw error
  }
}

/**
 * Gets the user's referral points from Firestore, defaulting to 0 if not found
 * 
 * @param user - The Firebase Auth user object
 * @returns Promise<number> - The user's referral points
 */
export async function getUserReferralPoints(user: User): Promise<number> {
  try {
    if (!user || !user.uid) {
      return 0
    }

    const userRef = doc(db, 'users', user.uid)
    const userDoc = await getDoc(userRef)

    if (userDoc.exists()) {
      const data = userDoc.data() as UserDocument
      return data.referralPoints || 0
    }

    // Return 0 if document doesn't exist
    return 0
  } catch (error) {
    console.error('Error fetching user referral points:', error)
    // Return 0 on error
    return 0
  }
}

/**
 * Gets user data (display name, referral points, correct predictions) from Firestore in a single call.
 * Shop points = correctPredictions + referralPoints (no multiplier/accuracy); balance is this minus redemptions.
 *
 * @param user - The Firebase Auth user object
 * @returns Promise<{ displayName: string; referralPoints: number; correctPredictions: number; pointsSpent: number }> - User data
 */
export async function getUserData(
  user: User
): Promise<{ displayName: string; referralPoints: number; correctPredictions: number; pointsSpent: number }> {
  try {
    if (!user || !user.uid) {
      return {
        displayName: user?.displayName || 'Player',
        referralPoints: 0,
        correctPredictions: 0,
        pointsSpent: 0,
      }
    }

    const userRef = doc(db, 'users', user.uid)
    const userDoc = await getDoc(userRef)

    if (userDoc.exists()) {
      const data = userDoc.data() as UserDocument
      return {
        displayName: data.displayName || user.displayName || 'Player',
        referralPoints: data.referralPoints || 0,
        correctPredictions: data.correctPredictions ?? 0,
        pointsSpent: data.pointsSpent ?? 0,
      }
    }

    // Fallback to Auth data if document doesn't exist
    return {
      displayName: user.displayName || 'Player',
      referralPoints: 0,
      correctPredictions: 0,
      pointsSpent: 0,
    }
  } catch (error) {
    console.error('Error fetching user data:', error)
    // Fallback to Auth data on error
    return {
      displayName: user.displayName || 'Player',
      referralPoints: 0,
      correctPredictions: 0,
      pointsSpent: 0,
    }
  }
}

export { getUserLanguage, updateUserLanguage } from './user-language'

/**
 * Updates the user's favorite player in Firestore
 *
 * @param uid - User ID
 * @param favoritePlayer - Favorite player { id, name, photo } or null to clear
 */
export async function updateUserFavoritePlayer(
  uid: string,
  favoritePlayer: { id: number; name: string; photo: string } | null,
  redemptionId?: string
): Promise<void> {
  try {
    if (!uid) {
      throw new Error('Invalid user ID')
    }

    const userRef = doc(db, 'users', uid)

    // Rules only accept a favorite player alongside that player's redemption.
    if (favoritePlayer) {
      if (!redemptionId) {
        throw new Error('A favorite-player redemption is required')
      }
      const batch = writeBatch(db)
      batch.update(userRef, {
        favoritePlayer,
        favoritePlayerRedemptionId: redemptionId,
        lastUpdated: serverTimestamp() as any,
      })
      batch.update(doc(db, 'redemptions', redemptionId), {
        status: 'fulfilled',
        updatedAt: serverTimestamp(),
        fulfilledAt: serverTimestamp(),
      })
      await batch.commit()
      return
    }

    await updateDoc(userRef, {
      favoritePlayer: null,
      lastUpdated: serverTimestamp() as any,
    })
  } catch (error: any) {
    console.error(`Error updating favorite player for ${uid}:`, error)
    if (error.code === 'permission-denied') {
      throw new Error('Permission denied. Please check your authentication status.')
    }
    if (error.code === 'unauthenticated') {
      throw new Error('User not authenticated. Please log in again.')
    }
    throw error
  }
}

/**
 * Ensures a user document exists in Firestore with the given displayName.
 * Creates a new document if it doesn't exist, or updates the displayName if it does.
 * 
 * @param user - The Firebase Auth user object
 * @param displayName - The user's display name
 * @param referralCode - Optional referral code if user was referred
 * @returns Promise<{ isNewUser: boolean }> - Indicates if the user document was just created
 */
export async function ensureUserDocument(
  user: User,
  displayName: string,
  referralCode?: string | null,
  options?: EnsureUserDocumentOptions
): Promise<{ isNewUser: boolean }> {
  try {
    if (!user || !user.uid) {
      throw new Error('Invalid user object')
    }

    const userRef = doc(db, 'users', user.uid)
    const userDoc = await getDoc(userRef)

    if (!userDoc.exists()) {
      // Generate a unique referral code for the new user
      let code = generateReferralCode()
      let attempts = 0
      const maxAttempts = 10

      while (attempts < maxAttempts) {
        const codeQuery = query(collection(db, 'users'), where('referralCode', '==', code))
        const codeSnapshot = await getDocs(codeQuery)

        if (codeSnapshot.empty) {
          break // Code is unique
        }

        code = generateReferralCode()
        attempts++
      }

      if (attempts >= maxAttempts) {
        code = `REF${Date.now().toString(36).toUpperCase().slice(-7)}`
      }

      // Creating new user document
      const userData: Partial<UserDocument> = {
        uid: user.uid,
        displayName: displayName || 'Player',
        photoURL: user.photoURL || null,
        points: 0,
        pointsSpent: 0,
        referralCode: code,
        referralPoints: 0,
        referredBy: referralCode || null,
        hasSeenOnboardingIntro: false,
        createdAt: serverTimestamp() as any,
        lastUpdated: serverTimestamp() as any,
      }

      await setDoc(userRef, userData)
      try {
        await syncDisplayNameClaim(user.uid, displayName || 'Player')
      } catch (error) {
        if (error instanceof DisplayNameTakenError) {
          console.warn('[users] displayName claim skipped on create', displayName)
        } else {
          throw error
        }
      }
      return { isNewUser: true }
    } else {
      const currentData = userDoc.data()

      if (shouldSkipEnsureUserProfileWrite(currentData, displayName, user.photoURL, options)) {
        return { isNewUser: false }
      }

      const updates: Partial<UserDocument> = {}
      const resolvedDisplayName = displayName || currentData.displayName || 'Player'
      const currentName = (currentData.displayName as string) || 'Player'
      if (
        shouldApplyEnsureUserDisplayNameUpdate(currentName, resolvedDisplayName, options)
      ) {
        updates.displayName = resolvedDisplayName
        await syncDisplayNameClaim(user.uid, resolvedDisplayName, currentName)
      }

      if (user.photoURL !== currentData.photoURL) {
        updates.photoURL = user.photoURL || null
      }

      // Generate referral code if it doesn't exist
      if (!currentData.referralCode) {
        let code = generateReferralCode()
        let attempts = 0
        const maxAttempts = 10

        while (attempts < maxAttempts) {
          const codeQuery = query(collection(db, 'users'), where('referralCode', '==', code))
          const codeSnapshot = await getDocs(codeQuery)

          if (codeSnapshot.empty) {
            updates.referralCode = code
            break
          }

          code = generateReferralCode()
          attempts++
        }
      }

      if (Object.keys(updates).length === 0) {
        return { isNewUser: false }
      }

      updates.lastUpdated = serverTimestamp() as any
      await setDoc(userRef, updates, { merge: true })
      return { isNewUser: false }
    }
  } catch (error: any) {
    console.error(`Error ensuring user document for ${user.uid}:`, error)

    if (error.code === 'permission-denied') {
      const userRef = doc(db, 'users', user.uid)
      const existing = await getDoc(userRef)
      if (!existing.exists()) {
        throw new RegistrationClosedError()
      }
      throw new Error('Permission denied. Please check your authentication status.')
    }
    if (error.code === 'unauthenticated') {
      throw new Error('User not authenticated. Please log in again.')
    }
    if (error.code === 'not-found') {
      throw new Error('Database not found. Please check your configuration.')
    }

    throw error
  }
}

/**
 * Marks the onboarding intro as seen for a user
 * 
 * @param user - The Firebase Auth user object
 * @returns Promise<void>
 */
export async function markOnboardingIntroSeen(user: User): Promise<void> {
  try {
    if (!user || !user.uid) {
      throw new Error('Invalid user object')
    }

    const userRef = doc(db, 'users', user.uid)
    const userDoc = await getDoc(userRef)
    if (!userDoc.exists()) {
      await ensureUserDocument(user, user.displayName || 'Player')
    }

    const updates: Partial<UserDocument> = {
      hasSeenOnboardingIntro: true,
      lastUpdated: serverTimestamp() as any,
    }

    await updateDoc(userRef, updates)
  } catch (error: any) {
    console.error(`Error marking onboarding intro as seen for ${user.uid}:`, error)
    
    // Provide more specific error information
    if (error.code === 'permission-denied') {
      throw new Error('Permission denied. Please check your authentication status.')
    } else if (error.code === 'unauthenticated') {
      throw new Error('User not authenticated. Please log in again.')
    }
    
    throw error
  }
}

/**
 * Gets whether the user has seen the onboarding intro
 * 
 * @param user - The Firebase Auth user object
 * @returns Promise<boolean> - True if user has seen onboarding, false otherwise
 */
export async function hasSeenOnboardingIntro(user: User): Promise<boolean> {
  if (!user?.uid) {
    return false
  }

  const data = await loadUserDocument(user)
  return data?.hasSeenOnboardingIntro === true
}

/**
 * Computes all-time display score: points + (accuracy × 0.5).
 * Accuracy is 0–100 (percentage).
 */
export function computeAllTimeScore(points: number, accuracy: number): number {
  return points + (accuracy * 0.5)
}

/**
 * Gets all-time rankings from Firestore, ordered by points descending.
 * Computes allTimeScore = points + (accuracy × 0.5), sorts by allTimeScore desc,
 * and assigns ranks with tie handling (same allTimeScore → same rank).
 *
 * @param currentUser - Optional Firebase Auth user object to mark current user in results
 * @param limitCount - Maximum number of users to return (default: 100)
 * @returns Promise<RankingEntry[]> - Array of ranking entries sorted by allTimeScore
 */
export async function getAllTimeRankings(
  currentUser: User | null = null,
  limitCount: number = 100
): Promise<RankingEntry[]> {
  try {
    const usersRef = collection(db, 'users')
    const q = query(usersRef, orderBy('points', 'desc'), limit(limitCount))
    const querySnapshot = await withTimeout(
      getDocs(q),
      10000,
      'Failed to load all-time rankings - request timed out'
    )

    if (querySnapshot.empty) {
      return []
    }

    const rankings: RankingEntry[] = []

    querySnapshot.forEach((docSnap) => {
      const data = docSnap.data() as UserDocument
      const userId = docSnap.id
      const points = data.points || 0

      // Calculate accuracy if we have the data
      let accuracy = data.accuracy || 0
      if (!accuracy && data.totalPredictions && data.totalPredictions > 0 && data.correctPredictions !== undefined) {
        accuracy = (data.correctPredictions / data.totalPredictions) * 100
      }
      const accuracyRounded = Math.round(accuracy * 10) / 10
      const allTimeScore = computeAllTimeScore(points, accuracy)

      const photoURL = data.favoritePlayer?.photo || data.photoURL || null

      const entry: RankingEntry = {
        userId,
        displayName: data.displayName || 'Player',
        points,
        rank: 0, // Assigned after sort
        photoURL,
        totalPredictions: data.totalPredictions || 0,
        correctPredictions: data.correctPredictions || 0,
        accuracy: accuracyRounded,
        allTimeScore,
        lastWeekPlace: data.lastWeekPlace ?? null,
        lastCompletedGameweekId: data.lastCompletedGameweekId ?? null,
        isCurrentUser: currentUser ? userId === currentUser.uid : false,
      }

      rankings.push(entry)
    })

    // Sort by allTimeScore descending
    rankings.sort((a, b) => (b.allTimeScore ?? b.points) - (a.allTimeScore ?? a.points))

    // Assign ranks with tie handling (same allTimeScore → same rank)
    let currentRank = 1
    let previousScore: number | null = null
    let usersAtCurrentRank = 0

    rankings.forEach((entry) => {
      const score = entry.allTimeScore ?? entry.points
      if (previousScore === null) {
        currentRank = 1
        usersAtCurrentRank = 1
      } else if (score < previousScore) {
        currentRank += usersAtCurrentRank
        usersAtCurrentRank = 1
      } else {
        usersAtCurrentRank++
      }
      entry.rank = currentRank
      previousScore = score
    })

    return rankings
  } catch (error) {
    console.error('Error fetching all-time rankings:', error)
    return []
  }
}
