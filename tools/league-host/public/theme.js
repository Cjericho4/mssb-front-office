// Dark unless the visitor chose light before. Runs before the page is drawn.
try {
  if (localStorage.getItem("theme")==="light") document.documentElement.dataset.theme="light";
} catch { /* Storage can be switched off. Then the page stays dark. */ }
