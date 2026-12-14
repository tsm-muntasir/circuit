// Runs before React. Mirrors resolveTheme() in src/utils/theme.ts.
// Reads the preference saved by the Zustand persist store under "eee-theme".
(function () {
  try {
    var saved = JSON.parse(localStorage.getItem('eee-theme') || '{}');
    var preference = (saved.state && saved.state.preference) || 'system';
    var dark =
      preference === 'dark' ||
      (preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.setAttribute('data-bs-theme', dark ? 'dark' : 'light');
  } catch (e) {
    /* keep the default light theme */
  }
})();
