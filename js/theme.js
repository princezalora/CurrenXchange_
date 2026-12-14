/* Runs before first paint so the page never flashes the wrong theme. */
(function () {
  let saved = null;
  try { saved = localStorage.getItem('cx:theme'); } catch (e) { /* storage blocked */ }
  const dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.classList.add('js');
})();
