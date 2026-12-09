# DT-04 · InventoryManager.tsx

[Desktop slice index](../CODESLICE.md)

## DT-04 · desktop/src/features/inventory/InventoryManager.tsx

Presentation: `InventoryAlerts.tsx`, `InventoryLogs.tsx`.
Anchor commit: `01d5be3` with working-tree formulary and catalog changes.

| # | Lines | Anchor | Entry point |
|---|---|---|---|
| 1 | 3-64 | — | Imports and declarations |
| 2 | 65-182 | export default function | Inventory state and reads |
| 3 | 183-362 | const fetchBatches | Fetching, filters and mutation feedback |
| 4 | 363-384 | const handleDeductStock | Manual dispense |
| 5 | 385-406 | const handleReceiveStock | Stock receiving |
| 6 | 407-445 | const handleAdjustStock | Stock adjustment |
| 7 | 446-974 | const handleCreateMedicine | Formulary registration, duplicate feedback and scrollable lot catalog |
| 8 | 975-987 | <InventoryAlerts | Expiry and stock alerts |
| 9 | 988-1185 | <InventoryLogs | Stock logs and formulary panel |
| 10 | 1186-1231 | confirmDialog && | Confirmation modal |
