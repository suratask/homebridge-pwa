import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';

// During `npm run dev`, API and socket traffic is forwarded to your Homebridge UI.
// Point it elsewhere with: HOMEBRIDGE_URL=http://192.168.1.20:8581 npm run dev
const target = process.env.HOMEBRIDGE_URL ?? 'http://localhost:8581';

export default defineConfig({
  plugins: [
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: false, // src/update.ts does it, to offer the new version instead of reloading by itself
      // Cloudflare Access only lets requests through with its sign-in cookie,
      // so the manifest must be fetched with credentials or Add to Home Screen breaks.
      useCredentials: true,
      includeAssets: ['icons/icon.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Homebridge',
        short_name: 'Homebridge',
        description: 'Manage your Homebridge server, accessories, plugins and logs.',
        theme_color: '#000000',
        background_color: '#000000',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        importScripts: ['/push-sw.js'],
        globIgnores: ['push-sw.js'],
        // Cache the app shell only. Live data (/api, /socket.io) always goes to the network.
        // /reauth always goes to the network, so Cloudflare Access can show its sign-in page.
        navigateFallbackDenylist: [/^\/api\//, /^\/app\//, /^\/socket\.io\//, /^\/reauth/, /^\/cdn-cgi\//],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}']
      }
    })
  ],
  server: {
    proxy: {
      '/api': { target, changeOrigin: true },
      '/socket.io': { target, changeOrigin: true, ws: true }
    }
  }
});
