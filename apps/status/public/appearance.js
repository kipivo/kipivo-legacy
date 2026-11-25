// Match the shared ThemeProvider before the first paint.
(() => {
  let theme;
  try {
    theme = localStorage.getItem("kipivo-theme");
  } catch {
    // The system preference is still available when storage is disabled.
  }
  const dark =
    theme === "dark" || (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.classList.add("theme-ready");
})();
