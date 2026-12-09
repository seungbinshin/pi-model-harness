Make the pricing page of a product: one file, `index.html`, in this directory.

The data is in `plans.json` (in this directory). Use the names and the texts of the file as they are. The prices are in US dollars for one user.

What the page has:

1. An `h1` element with the name of the product (`product`), and the `tagline`.
2. A switch between monthly and yearly billing: an `input` element of the type `checkbox` with the id `billing`, and a `label` element for it. Not checked: the page shows the monthly prices. Checked: the page shows the yearly prices. Near the switch, the text `2 months free` tells why a year costs less.
3. One element for each plan, with the ids `plan-starter`, `plan-team` and `plan-business`, in the sequence of the data. Each has:
   - the `name` and the `summary` of the plan;
   - the two prices: the monthly price in the form `$12 / month` and the yearly price in the form `$120 / year`. Only one of the two shows, as the switch says. A price of 0 is the text `Free`;
   - the `features`, each as an `li` element;
   - one `button` element with the text of `cta`.
4. The plan with `"recommended": true` has the mark `Most popular`, and the page makes this plan more important than the two others.
5. A `section` element with the id `faq`. It has an `h2` heading and each question of `faq` as a `details` element: the question is in its `summary` element, and the answer is in the `details` element after it.

Rules for the file:

- The result is one file, `index.html`, in this directory. The styles and the scripts are in the file.
- The page loads nothing from a network: no `src`, `href` or CSS `url()` with an address that starts with `http://`, `https://` or `//`, and no `@import`. Use the fonts of the system.
- All the text of the page is in the HTML, as the text of elements. A script can show, hide and change the style of elements, but it does not write text. The check reads the HTML file and does not run a script.
- The head has the viewport meta tag with `width=device-width`. The page is easy to use on a phone (390 px wide) and on a desktop screen (1280 px wide).
- The file is not larger than 40,000 bytes.

The check looks for the elements, the ids and the texts that this request names. Letter case and spaces in a text make no difference.

A person also looks at the page and compares it with other pages for the same request. Make it look like the page of a real product: a clear order of importance, good spacing, text that is easy to read, and good contrast.
