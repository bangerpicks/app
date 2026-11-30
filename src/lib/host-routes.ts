export const HOST_HOME_PATH = '/host/' as const
export const HOST_MANAGE_PATH = '/host/manage/' as const
export const HOST_ROUND_NEW_PATH = '/host/rounds/new/' as const
export const HOST_ROUND_EDIT_PATH = '/host/rounds/edit/' as const

export function hostManageHref(competitionId: string): string {
  const qs = new URLSearchParams({ competitionId })
  return `${HOST_MANAGE_PATH}?${qs}`
}

export function hostRoundNewHref(competitionId: string): string {
  const qs = new URLSearchParams({ competitionId })
  return `${HOST_ROUND_NEW_PATH}?${qs}`
}

export function hostRoundEditHref(competitionId: string, gameweekId: string): string {
  const qs = new URLSearchParams({ competitionId, gameweekId })
  return `${HOST_ROUND_EDIT_PATH}?${qs}`
}