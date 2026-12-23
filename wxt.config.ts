import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  dev: {
    server: {
      port: 3005,
    },
  },
  manifest: ({ browser }) => {
    // Firefox does not allow "identity" in optional_permissions, so keep it
    // required there. Chrome supports requesting it on demand.
    const isFirefox = browser === 'firefox';
    return {
      name: 'ScreenTrack',
      description: 'Track your browsing time across sites and browsers',
      version: '0.1.0',
      // Minimal required permissions. History import and Google sign-in are
      // requested on demand via optional_permissions where supported.
      permissions: isFirefox
        ? ['tabs', 'idle', 'storage', 'alarms', 'notifications', 'identity']
        : ['tabs', 'idle', 'storage', 'alarms', 'notifications'],
      optional_permissions: isFirefox ? ['history'] : ['history', 'identity'],
      host_permissions: ['<all_urls>'],
      homepage_url: 'https://screentrack-desktop.vercel.app',
      minimum_chrome_version: '102',
      incognito: 'split' as const,
      icons: {
        '16': 'icon/icon-16.png',
        '32': 'icon/icon-32.png',
        '48': 'icon/icon-48.png',
        '128': 'icon/icon-128.png',
      },
    };
  },
});
