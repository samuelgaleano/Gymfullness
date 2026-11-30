/* Apply the saved theme before first paint (no flash). The app mirrors settings.theme into this
   synchronous key because the real state lives in IndexedDB. Failures are harmless. */
try {
  var t = localStorage.getItem('gf:theme')
  if (t === 'auto' || t === 'dark' || t === 'light') document.documentElement.setAttribute('data-theme', t)
} catch (e) {}
