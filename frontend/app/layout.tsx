import type { Metadata } from 'next'
import '@fontsource-variable/inter/index.css'
import '@fontsource-variable/manrope/index.css'
import './styles.css'

export const metadata: Metadata = {
  title: 'Ops Inbox Agent · Wattle & Loom',
  description:
    'An interactive, fictional operations inbox with policy-grounded drafts and human review.',
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
