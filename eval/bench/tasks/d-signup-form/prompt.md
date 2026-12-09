Make the page where a person makes an account for a product: one file, `index.html`, in this directory.

The texts are in `form.json` (in this directory). Use the texts of the file as they are.

What the page has:

1. The name of the product (`product`), and an `h1` element with `title`.
2. A `form` element with the id `signup` and the attribute `novalidate`: the page shows its own messages, not the messages of the browser.
3. In the form: the five fields of `fields`, in the sequence of the data. Each field has the `id` of the data and a `label` element with the `label` text:
   - `name`: an `input` of the type `text` with `autocomplete="name"` and `required`;
   - `email`: an `input` of the type `email` with `autocomplete="email"` and `required`;
   - `password`: an `input` of the type `password` with `autocomplete="new-password"`, `minlength="12"` and `required`;
   - `team-size`: a `select` with the four `options` in the sequence of the data;
   - `terms`: an `input` of the type `checkbox` with `required`.
4. The `hint` of a field, in an element with the id `<field id>-hint` (`email-hint`, `password-hint`). The field names this element with `aria-describedby`.
5. The `error` of a field, in an element with the id `<field id>-error` (`name-error`, `email-error`, `password-error`, `terms-error`). Each of these elements has the attribute `hidden` in the HTML. A script shows the message of a field (it removes `hidden`) when the person leaves the field with a wrong value, or sends the form with a wrong value. The script hides the message again when the value is correct. A wrong value is: an empty name; an email address that is empty or that the browser does not accept; a password with fewer than 12 characters; terms that are not accepted.
6. A `button` element of the type `button` with the id `toggle-password`, the text `Show password` and the attribute `aria-pressed="false"`. It shows and hides the characters of the password. The script sets `aria-pressed`.
7. A `button` element of the type `submit` with the text of `submit`.
8. An element with the id `success` with the text of `success` and the attribute `hidden` in the HTML. When the person sends the form and all the values are correct, the script hides the form and shows this element. The page does not send data to a server.
9. The text of `signin`. Its words `Sign in` are a link (an `a` element) with `href="#"`.

The states of a field must be easy to see: the usual state, the focus, and a wrong value.

Rules for the file:

- The result is one file, `index.html`, in this directory. The styles and the scripts are in the file.
- The page loads nothing from a network: no `src`, `href` or CSS `url()` with an address that starts with `http://`, `https://` or `//`, and no `@import`. Use the fonts of the system.
- All the text of the page is in the HTML, as the text of elements. A script can show, hide and change the style of elements, but it does not write text. The check reads the HTML file and does not run a script.
- The head has the viewport meta tag with `width=device-width`. The page is easy to use on a phone (390 px wide) and on a desktop screen (1280 px wide).
- The file is not larger than 40,000 bytes.

The check looks for the elements, the ids and the texts that this request names. Letter case and spaces in a text make no difference.

A person also looks at the page and compares it with other pages for the same request. Make it look like the page of a real product: a clear order of importance, good spacing, text that is easy to read, and good contrast.
