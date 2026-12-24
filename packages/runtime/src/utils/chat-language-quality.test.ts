import { describe, expect, it } from "vitest";
import { detectTextLanguage } from "./chat-language-quality.js";

describe("detectTextLanguage", () => {
  it.each([
    ["Ventes du trimestre et chiffre d'affaires par région", "fr"],
    ["Ventas por región y ingresos del trimestre", "es"],
    ["Vendite per regione e fatturato del trimestre", "it"],
    ["Vendas por região e receita do trimestre", "pt"],
    ["Verkoop per regio en omzet van het kwartaal", "nl"],
    ["Sprzedaż według regionu i przychody za kwartał", "pl"],
    ["Försäljning per region och intäkter för kvartalet", "sv"],
    ["Çeyrek için bölgelere göre satışlar ve gelir", "tr"],
    ["Tržby podle regionu za čtvrtletí", "cs"],
    ["Doanh thu theo khu vực của quý", "vi"],
    ["Umsatz nach Region für das Quartal", "de"],
    ["Revenue by region for the quarter", "en"],
    ["四半期の地域別売上", "ja"],
    ["季度各地区销售额", "zh"],
    ["분기별 지역 매출", "ko"],
    ["المبيعات حسب المنطقة", "ar"],
    ["فروش ماهانه بر اساس منطقه و کانال", "fa"],
    ["מכירות לפי אזור", "he"],
    ["Продажи по регионам за квартал", "ru"],
    ["Продажі за регіонами", "uk"],
    ["Πωλήσεις ανά περιοχή", "el"],
    ["ยอดขายตามภูมิภาค", "th"],
    ["क्षेत्र के अनुसार बिक्री", "hi"]
  ])("%s → %s", (text, language) => {
    expect(detectTextLanguage(text)).toBe(language);
  });

  it.each([
    ["Zeig mir meine drei Zahlen von heute als kleines Dashboard", "de"],
    ["Montre-moi mes trois chiffres de ce jour dans un petit tableau de bord", "fr"],
    ["Muéstrame mis tres números de hoy en un panel pequeño", "es"],
    ["Mostrami i miei tre numeri di oggi in una piccola dashboard", "it"],
    ["Laat mij mijn drie cijfers van vandaag zien in een klein dashboard", "nl"],
    ["Show me my three numbers from today as a small dashboard", "en"]
  ])("reads a short request the same way in every language: %s → %s", (text, language) => {
    expect(detectTextLanguage(text)).toBe(language);
  });

  it("gives no language a private fallback for bare nouns", () => {
    expect(detectTextLanguage("Umsatz Aufträge Kunde")).toBeUndefined();
    expect(detectTextLanguage("Försäljning Kund Order")).toBeUndefined();
  });

  it("stays undetermined on names and numbers", () => {
    expect(detectTextLanguage("Wetter Heidelberg")).toBeUndefined();
    expect(detectTextLanguage("Q3 2026")).toBeUndefined();
  });
});
