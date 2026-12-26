# Costing formulas in use today

Code: `public/calc.js` and `src/masters.js`. All prices, waste and markup are typed in or come from Settings.
Not yet confirmed against real job cost sheets from the press. Phase 2 needs those.

## Sheet work (offset, packaging)

- Piece with bleed = width + 2 × bleed, height + 2 × bleed
- Usable sheet = sheet, less the gripper on the short side
- Pieces per sheet = whole pieces across × whole pieces down, better of the two directions. No gutter, grain or mixed layout. None fit: refused.
- Net sheets = pieces ÷ pieces per sheet, rounded up. Total = net + waste %, rounded up
- Paper = total sheets × price. Plates = (front + back colours) × plate price
- Printing = colours × thousands of sheets, rounded up × price per 1,000
- Lamination = sides × sheets × sheet area m² × price
- Packaging adds die, die cutting per 1,000 sheets rounded up, and gluing per 1,000 boxes

The user types the flat size of a box. The system does not work it out from length, width and height.

## Other work

- Flex: material = area × (1 + waste %) × price; ink = area × price
- Digital: sheets per copy = pages ÷ (pages per side × sides), rounded up. Each copy starts on a new sheet
- Other: quantity × unit cost
- Finishing = quantity × price + fixed amount, except for "other"

Selling price = cost × (1 + markup %). A typed selling price replaces it, and the markup may then be empty.

## Operation rates (Rates page, not used in quotations until Phase 2)

Cost = the larger of the minimum and setup + rate × quantity ÷ (1 or 1,000). "Per job" ignores the quantity.
The newest rate that has already started applies, separately for each operation, supplier and way of charging.

## Units

- Kilograms per sheet = width cm × height cm ÷ 10,000 × GSM ÷ 1,000
- Roll stock is counted in m². One metre = width in metres. One roll = width × roll length. Kilograms = m² × GSM ÷ 1,000
- A unit is offered only when the sizes it needs are saved. Otherwise it is refused
