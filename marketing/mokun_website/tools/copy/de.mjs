// German words for the header and footer of the German legal pages (the German texts are the
// binding ones). The landing page itself is English only for now; its copy is en.mjs.
const links = [
  ["#modes", "Produkt"],
  ["#tuned", "Lokale Modelle"],
  ["#features", "Funktionen"],
  ["#faq", "FAQ"],
  ["roadmap.html", "Roadmap"]
];

export default {
  lang: "de",
  nav: {
    skip: "Zum Inhalt springen",
    home: "Mokun Startseite",
    label: "Hauptnavigation",
    links,
    otherLanguage: "English",
    theme: "Dunkles Design",
    menu: "Menü",
    download: "Download"
  },
  footer: {
    tagline: "Ein Open-Source-KI-Arbeitsplatz, gebaut für lokale Modelle.",
    product: "Produkt",
    links: [...links, ["#download", "Download"]],
    openSource: "Open Source",
    legal: "Rechtliches",
    license: "Lizenz Apache 2.0",
    build: "Selbst bauen",
    contact: "Kontakt",
    fine: "© 2026 Mokun · Open Source unter Apache 2.0"
  }
};
