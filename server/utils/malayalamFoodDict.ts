/**
 * Built-in Malayalam and Manglish food name dictionary and suffix-stemming helpers.
 * Used as a zero-dependency deterministic fallback when `GEMINI_API_KEY` is unavailable so
 * Malayalam/Manglish grocery entries still resolve to standard English `englishName` values
 * for IFCT 2017, Indian dishes, and Open Food Facts dataset matching.
 */

export const MALAYALAM_SCRIPT_REGEX = /[\u0D00-\u0D7F]/;

/**
 * Built-in dictionary mapping common Malayalam script and Manglish food terms
 * (staples, vegetables, fruits, dairy, eggs, meat, fish, spices, and nuts) to
 * standard English search terms compatible with IFCT and Open Food Facts.
 */
export const MALAYALAM_FOOD_DICTIONARY: Record<string, string> = {
  // Staples, Grains & Legumes
  'അരി': 'Rice',
  ari: 'Rice',
  'പച്ചരി': 'Raw Rice',
  pachari: 'Raw Rice',
  'പുഴുങ്ങലരി': 'Parboiled Rice',
  puzhungalari: 'Parboiled Rice',
  'മട്ട അരി': 'Red Rice',
  'കുത്തരി': 'Red Rice',
  'matta ari': 'Red Rice',
  kuthari: 'Red Rice',
  'ബസ്മതി അരി': 'Basmati Rice',
  'ബാസ്മതി അരി': 'Basmati Rice',
  'basmati ari': 'Basmati Rice',
  'ഗോതമ്പ്': 'Wheat',
  gothambu: 'Wheat',
  'ഗോതമ്പുപൊടി': 'Wheat Flour',
  'ആട്ട': 'Wheat Flour',
  gothambupodi: 'Wheat Flour',
  'അരിപ്പൊടി': 'Rice Flour',
  arippodi: 'Rice Flour',
  'റവ': 'Semolina',
  rava: 'Semolina',
  'അവിൽ': 'Flattened Rice',
  avil: 'Flattened Rice',
  'പുട്ട്': 'Puttu',
  puttu: 'Puttu',
  'പുട്ടുപൊടി': 'Rice Flour',
  puttupodi: 'Rice Flour',
  'ഇഡ്ഡലി': 'Idli',
  idli: 'Idli',
  'ദോശ': 'Dosa',
  dosa: 'Dosa',
  'അപ്പം': 'Appam',
  appam: 'Appam',
  'പൊറോട്ട': 'Parotta',
  parotta: 'Parotta',
  'ബ്രെഡ്': 'Bread',
  'കപ്പ': 'Tapioca',
  'മരച്ചീനി': 'Tapioca',
  kappa: 'Tapioca',
  maracheeni: 'Tapioca',
  'പരിപ്പ്': 'Lentils',
  parippu: 'Lentils',
  'തുവരപ്പയർ': 'Red Gram Dal',
  thuvarappayar: 'Red Gram Dal',
  'ചെറുപയർ': 'Green Gram',
  cherupayar: 'Green Gram',
  'ഉഴുന്ന്': 'Black Gram',
  uzhunnu: 'Black Gram',
  'കടല': 'Chickpeas',
  kadala: 'Chickpeas',
  'വൻപയർ': 'Cowpea',
  vanpayar: 'Cowpea',
  'പഞ്ചസാര': 'Sugar',
  panchasara: 'Sugar',
  'ശർക്കര': 'Jaggery',
  sharkkara: 'Jaggery',
  'ഉപ്പ്': 'Salt',
  uppu: 'Salt',
  'വെളിച്ചെണ്ണ': 'Coconut Oil',
  velichenna: 'Coconut Oil',
  'തേങ്ങ': 'Coconut',
  thenga: 'Coconut',
  'ചായപ്പൊടി': 'Tea',
  'ചായ': 'Tea',
  chaya: 'Tea',
  chayapodi: 'Tea',
  'കാപ്പിപ്പൊടി': 'Coffee',
  'കാപ്പി': 'Coffee',
  kaappi: 'Coffee',
  kappi: 'Coffee',

  // Vegetables
  'ഉള്ളി': 'Onion',
  'സവാള': 'Onion',
  'ചുവന്നുള്ളി': 'Shallots',
  ulli: 'Onion',
  savala: 'Onion',
  chuvannulli: 'Shallots',
  'തക്കാളി': 'Tomato',
  thakkali: 'Tomato',
  'ഉരുളക്കിഴങ്ങ്': 'Potato',
  urulakizhangu: 'Potato',
  'വെണ്ടയ്ക്ക': 'Okra',
  'വെണ്ടക്ക': 'Okra',
  vendakka: 'Okra',
  'വഴുതനങ്ങ': 'Eggplant',
  vazhuthananga: 'Eggplant',
  'പാവയ്ക്ക': 'Bitter Gourd',
  'പാവക്ക': 'Bitter Gourd',
  pavakka: 'Bitter Gourd',
  'പടവലങ്ങ': 'Snake Gourd',
  padavalanga: 'Snake Gourd',
  'വെള്ളരിക്ക': 'Cucumber',
  vellarikka: 'Cucumber',
  'മത്തങ്ങ': 'Pumpkin',
  mathanga: 'Pumpkin',
  'കുമ്പളങ്ങ': 'Ash Gourd',
  kumbalanga: 'Ash Gourd',
  'ചീര': 'Spinach',
  cheera: 'Spinach',
  'മുരിങ്ങക്കായ': 'Drumstick',
  muringakkaya: 'Drumstick',
  'ബീൻസ്': 'Green Beans',
  'കാരറ്റ്': 'Carrot',
  'ക്യാബേജ്': 'Cabbage',
  'ചേന': 'Elephant Foot Yam',
  chena: 'Elephant Foot Yam',
  'ചേമ്പ്': 'Taro Root',
  chembu: 'Taro Root',
  'പച്ചമുളക്': 'Green Chili',
  pachamulaku: 'Green Chili',
  'ഇഞ്ചി': 'Ginger',
  inchi: 'Ginger',
  'വെളുത്തുള്ളി': 'Garlic',
  veluthulli: 'Garlic',
  'കറിവേപ്പില': 'Curry Leaves',
  kariveppila: 'Curry Leaves',
  'മല്ലിയില': 'Coriander Leaves',
  malliyila: 'Coriander Leaves',

  // Fruits
  'പഴം': 'Banana',
  'ഏത്തപ്പഴം': 'Banana',
  'നേന്ത്രപ്പഴം': 'Banana',
  pazham: 'Banana',
  ethappazham: 'Banana',
  nendrapazham: 'Banana',
  'മാമ്പഴം': 'Mango',
  'മാങ്ങ': 'Mango',
  mambazham: 'Mango',
  manga: 'Mango',
  'ചക്ക': 'Jackfruit',
  chakka: 'Jackfruit',
  'കൈതച്ചക്ക': 'Pineapple',
  'പൈനാപ്പിൾ': 'Pineapple',
  kaithachakka: 'Pineapple',
  'പപ്പായ': 'Papaya',
  pappaya: 'Papaya',
  'ആപ്പിൾ': 'Apple',
  'ഓറഞ്ച്': 'Orange',
  'മുന്തിരി': 'Grapes',
  munthiri: 'Grapes',
  'തണ്ണിമത്തൻ': 'Watermelon',
  thannimathan: 'Watermelon',
  'നാരങ്ങ': 'Lemon',
  'ചെറുനാരങ്ങ': 'Lemon',
  naranga: 'Lemon',
  'പേരയ്ക്ക': 'Guava',
  perakka: 'Guava',
  'മാതളം': 'Pomegranate',
  mathalam: 'Pomegranate',

  // Dairy, Eggs, Meat & Fish
  'പാൽ': 'Milk',
  pal: 'Milk',
  paal: 'Milk',
  'തൈര്': 'Curd',
  thairu: 'Curd',
  'മോര്': 'Buttermilk',
  moru: 'Buttermilk',
  'നെയ്യ്': 'Ghee',
  neyyu: 'Ghee',
  'വെണ്ണ': 'Butter',
  venna: 'Butter',
  'പനീർ': 'Paneer',
  'മുട്ട': 'Eggs',
  mutta: 'Eggs',
  'കോഴി': 'Chicken',
  'കോഴിയിറച്ചി': 'Chicken',
  kozhi: 'Chicken',
  'ബീഫ്': 'Beef',
  'പോത്തിറച്ചി': 'Beef',
  'ആട്ടിറച്ചി': 'Mutton',
  'മീൻ': 'Fish',
  meen: 'Fish',
  'മത്തി': 'Sardine',
  'ചാള': 'Sardine',
  mathi: 'Sardine',
  chaala: 'Sardine',
  'അയല': 'Mackerel',
  ayala: 'Mackerel',
  aila: 'Mackerel',
  'നെയ്മീൻ': 'King Fish',
  neymeen: 'King Fish',
  'കരിമീൻ': 'Pearl Spot Fish',
  karimeen: 'Pearl Spot Fish',
  'ചൂര': 'Tuna',
  choora: 'Tuna',
  'ചെമ്മീൻ': 'Prawns',
  chemmeen: 'Prawns',
  'ഞണ്ട്': 'Crab',
  njandu: 'Crab',

  // Spices & Nuts
  'കുരുമുളക്': 'Black Pepper',
  kurumulaku: 'Black Pepper',
  'മഞ്ഞൾ': 'Turmeric',
  'മഞ്ഞൾപ്പൊടി': 'Turmeric',
  manjal: 'Turmeric',
  manjalpodi: 'Turmeric',
  'മുളകുപൊടി': 'Chili Powder',
  'മുളക്': 'Chili',
  mulaku: 'Chili',
  mulakupodi: 'Chili Powder',
  'മല്ലിപ്പൊടി': 'Coriander',
  'മല്ലി': 'Coriander',
  malli: 'Coriander',
  mallipodi: 'Coriander',
  'ജീരകം': 'Cumin',
  jeerakam: 'Cumin',
  'ഏലയ്ക്ക': 'Cardamom',
  elakka: 'Cardamom',
  'കറുവപ്പട്ട': 'Cinnamon',
  karuvappatta: 'Cinnamon',
  'ഗ്രാമ്പൂ': 'Cloves',
  gramboo: 'Cloves',
  'കടുക്': 'Mustard Seeds',
  kadugu: 'Mustard Seeds',
  'ഉലുവ': 'Fenugreek',
  uluva: 'Fenugreek',
  'കശുവണ്ടി': 'Cashew Nuts',
  kashuvandi: 'Cashew Nuts',
  'ബദാം': 'Almonds',
  badam: 'Almonds',
  'കപ്പലണ്ടി': 'Peanuts',
  'നിലക്കടല': 'Peanuts',
  kappalandi: 'Peanuts',
  'ഉണക്കമുന്തിരി': 'Raisins',
};

/**
 * Strips Malayalam `-ും` conjunction inflection from a word and returns candidate base forms
 * so coordinated grocery lists like `"അരിയും പാലും പഴവും"` resolve cleanly to `"അരി"`, `"പാൽ"`, `"പഴം"`.
 *
 * @param rawWord - Single Malayalam or mixed word token.
 * @returns Cleaned base form if a known dictionary root matches, otherwise stripped stem or original word.
 */
export function stripMalayalamUmSuffix(rawWord: string): string {
  const word = rawWord.trim();
  if (!word) return word;
  if (MALAYALAM_FOOD_DICTIONARY[word]) return word;

  if (!word.endsWith('\u0d41\u0d02')) {
    return word;
  }

  // Case 1: "...യും" (\u0d2f\u0d41\u0d02 = 3 code units: അരിയും -> അരി, തക്കാളിയും -> തക്കാളി)
  if (word.endsWith('\u0d2f\u0d41\u0d02')) {
    const stem = word.slice(0, -3);
    if (MALAYALAM_FOOD_DICTIONARY[stem]) return stem;
    return stem;
  }

  // Case 2: "...വും" (\u0d35\u0d41\u0d02 = 3 code units: പഴവും -> പഴം)
  if (word.endsWith('\u0d35\u0d41\u0d02')) {
    const stem = word.slice(0, -3);
    for (const candidate of [`${stem}\u0d02`, stem, `${stem}\u0d4d`]) {
      if (MALAYALAM_FOOD_DICTIONARY[candidate]) return candidate;
    }
    return `${stem}\u0d02`;
  }

  // Case 3: Consonant + "ും" (e.g., പാലും -> പാൽ, മീനും -> മീൻ, ഉപ്പും -> ഉപ്പ്, കുരുമുളകും -> കുരുമുളക്)
  const stem = word.slice(0, -2);
  const candidates = [stem, `${stem}\u0d4d`];
  if (stem.endsWith('\u0d32')) candidates.push(`${stem.slice(0, -1)}\u0d7d`); // ല -> ൽ
  if (stem.endsWith('\u0d28')) candidates.push(`${stem.slice(0, -1)}\u0d7b`); // ന -> ൻ
  if (stem.endsWith('\u0d30')) candidates.push(`${stem.slice(0, -1)}\u0d7c`); // ര -> ർ
  if (stem.endsWith('\u0d23')) candidates.push(`${stem.slice(0, -1)}\u0d7a`); // ണ -> ൺ
  if (stem.endsWith('\u0d33')) candidates.push(`${stem.slice(0, -1)}\u0d7e`); // ള -> ൾ

  for (const candidate of candidates) {
    if (MALAYALAM_FOOD_DICTIONARY[candidate]) return candidate;
  }

  return `${stem}\u0d4d`;
}

/**
 * Translates a Malayalam or Manglish food phrase into a standard English food name using
 * `MALAYALAM_FOOD_DICTIONARY`. Preserves English inputs unchanged.
 *
 * @param name - Cleaned item name (Malayalam script, Manglish, or English).
 * @returns `{ displayName, englishName, translated }`.
 */
export function resolveMalayalamFoodName(name: string): {
  displayName: string;
  englishName: string;
  translated: boolean;
} {
  const trimmed = name.replace(/\s+/g, ' ').trim();
  if (!trimmed) {
    return { displayName: '', englishName: '', translated: false };
  }

  // Strip trailing "-ും" suffix from Malayalam tokens before display & dictionary lookup.
  const stemmedTokens = trimmed.split(' ').map((tok) =>
    MALAYALAM_SCRIPT_REGEX.test(tok) ? stripMalayalamUmSuffix(tok) : tok
  );
  const displayName = MALAYALAM_SCRIPT_REGEX.test(trimmed)
    ? stemmedTokens.join(' ')
    : trimmed;

  const lookupKeys = [displayName, displayName.toLowerCase(), trimmed, trimmed.toLowerCase()];
  for (const key of lookupKeys) {
    if (MALAYALAM_FOOD_DICTIONARY[key]) {
      return {
        displayName,
        englishName: MALAYALAM_FOOD_DICTIONARY[key],
        translated: true,
      };
    }
  }

  // Token-by-token dictionary lookup (handles e.g. "പച്ച തക്കാളി" or "fresh kappa")
  const parts = displayName.split(' ');
  if (parts.length > 1) {
    let anyTranslated = false;
    const translatedParts = parts.map((part) => {
      const hit = MALAYALAM_FOOD_DICTIONARY[part] || MALAYALAM_FOOD_DICTIONARY[part.toLowerCase()];
      if (hit) {
        anyTranslated = true;
        return hit;
      }
      return part;
    });
    if (anyTranslated) {
      return {
        displayName,
        englishName: translatedParts.join(' '),
        translated: true,
      };
    }
  }

  return {
    displayName,
    englishName: displayName,
    translated: false,
  };
}
