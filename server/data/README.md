# Curated Dietary & Health Condition Datasets

## `healthConditions.json`

This file provides curated default dietary restrictions, foods to avoid, and nutritional preferences for common household health conditions and life stages, primarily aligned with the **ICMR-NIN Dietary Guidelines for Indians (2024)** and **WHO nutrition guidance**.

> **Important Notice:** This dataset provides **general dietary guidance only** and is **not medical advice or clinical nutrition therapy**. Individual needs vary significantly by lab values, medications, stage of condition, and physician guidance. Every entry must be reviewed by a registered dietitian or qualified doctor before relying on it for real-world dietary management.

### Safety & Privacy Rules
- Allergies are **never** populated automatically from health conditions; users must enter allergies explicitly.
- Entries marked `"checked": false` under `valueChecks` are stored on the member profile for reference, because the app's automated per-100g nutrition checker does not currently track those micronutrients or dietary patterns.
