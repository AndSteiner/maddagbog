// Packaged drinks the user has read labels for. They show up in the autocomplete even before
// they have been logged once, so they are quick to add. Size is the bottle size in the text.
export const PRESET_DRINKS = [
  "Folk Kombucha Sour Cherry, flaske (240 ml)",
  "Folk Kombucha Sea Buckthorn, flaske (240 ml)",
  "Folk Kombucha Lion's Mane, flaske (240 ml)",
  "Vitamin Well Awake, hindbær, flaske (500 ml)",
  "Vitamin Well Electrolytes, citron/lime, flaske (500 ml)",
  "Feral No 1, flaske (500 ml)",
  "Sapinca, shot (2 cl)",
  "Amundsen Alcohol Free Beer, dåse (440 ml)",
  "Gran Barón 0,0 % mousserende",
].map((text) => ({ text, meal: "drikke", note: "", kcal: null, date: "", time: "" }));
