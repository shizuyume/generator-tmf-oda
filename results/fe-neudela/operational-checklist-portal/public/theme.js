// Applies the saved / OS theme before first paint (no light flash when dark). Same key and logic
// as readInitialDarkMode in src/App.tsx.
(function () {
  var dark;
  try {
    var saved = localStorage.getItem('operational-checklist-portal:theme');
    if (saved) dark = saved === 'dark';
  } catch (e) {}
  if (dark === undefined) dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  if (dark) document.documentElement.classList.add('dark-theme');
})();
