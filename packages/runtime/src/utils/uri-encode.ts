/** Everything outside RFC 3986 unreserved is percent-encoded (UTF-8); a lone surrogate becomes U+FFFD. */
export function encodeUriValue(value: string): string {
  return encodeURIComponent(value.replace(/\p{Surrogate}/gu, "�")).replace(
    /[!'()*]/gu,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
}
