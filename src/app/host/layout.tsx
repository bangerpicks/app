import type { Metadata } from 'next'
import { pageMetadata } from '@/lib/page-metadata'

export const metadata: Metadata = pageMetadata(
  '/host/',
  'Host | Banger Picks',
  'Create and manage your competitions'
)

export default function HostLayout({ children }: { children: React.ReactNode }) {
  return children
}