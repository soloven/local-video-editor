/*! coi-serviceworker - Adds COOP/COEP headers on static hosts like GitHub Pages */
if (typeof window === 'undefined') {
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', (event) => {
    event.waitUntil(self.clients.claim());
  });

  self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') {
      return;
    }

    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.status === 0 || response.type === 'opaque') {
            return response;
          }

          const newHeaders = new Headers(response.headers);
          newHeaders.set('Cross-Origin-Embedder-Policy', 'require-corp');
          newHeaders.set('Cross-Origin-Resource-Policy', 'cross-origin');
          newHeaders.set('Cross-Origin-Opener-Policy', 'same-origin');

          return new Response(response.body, {
            status: response.status,
            statusText: response.statusText,
            headers: newHeaders,
          });
        })
        .catch((err) => {
          console.error('[coi-sw] fetch failed:', err);
          return Response.error();
        })
    );
  });
} else {
  (() => {
    const RELOAD_KEY = 'coi-sw-reloaded';

    if (window.crossOriginIsolated) {
      sessionStorage.removeItem(RELOAD_KEY);
      return;
    }

    if (!window.isSecureContext || !('serviceWorker' in navigator)) {
      return;
    }

    const swScriptUrl = document.currentScript?.src || './coi-serviceworker.js';

    const reloadOnce = () => {
      if (sessionStorage.getItem(RELOAD_KEY)) return;
      sessionStorage.setItem(RELOAD_KEY, '1');
      window.location.reload();
    };

    navigator.serviceWorker
      .register(swScriptUrl)
      .then((registration) => {
        if (registration.active && !navigator.serviceWorker.controller) {
          reloadOnce();
          return;
        }

        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'activated' && !window.crossOriginIsolated) {
              reloadOnce();
            }
          });
        });

        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (!window.crossOriginIsolated) {
            reloadOnce();
          }
        });
      })
      .catch((err) => {
        console.warn('[coi-sw] Service Worker registration failed:', err);
      });
  })();
}
