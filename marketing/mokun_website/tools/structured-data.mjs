// Structured data (schema.org JSON-LD) for the landing pages: who makes Mokun, the site, the app
// and the page's questions, as one @graph. Search engines and AI answer engines read this to
// name, describe and cite the app; every value is a fact the page itself states.
import { REPO, SITE_URL } from "./legal-pages.mjs";

const strip = (html) =>
  html
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * @param {{ lang: string, url: string, description: string,
 *   features?: string[], faq?: [string, string][] }} page
 * @returns {string} a ready `<script type="application/ld+json">` element
 */
export function structuredData({ lang, url, description, features = [], faq = [] }) {
  const org = `${SITE_URL}#organization`;
  const app = `${SITE_URL}#app`;
  const graph = [
    {
      "@type": "Organization",
      "@id": org,
      name: "Mokun",
      url: SITE_URL,
      logo: `${SITE_URL}assets/img/apple-touch-icon.png`,
      email: "hello@mokun.app",
      founder: { "@type": "Person", name: "Nikias Herzhauser" },
      sameAs: [`https://github.com/${REPO}`]
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}#website`,
      name: "Mokun",
      url: SITE_URL,
      publisher: { "@id": org },
      inLanguage: ["en", "de"]
    },
    {
      "@type": "SoftwareApplication",
      "@id": app,
      name: "Mokun",
      url,
      description,
      applicationCategory: "DeveloperApplication",
      applicationSubCategory: "AI agent",
      operatingSystem: "macOS 26 (Apple silicon), Windows 10 and 11 (x64, ARM), Linux (x64, ARM)",
      softwareRequirements:
        "About 4 GB of disk space; a local model server such as LM Studio, Ollama or llama.cpp, or a cloud model provider",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      license: "https://www.apache.org/licenses/LICENSE-2.0",
      downloadUrl: `https://github.com/${REPO}/releases/latest`,
      codeRepository: `https://github.com/${REPO}`,
      screenshot: `${SITE_URL}assets/img/og.png`,
      image: `${SITE_URL}assets/img/og.png`,
      publisher: { "@id": org },
      inLanguage: lang,
      ...(features.length ? { featureList: features } : {})
    }
  ];
  if (faq.length) {
    graph.push({
      "@type": "FAQPage",
      "@id": `${url}#faq`,
      inLanguage: lang,
      about: { "@id": app },
      mainEntity: faq.map(([q, a]) => ({
        "@type": "Question",
        name: strip(q),
        acceptedAnswer: { "@type": "Answer", text: strip(a) }
      }))
    });
  }
  const json = JSON.stringify({ "@context": "https://schema.org", "@graph": graph });
  // A "<" inside the JSON could close the script element early.
  return `<script type="application/ld+json">${json.replace(/</g, "\\u003c")}</script>`;
}
