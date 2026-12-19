import type { CapacitorConfig } from '@capacitor/cli'
// CAP_HOSTNAME: a hostname under the same domain as your API (e.g. app.yourdomain.com) so the login cookie is first-party.
const config: CapacitorConfig = {
  appId: 'com.messmate.app', appName: 'MessMate', webDir: 'dist',
  server: { hostname: process.env.CAP_HOSTNAME ?? 'localhost', androidScheme: 'https' },
}
export default config
