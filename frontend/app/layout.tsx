import type { Metadata } from 'next'
import localFont from 'next/font/local'
import './styles.css'

const display = localFont({
  src: '../node_modules/@fontsource-variable/newsreader/files/newsreader-latin-standard-normal.woff2',
  weight: '200 800',
  variable: '--font-display',
  adjustFontFallback: 'Times New Roman',
})
const sans = localFont({
  src: '../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--font-sans',
})

export const metadata: Metadata = {
  title: 'Ops Inbox Agent · Wattle & Loom',
  description:
    'An interactive, fictional operations inbox with policy-grounded drafts and human review.',
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={display.variable + ' ' + sans.variable}>
      <body>{children}</body>
    </html>
  )
}
