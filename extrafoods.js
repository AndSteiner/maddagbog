// Common ingredients that Frida (foods.json) does not have. kcal per 100 g, rounded
// typical values. They are marked "skøn" so you know to check them: scan the pack
// or type the number from the label to replace them.
// [name, kcal, fructose, glucose, sorbitol]  (null = unknown, the app's name rules decide)
export const EXTRA = [
  ["Vitamin Well Awake, hindbær (etiket)", 17, 4.2, 0, 0],
  ["Sapinca (agave-shot, etiket)", 120, 15.5, 9, 0],
  ["Vitamin Well Electrolytes, citron/lime (etiket)", 17, null, null, null],
  ["Folk Kombucha Sour Cherry (etiket)", 15, null, null, null],
  ["Folk Kombucha Sea Buckthorn (etiket)", 14, null, null, null],
  ["Folk Kombucha Lion's Mane (etiket)", 14, null, null, null],
  ["Gran Barón 0,0 % mousserende (etiket)", 23, null, null, null],
  ["Nudler, tørre (skøn)", 360, null, null, null],
  ["Risnudler, tørre (skøn)", 360, null, null, null],
  ["Glasnudler, tørre (skøn)", 350, null, null, null],
  ["Svinekæber, rå (skøn)", 150, null, null, null],
  ["Andefedt (skøn)", 898, 0, 0, null],
  ["Gåsefedt (skøn)", 898, 0, 0, null],
  ["Hønsefond, færdig (skøn)", 8, null, null, null],
  ["Oksefond, færdig (skøn)", 8, null, null, null],
  ["Grøntsagsfond, færdig (skøn)", 5, null, null, null],
  ["Citrongræs, rå (skøn)", 99, null, null, null],
  ["Stjerneanis (skøn)", 337, null, null, null],
  ["Shiitake / kejserhat, rå (skøn)", 34, null, null, null],
  ["Glukosesirup (skøn)", 310, 0, null, null],   // 310 kcal/100 g on the label; glucose syrup has no fructose
  ["Fiskesauce (skøn)", 35, null, null, null],
  ["Østerssauce (skøn)", 51, null, null, null],
  ["Hoisinsauce (skøn)", 220, null, null, null],
  ["Sesamolie (skøn)", 884, 0, 0, null],
  ["Kokosmælk, dåse (skøn)", 175, null, null, null],
];
