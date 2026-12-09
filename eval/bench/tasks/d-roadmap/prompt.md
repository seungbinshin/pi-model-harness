Make the roadmap page of a product for one year: one file, `index.html`, in this directory.

The data is in `milestones.json` (in this directory). Use the names, the words and the texts of the file as they are.

What the page has:

1. An `h1` element with the name of the product (`product`) and the year (`year`).
2. An element with the id `summary`. It has:
   - the number of milestones of each status that the data has, in the form `<number> <status>`, for example `4 planned`;
   - the part of the milestones that has the status `shipped`, as a percentage with no digit after the point, for example `40%`;
   - a `progress` element: `max` is the number of milestones, and `value` is the number of milestones with the status `shipped`.
3. An element with the id `legend`. It shows the four statuses and how the page marks each of them. A status is not shown only as a color: it has its word or a shape.
4. One `section` element for each quarter, with the ids `q1`, `q2`, `q3` and `q4`. Each has an `h2` heading with the name of the quarter (`Q1`) and, after it, the milestones of that quarter in the sequence of the data.
5. Each milestone is an `article` element. Its id is the `id` of the milestone in small letters (`m1`). It shows the `id`, the `title`, the `status`, the `team` and, when it is not empty, the `note`.
6. The `section` element of the quarter that has the date `today` has the attribute `aria-current="true"`, and the page shows that this is the current quarter.
7. A print style (`@media print`): on paper the page has no background color, and the milestones stay easy to read.

Rules for the file:

- The result is one file, `index.html`, in this directory. The styles and the scripts are in the file.
- The page loads nothing from a network: no `src`, `href` or CSS `url()` with an address that starts with `http://`, `https://` or `//`, and no `@import`. Use the fonts of the system.
- All the text of the page is in the HTML, as the text of elements. A script can show, hide and change the style of elements, but it does not write text. The check reads the HTML file and does not run a script.
- The head has the viewport meta tag with `width=device-width`. The page is easy to use on a phone (390 px wide) and on a desktop screen (1280 px wide).
- The file is not larger than 40,000 bytes.

The check looks for the elements, the ids and the texts that this request names. Letter case and spaces in a text make no difference.

A person also looks at the page and compares it with other pages for the same request. Make it look like the page of a real product: a clear order of importance, good spacing, text that is easy to read, and good contrast.
