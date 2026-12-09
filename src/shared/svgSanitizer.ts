/**
 * Sanitizes LLM-generated inline SVG markup before rendering in the whiteboard.
 * Strips active scripts, event handlers, external references, and unsafe tags.
 */
export function sanitizeSvgMarkup(raw: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const start = trimmed.search(/<svg\b/i);
  const end = trimmed.toLowerCase().lastIndexOf("</svg>");
  if (start === -1 || end === -1 || end <= start) return null;

  let svg = trimmed.slice(start, end + 6);

  // Strip unsafe element blocks
  const blockedTags = ["script", "iframe", "object", "embed", "foreignObject", "link", "meta", "base"];
  for (const tag of blockedTags) {
    svg = svg.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, "gi"), "");
    svg = svg.replace(new RegExp(`<${tag}\\b[^>]*\\/?>`, "gi"), "");
  }

  // Strip inline event handlers (onclick=, onload=, etc.)
  svg = svg.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");

  // Strip javascript:/vbscript:/data:text/html URLs in href/xlink:href/src
  svg = svg.replace(
    /\s+(?:xlink:)?(?:href|src)\s*=\s*(?:"\s*(?:javascript:|vbscript:|data:text\/html)[^"]*"|'\s*(?:javascript:|vbscript:|data:text\/html)[^']*')/gi,
    ""
  );

  // Ensure root <svg> scales cleanly inside container
  svg = svg.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => {
    const cleaned = attrs
      .replace(/\s+width\s*=\s*(?:"[^"]*"|'[^']*')/gi, "")
      .replace(/\s+height\s*=\s*(?:"[^"]*"|'[^']*')/gi, "");
    return `<svg${cleaned} style="width:100%;height:auto;max-height:380px;display:block">`;
  });

  return svg;
}
