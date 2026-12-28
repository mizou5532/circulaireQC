/** Vrai si l'image est contenue dans l'adresse elle-même : aucun site ne peut la faire disparaître. */
export function isEmbeddedImage(url: string | null | undefined): boolean {
  return Boolean(url?.startsWith("data:image/"));
}

/** « Copier l'image » dans un navigateur donne souvent un bout de page Web : on y prend l'adresse de l'image. */
export function extractImgSrcFromHtml(html: string | null | undefined): string | null {
  const src = html?.match(/<img[^>]+src=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g, "&").trim();
  if (!src || !(isEmbeddedImage(src) || /^https?:\/\//i.test(src))) return null;
  return src.replace(/^http:\/\//i, "https://");
}
