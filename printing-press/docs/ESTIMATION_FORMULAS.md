# Costing formulas in use today

All prices, waste and profit are typed in, or come from Settings, the Price list and Rates.
**Not yet confirmed against real job cost sheets from the press.** The ten starting templates are examples and show as "Not checked".

There are two ways to price: with a product template (`src/estimate.js`), and the older quick prices (`public/calc.js`).

## With a product template

1. **Flat size.** Each part has a formula, for example a straight tuck box: width = 2 × (L + W) + G, height = H + 2 × (W + T). Formulas know only numbers, the fields and a few functions. They cannot run code.
2. **Quantity to make**, worked backwards from the last step: input = good output ÷ (1 − waste %), rounded up, plus setup waste. On the printing step the machine's own setup waste is used, once per form.
3. **Layout.** The chosen paper and every active paper that is the same except for size are tried, cut into 1 to 8 parts, on every working machine of the right type and branch that takes the size and weight. Margins, bleed, gaps, grain and mixing two directions follow the template. A chosen die with a saved sheet size and piece count fixes the layout.
4. **Rolls.** Both directions are tried. Panels with an overlap are used only if neither fits and the template allows it.
5. **Material** = sheets or m² × price. The newest started price in the Price list, otherwise average stock cost. Zero if the customer supplies it.
6. **Each step** = the cheapest machine or supplier, or the one you choose. A machine uses its own rates; without any, the general in-house rate; without that, its hourly cost. These are never added together. Several ways of charging for one source are added.
7. **From quantity.** The rate with the highest "from quantity" that the amount reaches is used for the whole amount.
8. **Cost** = materials + work + overhead % of those + other costs.
9. **Price** = cost × (1 + profit %), or cost ÷ (1 − profit %) when profit is a share of the price. A typed price replaces it.

A missing price is never treated as zero: the estimate cannot be saved until it is filled in or a cost is typed for that job.
Each saved version keeps the rates and answer it used, so later price changes do not touch it.

Not covered: folding signatures and work-and-turn for books (each leaf is laid out separately), nesting of odd shapes, ink by coverage, and whether a die fits a given die-cutting machine beyond the sheet size.

# Quick prices

## Sheet work (offset, packaging)

- Piece with bleed = width + 2 × bleed, height + 2 × bleed
- Usable sheet = sheet, less the gripper on the short side
- Pieces per sheet = whole pieces across × whole pieces down, better of the two directions. No gutter, grain or mixed layout. None fit: refused.
- Net sheets = pieces ÷ pieces per sheet, rounded up. Total = net + waste %, rounded up
- Paper = total sheets × price. Plates = (front + back colours) × plate price
- Printing = colours × thousands of sheets, rounded up × price per 1,000
- Lamination = sides × sheets × sheet area m² × price
- Packaging adds die, die cutting per 1,000 sheets rounded up, and gluing per 1,000 boxes

The user types the flat size of a box here. Product templates work it out from length, width and height.

## Other work

- Flex: material = area × (1 + waste %) × price; ink = area × price
- Digital: sheets per copy = pages ÷ (pages per side × sides), rounded up. Each copy starts on a new sheet
- Other: quantity × unit cost
- Finishing = quantity × price + fixed amount, except for "other"

Selling price = cost × (1 + markup %). A typed selling price replaces it, and the markup may then be empty.

# For both

## Operation rates (Rates page, used by product templates)

Cost = the larger of the minimum and setup + rate × quantity ÷ (1 or 1,000). "Per job" ignores the quantity.
The newest rate that has already started applies, separately for each operation, machine or supplier, way of charging and "from quantity". "Stop" adds a row that ends a rate.

## Units

- Kilograms per sheet = width cm × height cm ÷ 10,000 × GSM ÷ 1,000
- Roll stock is counted in m². One metre = width in metres. One roll = width × roll length. Kilograms = m² × GSM ÷ 1,000
- A unit is offered only when the sizes it needs are saved. Otherwise it is refused
