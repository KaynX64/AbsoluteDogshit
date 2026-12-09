# DT-04 · InventoryManager.tsx

[Desktop slice index](../CODESLICE.md)

## DT-04 · desktop/src/features/inventory/InventoryManager.tsx

Presentation: `InventoryAlerts.tsx`, `InventoryLogs.tsx`, `IngredientPicker.tsx`.

| # | Lines | Anchor | Entry point |
|---|---|---|---|
| 1 | 1-75 | — | Imports and declarations |
| 2 | 76-195 | export default function | Component state and inventory reads |
| 3 | 196-391 | const fetchBatches | Resource refresh, ingredient choices, filters and submission |
| 4 | 392-413 | const handleDeductStock | Stock dispensing |
| 5 | 414-435 | const handleReceiveStock | Stock receiving |
| 6 | 436-474 | const executeAdjustStock | Stock adjustments |
| 7 | 475-1088 | const selectIngredient | Ingredient setup, formulary registration and duplicate review |
| 8 | 1089-1101 | <InventoryAlerts | Alerts panel |
| 9 | 1102-1310 | <InventoryLogs | Logs and formulary panels |
| 10 | 1311-1381 | ingredientDraft !== null && | Ingredient entry and confirmation dialogs |
