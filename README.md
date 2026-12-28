# 📊 GridQuest: Kids Spreadsheet Lab

Welcome to **GridQuest**, a premium, interactive, and gamified spreadsheet application designed specifically for **Class 5 and 6 computer science students**. 

GridQuest transforms traditional, dry spreadsheet tables into an engaging learning sandbox. It aligns directly with the digital literacy syllabus, teaching students key concepts through guided missions, real-time feedback, and visually rewarding achievements.

---

## 🚀 Features

### 1. 🎓 Interactive Learning Academy (Sidebar)
*   **6 Guided Missions**: Walks students through cells, styling, arithmetic calculations, Range formulas (`=SUM`, `=AVERAGE`), data sorting, and building a student report card.
*   **XP & Leveling System**: Students gain XP upon completing mission conditions, climbing levels from "Robo-Cadet" to "Spreadsheet Master."
*   **Confetti & Badges**: Triggers confetti and unlocks visual badges on their academy shelf for achieving goals.

### 2. 🎨 Kid-Friendly Premium Aesthetics
*   **4 Theme Settings**:
    *   `Classic Emerald`: Familiar green office theme.
    *   `Cosmic Space`: Indigo and violet dark theme.
    *   `Bubblegum Candy`: Sweet pink and cyan light theme.
    *   `Cyberpunk`: Cybernetic dark theme with bright neon details.
*   **Avatar Selection**: Cycle through fun avatars: 🤖 Robo, 🦕 Dino, 🧙 Wizard, and 🧑‍🚀 Astro.
*   **Outfit Typography**: Premium, rounded modern layout.

### 3. 📈 Interactive SVG Charting Engine
*   Create dynamic **Bar**, **Line**, or **Pie** charts.
*   Fully draggable and resizable SVG graph windows that float on the grid workspace.
*   **Live Updates**: Graphs monitor cell data ranges and redraw in real-time as values are edited!

### 4. 📶 High-Performance Sorting Engine
*   Allows sorting selected columns or ranges ascending (A-Z / Min-Max) or descending (Z-A / Max-Min).
*   Correctly shifts corresponding row indices to keep dataset rows together.

### 5. ⚙️ Upgraded Spreadsheet Parser & Bug Fixes
*   **Full Formulas**: Evaluates standard arithmetic expressions with cell coordinates, e.g. `=A2+B2`, `=(A2-B2)/3`.
*   **Range Functions**: Supports recursive `=SUM(range)`, `=AVERAGE(range)`, `=MIN(range)`, `=MAX(range)`, and `=COUNT(range)`.
*   **Text, Logic and Lookup**: `=A1&" "&B1`, `=CONCAT`, nested `=IF`, `=ROUND` (also to tens and hundreds), `=COUNTIF`, `=VLOOKUP` and more. The formula engine is in `formula-engine.js`; add a new function to its `FUNCTIONS` table.
*   **Absolute References**: Supports cell anchors ($A$1) and toggle states (F4).
*   **Bulletproof Undo/Redo**: Implements deep snapshot states for all actions (edits, sorting, structural column/row resizing, magic fill, autofill).
*   **Selection Anchor**: Shift-click selection expansion and contraction works smoothly.

---

## 🛠️ How to Play / Run

GridQuest has **zero dependencies** and operates completely in the browser offline!
1. Double-click or open **`index.html`** in any modern web browser.
2. Open the **Academy Panel** on the right side.
3. Click **"Load Template"** on Mission 1 to begin your spreadsheet journey!

---

## 👤 Optional Student Sign In

Sheet Studio shares one student login with Slide Studio and HTML Studio through the [student SSO API](https://github.com/Pragament/expressjs_api_erp_supabase). The spreadsheet works without it.

*   `student-sso.js` is an unchanged copy of `client/student-sso.js` from that repository.
*   `student-login.js` controls the sign-in button and dialog.
*   Students enter their school PIN and admission number, then either a class PIN and their phone number, or their own password, the same as in Slide Studio and HTML Studio. **Set or change my password** (`student-password.js`, copied unchanged from HTML Studio) needs the class PIN. Only the school PIN is remembered on the device.
*   On `localhost` it uses `http://localhost:3001`; everywhere else it uses `https://sso.technikh.com`.

To test sign-in, run the SSO API, then run `python3 -m http.server 5175` here and open `http://localhost:5175`. Sign-in is not available when `index.html` is opened directly as a file.

---

## ✅ Before Creating a Pull Request

Run the regression test suite:

```bash
npm install
npm test
```

The current regression covers a student creating a multiplication table with **Magic Fill**.

---

## 🧪 TODO: Make Tests Shorter and More Natural

These improvements would let future browser tests use normal Playwright actions instead of DOM-event workarounds:

- [ ] Keep clicked grid cells stable long enough for Playwright `locator.click()` to complete without the element being detached by immediate re-rendering.
- [ ] Ensure keyboard focus moves to the spreadsheet grid after selecting a cell, so tests and users can press `Enter`, arrow keys, and shortcuts predictably.
- [ ] Stop formula-bar `Enter` events from bubbling into the document-level keyboard handler and accidentally starting in-cell editing.
- [ ] Add stable testing hooks such as `data-testid` attributes for cells, toolbar buttons, formula input, and status text.
- [ ] Extract spreadsheet actions like `setCellValue`, `selectRange`, and `magicFill` into a small testable module or public app API.
- [ ] Add focused unit tests for Magic Fill pattern detection so browser tests only need to verify one real user workflow.
- [ ] Reduce full-grid re-renders for simple selection changes, or preserve cell identity where possible.
