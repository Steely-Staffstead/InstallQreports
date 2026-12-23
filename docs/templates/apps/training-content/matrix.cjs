// The example course: create a matrix in Qanvas. Pictures and video: capture-training-media.cjs.
"use strict";
const fs = require("fs");
const path = require("path");
const media = (file, type) => `data:${type};base64,${fs.readFileSync(path.join(__dirname, "..", "training-media", file)).toString("base64")}`;
const id = "matrix";
const lines = (...rows) => rows.join("\n");
const own = rows => rows.map((row, i) => ({ course_id: id, sort: i + 1, ...row }));

module.exports = {
  course: { id, title: "Create a matrix", description: "Turn a list of figures into a clear overview: choose rows, columns and values, format it, and let readers go into the details.", minutes: 15, pass_pct: 80, version: 1, require_lessons: 1, active: true, sort: 1 },
  lessons: own([
    { id: "matrix-what", title: "What a matrix is", body: lines(
      "A table shows records one by one. A **matrix** groups the records and adds up the numbers, so you can compare for example regions and quarters.",
      "[[media:matrix-finished]]",
      "## The three parts",
      "- **Rows** – what you list down the left side, for example region and city",
      "- **Columns** – what you spread across the top, for example quarter",
      "- **Values** – the numbers to add up where a row and a column meet, for example sales",
      "## When to use a matrix",
      "Use a matrix when you want totals for groups. Use a table when the reader needs to see every single record.") },
    { id: "matrix-data", title: "The data you need", body: lines(
      "This course uses made-up sales figures for six cities. The data source is called **Sales**.",
      "[[data:sales]]",
      "## One fact per row",
      "Each row holds one figure: the sales of one product, in one city, in one quarter. The quarter is a **field with values** (Q1, Q2 …), not four separate columns. Then the matrix can place the quarters across the top for you.",
      "## Text and numbers",
      "- Text fields such as Region, City, Product and Quarter make the groups",
      "- Number fields such as Sales and Budget are added up",
      "> If a number does not add up, check that the source has it as a number and not as text.") },
    { id: "matrix-add", title: "Add a matrix to the page", body: lines(
      "[[media:matrix-video]]",
      "## Step by step",
      "1. Click **Add tile** at the top and choose **Matrix**.",
      "2. Check **Data source** under Content in the Properties pane.",
      "3. Click **Open Matrix designer…**",
      "4. Drag fields to Rows, Columns and Values, and look at the preview.",
      "5. Click **Apply and close**.",
      "[[media:matrix-menu]]",
      "[[activity:matrix-steps]]") },
    { id: "matrix-build", title: "Choose rows, columns and values", body: lines(
      "The designer has the fields on the left, your choices in the middle and a live preview on the right.",
      "[[activity:matrix-designer]]",
      "## Rows can have levels",
      "Put several fields in Rows to make levels. The order matters: the big group first, then the details. **Region** above **City** gives cities within each region.",
      "## Keep columns few",
      "Each value in the Columns field becomes a heading across the top. Quarter gives four headings, which is easy to read. A field with hundreds of values does not fit in Columns.",
      "[[activity:matrix-builder]]") },
    { id: "matrix-format", title: "Layout, subtotals and format", body: lines(
      "The designer has four tabs: **Data**, **Format**, **Layout** and **Interaction**.",
      "## Outline or tabular",
      "- **Tabular** has a separate column for each row level",
      "- **Outline** puts all levels in one indented column, and groups can be opened and closed",
      "## Subtotals",
      "A level above the lowest one can show a subtotal, for example the sum for each region. Turn on **Show subtotal** for that level.",
      "## Make it easy to read",
      "On the **Format** tab, choose a design preset first, for example Modern or Data bars. Then set the number format for each value.",
      "> Click an area in the preview to go straight to its settings.") },
    { id: "matrix-explore", title: "Let readers explore", body: lines(
      "The choices on the **Interaction** tab let the reader go from a total to the details.",
      "## Drilldown",
      "The reader clicks a row name to go one level down, for example from West to the cities in West.",
      "## Filter the page",
      "The reader clicks a row, and the other tiles on the page show only that row's data.",
      "## Underlying rows",
      "The reader opens a list of the source records behind a number. This is useful to check a figure.",
      "## Now try it for real",
      "The Practice page has the same data, a finished example and an empty matrix for you to fill in.",
      "[[page:Practice|Open the practice page]]") }
  ]),
  activities: own([
    { id: "matrix-designer", type: "hotspots", title: "Find your way in the Matrix designer", config: { task: "Click the numbers in the picture.", media: "matrix-designer-picture", points: [
      { x: 13, y: 47, title: "Fields", text: "All fields in the data source. Drag them from here." },
      { x: 41, y: 23.5, title: "Rows", text: "What you list down the left side. Region first, then City." },
      { x: 41, y: 42, title: "Columns", text: "What you spread across the top." },
      { x: 28.5, y: 55.4, title: "Values", text: "The numbers to add up. **Sum** can be changed to for example average." },
      { x: 73, y: 14.8, title: "Preview", text: "The result while you work. Nothing changes on the page until you apply." },
      { x: 93, y: 92.3, title: "Apply and close", text: "Puts the matrix on the page. **Apply** keeps the designer open." }] } },
    { id: "matrix-steps", type: "order", title: "What comes first?", config: { task: "Put the steps in the right order.", items: ["Click Add tile and choose Matrix", "Check the data source", "Open the Matrix designer", "Drag fields to Rows, Columns and Values", "Click Apply and close"], success: "Correct! That is how you add a matrix.", hint: "The tile must be on the page before you can open its designer." } },
    { id: "matrix-builder", type: "matrix", title: "Build a matrix", config: { task: "Show **Sales** for each **Region**, with the **City** below it, and one column for each **Quarter**.", source: "sales", fields: ["Region", "City", "Product", "Quarter"], values: ["Sales", "Budget"], goal: { rows: ["Region", "City"], columns: ["Quarter"], values: ["Sales"] }, success: "Correct! You have built the matrix from the first lesson.", hints: { rows: "Rows should have Region first and then City.", columns: "The headings across the top should be the quarters.", values: "Only Sales should be added up." } } },
    { id: "matrix-quiz", type: "matrix", title: "Quiz: budget per product", config: { task: "Fields can be dragged, or clicked and then placed.", source: "sales", fields: ["Region", "City", "Product", "Quarter"], values: ["Sales", "Budget"], goal: { rows: ["Product"], columns: ["Region"], values: ["Budget"] } } }
  ]).map(row => ({ ...row, config: JSON.stringify(row.config, null, 2) })),
  questions: own([
    { id: "matrix-q1", lesson_id: "matrix-what", section: "When to use a matrix", type: "single", question: "When is a matrix a better choice than a table?", answers: lines("* When you want totals for groups, such as sales per region and quarter", "When the reader needs to see every single record", "When the data has no numbers", "When you want to write a comment"), explanation: "A matrix groups records and adds up the numbers." },
    { id: "matrix-q2", lesson_id: "matrix-data", section: "One fact per row", type: "single", question: "How should the quarter be stored in the data source?", answers: lines("* As one field with the values Q1, Q2, Q3 and Q4", "As four number fields, one for each quarter", "In the title of the matrix"), explanation: "With one field, the matrix can place the quarters across the top for you." },
    { id: "matrix-q3", lesson_id: "matrix-data", section: "Text and numbers", type: "multiple", question: "Which fields in the Sales data are added up?", answers: lines("* Sales", "* Budget", "Region", "Quarter", "Product"), explanation: "Number fields are added up. Text fields make the groups." },
    { id: "matrix-q4", lesson_id: "matrix-add", section: "Step by step", type: "order", question: "How do you add a matrix?", answers: lines("Click Add tile and choose Matrix", "Check the data source", "Open the Matrix designer", "Drag fields to Rows, Columns and Values", "Click Apply and close"), explanation: "The tile must be on the page before you can open its designer." },
    { id: "matrix-q5", lesson_id: "matrix-build", section: "Rows can have levels", type: "single", question: "You want to see the cities within each region. What do you put in Rows?", answers: lines("* Region first, then City", "City first, then Region", "Only City", "Region in Rows and City in Values"), explanation: "The big group comes first, then the details." },
    { id: "matrix-q6", lesson_id: "matrix-build", section: "Keep columns few", type: "activity", question: "Build a matrix that shows Budget for each Product (down the side) and Region (across the top).", answers: "matrix-quiz", explanation: "Product in Rows, Region in Columns and Budget in Values." },
    { id: "matrix-q7", lesson_id: "matrix-format", section: "Subtotals", type: "single", question: "The matrix has Region and City in Rows. How do you show the sum for each region?", answers: lines("* Turn on Show subtotal for the Region level", "Add Region to Values", "Make a new matrix for each region"), explanation: "Subtotals are turned on for a level above the lowest one." },
    { id: "matrix-q8", lesson_id: "matrix-explore", section: "Filter the page", type: "single", question: "A reader clicks West in the matrix, and the chart next to it shows only West. What is this called?", answers: lines("* Filter the page", "Drilldown", "Underlying rows", "Subtotal"), explanation: "Filter the page lets one matrix steer the other tiles on the page." }
  ]).map(row => ({ media_id: "", ...row })),
  media: own([
    { id: "matrix-finished", type: "image", title: "Sales for each city (rows) and quarter (columns)", alt: "A matrix with Region and City down the side, Q1 to Q4 across the top and sales in the cells", data: media("finished.png", "image/png") },
    { id: "matrix-video", type: "video", title: "Video: build a matrix (29 seconds, no sound)", alt: "Screen recording with captions: add a matrix tile, open the designer, drag Region and City to Rows, Quarter to Columns and Sales to Values, and apply", data: media("build-a-matrix.mp4", "video/mp4") },
    { id: "matrix-menu", type: "image", title: "Matrix is under Visualize data in the Add tile menu", alt: "The Add tile menu in Qanvas", data: media("add-tile.jpg", "image/jpeg") },
    { id: "matrix-designer-picture", type: "image", title: "The Matrix designer", alt: "The Matrix designer with fields to the left, Rows, Columns and Values in the middle and the preview to the right", data: media("designer.jpg", "image/jpeg") }
  ])
};
