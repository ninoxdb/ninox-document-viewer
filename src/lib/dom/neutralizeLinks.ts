const SAFE_LINK_PROTOCOLS = ["http:", "https:", "mailto:"];

/**
 * Document hyperlinks are untrusted: renderers copy their targets into `href` unchecked, and the
 * pages live in the host page, so a `javascript:` target would run in the host's origin.
 * Keeps in-document anchors and http(s)/mailto links (opened in a new tab), drops everything else.
 *
 * @param container - Element whose links are checked.
 */
export function neutralizeLinks(container: HTMLElement): void {
  for (const link of container.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = link.getAttribute("href") ?? "";
    if (href.startsWith("#")) continue;
    let protocol = "";
    try {
      protocol = new URL(href, "https://invalid.invalid/").protocol;
    } catch {
      // Unparsable targets are dropped below.
    }
    if (!SAFE_LINK_PROTOCOLS.includes(protocol) || !/^(https?:|mailto:)/i.test(href.trim())) {
      link.removeAttribute("href");
      continue;
    }
    link.target = "_blank";
    link.rel = "noopener noreferrer";
  }
}
