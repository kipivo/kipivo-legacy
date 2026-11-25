import { createBrowserHistory } from "@tanstack/react-router";

export function createWebHistory() {
  const history = createBrowserHistory();
  const { push, replace } = history;
  const crossesHomepage = (href: string) =>
    (window.location.pathname === "/") !== (new URL(href, window.location.href).pathname === "/");

  // An analytics script lives for the lifetime of its document.
  history.push = (href, state, options) => {
    if (crossesHomepage(href)) window.location.assign(href);
    else push(href, state, options);
  };
  history.replace = (href, state, options) => {
    if (crossesHomepage(href)) window.location.replace(href);
    else replace(href, state, options);
  };
  return history;
}
