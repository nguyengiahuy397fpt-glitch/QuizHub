try {
  if (localStorage.getItem('quiz-hub-theme') === 'light') {
    document.documentElement.dataset.theme = 'light';
  }
} catch {
  // The dark theme in the document also works with browser storage disabled.
}
