/* Apply the saved theme before first paint (no light flash for dark users). Failures are harmless. */
try {
  var t = JSON.parse(localStorage.getItem('gymfullness:v1') || '{}').state.settings.theme
  if (t === 'auto' || t === 'dark' || t === 'light') document.documentElement.setAttribute('data-theme', t)
} catch (e) {}
