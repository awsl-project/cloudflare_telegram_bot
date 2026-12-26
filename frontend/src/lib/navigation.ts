const pagePath = /^\/(overview|bots|reviews|messages|audit|verification|libraries|settings|devices)(\/|$)/;

if (location.pathname === "/" && pagePath.test("/" + location.hash.slice(1))) {
  history.replaceState(null, "", "/" + location.hash.slice(1));
}

export function navigate(path: string) {
  if (path !== location.pathname) history.pushState(null, "", path);
  window.dispatchEvent(new Event("navigate"));
}

export function followLink(event: MouseEvent) {
  if (
    event.defaultPrevented ||
    event.button ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return;
  const link = event.target instanceof Element && event.target.closest<HTMLAnchorElement>("a[href]");
  if (
    !link ||
    link.target ||
    link.hasAttribute("download") ||
    link.origin !== location.origin ||
    !pagePath.test(link.pathname)
  )
    return;
  event.preventDefault();
  navigate(link.pathname);
}
