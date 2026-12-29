/**
 * The user-visible words of the Design tab's requests (`design-requests.ts`):
 * the sentence a preview-bar action sends into the chat, and the button label
 * of a design system's specimen card (`design-catalog-preview.ts`). Output
 * chrome only — nothing here decides anything. The model-facing reference
 * that rides with a request stays English.
 */

import { detectTextLanguage } from "../utils/chat-language-quality.js";
import { languageTableKey } from "../utils/language-tags.js";

export interface DesignStrings {
  improve: string;
  blend: string;
  /** The button on a design system's specimen card. */
  specimenButton: string;
  /** The sentence of an update of pages to a design system's changed styles. */
  restyle: string;
  /** The sentence of a second version, one per thing it differs in. */
  variantLayout: string;
  variantColors: string;
  variantType: string;
  variantFree: string;
}

/** Columns follow `DesignStrings` in declaration order, one "|"-separated row per language. */
const ROWS: Record<string, string> = {
  en: "Improve this design: find what holds it back most and fix it.|Combine these two designs into a new variant that keeps the best of both.|Get started|Update my pages to the design's changed styles.|Make a second version of this design with a clearly different layout.|Make a second version of this design with clearly different colors.|Make a second version of this design with clearly different typography.|Make a second version of this design that looks clearly different.",
  de: "Verbessere dieses Design: Finde die größte Schwachstelle und behebe sie.|Kombiniere diese beiden Designs zu einer neuen Variante, die das Beste aus beiden vereint.|Loslegen|Passe meine Seiten an die geänderten Stile des Designs an.|Erstelle eine zweite Version dieses Designs mit deutlich anderem Aufbau.|Erstelle eine zweite Version dieses Designs mit deutlich anderen Farben.|Erstelle eine zweite Version dieses Designs mit deutlich anderer Schrift.|Erstelle eine zweite Version dieses Designs, die deutlich anders aussieht.",
  fr: "Améliorez ce design\u00a0: trouvez ce qui le freine le plus et corrigez-le.|Fusionnez ces deux designs en une nouvelle variante qui garde le meilleur des deux.|Commencer|Adaptez mes pages aux styles modifiés du design.|Créez une deuxième version de ce design avec une mise en page nettement différente.|Créez une deuxième version de ce design avec des couleurs nettement différentes.|Créez une deuxième version de ce design avec une typographie nettement différente.|Créez une deuxième version de ce design d’apparence nettement différente.",
  es: "Mejora este diseño: encuentra lo que más lo frena y corrígelo.|Combina estos dos diseños en una nueva variante que conserve lo mejor de ambos.|Empezar|Adapta mis páginas a los estilos modificados del diseño.|Haz una segunda versión de este diseño con una distribución claramente distinta.|Haz una segunda versión de este diseño con colores claramente distintos.|Haz una segunda versión de este diseño con una tipografía claramente distinta.|Haz una segunda versión de este diseño que se vea claramente distinta.",
  it: "Migliora questo design: trova ciò che lo frena di più e correggilo.|Unisci questi due design in una nuova variante che conservi il meglio di entrambi.|Inizia|Adatta le mie pagine agli stili modificati del design.|Crea una seconda versione di questo design con un’impaginazione nettamente diversa.|Crea una seconda versione di questo design con colori nettamente diversi.|Crea una seconda versione di questo design con una tipografia nettamente diversa.|Crea una seconda versione di questo design dall’aspetto nettamente diverso.",
  pt: "Melhore este design: encontre o que mais o limita e corrija.|Combine estes dois designs numa nova variante que mantenha o melhor de ambos.|Começar|Adapte as minhas páginas aos estilos alterados do design.|Crie uma segunda versão deste design com um layout claramente diferente.|Crie uma segunda versão deste design com cores claramente diferentes.|Crie uma segunda versão deste design com uma tipografia claramente diferente.|Crie uma segunda versão deste design com um visual claramente diferente.",
  nl: "Verbeter dit ontwerp: zoek wat het het meest tegenhoudt en los het op.|Combineer deze twee ontwerpen tot een nieuwe variant die het beste van beide behoudt.|Aan de slag|Pas mijn pagina's aan op de gewijzigde stijlen van het ontwerp.|Maak een tweede versie van dit ontwerp met een duidelijk andere indeling.|Maak een tweede versie van dit ontwerp met duidelijk andere kleuren.|Maak een tweede versie van dit ontwerp met duidelijk andere typografie.|Maak een tweede versie van dit ontwerp die er duidelijk anders uitziet.",
  pl: "Ulepsz ten projekt: znajdź to, co najbardziej go ogranicza, i popraw to.|Połącz te dwa projekty w nowy wariant, który zachowa to, co najlepsze w obu.|Zacznij|Dostosuj moje strony do zmienionych stylów projektu.|Zrób drugą wersję tego projektu z wyraźnie innym układem.|Zrób drugą wersję tego projektu z wyraźnie innymi kolorami.|Zrób drugą wersję tego projektu z wyraźnie inną typografią.|Zrób drugą wersję tego projektu, która wygląda wyraźnie inaczej.",
  cs: "Vylepši tento návrh: najdi, co ho nejvíc brzdí, a oprav to.|Spoj tyto dva návrhy do nové varianty, která zachová to nejlepší z obou.|Začít|Uprav moje stránky podle změněných stylů návrhu.|Vytvoř druhou verzi tohoto návrhu s výrazně jiným rozvržením.|Vytvoř druhou verzi tohoto návrhu s výrazně jinými barvami.|Vytvoř druhou verzi tohoto návrhu s výrazně jinou typografií.|Vytvoř druhou verzi tohoto návrhu, která vypadá výrazně jinak.",
  sk: "Vylepši tento návrh: nájdi, čo ho najviac brzdí, a oprav to.|Spoj tieto dva návrhy do novej varianty, ktorá zachová to najlepšie z oboch.|Začať|Uprav moje stránky podľa zmenených štýlov návrhu.|Vytvor druhú verziu tohto návrhu s výrazne iným rozložením.|Vytvor druhú verziu tohto návrhu s výrazne inými farbami.|Vytvor druhú verziu tohto návrhu s výrazne inou typografiou.|Vytvor druhú verziu tohto návrhu, ktorá vyzerá výrazne inak.",
  hr: "Poboljšaj ovaj dizajn: pronađi što ga najviše koči i ispravi to.|Spoji ova dva dizajna u novu varijantu koja zadržava najbolje od oba.|Započni|Prilagodi moje stranice promijenjenim stilovima dizajna.|Izradi drugu verziju ovog dizajna s izrazito drukčijim rasporedom.|Izradi drugu verziju ovog dizajna s izrazito drukčijim bojama.|Izradi drugu verziju ovog dizajna s izrazito drukčijom tipografijom.|Izradi drugu verziju ovog dizajna koja izgleda izrazito drukčije.",
  sv: "Förbättra den här designen: hitta det som håller den tillbaka mest och åtgärda det.|Slå ihop de här två designerna till en ny variant som behåller det bästa från båda.|Kom igång|Anpassa mina sidor efter designens ändrade stilar.|Gör en andra version av den här designen med en tydligt annorlunda layout.|Gör en andra version av den här designen med tydligt andra färger.|Gör en andra version av den här designen med en tydligt annan typografi.|Gör en andra version av den här designen som ser tydligt annorlunda ut.",
  da: "Forbedr dette design: find det, der holder det mest tilbage, og ret det.|Flet disse to designs sammen til en ny variant, der bevarer det bedste fra begge.|Kom i gang|Tilpas mine sider til designets ændrede stilarter.|Lav en anden version af dette design med et tydeligt anderledes layout.|Lav en anden version af dette design med tydeligt andre farver.|Lav en anden version af dette design med en tydeligt anden typografi.|Lav en anden version af dette design, der ser tydeligt anderledes ud.",
  nb: "Forbedre dette designet: finn det som holder det mest tilbake, og rett det.|Slå sammen disse to designene til en ny variant som beholder det beste fra begge.|Kom i gang|Tilpass sidene mine til designets endrede stiler.|Lag en ny versjon av dette designet med en tydelig annerledes layout.|Lag en ny versjon av dette designet med tydelig andre farger.|Lag en ny versjon av dette designet med en tydelig annen typografi.|Lag en ny versjon av dette designet som ser tydelig annerledes ut.",
  fi: "Paranna tätä suunnitelmaa: etsi, mikä sitä jarruttaa eniten, ja korjaa se.|Yhdistä nämä kaksi suunnitelmaa uudeksi versioksi, joka säilyttää molempien parhaat puolet.|Aloita|Päivitä sivuni suunnitelman muuttuneiden tyylien mukaisiksi.|Tee tästä suunnitelmasta toinen versio, jonka asettelu on selvästi erilainen.|Tee tästä suunnitelmasta toinen versio, jonka värit ovat selvästi erilaiset.|Tee tästä suunnitelmasta toinen versio, jonka typografia on selvästi erilainen.|Tee tästä suunnitelmasta toinen versio, joka näyttää selvästi erilaiselta.",
  tr: "Bu tasarımı iyileştir: onu en çok geri tutan şeyi bul ve düzelt.|Bu iki tasarımı, ikisinin de en iyisini koruyan yeni bir varyantta birleştir.|Başla|Sayfalarımı tasarımın değişen stillerine uyarla.|Bu tasarımın düzeni belirgin biçimde farklı ikinci bir sürümünü yap.|Bu tasarımın renkleri belirgin biçimde farklı ikinci bir sürümünü yap.|Bu tasarımın yazı tipleri belirgin biçimde farklı ikinci bir sürümünü yap.|Bu tasarımın belirgin biçimde farklı görünen ikinci bir sürümünü yap.",
  ro: "Îmbunătățește acest design: găsește ce îl ține cel mai mult pe loc și repară.|Combină aceste două designuri într-o variantă nouă care păstrează ce e mai bun din ambele.|Începe|Adaptează paginile mele la stilurile modificate ale designului.|Fă o a doua versiune a acestui design cu o așezare vizibil diferită.|Fă o a doua versiune a acestui design cu culori vizibil diferite.|Fă o a doua versiune a acestui design cu o tipografie vizibil diferită.|Fă o a doua versiune a acestui design care să arate vizibil diferit.",
  hu: "Javítsd ezt a tervet: keresd meg, mi fogja vissza leginkább, és javítsd ki.|Egyesítsd ezt a két tervet egy új változatban, amely mindkettő legjobbját megtartja.|Kezdés|Igazítsd az oldalaimat a terv megváltozott stílusaihoz.|Készítsd el ennek a tervnek egy második változatát egyértelműen más elrendezéssel.|Készítsd el ennek a tervnek egy második változatát egyértelműen más színekkel.|Készítsd el ennek a tervnek egy második változatát egyértelműen más tipográfiával.|Készítsd el ennek a tervnek egy egyértelműen másképp kinéző második változatát.",
  el: "Βελτίωσε αυτό το σχέδιο: βρες τι το κρατά πίσω περισσότερο και διόρθωσέ το.|Συνδύασε αυτά τα δύο σχέδια σε μια νέα παραλλαγή που κρατά τα καλύτερα και των δύο.|Ξεκινήστε|Προσάρμοσε τις σελίδες μου στα αλλαγμένα στυλ του σχεδίου.|Φτιάξε μια δεύτερη εκδοχή αυτού του σχεδίου με εμφανώς διαφορετική διάταξη.|Φτιάξε μια δεύτερη εκδοχή αυτού του σχεδίου με εμφανώς διαφορετικά χρώματα.|Φτιάξε μια δεύτερη εκδοχή αυτού του σχεδίου με εμφανώς διαφορετική τυπογραφία.|Φτιάξε μια δεύτερη εκδοχή αυτού του σχεδίου που να δείχνει εμφανώς διαφορετική.",
  ru: "Улучши этот дизайн: найди, что сдерживает его больше всего, и исправь это.|Объедини эти два дизайна в новый вариант, который сохранит лучшее из обоих.|Начать|Приведи мои страницы в соответствие с изменёнными стилями дизайна.|Сделай вторую версию этого дизайна с заметно другой компоновкой.|Сделай вторую версию этого дизайна с заметно другими цветами.|Сделай вторую версию этого дизайна с заметно другой типографикой.|Сделай вторую версию этого дизайна, которая выглядит заметно иначе.",
  uk: "Покращ цей дизайн: знайди, що стримує його найбільше, і виправ це.|Об'єднай ці два дизайни в новий варіант, що збереже найкраще з обох.|Почати|Приведи мої сторінки у відповідність до змінених стилів дизайну.|Зроби другу версію цього дизайну з помітно іншим компонуванням.|Зроби другу версію цього дизайну з помітно іншими кольорами.|Зроби другу версію цього дизайну з помітно іншою типографікою.|Зроби другу версію цього дизайну, яка виглядає помітно інакше.",
  bg: "Подобри този дизайн: намери какво го спъва най-много и го поправи.|Обедини тези два дизайна в нов вариант, който запазва най-доброто от двата.|Започнете|Приведи страниците ми в съответствие с променените стилове на дизайна.|Направи втора версия на този дизайн с ясно различно оформление.|Направи втора версия на този дизайн с ясно различни цветове.|Направи втора версия на този дизайн с ясно различна типография.|Направи втора версия на този дизайн, която изглежда ясно различно.",
  ar: "حسّن هذا التصميم: اعثر على أكثر ما يعيقه وأصلحه.|ادمج هذين التصميمين في نسخة جديدة تحتفظ بأفضل ما في كليهما.|ابدأ|عدّل صفحاتي لتتوافق مع الأنماط المتغيرة في التصميم.|أنشئ نسخة ثانية من هذا التصميم بتخطيط مختلف بوضوح.|أنشئ نسخة ثانية من هذا التصميم بألوان مختلفة بوضوح.|أنشئ نسخة ثانية من هذا التصميم بخطوط مختلفة بوضوح.|أنشئ نسخة ثانية من هذا التصميم تبدو مختلفة بوضوح.",
  he: "שפר את העיצוב הזה: מצא מה מעכב אותו יותר מכול ותקן זאת.|שלב את שני העיצובים האלה לגרסה חדשה ששומרת על הטוב שבשניהם.|בואו נתחיל|התאם את הדפים שלי לסגנונות ששונו בעיצוב.|צור גרסה שנייה של העיצוב הזה עם פריסה שונה בבירור.|צור גרסה שנייה של העיצוב הזה עם צבעים שונים בבירור.|צור גרסה שנייה של העיצוב הזה עם טיפוגרפיה שונה בבירור.|צור גרסה שנייה של העיצוב הזה שנראית שונה בבירור.",
  fa: "این طراحی را بهتر کن: پیدا کن چه چیزی بیش از همه مانع آن است و آن را برطرف کن.|این دو طراحی را در یک نسخهٔ جدید ترکیب کن که بهترینِ هر دو را نگه دارد.|شروع کنید|صفحه‌های من را با سبک‌های تغییرکردهٔ طراحی هماهنگ کن.|نسخهٔ دومی از این طراحی با چیدمانی آشکارا متفاوت بساز.|نسخهٔ دومی از این طراحی با رنگ‌هایی آشکارا متفاوت بساز.|نسخهٔ دومی از این طراحی با حروف‌نگاری آشکارا متفاوت بساز.|نسخهٔ دومی از این طراحی بساز که آشکارا متفاوت به نظر برسد.",
  ur: "اس ڈیزائن کو بہتر بنائیں: معلوم کریں کہ اسے سب سے زیادہ کیا روک رہا ہے اور اسے ٹھیک کریں۔|ان دو ڈیزائنوں کو ایک نئے ورژن میں ملائیں جو دونوں کی بہترین باتیں رکھے۔|شروع کریں|میرے صفحات کو ڈیزائن کے بدلے ہوئے اسٹائلز کے مطابق بنائیں۔|اس ڈیزائن کا دوسرا ورژن واضح طور پر مختلف ترتیب کے ساتھ بنائیں۔|اس ڈیزائن کا دوسرا ورژن واضح طور پر مختلف رنگوں کے ساتھ بنائیں۔|اس ڈیزائن کا دوسرا ورژن واضح طور پر مختلف ٹائپوگرافی کے ساتھ بنائیں۔|اس ڈیزائن کا ایسا دوسرا ورژن بنائیں جو واضح طور پر مختلف نظر آئے۔",
  hi: "इस डिज़ाइन को बेहतर बनाएँ: पता लगाएँ कि इसे सबसे ज़्यादा क्या पीछे रखता है और उसे ठीक करें।|इन दोनों डिज़ाइनों को एक नए संस्करण में मिलाएँ जो दोनों की सबसे अच्छी बातें रखे।|शुरू करें|मेरे पृष्ठों को डिज़ाइन की बदली हुई शैलियों के अनुरूप अपडेट करें।|इस डिज़ाइन का एक दूसरा संस्करण साफ़ तौर पर अलग लेआउट के साथ बनाएँ।|इस डिज़ाइन का एक दूसरा संस्करण साफ़ तौर पर अलग रंगों के साथ बनाएँ।|इस डिज़ाइन का एक दूसरा संस्करण साफ़ तौर पर अलग टाइपोग्राफ़ी के साथ बनाएँ।|इस डिज़ाइन का एक दूसरा संस्करण बनाएँ जो साफ़ तौर पर अलग दिखे।",
  bn: "এই ডিজাইনটি উন্নত করুন: একে সবচেয়ে বেশি কী পিছিয়ে রাখে তা খুঁজে ঠিক করুন।|এই দুটি ডিজাইনকে একটি নতুন সংস্করণে মেলান যা দুটিরই সেরাটুকু রাখে।|শুরু করুন|আমার পৃষ্ঠাগুলোকে ডিজাইনের বদলে যাওয়া স্টাইল অনুযায়ী হালনাগাদ করুন।|এই ডিজাইনের একটি দ্বিতীয় সংস্করণ স্পষ্টভাবে ভিন্ন বিন্যাসে তৈরি করুন।|এই ডিজাইনের একটি দ্বিতীয় সংস্করণ স্পষ্টভাবে ভিন্ন রঙে তৈরি করুন।|এই ডিজাইনের একটি দ্বিতীয় সংস্করণ স্পষ্টভাবে ভিন্ন টাইপোগ্রাফিতে তৈরি করুন।|এই ডিজাইনের এমন একটি দ্বিতীয় সংস্করণ তৈরি করুন যা স্পষ্টভাবে ভিন্ন দেখায়।",
  ja: "このデザインを改善してください。最も足を引っ張っている点を見つけて直してください。|この 2 つのデザインを、両方の良いところを残した新しいバリエーションに統合してください。|はじめる|デザインで変更されたスタイルに合わせて、ページを更新してください。|このデザインの、レイアウトがはっきり異なる別バージョンを作ってください。|このデザインの、配色がはっきり異なる別バージョンを作ってください。|このデザインの、文字まわりがはっきり異なる別バージョンを作ってください。|このデザインの、見た目がはっきり異なる別バージョンを作ってください。",
  zh: "改进这个设计：找出最影响效果的地方并加以优化。|将这两个设计融合成一个新变体，保留两者的优点。|开始使用|请按设计中已更改的样式更新我的页面。|为这个设计制作第二个版本，采用明显不同的版式。|为这个设计制作第二个版本，采用明显不同的配色。|为这个设计制作第二个版本，采用明显不同的字体排版。|为这个设计制作第二个版本，让它看起来明显不同。",
  "zh-Hant":
    "改進這個設計：找出最拖後腿的地方並修正它。|將這兩個設計融合成一個新變體，保留兩者的優點。|開始使用|請依設計中已變更的樣式更新我的頁面。|為這個設計製作第二個版本，採用明顯不同的版面配置。|為這個設計製作第二個版本，採用明顯不同的配色。|為這個設計製作第二個版本，採用明顯不同的字型排版。|為這個設計製作第二個版本，讓它看起來明顯不同。",
  ko: "이 디자인을 개선해 주세요. 가장 발목을 잡는 부분을 찾아 고쳐 주세요.|이 두 디자인을 두 디자인의 장점을 살린 새 변형으로 합쳐 주세요.|시작하기|디자인에서 바뀐 스타일에 맞게 내 페이지를 업데이트해 주세요.|이 디자인의 레이아웃이 뚜렷하게 다른 두 번째 버전을 만들어 주세요.|이 디자인의 색상이 뚜렷하게 다른 두 번째 버전을 만들어 주세요.|이 디자인의 타이포그래피가 뚜렷하게 다른 두 번째 버전을 만들어 주세요.|이 디자인의 모습이 뚜렷하게 다른 두 번째 버전을 만들어 주세요.",
  id: "Tingkatkan desain ini: temukan yang paling menghambatnya dan perbaiki.|Gabungkan kedua desain ini menjadi varian baru yang mempertahankan yang terbaik dari keduanya.|Mulai|Sesuaikan halaman saya dengan gaya desain yang berubah.|Buat versi kedua desain ini dengan tata letak yang jelas berbeda.|Buat versi kedua desain ini dengan warna yang jelas berbeda.|Buat versi kedua desain ini dengan tipografi yang jelas berbeda.|Buat versi kedua desain ini yang tampilannya jelas berbeda.",
  vi: "Hãy cải thiện thiết kế này: tìm điều kìm hãm nó nhiều nhất và sửa lại.|Hãy kết hợp hai thiết kế này thành một biến thể mới giữ lại những điểm tốt nhất của cả hai.|Bắt đầu|Hãy cập nhật các trang của tôi theo các kiểu đã thay đổi của thiết kế.|Hãy tạo phiên bản thứ hai của thiết kế này với bố cục khác hẳn.|Hãy tạo phiên bản thứ hai của thiết kế này với màu sắc khác hẳn.|Hãy tạo phiên bản thứ hai của thiết kế này với kiểu chữ khác hẳn.|Hãy tạo phiên bản thứ hai của thiết kế này trông khác hẳn.",
  th: "ปรับปรุงดีไซน์นี้: หาสิ่งที่ถ่วงมากที่สุดแล้วแก้ไข|รวมสองดีไซน์นี้เป็นรูปแบบใหม่ที่เก็บส่วนที่ดีที่สุดของทั้งคู่|เริ่มต้น|ปรับหน้าของฉันให้ตรงกับสไตล์ที่เปลี่ยนไปของดีไซน์|สร้างเวอร์ชันที่สองของดีไซน์นี้โดยให้เลย์เอาต์ต่างออกไปอย่างชัดเจน|สร้างเวอร์ชันที่สองของดีไซน์นี้โดยให้สีต่างออกไปอย่างชัดเจน|สร้างเวอร์ชันที่สองของดีไซน์นี้โดยให้ตัวอักษรต่างออกไปอย่างชัดเจน|สร้างเวอร์ชันที่สองของดีไซน์นี้ให้ดูต่างออกไปอย่างชัดเจน"
};

/** The table key for a BCP-47 tag, or undefined. */
function tableKey(locale: string | undefined): string | undefined {
  const tag = locale?.trim().replace(/_/g, "-");
  return tag ? languageTableKey(tag, ROWS) : undefined;
}

/** Design request words for `locale`; English for a language this table does not carry. */
export function designStrings(locale?: string): DesignStrings {
  const cells = ROWS[tableKey(locale) ?? "en"]!.split("|");
  return {
    improve: cells[0]!,
    blend: cells[1]!,
    specimenButton: cells[2]!,
    restyle: cells[3]!,
    variantLayout: cells[4]!,
    variantColors: cells[5]!,
    variantType: cells[6]!,
    variantFree: cells[7]!
  };
}

/**
 * The language a design request is worded in: the client's locale when this
 * table carries it, else the language of the user's own recent messages in
 * that chat (`detectTextLanguage`, output locale only), else English.
 */
export function resolveDesignLocale(locale: unknown, recentUserText = ""): string {
  const explicit = tableKey(typeof locale === "string" ? locale : undefined);
  if (explicit) return explicit;
  const spoken = recentUserText.trim() ? detectTextLanguage(recentUserText) : undefined;
  return tableKey(spoken) ?? "en";
}

/** Every row carries every key — pinned by the test. */
export function designStringRows(): Readonly<Record<string, string>> {
  return ROWS;
}
