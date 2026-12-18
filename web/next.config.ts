import type { NextConfig } from 'next'

const isDemo = process.env.NEXT_PUBLIC_DEMO === 'true'

const config: NextConfig = {
  // Every build is a static export, so web can be hosted as plain files.
  output: 'export',
  // GitHub Pages serves the demo at /request-tracker/. Other builds are served from the root.
  basePath: isDemo ? '/request-tracker' : undefined,
}

export default config
