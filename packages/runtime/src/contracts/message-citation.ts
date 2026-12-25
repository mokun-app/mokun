/** A web source cited by a tool result (web_search hit or web_fetch page). */
export interface MessageCitation {
  url: string;
  title?: string;
  publishedAt?: string;
  /** Short excerpt for inline/hover source cards. */
  snippet?: string;
  /**
   * The site's icon as a raster `data:` URL — only on a page the tool loaded,
   * so showing it never needs a request to a site Mokun did not reach.
   */
  favicon?: string;
  /**
   * Label the producing tool printed for this source (`S3`). The answer cites
   * it as `[S3]`; the commit rewrite turns that into the turn-wide `[n]`.
   */
  label?: string;
}
