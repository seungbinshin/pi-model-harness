Make the status page of a cloud company: one file, `index.html`, in this directory.

The data is in `services.json` (in this directory). Use the names, the words and the values of the file as they are.

What the page has:

1. An `h1` element with the name of the company (`company`). Near it, the time of the data (`updated`).
2. An element with the id `summary`. It has:
   - a headline: `Service disruption` when one or more services have the status `outage`; if not, `Degraded performance` when one or more services have the status `degraded`; if not, `All systems operational`;
   - the number of services of each status that the data has, in the form `<number> <status>`, for example `3 operational`.
3. A `section` element with the id `services`. It has an `h2` heading and each service: the name, the status as a word (not only as a color), `uptime90` and `latency`. For a service with no `latency`, show `no data`. The services are in the groups of the data (`group`); each group has an `h3` heading with its name.
4. A `section` element with the id `incidents`. It has an `h2` heading and each incident: the date, the service, the title and the state.
5. A light and a dark color scheme. The page follows the setting of the system (`prefers-color-scheme`).

Rules for the file:

- The result is one file, `index.html`, in this directory. The styles and the scripts are in the file.
- The page loads nothing from a network: no `src`, `href` or CSS `url()` with an address that starts with `http://`, `https://` or `//`, and no `@import`. Use the fonts of the system.
- All the text of the page is in the HTML, as the text of elements. A script can show, hide and change the style of elements, but it does not write text. The check reads the HTML file and does not run a script.
- The head has the viewport meta tag with `width=device-width`. The page is easy to use on a phone (390 px wide) and on a desktop screen (1280 px wide).
- The file is not larger than 40,000 bytes.

The check looks for the elements, the ids and the texts that this request names. Letter case and spaces in a text make no difference.

A person also looks at the page and compares it with other pages for the same request. Make it look like the page of a real product: a clear order of importance, good spacing, text that is easy to read, and good contrast.
