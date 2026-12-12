/**
 * Gemini function-calling tool schemas (`AGENT_TOOL_DECLARATIONS`) exposed to the model for
 * product lookup, keyword/IFCT search, OCR label scanning, purchase & budget context,
 * ingredient/nutrition analysis, privacy-safe family screening, alternatives, and user clarification.
 * Imported by `geminiRunner.ts`; depends on `@google/genai` `Type` schemas.
 */
import { Type, type FunctionDeclaration } from '@google/genai';

export const AGENT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'interpret_natural_language_entry',
    description:
      'Extract food name, category, and approximate quantity from unstructured raw user entry text (e.g. "a handful of almonds", "a bunch of spinach", "one bowl of oatmeal"). Call this first when rawEntryText is present.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: {
          type: Type.STRING,
          description: 'Cleaned food item name (e.g., "Almonds", "Fresh Spinach", "Oatmeal").',
        },
        category: {
          type: Type.STRING,
          description:
            'Best fitting unpackaged food category: Vegetables, Fruits, Grains & Rice, Meat & Poultry, Fish & Seafood, Dairy & Eggs, Sugar & Sweeteners, Legumes & Pulses, Nuts & Seeds, Herbs & Spices, or Other Unpackaged Food.',
        },
        quantity: {
          type: Type.STRING,
          description: 'Approximate or interpreted quantity/portion (e.g., "1 handful (~30g)", "1 bunch", "1 bowl").',
        },
        reason: {
          type: Type.STRING,
          description: 'Rationale for extracted food details.',
        },
      },
      required: ['name', 'category', 'reason'],
    },
  },
  {
    name: 'retrieve_product_info',
    description:
      'Retrieve structured food product details from Open Food Facts using a barcode number, or inspect currently provided product information and identify missing fields.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        barcode: {
          type: Type.STRING,
          description: 'Numeric product barcode to look up in Open Food Facts.',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for invoking this tool.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'search_products_by_keyword',
    description:
      'Search Open Food Facts by keyword and optional food category tag. Useful as a fallback when a barcode lookup misses, or to inspect candidate packaged products.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Concise keyword search phrase (e.g., "quaker oats", "marie biscuits", "soy milk").',
        },
        categoryTag: {
          type: Type.STRING,
          description: 'Optional category tag filter (e.g., "Breakfast cereals", "Biscuits").',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Maximum results to return (1 to 10, default 5).',
        },
        selectTopMatchAsProduct: {
          type: Type.BOOLEAN,
          description:
            'Set true only when no product is currently loaded (e.g., after a barcode miss) and you want to load the strongest keyword match as the active product for analysis.',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for searching Open Food Facts.',
        },
      },
      required: ['query', 'reason'],
    },
  },
  {
    name: 'search_ifct',
    description:
      'Search local Indian Food Composition Tables (IFCT 2017 raw staples) and prepared Indian dishes dataset for per-100g nutrition values. Useful for unpackaged foods, raw staples, or regional dishes when packaged lookup returns nothing.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Food or dish name (e.g., "basmati rice", "bhindi", "palak paneer").',
        },
        datasets: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Optional dataset filter: ["ifct_2017"], ["indian_dishes"], or both.',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Maximum matches to return (1 to 10, default 5).',
        },
        selectTopMatchAsProduct: {
          type: Type.BOOLEAN,
          description:
            'Set true to adopt the top match as the active product when no product is currently loaded.',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for querying IFCT/Indian dishes.',
        },
      },
      required: ['query', 'reason'],
    },
  },
  {
    name: 'scan_label_image',
    description:
      'Run Gemini Vision OCR on a label photo attached to this request to extract product name, brand, ingredients, allergens, additives, and per-100g nutrition values.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: {
          type: Type.STRING,
          description: 'Why the attached label image should be scanned.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'get_purchase_history',
    description:
      'Read recent food purchases recorded for this household (product names, categories, quantities, unit/total prices, dates) to check price history or buying frequency. Privacy-safe: returns anonymized item history only.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Optional product name filter.',
        },
        category: {
          type: Type.STRING,
          description: 'Optional category filter.',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Maximum purchase rows to return (1 to 25, default 10).',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for checking household purchase history.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'get_budget_status',
    description:
      'Inspect the family monthly food budget limit, amount spent so far, remaining balance, and top spending categories for the current or requested YYYY-MM month to evaluate purchase value.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        month: {
          type: Type.STRING,
          description: 'Optional YYYY-MM month key (defaults to the current month).',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for checking budget status.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'analyze_ingredients_and_allergens',
    description:
      'Run deterministic ingredient parsing, standard allergen detection, additive extraction, and incomplete-ingredient flagging on the active product (or item at productIndex during compare_products).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        productIndex: {
          type: Type.NUMBER,
          description: 'Optional 0-based index into comparisonProducts when taskType is compare_products.',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for invoking this tool.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'analyze_nutrition',
    description:
      'Evaluate available per-100g nutritional values (energy, sugar, protein, fat, saturated fat, carbs, sodium, fiber) against deterministic thresholds and flag missing nutrients.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        productIndex: {
          type: Type.NUMBER,
          description: 'Optional 0-based index into comparisonProducts when taskType is compare_products.',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for invoking this tool.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'check_family_compatibility',
    description:
      'Execute privacy-preserving deterministic backend checks comparing the active product (or item at productIndex) against the selected family member health profile. Never returns private health profile text—returns only anonymized compatibility status and conflict counts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        productIndex: {
          type: Type.NUMBER,
          description: 'Optional 0-based index into comparisonProducts when taskType is compare_products.',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for invoking this tool.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'compute_comparison_differences',
    description:
      'Compute deterministic metric differences (lowest calories/sugars/fat/sodium/price, highest protein) and anonymized compatibility highlights across all comparisonProducts after individual product checks finish.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: {
          type: Type.STRING,
          description: 'Short rationale for computing side-by-side differences.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'recommend_alternatives',
    description:
      'Search Open Food Facts for real alternative products in a similar food category, deterministically filter out conflicting candidates for the selected family member, flag missing ingredients, and rank healthier options.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        searchQuery: {
          type: Type.STRING,
          description:
            'Optional concise food category or product type query for Open Food Facts (e.g., "chocolate biscuits", "oat cereal", "fruit yogurt").',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for invoking this tool.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'remember',
    description:
      'Save a non-medical household preference, product rejection, or shopping note to long-term family memory (never store sensitive allergy/health lists here).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        kind: {
          type: Type.STRING,
          description: 'Category of memory: "preference", "rejection", or "note".',
        },
        content: {
          type: Type.STRING,
          description: 'Concise fact to remember (e.g., "Family prefers unsweetened almond milk", "Rejected Brand X due to high sugar").',
        },
        productRef: {
          type: Type.STRING,
          description: 'Optional related product name or barcode.',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for saving this memory.',
        },
      },
      required: ['kind', 'content', 'reason'],
    },
  },
  {
    name: 'recall',
    description:
      'Fetch relevant saved preferences, rejections, or household notes from long-term family memory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Optional keyword or product name filter.',
        },
        kind: {
          type: Type.STRING,
          description: 'Optional memory type filter: "preference", "rejection", or "note".',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Maximum memories to retrieve (1 to 20, default 10).',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for recalling memories.',
        },
      },
      required: ['reason'],
    },
  },
  {
    name: 'log_purchase',
    description:
      'Propose logging a food purchase to household history. NEVER executes directly—returns a confirmation-gated pending_action object for the user to approve or reject.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        productName: {
          type: Type.STRING,
          description: 'Name of the purchased product (defaults to active product name).',
        },
        quantity: {
          type: Type.NUMBER,
          description: 'Purchase quantity (positive number, default 1).',
        },
        unitPrice: {
          type: Type.NUMBER,
          description: 'Price per unit in household currency (non-negative).',
        },
        category: {
          type: Type.STRING,
          description: 'Optional food category.',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for proposing this purchase entry.',
        },
      },
      required: ['unitPrice', 'reason'],
    },
  },
  {
    name: 'add_to_shopping_list',
    description:
      'Propose adding a grocery item (for example a healthier alternative or weekly staple) to the household shopping list. NEVER executes directly—returns a confirmation-gated pending_action object.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        name: {
          type: Type.STRING,
          description: 'Food item name to add to the shopping list.',
        },
        category: {
          type: Type.STRING,
          description: 'Optional category.',
        },
        quantity: {
          type: Type.STRING,
          description: 'Suggested quantity (e.g., "1 pack", "500 g", "1").',
        },
        estimatedPrice: {
          type: Type.NUMBER,
          description: 'Optional estimated price.',
        },
        notes: {
          type: Type.STRING,
          description: 'Optional helpful note.',
        },
        reason: {
          type: Type.STRING,
          description: 'Short rationale for recommending this shopping list addition.',
        },
      },
      required: ['name', 'reason'],
    },
  },
  {
    name: 'ask_user',
    description:
      'Pause the current run and return a clear clarification question (or request for a package label photo) to the user when essential product information cannot be resolved via search tools.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        question: {
          type: Type.STRING,
          description: 'Clear, helpful question for the user (e.g., asking for the product name or a photo of the ingredients panel).',
        },
        options: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Optional 2–4 quick answer suggestions the user can click.',
        },
        missingInfo: {
          type: Type.STRING,
          description: 'Short label of what information is missing (e.g., "ingredients_list", "product_name").',
        },
        reason: {
          type: Type.STRING,
          description: 'Why user clarification is required before continuing.',
        },
      },
      required: ['question', 'reason'],
    },
  },
];
